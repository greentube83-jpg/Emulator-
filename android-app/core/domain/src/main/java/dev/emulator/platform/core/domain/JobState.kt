package dev.emulator.platform.core.domain

/**
 * Persistent engineering-job lifecycle.
 *
 * The first twelve values are the required workflow states; PAUSED is an
 * additional persistence state so long-running jobs can be suspended and
 * resumed without losing their checkpoint (section 9: "Support pausing,
 * resuming and cancelling jobs").
 */
enum class JobState {
    QUEUED,
    PLANNING,
    IMPLEMENTING,
    BUILDING,
    TESTING,
    DIAGNOSING,
    REPAIRING,
    REBUILDING,
    VERIFYING,
    COMPLETED,
    BLOCKED,
    CANCELLED,
    PAUSED;

    val isTerminal: Boolean
        get() = this == COMPLETED || this == CANCELLED

    val isActive: Boolean
        get() = !isTerminal && this != PAUSED

    companion object {
        private val allowed: Map<JobState, Set<JobState>> = mapOf(
            QUEUED to setOf(PLANNING, PAUSED, BLOCKED, CANCELLED),
            PAUSED to setOf(QUEUED, CANCELLED),
            PLANNING to setOf(IMPLEMENTING, BUILDING, TESTING, DIAGNOSING, VERIFYING, BLOCKED, PAUSED, CANCELLED),
            IMPLEMENTING to setOf(BUILDING, TESTING, DIAGNOSING, VERIFYING, BLOCKED, PAUSED, CANCELLED),
            BUILDING to setOf(TESTING, DIAGNOSING, IMPLEMENTING, REBUILDING, VERIFYING, BLOCKED, PAUSED, CANCELLED),
            TESTING to setOf(VERIFYING, DIAGNOSING, BUILDING, REBUILDING, BLOCKED, PAUSED, CANCELLED),
            DIAGNOSING to setOf(REPAIRING, REBUILDING, VERIFYING, BLOCKED, CANCELLED),
            REPAIRING to setOf(REBUILDING, DIAGNOSING, VERIFYING, BLOCKED, CANCELLED),
            REBUILDING to setOf(TESTING, BUILDING, DIAGNOSING, VERIFYING, BLOCKED, CANCELLED),
            VERIFYING to setOf(COMPLETED, DIAGNOSING, REPAIRING, BLOCKED, CANCELLED),
            BLOCKED to setOf(QUEUED, CANCELLED),
            COMPLETED to emptySet(),
            CANCELLED to emptySet(),
        )

        fun canTransition(from: JobState, to: JobState): Boolean =
            from == to || (allowed[from]?.contains(to) == true)

        fun allowedTargets(from: JobState): Set<JobState> = allowed[from].orEmpty()
    }
}

/**
 * Pure state-machine helper: validates a transition and returns the updated
 * job. Throws [IllegalStateException] on an illegal transition so misuse is
 * caught immediately instead of silently corrupting job history.
 */
object JobStateMachine {
    fun transition(job: EngineeringJob, to: JobState, at: Long, step: String? = null): EngineeringJob {
        check(JobState.canTransition(job.state, to)) {
            "Illegal job transition ${job.state} -> $to for job ${job.id}"
        }
        return job.copy(
            state = to,
            updatedAt = at,
            currentStep = step ?: job.currentStep,
            failureExplanation = if (to == JobState.PLANNING || to == JobState.IMPLEMENTING || to == JobState.COMPLETED) null else job.failureExplanation,
        )
    }

    fun blocked(job: EngineeringJob, at: Long, reason: String): EngineeringJob {
        val next = when {
            job.state == JobState.BLOCKED -> job
            JobState.canTransition(job.state, JobState.BLOCKED) ->
                transition(job, JobState.BLOCKED, at, step = "blocked")
            // Safety net: a blocked job must always be representable, even if
            // the recorded state was unusual.
            else -> job.copy(state = JobState.BLOCKED, currentStep = "blocked")
        }
        return next.copy(failureExplanation = reason, updatedAt = at)
    }
}
