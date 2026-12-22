package dz.revetement.companion.notify

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import dz.revetement.companion.data.ApiClient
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
            val unread = api.fetchUnreadNotificationsCount()
            if (unread > 0) {
                showNotification(unread)
            }
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    private fun showNotification(unreadCount: Int) {
        val mgr = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channelId = "revetement_reminders"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                channelId,
                "Alertes REVÊTEMENT ERP",
                NotificationManager.IMPORTANCE_DEFAULT
            )
            mgr.createNotificationChannel(channel)
        }
        val notif = NotificationCompat.Builder(applicationContext, channelId)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("REVÊTEMENT — Rappels actifs")
            .setContentText("$unreadCount notification(s) non lue(s) en attente dans l’ERP.")
            .setAutoCancel(true)
            .build()
        mgr.notify(1001, notif)
    }
}
