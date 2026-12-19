package dev.emulator.platform.devicelab

import dev.emulator.platform.backend.DeviceRequestDto
import dev.emulator.platform.backend.OpDto
import dev.emulator.platform.backend.WorkerClient
import dev.emulator.platform.core.domain.CommandRequest
import dev.emulator.platform.core.domain.CommandRunner
import dev.emulator.platform.core.domain.DeviceOpResult
import dev.emulator.platform.core.domain.DeviceOps
import dev.emulator.platform.core.domain.DeviceRef
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Device operations routed through the emulator-worker (preferred, gives
 * full adb on the phone) with a best-effort local adb fallback. When
 * neither path is available the result states the limitation plainly —
 * no simulated device testing.
 */
class DeviceLabService(
    private val worker: WorkerClient,
    private val localRunner: CommandRunner,
    private val adbPath: () -> String = { "adb" },
    private val artifactDir: () -> File,
) : DeviceOps {

    override suspend fun availability(): String = withContext(Dispatchers.IO) {
        val health = worker.health()
        if (health.isSuccess) return@withContext "worker connected (${health.getOrNull()?.version ?: "version unknown"})"
        val probe = localRunner.exec(CommandRequest(command = "command -v adb || true", timeoutMs = 5_000))
        val adb = probe.stdout.trim()
        if (adb.isNotEmpty()) return@withContext "local adb at $adb (limited shell)"
        "unavailable: worker offline at ${worker.currentBaseUrl()} and no adb binary reachable from the app sandbox"
    }

    override suspend fun listDevices(): List<DeviceRef> {
        val viaWorker = worker.devices().getOrNull()
        if (viaWorker != null) {
            return viaWorker.map {
                DeviceRef(
                    serial = it.serial ?: "unknown",
                    model = it.model,
                    apiLevel = it.apiLevel,
                    state = it.state ?: "device",
                )
            }
        }
        val local = localExec("adb devices -l")
        if (!local.success) return emptyList()
        return local.stdout.lineSequence()
            .drop(1)
            .mapNotNull { line ->
                val parts = line.trim().split(Regex("\\s+"))
                if (parts.size < 2 || parts[0].isBlank()) null
                else DeviceRef(
                    serial = parts[0],
                    model = line.substringAfter("model:", "").trim().takeIf { it.isNotEmpty() },
                    apiLevel = line.substringAfter("product:", "").trim().takeIf { it.isNotEmpty() },
                    state = parts[1],
                )
            }
            .toList()
    }

    override suspend fun install(apkPath: String, serial: String?): DeviceOpResult =
        workerOp("install", DeviceRequestDto(serial = serial, path = apkPath)) {
            localResult("adb install -r ${quote(apkPath)}", "INSTALL")
        }

    override suspend fun launch(packageName: String, serial: String?): DeviceOpResult =
        workerOp("launch", DeviceRequestDto(serial = serial, packageName = packageName)) {
            localResult(
                "adb shell monkey -p ${quote(packageName)} -c android.intent.category.LAUNCHER 1",
                "LAUNCH",
            )
        }

    override suspend fun uninstall(packageName: String, serial: String?): DeviceOpResult =
        workerOp("uninstall", DeviceRequestDto(serial = serial, packageName = packageName)) {
            localResult("adb uninstall ${quote(packageName)}", "UNINSTALL")
        }

    override suspend fun logcat(packageName: String?, serial: String?, clear: Boolean): String {
        val viaWorker = worker.call {
            it.logcat(DeviceRequestDto(serial = serial, packageName = packageName, clear = clear))
        }.getOrNull()
        if (viaWorker != null) {
            return viaWorker.output ?: viaWorker.detail ?: viaWorker.error ?: "(empty logcat)"
        }
        val flags = if (clear) "-c" else "-d -t 4000"
        val local = localExec("adb $flags")
        return if (local.success) local.stdout.ifBlank { "(empty logcat)" }
        else "logcat unavailable: ${local.stderr.ifBlank { local.stdout }}".trim()
    }

    override suspend fun screenshot(serial: String?): DeviceOpResult {
        val dir = artifactDir().apply { mkdirs() }
        val target = File(dir, "screenshot-${System.currentTimeMillis()}.png")
        val viaWorker = worker.call {
            it.screenshot(DeviceRequestDto(serial = serial, path = target.absolutePath))
        }.getOrNull()
        if (viaWorker != null) {
            return DeviceOpResult(
                ok = viaWorker.ok == true,
                label = "SCREENSHOT",
                detail = viaWorker.detail ?: viaWorker.error ?: "",
                dataPath = viaWorker.path ?: target.absolutePath,
            )
        }
        val local = localExec("adb exec-out screencap -p > ${quote(target.absolutePath)}")
        return if (local.success && target.isFile && target.length() > 0) {
            DeviceOpResult(ok = true, label = "SCREENSHOT", detail = "captured locally", dataPath = target.absolutePath)
        } else {
            unavailable("SCREENSHOT", local.stderr.ifBlank { local.stdout })
        }
    }

    override suspend fun runInstrumentation(packageName: String, serial: String?): DeviceOpResult {
        val viaWorker = worker.call {
            it.runTests(DeviceRequestDto(serial = serial, packageName = packageName))
        }.getOrNull()
        if (viaWorker != null) {
            return DeviceOpResult(
                ok = viaWorker.ok == true,
                label = "INSTRUMENTATION",
                detail = viaWorker.detail ?: viaWorker.error ?: "",
                dataPath = viaWorker.reportPath,
            )
        }
        val local = localExec(
            "adb shell am instrument -w ${quote("$packageName/androidx.test.runner.AndroidJUnitRunner")}",
        )
        return if (local.success) {
            DeviceOpResult(ok = true, label = "INSTRUMENTATION", detail = local.stdout.take(2_000))
        } else {
            unavailable("INSTRUMENTATION", local.stderr.ifBlank { local.stdout })
        }
    }

    override suspend fun crashReport(serial: String?): String {
        val viaWorker = worker.call { it.crash(DeviceRequestDto(serial = serial)) }.getOrNull()
        if (viaWorker != null) return viaWorker.output ?: viaWorker.detail ?: "(no crash entries)"
        val local = localExec("adb logcat -d -b crash -t 500")
        return if (local.success) local.stdout.ifBlank { "(no crash entries)" }
        else "crash log unavailable: ${local.stderr.ifBlank { local.stdout }}".trim()
    }

    // ------------------------------------------------------------- helpers

    private suspend fun workerOp(
        action: String,
        request: DeviceRequestDto,
        fallback: suspend () -> DeviceOpResult,
    ): DeviceOpResult {
        val result = worker.call {
            when (action) {
                "install" -> it.install(request)
                "launch" -> it.launch(request)
                else -> it.uninstall(request)
            }
        }
        val op: OpDto? = result.getOrNull()
        if (op != null) {
            return DeviceOpResult(
                ok = op.ok == true,
                label = action.uppercase(),
                detail = op.detail ?: op.error ?: "",
                dataPath = op.path,
            )
        }
        return fallback()
    }

    private suspend fun localResult(command: String, label: String): DeviceOpResult {
        val result = localExec(command)
        return when {
            result.exitCode == 127 || result.stderr.contains("not found", ignoreCase = true) ->
                unavailable(label, result.stderr.ifBlank { result.stdout })
            result.success ->
                DeviceOpResult(ok = true, label = label, detail = result.stdout.take(1_500).ifBlank { "ok" })
            else ->
                DeviceOpResult(ok = false, label = label, detail = (result.stderr + "\n" + result.stdout).trim().take(1_500))
        }
    }

    private fun unavailable(label: String, reason: String): DeviceOpResult = DeviceOpResult(
        ok = false,
        label = label,
        detail = "operation not available in this environment",
        unavailableReason = "Worker offline and local adb unavailable. " +
            "Android apps cannot run adb without a worker/Termux environment. " +
            reason.trim().take(300),
    )

    private suspend fun localExec(command: String) = localRunner.exec(
        CommandRequest(command = command, timeoutMs = 30_000, maxOutputBytes = 1024 * 1024),
    )

    private fun quote(value: String): String = "'" + value.replace("'", "'\\''") + "'"
}
