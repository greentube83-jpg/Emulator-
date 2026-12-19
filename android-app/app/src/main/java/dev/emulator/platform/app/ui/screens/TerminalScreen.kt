package dev.emulator.platform.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.emulator.platform.app.ui.EmulatorViewModel
import dev.emulator.platform.app.ui.components.SectionHeader

@Composable
fun TerminalScreen(vm: EmulatorViewModel) {
    val lines by vm.terminalLines.collectAsState()
    val running by vm.terminalRunning.collectAsState()
    val settings by vm.settings.collectAsState()
    var command by remember { mutableStateOf("") }
    val listState = rememberLazyListState()

    LaunchedEffect(lines.size) {
        if (lines.isNotEmpty()) listState.animateScrollToItem(lines.size - 1)
    }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp, vertical = 10.dp)) {
        Column {
            Text("TERMINAL", fontSize = 20.sp, fontWeight = FontWeight.Black, letterSpacing = 1.5.sp)
            Text(
                if (settings.preferWorkerExec) "ENVIRONMENT: UBUNTU VIA EMULATOR-WORKER" else "ENVIRONMENT: LOCAL APP SHELL",
                fontSize = 10.sp,
                letterSpacing = 1.2.sp,
                color = MaterialTheme.colorScheme.primary,
                fontWeight = FontWeight.Bold,
            )
        }

        SectionHeader("Session", trailing = if (running) "RUNNING" else "IDLE")

        LazyColumn(
            state = listState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .background(Color(0xFF101923), RoundedCornerShape(12.dp))
                .padding(10.dp),
        ) {
            if (lines.isEmpty()) {
                item {
                    Text(
                        "Interactive command execution. Output streams here with real exit codes.",
                        color = Color(0xFF7E97A5),
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                    )
                }
            }
            itemsIndexed(lines) { _, line ->
                Text(
                    text = line.text,
                    color = if (line.isError) Color(0xFFFF9B94) else Color(0xFFBFE3D8),
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    lineHeight = 15.sp,
                )
            }
        }

        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = command,
                onValueChange = { command = it },
                modifier = Modifier.weight(1f),
                singleLine = true,
                label = { Text("command") },
                enabled = !running,
            )
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = {
                    vm.runCommand(command, cwd = null)
                    command = ""
                },
                enabled = !running && command.isNotBlank(),
                modifier = Modifier.weight(1f),
            ) {
                Text("RUN")
            }
            OutlinedButton(
                onClick = { vm.cancelCommand() },
                enabled = running,
                modifier = Modifier.weight(1f),
            ) {
                Text("STOP")
            }
            OutlinedButton(onClick = { vm.clearTerminal() }, modifier = Modifier.weight(1f)) {
                Text("CLEAR")
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            "Working directory: app sandbox workspace. Commands execute with the app's own privileges — " +
                "Ubuntu/Termux environments are reached through the emulator-worker when configured.",
            fontSize = 10.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
