package dev.emulator.platform.app.worker

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import dev.emulator.platform.app.EmulatorApp
import dev.emulator.platform.core.domain.JobStateMachine
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException

/**
 * Durable execution of one engineering job. WorkManager keeps the job
 * alive across process death; the agent engine resumes from the persisted
 * checkpoint inside the job row.
 */
class EngineeringJobWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val jobId = inputData.getString(KEY_JOB_ID) ?: return Result.failure()
        val container = (applicationContext as EmulatorApp).container

        return try {
            container.engine.run(jobId)
            Result.success()
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            if (runAttemptCount < 3) {
                Result.retry()
            } else {
                val job = container.jobStore.getJob(jobId)
                if (job != null && !job.state.isTerminal) {
                    val blocked = JobStateMachine.blocked(
                        job,
                        System.currentTimeMillis(),
                        "Engineering engine crashed: ${error.message ?: error::class.java.simpleName}",
                    )
                    container.jobStore.saveJob(blocked)
                }
                Result.failure()
            }
        }
    }

    companion object {
        const val KEY_JOB_ID = "jobId"

        fun enqueue(context: Context, jobId: String) {
            val request = OneTimeWorkRequestBuilder<EngineeringJobWorker>()
                .setInputData(workDataOf(KEY_JOB_ID to jobId))
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context)
                .enqueueUniqueWork("engineering-job-$jobId", ExistingWorkPolicy.KEEP, request)
        }

        fun cancel(context: Context, jobId: String) {
            WorkManager.getInstance(context).cancelUniqueWork("engineering-job-$jobId")
        }
    }
}
