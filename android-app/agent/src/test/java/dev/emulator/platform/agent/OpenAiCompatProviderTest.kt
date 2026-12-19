package dev.emulator.platform.agent

import dev.emulator.platform.agent.provider.ChatMessage
import dev.emulator.platform.agent.provider.ChatRequest
import dev.emulator.platform.agent.provider.OpenAiCompatProvider
import dev.emulator.platform.agent.provider.ProviderException
import dev.emulator.platform.agent.provider.ProviderSettings
import dev.emulator.platform.agent.provider.ToolCallDef
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class OpenAiCompatProviderTest {

    private lateinit var server: MockWebServer

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    private fun provider(timeoutMs: Long = 10_000) = OpenAiCompatProvider(
        settings = ProviderSettings(
            baseUrl = server.url("/v1").toString().trimEnd('/'),
            apiKey = "test-key",
            model = "test-model",
            temperature = 0.1,
            timeoutMs = timeoutMs,
            contextLimit = 8_000,
        ),
        client = OkHttpClient.Builder()
            .connectTimeout(2, TimeUnit.SECONDS)
            .readTimeout(5, TimeUnit.SECONDS)
            .build(),
    )

    private fun request() = ChatRequest(
        model = "test-model",
        messages = listOf(
            ChatMessage.System("sys"),
            ChatMessage.User("inspect the project"),
        ),
        tools = listOf(
            ToolCallDef("list_files", "list files", """{"type":"object","properties":{}}"""),
        ),
        temperature = 0.1,
    )

    @Test
    fun `streams content deltas and assembles tool calls`() = runBlocking {
        val sse = """
            data: {"choices":[{"delta":{"content":"Inspecting "}}]}

            data: {"choices":[{"delta":{"content":"now."}}]}

            data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_abc","function":{"name":"list_files","arguments":"{\"path\""}}]}}]}

            data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":":\".\"}"}}]},"finish_reason":"tool_calls"}]}

            data: [DONE]

        """.trimIndent()
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "text/event-stream")
                .setBody(sse),
        )

        val deltas = mutableListOf<String>()
        val response = provider().complete(request()) { deltas += it }

        assertEquals("Inspecting now.", response.content)
        assertEquals(1, response.toolCalls.size)
        assertEquals("call_abc", response.toolCalls[0].id)
        assertEquals("list_files", response.toolCalls[0].name)
        assertEquals("""{"path":"."}""", response.toolCalls[0].argumentsJson)
        assertEquals("tool_calls", response.finishReason)
        assertEquals(listOf("Inspecting ", "now."), deltas)

        val recorded = server.takeRequest()
        assertEquals("/v1/chat/completions", recorded.path)
        assertEquals("Bearer test-key", recorded.getHeader("Authorization"))
        val body = recorded.body.readUtf8()
        assertTrue(body.contains("\"stream\":true"))
        assertTrue(body.contains("list_files"))
        assertTrue(body.contains("inspect the project"))
    }

    @Test
    fun `parses non streaming json fallback`() = runBlocking {
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody(
                    """
                    {"choices":[{"message":{"role":"assistant","content":"hello"},"finish_reason":"stop"}]}
                    """.trimIndent(),
                ),
        )
        val response = provider().complete(request())
        assertEquals("hello", response.content)
        assertTrue(response.toolCalls.isEmpty())
        assertEquals("stop", response.finishReason)
    }

    @Test(expected = ProviderException::class)
    fun `http error becomes provider exception`() {
        runBlocking {
            server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":{"message":"bad key"}}"""))
            provider().complete(request())
        }
    }

    @Test
    fun `assistant message serializes tool calls in request`() = runBlocking {
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody("""{"choices":[{"message":{"content":""},"finish_reason":"stop"}]}"""),
        )
        val withHistory = request().copy(
            messages = request().messages + ChatMessage.Assistant(
                content = null,
                toolCalls = listOf(dev.emulator.platform.agent.provider.ToolCallRequest("call_1", "list_files", "{}")),
            ),
        )
        provider().complete(withHistory)
        val body = server.takeRequest().body.readUtf8()
        assertTrue(body.contains("\"tool_calls\""))
        assertTrue(body.contains("call_1"))
        assertTrue(body.contains("\"role\":\"assistant\""))
    }
}
