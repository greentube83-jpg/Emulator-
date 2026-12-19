package dev.emulator.platform.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import dev.emulator.platform.app.ui.EmulatorAppUi
import dev.emulator.platform.app.ui.theme.EmulatorTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            EmulatorTheme {
                EmulatorAppUi()
            }
        }
    }
}
