package dev.emulator.platform.app.di

import dev.emulator.platform.core.domain.ApprovalGate
import dev.emulator.platform.core.domain.ApprovalRequest
import dev.emulator.platform.core.domain.AuditEntry
import dev.emulator.platform.core.domain.AuditSink
import java.io.File
import java.time.Instant
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * In-app approval gate: suspends the agent until the user taps Approve or
 * Deny in the UI (120s timeout denies by default).
 */
class InAppApprovalGate : ApprovalGate {

    private val _pending = MutableStateFlow<ApprovalRequest?>(null)
    private var deferred: kotlinx.coroutines.CompletableDeferred<Boolean>? = null

    override val pending: StateFlow<ApprovalRequest?> = _pending

    override suspend fun requestApproval(request: ApprovalRequest): Boolean {
        while (_pending.value != null) delay(300)
        val result = kotlinx.coroutines.CompletableDeferred<Boolean>()
        _pending.value = request
        deferred = result
        val approved = withTimeoutOrNull(120_000) { result.await() } ?: false
        _pending.value = null
        deferred = null
        return approved
    }

    override fun resolve(approvalId: String, approved: Boolean) {
        if (_pending.value?.id == approvalId) {
            deferred?.complete(approved)
        }
    }
}

/**
 * Append-only audit log on local storage (settings → Storage path shown in
 * UI). Every tool approval and execution is recorded here.
 */
class FileAuditSink(
    private val file: File,
) : AuditSink {

    private val lock = Any()

    override suspend fun record(entry: AuditEntry) {
        withContext(Dispatchers.IO) {
            val line = buildString {
                append(Instant.ofEpochMilli(entry.at).toString())
                append(" actor=").append(entry.actor)
                append(" action=").append(entry.action)
                append(" target=").append(entry.target)
                append(" allowed=").append(entry.allowed)
                append(" detail=").append(entry.detail.replace('\n', ' ').take(400))
                append('\n')
            }
            synchronized(lock) {
                runCatching { file.appendText(line) }
            }
        }
    }

    fun path(): String = file.absolutePath
}
