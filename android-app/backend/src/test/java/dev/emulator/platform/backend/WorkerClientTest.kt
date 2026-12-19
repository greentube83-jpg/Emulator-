package dev.emulator.platform.backend

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WorkerClientTest {

    @Test
    fun `unreachable worker yields WorkerOfflineException`() {
        runBlocking {
            // Port 1 on loopback refuses connections immediately.
            val client = WorkerClient("http://127.0.0.1:1")
            val result = client.health()
            assertTrue(result.isFailure)
            val error = result.exceptionOrNull()
            assertTrue(error is WorkerOfflineException)
            assertNotNull(error?.message)
            assertTrue(error!!.message!!.contains("unreachable"))
        }
    }

    @Test
    fun `configure normalizes base url`() {
        val client = WorkerClient("http://127.0.0.1:8787/")
        assertEquals("http://127.0.0.1:8787", client.currentBaseUrl())
        client.configure("http://localhost:9000/", "token")
        assertEquals("http://localhost:9000", client.currentBaseUrl())
    }

    @Test
    fun `dto defaults tolerate missing worker fields`() {
        val health = com.google.gson.Gson().fromJson("{}", HealthDto::class.java)
        assertNullLike(health.status)
        val exec = com.google.gson.Gson().fromJson("""{"stdout":"hi"}""", ExecResponseDto::class.java)
        assertEquals("hi", exec.stdout)
        assertEquals(null, exec.exitCode)
        assertFalse(exec.timedOut == true)
    }

    private fun assertNullLike(value: String?) {
        assertEquals(null, value)
    }
}
