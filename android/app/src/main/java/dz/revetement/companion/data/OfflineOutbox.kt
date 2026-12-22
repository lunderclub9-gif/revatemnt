package dz.revetement.companion.data

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

enum class OutboxMethod { POST }

data class OutboxItem(
    val id: String = UUID.randomUUID().toString(),
    val path: String,
    val payloadJson: String,
    val idempotencyKey: String = "android-${UUID.randomUUID()}",
    val method: OutboxMethod = OutboxMethod.POST,
    val createdAtEpochMs: Long = System.currentTimeMillis()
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

    suspend fun flush(sender: suspend (OutboxItem) -> Boolean): Int {
        var synced = 0
        while (queue.isNotEmpty()) {
            val head = queue.first()
            val ok = runCatching { sender(head) }.getOrDefault(false)
            if (!ok) break
            queue.removeFirst()
            saveToDisk()
            synced += 1
        }
        return synced
    }

    private fun loadFromDisk() {
        val file = storageFile ?: return
        if (!file.exists()) return
        runCatching {
            val arr = JSONArray(file.readText())
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                queue.addLast(
                    OutboxItem(
                        id = obj.getString("id"),
                        path = obj.getString("path"),
                        payloadJson = obj.getString("payloadJson"),
                        idempotencyKey = obj.getString("idempotencyKey"),
                        createdAtEpochMs = obj.optLong("createdAtEpochMs", System.currentTimeMillis())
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
                arr.put(
                    JSONObject()
                        .put("id", item.id)
                        .put("path", item.path)
                        .put("payloadJson", item.payloadJson)
                        .put("idempotencyKey", item.idempotencyKey)
                        .put("createdAtEpochMs", item.createdAtEpochMs)
                )
            }
            file.parentFile?.mkdirs()
            file.writeText(arr.toString())
        }
    }

    companion object {
        val ALLOWED_OFFLINE_PATHS = setOf("/api/notes", "/api/tasks", "/api/calendar")
    }
}
