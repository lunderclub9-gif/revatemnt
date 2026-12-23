package dz.revetement.companion.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import dz.revetement.companion.data.ApiClient
import dz.revetement.companion.data.OfflineOutbox
import dz.revetement.companion.data.SessionCheckResult
import dz.revetement.companion.data.SessionStore
import kotlinx.coroutines.launch
import org.json.JSONObject

@Composable
fun RevetementCompanionApp(store: SessionStore, api: ApiClient, outbox: OfflineOutbox) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }
    var serverConfigured by remember { mutableStateOf(store.serverUrl.isNotBlank()) }
    var loggedIn by remember { mutableStateOf(store.sessionToken.isNotBlank()) }
    var statusMsg by remember { mutableStateOf("") }
    var offlineBanner by remember { mutableStateOf("") }

    // Android 13+ requires the runtime POST_NOTIFICATIONS grant for ReminderWorker alerts.
    LaunchedEffect(serverConfigured, loggedIn) {
        if (serverConfigured && loggedIn &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    LaunchedEffect(serverConfigured, loggedIn) {
        if (serverConfigured && loggedIn) {
            when (val check = api.verifySession()) {
                is SessionCheckResult.Valid -> {
                    offlineBanner = ""
                }
                is SessionCheckResult.Unauthorized -> {
                    loggedIn = false
                    offlineBanner = ""
                    statusMsg = "Votre session a expiré ou a été révoquée. Veuillez vous reconnecter."
                }
                is SessionCheckResult.NetworkError -> {
                    offlineBanner = check.message
                }
            }
        }
    }

    MaterialTheme(colorScheme = darkColorScheme()) {
        Surface(modifier = Modifier.fillMaxSize()) {
            when {
                !serverConfigured -> ServerSetupScreen(
                    initialUrl = store.serverUrl.ifBlank { "https://revetement-dz.shares.zrok.io" },
                    statusMsg = statusMsg,
                    onSave = { url ->
                        scope.launch {
                            statusMsg = "Vérification du serveur…"
                            val check = api.probeHealth(url)
                            if (check.ok) {
                                store.serverUrl = url
                                serverConfigured = true
                                statusMsg = ""
                            } else {
                                statusMsg = check.error ?: "Serveur inaccessible."
                            }
                        }
                    }
                )
                !loggedIn -> LoginScreen(
                    serverUrl = store.serverUrl,
                    statusMsg = statusMsg,
                    onChangeServer = {
                        serverConfigured = false
                        statusMsg = ""
                    },
                    onLogin = { email, password ->
                        scope.launch {
                            statusMsg = "Connexion…"
                            runCatching {
                                api.login(email, password, Build.MODEL ?: "Android")
                            }.onSuccess {
                                loggedIn = true
                                statusMsg = ""
                                offlineBanner = ""
                            }.onFailure {
                                statusMsg = it.message ?: "Échec de connexion."
                            }
                        }
                    }
                )
                else -> CompanionHomeScreen(
                    userName = store.userName,
                    userRole = store.userRole,
                    offlineBanner = offlineBanner,
                    api = api,
                    outbox = outbox,
                    onSessionExpired = {
                        loggedIn = false
                        offlineBanner = ""
                        statusMsg = "Votre session a expiré. Veuillez vous reconnecter."
                    },
                    onLogout = {
                        scope.launch {
                            api.logout()
                            loggedIn = false
                            offlineBanner = ""
                            statusMsg = ""
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun ServerSetupScreen(initialUrl: String, statusMsg: String, onSave: (String) -> Unit) {
    var url by remember { mutableStateOf(initialUrl) }
    Column(modifier = Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        Text("REVÊTEMENT Compagnon", style = MaterialTheme.typography.headlineSmall)
        Spacer(Modifier.height(8.dp))
        Text("Saisissez l’adresse HTTPS (ou LAN) de votre serveur ERP.", style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(16.dp))
        OutlinedTextField(
            value = url,
            onValueChange = { url = it },
            label = { Text("Adresse du serveur") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        Button(onClick = { onSave(url) }, modifier = Modifier.fillMaxWidth()) {
            Text("Vérifier et enregistrer")
        }
        if (statusMsg.isNotBlank()) {
            Spacer(Modifier.height(12.dp))
            Text(statusMsg, color = MaterialTheme.colorScheme.error)
        }
    }
}

@Composable
private fun LoginScreen(
    serverUrl: String,
    statusMsg: String,
    onChangeServer: () -> Unit,
    onLogin: (String, String) -> Unit
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Column(modifier = Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        Text("Connexion ERP", style = MaterialTheme.typography.headlineSmall)
        Text(serverUrl, style = MaterialTheme.typography.bodySmall)
        Spacer(Modifier.height(16.dp))
        OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("E-mail") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Mot de passe") },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        Button(onClick = { onLogin(email, password) }, modifier = Modifier.fillMaxWidth()) {
            Text("Se connecter")
        }
        TextButton(onClick = onChangeServer, modifier = Modifier.fillMaxWidth()) {
            Text("Changer l’adresse du serveur")
        }
        if (statusMsg.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Text(statusMsg, color = MaterialTheme.colorScheme.error)
        }
    }
}

@Composable
private fun CompanionHomeScreen(
    userName: String,
    userRole: String,
    offlineBanner: String,
    api: ApiClient,
    outbox: OfflineOutbox,
    onSessionExpired: () -> Unit,
    onLogout: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var tasks by remember { mutableStateOf<List<String>>(emptyList()) }
    var unread by remember { mutableStateOf(0) }
    var noteText by remember { mutableStateOf("") }
    var outboxPending by remember { mutableStateOf(outbox.pendingCount) }
    var feedback by remember {
        mutableStateOf(
            if (outbox.pendingCount > 0) "${outbox.pendingCount} note(s) en attente de synchronisation." else ""
        )
    }

    fun refresh() {
        scope.launch {
            runCatching {
                // Retry queued notes first (including items restored from disk after an app restart).
                val synced = outbox.flush { item ->
                    api.postWithIdempotency(item.path, item.payloadJson, item.idempotencyKey)
                }
                outboxPending = outbox.pendingCount
                if (synced > 0 || outbox.pendingCount > 0) {
                    feedback = "$synced note(s) synchronisée(s), ${outbox.pendingCount} en file."
                }
                tasks = api.fetchTasksSummary()
                unread = api.fetchUnreadNotificationsCount()
            }.onFailure { err ->
                val msg = err.message ?: "Mode hors ligne."
                if (msg.contains("Session expirée", ignoreCase = true)) {
                    onSessionExpired()
                } else {
                    feedback = msg
                }
            }
        }
    }

    LaunchedEffect(Unit) { refresh() }

    Column(modifier = Modifier.fillMaxSize().padding(20.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Column {
                Text(userName.ifBlank { "Utilisateur" }, style = MaterialTheme.typography.titleMedium)
                Text(
                    "Rôle : $userRole • $unread alerte(s)" +
                        if (outboxPending > 0) " • $outboxPending note(s) en file" else "",
                    style = MaterialTheme.typography.bodySmall
                )
            }
            TextButton(onClick = onLogout) { Text("Déconnexion") }
        }
        if (offlineBanner.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Card(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        offlineBanner,
                        modifier = Modifier.weight(1f),
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall
                    )
                    TextButton(onClick = { refresh() }) { Text("Réessayer") }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = noteText,
            onValueChange = { noteText = it },
            label = { Text("Note terrain (sync auto)") },
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = {
                if (noteText.isNotBlank()) {
                    val payload = JSONObject()
                        .put("title", "Note mobile")
                        .put("body", noteText.trim())
                        .put("visibility", "SHARED")
                        .toString()
                    outbox.enqueue("/api/notes", payload)
                    outboxPending = outbox.pendingCount
                    noteText = ""
                    refresh()
                }
            }) { Text("Enregistrer note") }
            OutlinedButton(onClick = { refresh() }) { Text("Actualiser") }
        }
        if (feedback.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Text(feedback, style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(16.dp))
        Text("Tâches assignées", style = MaterialTheme.typography.titleSmall)
        Spacer(Modifier.height(6.dp))
        LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items(tasks) { t ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Text(t, modifier = Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
    }
}
