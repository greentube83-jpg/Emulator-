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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.emulator.platform.app.ui.EmulatorViewModel
import dev.emulator.platform.app.ui.components.CardBox
import dev.emulator.platform.app.ui.components.EmptyHint
import dev.emulator.platform.app.ui.components.SectionHeader
import dev.emulator.platform.core.domain.DeviceRef

@Composable
fun DeviceScreen(vm: EmulatorViewModel) {
    val devices by vm.devices.collectAsState()
    val availability by vm.deviceAvailability.collectAsState()
    val log by vm.deviceLog.collectAsState()
    val busy by vm.deviceBusy.collectAsState()

    var apkPath by remember { mutableStateOf("") }
    var packageName by remember { mutableStateOf("") }
    var confirmUninstall by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column {
            Text("DEVICE LAB", fontSize = 20.sp, fontWeight = FontWeight.Black, letterSpacing = 1.5.sp)
            Text(
                "REAL HANDSET · HONEST LIMITS",
                fontSize = 10.sp,
                letterSpacing = 1.4.sp,
                color = MaterialTheme.colorScheme.primary,
                fontWeight = FontWeight.Bold,
            )
        }

        SectionHeader("Capability")
        CardBox {
            Text(availability, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            OutlinedButton(onClick = { vm.refreshDevices() }) { Text("REFRESH DEVICES") }
        }

        SectionHeader("Connected devices", trailing = "${devices.size} FOUND")
        if (devices.isEmpty()) {
            EmptyHint("No devices reported by the device lab.")
        }
        devices.forEach { device -> DeviceRow(device) }

        SectionHeader("Install / launch")
        CardBox {
            OutlinedTextField(
                value = apkPath,
                onValueChange = { apkPath = it },
                label = { Text("Absolute APK path") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = packageName,
                onValueChange = { packageName = it },
                label = { Text("Package name") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { vm.deviceInstall(apkPath) },
                    enabled = !busy && apkPath.isNotBlank(),
                    modifier = Modifier.weight(1f),
                ) { Text("INSTALL") }
                Button(
                    onClick = { vm.deviceLaunch(packageName) },
                    enabled = !busy && packageName.isNotBlank(),
                    modifier = Modifier.weight(1f),
                ) { Text("LAUNCH") }
            }
            Spacer(Modifier.height(8.dp))
            OutlinedButton(
                onClick = { confirmUninstall = packageName },
                enabled = !busy && packageName.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
            ) { Text("UNINSTALL (REQUIRES CONFIRMATION)") }
        }

        SectionHeader("Logs, screenshots, tests")
        CardBox {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { vm.deviceLogcat(packageName.ifBlank { null }, clear = false) }, enabled = !busy, modifier = Modifier.weight(1f)) {
                    Text("LOGCAT", fontSize = 11.sp)
                }
                OutlinedButton(onClick = { vm.deviceLogcat(packageName.ifBlank { null }, clear = true) }, enabled = !busy, modifier = Modifier.weight(1f)) {
                    Text("CLEAR + CAPTURE", fontSize = 11.sp)
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { vm.deviceCrashes() }, enabled = !busy, modifier = Modifier.weight(1f)) {
                    Text("CRASH BUFFER", fontSize = 11.sp)
                }
                OutlinedButton(onClick = { vm.deviceScreenshot() }, enabled = !busy, modifier = Modifier.weight(1f)) {
                    Text("SCREENSHOT", fontSize = 11.sp)
                }
            }
            Spacer(Modifier.height(8.dp))
            OutlinedButton(
                onClick = { vm.deviceTests(packageName) },
                enabled = !busy && packageName.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
            ) { Text("RUN INSTRUMENTATION TESTS") }
        }

        if (log.isNotBlank()) {
            SectionHeader("Operation output", trailing = if (busy) "WORKING" else "IDLE")
            CardBox {
                Text(
                    log,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            }
        }

        Spacer(Modifier.height(16.dp))
    }

    confirmUninstall?.let { target ->
        AlertDialog(
            onDismissRequest = { confirmUninstall = null },
            title = { Text("Uninstall $target?") },
            text = { Text("This removes the package and its data from the connected device.") },
            confirmButton = {
                TextButton(onClick = {
                    vm.deviceUninstall(target)
                    confirmUninstall = null
                }) { Text("UNINSTALL") }
            },
            dismissButton = {
                TextButton(onClick = { confirmUninstall = null }) { Text("CANCEL") }
            },
        )
    }
}

@Composable
private fun DeviceRow(device: DeviceRef) {
    CardBox {
        Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
            Text(device.serial, fontFamily = FontFamily.Monospace, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text(
                device.state,
                fontSize = 11.sp,
                fontWeight = FontWeight.Black,
                color = if (device.state == "device") MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error,
            )
        }
        Text(
            "${device.model ?: "unknown model"} · API ${device.apiLevel ?: "?"}",
            fontSize = 11.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
