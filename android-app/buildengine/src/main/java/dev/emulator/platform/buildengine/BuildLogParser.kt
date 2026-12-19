package dev.emulator.platform.buildengine

/**
 * Pure Gradle console output parsing: extracts the executing task for
 * progress reporting and a concise root-cause summary for failures.
 */
object BuildLogParser {

    private val taskLine = Regex("""^>\s*Task\s+(:\S+)""")
    private val failedTaskLine = Regex("""Execution failed for task '(:\S+)'""")
    private val whatWentWrong = Regex("""^\*?\s*What went wrong:\s*$""")

    /** Returns the task path for `> Task :module:task` progress lines. */
    fun taskFromLine(line: String): String? =
        taskLine.find(line)?.groupValues?.get(1)

    /** Returns the failing task for `Execution failed for task ':x'` lines. */
    fun failedTaskFromLine(line: String): String? =
        failedTaskLine.find(line)?.groupValues?.get(1)

    /**
     * Builds a short failure explanation from a captured log:
     * failing task (when known) plus the "What went wrong" section or the
     * first `FAILURE:` block. Returns null when no failure is present.
     */
    fun summarizeFailure(lines: List<String>): String? {
        if (lines.isEmpty() || !containsFailure(lines)) return null
        val failedTask = lines.firstNotNullOfOrNull { failedTaskFromLine(it) }

        val whatIdx = lines.indexOfLast { whatWentWrong.matches(it.trim()) }
        val whatDetail = if (whatIdx >= 0) {
            lines.drop(whatIdx + 1)
                .takeWhile { it.isNotBlank() && !it.startsWith(">") && !it.startsWith("* Try:") }
                .joinToString("\n")
                .trim()
        } else {
            ""
        }

        val detail = if (whatDetail.isNotBlank()) {
            whatDetail
        } else {
            val failureIdx = lines.indexOfLast { it.startsWith("FAILURE:") }
            if (failureIdx >= 0) {
                lines.drop(failureIdx)
                    .takeWhile { !it.startsWith("* Try:") && !it.startsWith("* Get more help") }
                    .joinToString("\n")
                    .trim()
            } else {
                lines.takeLast(12).joinToString("\n").trim()
            }
        }

        val compilerError = lines.firstOrNull { it.startsWith("e: ") }?.trim()

        val summary = buildString {
            if (failedTask != null) append("Task ").append(failedTask).append(" failed. ")
            if (compilerError != null) append(compilerError).append(' ')
            append(detail)
        }.trim()

        return summary.ifBlank { null }?.take(1_500)
    }

    /** True when the captured output contains a Gradle failure marker. */
    fun containsFailure(lines: List<String>): Boolean =
        lines.any { it.startsWith("FAILURE:") || failedTaskFromLine(it) != null }
}
