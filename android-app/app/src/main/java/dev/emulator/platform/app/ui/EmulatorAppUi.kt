package dev.emulator.platform.app.ui

import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import dev.emulator.platform.app.ui.screens.BuildScreen
import dev.emulator.platform.app.ui.screens.DashboardScreen
import dev.emulator.platform.app.ui.screens.DeviceScreen
import dev.emulator.platform.app.ui.screens.EngineerScreen
import dev.emulator.platform.app.ui.screens.ProjectsScreen
import dev.emulator.platform.app.ui.screens.SettingsScreen
import dev.emulator.platform.app.ui.screens.TerminalScreen
import dev.emulator.platform.core.domain.ApprovalRequest
import kotlinx.coroutines.delay

private data class Destination(
    val route: String,
    val label: String,
    val icon: ImageVector,
)

private val destinations = listOf(
    Destination("dashboard", "Home", Icons.Default.Home),
    Destination("projects", "Projects", Icons.Default.List),
    Destination("engineer", "Engineer", Icons.Default.Build),
    Destination("terminal", "Terminal", Icons.Default.Send),
    Destination("builds", "Builds", Icons.Default.PlayArrow),
    Destination("device", "Device", Icons.Default.Phone),
    Destination("settings", "Settings", Icons.Default.Settings),
)

@Composable
fun EmulatorAppUi() {
    val vm: EmulatorViewModel = viewModel()
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val currentRoute = backStack?.destination?.route
    val pending by vm.pendingApproval.collectAsState()
    val notice by vm.notice.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(notice) {
        if (notice != null) {
            snackbarHostState.showSnackbar(notice!!)
            vm.clearNotice()
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                destinations.forEach { destination ->
                    NavigationBarItem(
                        selected = currentRoute == destination.route,
                        onClick = {
                            navController.navigate(destination.route) {
                                popUpTo("dashboard") { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        icon = {
                            Icon(
                                imageVector = destination.icon,
                                contentDescription = destination.label,
                            )
                        },
                        alwaysShowLabel = false,
                    )
                }
            }
        },
    ) { padding ->
        NavHost(
            navController = navController,
            startDestination = "dashboard",
            modifier = Modifier.padding(padding),
        ) {
            composable("dashboard") { DashboardScreen(vm, onOpenEngineer = { navController.navigate("engineer") }) }
            composable("projects") { ProjectsScreen(vm) }
            composable("engineer") { EngineerScreen(vm) }
            composable("terminal") { TerminalScreen(vm) }
            composable("builds") { BuildScreen(vm) }
            composable("device") { DeviceScreen(vm) }
            composable("settings") { SettingsScreen(vm) }
        }
    }

    pending?.let { request ->
        ApprovalDialog(request = request, onResolve = { approved -> vm.resolveApproval(approved) })
    }
}

@Composable
private fun ApprovalDialog(request: ApprovalRequest, onResolve: (Boolean) -> Unit) {
    AlertDialog(
        onDismissRequest = { onResolve(false) },
        title = {
            Text("Approval required", fontWeight = FontWeight.Black)
        },
        text = {
            androidx.compose.foundation.layout.Column {
                Text(
                    text = request.toolName,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.primary,
                )
                Text(
                    text = request.summary,
                    modifier = Modifier.padding(top = 6.dp),
                    style = MaterialTheme.typography.bodyMedium,
                )
                Text(
                    text = request.detail,
                    modifier = Modifier.padding(top = 8.dp),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { onResolve(true) }) {
                Text("APPROVE", fontWeight = FontWeight.Black)
            }
        },
        dismissButton = {
            TextButton(onClick = { onResolve(false) }) {
                Text("DENY")
            }
        },
    )
}
