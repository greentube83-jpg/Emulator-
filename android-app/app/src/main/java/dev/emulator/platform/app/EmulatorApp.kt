package dev.emulator.platform.app

import android.app.Application
import dev.emulator.platform.app.di.AppContainer

class EmulatorApp : Application() {

    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}
