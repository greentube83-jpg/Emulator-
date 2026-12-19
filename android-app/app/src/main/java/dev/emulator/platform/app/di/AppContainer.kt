package dev.emulator.platform.app.di

import android.content.Context
import dev.emulator.platform.agent.AgentEngine
import dev.emulator.platform.agent.AgentLimits
import dev.emulator.platform.agent.PromptBuilder
import dev.emulator.platform.agent.provider.OpenAiCompatProvider
import dev.emulator.platform.agent.provider.ProviderSettings
import dev.emulator.platform.agent.tools.PermissionFlags
import dev.emulator.platform.agent.tools.PermissionPolicy
import dev.emulator.platform.agent.tools.ToolDependencies
import dev.emulator.platform.agent.tools.ToolRegistry
import dev.emulator.platform.agent.tools.buildHandlers
import dev.emulator.platform.app.worker.EngineeringJobWorker
import dev.emulator.platform.backend.WorkerClient
import dev.emulator.platform.backend.WorkerCommandRunner
import dev.emulator.platform.backend.WorkerStatusSource
import dev.emulator.platform.buildengine.GradleBuildEngine
import dev.emulator.platform.buildengine.ReleaseSigner
import dev.emulator.platform.core.data.db.EmulatorDatabase
import dev.emulator.platform.core.data.repo.JobStoreImpl
import dev.emulator.platform.core.data.repo.ProjectStoreImpl
import dev.emulator.platform.core.data.settings.SecretKeys
import dev.emulator.platform.core.data.settings.SettingsStore
import dev.emulator.platform.core.domain.StatusSource
import dev.emulator.platform.devicelab.DeviceLabService
import dev.emulator.platform.terminal.LocalShRunner
import java.io.File
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Manual dependency container for the whole application. One instance is
 * created by [dev.emulator.platform.app.EmulatorApp] and shared by the UI
 * and WorkManager jobs.
 */
class AppContainer(context: Context) {

    private val appContext = context.applicationContext

    val newId: () -> String = { UUID.randomUUID().toString() }
    val now: () -> Long = { System.currentTimeMillis() }

    // Persistence
    val db = EmulatorDatabase.get(appContext)
    val jobStore = JobStoreImpl(db.jobDao(), db.jobEventDao(), db.artifactDao())
    val projectStore = ProjectStoreImpl(db.projectDao())
    val settings = SettingsStore(appContext)

    // Backend
    val workerClient = WorkerClient()
    val statusSource: StatusSource = WorkerStatusSource(workerClient)

    // Runtime caches refreshed from settings
    @Volatile
    var preferWorkerExec: Boolean = true

    @Volatile
    var localShellPath: String = "sh"

    @Volatile
    var permissionFlags: PermissionFlags = PermissionFlags()

    @Volatile
    var agentLimits: AgentLimits = AgentLimits()

    @Volatile
    var providerConfig: ProviderSettings = ProviderSettings(
        baseUrl = "http://127.0.0.1:11434/v1",
        apiKey = null,
        model = "qwen2.5-coder:7b",
        temperature = 0.2,
        timeoutMs = 120_000,
        contextLimit = 16_384,
    )

    // Execution
    private val localRunner = LocalShRunner(shellPath = { localShellPath })
    private val workerRunner = WorkerCommandRunner(workerClient)
    val commandRunner = RoutingCommandRunner({ preferWorkerExec }, workerRunner, localRunner)
    val buildEngine = GradleBuildEngine(commandRunner, settings, newId, now)
    val releaseSigner = ReleaseSigner(commandRunner, settings)
    val deviceLab = DeviceLabService(workerClient, localRunner, { "adb" }, {
        File(appContext.filesDir, "screenshots")
    })

    // Approvals + audit
    val approvals = InAppApprovalGate()
    val audit = FileAuditSink(File(appContext.filesDir, "audit.log"))

    // Agent
    private val toolDependencies = ToolDependencies(
        commandRunner = commandRunner,
        buildRunner = buildEngine,
        deviceOps = deviceLab,
        jobStore = jobStore,
        environment = settings,
    )
    private val permissionPolicy = PermissionPolicy { permissionFlags }
    val toolRegistry = ToolRegistry(
        handlers = buildHandlers(toolDependencies),
        permissionPolicy = permissionPolicy,
        approvals = approvals,
        audit = audit,
        now = now,
        newId = newId,
    )
    val promptBuilder = PromptBuilder(projectStore)
    val engine = AgentEngine(
        providerFactory = { providerSettings -> OpenAiCompatProvider(providerSettings) },
        providerSettings = { providerConfig },
        limits = { agentLimits },
        registry = toolRegistry,
        store = jobStore,
        promptBuilder = promptBuilder,
        audit = audit,
        now = now,
        newId = newId,
    )

    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    init {
        // Keep worker client, permissions and provider configuration in sync
        // with persisted settings (including decrypted secrets).
        scope.launch {
            settings.settings.collect { s ->
                workerClient.configure(s.workerBaseUrl, settings.getSecret(SecretKeys.WORKER_TOKEN))
                preferWorkerExec = s.preferWorkerExec
                localShellPath = s.localShellPath
                permissionFlags = PermissionFlags(
                    read = s.allowReadTools,
                    write = s.allowWriteTools,
                    exec = s.allowExecTools,
                    device = s.allowDeviceTools,
                )
                agentLimits = AgentLimits(
                    maxIterations = s.maxToolIterations,
                    maxRepairCycles = s.maxRepairCycles,
                )
                providerConfig = ProviderSettings(
                    baseUrl = s.aiBaseUrl,
                    apiKey = settings.getSecret(SecretKeys.AI_API_KEY),
                    model = s.aiModel,
                    temperature = s.aiTemperature,
                    timeoutMs = s.aiTimeoutMs,
                    contextLimit = s.aiContextLimit,
                )
            }
        }

        // Continue interrupted engineering jobs after an application restart.
        scope.launch {
            val unfinished = runCatching { db.jobDao().unfinished() }.getOrDefault(emptyList())
            unfinished
                .filter { record ->
                    record.state !in setOf("PAUSED", "BLOCKED", "CANCELLED", "COMPLETED")
                }
                .forEach { record -> EngineeringJobWorker.enqueue(appContext, record.id) }
        }
    }

    fun logDir(): File = settings.logDir()

    fun screenshotsDir(): File = File(appContext.filesDir, "screenshots").apply { mkdirs() }

    fun auditLogPath(): String = audit.path()
}
