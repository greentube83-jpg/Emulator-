package dev.emulator.platform.core.common

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ChecksumsTest {

    @get:Rule
    val tmp = TemporaryFolder()

    @Test
    fun `known sha256 of empty input`() {
        assertEquals(
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            Checksums.sha256(ByteArray(0)),
        )
    }

    @Test
    fun `file and bytes digests match`() {
        val file: File = tmp.newFile("artifact.bin")
        val payload = "emulator build artifact".toByteArray()
        file.writeBytes(payload)
        assertEquals(Checksums.sha256(payload), Checksums.sha256(file))
    }

    @Test
    fun `short hash truncates long digests`() {
        val sha = Checksums.sha256("abc".toByteArray())
        assertEquals(64, sha.length)
        assertEquals(12, Checksums.shortHash(sha).length)
        assertEquals("short", Checksums.shortHash("short"))
        assertTrue(Checksums.shortHash(sha).all { it in "0123456789abcdef" })
    }

    @Test
    fun `large file streams correctly`() {
        val file: File = tmp.newFile("big.bin")
        file.outputStream().use { out ->
            val chunk = ByteArray(100_000) { (it % 251).toByte() }
            repeat(50) { out.write(chunk) }
        }
        assertEquals(5_000_000, file.length())
        val sha = Checksums.sha256(file)
        assertEquals(64, sha.length)
    }
}
