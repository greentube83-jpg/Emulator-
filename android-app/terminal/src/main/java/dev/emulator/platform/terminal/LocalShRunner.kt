package dev.emulator.platform.terminal

import dev.emulator.platform.core.domain.CommandRequest
import dev.emulator.platform.core.domain.CommandResult
import dev.emulator.platform.core.domain.CommandRunner
import dev.emulator.platform.core.domain.ShellKind
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Executes commands with the local shell (`/system/bin/sh` on Android,
 * `bash`/`sh` under Termux when configured). Real processes, real exit
 * codes, streamed output, hard timeouts and cooperative cancellation.
 */
class LocalShRunner(
    override val shellKind: ShellKind = ShellKind.LOCAL_SH,
    private val shellPath: () -> String = { "sh" },
) : CommandRunner {

    override suspend fun exec(
        request: CommandRequest,
        onOutput: ((line: String, isError: Boolean) -> Unit)?,
    ): CommandResult = withContext(Dispatchers.IO) {
        val startedAt = System.currentTimeMillis()
        val requestedCwd: String? = request.cwd
        val requestedDir: File? = if (requestedCwd != null) File(requestedCwd).takeIf { it.isDirectory } else null
        val tmpDir: File = File("/data/local/tmp").takeIf { it.isDirectory } ?: File(".")
        val cwd: File = requestedDir ?: tmpDir
        val shell = shellPath().ifBlank { "sh" }
        val process = try {
            ProcessBuilder(listOf(shell, "-c", request.command))
                .directory(cwd)
                .apply {
                    environment().putAll(request.env)
                    redirectErrorStream(false)
                }
                .start()
        } catch (error: Exception) {
            return@withContext CommandResult(
                command = request.command,
                exitCode = -1,
                timedOut = false,
                stdout = "",
                stderr = "Failed to start shell '$shell': ${error.message}",
                truncated = false,
                durationMs = System.currentTimeMillis() - startedAt,
            )
        }

        try {
            coroutineScope {
                val stdout = StringBuilder()
                val stderr = StringBuilder()
                var truncated = false

                fun pump(reader: BufferedReader, sink: StringBuilder, isError: Boolean) = launch {
                    try {
                        reader.forEachLine { line ->
                            ensureActive()
                            synchronized(sink) {
                                if (sink.length + line.length + 1 <= request.maxOutputBytes) {
                                    if (sink.isNotEmpty()) sink.append('\n')
                                    sink.append(line)
                                } else {
                                    truncated = true
                                }
                            }
                            onOutput?.invoke(line, isError)
                        }
                    } catch (_: Exception) {
                        // stream closed / coroutine cancelled
                    }
                }

                val outJob = pump(InputStreamReader(process.inputStream).buffered(), stdout, false)
                val errJob = pump(InputStreamReader(process.errorStream).buffered(), stderr, true)

                val finished: Boolean
                var timedOut = false
                withContext(Dispatchers.IO) {
                    val deadline = startedAt + request.timeoutMs
                    while (isActive) {
                        if (process.waitFor(200, TimeUnit.MILLISECONDS)) break
                        if (System.currentTimeMillis() > deadline) {
                            timedOut = true
                            destroyTree(process)
                            if (!process.waitFor(1, TimeUnit.SECONDS)) process.destroyForcibly()
                            break
                        }
                    }
                }
                finished = !process.isAlive || runCatching { process.waitFor(1, TimeUnit.SECONDS) }.getOrDefault(false)

                if (!timedOut && !finished) {
                    destroyTree(process)
                    process.waitFor(1, TimeUnit.SECONDS)
                }
                outJob.join()
                errJob.join()

                if (!timedOut && process.isAlive) timedOut = true
                val exitCode = if (timedOut) -1 else runCatching { process.exitValue() }.getOrDefault(-1)
                val stdoutText: String
                val stderrText: String
                synchronized(stdout) { stdoutText = stdout.toString() }
                synchronized(stderr) { stderrText = stderr.toString() }

                CommandResult(
                    command = request.command,
                    exitCode = exitCode,
                    timedOut = timedOut,
                    stdout = stdoutText,
                    stderr = stderrText,
                    truncated = truncated,
                    durationMs = System.currentTimeMillis() - startedAt,
                )
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            process.destroy()
            process.waitFor(1, TimeUnit.SECONDS)
            throw cancelled
        } finally {
            runCatching { process.inputStream.close() }
            runCatching { process.errorStream.close() }
            runCatching { process.outputStream.close() }
        }
    }

    /**
     * Destroys the whole process tree: descendants are enumerated while the
     * parent still owns them, then terminated before the parent. Killing only
     * the parent can leave an orphaned child holding the output pipes open,
     * which stalls the reader coroutines until that child exits on its own.
     * [Process.toHandle] is unavailable on older Android runtimes, so any
     * failure degrades to destroying the direct child only.
     */
    private fun destroyTree(process: Process) {
        try {
            process.toHandle().descendants().use { handles ->
                handles.forEach { handle -> runCatching { handle.destroy() } }
            }
        } catch (_: Throwable) {
            // Older runtime without ProcessHandle — direct destroy follows.
        }
        process.destroy()
    }
}
