package dev.emulator.platform.agent

import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import dev.emulator.platform.agent.provider.ChatMessage
import dev.emulator.platform.agent.provider.ToolCallRequest

/**
 * Durable JSON encoding of the agent conversation, stored inside the job
 * row as a checkpoint so an interrupted run can resume with full context.
 */
object MessageCodec {

    fun serialize(messages: List<ChatMessage>): String {
        val array = JsonArray()
        messages.forEach { message ->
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
                            val fn = JsonObject()
                            fn.addProperty("name", call.name)
                            fn.addProperty("arguments", call.argumentsJson)
                            callObj.add("function", fn)
                            calls.add(callObj)
                        }
                        obj.add("tool_calls", calls)
                    }
                }
                is ChatMessage.Tool -> {
                    obj.addProperty("role", "tool")
                    obj.addProperty("tool_call_id", message.toolCallId)
                    obj.addProperty("name", message.name)
                    obj.addProperty("content", message.content)
                }
            }
            array.add(obj)
        }
        return array.toString()
    }

    fun deserialize(json: String): List<ChatMessage> = try {
        val array = JsonParser.parseString(json).asJsonArray
        array.mapNotNull { element ->
            if (!element.isJsonObject) return@mapNotNull null
            val obj = element.asJsonObject
            when (obj.get("role")?.asString) {
                "system" -> ChatMessage.System(obj.get("content")?.asString ?: "")
                "user" -> ChatMessage.User(obj.get("content")?.asString ?: "")
                "assistant" -> {
                    val calls = obj.getAsJsonArray("tool_calls")?.mapNotNull { callElement ->
                        if (!callElement.isJsonObject) return@mapNotNull null
                        val call = callElement.asJsonObject
                        val fn = call.getAsJsonObject("function")
                        ToolCallRequest(
                            id = call.get("id")?.asString ?: "call",
                            name = fn?.get("name")?.asString ?: return@mapNotNull null,
                            argumentsJson = fn?.get("arguments")?.asString ?: "{}",
                        )
                    }.orEmpty()
                    ChatMessage.Assistant(
                        content = obj.get("content")
                            ?.takeIf { it.isJsonPrimitive }
                            ?.asString
                            ?.takeIf { it.isNotBlank() },
                        toolCalls = calls,
                    )
                }
                "tool" -> ChatMessage.Tool(
                    toolCallId = obj.get("tool_call_id")?.asString ?: return@mapNotNull null,
                    name = obj.get("name")?.asString ?: "tool",
                    content = obj.get("content")?.asString ?: "",
                )
                else -> null
            }
        }
    } catch (_: Exception) {
        emptyList()
    }
}
