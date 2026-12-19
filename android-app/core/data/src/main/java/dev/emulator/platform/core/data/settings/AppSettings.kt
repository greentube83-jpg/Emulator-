package dev.emulator.platform.core.data.settings

import dev.emulator.platform.core.domain.BuildEnvironment

/** All non-secret application settings, observable as a Flow. */
data class AppSettings(
    val currentProjectId: String? = null,
    val workerBaseUrl: String = DEFAULT_WORKER_URL,
    val preferWorkerExec: Boolean = true,
    val localShellPath: String = "sh",
    val javaHome: String? = null,
    val androidHome: String? = null,
    val gradleUserHome: String? = null,
    val aiPreset: String = PRESET_OLLAMA,
    val aiBaseUrl: String = presetBaseUrl(PRESET_OLLAMA),
    val aiModel: String = "qwen2.5-coder:7b",
    val aiContextLimit: Int = 16_384,
    val aiTimeoutMs: Long = 120_000,
    val aiTemperature: Double = 0.2,
    val allowReadTools: Boolean = true,
    val allowWriteTools: Boolean = true,
    val allowExecTools: Boolean = true,
    val allowDeviceTools: Boolean = true,
    val maxRepairCycles: Int = 5,
    val maxToolIterations: Int = 40,
    val signingStorePath: String? = null,
    val signingKeyAlias: String? = null,
) {
    companion object {
        const val DEFAULT_WORKER_URL = "http://127.0.0.1:8787"
        const val PRESET_OLLAMA = "ollama"
        const val PRESET_LMSTUDIO = "lmstudio"
        const val PRESET_OPENAI = "openai"
        const val PRESET_CUSTOM = "custom"

        fun presetBaseUrl(preset: String): String = when (preset) {
            PRESET_OLLAMA -> "http://127.0.0.1:11434/v1"
            PRESET_LMSTUDIO -> "http://127.0.0.1:1234/v1"
            PRESET_OPENAI -> "https://api.openai.com/v1"
            else -> ""
        }

        fun presetDisplayName(preset: String): String = when (preset) {
            PRESET_OLLAMA -> "Local Ollama"
            PRESET_LMSTUDIO -> "LM Studio"
            PRESET_OPENAI -> "OpenAI-compatible"
            else -> "Custom endpoint"
        }
    }
}

/** Secrets are kept encrypted in a separate namespace. */
object SecretKeys {
    const val AI_API_KEY = "ai_api_key"
    const val WORKER_TOKEN = "worker_token"
    const val SIGNING_STORE_PASSWORD = "signing_store_password"
    const val SIGNING_KEY_PASSWORD = "signing_key_password"
}

internal fun buildEnvironmentOf(
    settings: AppSettings,
    workerToken: String?,
    logDir: String,
): BuildEnvironment = BuildEnvironment(
    javaHome = settings.javaHome?.takeIf { it.isNotBlank() },
    androidHome = settings.androidHome?.takeIf { it.isNotBlank() },
    gradleUserHome = settings.gradleUserHome?.takeIf { it.isNotBlank() },
    workerBaseUrl = settings.workerBaseUrl,
    workerToken = workerToken,
    preferWorkerExec = settings.preferWorkerExec,
    logDir = logDir,
    localShellPath = settings.localShellPath.ifBlank { "sh" },
)
