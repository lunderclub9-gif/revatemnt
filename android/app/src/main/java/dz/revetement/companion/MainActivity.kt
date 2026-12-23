package dz.revetement.companion

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import dz.revetement.companion.data.ApiClient
import dz.revetement.companion.data.OfflineOutbox
import dz.revetement.companion.data.SessionStore
import dz.revetement.companion.notify.ReminderWorker
import dz.revetement.companion.ui.RevetementCompanionApp
import java.util.concurrent.TimeUnit

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val store = SessionStore(applicationContext)
        val api = ApiClient(store)
        val outbox = OfflineOutbox.shared(applicationContext)

        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val reminderWork = PeriodicWorkRequestBuilder<ReminderWorker>(30, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(applicationContext).enqueueUniquePeriodicWork(
            "revetement_reminders_poll",
            ExistingPeriodicWorkPolicy.UPDATE,
            reminderWork
        )

        setContent {
            RevetementCompanionApp(store = store, api = api, outbox = outbox)
        }
    }
}
