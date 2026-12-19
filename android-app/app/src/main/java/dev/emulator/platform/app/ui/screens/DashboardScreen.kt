package dev.emulator.platform.app.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.emulator.platform.app.ui.EmulatorViewModel
import dev.emulator.platform.app.ui.components.CardBox
import dev.emulator.platform.app.ui.components.EmptyHint
import dev.emulator.platform.app.ui.components.KeyValue
import dev.emulator.platform.app.ui.components.MonoText
import dev.emulator.platform.app.ui.components.SectionHeader
import dev.emulator.platform.app.ui.components.StateChip
import dev.emulator.platform.app.ui.components.formatBytes
import dev.emulator.platform.app.ui.components.shortSha
import dev.emulator.platform.core.domain.JobState
import kotlinx.coroutines.delay

@Composable
fun DashboardScreen(vm: EmulatorViewModel, onOpenEngineer: () -> Unit) {
    val status by vm.serviceStatus.collectAsState()
    val jobs by vm.jobs.collectAsState()
    val projects by vm.projects.collectAsState()
    val artifacts by vm.artifacts.collectAsState()
    val settings by vm.settings.collectAsState()

    LaunchedEffect(Unit) {
        while (true) {
            vm.refreshStatus()
            delay(15_000)
        }
    }

    val currentProject = projects.firstOrNull { it.id == settings.currentProjectId } ?: projects.firstOrNull()
    val activeJobs = jobs.filter { it.state.isActive }
    val attentionJobs = jobs.filter { it.state == JobState.BLOCKED || it.failureExplanation != null }.take(4)
    val runtime = Runtime.getRuntime()

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column {
            Text("EMULATOR", fontSize = 22.sp, fontWeight = FontWeight.Black, letterSpacing = 2.sp)
            Text(
                "AUTONOMOUS ANDROID ENGINEERING",
                fontSize = 10.sp,
                letterSpacing = 1.4.sp,
                color = MaterialTheme.colorScheme.primary,
                fontWeight = FontWeight.Bold,
            )
        }

        SectionHeader("Service status", trailing = if (status?.workerReachable == true) "WORKER ONLINE" else "CHECKING…")
        CardBox {
            if (status == null) {
                Text("Querying emulator-worker…", fontSize = 12.sp)
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    StateChip(
                        if (status!!.workerReachable) JobState.COMPLETED else JobState.BLOCKED,
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = if (status!!.workerReachable) "Worker reachable" else "Worker offline",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
                Spacer(Modifier.height(6.dp))
                KeyValue("Endpoint", "127.0.0.1:8787", mono = true)
                KeyValue("Detail", status!!.detail)
                if (status!!.javaVersion != null) KeyValue("Java", status!!.javaVersion!!, mono = true)
                if (status!!.sdkPath != null) KeyValue("Android SDK", status!!.sdkPath!!, mono = true)
                KeyValue("Free storage", formatBytes(status!!.freeStorageBytes))
            }
        }

        SectionHeader("Resource usage")
        CardBox {
            KeyValue(
                "App memory",
                "${formatBytes(runtime.totalMemory() - runtime.freeMemory())} used / ${formatBytes(runtime.maxMemory())} max",
            )
            KeyValue("Exec preference", if (settings.preferWorkerExec) "Ubuntu worker first" else "Local shell first")
            KeyValue("AI provider", settings.aiModel, mono = true)
        }

        SectionHeader("Current project")
        CardBox {
            if (currentProject == null) {
                Text(
                    "No project imported yet — add one on the Projects screen.",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else {
                Text(currentProject.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                MonoText(currentProject.rootPath, color = MaterialTheme.colorScheme.onSurfaceVariant)
                currentProject.lastCommit?.let {
                    Text("commit $it", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }

        SectionHeader("Active engineering tasks", trailing = "${activeJobs.size} RUNNING")
        if (activeJobs.isEmpty()) {
            EmptyHint("No running jobs. Assign an objective on the Engineer screen.")
        } else {
            activeJobs.forEach { job ->
                CardBox(modifier = Modifier.clickable {
                    vm.selectJob(job.id)
                    onOpenEngineer()
                }) {
                    Row(horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                        Text(
                            text = job.objective,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.fillMaxWidth(0.72f),
                        )
                        StateChip(job.state)
                    }
                    job.currentStep?.let {
                        Text(
                            "step: $it",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
        }

        if (attentionJobs.isNotEmpty()) {
            SectionHeader("Failed / blocked", trailing = "NEEDS ATTENTION")
            attentionJobs.forEach { job ->
                CardBox(modifier = Modifier.clickable {
                    vm.selectJob(job.id)
                    onOpenEngineer()
                }) {
                    Row(horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                        Text(job.objective, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.fillMaxWidth(0.7f))
                        StateChip(job.state)
                    }
                    job.failureExplanation?.let { reason ->
                        Text(
                            reason,
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.error,
                            maxLines = 3,
                        )
                    }
                }
            }
        }

        SectionHeader("Recent outputs", trailing = "${artifacts.size} ARTIFACTS")
        if (artifacts.isEmpty()) {
            EmptyHint("No APK/AAB outputs recorded yet.")
        } else {
            artifacts.take(6).forEach { artifact ->
                CardBox {
                    Row(horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(
                            "${artifact.type} · ${artifact.path.substringAfterLast('/')}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.fillMaxWidth(0.6f),
                            maxLines = 1,
                        )
                        Text(formatBytes(artifact.sizeBytes), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    MonoText("sha256 ${shortSha(artifact.sha256)}", color = MaterialTheme.colorScheme.primary)
                }
            }
        }

        Spacer(Modifier.height(18.dp))
        Text(
            "Local-first · no data leaves the device unless a provider is configured",
            fontSize = 10.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
        )
    }
}
