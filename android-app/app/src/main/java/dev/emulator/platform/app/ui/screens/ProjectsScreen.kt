package dev.emulator.platform.app.ui.screens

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
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.emulator.platform.app.ui.EmulatorViewModel
import dev.emulator.platform.app.ui.components.CardBox
import dev.emulator.platform.app.ui.components.EmptyHint
import dev.emulator.platform.app.ui.components.MonoText
import dev.emulator.platform.app.ui.components.SectionHeader
import dev.emulator.platform.core.domain.ProjectRef

@Composable
fun ProjectsScreen(vm: EmulatorViewModel) {
    val projects by vm.projects.collectAsState()
    val settings by vm.settings.collectAsState()
    var nameInput by remember { mutableStateOf("") }
    var pathInput by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column {
            Text("PROJECTS", fontSize = 20.sp, fontWeight = FontWeight.Black, letterSpacing = 1.5.sp)
            Text(
                "IMPORT · ISOLATE · SELECT",
                fontSize = 10.sp,
                letterSpacing = 1.4.sp,
                color = MaterialTheme.colorScheme.primary,
                fontWeight = FontWeight.Bold,
            )
        }

        SectionHeader("Import local project")
        CardBox {
            OutlinedTextField(
                value = nameInput,
                onValueChange = { nameInput = it },
                label = { Text("Display name (optional)") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = pathInput,
                onValueChange = { pathInput = it },
                label = { Text("Absolute project path") },
                placeholder = { Text("/data/data/com.termux/files/home/my-app") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(10.dp))
            Button(
                onClick = {
                    vm.addProject(nameInput, pathInput)
                    nameInput = ""
                    pathInput = ""
                },
                modifier = Modifier.fillMaxWidth(),
                enabled = pathInput.isNotBlank(),
            ) {
                Text("IMPORT PROJECT")
            }
            Spacer(Modifier.height(6.dp))
            Text(
                "Each project keeps its own workspace root; the agent may only read and write inside the selected project path.",
                fontSize = 10.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        SectionHeader("Imported projects", trailing = "${projects.size} TOTAL")
        if (projects.isEmpty()) {
            EmptyHint("No projects yet. Import an Android project by absolute path.")
        }
        projects.forEach { project ->
            ProjectCard(
                project = project,
                isCurrent = project.id == settings.currentProjectId,
                onMakeCurrent = { vm.setCurrentProject(project.id) },
                onRemove = { vm.removeProject(project.id) },
            )
        }

        Spacer(Modifier.height(16.dp))
    }
}

@Composable
private fun ProjectCard(
    project: ProjectRef,
    isCurrent: Boolean,
    onMakeCurrent: () -> Unit,
    onRemove: () -> Unit,
) {
    CardBox {
        Row(horizontalArrangement = Arrangement.SpaceBetween) {
            Text(
                project.name + if (isCurrent) "  ● CURRENT" else "",
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                color = if (isCurrent) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.fillMaxWidth(0.75f),
            )
        }
        MonoText(project.rootPath, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (project.lastCommit != null) {
            Text("commit ${project.lastCommit}", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (project.vcsRootPath != null) {
            Text("git workspace ✓", fontSize = 11.sp, color = MaterialTheme.colorScheme.secondary)
        } else {
            Text("no git repository detected", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (!isCurrent) {
                OutlinedButton(onClick = onMakeCurrent) { Text("SET CURRENT") }
            }
            OutlinedButton(onClick = onRemove) { Text("REMOVE") }
        }
    }
}
