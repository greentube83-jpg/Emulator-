package dev.emulator.platform.core.data.db

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "projects")
data class ProjectEntity(
    @PrimaryKey val id: String,
    val name: String,
    val rootPath: String,
    val vcsRootPath: String?,
    val lastCommit: String?,
    val addedAt: Long,
    val isolatedWorkspace: Boolean,
)

@Entity(
    tableName = "jobs",
    indices = [Index("state"), Index("projectId"), Index("updatedAt")],
)
data class JobEntity(
    @PrimaryKey val id: String,
    val objective: String,
    val projectId: String,
    val state: String,
    val createdAt: Long,
    val updatedAt: Long,
    val sourceCommit: String?,
    val changedFilesJson: String,
    val failureExplanation: String?,
    val checkpointJson: String?,
    val repairCycles: Int,
    val lastBuildId: String?,
    val currentStep: String?,
)

@Entity(
    tableName = "job_events",
    indices = [Index("jobId"), Index("jobId", "at")],
)
data class JobEventEntity(
    @PrimaryKey val id: String,
    val jobId: String,
    val at: Long,
    val kind: String,
    val message: String,
    val dataJson: String?,
)

@Entity(
    tableName = "artifacts",
    indices = [Index("jobId"), Index("createdAt")],
)
data class ArtifactEntity(
    @PrimaryKey val id: String,
    val jobId: String?,
    val path: String,
    val type: String,
    val sha256: String,
    val sizeBytes: Long,
    val createdAt: Long,
)
