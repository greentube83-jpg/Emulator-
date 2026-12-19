package dev.emulator.platform.agent

import dev.emulator.platform.core.domain.EngineeringJob
import dev.emulator.platform.core.domain.ProjectStore
import java.io.File

data class ProjectInfo(
    val name: String,
    val rootPath: String,
    val listing: String,
    val lastCommit: String?,
    val hasGradleWrapper: Boolean,
    val isGitRepo: Boolean,
)

/**
 * Builds the agent's system prompt and gathers lightweight project
 * understanding (structure listing) before the first model call.
 */
class PromptBuilder(
    private val projects: ProjectStore,
) {

    suspend fun projectInfo(projectId: String): ProjectInfo? {
        val project = projects.getProject(projectId) ?: return null
        val root = File(project.rootPath)
        if (!root.isDirectory) {
            return ProjectInfo(
                name = project.name,
                rootPath = project.rootPath,
                listing = "(project directory is not accessible from this device)",
                lastCommit = project.lastCommit,
                hasGradleWrapper = false,
                isGitRepo = false,
            )
        }
        val entries = root.listFiles()
            ?.filterNot { it.name.startsWith(".") && it.name != ".gitignore" }
            ?.filterNot { it.name == "build" || it.name == ".gradle" }
            ?.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() }))
            ?.take(60)
            ?.joinToString("\n") { if (it.isDirectory) "${it.name}/" else it.name }
            .orEmpty()
            .ifBlank { "(empty directory)" }

        return ProjectInfo(
            name = project.name,
            rootPath = project.rootPath,
            listing = entries,
            lastCommit = project.lastCommit,
            hasGradleWrapper = File(root, "gradlew").isFile,
            isGitRepo = File(root, ".git").exists(),
        )
    }

    fun systemPrompt(job: EngineeringJob, info: ProjectInfo?): String = buildString {
        appendLine("You are Emulator's autonomous Android engineering agent running on a Samsung Galaxy S24. ")
        appendLine("You perform real engineering work through tools: inspecting files, editing source, running shell commands and Gradle builds, and testing on the connected device.")
        appendLine()
        appendLine("PROJECT")
        appendLine("name: ${info?.name ?: job.projectId}")
        appendLine("root: ${info?.rootPath ?: "unknown"}")
        if (info != null) {
            appendLine("gradle wrapper: ${info.hasGradleWrapper}; git: ${info.isGitRepo}; last commit: ${info.lastCommit ?: "n/a"}")
            appendLine("top-level structure:")
            appendLine(info.listing)
        }
        appendLine()
        appendLine("OBJECTIVE")
        appendLine(job.objective)
        appendLine()
        appendLine("RULES")
        appendLine("1. Use tools for all actions. Never claim work you did not do with a tool result in hand.")
        appendLine("2. Work inside the project root only. Never touch paths outside the workspace.")
        appendLine("3. Understand first (list_files, read_file, git_status), then implement (write_file), then verify with run_gradle.")
        appendLine("4. When a build or test fails, read the failure, fix the root cause, and rebuild. Never mask errors or weaken checks just to pass.")
        appendLine("5. Run the smallest useful Gradle task first (for example assembleDebug), not a full clean build, unless needed.")
        appendLine("6. Only call complete_job with real verification evidence (build artifacts recorded by run_gradle, or evidence file paths that exist).")
        appendLine("7. If the environment cannot do something (no device, no worker, no network), say so plainly and continue with what is possible.")
        appendLine("8. Keep responses short. Prefer tool calls over prose. One step at a time.")
        appendLine()
        appendLine("Available tools: list_files, read_file, write_file, search_files, git_status, run_command, run_gradle, list_artifacts, job_status, complete_job, device_list, device_install, device_launch, device_uninstall, device_logcat, device_screenshot, device_tests, device_crashes.")
    }

    fun initialUser(job: EngineeringJob, info: ProjectInfo?): String = buildString {
        appendLine("Engineering objective:")
        appendLine(job.objective)
        appendLine()
        append("Project: ${info?.name ?: job.projectId} at ${info?.rootPath ?: "unknown"}. ")
        appendLine("Start by understanding the project structure and the code relevant to the objective, then plan, implement, build, and verify.")
        if (job.changedFiles.isNotEmpty()) {
            appendLine("Previously changed files: ${job.changedFiles.joinToString(", ")}")
        }
    }

    /** Short nudge when the model replies with text but no tool calls. */
    fun continueNudge(): String =
        "Continue with tools. Make concrete progress on the objective now " +
            "(inspect, edit, build, or verify). Call complete_job only when you have real evidence."
}
