package dev.emulator.platform.core.domain

/** A local Android project the agent works on. */
data class ProjectRef(
    val id: String,
    val name: String,
    val rootPath: String,
    val vcsRootPath: String? = null,
    val lastCommit: String? = null,
    val addedAt: Long = 0L,
    val isolatedWorkspace: Boolean = true,
)

enum class JobEventKind {
    STATE, PLAN, NOTE, COMMAND, TOOL, FAILURE, APPROVAL, ARTIFACT, STATUS
}

/** One durable line in a job's history (also used as the resume transcript). */
data class JobEventRecord(
    val id: String,
    val jobId: String,
    val at: Long,
    val kind: JobEventKind,
    val message: String,
    val dataJson: String? = null,
)

data class CommandRecord(
    val id: String,
    val command: String,
    val cwd: String,
    val exitCode: Int?,
    val timedOut: Boolean,
    val durationMs: Long,
    val stdoutTail: String,
    val stderrTail: String,
    val at: Long,
)

data class ArtifactRef(
    val id: String,
    val jobId: String?,
    val path: String,
    val type: String,
    val sha256: String,
    val sizeBytes: Long,
    val createdAt: Long,
)

data class EngineeringJob(
    val id: String,
    val objective: String,
    val projectId: String,
    val state: JobState,
    val createdAt: Long,
    val updatedAt: Long,
    val sourceCommit: String? = null,
    val changedFiles: List<String> = emptyList(),
    val failureExplanation: String? = null,
    val checkpointJson: String? = null,
    val repairCycles: Int = 0,
    val lastBuildId: String? = null,
    val currentStep: String? = null,
)

// ---------------------------------------------------------------- ports ----

enum class ShellKind { LOCAL_SH, WORKER_UBUNTU, WORKER_TERMUX }

data class CommandRequest(
    val command: String,
    val cwd: String? = null,
    val env: Map<String, String> = emptyMap(),
    val timeoutMs: Long = 60_000,
    val maxOutputBytes: Int = 512 * 1024,
    val shell: ShellKind = ShellKind.LOCAL_SH,
    val jobId: String? = null,
)

data class CommandResult(
    val command: String,
    val exitCode: Int,
    val timedOut: Boolean,
    val stdout: String,
    val stderr: String,
    val truncated: Boolean,
    val durationMs: Long,
) {
    val success: Boolean get() = exitCode == 0 && !timedOut

    fun tail(maxChars: Int = 4_000): String {
        val text = (stdout + "\n" + stderr).trim()
        return if (text.length <= maxChars) text else text.takeLast(maxChars)
    }
}

/** Executes shell commands in the local app sandbox or through the worker. */
interface CommandRunner {
    val shellKind: ShellKind
    suspend fun exec(
        request: CommandRequest,
        onOutput: ((line: String, isError: Boolean) -> Unit)? = null,
    ): CommandResult
}

data class BuildRequest(
    val jobId: String,
    val projectPath: String,
    val tasks: List<String>,
    val logDir: String,
    val extraArgs: List<String> = emptyList(),
    val env: Map<String, String> = emptyMap(),
    val timeoutMs: Long = 20 * 60_000,
)

data class BuildProgress(
    val phase: String,
    val detail: String,
    val elapsedMs: Long,
)

data class BuildOutcome(
    val buildId: String,
    val success: Boolean,
    val exitCode: Int,
    val logPath: String,
    val currentTask: String?,
    val artifacts: List<ArtifactRef>,
    val failureSummary: String?,
    val durationMs: Long,
)

/** Drives Gradle builds asynchronously with real process state. */
interface BuildRunner {
    suspend fun run(request: BuildRequest, onProgress: (BuildProgress) -> Unit): BuildOutcome
}

data class DeviceRef(
    val serial: String,
    val model: String?,
    val apiLevel: String?,
    val state: String,
)

data class DeviceOpResult(
    val ok: Boolean,
    val label: String,
    val detail: String,
    val dataPath: String? = null,
    val unavailableReason: String? = null,
)

/** Real-device operations; implementations must report limits honestly. */
interface DeviceOps {
    /** Human-readable capability report, e.g. "worker connected" or why unavailable. */
    suspend fun availability(): String
    suspend fun listDevices(): List<DeviceRef>
    suspend fun install(apkPath: String, serial: String? = null): DeviceOpResult
    suspend fun launch(packageName: String, serial: String? = null): DeviceOpResult
    suspend fun uninstall(packageName: String, serial: String? = null): DeviceOpResult
    suspend fun logcat(packageName: String? = null, serial: String? = null, clear: Boolean = false): String
    suspend fun screenshot(serial: String? = null): DeviceOpResult
    suspend fun runInstrumentation(packageName: String, serial: String? = null): DeviceOpResult
    suspend fun crashReport(serial: String? = null): String
}

enum class RiskLevel { READ, WRITE, EXEC, DEVICE, DESTRUCTIVE }

data class ApprovalRequest(
    val id: String,
    val jobId: String?,
    val toolName: String,
    val summary: String,
    val detail: String,
    val requestedAt: Long,
)

/** Blocks until the user approves/denies a risky tool invocation. */
interface ApprovalGate {
    val pending: kotlinx.coroutines.flow.StateFlow<ApprovalRequest?>
    suspend fun requestApproval(request: ApprovalRequest): Boolean
    fun resolve(approvalId: String, approved: Boolean)
}

data class AuditEntry(
    val at: Long,
    val actor: String,
    val action: String,
    val target: String,
    val allowed: Boolean,
    val detail: String,
)

interface AuditSink {
    suspend fun record(entry: AuditEntry)
}

interface JobStore {
    fun observeJobs(): kotlinx.coroutines.flow.Flow<List<EngineeringJob>>
    fun observeEvents(jobId: String): kotlinx.coroutines.flow.Flow<List<JobEventRecord>>
    suspend fun getJob(jobId: String): EngineeringJob?
    suspend fun saveJob(job: EngineeringJob)
    suspend fun addEvent(event: JobEventRecord)
    fun observeArtifacts(): kotlinx.coroutines.flow.Flow<List<ArtifactRef>>
    suspend fun addArtifact(artifact: ArtifactRef)
    suspend fun artifactsForJob(jobId: String): List<ArtifactRef>
}

interface ProjectStore {
    fun observeProjects(): kotlinx.coroutines.flow.Flow<List<ProjectRef>>
    suspend fun getProject(projectId: String): ProjectRef?
    suspend fun upsertProject(project: ProjectRef)
    suspend fun deleteProject(projectId: String)
}

data class BuildEnvironment(
    val javaHome: String?,
    val androidHome: String?,
    val gradleUserHome: String?,
    val workerBaseUrl: String,
    val workerToken: String?,
    val preferWorkerExec: Boolean,
    val logDir: String,
    val localShellPath: String,
)

/** Supplies the resolved build/exec environment (from encrypted settings). */
interface EnvironmentProvider {
    suspend fun environment(): BuildEnvironment
}

data class ServiceStatus(
    val workerReachable: Boolean,
    val workerVersion: String?,
    val javaVersion: String?,
    val sdkPath: String?,
    val freeStorageBytes: Long?,
    val detail: String,
)

interface StatusSource {
    suspend fun status(): ServiceStatus
}
