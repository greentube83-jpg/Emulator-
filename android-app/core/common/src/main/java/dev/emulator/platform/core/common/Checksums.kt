package dev.emulator.platform.core.common

import java.io.File
import java.io.FileInputStream
import java.security.MessageDigest

/** SHA-256 helpers used for artifact integrity evidence. */
object Checksums {

    fun sha256(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256")
        return digest.digest(bytes).joinToString("") { "%02x".format(it) }
    }

    fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    fun shortHash(full: String): String = if (full.length <= 12) full else full.take(12)
}
