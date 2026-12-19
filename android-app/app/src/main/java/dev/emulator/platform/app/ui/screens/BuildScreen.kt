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
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.emulator.platform.app.ui.EmulatorViewModel
import dev.emulator.platform.app.ui.components.CardBox
import dev.emulator.platform.app.ui.components.KeyValue
import dev.emulator.platform.app.ui.components.MonoText
import dev.emulator.platform.app.ui.components.SectionHeader
import dev.emulator.platform.app.ui.components.formatBytes
import dev.emulator.platform.app.ui.components.shortSha

private val buildTasks = listOf(
    "assembleDebug" to "Debug APK",
    "assembleRelease" to "Release APK (unsigned)",
    "bundleRelease" to "App Bundle (AAB)",
    "test" to "Unit tests",
    "lint" to "Lint checks",
    "clean assembleDebug" to "Clean + debug",
)

@Composable
fun BuildScreen(vm: EmulatorViewModel) {
    val projects by vm.projects.collectAsState()
    val settings by vm.settings.collectAsState()
    val buildState by vm.buildState.collectAsState()
    val signState by vm.signState.collectAsState()
    val artifacts by vm.artifacts.collectAsState()

    var menuOpen by remember { mutableStateOf(false) }
    var apkPath by remember { mutableStateOf("") }

    val currentProject = projects.firstOrNull { it.id == settings.currentProjectId } ?: projects.firstOrNull()

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column {
            Text("BUILD CENTRE", fontSize = 20.sp, fontWeight = FontWeight.Black, letterSpacing = 1.5.sp)
            Text(
                "GRADLE · ARTIFACTS · SIGNING",
                fontSize = 10.sp,
                letterSpacing = 1.4.sp,
                color = MaterialTheme.colorScheme.primary,
                fontWeight = FontWeight.Bold,
            )
        }

        SectionHeader("Target project")
        CardBox {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { menuOpen = true }, modifier = Modifier.weight(1f)) {
                    Text(currentProject?.name ?: "NO PROJECT")
                }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    projects.forEach { project ->
                        DropdownMenuItem(
                            text = { Text(project.name) },
                            onClick = {
                                vm.setCurrentProject(project.id)
                                menuOpen = false
                            },
                        )
                    }
                }
            }
            if (currentProject != null) {
                MonoText(currentProject.rootPath, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        SectionHeader("Gradle tasks", trailing = "REAL PROCESS STATE")
        buildTasks.chunked(2).forEach { rowTasks ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                rowTasks.forEach { (task, label) ->
                    OutlinedButton(
                        onClick = { currentProject?.let { vm.runBuild(it.id, task.split(" ")) } },
                        enabled = currentProject != null && buildState?.running != true,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(label, fontSize = 11.sp)
                    }
                }
                if (rowTasks.size == 1) Spacer(Modifier.weight(1f))
            }
        }

        buildState?.let { state ->
            SectionHeader("Build progress", trailing = state.phase)
            CardBox {
                Text(
                    "${state.projectName} · ${state.tasks.joinToString(" ")}",
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp,
                )
                if (state.running) {
                    Spacer(Modifier.height(8.dp))
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    Text(
                        "${state.phase} · ${state.detail}",
                        fontSize = 11.sp,
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                    Text("elapsed ${state.elapsedMs / 1000}s", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    KeyValue("Result", if (state.outcome?.success == true) "SUCCESS" else state.phase)
                    state.outcome?.let { outcome ->
                        KeyValue("Duration", "${outcome.durationMs / 1000}s", mono = true)
                        if (!outcome.success) {
                            Text(
                                outcome.failureSummary ?: "Build failed",
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                    state.logPath?.let { MonoText("log: $it", color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    state.outcome?.artifacts?.forEach { artifact ->
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                            Text(
                                "${artifact.type} ${formatBytes(artifact.sizeBytes)}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            if (artifact.type == "APK" && settings.signingStorePath != null) {
                                OutlinedButton(onClick = { vm.signRelease(artifact.path) }) { Text("SIGN", fontSize = 10.sp) }
                            }
                        }
                        MonoText(shortSha(artifact.sha256), color = MaterialTheme.colorScheme.primary)
                        Text(artifact.path, fontSize = 9.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }

        signState?.let { sign ->
            SectionHeader("Signing", trailing = if (sign.running) "WORKING" else "IDLE")
            CardBox {
                Text(sign.message, fontSize = 12.sp, color = if (sign.certificateSha256 != null) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurface)
                sign.certificateSha256?.let {
                    MonoText("cert sha256: $it", color = MaterialTheme.colorScheme.primary)
                }
            }
        }

        SectionHeader("Sign an existing APK")
        CardBox {
            OutlinedTextField(
                value = apkPath,
                onValueChange = { apkPath = it },
                label = { Text("Absolute APK path") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            Button(
                onClick = { vm.signRelease(apkPath) },
                enabled = apkPath.isNotBlank() && signState?.running != true,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("SIGN & VERIFY WITH APKSIGNER")
            }
            Text(
                "Requires Android SDK build-tools and signing credentials in Settings → Signing. " +
                    "Release builds from projects without a signingConfig are unsigned until signed here.",
                fontSize = 10.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        SectionHeader("Indexed artifacts", trailing = "${artifacts.size} TOTAL")
        if (artifacts.isEmpty()) {
            Text(
                "Artifacts appear here after builds, with SHA-256 checksums.",
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        artifacts.take(10).forEach { artifact ->
            CardBox {
                Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "${artifact.type} · ${artifact.path.substringAfterLast('/')}",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.fillMaxWidth(0.7f),
                        maxLines = 1,
                    )
                    Text(formatBytes(artifact.sizeBytes), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                MonoText("sha256 ${artifact.sha256}", color = MaterialTheme.colorScheme.primary)
            }
        }

        Spacer(Modifier.height(16.dp))
    }
}
