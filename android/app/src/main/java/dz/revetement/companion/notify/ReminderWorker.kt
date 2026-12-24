package dz.revetement.companion.notify

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import dz.revetement.companion.R
import dz.revetement.companion.data.ApiClient
import dz.revetement.companion.data.OfflineOutbox
import dz.revetement.companion.data.PhotoUploadQueue
import dz.revetement.companion.data.SessionStore

class ReminderWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val store = SessionStore(applicationContext)
        if (store.serverUrl.isBlank() || store.sessionToken.isBlank()) {
            return Result.success()
        }
        return try {
            val api = ApiClient(store)
            val outbox = OfflineOutbox.shared(applicationContext)
            if (outbox.pendingCount > 0) {
                outbox.flushDetailed { item ->
                    api.postWithIdempotencyResult(item.path, item.payloadJson, item.idempotencyKey)
                }
            }
            val photoQueue = PhotoUploadQueue.shared(applicationContext)
            if (photoQueue.pendingCount > 0) {
                photoQueue.flush { item, bytes ->
                    runCatching {
                        api.uploadPhotoDocument(
                            title = item.title,
                            fileName = item.fileName,
                            mimeType = item.mimeType,
                            contentBase64 = Base64.encodeToString(bytes, Base64.NO_WRAP),
                            projectId = item.projectId,
                            projectLabel = item.projectLabel,
                            clientDocumentId = item.clientDocumentId
                        )
                        dz.revetement.companion.data.SendAttemptResult(ok = true)
                    }.getOrElse { error ->
                        dz.revetement.companion.data.SendAttemptResult(
                            ok = false,
                            error = error.message ?: "Téléversement photo différé."
                        )
                    }
                }
            }
            val unread = api.fetchUnreadNotificationsCount()
            if (unread > 0) {
                showNotification(unread)
            }
            Result.success()
        } catch (_: Exception) {
            if (runAttemptCount < 3) Result.retry() else Result.failure()
        }
    }

    private fun showNotification(unreadCount: Int) {
        val mgr = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channelId = "revetement_reminders"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                channelId,
                "Alertes REVÊTEMENT",
                NotificationManager.IMPORTANCE_DEFAULT
            )
            mgr.createNotificationChannel(channel)
        }
        val notif = NotificationCompat.Builder(applicationContext, channelId)
            .setSmallIcon(R.drawable.ic_stat_revetement)
            .setColor(0xFF8F1D35.toInt())
            .setContentTitle("REVÊTEMENT — Rappels actifs")
            .setContentText("$unreadCount notification(s) non lue(s) en attente.")
            .setAutoCancel(true)
            .build()
        mgr.notify(1001, notif)
    }
}
