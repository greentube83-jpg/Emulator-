package dev.emulator.platform.backend

import dev.emulator.platform.core.domain.CommandRequest
import dev.emulator.platform.core.domain.CommandResult
import dev.emulator.platform.core.domain.CommandRunner
import dev.emulator.platform.core.domain.ServiceStatus
import dev.emulator.platform.core.domain.ShellKind
import dev.emulator.platform.core.domain.StatusSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Executes commands through the emulator-worker's Ubuntu/Termux
 * environment (the phone's proot-distro shell), streaming whatever the
 * worker returns to the caller.
 */
class WorkerCommandRunner(
    private val client: WorkerClient,
    override val shellKind: ShellKind = ShellKind.WORKER_UBUNTU,
) : CommandRunner {

    override suspend fun exec(
        request: CommandRequest,
        onOutput: ((line: String, isError: Boolean) -> Unit)?,
    ): CommandResult = withContext(Dispatchers.IO) {
        val shell = when (request.shell) {
            ShellKind.WORKER_TERMUX -> "termux"
            else -> "ubuntu"
        }
        val response = client.exec(
            ExecRequestDto(
                command = request.command,
                cwd = request.cwd,
                env = request.env.ifEmpty { null },
                timeoutMs = request.timeoutMs,
                maxOutputBytes = request.maxOutputBytes,
                shell = shell,
            ),
        ).getOrElse { error ->
            return@withContext CommandResult(
                command = request.command,
                exitCode = -1,
                timedOut = false,
                stdout = "",
                stderr = error.message ?: "Worker unreachable",
                truncated = false,
                durationMs = 0,
            )
        }

        val stdout = response.stdout.orEmpty()
        val stderr = response.stderr.orEmpty()
        if (onOutput != null) {
            stdout.lineSequence().filter { it.isNotEmpty() }.forEach { onOutput(it, false) }
            stderr.lineSequence().filter { it.isNotEmpty() }.forEach { onOutput(it, true) }
        }
        val errorText = response.error
        CommandResult(
            command = request.command,
            exitCode = response.exitCode ?: if (errorText != null) -1 else 0,
            timedOut = response.timedOut ?: false,
            stdout = stdout,
            stderr = if (errorText != null) stderr + "\n" + errorText else stderr,
            truncated = stdout.length + stderr.length >= request.maxOutputBytes,
            durationMs = response.durationMs ?: 0,
        )
    }
}

/** Maps worker status payloads into the dashboard's [ServiceStatus]. */
class WorkerStatusSource(
    private val client: WorkerClient,
) : StatusSource {

    override suspend fun status(): ServiceStatus {
        val health = client.health()
        if (health.isFailure) {
            val error = health.exceptionOrNull()
            return ServiceStatus(
                workerReachable = false,
                workerVersion = null,
                javaVersion = null,
                sdkPath = null,
                freeStorageBytes = null,
                detail = error?.message ?: "Worker unreachable",
            )
        }
        val status = client.status().getOrNull()
        val runtime = Runtime.getRuntime()
        val freeOnDevice = runtime.freeMemory() + runtime.maxMemory() - runtime.totalMemory()
        return ServiceStatus(
            workerReachable = true,
            workerVersion = health.getOrNull()?.version ?: health.getOrNull()?.service,
            javaVersion = status?.javaVersion,
            sdkPath = status?.sdkPath,
            freeStorageBytes = status?.freeStorageBytes ?: freeOnDevice,
            detail = status?.detail ?: "Worker reachable at ${client.currentBaseUrl()}",
        )
    }
}
