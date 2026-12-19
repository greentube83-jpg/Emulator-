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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.emulator.platform.app.ui.EmulatorViewModel
import dev.emulator.platform.app.ui.components.CardBox
import dev.emulator.platform.app.ui.components.EmptyHint
import dev.emulator.platform.app.ui.components.MonoText
import dev.emulator.platform.app.ui.components.SectionHeader
import dev.emulator.platform.app.ui.components.StateChip
import dev.emulator.platform.core.domain.JobEventKind
import dev.emulator.platform.core.domain.JobState
import dev.emulator.platform.core.domain.JobEventRecord

@Composable
fun EngineerScreen(vm: EmulatorViewModel) {
    val jobs by vm.jobs.collectAsState()
    val projects by vm.projects.collectAsState()
    val settings by vm.settings.collectAsState()
    val selectedId by vm.selectedJobId.collectAsState()
    val events by remember(selectedId) { vm.eventsFor(selectedId) }
        .collectAsState(initial = emptyList())

    var objective by remember { mutableStateOf("") }
    val selectedJob = jobs.firstOrNull { it.id == selectedId }
    val canStart = projects.isNotEmpty()

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column {
            Text("AI ENGINEER", fontSize = 20.sp, fontWeight = FontWeight.Black, letterSpacing = 1.5.sp)
            Text(
                "AUTONOMOUS EXECUTION LOOP",
                fontSize = 10.sp,
                letterSpacing = 1.4.sp,
                color = MaterialTheme.colorScheme.primary,
                fontWeight = FontWeight.Bold,
            )
        }

        SectionHeader("Engineering objective")
        CardBox {
            OutlinedTextField(
                value = objective,
                onValueChange = { objective = it },
                label = { Text("What should the agent build or fix?") },
                modifier = Modifier.fillMaxWidth(),
                minLines = 2,
            )
            Spacer(Modifier.height(10.dp))
            Button(
                onClick = {
                    vm.startJob(objective)
                    objective = ""
                },
                modifier = Modifier.fillMaxWidth(),
                enabled = canStart,
            ) {
                Text(if (canStart) "START AUTONOMOUS RUN" else "IMPORT A PROJECT FIRST")
            }
            Text(
                "The agent plans, edits, builds, diagnoses failures and verifies results using real tools. " +
                    "Destructive commands always require your approval.",
                fontSize = 10.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        selectedJob?.let { job ->
            SectionHeader("Selected job", trailing = "ID ${job.id.take(8)}")
            CardBox {
                Row(horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                    Text(
                        job.objective,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.fillMaxWidth(0.68f),
                    )
                    StateChip(job.state)
                }
                job.currentStep?.let {
                    Text("step: $it", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                }
                if (job.repairCycles > 0) {
                    Text("repair cycles: ${job.repairCycles}", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                job.failureExplanation?.let {
                    Text(it, fontSize = 11.sp, color = MaterialTheme.colorScheme.error, maxLines = 4)
                }
                if (job.changedFiles.isNotEmpty()) {
                    Spacer(Modifier.height(4.dp))
                    Text("CHANGED FILES", fontSize = 9.sp, fontWeight = FontWeight.Black, letterSpacing = 1.sp)
                    job.changedFiles.forEach { file -> MonoText("• $file") }
                }
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (job.state.isActive) {
                        OutlinedButton(onClick = { vm.pauseJob(job.id) }) { Text("PAUSE") }
                    }
                    if (job.state == JobState.PAUSED || job.state == JobState.BLOCKED) {
                        Button(onClick = { vm.resumeJob(job.id) }) { Text("RESUME") }
                    }
                    if (!job.state.isTerminal) {
                        OutlinedButton(onClick = { vm.cancelJob(job.id) }) { Text("CANCEL") }
                    }
                }
            }

            if (events.isNotEmpty()) {
                SectionHeader("Tool execution history", trailing = "${events.size} EVENTS")
                CardBox(modifier = Modifier.height(300.dp)) {
                    LazyColumn(modifier = Modifier.fillMaxWidth()) {
                        items(events.asReversed()) { event ->
                            EventRow(event)
                            Spacer(Modifier.height(6.dp))
                        }
                    }
                }
            }
        }

        SectionHeader("All jobs", trailing = "${jobs.size} TOTAL")
        if (jobs.isEmpty()) {
            EmptyHint("No engineering jobs yet.")
        }
        jobs.forEach { job ->
            CardBox(modifier = Modifier.clickable { vm.selectJob(job.id) }) {
                Row(horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.fillMaxWidth(0.7f)) {
                        Text(job.objective, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 2)
                        Text(
                            "updated ${java.time.Instant.ofEpochMilli(job.updatedAt).toString().take(19)}Z",
                            fontSize = 10.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    StateChip(job.state)
                }
            }
        }

        Spacer(Modifier.height(16.dp))
        Text(
            "Provider: ${settings.aiModel} @ ${settings.aiBaseUrl}",
            fontSize = 10.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun EventRow(event: JobEventRecord) {
    val color = when (event.kind) {
        JobEventKind.FAILURE -> MaterialTheme.colorScheme.error
        JobEventKind.STATE -> MaterialTheme.colorScheme.primary
        JobEventKind.TOOL -> MaterialTheme.colorScheme.onSurface
        JobEventKind.ARTIFACT -> MaterialTheme.colorScheme.secondary
        else -> MaterialTheme.colorScheme.onSurfaceVariant
    }
    Column {
        Text(
            "[${event.kind.name}]",
            fontSize = 9.sp,
            fontWeight = FontWeight.Black,
            letterSpacing = 0.8.sp,
            color = color,
        )
        MonoText(event.message, color = color)
    }
}
