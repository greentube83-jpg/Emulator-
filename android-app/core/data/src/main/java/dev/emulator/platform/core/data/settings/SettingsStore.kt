package dev.emulator.platform.core.data.settings

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.doublePreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import dev.emulator.platform.core.data.security.KeystoreCrypto
import dev.emulator.platform.core.domain.BuildEnvironment
import dev.emulator.platform.core.domain.EnvironmentProvider
import java.io.File
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "emulator_settings")

/**
 * Persistent settings backed by DataStore; secrets are encrypted through
 * [KeystoreCrypto] before they reach disk.
 */
class SettingsStore(
    private val context: Context,
    private val crypto: KeystoreCrypto = KeystoreCrypto(),
) : EnvironmentProvider {

    private object Keys {
        val CURRENT_PROJECT = stringPreferencesKey("current_project_id")
        val WORKER_BASE_URL = stringPreferencesKey("worker_base_url")
        val PREFER_WORKER_EXEC = booleanPreferencesKey("prefer_worker_exec")
        val LOCAL_SHELL = stringPreferencesKey("local_shell")
        val JAVA_HOME = stringPreferencesKey("java_home")
        val ANDROID_HOME = stringPreferencesKey("android_home")
        val GRADLE_USER_HOME = stringPreferencesKey("gradle_user_home")
        val AI_PRESET = stringPreferencesKey("ai_preset")
        val AI_BASE_URL = stringPreferencesKey("ai_base_url")
        val AI_MODEL = stringPreferencesKey("ai_model")
        val AI_CONTEXT = longPreferencesKey("ai_context_limit")
        val AI_TIMEOUT = longPreferencesKey("ai_timeout_ms")
        val AI_TEMPERATURE = doublePreferencesKey("ai_temperature")
        val ALLOW_READ = booleanPreferencesKey("allow_read")
        val ALLOW_WRITE = booleanPreferencesKey("allow_write")
        val ALLOW_EXEC = booleanPreferencesKey("allow_exec")
        val ALLOW_DEVICE = booleanPreferencesKey("allow_device")
        val MAX_REPAIR = longPreferencesKey("max_repair_cycles")
        val SIGNING_STORE_PATH = stringPreferencesKey("signing_store_path")
        val SIGNING_KEY_ALIAS = stringPreferencesKey("signing_key_alias")
        val MAX_ITER = longPreferencesKey("max_tool_iterations")
        val SECRET_PREFIX = "secret:"
    }

    val settings: Flow<AppSettings> = context.dataStore.data.map { prefs -> prefs.toSettings() }

    suspend fun current(): AppSettings = settings.first()

    suspend fun update(transform: (AppSettings) -> AppSettings) {
        val before = current()
        val after = transform(before)
        context.dataStore.edit { prefs ->
            if (after.currentProjectId != null) prefs[Keys.CURRENT_PROJECT] = after.currentProjectId
            else prefs.remove(Keys.CURRENT_PROJECT)
            prefs[Keys.WORKER_BASE_URL] = after.workerBaseUrl
            prefs[Keys.PREFER_WORKER_EXEC] = after.preferWorkerExec
            prefs[Keys.LOCAL_SHELL] = after.localShellPath
            if (after.javaHome != null) prefs[Keys.JAVA_HOME] = after.javaHome else prefs.remove(Keys.JAVA_HOME)
            if (after.androidHome != null) prefs[Keys.ANDROID_HOME] = after.androidHome else prefs.remove(Keys.ANDROID_HOME)
            if (after.gradleUserHome != null) prefs[Keys.GRADLE_USER_HOME] = after.gradleUserHome else prefs.remove(Keys.GRADLE_USER_HOME)
            prefs[Keys.AI_PRESET] = after.aiPreset
            prefs[Keys.AI_BASE_URL] = after.aiBaseUrl
            prefs[Keys.AI_MODEL] = after.aiModel
            prefs[Keys.AI_CONTEXT] = after.aiContextLimit.toLong()
            prefs[Keys.AI_TIMEOUT] = after.aiTimeoutMs
            prefs[Keys.AI_TEMPERATURE] = after.aiTemperature
            prefs[Keys.ALLOW_READ] = after.allowReadTools
            prefs[Keys.ALLOW_WRITE] = after.allowWriteTools
            prefs[Keys.ALLOW_EXEC] = after.allowExecTools
            prefs[Keys.ALLOW_DEVICE] = after.allowDeviceTools
            if (after.signingStorePath != null) prefs[Keys.SIGNING_STORE_PATH] = after.signingStorePath else prefs.remove(Keys.SIGNING_STORE_PATH)
            if (after.signingKeyAlias != null) prefs[Keys.SIGNING_KEY_ALIAS] = after.signingKeyAlias else prefs.remove(Keys.SIGNING_KEY_ALIAS)
            prefs[Keys.MAX_REPAIR] = after.maxRepairCycles.toLong()
            prefs[Keys.MAX_ITER] = after.maxToolIterations.toLong()
        }
    }

    suspend fun setSecret(name: String, value: String) {
        val encoded = if (value.isBlank()) null else crypto.encrypt(value)
        context.dataStore.edit { prefs ->
            val key = stringPreferencesKey(Keys.SECRET_PREFIX + name)
            if (encoded != null) prefs[key] = encoded else prefs.remove(key)
        }
    }

    suspend fun getSecret(name: String): String? {
        val raw = context.dataStore.data.first()[stringPreferencesKey(Keys.SECRET_PREFIX + name)]
            ?: return null
        return crypto.decrypt(raw)
    }

    fun logDir(): File = File(context.filesDir, "build-logs").apply { mkdirs() }

    override suspend fun environment(): BuildEnvironment = buildEnvironmentOf(
        settings = current(),
        workerToken = getSecret(SecretKeys.WORKER_TOKEN),
        logDir = logDir().absolutePath,
    )
}

private fun Preferences.toSettings(): AppSettings {
    val preset = this[stringPreferencesKey("ai_preset")] ?: AppSettings.PRESET_OLLAMA
    return AppSettings(
        currentProjectId = this[stringPreferencesKey("current_project_id")],
        workerBaseUrl = this[stringPreferencesKey("worker_base_url")] ?: AppSettings.DEFAULT_WORKER_URL,
        preferWorkerExec = this[booleanPreferencesKey("prefer_worker_exec")] ?: true,
        localShellPath = this[stringPreferencesKey("local_shell")] ?: "sh",
        javaHome = this[stringPreferencesKey("java_home")],
        androidHome = this[stringPreferencesKey("android_home")],
        gradleUserHome = this[stringPreferencesKey("gradle_user_home")],
        aiPreset = preset,
        aiBaseUrl = this[stringPreferencesKey("ai_base_url")]?.takeIf { it.isNotBlank() }
            ?: AppSettings.presetBaseUrl(preset),
        aiModel = this[stringPreferencesKey("ai_model")] ?: "qwen2.5-coder:7b",
        aiContextLimit = (this[longPreferencesKey("ai_context_limit")] ?: 16_384L).toInt(),
        aiTimeoutMs = this[longPreferencesKey("ai_timeout_ms")] ?: 120_000L,
        aiTemperature = this[doublePreferencesKey("ai_temperature")] ?: 0.2,
        allowReadTools = this[booleanPreferencesKey("allow_read")] ?: true,
        allowWriteTools = this[booleanPreferencesKey("allow_write")] ?: true,
        allowExecTools = this[booleanPreferencesKey("allow_exec")] ?: true,
        allowDeviceTools = this[booleanPreferencesKey("allow_device")] ?: true,
        maxRepairCycles = (this[longPreferencesKey("max_repair_cycles")] ?: 5L).toInt(),
        signingStorePath = this[stringPreferencesKey("signing_store_path")],
        signingKeyAlias = this[stringPreferencesKey("signing_key_alias")],
        maxToolIterations = (this[longPreferencesKey("max_tool_iterations")] ?: 40L).toInt(),
    )
}
