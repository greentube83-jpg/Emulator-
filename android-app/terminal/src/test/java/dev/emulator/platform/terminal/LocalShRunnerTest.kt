package dev.emulator.platform.terminal

import dev.emulator.platform.core.domain.CommandRequest
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LocalShRunnerTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val runner = LocalShRunner()

    @Test
    fun `captures stdout stderr and real exit code`() = runBlocking {
        val result = runner.exec(
            CommandRequest(command = "echo hello; echo problem >&2; exit 3"),
        )
        assertEquals(3, result.exitCode)
        assertEquals("hello", result.stdout.trim())
        assertTrue(result.stderr.contains("problem"))
        assertFalse(result.success)
        assertTrue(result.durationMs >= 0)
    }

    @Test
    fun `success is true only for exit zero`() = runBlocking {
        val ok = runner.exec(CommandRequest(command = "true"))
        assertTrue(ok.success)
        assertEquals(0, ok.exitCode)
        assertFalse(ok.timedOut)
    }

    @Test
    fun `timeout terminates a long running process`() = runBlocking {
        val result = runner.exec(
            CommandRequest(command = "sleep 30", timeoutMs = 700),
        )
        println(
            "DIAG-TIMEOUT timedOut=${result.timedOut} exit=${result.exitCode} " +
                "dur=${result.durationMs} out=${result.stdout.take(160)} err=${result.stderr.take(160)}",
        )
        assertTrue(
            "timeout not detected: exit=${result.exitCode} dur=${result.durationMs} " +
                "out=${result.stdout.take(160)} err=${result.stderr.take(160)}",
            result.timedOut,
        )
        assertFalse(
            "success=true despite timeout: exit=${result.exitCode} dur=${result.durationMs}",
            result.success,
        )
        assertTrue("expected short duration, got ${result.durationMs}", result.durationMs < 15_000)
    }

    @Test
    fun `streams output through the callback`() = runBlocking {
        val seen = mutableListOf<String>()
        runner.exec(CommandRequest(command = "echo line1; echo line2")) { line, _ ->
            seen += line
        }
        assertTrue(seen.contains("line1"))
        assertTrue(seen.contains("line2"))
    }

    @Test
    fun `runs in the requested working directory`() = runBlocking {
        val dir: File = tmp.newFolder("workspace")
        val result = runner.exec(CommandRequest(command = "pwd", cwd = dir.absolutePath))
        assertTrue(result.stdout.contains(dir.name))
    }

    @Test
    fun `reports a failure when the shell cannot start`() = runBlocking {
        val broken = LocalShRunner(shellPath = { "/definitely/not/a/shell" })
        val result = broken.exec(CommandRequest(command = "echo hi"))
        assertEquals(-1, result.exitCode)
        assertTrue(result.stderr.contains("Failed to start shell"))
    }

    @Test
    fun `output beyond the cap is truncated but the process still completes`() = runBlocking {
        val result = runner.exec(
            CommandRequest(command = "seq 1 2000", maxOutputBytes = 2_000),
        )
        assertTrue(result.success)
        assertTrue(result.truncated)
        assertTrue(result.stdout.length <= 2_100)
    }
}
