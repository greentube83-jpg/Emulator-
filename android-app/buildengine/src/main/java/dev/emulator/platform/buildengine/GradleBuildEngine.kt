package dev.emulator.platform.buildengine

import dev.emulator.platform.core.common.Checksums
import dev.emulator.platform.core.domain.ArtifactRef
import dev.emulator.platform.core.domain.BuildOutcome
import dev.emulator.platform.core.domain.BuildProgress
import dev.emulator.platform.core.domain.BuildRequest
import dev.emulator.platform.core.domain.BuildRunner
import dev.emulator.platform.core.domain.CommandRequest
import dev.emulator.platform.core.domain.CommandRunner
import dev.emulator.platform.core.domain.EnvironmentProvider
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStreamWriter
import java.nio.charset.Charset
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Runs Gradle builds through the configured [CommandRunner] (worker Ubuntu
 * environment when reachable, local shell otherwise). Captures the full
 * build log to disk, reports real task progress, and indexes produced
 * APK/AAB artifacts with SHA-256 checksums.
 */
class GradleBuildEngine(
    private val runner: CommandRunner,
    private val environmentProvider: EnvironmentProvider,
    private val newId: () -> String,
    private val now: () -> Long,
    private val scanner: ArtifactScanner = ArtifactScanner(),
) : BuildRunner {

    override suspend fun run(
        request: BuildRequest,
        onProgress: (BuildProgress) -> Unit,
    ): BuildOutcome = withContext(Dispatchers.IO) {
        val buildId = newId()
        val startedAt = now()
        val env = environmentProvider.environment()
        val logFile = File(env.logDir, "$buildId.log")
        val projectDir = File(request.projectPath)
        val commandLine = buildCommandLine(request)

        onProgress(BuildProgress("STARTING", commandLine, 0))

        val capturedLines = ArrayDeque<String>(512)
        val lock = Any()
        var currentTask: String? = null

        val logWriter = OutputStreamWriter(FileOutputStream(logFile, false), Charset.forName("UTF-8"))

        val result = try {
            runner.exec(
                CommandRequest(
                    command = commandLine,
                    cwd = request.projectPath,
                    env = buildEnv(request, env.javaHome, env.androidHome, env.gradleUserHome),
                    timeoutMs = request.timeoutMs,
                    maxOutputBytes = 16 * 1024 * 1024,
                    jobId = request.jobId,
                ),
            ) { line, _ ->
                synchronized(lock) {
                    runCatching { logWriter.write(line); logWriter.write("\n") }
                    if (capturedLines.size >= 512) capturedLines.removeFirst()
                    capturedLines.addLast(line)
                    val task = BuildLogParser.taskFromLine(line)
                    if (task != null && task != currentTask) {
                        currentTask = task
                        onProgress(BuildProgress("GRADLE", task, now() - startedAt))
                    }
                }
            }
        } finally {
            runCatching { logWriter.flush(); logWriter.close() }
        }

        val duration = now() - startedAt
        val success = result.success
        val lines = synchronized(lock) { capturedLines.toList() }

        onProgress(
            BuildProgress(
                phase = if (success) "DONE" else "FAILED",
                detail = if (success) "exit 0 in ${duration}ms" else "exit ${result.exitCode}",
                elapsedMs = duration,
            ),
        )

        val artifacts = if (success) {
            scanner.scan(projectDir, sinceMs = startedAt).map { found ->
                val file = File(found.path)
                ArtifactRef(
                    id = newId(),
                    jobId = request.jobId,
                    path = found.path,
                    type = found.type,
                    sha256 = runCatching { Checksums.sha256(file) }.getOrDefault("unavailable"),
                    sizeBytes = found.sizeBytes,
                    createdAt = now(),
                )
            }
        } else {
            emptyList()
        }

        val failureSummary = if (success) {
            null
        } else {
            BuildLogParser.summarizeFailure(lines)
                ?: result.stderr.takeIf { it.isNotBlank() }
                ?: "Gradle exited with code ${result.exitCode}"
        }

        BuildOutcome(
            buildId = buildId,
            success = success,
            exitCode = result.exitCode,
            logPath = logFile.absolutePath,
            currentTask = currentTask,
            artifacts = artifacts,
            failureSummary = failureSummary,
            durationMs = duration,
        )
    }

    private fun buildCommandLine(request: BuildRequest): String {
        val tasks = request.tasks.filter { it.isNotBlank() }.joinToString(" ")
        require(tasks.isNotBlank()) { "Build request must contain at least one Gradle task" }
        val extra = request.extraArgs.joinToString(" ")
        val gradlew = File(request.projectPath, "gradlew")
        val gradle = if (gradlew.isFile) "./gradlew" else "gradle"
        val cd = "cd ${shellQuote(request.projectPath)} && "
        return cd + listOf(gradle, "--console=plain", tasks, extra)
            .filter { it.isNotBlank() }
            .joinToString(" ")
    }

    private fun buildEnv(
        request: BuildRequest,
        javaHome: String?,
        androidHome: String?,
        gradleUserHome: String?,
    ): Map<String, String> {
        val env = mutableMapOf<String, String>()
        if (!javaHome.isNullOrBlank()) {
            env["JAVA_HOME"] = javaHome
            env["PATH"] = "$javaHome/bin:${System.getenv("PATH") ?: ""}"
        }
        if (!androidHome.isNullOrBlank()) {
            env["ANDROID_HOME"] = androidHome
            env["ANDROID_SDK_ROOT"] = androidHome
        }
        if (!gradleUserHome.isNullOrBlank()) env["GRADLE_USER_HOME"] = gradleUserHome
        env.putAll(request.env)
        return env
    }

    private fun shellQuote(value: String): String = "'" + value.replace("'", "'\\''") + "'"
}
