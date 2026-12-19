package dev.emulator.platform.agent

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import dev.emulator.platform.agent.tools.PermissionFlags
import dev.emulator.platform.agent.tools.PermissionPolicy
import dev.emulator.platform.agent.tools.ToolCategory
import dev.emulator.platform.agent.tools.ToolSpec
import dev.emulator.platform.core.domain.RiskLevel
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PermissionPolicyTest {

    private fun policy(read: Boolean = true, write: Boolean = true, exec: Boolean = true, device: Boolean = true) =
        PermissionPolicy { PermissionFlags(read = read, write = write, exec = exec, device = device) }

    private fun spec(risk: RiskLevel, destructive: Boolean = false, name: String = "tool") = ToolSpec(
        name = name,
        description = "",
        parametersJson = "{}",
        risk = risk,
        category = ToolCategory.TERMINAL,
        destructive = destructive,
    )

    private fun args(command: String): JsonObject =
        JsonParser.parseString("""{"command":${'"'}${command.replace("\"", "\\\"")}${'"'}}""").asJsonObject

    @Test
    fun `disabled groups are denied`() {
        val p = policy(read = false, write = false, exec = false, device = false)
        assertFalse(p.allows(spec(RiskLevel.READ)))
        assertFalse(p.allows(spec(RiskLevel.WRITE)))
        assertFalse(p.allows(spec(RiskLevel.EXEC)))
        assertFalse(p.allows(spec(RiskLevel.DEVICE)))
    }

    @Test
    fun `enabled groups are allowed`() {
        val p = policy()
        assertTrue(p.allows(spec(RiskLevel.READ)))
        assertTrue(p.allows(spec(RiskLevel.WRITE)))
        assertTrue(p.allows(spec(RiskLevel.EXEC)))
        assertTrue(p.allows(spec(RiskLevel.DEVICE)))
    }

    @Test
    fun `destructive tools always require approval`() {
        val p = policy()
        assertTrue(p.requiresApproval(spec(RiskLevel.DEVICE, destructive = true, name = "device_uninstall"), JsonObject()))
        assertTrue(p.requiresApproval(spec(RiskLevel.DESTRUCTIVE), JsonObject()))
    }

    @Test
    fun `ordinary commands do not require approval`() {
        val p = policy()
        assertFalse(p.requiresApproval(spec(RiskLevel.EXEC, name = "run_command"), args("./gradlew assembleDebug")))
        assertFalse(p.requiresApproval(spec(RiskLevel.EXEC, name = "run_command"), args("ls -la src")))
    }

    @Test
    fun `destructive shell patterns are detected`() {
        val patterns = listOf(
            "rm -rf build/",
            "rm -fr /data/data/com.example",
            "git push --force origin main",
            "git push -f",
            "git reset --hard HEAD~3",
            "dd if=/dev/zero of=/dev/sda",
            "mkfs.ext4 /dev/sdb",
            "adb uninstall com.example.app",
            "git clean -fdx",
            "echo hi > /dev/sda",
        )
        patterns.forEach { command ->
            assertTrue("expected destructive: $command", PermissionPolicy.looksDestructive(command))
        }
    }

    @Test
    fun `safe commands are not flagged`() {
        val safe = listOf(
            "./gradlew :app:testDebugUnitTest",
            "git status --porcelain",
            "git log --oneline -5",
            "ls -la && cat README.md",
            "grep -rn TODO src/ | head -20",
            "pm list packages | grep example",
        )
        safe.forEach { command ->
            assertFalse("expected safe: $command", PermissionPolicy.looksDestructive(command))
        }
    }
}
