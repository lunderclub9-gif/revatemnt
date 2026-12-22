package dz.revetement.companion.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class HealthResult(val ok: Boolean, val mode: String = "", val error: String? = null)
data class AuthResult(val token: String, val fullName: String, val role: String)

class ApiClient(private val sessionStore: SessionStore) {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    private fun baseUrl(): String = sessionStore.serverUrl.trim().trimEnd('/')

    suspend fun probeHealth(candidateUrl: String): HealthResult = withContext(Dispatchers.IO) {
        val url = candidateUrl.trim().trimEnd('/')
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            return@withContext HealthResult(false, error = "Adresse invalide (http:// ou https:// requis).")
        }
        try {
            val req = Request.Builder().url("$url/api/health").get().build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@withContext HealthResult(false, error = "HTTP ${res.code}")
                val body = JSONObject(res.body?.string().orEmpty())
                val ok = body.optString("service") == "revetement-erp" && body.optString("status") == "ok"
                if (ok) HealthResult(true, mode = body.optString("mode", "production"))
                else HealthResult(false, error = "Ce serveur ne correspond pas à REVÊTEMENT ERP.")
            }
        } catch (e: Exception) {
            HealthResult(false, error = "Serveur injoignable : ${e.message ?: "erreur réseau"}")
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

        client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            val body = JSONObject(raw.ifBlank { "{}" })
            if (!res.isSuccessful) {
                throw IllegalStateException(body.optString("error", "Identifiants invalides."))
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
            // Still clear local session cleanly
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
    }

    suspend fun postWithIdempotency(path: String, jsonBody: String, idempotencyKey: String): Boolean =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("${baseUrl()}$path")
                .header("Authorization", "Bearer ${sessionStore.sessionToken}")
                .header("Idempotency-Key", idempotencyKey)
                .post(jsonBody.toRequestBody(jsonMedia))
                .build()
            client.newCall(req).execute().use { res ->
                res.isSuccessful || res.code == 409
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
