package dev.emulator.platform.agent.provider

/** Definition of a callable tool sent to the model. */
data class ToolCallDef(
    val name: String,
    val description: String,
    val parametersJson: String,
)

/** A model-requested tool invocation. */
data class ToolCallRequest(
    val id: String,
    val name: String,
    val argumentsJson: String,
)

sealed class ChatMessage {
    abstract val role: String

    data class System(val content: String) : ChatMessage() {
        override val role: String = "system"
    }

    data class User(val content: String) : ChatMessage() {
        override val role: String = "user"
    }

    data class Assistant(
        val content: String?,
        val toolCalls: List<ToolCallRequest> = emptyList(),
    ) : ChatMessage() {
        override val role: String = "assistant"
    }

    data class Tool(
        val toolCallId: String,
        val name: String,
        val content: String,
    ) : ChatMessage() {
        override val role: String = "tool"
    }
}

data class ChatRequest(
    val model: String,
    val messages: List<ChatMessage>,
    val tools: List<ToolCallDef>,
    val temperature: Double,
)

data class ChatResponse(
    val content: String?,
    val toolCalls: List<ToolCallRequest>,
    val finishReason: String?,
)

class ProviderException(message: String, cause: Throwable? = null) : Exception(message, cause)

data class ProviderSettings(
    val baseUrl: String,
    val apiKey: String?,
    val model: String,
    val temperature: Double,
    val timeoutMs: Long,
    val contextLimit: Int,
)

/** Interchangeable chat provider (local Ollama, LM Studio, OpenAI-compatible). */
interface ChatProvider {
    val id: String

    /**
     * Executes one chat completion. [onDelta] receives incremental assistant
     * text while streaming. Throws [ProviderException] on failure.
     */
    suspend fun complete(request: ChatRequest, onDelta: ((String) -> Unit)? = null): ChatResponse
}
