package dev.emulator.platform.backend

import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import java.util.concurrent.TimeUnit

// ------------------------------------------------------------------ DTOs ----
// Contract for the existing emulator-worker service (127.0.0.1:8787).
// Every field is optional so unknown/older worker payloads parse safely.

data class HealthDto(
    val status: String? = null,
    val service: String? = null,
    val version: String? = null,
)

data class StatusDto(
    val javaVersion: String? = null,
    val sdkPath: String? = null,
    val freeStorageBytes: Long? = null,
    val runningBuilds: Int? = null,
    val projectCount: Int? = null,
    val detail: String? = null,
)

data class ProjectDto(
    val id: String? = null,
    val name: String? = null,
    val path: String? = null,
    val lastCommit: String? = null,
)

data class ExecRequestDto(
    val command: String,
    val cwd: String? = null,
    val env: Map<String, String>? = null,
    val timeoutMs: Long? = null,
    val maxOutputBytes: Int? = null,
    val shell: String? = null,
)

data class ExecResponseDto(
    val exitCode: Int? = null,
    val stdout: String? = null,
    val stderr: String? = null,
    val timedOut: Boolean? = null,
    val durationMs: Long? = null,
    val error: String? = null,
)

data class DeviceDto(
    val serial: String? = null,
    val model: String? = null,
    val apiLevel: String? = null,
    val state: String? = null,
)

data class DeviceRequestDto(
    val serial: String? = null,
    val packageName: String? = null,
    val path: String? = null,
    val clear: Boolean? = null,
)

data class OpDto(
    val ok: Boolean? = null,
    val detail: String? = null,
    val path: String? = null,
    val output: String? = null,
    val reportPath: String? = null,
    val error: String? = null,
)

// ------------------------------------------------------------ Retrofit -----

interface WorkerApi {
    @GET("health")
    suspend fun health(): HealthDto

    @GET("status")
    suspend fun status(): StatusDto

    @GET("projects")
    suspend fun projects(): List<ProjectDto>

    @POST("terminal/exec")
    suspend fun exec(@Body request: ExecRequestDto): ExecResponseDto

    @GET("devices")
    suspend fun devices(): List<DeviceDto>

    @POST("devices/install")
    suspend fun install(@Body request: DeviceRequestDto): OpDto

    @POST("devices/launch")
    suspend fun launch(@Body request: DeviceRequestDto): OpDto

    @POST("devices/uninstall")
    suspend fun uninstall(@Body request: DeviceRequestDto): OpDto

    @POST("devices/logcat")
    suspend fun logcat(@Body request: DeviceRequestDto): OpDto

    @POST("devices/screenshot")
    suspend fun screenshot(@Body request: DeviceRequestDto): OpDto

    @POST("devices/tests")
    suspend fun runTests(@Body request: DeviceRequestDto): OpDto

    @POST("devices/crash")
    suspend fun crash(@Body request: DeviceRequestDto): OpDto
}

class WorkerOfflineException(message: String, cause: Throwable? = null) : Exception(message, cause)

/**
 * Configurable, authenticated client for the local worker service.
 * Base URL and bearer token can change at runtime (settings screen).
 */
class WorkerClient(
    initialBaseUrl: String = "http://127.0.0.1:8787",
) {
    data class Config(val baseUrl: String, val token: String?)

    @Volatile
    private var config: Config = Config(initialBaseUrl.trimEnd('/'), null)

    @Volatile
    private var cachedBaseUrl: String? = null

    @Volatile
    private var api: WorkerApi? = null

    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(3, TimeUnit.SECONDS)
            .readTimeout(180, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .addInterceptor { chain ->
                val token = config.token
                val original = chain.request()
                val request = if (token.isNullOrBlank()) {
                    original
                } else {
                    original.newBuilder()
                        .header("Authorization", "Bearer $token")
                        .build()
                }
                chain.proceed(request)
            }
            .build()
    }

    fun configure(baseUrl: String, token: String?) {
        config = Config(baseUrl.trimEnd('/'), token?.takeIf { it.isNotBlank() })
    }

    fun currentBaseUrl(): String = config.baseUrl

    private fun workerApi(): WorkerApi {
        val baseUrl = config.baseUrl
        val existing = api
        if (existing != null && cachedBaseUrl == baseUrl) return existing
        synchronized(this) {
            if (api == null || cachedBaseUrl != baseUrl) {
                api = Retrofit.Builder()
                    .baseUrl(if (baseUrl.endsWith("/")) baseUrl else "$baseUrl/")
                    .client(client)
                    .addConverterFactory(GsonConverterFactory.create())
                    .build()
                    .create(WorkerApi::class.java)
                cachedBaseUrl = baseUrl
            }
            return api!!
        }
    }

    /** Runs a worker call, translating connection failures into [WorkerOfflineException]. */
    suspend fun <T> call(block: suspend (WorkerApi) -> T): Result<T> = try {
        Result.success(block(workerApi()))
    } catch (error: retrofit2.HttpException) {
        Result.failure(
            WorkerOfflineException(
                "Worker responded HTTP ${error.code()} for ${error.response()?.raw()?.request?.url}",
                error,
            ),
        )
    } catch (error: java.io.IOException) {
        Result.failure(WorkerOfflineException("Worker unreachable at ${config.baseUrl}", error))
    } catch (error: Exception) {
        Result.failure(error)
    }

    suspend fun health(): Result<HealthDto> = call { it.health() }
    suspend fun status(): Result<StatusDto> = call { it.status() }
    suspend fun projects(): Result<List<ProjectDto>> = call { it.projects() }
    suspend fun exec(request: ExecRequestDto): Result<ExecResponseDto> = call { it.exec(request) }
    suspend fun devices(): Result<List<DeviceDto>> = call { it.devices() }
}
