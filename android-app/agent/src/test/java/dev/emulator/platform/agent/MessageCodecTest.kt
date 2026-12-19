package dev.emulator.platform.agent

import dev.emulator.platform.agent.provider.ChatMessage
import dev.emulator.platform.agent.provider.ToolCallRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MessageCodecTest {

    @Test
    fun `round trips every message type`() {
        val messages = listOf(
            ChatMessage.System("system prompt"),
            ChatMessage.User("do the work"),
            ChatMessage.Assistant(
                content = "I will inspect the project",
                toolCalls = listOf(
                    ToolCallRequest("call_1", "list_files", """{"path":"."}"""),
                    ToolCallRequest("call_2", "read_file", """{"path":"build.gradle.kts"}"""),
                ),
            ),
            ChatMessage.Tool("call_1", "list_files", "OK\napp/\nsettings.gradle.kts"),
            ChatMessage.Tool("call_2", "read_file", "OK\nplugins { }"),
            ChatMessage.Assistant("done", emptyList()),
            ChatMessage.Assistant(null, listOf(ToolCallRequest("call_3", "run_gradle", "{}"))),
        )

        val json = MessageCodec.serialize(messages)
        val restored = MessageCodec.deserialize(json)

        assertEquals(messages.size, restored.size)
        assertEquals(messages[0], restored[0])
        assertEquals(messages[1], restored[1])
        assertEquals(messages[2], restored[2])
        assertEquals(messages[3], restored[3])
        assertEquals(messages[4], restored[4])
        assertEquals(messages[5], restored[5])
        assertEquals(messages[6], restored[6])
    }

    @Test
    fun `empty tool call list is preserved`() {
        val restored = MessageCodec.deserialize(
            MessageCodec.serialize(listOf(ChatMessage.Assistant("plain", emptyList()))),
        ).single() as ChatMessage.Assistant
        assertEquals("plain", restored.content)
        assertTrue(restored.toolCalls.isEmpty())
        assertNull(restored.toolCalls.firstOrNull())
    }

    @Test
    fun `null assistant content survives`() {
        val restored = MessageCodec.deserialize(
            MessageCodec.serialize(listOf(ChatMessage.Assistant(null))),
        ).single() as ChatMessage.Assistant
        assertNull(restored.content)
    }

    @Test
    fun `malformed checkpoint returns empty list instead of crashing`() {
        assertTrue(MessageCodec.deserialize("not json").isEmpty())
        assertTrue(MessageCodec.deserialize("").isEmpty())
        assertTrue(MessageCodec.deserialize("[]").isEmpty())
    }

    @Test
    fun `checkpoint json stays reasonably compact`() {
        val messages = (1..50).map { ChatMessage.User("message $it " + "x".repeat(200)) }
        val json = MessageCodec.serialize(messages)
        assertTrue(json.length > 10_000)
        assertEquals(50, MessageCodec.deserialize(json).size)
    }
}
