package dev.emulator.platform.buildengine

import java.io.File

/**
 * Scans a Gradle project's `build/outputs` trees for artifacts produced
 * after [sinceMs]. Pure file-system logic so it is unit-testable.
 */
class ArtifactScanner {

    data class FoundArtifact(val path: String, val type: String, val sizeBytes: Long, val lastModified: Long)

    fun scan(projectDir: File, sinceMs: Long): List<FoundArtifact> {
        if (!projectDir.isDirectory) return emptyList()
        val cutoff = sinceMs - 5_000
        val results = mutableListOf<FoundArtifact>()
        val outputsRoots = sequenceOf(projectDir) + projectDir.walkTopDown().maxDepth(14)
            .filter { it.isDirectory && it.name == "outputs" && it.parentFile?.name == "build" }

        outputsRoots
            .flatMap { root -> root.walkTopDown().maxDepth(8) }
            .filter { it.isFile && it.lastModified() >= cutoff }
            .filter { file ->
                // Only artifacts under a Gradle `build/outputs` tree count.
                file.path.contains("${File.separator}build${File.separator}outputs${File.separator}")
            }
            .forEach { file ->
                val type = when {
                    file.extension.equals("apk", ignoreCase = true) -> "APK"
                    file.extension.equals("aab", ignoreCase = true) -> "AAB"
                    file.name.endsWith(".xml") &&
                        file.path.contains(
                            "${File.separator}androidTest-results${File.separator}connected${File.separator}",
                        ) -> "TEST_REPORT"
                    else -> return@forEach
                }
                results += FoundArtifact(
                    path = file.absolutePath,
                    type = type,
                    sizeBytes = file.length(),
                    lastModified = file.lastModified(),
                )
            }
        return results.distinctBy { it.path }.sortedByDescending { it.lastModified }
    }
}
