package dev.emulator.platform.agent

import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import dev.emulator.platform.agent.provider.ChatMessage
import dev.emulator.platform.agent.provider.ChatProvider
import dev.emulator.platform.agent.provider.ChatRequest
import dev.emulator.platform.agent.provider.ProviderException
import dev.emulator.platform.agent.provider.ProviderSettings
import dev.emulator.platform.agent.tools.ToolContext
import dev.emulator.platform.agent.tools.ToolOutcome
import dev.emulator.platform.agent.tools.ToolRegistry
import dev.emulator.platform.core.domain.AuditEntry
import dev.emulator.platform.core.domain.AuditSink
import dev.emulator.platform.core.domain.EngineeringJob
import dev.emulator.platform.core.domain.JobEventKind
import dev.emulator.platform.core.domain.JobEventRecord
import dev.emulator.platform.core.domain.JobState
import dev.emulator.platform.core.domain.JobStateMachine
import dev.emulator.platform.core.domain.JobStore
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive

data class AgentLimits(
    val maxIterations: Int = 40,
    val maxRepairCycles: Int = 5,
)

fun interface ChatProviderFactory {
    fun create(settings: ProviderSettings): ChatProvider
}

/**
 * The autonomous engineering loop:
 * plan → inspect → implement → build → diagnose → repair → rebuild →
 * verify → complete, with durable checkpoints after every exchange so an
 * interrupted job resumes after an application restart.
 */
class AgentEngine(
    private val providerFactory: ChatProviderFactory,
    private val providerSettings: suspend () -> ProviderSettings,
    private val limits: suspend () -> AgentLimits,
    private val registry: ToolRegistry,
    private val store: JobStore,
    private val promptBuilder: PromptBuilder,
    private val audit: AuditSink,
    private val now: () -> Long,
    private val newId: () -> String,
) {

    suspend fun run(jobId: String) {
        var job = store.getJob(jobId) ?: return
        if (job.state.isTerminal || job.state == JobState.PAUSED) return

        // Normalize interrupted jobs into the loop.
        job = when (job.state) {
            JobState.QUEUED -> advance(job, JobState.PLANNING, "planning")
            JobState.PAUSED -> advance(advance(job, JobState.QUEUED, "resumed"), JobState.PLANNING, "planning")
            else -> job
        }
        store.addEvent(event(job, JobState.PLANNING.takeIf { job.state == JobState.PLANNING } ?: job.state, "agent starting"))

        val info = promptBuilder.projectInfo(job.projectId)
        val messages = mutableListOf<ChatMessage>()
        messages += ChatMessage.System(promptBuilder.systemPrompt(job, info))
        val restored = job.checkpointJson?.let { deserializeMessages(it) }.orEmpty()
            .filterNot { it is ChatMessage.System }
        if (restored.isNotEmpty()) {
            messages += restored
        } else {
            messages += ChatMessage.User(promptBuilder.initialUser(job, info))
        }

        var iterations = 0
        var textOnlyStreak = 0

        while (true) {
            currentCoroutineContext().ensureActive()
            job = store.getJob(jobId) ?: return
            if (job.state.isTerminal || job.state == JobState.PAUSED) return

            val settings = providerSettings()
            val provider = providerFactory.create(settings)
            val request = ChatRequest(
                model = settings.model,
                messages = trimMessages(messages, settings.contextLimit),
                tools = registry.specs.map {
                    dev.emulator.platform.agent.provider.ToolCallDef(it.name, it.description, it.parametersJson)
                },
                temperature = settings.temperature,
            )

            val response = try {
                provider.complete(request)
            } catch (first: ProviderException) {
                audit.record(AuditEntry(now(), "agent", "provider_retry", job.id, false, first.message ?: "provider error"))
                delay(2_000)
                try {
                    provider.complete(request)
                } catch (second: ProviderException) {
                    block(job, "AI provider failed after retry: ${second.message}")
                    return
                }
            }

            if (response.toolCalls.isEmpty()) {
                textOnlyStreak++
                val note = response.content?.takeIf { it.isNotBlank() } ?: "(model returned no content)"
                store.addEvent(
                    JobEventRecord(
                        id = newId(),
                        jobId = job.id,
                        at = now(),
                        kind = JobEventKind.NOTE,
                        message = "assistant: ${note.take(500)}",
                    ),
                )
                messages += ChatMessage.Assistant(response.content)
                if (textOnlyStreak >= 3) {
                    block(job, "The model stopped using tools after $textOnlyStreak plain replies. Provider may be misconfigured or out of context.")
                    return
                }
                messages += ChatMessage.User(promptBuilder.continueNudge())
                persistCheckpoint(jobId, messages)
                iterations++
                if (iterations >= limits().maxIterations) {
                    block(job, "Tool iteration budget exhausted (${limits().maxIterations}).")
                    return
                }
                continue
            }
            textOnlyStreak = 0
            messages += ChatMessage.Assistant(response.content, response.toolCalls)

            for (call in response.toolCalls) {
                currentCoroutineContext().ensureActive()
                job = store.getJob(jobId) ?: return
                if (job.state.isTerminal || job.state == JobState.PAUSED) return

                job = applyPreToolState(job, call.name, call.argumentsJson)
                val projectRoot = promptBuilder.projectInfo(job.projectId)?.rootPath
                if (projectRoot == null) {
                    block(job, "Project workspace unavailable; cannot execute ${call.name}.")
                    return
                }

                val outcome = registry.invoke(
                    name = call.name,
                    argumentsJson = call.argumentsJson,
                    ctx = ToolContext(jobId = job.id, projectId = job.projectId, projectRoot = projectRoot),
                )

                audit.record(
                    AuditEntry(now(), "agent", call.name, job.id, outcome.success, outcome.output.take(200)),
                )
                store.addEvent(
                    JobEventRecord(
                        id = newId(),
                        jobId = job.id,
                        at = now(),
                        kind = JobEventKind.TOOL,
                        message = "${call.name} ${if (outcome.success) "ok" else "FAILED"}: ${outcome.output.take(400)}",
                        dataJson = call.argumentsJson.take(2_000),
                    ),
                )

                if (call.name == "write_file" && outcome.success) {
                    val path = runCatching {
                        JsonParser.parseString(call.argumentsJson).asJsonObject.str("path")
                    }.getOrNull()
                    if (path != null && path !in job.changedFiles) {
                        job = job.copy(changedFiles = job.changedFiles + path, updatedAt = now())
                        store.saveJob(job)
                    }
                }

                if (call.name == "run_gradle") {
                    if (outcome.success) {
                        job = job.copy(failureExplanation = null, updatedAt = now())
                        store.saveJob(job)
                    } else {
                        val cycles = job.repairCycles + 1
                        job = job.copy(
                            repairCycles = cycles,
                            failureExplanation = outcome.output.take(800),
                            updatedAt = now(),
                        )
                        store.saveJob(job)
                        job = advance(job, JobState.DIAGNOSING, "build failure #$cycles")
                        if (cycles > limits().maxRepairCycles) {
                            messages += ChatMessage.Tool(call.id, call.name, modelView(outcome))
                            persistCheckpoint(jobId, messages)
                            block(job, "Repair budget exhausted after $cycles failed builds. Last failure: ${outcome.output.take(400)}")
                            return
                        }
                    }
                }

                messages += ChatMessage.Tool(call.id, call.name, modelView(outcome))

                if (call.name == "complete_job" && outcome.success) {
                    job = advance(job, JobState.VERIFYING, "evidence accepted")
                    job = advance(job, JobState.COMPLETED, "verified and complete")
                    store.addEvent(
                        JobEventRecord(
                            id = newId(),
                            jobId = job.id,
                            at = now(),
                            kind = JobEventKind.NOTE,
                            message = "Job completed: ${outcome.output.take(600)}",
                        ),
                    )
                    persistCheckpoint(jobId, messages)
                    return
                }
            }

            persistCheckpoint(jobId, messages)
            iterations++
            if (iterations >= limits().maxIterations) {
                block(job, "Tool iteration budget exhausted (${limits().maxIterations}).")
                return
            }
        }
    }

    // ------------------------------------------------------------ helpers

    private suspend fun applyPreToolState(job: EngineeringJob, tool: String, argsJson: String): EngineeringJob = when {
        tool == "write_file" -> advance(job, JobState.IMPLEMENTING, "editing source")
        tool == "run_gradle" -> {
            val target = if (job.state == JobState.REPAIRING || job.state == JobState.DIAGNOSING) {
                JobState.REBUILDING
            } else {
                JobState.BUILDING
            }
            val tasks = runCatching {
                JsonParser.parseString(argsJson).asJsonObject.strArray("tasks").joinToString(" ")
            }.getOrDefault("")
            advance(job, target, "gradle $tasks".trim())
        }
        tool.startsWith("device_") && tool != "device_list" -> advance(job, JobState.VERIFYING, "device verification")
        else -> job
    }

    /** Best-effort transition: heuristics never corrupt an illegal state. */
    private suspend fun advance(job: EngineeringJob, to: JobState, step: String): EngineeringJob {
        if (job.state == to) {
            val touched = job.copy(currentStep = step, updatedAt = now())
            store.saveJob(touched)
            return touched
        }
        if (!JobState.canTransition(job.state, to)) return job
        val next = JobStateMachine.transition(job, to, now(), step)
        store.saveJob(next)
        store.addEvent(
            JobEventRecord(
                id = newId(),
                jobId = job.id,
                at = now(),
                kind = JobEventKind.STATE,
                message = "${job.state} -> $to ($step)",
            ),
        )
        return next
    }

    private suspend fun block(job: EngineeringJob, reason: String): EngineeringJob {
        val blocked = JobStateMachine.blocked(job, now(), reason)
        store.saveJob(blocked)
        store.addEvent(
            JobEventRecord(
                id = newId(),
                jobId = job.id,
                at = now(),
                kind = JobEventKind.FAILURE,
                message = "BLOCKED: $reason",
            ),
        )
        return blocked
    }

    private fun event(job: EngineeringJob, kind: JobState, message: String): JobEventRecord =
        JobEventRecord(
            id = newId(),
            jobId = job.id,
            at = now(),
            kind = JobEventKind.STATE,
            message = message,
            dataJson = kind.name,
        )

    private fun modelView(outcome: ToolOutcome): String {
        val head = if (outcome.output.length <= 6_000) outcome.output
        else outcome.output.take(3_000) + "\n...[truncated]...\n" + outcome.output.takeLast(2_500)
        return (if (outcome.success) "OK\n" else "FAILED\n") + head
    }

    private suspend fun persistCheckpoint(jobId: String, messages: List<ChatMessage>) {
        val job = store.getJob(jobId) ?: return
        var json = serializeMessages(messages)
        if (json.length > 400_000) {
            val pruned = messages.toMutableList()
            while (pruned.size > 6 && json.length > 400_000) {
                val idx = (1 until pruned.size).firstOrNull { pruned[it] is ChatMessage.Assistant } ?: break
                var end = idx + 1
                while (end < pruned.size && pruned[end] is ChatMessage.Tool) end++
                pruned.subList(idx, end).clear()
                json = serializeMessages(pruned)
            }
        }
        store.saveJob(job.copy(checkpointJson = json, updatedAt = now()))
    }

    private fun estimateChars(messages: List<ChatMessage>): Int = messages.sumOf { message ->
        when (message) {
            is ChatMessage.System -> message.content.length
            is ChatMessage.User -> message.content.length
            is ChatMessage.Assistant -> (message.content?.length ?: 0) +
                message.toolCalls.sumOf { it.name.length + it.argumentsJson.length }
            is ChatMessage.Tool -> message.content.length + message.name.length
        }
    }

    private fun trimMessages(messages: List<ChatMessage>, contextLimit: Int): List<ChatMessage> {
        val budgetChars = (contextLimit.coerceIn(2_048, 200_000)) * 3
        val result = messages.toMutableList()
        var guard = 0
        while (estimateChars(result) > budgetChars && result.size > 3 && guard < 200) {
            guard++
            val idx = (1 until result.size).firstOrNull { result[it] is ChatMessage.Assistant } ?: break
            var end = idx + 1
            while (end < result.size && result[end] is ChatMessage.Tool) end++
            result.subList(idx, end).clear()
        }
        return result
    }

    // ----------------------------------------------------- checkpoint io

    internal fun serializeMessages(messages: List<ChatMessage>): String =
        MessageCodec.serialize(messages)

    internal fun deserializeMessages(json: String): List<ChatMessage> =
        MessageCodec.deserialize(json)
}

private fun JsonObject.str(key: String): String? =
    get(key)?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { it.isNotBlank() }

private fun JsonObject.strArray(key: String): List<String> {
    val element = get(key) ?: return emptyList()
    return when {
        element.isJsonPrimitive -> listOf(element.asString)
        element.isJsonArray -> element.asJsonArray.mapNotNull { if (it.isJsonPrimitive) it.asString else null }
        else -> emptyList()
    }
}
