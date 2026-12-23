package dz.revetement.companion.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException

data class HealthResult(val ok: Boolean, val mode: String = "", val error: String? = null)
data class AuthResult(val token: String, val fullName: String, val role: String)

sealed interface SessionCheckResult {
    data class Valid(val fullName: String, val role: String) : SessionCheckResult
    data object Unauthorized : SessionCheckResult
    data class NetworkError(val message: String) : SessionCheckResult
}

class ApiClient(private val sessionStore: SessionStore) {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        // zrok free public shares may show an interstitial to browser-like clients.
        // This native API client explicitly identifies itself as a non-interactive client.
        .addInterceptor { chain ->
            val request = chain.request().newBuilder()
                .header("skip_zrok_interstitial", "1")
                .build()
            chain.proceed(request)
        }
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private fun baseUrl(): String = sessionStore.serverUrl.trim().trimEnd('/')

    private fun isLocalLoopbackHost(host: String): Boolean {
        val h = host.lowercase()
        return h == "localhost" || h == "127.0.0.1" || h == "10.0.2.2"
    }

    private fun describeNetworkError(e: Exception): String = when (e) {
        is SSLException -> "Erreur de certificat HTTPS : vérifiez que le serveur utilise un certificat TLS valide."
        is UnknownHostException -> "Nom de serveur introuvable. Vérifiez l’adresse et votre connexion Wi-Fi/4G."
        is SocketTimeoutException -> "Délai d’attente dépassé. Connexion trop lente ou serveur injoignable."
        is ConnectException -> "Connexion refusée par le serveur. Vérifiez qu’il est démarré et accessible."
        else -> "Serveur injoignable : ${e.message ?: "erreur réseau"}"
    }

    suspend fun probeHealth(candidateUrl: String): HealthResult = withContext(Dispatchers.IO) {
        val url = candidateUrl.trim().trimEnd('/')
        val parsed = url.toHttpUrlOrNull()
            ?: return@withContext HealthResult(false, error = "Adresse invalide (utilisez https://domaine.exemple).")

        if (parsed.scheme == "http" && !isLocalLoopbackHost(parsed.host)) {
            return@withContext HealthResult(
                false,
                error = "Par sécurité, utilisez https:// pour vous connecter au serveur distant."
            )
        }
        try {
            val req = Request.Builder().url("$url/api/health").get().build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@withContext HealthResult(false, error = "Réponse serveur HTTP ${res.code}")
                val body = JSONObject(res.body?.string().orEmpty())
                val ok = body.optString("service") == "revetement-erp" && body.optString("status") == "ok"
                if (ok) HealthResult(true, mode = body.optString("mode", "production"))
                else HealthResult(false, error = "Ce serveur ne correspond pas à REVÊTEMENT ERP.")
            }
        } catch (e: Exception) {
            HealthResult(false, error = describeNetworkError(e))
        }
    }

    suspend fun verifySession(): SessionCheckResult = withContext(Dispatchers.IO) {
        val token = sessionStore.sessionToken
        if (token.isBlank()) return@withContext SessionCheckResult.Unauthorized
        try {
            val req = Request.Builder()
                .url("${baseUrl()}/api/auth/me")
                .header("Authorization", "Bearer $token")
                .get()
                .build()
            client.newCall(req).execute().use { res ->
                if (res.code == 401) {
                    sessionStore.clearSession()
                    return@withContext SessionCheckResult.Unauthorized
                }
                if (!res.isSuccessful) {
                    return@withContext SessionCheckResult.NetworkError("Erreur serveur HTTP ${res.code}")
                }
                val body = JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
                val user = body.optJSONObject("user")
                val name = user?.optString("fullName").orEmpty().ifBlank { sessionStore.userName }
                val role = user?.optString("role").orEmpty().ifBlank { sessionStore.userRole }
                sessionStore.userName = name
                sessionStore.userRole = role
                SessionCheckResult.Valid(fullName = name, role = role)
            }
        } catch (e: Exception) {
            SessionCheckResult.NetworkError(describeNetworkError(e))
        }
    }

    suspend fun login(email: String, password: String, deviceName: String): AuthResult = withContext(Dispatchers.IO) {
        val payload = JSONObject()
            .put("email", email.trim())
            .put("password", password)
            .put("deviceName", deviceName)
            .put("platform", "ANDROID_COMPANION")

        val req = Request.Builder()
            .url("${baseUrl()}/api/auth/login")
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()

        try {
            client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val body = runCatching { JSONObject(raw.ifBlank { "{}" }) }.getOrDefault(JSONObject())
                if (!res.isSuccessful) {
                    throw IllegalStateException(body.optString("error", "Identifiants invalides (HTTP ${res.code})."))
                }
                val user = body.getJSONObject("user")
                val result = AuthResult(
                    token = body.getString("token"),
                    fullName = user.getString("fullName"),
                    role = user.getString("role")
                )
                sessionStore.sessionToken = result.token
                sessionStore.userName = result.fullName
                sessionStore.userRole = result.role
                result
            }
        } catch (e: IllegalStateException) {
            throw e
        } catch (e: Exception) {
            throw IllegalStateException(describeNetworkError(e))
        }
    }

    suspend fun logout() = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder()
                .url("${baseUrl()}/api/auth/logout")
                .header("Authorization", "Bearer ${sessionStore.sessionToken}")
                .post("{}".toRequestBody(jsonMedia))
                .build()
            client.newCall(req).execute().close()
        } catch (_: Exception) {
            // Still clear local encrypted session cleanly
        } finally {
            sessionStore.clearSession()
        }
    }

    suspend fun getJson(path: String): String = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("${baseUrl()}$path")
            .header("Authorization", "Bearer ${sessionStore.sessionToken}")
            .get()
            .build()
        try {
            client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (res.code == 401) {
                    sessionStore.clearSession()
                    throw IllegalStateException("Session expirée. Veuillez vous reconnecter.")
                }
                if (!res.isSuccessful) {
                    val msg = runCatching { JSONObject(raw).optString("error") }.getOrDefault("")
                    throw IllegalStateException(msg.ifBlank { "Erreur serveur HTTP ${res.code}" })
                }
                raw
            }
        } catch (e: IllegalStateException) {
            throw e
        } catch (e: Exception) {
            throw IllegalStateException(describeNetworkError(e))
        }
    }

    suspend fun postWithIdempotency(path: String, jsonBody: String, idempotencyKey: String): Boolean =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("${baseUrl()}$path")
                .header("Authorization", "Bearer ${sessionStore.sessionToken}")
                .header("Idempotency-Key", idempotencyKey)
                .post(jsonBody.toRequestBody(jsonMedia))
                .build()
            try {
                client.newCall(req).execute().use { res ->
                    if (res.code == 401) {
                        sessionStore.clearSession()
                        return@use false
                    }
                    res.isSuccessful || res.code == 409
                }
            } catch (_: Exception) {
                false
            }
        }

    suspend fun fetchTasksSummary(): List<String> {
        val raw = getJson("/api/tasks")
        val arr = JSONArray(raw)
        return buildList {
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                add("[${obj.optString("status")}] ${obj.optString("title")}")
            }
        }
    }

    suspend fun fetchNotesSummary(): List<String> {
        val raw = getJson("/api/notes")
        val arr = JSONArray(raw)
        return buildList {
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                add("${obj.optString("title")} — ${obj.optString("body")}")
            }
        }
    }

    suspend fun fetchUnreadNotificationsCount(): Int {
        val raw = getJson("/api/notifications")
        val items = JSONArray(raw)
        var count = 0
        for (i in 0 until items.length()) {
            if (!items.getJSONObject(i).optBoolean("isRead", true)) count += 1
        }
        return count
    }
}
