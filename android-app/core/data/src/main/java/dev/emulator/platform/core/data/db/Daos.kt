package dev.emulator.platform.core.data.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface ProjectDao {
    @Query("SELECT * FROM projects ORDER BY addedAt DESC")
    fun observeAll(): Flow<List<ProjectEntity>>

    @Query("SELECT * FROM projects WHERE id = :id LIMIT 1")
    suspend fun byId(id: String): ProjectEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(project: ProjectEntity)

    @Query("DELETE FROM projects WHERE id = :id")
    suspend fun delete(id: String)
}

@Dao
interface JobDao {
    @Query("SELECT * FROM jobs ORDER BY updatedAt DESC")
    fun observeAll(): Flow<List<JobEntity>>

    @Query("SELECT * FROM jobs WHERE id = :id LIMIT 1")
    suspend fun byId(id: String): JobEntity?

    @Query("SELECT * FROM jobs WHERE state NOT IN ('COMPLETED', 'CANCELLED')")
    suspend fun unfinished(): List<JobEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(job: JobEntity)

    @Query("UPDATE jobs SET state = :state, updatedAt = :updatedAt WHERE id = :id")
    suspend fun updateState(id: String, state: String, updatedAt: Long)
}

@Dao
interface JobEventDao {
    @Query("SELECT * FROM job_events WHERE jobId = :jobId ORDER BY at ASC, id ASC")
    fun observeForJob(jobId: String): Flow<List<JobEventEntity>>

    @Query("SELECT * FROM job_events WHERE jobId = :jobId ORDER BY at DESC, id DESC LIMIT :limit")
    suspend fun recentForJob(jobId: String, limit: Int): List<JobEventEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(event: JobEventEntity)
}

@Dao
interface ArtifactDao {
    @Query("SELECT * FROM artifacts ORDER BY createdAt DESC")
    fun observeAll(): Flow<List<ArtifactEntity>>

    @Query("SELECT * FROM artifacts WHERE jobId = :jobId ORDER BY createdAt DESC")
    suspend fun forJob(jobId: String): List<ArtifactEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(artifact: ArtifactEntity)
}
