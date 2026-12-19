package dev.emulator.platform.core.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        ProjectEntity::class,
        JobEntity::class,
        JobEventEntity::class,
        ArtifactEntity::class,
    ],
    version = 1,
    exportSchema = false,
)
abstract class EmulatorDatabase : RoomDatabase() {
    abstract fun projectDao(): ProjectDao
    abstract fun jobDao(): JobDao
    abstract fun jobEventDao(): JobEventDao
    abstract fun artifactDao(): ArtifactDao

    companion object {
        @Volatile
        private var instance: EmulatorDatabase? = null

        fun get(context: Context): EmulatorDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    EmulatorDatabase::class.java,
                    "emulator.db",
                ).build().also { instance = it }
            }
    }
}
