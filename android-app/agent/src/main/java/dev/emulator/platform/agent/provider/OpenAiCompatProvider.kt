package dev.emulator.platform.agent.provider

import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.BufferedReader
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * Streaming client for any OpenAI-compatible `/chat/completions` endpoint:
 * local Ollama (`http://127.0.0.1:11434/v1`), LM Studio
 * (`http://127.0.0.1:1234/v1`), OpenAI or any custom provider.
 */
class OpenAiCompatProvider(
    private val settings: ProviderSettings,
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(settings.timeoutMs, TimeUnit.MILLISECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build(),
) : ChatProvider {

    override val id: String = "openai-compatible"

    private val gson = Gson()

    override suspend fun complete(
        request: ChatRequest,
        onDelta: ((String) -> Unit)?,
    ): ChatResponse = withContext(Dispatchers.IO) {
        val url = settings.baseUrl.trimEnd('/') + "/chat/completions"
        val body = buildRequestBody(request).toString()
        val httpRequest = Request.Builder()
            .url(url)
            .header("Content-Type", "application/json")
            .apply {
                val key = settings.apiKey?.takeIf { it.isNotBlank() && it != "none" }
                if (key != null) header("Authorization", "Bearer $key")
            }
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()

        try {
            withTimeout(settings.timeoutMs) {
                client.newCall(httpRequest).execute().use { response ->
                    if (!response.isSuccessful) {
                        val errorBody = response.body?.string()?.take(600).orEmpty()
                        throw ProviderException(
                            "Provider HTTP ${response.code} at $url: ${errorBody.ifBlank { response.message }}",
                        )
                    }
                    val contentType = response.header("Content-Type").orEmpty()
                    val source = response.body?.source()
                        ?: throw ProviderException("Empty response body from $url")
                    if (contentType.contains("event-stream")) {
                        parseSse(source.inputStream().bufferedReader(), onDelta)
                    } else {
                        val text = source.readUtf8()
                        parseCompleteJson(text)
                    }
                }
            }
        } catch (error: ProviderException) {
            throw error
        } catch (error: java.util.concurrent.TimeoutException) {
            throw ProviderException("Provider timed out after ${settings.timeoutMs}ms", error)
        } catch (error: Exception) {
            throw ProviderException("Provider request failed: ${error.message}", error)
        }
    }

    // ------------------------------------------------------------- parsing

    private fun parseSse(reader: BufferedReader, onDelta: ((String) -> Unit)?): ChatResponse {
        val content = StringBuilder()
        val callAccumulator = sortedMapOf<Int, MutableToolCall>()
        var finishReason: String? = null

        reader.forEachLine { rawLine ->
            val line = rawLine.trim()
            if (!line.startsWith("data:")) return@forEachLine
            val payload = line.removePrefix("data:").trim()
            if (payload.isEmpty() || payload == "[DONE]") return@forEachLine

            val element = try {
                JsonParser.parseString(payload)
            } catch (_: Exception) {
                return@forEachLine
            }
            if (!element.isJsonObject) return@forEachLine
            val obj = element.asJsonObject

            obj.getAsJsonArray("choices")?.forEach { choiceElement ->
                if (!choiceElement.isJsonObject) return@forEach
                val choice = choiceElement.asJsonObject
                choice.get("finish_reason")?.takeIf { !it.isJsonNull }?.asString?.let {
                    finishReason = it
                }
                val delta = choice.getAsJsonObject("delta") ?: return@forEach
                delta.get("content")?.takeIf { !it.isJsonNull && it.isJsonPrimitive }?.asString?.let {
                    if (it.isNotEmpty()) {
                        content.append(it)
                        onDelta?.invoke(it)
                    }
                }
                delta.getAsJsonArray("tool_calls")?.forEach { callElement ->
                    if (!callElement.isJsonObject) return@forEach
                    val call = callElement.asJsonObject
                    val index = call.get("index")?.takeIf { it.isJsonPrimitive }?.asInt ?: 0
                    val acc = callAccumulator.getOrPut(index) { MutableToolCall() }
                    call.getAsJsonObject("function")?.let { fn ->
                        fn.get("id")?.takeIf { !it.isJsonNull }?.asString?.let { acc.id = it }
                        fn.get("name")?.takeIf { !it.isJsonNull }?.asString?.let { acc.name += it }
                        fn.get("arguments")?.takeIf { !it.isJsonNull && it.isJsonPrimitive }?.asString?.let {
                            acc.arguments += it
                        }
                    }
                    call.get("id")?.takeIf { !it.isJsonNull }?.asString?.let { acc.id = it }
                }
            }
        }

        val toolCalls = callAccumulator.values.mapIndexed { index, acc ->
            ToolCallRequest(
                id = acc.id?.takeIf { it.isNotBlank() } ?: "call_$index",
                name = acc.name,
                argumentsJson = acc.arguments.ifBlank { "{}" },
            )
        }

        if (content.isEmpty() && toolCalls.isEmpty() && finishReason == null) {
            throw ProviderException("Provider returned no content and no tool calls")
        }
        return ChatResponse(
            content = content.toString().ifBlank { null },
            toolCalls = toolCalls,
            finishReason = finishReason,
        )
    }

    private fun parseCompleteJson(text: String): ChatResponse {
        val root = try {
            JsonParser.parseString(text)
        } catch (error: Exception) {
            throw ProviderException("Malformed provider JSON: ${error.message}", error)
        }.asJsonObject

        root.get("error")?.takeIf { it.isJsonObject }?.asJsonObject?.get("message")?.asString?.let {
            throw ProviderException("Provider error: $it")
        }

        val content = StringBuilder()
        val toolCalls = mutableListOf<ToolCallRequest>()
        var finishReason: String? = null

        root.getAsJsonArray("choices")?.forEach { choiceElement ->
            val choice = choiceElement.asJsonObject
            choice.get("finish_reason")?.takeIf { !it.isJsonNull }?.asString?.let { finishReason = it }
            val message = choice.getAsJsonObject("message") ?: return@forEach
            message.get("content")?.takeIf { !it.isJsonNull && it.isJsonPrimitive }?.asString?.let {
                content.append(it)
            }
            message.getAsJsonArray("tool_calls")?.forEach { callElement ->
                val call = callElement.asJsonObject
                val fn = call.getAsJsonObject("function")
                toolCalls += ToolCallRequest(
                    id = call.get("id")?.takeIf { !it.isJsonNull }?.asString
                        ?: "call_${toolCalls.size}",
                    name = fn?.get("name")?.asString.orEmpty(),
                    argumentsJson = fn?.get("arguments")?.takeIf { it.isJsonPrimitive }?.asString
                        ?: "{}",
                )
            }
        }

        return ChatResponse(
            content = content.toString().ifBlank { null },
            toolCalls = toolCalls,
            finishReason = finishReason,
        )
    }

    // ----------------------------------------------------------- request

    private fun buildRequestBody(request: ChatRequest): JsonObject {
        val body = JsonObject()
        body.addProperty("model", request.model)
        body.addProperty("temperature", request.temperature)
        body.addProperty("stream", true)

        val messages = JsonArray()
        request.messages.forEach { message ->
            messages += messageToJson(message)
        }
        body.add("messages", messages)

        if (request.tools.isNotEmpty()) {
            val tools = JsonArray()
            request.tools.forEach { tool ->
                val entry = JsonObject()
                entry.addProperty("type", "function")
                val fn = JsonObject()
                fn.addProperty("name", tool.name)
                fn.addProperty("description", tool.description)
                val parameters = try {
                    JsonParser.parseString(tool.parametersJson)
                } catch (_: Exception) {
                    JsonParser.parseString("""{"type":"object","properties":{}}""")
                }
                fn.add("parameters", parameters)
                entry.add("function", fn)
                tools += entry
            }
            body.add("tools", tools)
            body.addProperty("tool_choice", "auto")
        }
        return body
    }

    private fun messageToJson(message: ChatMessage): JsonObject {
        val obj = JsonObject()
        when (message) {
            is ChatMessage.System -> {
                obj.addProperty("role", "system")
                obj.addProperty("content", message.content)
            }
            is ChatMessage.User -> {
                obj.addProperty("role", "user")
                obj.addProperty("content", message.content)
            }
            is ChatMessage.Assistant -> {
                obj.addProperty("role", "assistant")
                obj.addProperty("content", message.content ?: "")
                if (message.toolCalls.isNotEmpty()) {
                    val calls = JsonArray()
                    message.toolCalls.forEach { call ->
                        val callObj = JsonObject()
                        callObj.addProperty("id", call.id)
                        callObj.addProperty("type", "function")
                        val fn = JsonObject()
                        fn.addProperty("name", call.name)
                        fn.addProperty("arguments", call.argumentsJson)
                        callObj.add("function", fn)
                        calls += callObj
                    }
                    obj.add("tool_calls", calls)
                }
            }
            is ChatMessage.Tool -> {
                obj.addProperty("role", "tool")
                obj.addProperty("tool_call_id", message.toolCallId)
                obj.addProperty("content", message.content)
            }
        }
        return obj
    }

    private class MutableToolCall {
        var id: String? = null
        var name: String = ""
        var arguments: String = ""
    }
}

private operator fun JsonArray.plusAssign(element: JsonElement) {
    add(element)
}
