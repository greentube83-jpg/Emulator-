package dev.emulator.platform.core.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class JobStateMachineTest {

    private fun job(state: JobState) = EngineeringJob(
        id = "job-1",
        objective = "Test objective",
        projectId = "p1",
        state = state,
        createdAt = 1_000,
        updatedAt = 1_000,
    )

    @Test
    fun `happy path reaches COMPLETED`() {
        var current = job(JobState.QUEUED)
        val path = listOf(
            JobState.PLANNING,
            JobState.IMPLEMENTING,
            JobState.BUILDING,
            JobState.TESTING,
            JobState.VERIFYING,
            JobState.COMPLETED,
        )
        path.forEach { target ->
            assertTrue("${current.state} -> $target must be legal", JobState.canTransition(current.state, target))
            current = JobStateMachine.transition(current, target, at = 2_000)
        }
        assertEquals(JobState.COMPLETED, current.state)
        assertTrue(current.state.isTerminal)
    }

    @Test
    fun `failure loop diagnosis repair rebuild testing`() {
        var current = job(JobState.BUILDING)
        listOf(JobState.DIAGNOSING, JobState.REPAIRING, JobState.REBUILDING, JobState.TESTING).forEach { target ->
            assertTrue(JobState.canTransition(current.state, target))
            current = JobStateMachine.transition(current, target, at = 3_000)
        }
        assertEquals(JobState.TESTING, current.state)
    }

    @Test
    fun `illegal transitions are rejected`() {
        assertFalse(JobState.canTransition(JobState.COMPLETED, JobState.PLANNING))
        assertFalse(JobState.canTransition(JobState.CANCELLED, JobState.QUEUED))
        assertFalse(JobState.canTransition(JobState.QUEUED, JobState.COMPLETED))
        assertFalse(JobState.canTransition(JobState.PLANNING, JobState.COMPLETED))
        assertFalse(JobState.canTransition(JobState.PAUSED, JobState.BUILDING))
    }

    @Test
    fun `every active state can be blocked or cancelled`() {
        val activeStates = JobState.entries.filter { it.isActive }
        activeStates.forEach { state ->
            assertTrue("$state -> BLOCKED", JobState.canTransition(state, JobState.BLOCKED))
            assertTrue("$state -> CANCELLED", JobState.canTransition(state, JobState.CANCELLED))
        }
    }

    @Test
    fun `paused job resumes through QUEUED`() {
        assertTrue(JobState.canTransition(JobState.PAUSED, JobState.QUEUED))
        assertTrue(JobState.canTransition(JobState.QUEUED, JobState.PLANNING))
        assertFalse(JobState.canTransition(JobState.PAUSED, JobState.PLANNING))
    }

    @Test
    fun `blocked job records the reason`() {
        val blocked = JobStateMachine.blocked(job(JobState.BUILDING), at = 5_000, reason = "gradle exploded")
        assertEquals(JobState.BLOCKED, blocked.state)
        assertEquals("gradle exploded", blocked.failureExplanation)
    }

    @Test
    fun `transition updates timestamp and step`() {
        val next = JobStateMachine.transition(job(JobState.PLANNING), JobState.IMPLEMENTING, at = 9_999, step = "editing")
        assertEquals(9_999, next.updatedAt)
        assertEquals("editing", next.currentStep)
    }

    @Test(expected = IllegalStateException::class)
    fun `illegal transition throws`() {
        JobStateMachine.transition(job(JobState.COMPLETED), JobState.PLANNING, at = 1)
    }
}
