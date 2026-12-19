package dev.emulator.platform.app.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.emulator.platform.app.EmulatorApp
import dev.emulator.platform.app.worker.EngineeringJobWorker
import dev.emulator.platform.buildengine.BuildOutcome
import dev.emulator.platform.core.data.settings.AppSettings
import dev.emulator.platform.core.data.settings.SecretKeys
import dev.emulator.platform.core.data.settings.SettingsStore
import dev.emulator.platform.core.domain.ArtifactRef
import dev.emulator.platform.core.domain.BuildProgress
import dev.emulator.platform.core.domain.BuildRequest
import dev.emulator.platform.core.domain.CommandRequest
import dev.emulator.platform.core.domain.DeviceRef
import dev.emulator.platform.core.domain.EngineeringJob
import dev.emulator.platform.core.domain.JobEventKind
import dev.emulator.platform.core.domain.JobEventRecord
import dev.emulator.platform.core.domain.JobState
import dev.emulator.platform.core.domain.JobStateMachine
import dev.emulator.platform.core.domain.ProjectRef
import dev.emulator.platform.core.domain.ServiceStatus
import java.io.File
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class TerminalLine(val text: String, val isError: Boolean = false)

data class BuildUiState(
    val projectName: String,
    val tasks: List<String>,
    val running: Boolean,
    val phase: String,
    val detail: String,
    val elapsedMs: Long,
    val outcome: BuildOutcome?,
    val logPath: String?,
)

data class SignUiState(
    val running: Boolean,
    val message: String,
    val certificateSha256: String? = null,
)

/**
 * One activity-scoped ViewModel shared by every screen: exposes persisted
 * state as Flows and owns all long-running actions (agent jobs, terminal,
 * builds, device operations, settings).
 */
class EmulatorViewModel(application: Application) : AndroidViewModel(application) {

    private val container = (application as EmulatorApp).container

    // ---------------------------------------------------------- observed

    val jobs: StateFlow<List<EngineeringJob>> = container.jobStore.observeJobs()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val projects: StateFlow<List<ProjectRef>> = container.projectStore.observeProjects()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val artifacts: StateFlow<List<ArtifactRef>> = container.jobStore.observeArtifacts()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val settings: StateFlow<AppSettings> = container.settings.settings
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), AppSettings())

    val pendingApproval = container.approvals.pending

    private val _serviceStatus = MutableStateFlow<ServiceStatus?>(null)
    val serviceStatus: StateFlow<ServiceStatus?> = _serviceStatus

    private val _selectedJobId = MutableStateFlow<String?>(null)
    val selectedJobId: StateFlow<String?> = _selectedJobId

    private val _notice = MutableStateFlow<String?>(null)
    val notice: StateFlow<String?> = _notice

    // ---------------------------------------------------------- terminal

    private val _terminalLines = MutableStateFlow<List<TerminalLine>>(emptyList())
    val terminalLines: StateFlow<List<TerminalLine>> = _terminalLines

    private val _terminalRunning = MutableStateFlow(false)
    val terminalRunning: StateFlow<Boolean> = _terminalRunning

    private var terminalJob: Job? = null

    // ------------------------------------------------------ build centre

    private val _buildState = MutableStateFlow<BuildUiState?>(null)
    val buildState: StateFlow<BuildUiState?> = _buildState

    private var buildJob: Job? = null

    private val _signState = MutableStateFlow<SignUiState?>(null)
    val signState: StateFlow<SignUiState?> = _signState

    // -------------------------------------------------------- device lab

    private val _devices = MutableStateFlow<List<DeviceRef>>(emptyList())
    val devices: StateFlow<List<DeviceRef>> = _devices

    private val _deviceAvailability = MutableStateFlow("not checked yet")
    val deviceAvailability: StateFlow<String> = _deviceAvailability

    private val _deviceLog = MutableStateFlow("")
    val deviceLog: StateFlow<String> = _deviceLog

    private val _deviceBusy = MutableStateFlow(false)
    val deviceBusy: StateFlow<Boolean> = _deviceBusy

    init {
        refreshStatus()
        refreshDevices()
    }

    fun eventsFor(jobId: String?): Flow<List<JobEventRecord>> =
        jobId?.let { container.jobStore.observeEvents(it) } ?: flowOf(emptyList())

    // ---------------------------------------------------------- service

    fun refreshStatus() {
        viewModelScope.launch {
            _serviceStatus.value = container.statusSource.status()
        }
    }

    fun refreshDevices() {
        viewModelScope.launch {
            _deviceAvailability.value = container.deviceLab.availability()
            _devices.value = container.deviceLab.listDevices()
        }
    }

    fun showNotice(message: String) {
        _notice.value = message
    }

    fun clearNotice() {
        _notice.value = null
    }

    // ------------------------------------------------------------ jobs

    fun startJob(objective: String) {
        val trimmed = objective.trim()
        if (trimmed.isEmpty()) {
            showNotice("Describe the engineering objective first.")
            return
        }
        val projectId = settings.value.currentProjectId ?: projects.value.firstOrNull()?.id
        if (projectId == null) {
            showNotice("Import a project first (Projects screen).")
            return
        }
        viewModelScope.launch {
            val timestamp = System.currentTimeMillis()
            val job = EngineeringJob(
                id = container.newId(),
                objective = trimmed,
                projectId = projectId,
                state = JobState.QUEUED,
                createdAt = timestamp,
                updatedAt = timestamp,
            )
            container.jobStore.saveJob(job)
            container.jobStore.addEvent(
                JobEventRecord(
                    id = container.newId(),
                    jobId = job.id,
                    at = timestamp,
                    kind = JobEventKind.NOTE,
                    message = "Job queued: ${trimmed.take(300)}",
                ),
            )
            EngineeringJobWorker.enqueue(getApplication<Application>(), job.id)
            _selectedJobId.value = job.id
        }
    }

    fun selectJob(jobId: String?) {
        _selectedJobId.value = jobId
    }

    fun pauseJob(jobId: String) {
        viewModelScope.launch {
            val job = container.jobStore.getJob(jobId) ?: return@launch
            if (JobState.canTransition(job.state, JobState.PAUSED)) {
                container.jobStore.saveJob(
                    JobStateMachine.transition(job, JobState.PAUSED, System.currentTimeMillis(), "paused by user"),
                )
            }
            EngineeringJobWorker.cancel(getApplication<Application>(), jobId)
        }
    }

    fun resumeJob(jobId: String) {
        viewModelScope.launch {
            val job = container.jobStore.getJob(jobId) ?: return@launch
            if (job.state == JobState.PAUSED || job.state == JobState.BLOCKED) {
                val queued = JobStateMachine.transition(job, JobState.QUEUED, System.currentTimeMillis(), "resumed by user")
                container.jobStore.saveJob(queued)
            }
            EngineeringJobWorker.enqueue(getApplication<Application>(), jobId)
            _selectedJobId.value = jobId
        }
    }

    fun cancelJob(jobId: String) {
        viewModelScope.launch {
            val job = container.jobStore.getJob(jobId) ?: return@launch
            if (!job.state.isTerminal) {
                container.jobStore.saveJob(
                    JobStateMachine.transition(job, JobState.CANCELLED, System.currentTimeMillis(), "cancelled by user"),
                )
            }
            EngineeringJobWorker.cancel(getApplication<Application>(), jobId)
        }
    }

    fun resolveApproval(approved: Boolean) {
        val pending = pendingApproval.value ?: return
        container.approvals.resolve(pending.id, approved)
    }

    // --------------------------------------------------------- projects

    fun addProject(name: String, rootPath: String) {
        val path = rootPath.trim()
        viewModelScope.launch {
            val dir = File(path)
            if (!dir.isDirectory) {
                showNotice("Directory not found: $path")
                return@launch
            }
            val project = ProjectRef(
                id = container.newId(),
                name = name.trim().ifBlank { dir.name },
                rootPath = dir.absolutePath,
                vcsRootPath = if (File(dir, ".git").exists()) dir.absolutePath else null,
                addedAt = System.currentTimeMillis(),
            )
            container.projectStore.upsertProject(project)
            if (settings.value.currentProjectId == null) {
                setCurrentProject(project.id)
            }
            showNotice("Imported project ${project.name}")
        }
    }

    fun removeProject(projectId: String) {
        viewModelScope.launch {
            container.projectStore.deleteProject(projectId)
            if (settings.value.currentProjectId == projectId) {
                setCurrentProject(null)
            }
        }
    }

    fun setCurrentProject(projectId: String?) {
        viewModelScope.launch {
            container.settings.update { it.copy(currentProjectId = projectId) }
        }
    }

    // --------------------------------------------------------- terminal

    fun runCommand(command: String, cwd: String?) {
        val trimmed = command.trim()
        if (trimmed.isEmpty() || _terminalRunning.value) return
        terminalJob?.cancel()
        _terminalLines.value = listOf(TerminalLine("\$ $trimmed"))
        _terminalRunning.value = true

        terminalJob = viewModelScope.launch {
            val workspace = File(getApplication<Application>().filesDir, "workspace").apply { mkdirs() }
            val request = CommandRequest(
                command = trimmed,
                cwd = cwd?.takeIf { File(it).isDirectory } ?: workspace.absolutePath,
                timeoutMs = 10 * 60_000,
                maxOutputBytes = 1_048_576,
            )
            val result = container.commandRunner.exec(request) { line, isError ->
                _terminalLines.update { current -> (current + TerminalLine(line, isError)).takeLast(2_000) }
            }
            _terminalLines.update { current ->
                (
                    current + TerminalLine(
                        "--- exit ${result.exitCode}${if (result.timedOut) " (timeout)" else ""} in ${result.durationMs}ms ---",
                        result.exitCode != 0,
                    )
                ).takeLast(2_000)
            }
            _terminalRunning.value = false
        }
    }

    fun cancelCommand() {
        terminalJob?.cancel()
        terminalJob = null
        _terminalRunning.value = false
        _terminalLines.update { (it + TerminalLine("--- cancelled ---", true)).takeLast(2_000) }
    }

    fun clearTerminal() {
        _terminalLines.value = emptyList()
    }

    // ------------------------------------------------------------- build

    fun runBuild(projectId: String, tasks: List<String>) {
        if (tasks.isEmpty() || buildState.value?.running == true) return
        buildJob?.cancel()
        buildJob = viewModelScope.launch {
            val project = container.projectStore.getProject(projectId)
            if (project == null) {
                showNotice("Project not found.")
                return@launch
            }
            _buildState.value = BuildUiState(
                projectName = project.name,
                tasks = tasks,
                running = true,
                phase = "STARTING",
                detail = "launching gradle",
                elapsedMs = 0,
                outcome = null,
                logPath = null,
            )
            val env = container.settings.environment()
            val outcome = container.buildEngine.run(
                BuildRequest(
                    jobId = "adhoc-${container.newId()}",
                    projectPath = project.rootPath,
                    tasks = tasks,
                    logDir = env.logDir,
                ),
            ) { progress: BuildProgress ->
                _buildState.update { state ->
                    state?.copy(phase = progress.phase, detail = progress.detail, elapsedMs = progress.elapsedMs)
                }
            }
            outcome.artifacts.forEach { artifact ->
                container.jobStore.addArtifact(artifact.copy(jobId = null))
            }
            _buildState.value = BuildUiState(
                projectName = project.name,
                tasks = tasks,
                running = false,
                phase = if (outcome.success) "DONE" else "FAILED",
                detail = outcome.failureSummary ?: "exit ${outcome.exitCode}",
                elapsedMs = outcome.durationMs,
                outcome = outcome,
                logPath = outcome.logPath,
            )
        }
    }

    fun cancelBuild() {
        buildJob?.cancel()
        _buildState.update { it?.copy(running = false, phase = "CANCELLED") }
    }

    fun signRelease(apkPath: String) {
        viewModelScope.launch {
            val current = settings.value
            val storePath = current.signingStorePath
            val keyAlias = current.signingKeyAlias
            if (storePath.isNullOrBlank() || keyAlias.isNullOrBlank()) {
                _signState.value = SignUiState(false, "Configure keystore path and key alias in Settings → Signing.")
                return@launch
            }
            val storePassword = container.settings.getSecret(SecretKeys.SIGNING_STORE_PASSWORD)
            val keyPassword = container.settings.getSecret(SecretKeys.SIGNING_KEY_PASSWORD) ?: storePassword
            if (storePassword == null) {
                _signState.value = SignUiState(false, "Store password not saved in Settings → Signing.")
                return@launch
            }
            _signState.value = SignUiState(true, "Signing…")
            val outcome = container.releaseSigner.sign(
                apkPath = apkPath,
                storePath = storePath,
                storePassword = storePassword,
                keyAlias = keyAlias,
                keyPassword = keyPassword ?: storePassword,
            )
            _signState.value = SignUiState(
                running = false,
                message = outcome.detail,
                certificateSha256 = outcome.certificateSha256,
            )
        }
    }

    // ----------------------------------------------------------- device

    fun deviceInstall(apkPath: String) = deviceAction("install") { container.deviceLab.install(apkPath.trim()) }

    fun deviceLaunch(packageName: String) = deviceAction("launch") { container.deviceLab.launch(packageName.trim()) }

    fun deviceUninstall(packageName: String) = deviceAction("uninstall") { container.deviceLab.uninstall(packageName.trim()) }

    fun deviceScreenshot() = deviceAction("screenshot") { container.deviceLab.screenshot() }

    fun deviceTests(packageName: String) = deviceAction("tests") { container.deviceLab.runInstrumentation(packageName.trim()) }

    fun deviceLogcat(packageName: String?, clear: Boolean) {
        viewModelScope.launch {
            _deviceBusy.value = true
            try {
                _deviceLog.value = container.deviceLab.logcat(
                    packageName = packageName?.trim()?.takeIf { it.isNotEmpty() },
                    clear = clear,
                )
            } finally {
                _deviceBusy.value = false
            }
        }
    }

    fun deviceCrashes() {
        viewModelScope.launch {
            _deviceBusy.value = true
            try {
                _deviceLog.value = container.deviceLab.crashReport()
            } finally {
                _deviceBusy.value = false
            }
        }
    }

    private fun deviceAction(label: String, action: suspend () -> dev.emulator.platform.core.domain.DeviceOpResult) {
        viewModelScope.launch {
            _deviceBusy.value = true
            try {
                val result = action()
                val message = buildString {
                    append(if (result.ok) "OK" else "FAILED").append(" — ").append(result.label)
                    if (result.detail.isNotBlank()) append("\n").append(result.detail)
                    if (result.dataPath != null) append("\n").append(result.dataPath)
                    if (result.unavailableReason != null) append("\n").append(result.unavailableReason)
                }
                _deviceLog.value = message
                if (result.label == "UNINSTALL") showNotice(message.lines().first())
            } finally {
                _deviceBusy.value = false
                refreshDevices()
            }
        }
    }

    // --------------------------------------------------------- settings

    fun updateSettings(transform: (AppSettings) -> AppSettings) {
        viewModelScope.launch {
            container.settings.update(transform)
        }
    }

    fun setSecret(name: String, value: String) {
        viewModelScope.launch {
            container.settings.setSecret(name, value)
        }
    }

    fun settingsStore(): SettingsStore = container.settings

    fun auditLogPath(): String = container.auditLogPath()
}
