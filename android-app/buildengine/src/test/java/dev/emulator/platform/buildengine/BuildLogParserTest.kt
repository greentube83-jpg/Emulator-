package dev.emulator.platform.buildengine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BuildLogParserTest {

    @Test
    fun `extracts task path from progress lines`() {
        assertEquals(":app:compileDebugKotlin", BuildLogParser.taskFromLine("> Task :app:compileDebugKotlin"))
        assertEquals(":app:assembleDebug", BuildLogParser.taskFromLine("> Task :app:assembleDebug UP-TO-DATE"))
        assertNull(BuildLogParser.taskFromLine("BUILD SUCCESSFUL in 12s"))
    }

    @Test
    fun `extracts failing task`() {
        assertEquals(
            ":app:compileDebugKotlin",
            BuildLogParser.failedTaskFromLine("Execution failed for task ':app:compileDebugKotlin'."),
        )
        assertNull(BuildLogParser.failedTaskFromLine("> Task :app:testDebugUnitTest"))
    }

    private val failingLog = listOf(
        "> Task :app:compileDebugKotlin",
        "e: file:///project/src/Main.kt:10:1 Unresolved reference: missing",
        "",
        "* What went wrong:",
        "Execution failed for task ':app:compileDebugKotlin'.",
        "> Compilation error; see the compiler output for details.",
        "",
        "* Try:",
        "Run with --stacktrace option to get the stack trace.",
    )

    @Test
    fun `summarizes failure with task and cause`() {
        val summary = BuildLogParser.summarizeFailure(failingLog)!!
        assertTrue(summary.contains(":app:compileDebugKotlin"))
        assertTrue(summary.contains("Unresolved reference"))
        assertFalse(summary.contains("--stacktrace"))
    }

    @Test
    fun `failure block without what-went-wrong still summarizes`() {
        val log = listOf("Some output", "FAILURE: Build failed with an exception.", "* What went wrong:", "")
        val summary = BuildLogParser.summarizeFailure(log)!!
        assertTrue(summary.contains("FAILURE"))
    }

    @Test
    fun `successful log has no failure summary`() {
        val log = listOf("> Task :app:assembleDebug", "BUILD SUCCESSFUL in 5s")
        assertNull(BuildLogParser.summarizeFailure(log))
        assertFalse(BuildLogParser.containsFailure(log))
    }

    @Test
    fun `containsFailure detects failure markers`() {
        assertTrue(BuildLogParser.containsFailure(failingLog))
    }

    @Test
    fun `empty log yields null summary`() {
        assertNull(BuildLogParser.summarizeFailure(emptyList()))
    }
}
