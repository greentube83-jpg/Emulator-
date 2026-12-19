package dev.emulator.platform.agent.tools

import com.google.gson.JsonObject
import dev.emulator.platform.core.domain.BuildRequest
import dev.emulator.platform.core.domain.BuildRunner
import dev.emulator.platform.core.domain.CommandRequest
import dev.emulator.platform.core.domain.CommandRunner
import dev.emulator.platform.core.domain.DeviceOpResult
import dev.emulator.platform.core.domain.DeviceOps
import dev.emulator.platform.core.domain.EnvironmentProvider
import dev.emulator.platform.core.domain.JobEventKind
import dev.emulator.platform.core.domain.JobEventRecord
import dev.emulator.platform.core.domain.JobStore
import dev.emulator.platform.core.domain.RiskLevel
import java.io.File
import java.nio.charset.Charset
import kotlinx.coroutines.flow.first

/** Shared services the tool handlers need. */
class ToolDependencies(
    val commandRunner: CommandRunner,
    val buildRunner: BuildRunner,
    val deviceOps: DeviceOps,
    val jobStore: JobStore,
    val environment: EnvironmentProvider,
)

private fun JsonObject.str(key: String): String? =
    get(key)?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { it.isNotBlank() }

private fun JsonObject.int(key: String): Int? =
    get(key)?.takeIf { it.isJsonPrimitive }?.let { runCatching { it.asInt }.getOrNull() }

private fun JsonObject.bool(key: String): Boolean? =
    get(key)?.takeIf { it.isJsonPrimitive }?.let { runCatching { it.asBoolean }.getOrNull() }

private fun JsonObject.strArray(key: String): List<String> {
    val element = get(key) ?: return emptyList()
    return when {
        element.isJsonPrimitive -> listOf(element.asString)
        element.isJsonArray -> element.asJsonArray.mapNotNull {
            if (it.isJsonPrimitive) it.asString else null
        }
        else -> emptyList()
    }
}

private fun ok(output: String, data: JsonObject? = null): ToolOutcome =
    ToolOutcome(true, output, data?.toString())

private fun fail(output: String): ToolOutcome = ToolOutcome(false, output)

internal fun safeResolve(root: String, relative: String): File {
    val rootFile = File(root).canonicalFile
    val target = if (relative.isBlank() || relative == ".") rootFile else File(rootFile, relative).canonicalFile
    if (target != rootFile && !target.path.startsWith(rootFile.path + File.separator)) {
        throw SecurityException("path '$relative' escapes the project workspace")
    }
    return target
}

private val skippedDirs = setOf(
    ".git", ".gradle", ".idea", "build", "node_modules", ".next", "captures",
    ".cxx", ".kotlin", "outputs",
)

private fun humanSize(bytes: Long): String = when {
    bytes >= 1_048_576 -> "%.1f MB".format(bytes / 1_048_576.0)
    bytes >= 1_024 -> "%.1f KB".format(bytes / 1_024.0)
    else -> "$bytes B"
}

// ------------------------------------------------------------ filesystem

private class ListFilesHandler : ToolHandler {
    override val spec = ToolSpec(
        name = "list_files",
        description = "List files and directories inside the project workspace. Returns a bounded tree.",
        parametersJson = """{"type":"object","properties":{"path":{"type":"string","description":"Relative path inside the project, default '.'"},"depth":{"type":"integer","description":"Levels to descend (1-4, default 2)"}},"required":[]}""",
        risk = RiskLevel.READ,
        category = ToolCategory.FILESYSTEM,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val root = safeResolve(ctx.projectRoot, args.str("path") ?: ".")
        if (!root.exists()) return fail("Path does not exist: ${root.path}")
        val depth = (args.int("depth") ?: 2).coerceIn(1, 4)
        val lines = mutableListOf<String>()
        var count = 0

        fun walk(dir: File, level: Int, prefix: String) {
            if (level > depth || count > 400) return
            val children = dir.listFiles()
                ?.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() }))
                ?: return
            children.forEach { child ->
                if (count > 400) return
                if (child.name.startsWith(".") && child.name != ".gitignore") return@forEach
                if (child.isDirectory && child.name in skippedDirs) return@forEach
                count++
                lines += if (child.isDirectory) {
                    "$prefix${child.name}/"
                } else {
                    "$prefix${child.name} (${humanSize(child.length())})"
                }
                if (child.isDirectory) walk(child, level + 1, "$prefix  ")
            }
        }
        walk(root, 1, "")
        val body = lines.joinToString("\n").ifBlank { "(empty)" }
        val suffix = if (count > 400) "\n(truncated at 400 entries)" else ""
        return ok("Listing of ${root.path}:\n$body$suffix")
    }
}

private class ReadFileHandler : ToolHandler {
    override val spec = ToolSpec(
        name = "read_file",
        description = "Read a text file from the project workspace.",
        parametersJson = """{"type":"object","properties":{"path":{"type":"string","description":"Relative path inside the project"},"maxBytes":{"type":"integer","description":"Maximum bytes to return (default 65536)"}},"required":["path"]}""",
        risk = RiskLevel.READ,
        category = ToolCategory.FILESYSTEM,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val relative = args.str("path") ?: return fail("Missing 'path'")
        val file = safeResolve(ctx.projectRoot, relative)
        if (!file.isFile) return fail("File not found: $relative")
        if (file.length() > 20_000_000) return fail("File too large to read (${humanSize(file.length())})")
        val maxBytes = (args.int("maxBytes") ?: 65_536).coerceIn(1, 262_144)
        val bytes = file.readBytes()
        val truncated = bytes.size > maxBytes
        val slice = if (truncated) bytes.copyOfRange(0, maxBytes) else bytes
        if (slice.any { it == 0.toByte() }) {
            return ok("Binary file: $relative (${humanSize(file.length())}).")
        }
        val text = String(slice, Charset.forName("UTF-8"))
        val marker = if (truncated) "\n... [truncated at $maxBytes of ${bytes.size} bytes]" else ""
        return ok(text + marker)
    }
}

private class WriteFileHandler : ToolHandler {
    override val spec = ToolSpec(
        name = "write_file",
        description = "Create or overwrite a file in the project workspace with new content.",
        parametersJson = """{"type":"object","properties":{"path":{"type":"string","description":"Relative path inside the project"},"content":{"type":"string","description":"Full file content"}},"required":["path","content"]}""",
        risk = RiskLevel.WRITE,
        category = ToolCategory.FILESYSTEM,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val relative = args.str("path") ?: return fail("Missing 'path'")
        val content = args.str("content") ?: return fail("Missing 'content'")
        if (content.length > 2_000_000) return fail("Content too large (${content.length} chars, max 2000000)")
        val file = safeResolve(ctx.projectRoot, relative)
        file.parentFile?.mkdirs()
        file.writeText(content, Charset.forName("UTF-8"))
        val data = JsonObject().apply {
            addProperty("path", relative)
            addProperty("bytes", file.length())
        }
        return ok("Wrote ${file.length()} bytes to $relative", data)
    }
}

private class SearchFilesHandler : ToolHandler {
    override val spec = ToolSpec(
        name = "search_files",
        description = "Case-insensitive text search across source files in the project.",
        parametersJson = """{"type":"object","properties":{"query":{"type":"string","description":"Text to search for"},"path":{"type":"string","description":"Relative directory to search, default '.'"},"maxResults":{"type":"integer","description":"Maximum matches (default 80)"}},"required":["query"]}""",
        risk = RiskLevel.READ,
        category = ToolCategory.FILESYSTEM,
    )

    private val textExtensions = setOf(
        "kt", "kts", "java", "xml", "gradle", "toml", "md", "json", "properties",
        "pro", "txt", "yml", "yaml", "sh", "py", "ts", "tsx", "js", "sql", "cfg", "ini",
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val query = args.str("query") ?: return fail("Missing 'query'")
        val root = safeResolve(ctx.projectRoot, args.str("path") ?: ".")
        if (!root.exists()) return fail("Path does not exist: ${root.path}")
        val maxResults = (args.int("maxResults") ?: 80).coerceIn(1, 300)
        val needle = query.lowercase()
        val matches = mutableListOf<String>()

        root.walkTopDown()
            .onEnter { it.name !in skippedDirs && !it.name.startsWith(".") }
            .filter { it.isFile && it.extension.lowercase() in textExtensions && it.length() < 1_000_000 }
            .forEach { file ->
                if (matches.size >= maxResults) return@forEach
                file.readLines().forEachIndexed { index, line ->
                    if (matches.size >= maxResults) return@forEach
                    if (line.lowercase().contains(needle)) {
                        val trimmed = line.trim().take(220)
                        val rel = file.relativeTo(root).path
                        matches += "$rel:${index + 1}: $trimmed"
                    }
                }
            }

        val body = matches.joinToString("\n").ifBlank { "No matches for '$query'" }
        val suffix = if (matches.size >= maxResults) "\n(truncated at $maxResults matches)" else ""
        return ok(body + suffix)
    }
}

// ---------------------------------------------------------------- git

private class GitStatusHandler(
    private val runner: CommandRunner,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "git_status",
        description = "Show git status, recent commits and pending changes for the project.",
        parametersJson = """{"type":"object","properties":{},"required":[]}""",
        risk = RiskLevel.READ,
        category = ToolCategory.GIT,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val root = safeResolve(ctx.projectRoot, ".").path
        val command = "git -C '$root' status --porcelain=v1 -b 2>&1; " +
            "echo '--- recent commits ---'; " +
            "git -C '$root' log -5 --oneline 2>&1; " +
            "echo '--- diff stat ---'; " +
            "git -C '$root' diff --stat 2>&1"
        val result = runner.exec(
            CommandRequest(command = command, cwd = root, timeoutMs = 30_000, maxOutputBytes = 16_384),
        )
        val output = result.tail(16_000)
        return if (result.success) ok(output.ifBlank { "(no output)" })
        else fail("git status failed (exit ${result.exitCode}): $output")
    }
}

// ------------------------------------------------------------ terminal

private class RunCommandHandler(
    private val runner: CommandRunner,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "run_command",
        description = "Execute a shell command in the project environment. Returns exit code and output tails.",
        parametersJson = """{"type":"object","properties":{"command":{"type":"string","description":"Shell command to execute"},"cwd":{"type":"string","description":"Working directory relative to the project root, default '.'"},"timeoutMs":{"type":"integer","description":"Timeout in ms (default 60000, max 600000)"}},"required":["command"]}""",
        risk = RiskLevel.EXEC,
        category = ToolCategory.TERMINAL,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val command = args.str("command") ?: return fail("Missing 'command'")
        val cwd = safeResolve(ctx.projectRoot, args.str("cwd") ?: ".").path
        val timeout = (args.int("timeoutMs") ?: 60_000).toLong().coerceIn(1_000, 600_000)
        val result = runner.exec(
            CommandRequest(
                command = command,
                cwd = cwd,
                timeoutMs = timeout,
                maxOutputBytes = 262_144,
                jobId = ctx.jobId,
            ),
        )
        val header = "exit=${result.exitCode} timedOut=${result.timedOut} duration=${result.durationMs}ms"
        val body = buildString {
            if (result.stdout.isNotBlank()) append("--- stdout ---\n").append(result.stdout.take(12_000)).append('\n')
            if (result.stderr.isNotBlank()) append("--- stderr ---\n").append(result.stderr.take(12_000))
        }.trim()
        val output = header + "\n" + body.ifBlank { "(no output)" } +
            if (result.truncated) "\n[output truncated]" else ""
        return if (result.success) ok(output)
        else fail(output)
    }
}

// -------------------------------------------------------------- gradle

private class RunGradleHandler(
    private val deps: ToolDependencies,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "run_gradle",
        description = "Run Gradle tasks (assembleDebug, test, lint, ...) in the project. Captures logs and indexes APK/AAB artifacts.",
        parametersJson = """{"type":"object","properties":{"tasks":{"type":"array","items":{"type":"string"},"description":"Gradle task paths, e.g. [\"assembleDebug\"]"},"projectPath":{"type":"string","description":"Project directory relative to the workspace root, default '.'"},"extraArgs":{"type":"array","items":{"type":"string"},"description":"Extra Gradle arguments"}},"required":["tasks"]}""",
        risk = RiskLevel.EXEC,
        category = ToolCategory.GRADLE,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val tasks = args.strArray("tasks").filter { it.isNotBlank() }
        if (tasks.isEmpty()) return fail("Missing or empty 'tasks'")
        val projectPath = safeResolve(ctx.projectRoot, args.str("projectPath") ?: ".").path
        val extraArgs = args.strArray("extraArgs")
        val env = deps.environment.environment()

        // Progress callbacks arrive on a worker thread; buffer the last
        // update and persist it as a job event from this suspend context.
        val lastProgress = java.util.concurrent.atomic.AtomicReference("")

        val outcome = deps.buildRunner.run(
            BuildRequest(
                jobId = ctx.jobId,
                projectPath = projectPath,
                tasks = tasks,
                logDir = env.logDir,
                extraArgs = extraArgs,
                timeoutMs = 25 * 60_000,
            ),
        ) { progress ->
            lastProgress.set("${progress.phase}: ${progress.detail}")
        }

        outcome.artifacts.forEach { artifact ->
            deps.jobStore.addArtifact(artifact)
        }

        deps.jobStore.addEvent(
            JobEventRecord(
                id = "${ctx.jobId}-b${System.nanoTime()}",
                jobId = ctx.jobId,
                at = System.currentTimeMillis(),
                kind = JobEventKind.STATUS,
                message = "build ${if (outcome.success) "SUCCESS" else "FAILED"} " +
                    "in ${outcome.durationMs}ms · ${lastProgress.get()}",
            ),
        )

        return if (outcome.success) {
            val artifactLines = outcome.artifacts.joinToString("\n") {
                "${it.type} ${it.path}\n  sha256=${it.sha256} size=${it.sizeBytes}"
            }.ifBlank { "(no new artifacts found)" }
            val data = JsonObject().apply {
                addProperty("buildId", outcome.buildId)
                addProperty("logPath", outcome.logPath)
                addProperty("durationMs", outcome.durationMs)
            }
            ok(
                "BUILD SUCCESS in ${outcome.durationMs}ms\nlog: ${outcome.logPath}\nartifacts:\n$artifactLines",
                data,
            )
        } else {
            val data = JsonObject().apply {
                addProperty("buildId", outcome.buildId)
                addProperty("logPath", outcome.logPath)
                addProperty("success", false)
            }
            ToolOutcome(
                success = false,
                output = "BUILD FAILED (exit ${outcome.exitCode}) in ${outcome.durationMs}ms\n" +
                    "log: ${outcome.logPath}\n" +
                    "cause: ${outcome.failureSummary ?: "unknown"}",
                dataJson = data.toString(),
            )
        }
    }
}

// -------------------------------------------------------------- device

private class DeviceListHandler(
    private val deviceOps: DeviceOps,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "device_list",
        description = "List connected Android devices visible to the device lab.",
        parametersJson = """{"type":"object","properties":{},"required":[]}""",
        risk = RiskLevel.DEVICE,
        category = ToolCategory.DEVICE,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val availability = deviceOps.availability()
        val devices = deviceOps.listDevices()
        val body = if (devices.isEmpty()) {
            "No devices reported. ($availability)"
        } else {
            devices.joinToString("\n") { "${it.serial} state=${it.state} model=${it.model ?: "?"} api=${it.apiLevel ?: "?"}" }
        }
        return ok("$body\n[$availability]")
    }
}

private class DeviceInstallHandler(
    private val deviceOps: DeviceOps,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "device_install",
        description = "Install an APK on the connected test device (replaces an existing build of the app).",
        parametersJson = """{"type":"object","properties":{"apkPath":{"type":"string","description":"Absolute path or workspace-relative path of the APK"}},"required":["apkPath"]}""",
        risk = RiskLevel.DEVICE,
        category = ToolCategory.DEVICE,
        destructive = true,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val raw = args.str("apkPath") ?: return fail("Missing 'apkPath'")
        val apk = File(raw).takeIf { it.isAbsolute } ?: safeResolve(ctx.projectRoot, raw)
        if (!apk.isFile) return fail("APK not found: ${apk.path}")
        val result = deviceOps.install(apk.path)
        return result.toOutcome()
    }
}

private class DeviceLaunchHandler(
    private val deviceOps: DeviceOps,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "device_launch",
        description = "Launch an installed application on the connected device.",
        parametersJson = """{"type":"object","properties":{"packageName":{"type":"string","description":"Application id to launch"}},"required":["packageName"]}""",
        risk = RiskLevel.DEVICE,
        category = ToolCategory.DEVICE,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val pkg = args.str("packageName") ?: return fail("Missing 'packageName'")
        return deviceOps.launch(pkg).toOutcome()
    }
}

private class DeviceUninstallHandler(
    private val deviceOps: DeviceOps,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "device_uninstall",
        description = "Uninstall a package from the connected device.",
        parametersJson = """{"type":"object","properties":{"packageName":{"type":"string"}},"required":["packageName"]}""",
        risk = RiskLevel.DEVICE,
        category = ToolCategory.DEVICE,
        destructive = true,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val pkg = args.str("packageName") ?: return fail("Missing 'packageName'")
        return deviceOps.uninstall(pkg).toOutcome()
    }
}

private class DeviceLogcatHandler(
    private val deviceOps: DeviceOps,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "device_logcat",
        description = "Capture recent logcat output, optionally filtered to a package. Use clear=true before a test run.",
        parametersJson = """{"type":"object","properties":{"packageName":{"type":"string"},"clear":{"type":"boolean"}},"required":[]}""",
        risk = RiskLevel.DEVICE,
        category = ToolCategory.DEVICE,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val output = deviceOps.logcat(
            packageName = args.str("packageName"),
            clear = args.bool("clear") ?: false,
        )
        return ok(output.take(40_000))
    }
}

private class DeviceScreenshotHandler(
    private val deviceOps: DeviceOps,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "device_screenshot",
        description = "Capture a screenshot from the connected device.",
        parametersJson = """{"type":"object","properties":{},"required":[]}""",
        risk = RiskLevel.DEVICE,
        category = ToolCategory.DEVICE,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome =
        deviceOps.screenshot().toOutcome()
}

private class DeviceTestsHandler(
    private val deviceOps: DeviceOps,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "device_tests",
        description = "Run the app's instrumentation tests on the connected device.",
        parametersJson = """{"type":"object","properties":{"packageName":{"type":"string","description":"Package hosting the instrumentation tests"}},"required":["packageName"]}""",
        risk = RiskLevel.DEVICE,
        category = ToolCategory.DEVICE,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val pkg = args.str("packageName") ?: return fail("Missing 'packageName'")
        return deviceOps.runInstrumentation(pkg).toOutcome()
    }
}

private class DeviceCrashesHandler(
    private val deviceOps: DeviceOps,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "device_crashes",
        description = "Read the device crash buffer for recent crashes.",
        parametersJson = """{"type":"object","properties":{},"required":[]}""",
        risk = RiskLevel.DEVICE,
        category = ToolCategory.DEVICE,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome =
        ok(deviceOps.crashReport().take(40_000).ifBlank { "(no crash entries)" })
}

private fun DeviceOpResult.toOutcome(): ToolOutcome {
    val marker = buildString {
        append(if (ok) "OK" else "FAILED").append(": ").append(label)
        if (detail.isNotBlank()) append("\n").append(detail)
        if (dataPath != null) append("\npath: ").append(dataPath)
        if (unavailableReason != null) append("\nUNAVAILABLE: ").append(unavailableReason)
    }
    return ToolOutcome(success = ok, output = marker, dataJson = dataPath)
}

// ----------------------------------------------------- artifacts & job

private class ListArtifactsHandler(
    private val jobStore: JobStore,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "list_artifacts",
        description = "List artifacts (APK/AAB/test reports) already produced by this job, with SHA-256 checksums.",
        parametersJson = """{"type":"object","properties":{},"required":[]}""",
        risk = RiskLevel.READ,
        category = ToolCategory.ARTIFACT,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val artifacts = jobStore.artifactsForJob(ctx.jobId)
        if (artifacts.isEmpty()) return ok("No artifacts recorded for this job yet.")
        val body = artifacts.joinToString("\n") {
            "${it.type} ${it.path}\n  sha256=${it.sha256} size=${it.sizeBytes}"
        }
        return ok(body)
    }
}

private class JobStatusHandler(
    private val jobStore: JobStore,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "job_status",
        description = "Show this engineering job's state, history tail and recorded failures.",
        parametersJson = """{"type":"object","properties":{},"required":[]}""",
        risk = RiskLevel.READ,
        category = ToolCategory.JOB,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val job = jobStore.getJob(ctx.jobId) ?: return fail("Job not found")
        val events = jobStore.observeEvents(ctx.jobId).first().takeLast(12)
        val body = buildString {
            append("state=").append(job.state).append('\n')
            append("step=").append(job.currentStep ?: "-").append('\n')
            append("repairCycles=").append(job.repairCycles).append('\n')
            if (job.failureExplanation != null) append("failure=").append(job.failureExplanation).append('\n')
            if (job.changedFiles.isNotEmpty()) append("changedFiles=").append(job.changedFiles.joinToString(", ")).append('\n')
            append("objective=").append(job.objective.take(400)).append('\n')
            append("recent events:\n")
            events.forEach { append("  [").append(it.kind).append("] ").append(it.message.take(200)).append('\n') }
        }
        return ok(body)
    }
}

private class CompleteJobHandler(
    private val jobStore: JobStore,
) : ToolHandler {
    override val spec = ToolSpec(
        name = "complete_job",
        description = "Mark the engineering objective complete. Requires verification evidence: recorded build artifacts or explicit evidence file paths that exist.",
        parametersJson = """{"type":"object","properties":{"summary":{"type":"string","description":"What was done and verified"},"evidence":{"type":"array","items":{"type":"string"},"description":"Paths proving the result (artifacts, reports, screenshots)"}},"required":["summary"]}""",
        risk = RiskLevel.READ,
        category = ToolCategory.JOB,
    )

    override suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome {
        val summary = args.str("summary") ?: return fail("Missing 'summary'")
        val evidence = args.strArray("evidence")

        val artifacts = jobStore.artifactsForJob(ctx.jobId)
        val existingEvidence = evidence.filter { path ->
            val file = File(path).takeIf { it.isAbsolute } ?: runCatching {
                safeResolve(ctx.projectRoot, path)
            }.getOrNull()
            file?.exists() == true
        }

        return if (artifacts.isNotEmpty() || existingEvidence.isNotEmpty()) {
            val data = JsonObject().apply {
                addProperty("summary", summary)
                addProperty("artifactCount", artifacts.size)
            }
            ok(
                "Verification evidence accepted.\nsummary: $summary\n" +
                    "artifacts: ${artifacts.size}\n" +
                    "evidence files: ${existingEvidence.joinToString(", ").ifBlank { "(none listed)" }}",
                data,
            )
        } else {
            fail(
                "Completion rejected: no verification evidence. Run a build so artifacts are recorded, " +
                    "or pass existing file paths in 'evidence' (test reports, screenshots, logs). " +
                    "Summary was: $summary",
            )
        }
    }
}

// ------------------------------------------------------------- assembly

fun buildHandlers(deps: ToolDependencies): List<ToolHandler> = listOf(
    ListFilesHandler(),
    ReadFileHandler(),
    WriteFileHandler(),
    SearchFilesHandler(),
    GitStatusHandler(deps.commandRunner),
    RunCommandHandler(deps.commandRunner),
    RunGradleHandler(deps),
    ListArtifactsHandler(deps.jobStore),
    JobStatusHandler(deps.jobStore),
    CompleteJobHandler(deps.jobStore),
    DeviceListHandler(deps.deviceOps),
    DeviceInstallHandler(deps.deviceOps),
    DeviceLaunchHandler(deps.deviceOps),
    DeviceUninstallHandler(deps.deviceOps),
    DeviceLogcatHandler(deps.deviceOps),
    DeviceScreenshotHandler(deps.deviceOps),
    DeviceTestsHandler(deps.deviceOps),
    DeviceCrashesHandler(deps.deviceOps),
)
