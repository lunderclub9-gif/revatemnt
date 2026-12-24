package dz.revetement.companion.notify

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import dz.revetement.companion.MainActivity
import dz.revetement.companion.R
import dz.revetement.companion.data.ApiClient
import dz.revetement.companion.data.NotificationItemDto
import dz.revetement.companion.data.NotificationPrefsDto
import dz.revetement.companion.data.OfflineOutbox
import dz.revetement.companion.data.PhotoUploadQueue
import dz.revetement.companion.data.SendAttemptResult
import dz.revetement.companion.data.SessionStore
import kotlin.math.abs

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
                        SendAttemptResult(ok = true)
                    }.getOrElse { error ->
                        SendAttemptResult(
                            ok = false,
                            error = error.message ?: "Téléversement photo différé."
                        )
                    }
                }
            }

            val prefs = runCatching { api.fetchNotificationPreferences() }.getOrNull()
            val notifications = api.fetchNotifications()
            dispatchOsNotifications(api, notifications, prefs)

            Result.success()
        } catch (_: Exception) {
            if (runAttemptCount < 3) Result.retry() else Result.failure()
        }
    }

    private suspend fun dispatchOsNotifications(
        api: ApiClient,
        allItems: List<NotificationItemDto>,
        prefs: NotificationPrefsDto?
    ) {
        if (prefs != null && !prefs.mobileEnabled) return

        val cache = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val notifiedSet = cache.getStringSet(KEY_NOTIFIED_IDS, emptySet())?.toMutableSet() ?: mutableSetOf()
        val unreadNew = allItems.filter { !it.isRead && !notifiedSet.contains(it.id) }
        if (unreadNew.isEmpty()) return

        if (!NotificationScheduler.hasSystemPermission(applicationContext)) {
            val first = unreadNew.first()
            notifiedSet.add(first.id)
            saveNotifiedIds(cache, notifiedSet)
            runCatching {
                api.reportNotificationDelivery(
                    notificationId = first.id,
                    status = "PERMISSION_DENIED",
                    detail = "Autorisation de notification Android désactivée."
                )
            }
            return
        }

        NotificationScheduler.ensureChannels(applicationContext)
        val mgr = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val eligible = unreadNew.filter { item ->
            if (prefs == null) return@filter true
            if (priorityRank(item.priority) < priorityRank(prefs.minPriority)) return@filter false
            prefs.categories[item.category.uppercase()] != false
        }

        unreadNew.forEach { item ->
            if (eligible.none { it.id == item.id }) {
                notifiedSet.add(item.id)
            }
        }

        var shown = 0
        for (item in eligible.take(MAX_INDIVIDUAL_NOTIFS)) {
            val channelId = NotificationScheduler.channelFor(item.category, item.priority)
            val intent = Intent(applicationContext, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(NotificationScheduler.EXTRA_LINKED_MODULE, item.linkedModule)
                putExtra(NotificationScheduler.EXTRA_LINKED_ID, item.linkedId ?: "")
                putExtra(NotificationScheduler.EXTRA_NOTIFICATION_ID, item.id)
            }
            val requestCode = abs(item.id.hashCode())
            val pendingIntent = PendingIntent.getActivity(
                applicationContext,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val compatPriority = when (item.priority.uppercase()) {
                "URGENT" -> NotificationCompat.PRIORITY_HIGH
                "HIGH" -> NotificationCompat.PRIORITY_HIGH
                "LOW" -> NotificationCompat.PRIORITY_LOW
                else -> NotificationCompat.PRIORITY_DEFAULT
            }

            val notif = NotificationCompat.Builder(applicationContext, channelId)
                .setSmallIcon(R.drawable.ic_stat_revetement)
                .setColor(0xFFA21F56.toInt())
                .setContentTitle(item.title)
                .setContentText(item.summary)
                .setStyle(NotificationCompat.BigTextStyle().bigText(item.summary))
                .setPriority(compatPriority)
                .setCategory(
                    if (item.priority.equals("URGENT", ignoreCase = true))
                        NotificationCompat.CATEGORY_ALARM
                    else
                        NotificationCompat.CATEGORY_REMINDER
                )
                .setGroup(GROUP_KEY)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .build()

            try {
                mgr.notify(requestCode, notif)
                notifiedSet.add(item.id)
                shown += 1
                runCatching {
                    api.reportNotificationDelivery(
                        notificationId = item.id,
                        status = "DELIVERED",
                        detail = "Notification Android publiée ($channelId, ${item.priority})."
                    )
                }
            } catch (e: SecurityException) {
                runCatching {
                    api.reportNotificationDelivery(
                        notificationId = item.id,
                        status = "PERMISSION_DENIED",
                        detail = e.message ?: "SecurityException Android"
                    )
                }
            } catch (e: Exception) {
                runCatching {
                    api.reportNotificationDelivery(
                        notificationId = item.id,
                        status = "ERROR",
                        detail = e.message ?: "Erreur publication Android"
                    )
                }
            }
        }

        if (eligible.size > MAX_INDIVIDUAL_NOTIFS) {
            eligible.drop(MAX_INDIVIDUAL_NOTIFS).forEach { notifiedSet.add(it.id) }
        }

        if (shown >= 2 || eligible.size > MAX_INDIVIDUAL_NOTIFS) {
            val summaryIntent = Intent(applicationContext, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(NotificationScheduler.EXTRA_LINKED_MODULE, "notifications")
            }
            val summaryPending = PendingIntent.getActivity(
                applicationContext,
                SUMMARY_NOTIF_ID,
                summaryIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val summaryNotif = NotificationCompat.Builder(applicationContext, NotificationScheduler.CHANNEL_DEADLINES)
                .setSmallIcon(R.drawable.ic_stat_revetement)
                .setColor(0xFFA21F56.toInt())
                .setContentTitle("REVÊTEMENT — Alertes actives")
                .setContentText("${eligible.size} nouvelle(s) alerte(s) à consulter")
                .setGroup(GROUP_KEY)
                .setGroupSummary(true)
                .setAutoCancel(true)
                .setContentIntent(summaryPending)
                .build()
            mgr.notify(SUMMARY_NOTIF_ID, summaryNotif)
        }

        saveNotifiedIds(cache, notifiedSet)
    }

    private fun priorityRank(priority: String): Int = when (priority.uppercase()) {
        "URGENT" -> 4
        "HIGH" -> 3
        "MEDIUM" -> 2
        else -> 1
    }

    private fun saveNotifiedIds(
        prefs: android.content.SharedPreferences,
        ids: Set<String>
    ) {
        val trimmed = if (ids.size > 300) ids.toList().takeLast(300).toSet() else ids
        prefs.edit().putStringSet(KEY_NOTIFIED_IDS, trimmed).apply()
    }

    companion object {
        private const val PREFS_NAME = "rvt_notif_history"
        private const val KEY_NOTIFIED_IDS = "notified_ids"
        private const val GROUP_KEY = "dz.revetement.ALERTS_GROUP"
        private const val SUMMARY_NOTIF_ID = 1000
        private const val MAX_INDIVIDUAL_NOTIFS = 4
    }
}
