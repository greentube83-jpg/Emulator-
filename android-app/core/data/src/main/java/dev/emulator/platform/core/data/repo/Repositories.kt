package dev.emulator.platform.core.data.repo

import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import dev.emulator.platform.core.data.db.ArtifactDao
import dev.emulator.platform.core.data.db.ArtifactEntity
import dev.emulator.platform.core.data.db.JobDao
import dev.emulator.platform.core.data.db.JobEntity
import dev.emulator.platform.core.data.db.JobEventDao
import dev.emulator.platform.core.data.db.JobEventEntity
import dev.emulator.platform.core.data.db.ProjectDao
import dev.emulator.platform.core.data.db.ProjectEntity
import dev.emulator.platform.core.domain.ArtifactRef
import dev.emulator.platform.core.domain.EngineeringJob
import dev.emulator.platform.core.domain.JobEventKind
import dev.emulator.platform.core.domain.JobEventRecord
import dev.emulator.platform.core.domain.JobState
import dev.emulator.platform.core.domain.JobStore
import dev.emulator.platform.core.domain.ProjectRef
import dev.emulator.platform.core.domain.ProjectStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val gson = Gson()
private val stringListType = object : TypeToken<List<String>>() {}.type

internal fun ProjectEntity.toDomain() = ProjectRef(
    id = id,
    name = name,
    rootPath = rootPath,
    vcsRootPath = vcsRootPath,
    lastCommit = lastCommit,
    addedAt = addedAt,
    isolatedWorkspace = isolatedWorkspace,
)

internal fun ProjectRef.toEntity() = ProjectEntity(
    id = id,
    name = name,
    rootPath = rootPath,
    vcsRootPath = vcsRootPath,
    lastCommit = lastCommit,
    addedAt = addedAt,
    isolatedWorkspace = isolatedWorkspace,
)

internal fun JobEntity.toDomain(): EngineeringJob {
    val files: List<String> = try {
        @Suppress("UNCHECKED_CAST")
        gson.fromJson<List<String>>(changedFilesJson, stringListType) ?: emptyList()
    } catch (_: Exception) {
        emptyList()
    }
    return EngineeringJob(
        id = id,
        objective = objective,
        projectId = projectId,
        state = runCatching { JobState.valueOf(state) }.getOrDefault(JobState.BLOCKED),
        createdAt = createdAt,
        updatedAt = updatedAt,
        sourceCommit = sourceCommit,
        changedFiles = files,
        failureExplanation = failureExplanation,
        checkpointJson = checkpointJson,
        repairCycles = repairCycles,
        lastBuildId = lastBuildId,
        currentStep = currentStep,
    )
}

internal fun EngineeringJob.toEntity() = JobEntity(
    id = id,
    objective = objective,
    projectId = projectId,
    state = state.name,
    createdAt = createdAt,
    updatedAt = updatedAt,
    sourceCommit = sourceCommit,
    changedFilesJson = gson.toJson(changedFiles),
    failureExplanation = failureExplanation,
    checkpointJson = checkpointJson,
    repairCycles = repairCycles,
    lastBuildId = lastBuildId,
    currentStep = currentStep,
)

internal fun JobEventEntity.toDomain() = JobEventRecord(
    id = id,
    jobId = jobId,
    at = at,
    kind = runCatching { JobEventKind.valueOf(kind) }.getOrDefault(JobEventKind.NOTE),
    message = message,
    dataJson = dataJson,
)

internal fun ArtifactEntity.toDomain() = ArtifactRef(
    id = id,
    jobId = jobId,
    path = path,
    type = type,
    sha256 = sha256,
    sizeBytes = sizeBytes,
    createdAt = createdAt,
)

class JobStoreImpl(
    private val jobDao: JobDao,
    private val eventDao: JobEventDao,
    private val artifactDao: ArtifactDao,
) : JobStore {

    override fun observeJobs(): Flow<List<EngineeringJob>> =
        jobDao.observeAll().map { list -> list.map { it.toDomain() } }

    override fun observeEvents(jobId: String): Flow<List<JobEventRecord>> =
        eventDao.observeForJob(jobId).map { list -> list.map { it.toDomain() } }

    override suspend fun getJob(jobId: String): EngineeringJob? = jobDao.byId(jobId)?.toDomain()

    override suspend fun saveJob(job: EngineeringJob) {
        jobDao.upsert(job.toEntity())
    }

    override suspend fun addEvent(event: JobEventRecord) {
        eventDao.insert(
            JobEventEntity(
                id = event.id,
                jobId = event.jobId,
                at = event.at,
                kind = event.kind.name,
                message = event.message,
                dataJson = event.dataJson,
            ),
        )
    }

    override fun observeArtifacts(): Flow<List<ArtifactRef>> =
        artifactDao.observeAll().map { list -> list.map { it.toDomain() } }

    override suspend fun addArtifact(artifact: ArtifactRef) {
        artifactDao.insert(
            ArtifactEntity(
                id = artifact.id,
                jobId = artifact.jobId,
                path = artifact.path,
                type = artifact.type,
                sha256 = artifact.sha256,
                sizeBytes = artifact.sizeBytes,
                createdAt = artifact.createdAt,
            ),
        )
    }

    override suspend fun artifactsForJob(jobId: String): List<ArtifactRef> =
        artifactDao.forJob(jobId).map { it.toDomain() }
}

class ProjectStoreImpl(
    private val projectDao: ProjectDao,
) : ProjectStore {

    override fun observeProjects(): Flow<List<ProjectRef>> =
        projectDao.observeAll().map { list -> list.map { it.toDomain() } }

    override suspend fun getProject(projectId: String): ProjectRef? =
        projectDao.byId(projectId)?.toDomain()

    override suspend fun upsertProject(project: ProjectRef) {
        projectDao.upsert(project.toEntity())
    }

    override suspend fun deleteProject(projectId: String) {
        projectDao.delete(projectId)
    }
}
