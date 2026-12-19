package dev.emulator.platform.buildengine

import dev.emulator.platform.core.domain.CommandRequest
import dev.emulator.platform.core.domain.CommandRunner
import dev.emulator.platform.core.domain.EnvironmentProvider
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class SignOutcome(
    val ok: Boolean,
    val detail: String,
    val certificateSha256: String? = null,
)

/**
 * Signs release APKs with the SDK's `apksigner` and verifies the signing
 * certificate, so signed delivery does not depend on the target project's
 * Gradle signing configuration.
 */
class ReleaseSigner(
    private val runner: CommandRunner,
    private val environmentProvider: EnvironmentProvider,
) {

    suspend fun sign(
        apkPath: String,
        storePath: String,
        storePassword: String,
        keyAlias: String,
        keyPassword: String,
    ): SignOutcome = withContext(Dispatchers.IO) {
        val apk = File(apkPath)
        if (!apk.isFile) return@withContext SignOutcome(false, "APK not found: $apkPath")
        val store = File(storePath)
        if (!store.isFile) return@withContext SignOutcome(false, "Keystore not found: $storePath")

        val env = environmentProvider.environment()
        val androidHome = env.androidHome
        if (androidHome.isNullOrBlank()) {
            return@withContext SignOutcome(false, "Android SDK path not configured in Settings → Build environment")
        }

        val apksigner = findApksigner(File(androidHome))
            ?: return@withContext SignOutcome(
                false,
                "apksigner not found under $androidHome/build-tools. Install Android SDK build-tools.",
            )

        val signCommand = listOf(
            quote(apksigner),
            "sign",
            "--ks", quote(storePath),
            "--ks-pass", quote("pass:$storePassword"),
            "--ks-key-alias", quote(keyAlias),
            "--key-pass", quote("keypass:$keyPassword"),
            quote(apkPath),
        ).joinToString(" ")

        val signResult = runner.exec(
            CommandRequest(command = signCommand, timeoutMs = 120_000, env = envOf(env.javaHome, androidHome)),
        )
        if (!signResult.success) {
            return@withContext SignOutcome(false, "apksigner sign failed: ${signResult.tail(1_500)}")
        }

        val verifyResult = runner.exec(
            CommandRequest(
                command = "${quote(apksigner)} verify --print-certs ${quote(apkPath)}",
                timeoutMs = 60_000,
                env = envOf(env.javaHome, androidHome),
            ),
        )
        val certLine = verifyResult.stdout.lineSequence()
            .firstOrNull { it.contains("SHA-256 digest", ignoreCase = true) }
            ?.substringAfter(":")?.trim()

        if (!verifyResult.success) {
            return@withContext SignOutcome(false, "apksigner verify failed: ${verifyResult.tail(1_000)}")
        }

        SignOutcome(
            ok = true,
            detail = "Signed and verified: ${apk.name}",
            certificateSha256 = certLine,
        )
    }

    private fun findApksigner(sdk: File): String? {
        val buildTools = File(sdk, "build-tools")
        val candidate = buildTools.listFiles()
            ?.filter { it.isDirectory }
            ?.sortedWith(compareByDescending { it.name })
            ?.firstOrNull { File(it, "apksigner").isFile }
            ?: return null
        return File(candidate, "apksigner").absolutePath
    }

    private fun envOf(javaHome: String?, androidHome: String): Map<String, String> {
        val env = mutableMapOf("ANDROID_HOME" to androidHome, "ANDROID_SDK_ROOT" to androidHome)
        if (!javaHome.isNullOrBlank()) env["JAVA_HOME"] = javaHome
        return env
    }

    private fun quote(value: String): String = "'" + value.replace("'", "'\\''") + "'"
}
