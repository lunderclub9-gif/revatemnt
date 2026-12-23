package dz.revetement.companion.data

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

enum class OutboxMethod { POST }

enum class OutboxItemStatus {
    PENDING,
    SYNCING,
    FAILED,
    CONFLICT
}

enum class SyncBannerState {
    SYNCED,
    SYNCING,
    PENDING,
    CONFLICT,
    FAILED
}

data class OutboxItem(
    val id: String = UUID.randomUUID().toString(),
    val path: String,
    val payloadJson: String,
    val idempotencyKey: String = "android-${UUID.randomUUID()}",
    val method: OutboxMethod = OutboxMethod.POST,
    val createdAtEpochMs: Long = System.currentTimeMillis(),
    val status: OutboxItemStatus = OutboxItemStatus.PENDING,
    val attempts: Int = 0,
    val lastError: String? = null
)

data class SendAttemptResult(
    val ok: Boolean,
    val conflict: Boolean = false,
    val error: String? = null
)

/**
 * Persistent idempotent offline queue matching the ERP server's Idempotency-Key contract.
 * Pass a storageFile on Android (context.filesDir) so queued records survive app restarts.
 */
class OfflineOutbox(private val storageFile: File? = null) {
    private val queue = ArrayDeque<OutboxItem>()

    init {
        loadFromDisk()
    }

    val pendingCount: Int
        get() = queue.size

    val failedCount: Int
        get() = queue.count { it.status == OutboxItemStatus.FAILED }

    val conflictCount: Int
        get() = queue.count { it.status == OutboxItemStatus.CONFLICT }

    fun bannerState(isSyncing: Boolean = false): SyncBannerState = when {
        isSyncing -> SyncBannerState.SYNCING
        conflictCount > 0 -> SyncBannerState.CONFLICT
        failedCount > 0 -> SyncBannerState.FAILED
        pendingCount > 0 -> SyncBannerState.PENDING
        else -> SyncBannerState.SYNCED
    }

    fun enqueue(path: String, payloadJson: String): OutboxItem {
        // Server enforces online confirmation for approvals, payments, and stock moves.
        require(ALLOWED_OFFLINE_PATHS.any { path.startsWith(it) }) {
            "Cette opération nécessite une confirmation serveur en ligne : $path"
        }
        val item = OutboxItem(path = path, payloadJson = payloadJson)
        queue.addLast(item)
        saveToDisk()
        return item
    }

    fun snapshot(): List<OutboxItem> = queue.toList()

    fun remove(id: String): Boolean {
        val removed = queue.removeAll { it.id == id }
        if (removed) saveToDisk()
        return removed
    }

    /**
     * Backward-compatible flush used by ReminderWorker and existing unit tests.
     */
    suspend fun flush(sender: suspend (OutboxItem) -> Boolean): Int {
        return flushDetailed { item ->
            val ok = runCatching { sender(item) }.getOrDefault(false)
            SendAttemptResult(ok = ok, error = if (ok) null else "Envoi différé (réseau ou serveur indisponible).")
        }
    }

    /**
     * Detailed flush recording explicit attempts, FAILED, and HTTP 409 CONFLICT states.
     */
    suspend fun flushDetailed(sender: suspend (OutboxItem) -> SendAttemptResult): Int {
        var synced = 0
        val currentIds = queue.map { it.id }
        for (itemId in currentIds) {
            val idx = queue.indexOfFirst { it.id == itemId }
            if (idx < 0) continue
            val current = queue[idx]
            queue[idx] = current.copy(status = OutboxItemStatus.SYNCING, attempts = current.attempts + 1)
            val result = runCatching { sender(queue[idx]) }
                .getOrElse { SendAttemptResult(ok = false, error = it.message ?: "Erreur réseau") }
            if (result.ok) {
                queue.removeAt(idx)
                saveToDisk()
                synced += 1
            } else {
                queue[idx] = queue[idx].copy(
                    status = if (result.conflict) OutboxItemStatus.CONFLICT else OutboxItemStatus.FAILED,
                    lastError = result.error ?: "Échec de synchronisation."
                )
                saveToDisk()
                // Stop draining sequentially after a transport failure to preserve causal order.
                if (!result.conflict) break
            }
        }
        return synced
    }

    suspend fun retrySingle(id: String, sender: suspend (OutboxItem) -> SendAttemptResult): SendAttemptResult {
        val idx = queue.indexOfFirst { it.id == id }
        if (idx < 0) return SendAttemptResult(ok = false, error = "Élément introuvable dans la file.")
        val current = queue[idx]
        queue[idx] = current.copy(status = OutboxItemStatus.SYNCING, attempts = current.attempts + 1)
        val result = runCatching { sender(queue[idx]) }
            .getOrElse { SendAttemptResult(ok = false, error = it.message ?: "Erreur réseau") }
        if (result.ok) {
            queue.removeAt(idx)
        } else {
            queue[idx] = queue[idx].copy(
                status = if (result.conflict) OutboxItemStatus.CONFLICT else OutboxItemStatus.FAILED,
                lastError = result.error ?: "Échec de synchronisation."
            )
        }
        saveToDisk()
        return result
    }

    private fun loadFromDisk() {
        val file = storageFile ?: return
        if (!file.exists()) return
        runCatching {
            val arr = JSONArray(file.readText())
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val statusName = obj.optString("status", OutboxItemStatus.PENDING.name)
                val parsedStatus = runCatching { OutboxItemStatus.valueOf(statusName) }
                    .getOrDefault(OutboxItemStatus.PENDING)
                queue.addLast(
                    OutboxItem(
                        id = obj.getString("id"),
                        path = obj.getString("path"),
                        payloadJson = obj.getString("payloadJson"),
                        idempotencyKey = obj.getString("idempotencyKey"),
                        createdAtEpochMs = obj.optLong("createdAtEpochMs", System.currentTimeMillis()),
                        status = if (parsedStatus == OutboxItemStatus.SYNCING) OutboxItemStatus.PENDING else parsedStatus,
                        attempts = obj.optInt("attempts", 0),
                        lastError = obj.optString("lastError").ifBlank { null }
                    )
                )
            }
        }
    }

    private fun saveToDisk() {
        val file = storageFile ?: return
        runCatching {
            val arr = JSONArray()
            for (item in queue) {
                val obj = JSONObject()
                    .put("id", item.id)
                    .put("path", item.path)
                    .put("payloadJson", item.payloadJson)
                    .put("idempotencyKey", item.idempotencyKey)
                    .put("createdAtEpochMs", item.createdAtEpochMs)
                    .put("status", item.status.name)
                    .put("attempts", item.attempts)
                if (!item.lastError.isNullOrBlank()) {
                    obj.put("lastError", item.lastError)
                }
                arr.put(obj)
            }
            file.parentFile?.mkdirs()
            file.writeText(arr.toString())
        }
    }

    companion object {
        val ALLOWED_OFFLINE_PATHS = setOf("/api/notes", "/api/tasks", "/api/calendar")
    }
}
