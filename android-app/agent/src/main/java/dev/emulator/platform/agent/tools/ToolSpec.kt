package dev.emulator.platform.agent.tools

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import dev.emulator.platform.core.domain.ApprovalGate
import dev.emulator.platform.core.domain.ApprovalRequest
import dev.emulator.platform.core.domain.AuditEntry
import dev.emulator.platform.core.domain.AuditSink
import dev.emulator.platform.core.domain.RiskLevel

enum class ToolCategory { FILESYSTEM, TERMINAL, GIT, GRADLE, DEVICE, ARTIFACT, JOB }

data class ToolSpec(
    val name: String,
    val description: String,
    val parametersJson: String,
    val risk: RiskLevel,
    val category: ToolCategory,
    val destructive: Boolean = false,
)

data class ToolContext(
    val jobId: String,
    val projectId: String,
    val projectRoot: String,
)

data class ToolOutcome(
    val success: Boolean,
    val output: String,
    val dataJson: String? = null,
)

interface ToolHandler {
    val spec: ToolSpec
    suspend fun invoke(args: JsonObject, ctx: ToolContext): ToolOutcome
}

data class PermissionFlags(
    val read: Boolean = true,
    val write: Boolean = true,
    val exec: Boolean = true,
    val device: Boolean = true,
)

/**
 * Decides which tool groups may run and which commands always require
 * explicit user approval, even when the group is enabled.
 */
class PermissionPolicy(private val flags: () -> PermissionFlags) {

    fun allows(spec: ToolSpec): Boolean = when (spec.risk) {
        RiskLevel.READ -> flags().read
        RiskLevel.WRITE -> flags().write
        RiskLevel.EXEC -> flags().exec
        RiskLevel.DEVICE -> flags().device
        RiskLevel.DESTRUCTIVE -> true // always permitted, but gated by approval below
    }

    fun requiresApproval(spec: ToolSpec, args: JsonObject): Boolean {
        if (spec.destructive || spec.risk == RiskLevel.DESTRUCTIVE) return true
        if (spec.name == "run_command") {
            val command = args.get("command")?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
            return looksDestructive(command)
        }
        return false
    }

    companion object {
        private val destructivePatterns = listOf(
            // rm with recursive/force flags (covers -rf, -fr, -r, -f, -v -rf, …)
            Regex("""\brm\s+(-[a-zA-Z]*\s+)*-[a-zA-Z]*[rf]"""),
            Regex("""\brm\s+--recursive\b"""),
            Regex("""\bgit\s+push\b.*(\s--force\b|\s-f\b)"""),
            Regex("""\bgit\s+reset\s+--hard\b"""),
            Regex("""\bgit\s+clean\s+-[a-zA-Z]*f"""),
            Regex("""\bdd\s+if="""),
            Regex("""\bmkfs\b"""),
            Regex("""\badb\s+uninstall\b"""),
            Regex("""\buninstall\b\s+"""),
            Regex("""chmod\s+-R\s+777\s+/(\s|$)"""),
            Regex(""">\s*/dev/(sd|block)"""),
            Regex("""\bsudo\s+rm\b"""),
            Regex(""":\(\)\s*\{\s*:\|:&\s*\}\s*;"""),
            Regex("""\bdrop\s+table\b|\bdrop\s+database\b""", RegexOption.IGNORE_CASE),
            Regex("""\bgit\s+push\s+.*:\s*main\b"""),
        )

        fun looksDestructive(command: String): Boolean =
            destructivePatterns.any { it.containsMatchIn(command) }
    }
}

/** Registry of available tools with permission + approval enforcement. */
class ToolRegistry(
    handlers: List<ToolHandler>,
    private val permissionPolicy: PermissionPolicy,
    private val approvals: ApprovalGate,
    private val audit: AuditSink,
    private val now: () -> Long,
    private val newId: () -> String,
) {
    private val handlersByName: Map<String, ToolHandler> = handlers.associateBy { it.spec.name }

    val specs: List<ToolSpec> = handlers.map { it.spec }

    fun has(name: String): Boolean = handlersByName.containsKey(name)

    suspend fun invoke(name: String, argumentsJson: String, ctx: ToolContext): ToolOutcome {
        val handler = handlersByName[name]
            ?: return ToolOutcome(success = false, output = "Unknown tool '$name'. Available: ${specs.joinToString { it.name }}")
        val args: JsonObject = try {
            val parsed = JsonParser.parseString(argumentsJson.ifBlank { "{}" })
            if (parsed.isJsonObject) parsed.asJsonObject else JsonObject()
        } catch (_: Exception) {
            JsonObject()
        }
        val spec = handler.spec

        if (!permissionPolicy.allows(spec)) {
            audit.record(
                AuditEntry(now(), "agent", spec.name, ctx.jobId, allowed = false, detail = "disabled in settings"),
            )
            return ToolOutcome(
                success = false,
                output = "Permission denied: the '${spec.risk}' tool group is disabled in Settings → Tool permissions.",
            )
        }

        if (permissionPolicy.requiresApproval(spec, args)) {
            val summary = args.get("command")?.takeIf { it.isJsonPrimitive }?.asString
                ?: args.get("apkPath")?.takeIf { it.isJsonPrimitive }?.asString
                ?: args.get("packageName")?.takeIf { it.isJsonPrimitive }?.asString
                ?: spec.name
            val approved = approvals.requestApproval(
                ApprovalRequest(
                    id = newId(),
                    jobId = ctx.jobId,
                    toolName = spec.name,
                    summary = summary.take(200),
                    detail = "The agent requests a ${spec.risk} operation:\n$argumentsJson".take(1_500),
                    requestedAt = now(),
                ),
            )
            audit.record(
                AuditEntry(now(), "agent", spec.name, ctx.jobId, allowed = approved, detail = "approval=$approved"),
            )
            if (!approved) {
                return ToolOutcome(success = false, output = "User denied this operation.")
            }
        }

        return try {
            handler.invoke(args, ctx)
        } catch (error: SecurityException) {
            ToolOutcome(success = false, output = "Blocked: ${error.message}")
        } catch (error: Exception) {
            ToolOutcome(success = false, output = "Tool '${spec.name}' failed: ${error.message ?: error::class.java.simpleName}")
        }
    }
}
