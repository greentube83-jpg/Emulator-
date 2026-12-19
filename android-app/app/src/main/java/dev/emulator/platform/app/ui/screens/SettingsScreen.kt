package dev.emulator.platform.app.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.emulator.platform.app.ui.EmulatorViewModel
import dev.emulator.platform.app.ui.components.CardBox
import dev.emulator.platform.app.ui.components.KeyValue
import dev.emulator.platform.app.ui.components.MonoText
import dev.emulator.platform.app.ui.components.SectionHeader
import dev.emulator.platform.core.data.settings.AppSettings
import dev.emulator.platform.core.data.settings.SecretKeys

@Composable
fun SettingsScreen(vm: EmulatorViewModel) {
    val settings by vm.settings.collectAsState()

    var workerUrl by remember(settings.workerBaseUrl) { mutableStateOf(settings.workerBaseUrl) }
    var workerToken by remember { mutableStateOf("") }
    var shellPath by remember(settings.localShellPath) { mutableStateOf(settings.localShellPath) }
    var javaHome by remember(settings.javaHome) { mutableStateOf(settings.javaHome ?: "") }
    var androidHome by remember(settings.androidHome) { mutableStateOf(settings.androidHome ?: "") }
    var gradleHome by remember(settings.gradleUserHome) { mutableStateOf(settings.gradleUserHome ?: "") }

    var aiBaseUrl by remember(settings.aiBaseUrl) { mutableStateOf(settings.aiBaseUrl) }
    var aiModel by remember(settings.aiModel) { mutableStateOf(settings.aiModel) }
    var aiKey by remember { mutableStateOf("") }
    var aiContext by remember(settings.aiContextLimit) { mutableStateOf(settings.aiContextLimit.toString()) }
    var aiTimeout by remember(settings.aiTimeoutMs) { mutableStateOf(settings.aiTimeoutMs.toString()) }

    var storePath by remember(settings.signingStorePath) { mutableStateOf(settings.signingStorePath ?: "") }
    var keyAlias by remember(settings.signingKeyAlias) { mutableStateOf(settings.signingKeyAlias ?: "") }
    var storePass by remember { mutableStateOf("") }
    var keyPass by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column {
            Text("SETTINGS", fontSize = 20.sp, fontWeight = FontWeight.Black, letterSpacing = 1.5.sp)
            Text(
                "PROVIDER · PERMISSIONS · BUILD · SIGNING",
                fontSize = 10.sp,
                letterSpacing = 1.3.sp,
                color = MaterialTheme.colorScheme.primary,
                fontWeight = FontWeight.Bold,
            )
        }

        // ------------------------------------------------------ worker
        SectionHeader("emulator-worker")
        CardBox {
            OutlinedTextField(
                value = workerUrl,
                onValueChange = { workerUrl = it },
                label = { Text("Worker base URL") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = workerToken,
                onValueChange = { workerToken = it },
                label = { Text("Bearer token (stored encrypted)") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            SettingSwitch(
                label = "Prefer worker Ubuntu environment for commands",
                checked = settings.preferWorkerExec,
                onCheckedChange = { checked -> vm.updateSettings { it.copy(preferWorkerExec = checked) } },
            )
            OutlinedTextField(
                value = shellPath,
                onValueChange = { shellPath = it },
                label = { Text("Local shell binary") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { vm.updateSettings { it.copy(workerBaseUrl = workerUrl.trim()) } }) { Text("SAVE URL") }
                OutlinedButton(
                    onClick = { vm.setSecret(SecretKeys.WORKER_TOKEN, workerToken); workerToken = "" },
                    enabled = workerToken.isNotBlank(),
                ) { Text("SAVE TOKEN") }
            }
        }

        // ------------------------------------------------- build env
        SectionHeader("Build environment")
        CardBox {
            OutlinedTextField(
                value = javaHome,
                onValueChange = { javaHome = it },
                label = { Text("JAVA_HOME (e.g. /usr/lib/jvm/java-21-openjdk)") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = androidHome,
                onValueChange = { androidHome = it },
                label = { Text("ANDROID_HOME / SDK path") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = gradleHome,
                onValueChange = { gradleHome = it },
                label = { Text("GRADLE_USER_HOME (optional)") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            Button(
                onClick = {
                    vm.updateSettings {
                        it.copy(
                            javaHome = javaHome.trim().ifBlank { null },
                            androidHome = androidHome.trim().ifBlank { null },
                            gradleUserHome = gradleHome.trim().ifBlank { null },
                        )
                    }
                },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("SAVE BUILD ENVIRONMENT") }
        }

        // ------------------------------------------------------- AI
        SectionHeader("AI provider")
        CardBox {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(
                    AppSettings.PRESET_OLLAMA to "Ollama",
                    AppSettings.PRESET_LMSTUDIO to "LM Studio",
                    AppSettings.PRESET_OPENAI to "OpenAI",
                    AppSettings.PRESET_CUSTOM to "Custom",
                ).forEach { (preset, label) ->
                    OutlinedButton(
                        onClick = {
                            vm.updateSettings {
                                it.copy(
                                    aiPreset = preset,
                                    aiBaseUrl = if (preset == AppSettings.PRESET_CUSTOM) it.aiBaseUrl
                                    else AppSettings.presetBaseUrl(preset),
                                )
                            }
                        },
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            label,
                            fontSize = 10.sp,
                            color = if (settings.aiPreset == preset) MaterialTheme.colorScheme.primary
                            else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = aiBaseUrl,
                onValueChange = { aiBaseUrl = it },
                label = { Text("Base URL (…/v1)") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = aiModel,
                onValueChange = { aiModel = it },
                label = { Text("Model id") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = aiKey,
                onValueChange = { aiKey = it },
                label = { Text("API key (optional for local, stored encrypted)") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = aiContext,
                    onValueChange = { aiContext = it },
                    label = { Text("Context limit") },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                )
                OutlinedTextField(
                    value = aiTimeout,
                    onValueChange = { aiTimeout = it },
                    label = { Text("Timeout ms") },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                )
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = {
                        vm.updateSettings {
                            it.copy(
                                aiBaseUrl = aiBaseUrl.trim(),
                                aiModel = aiModel.trim(),
                                aiContextLimit = aiContext.trim().toIntOrNull() ?: it.aiContextLimit,
                                aiTimeoutMs = aiTimeout.trim().toLongOrNull() ?: it.aiTimeoutMs,
                            )
                        }
                    },
                    modifier = Modifier.weight(1f),
                ) { Text("SAVE PROVIDER") }
                OutlinedButton(
                    onClick = { vm.setSecret(SecretKeys.AI_API_KEY, aiKey); aiKey = "" },
                    enabled = aiKey.isNotBlank(),
                    modifier = Modifier.weight(1f),
                ) { Text("SAVE KEY") }
            }
        }

        // ------------------------------------------------ permissions
        SectionHeader("Tool permissions")
        CardBox {
            SettingSwitch("Filesystem reads", settings.allowReadTools) {
                vm.updateSettings { s -> s.copy(allowReadTools = it) }
            }
            SettingSwitch("Filesystem writes", settings.allowWriteTools) {
                vm.updateSettings { s -> s.copy(allowWriteTools = it) }
            }
            SettingSwitch("Shell + Gradle execution", settings.allowExecTools) {
                vm.updateSettings { s -> s.copy(allowExecTools = it) }
            }
            SettingSwitch("Device operations", settings.allowDeviceTools) {
                vm.updateSettings { s -> s.copy(allowDeviceTools = it) }
            }
            Spacer(Modifier.height(6.dp))
            Text(
                "Destructive commands (rm -rf, force-push, uninstall, …) always require explicit approval, " +
                    "regardless of these switches. Every decision is written to the audit log.",
                fontSize = 10.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = settings.maxToolIterations.toString(),
                    onValueChange = { value ->
                        value.toIntOrNull()?.let { n -> vm.updateSettings { s -> s.copy(maxToolIterations = n.coerceIn(1, 500)) } }
                    },
                    label = { Text("Max tool iterations") },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                )
                OutlinedTextField(
                    value = settings.maxRepairCycles.toString(),
                    onValueChange = { value ->
                        value.toIntOrNull()?.let { n -> vm.updateSettings { s -> s.copy(maxRepairCycles = n.coerceIn(1, 50)) } }
                    },
                    label = { Text("Max repair cycles") },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                )
            }
        }

        // ---------------------------------------------------- signing
        SectionHeader("Signing configuration")
        CardBox {
            OutlinedTextField(
                value = storePath,
                onValueChange = { storePath = it },
                label = { Text("Keystore path (.jks/.keystore)") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = keyAlias,
                onValueChange = { keyAlias = it },
                label = { Text("Key alias") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = storePass,
                    onValueChange = { storePass = it },
                    label = { Text("Store password") },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                )
                OutlinedTextField(
                    value = keyPass,
                    onValueChange = { keyPass = it },
                    label = { Text("Key password") },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                )
            }
            Spacer(Modifier.height(8.dp))
            Button(
                onClick = {
                    vm.updateSettings {
                        it.copy(
                            signingStorePath = storePath.trim().ifBlank { null },
                            signingKeyAlias = keyAlias.trim().ifBlank { null },
                        )
                    }
                    if (storePass.isNotBlank()) vm.setSecret(SecretKeys.SIGNING_STORE_PASSWORD, storePass)
                    if (keyPass.isNotBlank()) vm.setSecret(SecretKeys.SIGNING_KEY_PASSWORD, keyPass)
                    storePass = ""
                    keyPass = ""
                },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("SAVE SIGNING CONFIG") }
            Text(
                "Passwords are encrypted with the Android Keystore and only used for apksigner invocations.",
                fontSize = 10.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        // ---------------------------------------------------- storage
        SectionHeader("Storage & audit")
        CardBox {
            KeyValue("Build logs", vm.settingsStore().logDir().absolutePath, mono = true)
            KeyValue("Audit log", vm.auditLogPath(), mono = true)
            KeyValue("Settings store", "DataStore (encrypted secrets)", mono = false)
        }

        // ----------------------------------------------------- about
        SectionHeader("About")
        CardBox {
            Text("Emulator — Autonomous Android Engineering & Device Build Platform", fontWeight = FontWeight.Bold, fontSize = 12.sp)
            Spacer(Modifier.height(4.dp))
            MonoText("version 1.0.0 · minSdk 26 · targetSdk 35", color = MaterialTheme.colorScheme.onSurfaceVariant)
            MonoText("package dev.emulator.platform.app", color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(4.dp))
            Text(
                "The agent operates only on imported projects through explicit tools. " +
                    "It never accesses other applications on this device.",
                fontSize = 10.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        Spacer(Modifier.height(16.dp))
    }
}

@Composable
private fun SettingSwitch(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, fontSize = 12.sp, modifier = Modifier.fillMaxWidth(0.72f))
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
