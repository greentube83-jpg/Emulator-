package dev.emulator.platform.app.di

import dev.emulator.platform.core.domain.CommandRequest
import dev.emulator.platform.core.domain.CommandResult
import dev.emulator.platform.core.domain.CommandRunner
import dev.emulator.platform.core.domain.ShellKind

/**
 * Routes command execution to the emulator-worker (Ubuntu/Termux proot
 * environment) when it is configured and reachable, falling back to the
 * local app shell when the worker is offline. The worker's "unreachable"
 * result is the only condition that triggers the fallback, so genuine
 * worker-side command failures are never masked.
 */
class RoutingCommandRunner(
    private val preferWorker: () -> Boolean,
    private val worker: CommandRunner,
    private val local: CommandRunner,
) : CommandRunner {

    override val shellKind: ShellKind
        get() = if (preferWorker()) ShellKind.WORKER_UBUNTU else ShellKind.LOCAL_SH

    override suspend fun exec(
        request: CommandRequest,
        onOutput: ((line: String, isError: Boolean) -> Unit)?,
    ): CommandResult {
        if (preferWorker()) {
            val result = worker.exec(request.copy(shell = ShellKind.WORKER_UBUNTU), onOutput)
            val unreachable = result.exitCode == -1 &&
                result.stderr.contains("unreachable", ignoreCase = true)
            if (!unreachable) return result
        }
        return local.exec(request, onOutput)
    }
}
