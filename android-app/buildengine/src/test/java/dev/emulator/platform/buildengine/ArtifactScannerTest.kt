package dev.emulator.platform.buildengine

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ArtifactScannerTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scanner = ArtifactScanner()

    private fun touch(path: String, ageMs: Long): File {
        val file = File(tmp.root, path)
        file.parentFile.mkdirs()
        file.writeBytes(byteArrayOf(1, 2, 3))
        file.setLastModified(System.currentTimeMillis() - ageMs)
        return file
    }

    @Test
    fun `finds fresh apk and aab under build outputs`() {
        touch("app/build/outputs/apk/debug/app-debug.apk", 1_000)
        touch("app/build/outputs/bundle/release/app-release.aab", 2_000)
        val found = scanner.scan(tmp.root, sinceMs = System.currentTimeMillis() - 10_000)
        assertEquals(setOf("APK", "AAB"), found.map { it.type }.toSet())
        assertTrue(found.all { it.sizeBytes == 3L })
    }

    @Test
    fun `ignores artifacts older than the build window`() {
        touch("app/build/outputs/apk/debug/old.apk", 600_000)
        val found = scanner.scan(tmp.root, sinceMs = System.currentTimeMillis() - 10_000)
        assertTrue(found.isEmpty())
    }

    @Test
    fun `ignores files outside build outputs`() {
        touch("app/src/main/assets/logo.apk", 500)
        val found = scanner.scan(tmp.root, sinceMs = System.currentTimeMillis() - 10_000)
        assertTrue(found.isEmpty())
    }

    @Test
    fun `collects connected instrumentation reports as TEST_REPORT`() {
        touch("app/build/outputs/androidTest-results/connected/debug/TEST-Module.xml", 1_000)
        val found = scanner.scan(tmp.root, sinceMs = System.currentTimeMillis() - 10_000)
        assertEquals(listOf("TEST_REPORT"), found.map { it.type })
    }

    @Test
    fun `missing project directory returns empty`() {
        val found = scanner.scan(File(tmp.root, "nope"), sinceMs = System.currentTimeMillis())
        assertTrue(found.isEmpty())
    }
}
