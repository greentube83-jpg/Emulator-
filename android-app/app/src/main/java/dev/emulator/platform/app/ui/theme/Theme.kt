package dev.emulator.platform.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val SteelBlue = Color(0xFF326B8A)
val LabBackground = Color(0xFFDCE8F0)
val InkColor = Color(0xFF152630)
val MintColor = Color(0xFF117D72)
val AlertColor = Color(0xFFB94843)

private val EmulatorColors = lightColorScheme(
    primary = SteelBlue,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD3E2EA),
    onPrimaryContainer = Color(0xFF0E1A22),
    secondary = MintColor,
    onSecondary = Color.White,
    background = LabBackground,
    onBackground = InkColor,
    surface = Color(0xFFF7FAFC),
    onSurface = InkColor,
    surfaceVariant = Color(0xFFEDF3F6),
    onSurfaceVariant = Color(0xFF516774),
    outline = Color(0xFFC6D5DE),
    error = AlertColor,
    onError = Color.White,
)

@Composable
fun EmulatorTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = EmulatorColors,
        typography = Typography(),
        content = content,
    )
}
