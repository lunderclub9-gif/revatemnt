package dz.revetement.companion.ui

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import dz.revetement.companion.R
import dz.revetement.companion.data.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

internal val RvtCanvas = Color(0xFF08080C)
internal val RvtNav = Color(0xFF100D14)
internal val RvtPanel = Color(0xFF17131C)
internal val RvtPanelElevated = Color(0xFF211925)
internal val RvtBorder = Color(0xFF382635)
internal val RvtAccent = Color(0xFF941B4B)
internal val RvtAccentSoft = Color(0x36941B4B)
internal val RvtAccentText = Color(0xFFF09ABD)
internal val RvtTextPrimary = Color(0xFFF7F0F4)
internal val RvtTextSecondary = Color(0xFFB8A8B3)
internal val RvtGold = Color(0xFFD4B27D)
internal val RvtSuccess = Color(0xFF62BE91)
internal val RvtWarning = Color(0xFFE0A45F)
internal val RvtDanger = Color(0xFFE66D83)
internal val RvtGlassTop = Color(0xFF2A1B2A)
internal val RvtGlassBottom = Color(0xFF121019)

private val RevetementColorScheme = darkColorScheme(
    primary = RvtAccent,
    onPrimary = RvtTextPrimary,
    primaryContainer = Color(0xFF4B1120),
    onPrimaryContainer = RvtAccentText,
    secondary = RvtGold,
    onSecondary = Color(0xFF1E140B),
    background = RvtCanvas,
    onBackground = RvtTextPrimary,
    surface = RvtPanel,
    onSurface = RvtTextPrimary,
    surfaceVariant = RvtPanelElevated,
    onSurfaceVariant = RvtTextSecondary,
    outline = RvtBorder,
    error = RvtDanger,
    onError = Color(0xFF1D070A)
)

private enum class MainTab(val label: String, val iconRes: Int) {
    HOME("Accueil", R.drawable.ic_nav_home),
    PROJECTS("Projets", R.drawable.ic_nav_projects),
    TASKS("Tâches", R.drawable.ic_nav_tasks),
    ALERTS("Alertes", R.drawable.ic_nav_alerts),
    MODULES("Modules", R.drawable.ic_nav_profile),
    PROFILE("Profil", R.drawable.ic_nav_profile)
}

private fun roleLabelFr(role: String): String = when (role.uppercase()) {
    "OWNER" -> "Direction"
    "ADMIN" -> "Administrateur"
    "MANAGER" -> "Responsable"
    "SUPERVISOR" -> "Chef de chantier"
    "ACCOUNTANT" -> "Comptable"
    "EMPLOYEE" -> "Collaborateur"
    else -> role
}

private fun projectStatusFr(status: String): String = when (status) {
    "DRAFT" -> "Brouillon"
    "QUOTED" -> "Devis envoyé"
    "APPROVED" -> "Approuvé"
    "PLANNED" -> "Planifié"
    "IN_PROGRESS" -> "En cours"
    "QUALITY_CHECK" -> "Contrôle qualité"
    "COMPLETED" -> "Terminé"
    "ARCHIVED" -> "Archivé"
    else -> status
}

private fun taskStatusFr(status: String): String = when (status) {
    "TODO" -> "À faire"
    "IN_PROGRESS" -> "En cours"
    "BLOCKED" -> "Bloquée"
    "DONE" -> "Terminée"
    else -> status
}

private fun allowedNextTaskStatuses(current: String): List<String> = when (current) {
    "TODO" -> listOf("IN_PROGRESS", "BLOCKED", "DONE")
    "IN_PROGRESS" -> listOf("DONE", "BLOCKED", "TODO")
    "BLOCKED" -> listOf("IN_PROGRESS", "TODO")
    "DONE" -> listOf("IN_PROGRESS")
    else -> emptyList()
}


private suspend fun uploadPhotoOrQueue(
    api: ApiClient,
    queue: PhotoUploadQueue,
    prepared: Triple<String, String, String>,
    title: String,
    projectId: String,
    projectLabel: String
): Boolean {
    val (fileName, mimeType, base64) = prepared
    val clientDocumentId = "doc-mobile-${java.util.UUID.randomUUID()}"
    try {
        api.uploadPhotoDocument(
            title = title,
            fileName = fileName,
            mimeType = mimeType,
            contentBase64 = base64,
            projectId = projectId,
            projectLabel = projectLabel,
            clientDocumentId = clientDocumentId
        )
        return false
    } catch (error: Exception) {
        val message = error.message.orEmpty()
        val retryable = message.contains("Connexion au service indisponible", ignoreCase = true) ||
            message.contains("Impossible de contacter le service", ignoreCase = true) ||
            message.contains("met trop de temps", ignoreCase = true) ||
            message.contains("Connexion sécurisée impossible", ignoreCase = true) ||
            Regex("HTTP 5[0-9]{2}").containsMatchIn(message)
        if (!retryable) throw error

        val bytes = Base64.decode(base64, Base64.DEFAULT)
        queue.enqueue(
            jpegBytes = bytes,
            title = title,
            fileName = fileName,
            mimeType = mimeType,
            projectId = projectId,
            projectLabel = projectLabel,
            clientDocumentId = clientDocumentId
        )
        return true
    }
}

private fun formatPhotoPayload(bitmap: Bitmap): Triple<String, String, String>? {
    val output = ByteArrayOutputStream()
    if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 86, output)) return null
    val bytes = output.toByteArray()
    if (bytes.isEmpty() || bytes.size > 8 * 1024 * 1024) return null
    val base64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
    val fileName = "photo_chantier_${System.currentTimeMillis()}_camera.jpg"
    return Triple(fileName, "image/jpeg", base64)
}

private fun formatPhotoPayload(context: Context, uri: Uri): Triple<String, String, String>? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    val boundsStream = context.contentResolver.openInputStream(uri) ?: return null
    boundsStream.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sampleSize = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sampleSize > 2560) sampleSize *= 2
    val bitmap = context.contentResolver.openInputStream(uri)?.use {
        BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sampleSize })
    } ?: return null
    return try {
        var encoded: ByteArray? = null
        for (quality in listOf(86, 80, 74, 68, 62)) {
            val output = ByteArrayOutputStream()
            if (!bitmap.compress(Bitmap.CompressFormat.JPEG, quality, output)) return null
            val candidate = output.toByteArray()
            if (candidate.isNotEmpty() && candidate.size <= 7 * 1024 * 1024) {
                encoded = candidate
                break
            }
        }
        val bytes = encoded ?: return null
        val base64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        val fileName = "photo_chantier_${System.currentTimeMillis()}_optimized.jpg"
        Triple(fileName, "image/jpeg", base64)
    } finally {
        bitmap.recycle()
    }
}

@Composable
fun RevetementCompanionApp(store: SessionStore, api: ApiClient, outbox: OfflineOutbox) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    var loggedIn by remember { mutableStateOf(false) }
    var setupRequired by remember { mutableStateOf(false) }
    var startupChecking by remember { mutableStateOf(true) }
    var startupError by remember { mutableStateOf("") }
    var authSubmitting by remember { mutableStateOf(false) }
    var statusMsg by remember { mutableStateOf("") }
    var statusIsError by remember { mutableStateOf(false) }
    var offlineBanner by remember { mutableStateOf("") }
    var showServerDialog by remember { mutableStateOf(false) }

    val canManageServer = store.userRole.uppercase() in setOf("OWNER", "ADMIN")

    suspend fun runStartupCheck() {
        startupChecking = true
        startupError = ""
        val hadToken = store.sessionToken.isNotBlank()
        when (val result = api.fetchAuthStatus()) {
            is AuthStatusResult.Ready -> {
                setupRequired = result.setupRequired
                if (result.authenticated) {
                    loggedIn = true
                    offlineBanner = ""
                    statusMsg = ""
                    statusIsError = false
                } else {
                    loggedIn = false
                    offlineBanner = ""
                    if (result.sessionExpired) {
                        statusMsg = "Votre session a expiré ou a été révoquée. Veuillez vous reconnecter."
                        statusIsError = true
                    } else {
                        statusMsg = ""
                        statusIsError = false
                    }
                }
            }
            is AuthStatusResult.NetworkError -> {
                if (hadToken) {
                    // Allow field employees with a saved session to keep viewing and queueing offline work.
                    loggedIn = true
                    setupRequired = false
                    offlineBanner = result.message
                    startupError = ""
                } else {
                    loggedIn = false
                    setupRequired = false
                    startupError = result.message
                }
            }
        }
        startupChecking = false
    }

    LaunchedEffect(loggedIn) {
        if (loggedIn &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    LaunchedEffect(Unit) {
        runStartupCheck()
    }

    MaterialTheme(
        colorScheme = RevetementColorScheme,
        typography = Typography(
            displayLarge = MaterialTheme.typography.displayLarge.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.8).sp),
            headlineLarge = MaterialTheme.typography.headlineLarge.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.45).sp),
            headlineMedium = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.SemiBold),
            titleLarge = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
            titleMedium = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
            bodyLarge = MaterialTheme.typography.bodyLarge.copy(letterSpacing = 0.05.sp),
            bodyMedium = MaterialTheme.typography.bodyMedium.copy(letterSpacing = 0.05.sp),
            labelLarge = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold)
        ),
        shapes = Shapes(
            extraSmall = RoundedCornerShape(9.dp),
            small = RoundedCornerShape(13.dp),
            medium = RoundedCornerShape(23.dp),
            large = RoundedCornerShape(24.dp),
            extraLarge = RoundedCornerShape(30.dp)
        )
    ) {
        Surface(modifier = Modifier.fillMaxSize(), color = RvtCanvas) {
            when {
                startupChecking -> StartupSplashScreen()
                !loggedIn && startupError.isNotBlank() -> ConnectionRetryScreen(
                    message = startupError,
                    onRetry = { scope.launch { runStartupCheck() } }
                )
                !loggedIn && setupRequired -> OwnerSetupScreen(
                    statusMsg = statusMsg,
                    statusIsError = statusIsError,
                    submitting = authSubmitting,
                    onSetup = { fullName, email, password ->
                        if (authSubmitting) return@OwnerSetupScreen
                        scope.launch {
                            authSubmitting = true
                            statusMsg = "Création du compte Propriétaire…"
                            statusIsError = false
                            runCatching {
                                api.setupOwner(fullName, email, password, Build.MODEL ?: "Android")
                            }.onSuccess {
                                setupRequired = false
                                loggedIn = true
                                statusMsg = ""
                                statusIsError = false
                                offlineBanner = ""
                            }.onFailure {
                                statusMsg = it.message ?: "Impossible de créer le compte Propriétaire."
                                statusIsError = true
                            }
                            authSubmitting = false
                        }
                    }
                )
                !loggedIn -> LoginScreen(
                    statusMsg = statusMsg,
                    statusIsError = statusIsError,
                    submitting = authSubmitting,
                    onLogin = { email, password ->
                        if (authSubmitting) return@LoginScreen
                        scope.launch {
                            authSubmitting = true
                            statusMsg = "Connexion…"
                            statusIsError = false
                            runCatching {
                                api.login(email, password, Build.MODEL ?: "Android")
                            }.onSuccess {
                                loggedIn = true
                                setupRequired = false
                                statusMsg = ""
                                statusIsError = false
                                offlineBanner = ""
                            }.onFailure {
                                statusMsg = it.message ?: "Échec de connexion."
                                statusIsError = true
                            }
                            authSubmitting = false
                        }
                    }
                )
                else -> MainShell(
                    userName = store.userName,
                    userRole = store.userRole,
                    serverUrl = store.serverUrl,
                    sessionToken = store.sessionToken,
                    offlineBanner = offlineBanner,
                    api = api,
                    outbox = outbox,
                    canManageServer = canManageServer,
                    onOpenServerSettings = {
                        if (canManageServer) showServerDialog = true
                    },
                    onSessionExpired = {
                        clearErpWebViewCookies()
                        loggedIn = false
                        offlineBanner = ""
                        statusMsg = "Votre session a expiré. Veuillez vous reconnecter."
                        statusIsError = true
                    },
                    onLogout = {
                        scope.launch {
                            clearErpWebViewCookies()
                            api.logout()
                            loggedIn = false
                            offlineBanner = ""
                            statusMsg = ""
                            statusIsError = false
                        }
                    }
                )
            }

            if (showServerDialog && canManageServer) {
                ServerSetupDialog(
                    initialUrl = store.serverUrl,
                    pendingOutboxCount = outbox.pendingCount,
                    onDismiss = { showServerDialog = false },
                    onSave = { candidate, onResult ->
                        scope.launch {
                            val check = api.probeHealth(candidate)
                            if (check.ok) {
                                val normalized = candidate.trim().trimEnd('/')
                                val changed = normalized != store.serverUrl.trim().trimEnd('/')
                                store.serverUrl = normalized
                                if (changed) {
                                    store.clearSession()
                                    loggedIn = false
                                    offlineBanner = ""
                                    statusMsg = "Adresse serveur mise à jour. Veuillez vous reconnecter."
                                    statusIsError = false
                                    showServerDialog = false
                                    runStartupCheck()
                                } else {
                                    showServerDialog = false
                                }
                            } else {
                                onResult(check.error ?: "Service inaccessible.")
                            }
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun StartupSplashScreen() {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(Color(0xFF1F0C13), RvtCanvas)
                )
            ),
        contentAlignment = Alignment.Center
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Image(
                painter = painterResource(id = R.drawable.ic_brand_mark),
                contentDescription = "REVÊTEMENT",
                modifier = Modifier.size(64.dp)
            )
            Spacer(Modifier.height(16.dp))
            Text(
                text = "REVÊTEMENT",
                color = RvtTextPrimary,
                fontSize = 22.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 2.sp
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = stringResource(id = R.string.brand_tagline),
                color = RvtAccentText,
                fontSize = 11.sp,
                letterSpacing = 1.sp
            )
            Spacer(Modifier.height(28.dp))
            CircularProgressIndicator(
                color = RvtAccentText,
                strokeWidth = 2.5.dp,
                modifier = Modifier.size(26.dp)
            )
        }
    }
}

@Composable
private fun ConnectionRetryScreen(
    message: String,
    onRetry: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(Color(0xFF230D14), RvtCanvas, RvtCanvas)
                )
            )
            .padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(25.dp),
            colors = CardDefaults.cardColors(containerColor = RvtPanel),
            border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
        ) {
            Column(
                modifier = Modifier.padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Image(
                    painter = painterResource(id = R.drawable.ic_brand_mark),
                    contentDescription = "REVÊTEMENT",
                    modifier = Modifier.size(54.dp)
                )
                Text(
                    text = "Connexion indisponible",
                    color = RvtTextPrimary,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center
                )
                Text(
                    text = message.ifBlank { "Impossible de joindre le service pour le moment. Vérifiez votre connexion Internet." },
                    color = RvtTextSecondary,
                    style = MaterialTheme.typography.bodySmall,
                    textAlign = TextAlign.Center
                )
                Spacer(Modifier.height(4.dp))
                Button(
                    onClick = onRetry,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp),
                    shape = RoundedCornerShape(19.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = RvtAccent, contentColor = RvtTextPrimary)
                ) {
                    Text("Réessayer", fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

@Composable
private fun ServerSetupDialog(
    initialUrl: String,
    pendingOutboxCount: Int,
    onDismiss: () -> Unit,
    onSave: (String, (String) -> Unit) -> Unit
) {
    var url by remember { mutableStateOf(initialUrl.ifBlank { "https://" }) }
    var errorMsg by remember { mutableStateOf("") }
    var testing by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = { if (!testing) onDismiss() },
        containerColor = RvtNav,
        title = {
            Text("Administration avancée", color = RvtTextPrimary, fontWeight = FontWeight.SemiBold)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "Réservé à la direction ou à l’administrateur autorisé. Modifier l’adresse ferme la session en cours.",
                    color = RvtTextSecondary,
                    style = MaterialTheme.typography.bodySmall
                )
                if (pendingOutboxCount > 0) {
                    Text(
                        "Attention : $pendingOutboxCount opération(s) en attente resteront conservées localement jusqu’à leur synchronisation.",
                        color = RvtWarning,
                        style = MaterialTheme.typography.bodySmall
                    )
                }
                OutlinedTextField(
                    value = url,
                    onValueChange = {
                        url = it
                        errorMsg = ""
                    },
                    label = { Text("Adresse HTTPS") },
                    singleLine = true,
                    enabled = !testing,
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = RvtAccentText,
                        unfocusedBorderColor = RvtBorder,
                        focusedLabelColor = RvtAccentText,
                        cursorColor = RvtAccentText
                    )
                )
                if (errorMsg.isNotBlank()) {
                    Text(errorMsg, color = RvtDanger, style = MaterialTheme.typography.bodySmall)
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !testing && url.isNotBlank(),
                onClick = {
                    testing = true
                    errorMsg = ""
                    onSave(url) { err ->
                        testing = false
                        errorMsg = err
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = RvtAccent, contentColor = RvtTextPrimary)
            ) {
                Text(if (testing) "Vérification…" else "Vérifier et enregistrer")
            }
        },
        dismissButton = {
            TextButton(enabled = !testing, onClick = onDismiss) {
                Text("Fermer", color = RvtTextSecondary)
            }
        }
    )
}

@Composable
private fun OwnerSetupScreen(
    statusMsg: String,
    statusIsError: Boolean,
    submitting: Boolean,
    onSetup: (String, String, String) -> Unit
) {
    var fullName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var localError by remember { mutableStateOf("") }

    val scrollState = rememberScrollState()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(Color(0xFF230D14), RvtCanvas, RvtCanvas)
                )
            )
            .imePadding()
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(scrollState)
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Image(
                painter = painterResource(id = R.drawable.ic_brand_mark),
                contentDescription = "Logo REVÊTEMENT",
                modifier = Modifier.size(56.dp)
            )
            Spacer(Modifier.height(14.dp))
            Text(
                text = "REVÊTEMENT",
                color = RvtTextPrimary,
                fontSize = 24.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 2.sp
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = stringResource(id = R.string.brand_tagline),
                color = RvtAccentText,
                fontSize = 11.sp,
                letterSpacing = 0.8.sp
            )
            Spacer(Modifier.height(24.dp))

            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = RvtPanel),
                border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
            ) {
                Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        "Initialisation du compte Propriétaire",
                        color = RvtTextPrimary,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        "Première mise en service : créez le compte de la direction. Les comptes collaborateurs seront ajoutés ensuite depuis l’administration.",
                        color = RvtTextSecondary,
                        style = MaterialTheme.typography.bodySmall
                    )
                    OutlinedTextField(
                        value = fullName,
                        onValueChange = {
                            fullName = it
                            localError = ""
                        },
                        label = { Text("Nom complet") },
                        singleLine = true,
                        enabled = !submitting,
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = RvtAccentText,
                            unfocusedBorderColor = RvtBorder,
                            focusedLabelColor = RvtAccentText,
                            cursorColor = RvtAccentText
                        )
                    )
                    OutlinedTextField(
                        value = email,
                        onValueChange = {
                            email = it
                            localError = ""
                        },
                        label = { Text("Adresse e-mail") },
                        singleLine = true,
                        enabled = !submitting,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = RvtAccentText,
                            unfocusedBorderColor = RvtBorder,
                            focusedLabelColor = RvtAccentText,
                            cursorColor = RvtAccentText
                        )
                    )
                    OutlinedTextField(
                        value = password,
                        onValueChange = {
                            password = it
                            localError = ""
                        },
                        label = { Text("Mot de passe (min. 8 caractères)") },
                        visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                        singleLine = true,
                        enabled = !submitting,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                        trailingIcon = {
                            TextButton(onClick = { passwordVisible = !passwordVisible }) {
                                Text(
                                    if (passwordVisible) "Masquer" else "Voir",
                                    color = RvtAccentText,
                                    fontSize = 11.sp
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = RvtAccentText,
                            unfocusedBorderColor = RvtBorder,
                            focusedLabelColor = RvtAccentText,
                            cursorColor = RvtAccentText
                        )
                    )
                    OutlinedTextField(
                        value = confirmPassword,
                        onValueChange = {
                            confirmPassword = it
                            localError = ""
                        },
                        label = { Text("Confirmer le mot de passe") },
                        visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                        singleLine = true,
                        enabled = !submitting,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = RvtAccentText,
                            unfocusedBorderColor = RvtBorder,
                            focusedLabelColor = RvtAccentText,
                            cursorColor = RvtAccentText
                        )
                    )
                    val shownMessage = localError.ifBlank { statusMsg }
                    val shownError = localError.isNotBlank() || statusIsError
                    if (shownMessage.isNotBlank()) {
                        Text(
                            shownMessage,
                            color = if (shownError) RvtDanger else RvtTextSecondary,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Spacer(Modifier.height(2.dp))
                    Button(
                        onClick = {
                            when {
                                fullName.trim().length < 2 -> localError = "Veuillez saisir votre nom complet."
                                !email.trim().contains("@") -> localError = "Veuillez saisir une adresse e-mail valide."
                                password.length < 8 -> localError = "Le mot de passe doit contenir au moins 8 caractères."
                                password != confirmPassword -> localError = "Les mots de passe ne correspondent pas."
                                else -> onSetup(fullName.trim(), email.trim(), password)
                            }
                        },
                        enabled = !submitting && fullName.isNotBlank() && email.isNotBlank() && password.isNotBlank() && confirmPassword.isNotBlank(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = RvtAccent, contentColor = RvtTextPrimary)
                    ) {
                        Text(
                            if (submitting) "Activation en cours…" else "Activer le compte Propriétaire",
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun LoginScreen(
    statusMsg: String,
    statusIsError: Boolean,
    submitting: Boolean,
    onLogin: (String, String) -> Unit
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    val scrollState = rememberScrollState()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(Color(0xFF230D14), RvtCanvas, RvtCanvas)
                )
            )
            .imePadding()
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(scrollState)
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Image(
                painter = painterResource(id = R.drawable.ic_brand_mark),
                contentDescription = "Logo REVÊTEMENT",
                modifier = Modifier.size(56.dp)
            )
            Spacer(Modifier.height(14.dp))
            Text(
                text = "REVÊTEMENT",
                color = RvtTextPrimary,
                fontSize = 24.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 2.sp
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = stringResource(id = R.string.brand_tagline),
                color = RvtAccentText,
                fontSize = 11.sp,
                letterSpacing = 0.8.sp
            )
            Spacer(Modifier.height(28.dp))

            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = RvtPanel),
                border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
            ) {
                Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        "Connexion",
                        color = RvtTextPrimary,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        "Identifiez-vous avec votre compte professionnel pour accéder à vos chantiers et tâches.",
                        color = RvtTextSecondary,
                        style = MaterialTheme.typography.bodySmall
                    )
                    OutlinedTextField(
                        value = email,
                        onValueChange = { email = it },
                        label = { Text("Adresse e-mail") },
                        singleLine = true,
                        enabled = !submitting,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = RvtAccentText,
                            unfocusedBorderColor = RvtBorder,
                            focusedLabelColor = RvtAccentText,
                            cursorColor = RvtAccentText
                        )
                    )
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("Mot de passe") },
                        visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                        singleLine = true,
                        enabled = !submitting,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                        trailingIcon = {
                            TextButton(onClick = { passwordVisible = !passwordVisible }) {
                                Text(
                                    if (passwordVisible) "Masquer" else "Voir",
                                    color = RvtAccentText,
                                    fontSize = 11.sp
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = RvtAccentText,
                            unfocusedBorderColor = RvtBorder,
                            focusedLabelColor = RvtAccentText,
                            cursorColor = RvtAccentText
                        )
                    )
                    Spacer(Modifier.height(4.dp))
                    Button(
                        onClick = { onLogin(email, password) },
                        enabled = !submitting && email.isNotBlank() && password.isNotBlank(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = RvtAccent, contentColor = RvtTextPrimary)
                    ) {
                        Text(if (submitting) "Connexion…" else "Se connecter", fontWeight = FontWeight.SemiBold)
                    }
                    if (statusMsg.isNotBlank()) {
                        Text(
                            statusMsg,
                            color = if (statusIsError) RvtDanger else RvtTextSecondary,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Text(
                        "Les comptes collaborateurs sont créés par la direction. En cas d’oubli du mot de passe, demandez une réinitialisation à votre administrateur.",
                        color = RvtTextSecondary,
                        fontSize = 11.sp
                    )
                }
            }
        }
    }
}

@Composable
private fun MainShell(
    userName: String,
    userRole: String,
    serverUrl: String,
    sessionToken: String,
    offlineBanner: String,
    api: ApiClient,
    outbox: OfflineOutbox,
    canManageServer: Boolean,
    onOpenServerSettings: () -> Unit,
    onSessionExpired: () -> Unit,
    onLogout: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var activeTab by remember { mutableStateOf(MainTab.HOME) }
    var projects by remember { mutableStateOf<List<ProjectSummaryDto>>(emptyList()) }
    var selectedProject by remember { mutableStateOf<ProjectDetailDto?>(null) }
    var showNotesScreen by remember { mutableStateOf(false) }
    var activeWebModule by remember { mutableStateOf<Pair<String, String>?>(null) }
    var tasks by remember { mutableStateOf<List<TaskItemDto>>(emptyList()) }
    var notifications by remember { mutableStateOf<List<NotificationItemDto>>(emptyList()) }
    var outboxSnapshot by remember { mutableStateOf(outbox.snapshot()) }
    var isSyncing by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf("") }

    fun handleError(err: Throwable) {
        val msg = err.message ?: "Mode hors ligne — erreur réseau."
        if (msg.contains("Session expirée", ignoreCase = true)) {
            onSessionExpired()
        } else {
            feedback = msg
        }
    }

    fun refreshAll() {
        if (isSyncing) return
        scope.launch {
            isSyncing = true
            try {
                val synced = outbox.flushDetailed { item ->
                    api.postWithIdempotencyResult(item.path, item.payloadJson, item.idempotencyKey)
                }
                outboxSnapshot = outbox.snapshot()
                if (synced > 0) {
                    feedback = "$synced opération(s) synchronisée(s)."
                }
                runCatching { projects = api.fetchProjects() }.onFailure { handleError(it) }
                runCatching { tasks = api.fetchTasks() }.onFailure { handleError(it) }
                runCatching { notifications = api.fetchNotifications() }.onFailure { handleError(it) }
            } finally {
                isSyncing = false
            }
        }
    }

    LaunchedEffect(Unit) { refreshAll() }

    val unreadCount = notifications.count { !it.isRead }
    val bannerState = outbox.bannerState(isSyncing)

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.radialGradient(
                    colors = listOf(Color(0xFF261326), RvtCanvas, Color(0xFF08080C)),
                    radius = 1050f
                )
            ),
        containerColor = Color.Transparent,
        bottomBar = {
            if (activeWebModule == null) {
                NavigationBar(containerColor = RvtNav.copy(alpha = 0.98f), tonalElevation = 0.dp, windowInsets = NavigationBarDefaults.windowInsets) {
                    listOf(MainTab.HOME, MainTab.PROJECTS, MainTab.TASKS, MainTab.ALERTS, MainTab.MODULES).forEach { tab ->
                        val selected = activeTab == tab || (tab == MainTab.MODULES && (showNotesScreen || activeTab == MainTab.PROFILE))
                        NavigationBarItem(
                            selected = selected,
                            onClick = {
                                selectedProject = null
                                showNotesScreen = false
                                activeWebModule = null
                                activeTab = tab
                            },
                            icon = {
                                BadgedBox(
                                    badge = {
                                        if (tab == MainTab.ALERTS && unreadCount > 0) {
                                            Badge(containerColor = RvtAccent, contentColor = RvtTextPrimary) {
                                                Text(if (unreadCount > 9) "9+" else "$unreadCount")
                                            }
                                        }
                                    }
                                ) {
                                    Icon(
                                        painter = painterResource(id = tab.iconRes),
                                        contentDescription = tab.label,
                                        modifier = Modifier.size(22.dp)
                                    )
                                }
                            },
                            label = { Text(tab.label, fontSize = 11.sp, maxLines = 1) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = RvtAccentText,
                                selectedTextColor = RvtAccentText,
                                indicatorColor = RvtAccent.copy(alpha = 0.24f),
                                unselectedIconColor = RvtTextSecondary,
                                unselectedTextColor = RvtTextSecondary
                            )
                        )
                    }
                }
            }
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            val webTarget = activeWebModule
            when {
                webTarget != null -> ErpWebModuleScreen(
                    moduleTitle = webTarget.first,
                    moduleKey = webTarget.second,
                    serverUrl = serverUrl,
                    sessionToken = sessionToken,
                    onBack = { activeWebModule = null },
                    onSessionExpired = {
                        activeWebModule = null
                        onSessionExpired()
                    }
                )
                showNotesScreen -> NotesScreen(
                    api = api,
                    onBack = { showNotesScreen = false },
                    onQueueNote = { title, body, visibility ->
                        val payload = JSONObject()
                            .put("title", title)
                            .put("body", body)
                            .put("visibility", visibility)
                            .toString()
                        outbox.enqueue("/api/notes", payload)
                        outboxSnapshot = outbox.snapshot()
                        feedback = "Note enregistrée — synchronisation en cours…"
                        refreshAll()
                    },
                    onError = { handleError(it) },
                    onMessage = { feedback = it }
                )
                activeTab == MainTab.HOME -> HomeTab(
                    userName = userName,
                    userRole = userRole,
                    projects = projects,
                    tasks = tasks,
                    unreadAlerts = unreadCount,
                    bannerState = bannerState,
                    outboxCount = outboxSnapshot.size,
                    offlineBanner = offlineBanner,
                    feedback = feedback,
                    onRefresh = { refreshAll() },
                    onNavigate = { tab -> activeTab = tab },
                    onSaveNote = { text ->
                        val payload = JSONObject()
                            .put("title", "Note terrain")
                            .put("body", text.trim())
                            .put("visibility", "SHARED")
                            .toString()
                        outbox.enqueue("/api/notes", payload)
                        outboxSnapshot = outbox.snapshot()
                        feedback = "Note enregistrée — synchronisation en cours…"
                        refreshAll()
                    }
                )
                activeTab == MainTab.PROJECTS && selectedProject != null -> ProjectDetailScreen(
                    detail = selectedProject!!,
                    api = api,
                    onBack = {
                        selectedProject = null
                        refreshAll()
                    },
                    onRefreshDetail = { id ->
                        scope.launch {
                            runCatching { selectedProject = api.fetchProjectDetail(id) }
                                .onFailure { handleError(it) }
                        }
                    },
                    onError = { handleError(it) },
                    onMessage = { feedback = it }
                )
                activeTab == MainTab.PROJECTS -> ProjectsTab(
                    projects = projects,
                    onRefresh = { refreshAll() },
                    onSelectProject = { proj ->
                        scope.launch {
                            runCatching { selectedProject = api.fetchProjectDetail(proj.id) }
                                .onFailure { handleError(it) }
                        }
                    }
                )
                activeTab == MainTab.TASKS -> TasksTab(
                    tasks = tasks,
                    onRefresh = { refreshAll() },
                    onTransition = { taskId, nextStatus ->
                        scope.launch {
                            runCatching {
                                api.updateTaskStatus(
                                    taskId = taskId,
                                    status = nextStatus,
                                    blockerReason = if (nextStatus == "BLOCKED") "Blocage signalé depuis l’application mobile." else null
                                )
                                tasks = api.fetchTasks()
                                feedback = "Tâche mise à jour (${taskStatusFr(nextStatus)})."
                            }.onFailure { handleError(it) }
                        }
                    }
                )
                activeTab == MainTab.ALERTS -> AlertsTab(
                    notifications = notifications,
                    onRefresh = { refreshAll() },
                    onMarkRead = { id ->
                        scope.launch {
                            runCatching {
                                api.markNotificationRead(id)
                                notifications = api.fetchNotifications()
                            }.onFailure { handleError(it) }
                        }
                    },
                    onMarkAllRead = {
                        scope.launch {
                            runCatching {
                                api.markAllNotificationsRead()
                                notifications = api.fetchNotifications()
                            }.onFailure { handleError(it) }
                        }
                    }
                )
                activeTab == MainTab.MODULES -> ModulesTab(
                    onOpenNativeProjects = {
                        selectedProject = null
                        activeTab = MainTab.PROJECTS
                    },
                    onOpenNativeNotes = { showNotesScreen = true },
                    onOpenWebModule = { title, moduleKey ->
                        activeWebModule = title to moduleKey
                    },
                    onOpenProfile = { activeTab = MainTab.PROFILE }
                )
                activeTab == MainTab.PROFILE -> ProfileTab(
                    userName = userName,
                    userRole = userRole,
                    bannerState = bannerState,
                    outboxItems = outboxSnapshot,
                    feedback = feedback,
                    onSyncAll = { refreshAll() },
                    onRetryItem = { id ->
                        scope.launch {
                            isSyncing = true
                            val result = outbox.retrySingle(id) { item ->
                                api.postWithIdempotencyResult(item.path, item.payloadJson, item.idempotencyKey)
                            }
                            outboxSnapshot = outbox.snapshot()
                            feedback = if (result.ok) "Opération synchronisée." else (result.error ?: "Échec de l’envoi.")
                            isSyncing = false
                        }
                    },
                    onRemoveItem = { id ->
                        outbox.remove(id)
                        outboxSnapshot = outbox.snapshot()
                        feedback = "Élément retiré de la file locale."
                    },
                    canManageServer = canManageServer,
                    onChangePassword = { currentPwd, newPwd ->
                        api.changePassword(currentPwd, newPwd)
                    },
                    onOpenServerSettings = onOpenServerSettings,
                    onLogout = onLogout
                )
            }
        }
    }
}

private data class ModuleDirectoryEntry(
    val title: String,
    val subtitle: String,
    val webKey: String? = null,
    val isNativeProjects: Boolean = false,
    val isNativeNotes: Boolean = false
)

@Composable
private fun ModulesTab(
    onOpenNativeProjects: () -> Unit,
    onOpenNativeNotes: () -> Unit,
    onOpenWebModule: (title: String, webKey: String) -> Unit,
    onOpenProfile: () -> Unit
) {
    // Complete 12-module ERP directory organized into the 3 canonical groups.
    // Every module opens either its native Compose screen or the authenticated Web module.
    val groups = listOf(
        "OPÉRATIONS & TERRAIN" to listOf(
            ModuleDirectoryEntry("Projets & Chantiers", "Phases, activités, qualité et documents", isNativeProjects = true),
            ModuleDirectoryEntry("Contrats & Accords", "Échéances et renouvellements", webKey = "contracts"),
            ModuleDirectoryEntry("Clients & Fournisseurs", "Répertoire CRM et pièces jointes", webKey = "crm"),
            ModuleDirectoryEntry("Approbations", "Demandes et validations en attente", webKey = "approvals"),
            ModuleDirectoryEntry("Notes terrain", "Notes et observations hors ligne", isNativeNotes = true)
        ),
        "GESTION & RESSOURCES" to listOf(
            ModuleDirectoryEntry("Finance & Facturation", "Devis, factures et paiements", webKey = "finance"),
            ModuleDirectoryEntry("Stock & Achats", "Produits, seuils et commandes", webKey = "stock"),
            ModuleDirectoryEntry("RH & Congés", "Employés, contrats et absences", webKey = "hr"),
            ModuleDirectoryEntry("Parc & Matériel", "Véhicules, contrôles et maintenance", webKey = "assets"),
            ModuleDirectoryEntry("Documents & Archive", "Versions, aperçu et expirations", webKey = "documents")
        ),
        "PILOTAGE & SYSTÈME" to listOf(
            ModuleDirectoryEntry("Rapports & Exports", "Excel, CSV et PDF", webKey = "reports"),
            ModuleDirectoryEntry("Administration", "Entreprise, utilisateurs et sauvegardes", webKey = "admin")
        )
    )

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text("ESPACE DE GESTION", color = RvtAccentText, fontSize = 9.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                    Text("Tous les modules", color = RvtTextPrimary, fontSize = 23.sp, fontWeight = FontWeight.Bold)
                    Text("Les 12 modules de l’ERP, accessibles directement.", color = RvtTextSecondary, fontSize = 12.sp)
                }
                IconButton(onClick = onOpenProfile) {
                    Icon(
                        painter = painterResource(id = R.drawable.ic_nav_profile),
                        contentDescription = "Profil et paramètres",
                        tint = RvtAccentText,
                        modifier = Modifier.size(22.dp)
                    )
                }
            }
        }
        groups.forEach { (groupTitle, modules) ->
            item(key = groupTitle) {
                Text(
                    groupTitle,
                    modifier = Modifier.padding(top = 8.dp, bottom = 2.dp),
                    color = RvtAccentText,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.1.sp
                )
            }
            items(modules, key = { it.title }) { entry ->
                val isNative = entry.isNativeProjects || entry.isNativeNotes
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanel),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.85f)),
                    onClick = {
                        when {
                            entry.isNativeProjects -> onOpenNativeProjects()
                            entry.isNativeNotes -> onOpenNativeNotes()
                            entry.webKey != null -> onOpenWebModule(entry.title, entry.webKey)
                        }
                    }
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Box(
                            modifier = Modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).background(RvtAccentSoft),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(entry.title.take(1), color = RvtAccentText, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(entry.title, color = RvtTextPrimary, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(entry.subtitle, color = RvtTextSecondary, fontSize = 11.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                        Text(
                            if (isNative) "Natif" else "ERP Web",
                            color = if (isNative) RvtSuccess else RvtAccentText,
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        }
        item {
            OutlinedButton(
                onClick = onOpenProfile,
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(13.dp),
                border = BorderStroke(1.dp, RvtBorder)
            ) {
                Icon(painter = painterResource(id = R.drawable.ic_nav_profile), contentDescription = null, tint = RvtAccentText)
                Spacer(Modifier.width(8.dp))
                Text("Profil, synchronisation & paramètres", color = RvtTextPrimary)
            }
        }
    }
}

@Composable
private fun SyncStatusStrip(state: SyncBannerState, pendingCount: Int, onClick: () -> Unit) {
    val (label, color) = when (state) {
        SyncBannerState.SYNCED -> "Synchronisé" to RvtSuccess
        SyncBannerState.SYNCING -> "Synchronisation en cours…" to RvtAccentText
        SyncBannerState.PENDING -> "$pendingCount opération(s) en attente" to RvtWarning
        SyncBannerState.CONFLICT -> "Conflit à vérifier ($pendingCount)" to RvtDanger
        SyncBannerState.FAILED -> "Échec de synchronisation ($pendingCount)" to RvtDanger
    }
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() },
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = RvtPanel),
        border = BorderStroke(1.dp, color.copy(alpha = 0.45f))
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(color)
                )
                Text(label, color = RvtTextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            }
            Icon(
                painter = painterResource(id = R.drawable.ic_sync),
                contentDescription = "Synchroniser",
                tint = color,
                modifier = Modifier.size(16.dp)
            )
        }
    }
}

@Composable
private fun HomeTab(
    userName: String,
    userRole: String,
    projects: List<ProjectSummaryDto>,
    tasks: List<TaskItemDto>,
    unreadAlerts: Int,
    bannerState: SyncBannerState,
    outboxCount: Int,
    offlineBanner: String,
    feedback: String,
    onRefresh: () -> Unit,
    onNavigate: (MainTab) -> Unit,
    onSaveNote: (String) -> Unit
) {
    var noteText by remember { mutableStateOf("") }
    val todayLabel = remember {
        LocalDate.now().format(DateTimeFormatter.ofPattern("EEEE d MMMM yyyy", Locale.FRENCH))
    }
    val openTasksCount = tasks.count { it.status != "DONE" }
    val activeProjectsCount = projects.count { it.status == "IN_PROGRESS" || it.status == "QUALITY_CHECK" }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
        contentPadding = PaddingValues(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(24.dp))
                    .background(
                        Brush.linearGradient(
                            listOf(Color(0xFF3A1A31), Color(0xFF211522), Color(0xFF111019))
                        )
                    )
                    .border(1.dp, Color(0xFFB85B83).copy(alpha = 0.30f), RoundedCornerShape(24.dp))
                    .padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(
                        text = userName.ifBlank { "Collaborateur" },
                        color = RvtTextPrimary,
                        fontSize = 20.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "${roleLabelFr(userRole)} · $todayLabel",
                        color = RvtTextSecondary,
                        fontSize = 12.sp
                    )
                }
                Image(
                    painter = painterResource(id = R.drawable.ic_brand_mark),
                    contentDescription = "REVÊTEMENT",
                    modifier = Modifier.size(34.dp)
                )
                }
                Text(
                    "VOTRE ESPACE DE TRAVAIL",
                    color = RvtAccentText,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.7.sp
                )
            }
        }

        if (offlineBanner.isNotBlank()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF2D1218)),
                    border = BorderStroke(1.dp, RvtDanger.copy(alpha = 0.5f))
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_warning),
                            contentDescription = null,
                            tint = RvtDanger,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(offlineBanner, color = RvtTextPrimary, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    }
                }
            }
        }

        item {
            SyncStatusStrip(state = bannerState, pendingCount = outboxCount, onClick = onRefresh)
        }

        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard("Chantiers actifs", "$activeProjectsCount", RvtAccentText, Modifier.weight(1f)) { onNavigate(MainTab.PROJECTS) }
                KpiCard("Tâches ouvertes", "$openTasksCount", RvtGold, Modifier.weight(1f)) { onNavigate(MainTab.TASKS) }
            }
        }
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard(
                    "Alertes non lues",
                    "$unreadAlerts",
                    if (unreadAlerts > 0) RvtWarning else RvtSuccess,
                    Modifier.weight(1f)
                ) { onNavigate(MainTab.ALERTS) }
                KpiCard(
                    "File hors ligne",
                    "$outboxCount",
                    if (outboxCount > 0) RvtWarning else RvtTextSecondary,
                    Modifier.weight(1f)
                ) { onNavigate(MainTab.PROFILE) }
            }
        }

        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(21.dp),
                colors = CardDefaults.cardColors(containerColor = RvtPanel),
                border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "Note terrain rapide",
                        color = RvtTextPrimary,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold
                    )
                    OutlinedTextField(
                        value = noteText,
                        onValueChange = { noteText = it },
                        placeholder = { Text("Ex. Support sec, début primaire zone A…") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = RvtAccentText,
                            unfocusedBorderColor = RvtBorder,
                            cursorColor = RvtAccentText
                        )
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                if (noteText.isNotBlank()) {
                                    onSaveNote(noteText)
                                    noteText = ""
                                }
                            },
                            enabled = noteText.isNotBlank(),
                            shape = RoundedCornerShape(16.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = RvtAccent, contentColor = RvtTextPrimary)
                        ) {
                            Text("Enregistrer")
                        }
                        OutlinedButton(
                            onClick = onRefresh,
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                        ) {
                            Text("Actualiser", color = RvtTextPrimary)
                        }
                    }
                    if (feedback.isNotBlank()) {
                        Text(feedback, color = RvtTextSecondary, fontSize = 12.sp)
                    }
                }
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(
                    "VOTRE ACTIVITÉ",
                    color = RvtAccentText,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.8.sp
                )
                Text(
                    "Tâches prioritaires",
                    color = RvtTextPrimary,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold
                )
                Box(
                    Modifier.width(54.dp).height(2.dp)
                        .background(Brush.horizontalGradient(listOf(RvtAccent, RvtAccent.copy(alpha = 0.05f))), RoundedCornerShape(2.dp))
                )
            }
        }

        val topTasks = tasks.filter { it.status != "DONE" }.take(3)
        if (topTasks.isEmpty()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanel),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                ) {
                    Text(
                        "Aucune tâche active pour le moment.",
                        modifier = Modifier.padding(16.dp),
                        color = RvtTextSecondary,
                        fontSize = 13.sp
                    )
                }
            }
        } else {
            items(topTasks, key = { it.id }) { t ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onNavigate(MainTab.TASKS) },
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanel),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(t.title, color = RvtTextPrimary, fontWeight = FontWeight.Medium, fontSize = 14.sp)
                        Text(
                            "${taskStatusFr(t.status)} · Échéance ${t.dueDate}" +
                                if (!t.projectName.isNullOrBlank()) " · ${t.projectName}" else "",
                            color = RvtTextSecondary,
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun KpiCard(
    label: String,
    value: String,
    accent: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Card(
        modifier = modifier.clickable { onClick() },
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
        border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.98f))
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 17.dp, vertical = 18.dp),
            verticalArrangement = Arrangement.spacedBy(9.dp)
        ) {
            Box(
                Modifier.width(30.dp).height(3.dp)
                    .background(Brush.horizontalGradient(listOf(accent, accent.copy(alpha = 0.12f))), RoundedCornerShape(4.dp))
            )
            Text(label, color = RvtTextSecondary, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.35.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(value, color = accent, fontSize = 28.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.7).sp)
        }
    }
}

@Composable
private fun ProjectsTab(
    projects: List<ProjectSummaryDto>,
    onRefresh: () -> Unit,
    onSelectProject: (ProjectSummaryDto) -> Unit
) {
    var query by remember { mutableStateOf("") }
    val normalizedQuery = query.trim()
    val filteredProjects = remember(projects, normalizedQuery) {
        if (normalizedQuery.isBlank()) projects
        else projects.filter { project ->
            listOf(project.reference, project.name, project.customerName, project.siteAddress)
                .any { it.contains(normalizedQuery, ignoreCase = true) }
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
        contentPadding = PaddingValues(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text("PORTFOLIO TERRAIN", color = RvtAccentText, fontSize = 9.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                    Text("Chantiers", color = RvtTextPrimary, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                    Text(
                        "${filteredProjects.size} chantier(s) affiché(s) sur ${projects.size}",
                        color = RvtTextSecondary,
                        fontSize = 12.sp
                    )
                }
                IconButton(onClick = onRefresh) {
                    Icon(
                        painter = painterResource(id = R.drawable.ic_sync),
                        contentDescription = "Actualiser les chantiers",
                        tint = RvtAccentText,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }
        item {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                label = { Text("Rechercher un chantier") },
                placeholder = { Text("Référence, client, adresse…") },
                trailingIcon = {
                    if (query.isNotBlank()) {
                        TextButton(onClick = { query = "" }) {
                            Text("Effacer", color = RvtAccentText, fontSize = 11.sp)
                        }
                    }
                },
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = RvtAccentText,
                    unfocusedBorderColor = RvtBorder,
                    focusedLabelColor = RvtAccentText,
                    cursorColor = RvtAccentText
                )
            )
        }
        if (filteredProjects.isEmpty()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                ) {
                    Column(
                        modifier = Modifier.padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            if (projects.isEmpty()) "Aucun chantier disponible sur le serveur."
                            else "Aucun chantier ne correspond à cette recherche.",
                            color = RvtTextPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium
                        )
                        if (query.isNotBlank()) {
                            Text("Essayez une autre référence, un autre client ou une adresse.", color = RvtTextSecondary, fontSize = 12.sp)
                        }
                    }
                }
            }
        } else {
            items(filteredProjects, key = { it.id }) { p ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onSelectProject(p) },
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.95f))
                ) {
                    Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(p.reference, color = RvtAccentText, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            Surface(
                                color = RvtPanelElevated,
                                shape = RoundedCornerShape(50)
                            ) {
                                Text(
                                    projectStatusFr(p.status),
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                    color = RvtTextSecondary,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Medium
                                )
                            }
                        }
                        Text(p.name, color = RvtTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        Text("${p.customerName} · ${p.surfaceM2.toInt()} m²", color = RvtTextSecondary, fontSize = 12.sp)
                        LinearProgressIndicator(
                            progress = { (p.progressPercent.coerceIn(0, 100)) / 100f },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(7.dp)
                                .clip(RoundedCornerShape(4.dp)),
                            color = RvtAccentText,
                            trackColor = RvtPanelElevated
                        )
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Échéance ${p.dueDate}", color = RvtTextSecondary, fontSize = 11.sp)
                            Text("${p.progressPercent.coerceIn(0, 100)}%", color = RvtGold, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                        if (p.siteAddress.isNotBlank()) {
                            Text(p.siteAddress, color = RvtTextSecondary, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProjectDetailScreen(
    detail: ProjectDetailDto,
    api: ApiClient,
    onBack: () -> Unit,
    onRefreshDetail: (String) -> Unit,
    onError: (Throwable) -> Unit,
    onMessage: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val photoQueue = remember { PhotoUploadQueue.shared(context) }
    var logSummary by remember { mutableStateOf("") }
    var logHours by remember { mutableStateOf("4") }
    var savingWorkLog by remember { mutableStateOf(false) }
    var workLogError by remember { mutableStateOf("") }
    var uploadingPhoto by remember { mutableStateOf(false) }

    var cameraPhotoFile by remember { mutableStateOf<File?>(null) }
    val cameraCapture = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { captured ->
        val photoFile = cameraPhotoFile
        cameraPhotoFile = null
        if (!captured || photoFile == null) {
            photoFile?.delete()
            return@rememberLauncherForActivityResult
        }
        scope.launch {
            uploadingPhoto = true
            try {
                val photoUri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", photoFile)
                val prepared = withContext(Dispatchers.IO) { formatPhotoPayload(context, photoUri) }
                if (prepared == null) {
                    onMessage("Photo invalide ou supérieure à 8 Mo.")
                    return@launch
                }
                val (fileName, mimeType, base64) = prepared
                val queued = uploadPhotoOrQueue(
                    api = api,
                    queue = photoQueue,
                    prepared = prepared,
                    title = "Photo ${detail.summary.reference}",
                    projectId = detail.summary.id,
                    projectLabel = "${detail.summary.reference} — ${detail.summary.name}"
                )
                onMessage(
                    if (queued) "Photo enregistrée hors ligne. Envoi automatique dès le retour d'Internet."
                    else "Photo haute résolution ajoutée au dossier chantier."
                )
            } catch (err: Exception) {
                onError(err)
            } finally {
                photoFile.delete()
                uploadingPhoto = false
            }
        }
    }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            uploadingPhoto = true
            try {
                val prepared = withContext(Dispatchers.IO) { formatPhotoPayload(context, uri) }
                if (prepared == null) {
                    onMessage("Photo invalide ou supérieure à 8 Mo.")
                    return@launch
                }
                val (fileName, mimeType, base64) = prepared
                val queued = uploadPhotoOrQueue(
                    api = api,
                    queue = photoQueue,
                    prepared = prepared,
                    title = "Photo ${detail.summary.reference}",
                    projectId = detail.summary.id,
                    projectLabel = "${detail.summary.reference} — ${detail.summary.name}"
                )
                onMessage(
                    if (queued) "Photo enregistrée hors ligne. Envoi automatique dès le retour d'Internet."
                    else "Photo ajoutée au dossier chantier."
                )
            } catch (err: Exception) {
                onError(err)
            } finally {
                uploadingPhoto = false
            }
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
        contentPadding = PaddingValues(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                IconButton(onClick = onBack) {
                    Icon(
                        painter = painterResource(id = R.drawable.ic_back),
                        contentDescription = "Retour",
                        tint = RvtTextPrimary
                    )
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(detail.summary.reference, color = RvtAccentText, fontSize = 11.sp)
                    Text(detail.summary.name, color = RvtTextPrimary, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }

        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.96f))
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("${detail.summary.customerName} · ${detail.summary.siteAddress}", color = RvtTextSecondary, fontSize = 12.sp)
                    Text("Support : ${detail.substrate} · ${detail.summary.surfaceM2.toInt()} m²", color = RvtTextSecondary, fontSize = 12.sp)
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Avancement global", color = RvtTextSecondary, fontSize = 12.sp)
                        Text("${detail.summary.progressPercent}%", color = RvtAccentText, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                    }
                    LinearProgressIndicator(
                        progress = { detail.summary.progressPercent.coerceIn(0, 100) / 100f },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(7.dp)
                            .clip(RoundedCornerShape(4.dp)),
                        color = RvtAccent,
                        trackColor = RvtPanelElevated
                    )
                    Button(
                        onClick = {
                            try {
                                val cameraDirectory = File(context.cacheDir, "camera").apply { mkdirs() }
                                val photoFile = File.createTempFile("revetement_site_", ".jpg", cameraDirectory)
                                cameraPhotoFile = photoFile
                                val photoUri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", photoFile)
                                cameraCapture.launch(photoUri)
                            } catch (err: Exception) {
                                cameraPhotoFile?.delete()
                                cameraPhotoFile = null
                                onError(err)
                            }
                        },
                        enabled = !uploadingPhoto,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = RvtAccent, contentColor = RvtTextPrimary),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_camera),
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                            tint = RvtTextPrimary
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(if (uploadingPhoto) "Envoi de la photo…" else "Prendre une photo maintenant")
                    }
                    Button(
                        onClick = { photoPicker.launch("image/*") },
                        enabled = !uploadingPhoto,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = RvtPanelElevated, contentColor = RvtTextPrimary),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_camera),
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                            tint = RvtAccentText
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(if (uploadingPhoto) "Envoi de la photo…" else "Joindre une photo de chantier")
                    }
                }
            }
        }

        if (detail.phases.isNotEmpty()) {
            item {
                Text("Avancement des phases", color = RvtTextPrimary, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            }
            items(detail.phases, key = { it.id }) { phase ->
                var sliderVal by remember(phase.id, phase.progressPercent) { mutableStateOf(phase.progressPercent.toFloat()) }
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanel),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${phase.sequenceOrder}. ${phase.title}", color = RvtTextPrimary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                            Text("${sliderVal.toInt()}%", color = RvtAccentText, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                        Slider(
                            value = sliderVal,
                            onValueChange = { sliderVal = it },
                            onValueChangeFinished = {
                                scope.launch {
                                    runCatching {
                                        api.updateProjectPhase(detail.summary.id, phase.id, sliderVal.toInt())
                                        onRefreshDetail(detail.summary.id)
                                        onMessage("Phase mise à jour (${sliderVal.toInt()}%).")
                                    }.onFailure { onError(it) }
                                }
                            },
                            valueRange = 0f..100f,
                            steps = 19,
                            colors = SliderDefaults.colors(
                                thumbColor = RvtAccentText,
                                activeTrackColor = RvtAccent,
                                inactiveTrackColor = RvtPanelElevated
                            )
                        )
                    }
                }
            }
        }

        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Ajouter une entrée au journal", color = RvtTextPrimary, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                    OutlinedTextField(
                        value = logSummary,
                        onValueChange = { logSummary = it },
                        placeholder = { Text("Ex. Sablage zone Nord terminé…") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = RvtAccentText, unfocusedBorderColor = RvtBorder)
                    )
                    OutlinedTextField(
                        value = logHours,
                        onValueChange = {
                            logHours = it
                            workLogError = ""
                        },
                        label = { Text("Heures travaillées") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        enabled = !savingWorkLog,
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = RvtAccentText, unfocusedBorderColor = RvtBorder)
                    )
                    if (workLogError.isNotBlank()) {
                        Text(workLogError, color = RvtDanger, fontSize = 12.sp)
                    }
                    Button(
                        onClick = {
                            val hours = logHours.trim().replace(",", ".").toDoubleOrNull()
                            when {
                                logSummary.trim().length < 3 -> workLogError = "Ajoutez une description d’au moins 3 caractères."
                                hours == null || hours <= 0.0 || hours > 24.0 -> workLogError = "Indiquez une durée valide entre 0 et 24 heures."
                                else -> {
                                    savingWorkLog = true
                                    workLogError = ""
                                    scope.launch {
                                        runCatching {
                                            api.addWorkLog(detail.summary.id, logSummary.trim(), hours, LocalDate.now().toString())
                                            logSummary = ""
                                            onRefreshDetail(detail.summary.id)
                                            onMessage("Entrée ajoutée au journal de chantier.")
                                        }.onFailure { onError(it) }
                                        savingWorkLog = false
                                    }
                                }
                            }
                        },
                        enabled = !savingWorkLog,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = RvtAccent, contentColor = RvtTextPrimary),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(if (savingWorkLog) "Enregistrement…" else "Enregistrer dans le journal")
                    }
                }
            }
        }

        item {
            Text("Historique du journal", color = RvtTextPrimary, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
        }
        if (detail.workLogs.isEmpty()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(21.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.94f))
                ) {
                    Text(
                        "Aucune entrée de journal pour ce chantier.",
                        modifier = Modifier.padding(14.dp),
                        color = RvtTextSecondary,
                        fontSize = 12.sp
                    )
                }
            }
        } else {
            items(detail.workLogs, key = { it.id }) { log ->
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanel),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("${log.authorName} · ${log.logDate} · ${log.hoursWorked} h", color = RvtTextSecondary, fontSize = 11.sp)
                        Text(log.summary, color = RvtTextPrimary, fontSize = 13.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun TasksTab(
    tasks: List<TaskItemDto>,
    onRefresh: () -> Unit,
    onTransition: (String, String) -> Unit
) {
    var filter by remember { mutableStateOf("ALL") }
    var query by remember { mutableStateOf("") }
    val normalizedQuery = query.trim()
    val filtered = remember(tasks, filter, normalizedQuery) {
        tasks.filter { task ->
            (filter == "ALL" || task.status == filter) &&
                (normalizedQuery.isBlank() ||
                    listOfNotNull(task.title, task.description, task.projectName, task.assigneeName, task.blockerReason)
                        .any { it.contains(normalizedQuery, ignoreCase = true) })
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
        contentPadding = PaddingValues(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text("EXÉCUTION & SUIVI", color = RvtAccentText, fontSize = 9.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                    Text("Tâches terrain", color = RvtTextPrimary, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                    Text("${filtered.size} tâche(s) affichée(s) sur ${tasks.size}", color = RvtTextSecondary, fontSize = 12.sp)
                }
                IconButton(onClick = onRefresh) {
                    Icon(
                        painter = painterResource(id = R.drawable.ic_sync),
                        contentDescription = "Actualiser les tâches",
                        tint = RvtAccentText,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }
        item {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                label = { Text("Rechercher une tâche") },
                placeholder = { Text("Titre, chantier, responsable…") },
                trailingIcon = {
                    if (query.isNotBlank()) {
                        TextButton(onClick = { query = "" }) {
                            Text("Effacer", color = RvtAccentText, fontSize = 11.sp)
                        }
                    }
                },
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = RvtAccentText,
                    unfocusedBorderColor = RvtBorder,
                    focusedLabelColor = RvtAccentText,
                    cursorColor = RvtAccentText
                )
            )
        }
        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val options = listOf(
                    "ALL" to "Toutes",
                    "TODO" to "À faire",
                    "IN_PROGRESS" to "En cours",
                    "BLOCKED" to "Bloquées",
                    "DONE" to "Terminées"
                )
                items(options) { (key, label) ->
                    FilterChip(
                        selected = filter == key,
                        onClick = { filter = key },
                        label = { Text(label, fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = RvtAccentSoft,
                            selectedLabelColor = RvtAccentText,
                            labelColor = RvtTextSecondary
                        ),
                        border = FilterChipDefaults.filterChipBorder(
                            enabled = true,
                            selected = filter == key,
                            borderColor = RvtBorder,
                            selectedBorderColor = RvtAccent
                        )
                    )
                }
            }
        }
        if (filtered.isEmpty()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                ) {
                    Text(
                        if (tasks.isEmpty()) "Aucune tâche disponible sur le serveur."
                        else "Aucune tâche ne correspond à vos filtres.",
                        modifier = Modifier.padding(18.dp),
                        color = RvtTextSecondary,
                        fontSize = 13.sp
                    )
                }
            }
        } else {
            items(filtered, key = { it.id }) { t ->
                val statusColor = when (t.status) {
                    "DONE" -> RvtSuccess
                    "BLOCKED" -> RvtDanger
                    "IN_PROGRESS" -> RvtAccentText
                    else -> RvtTextSecondary
                }
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                    border = BorderStroke(1.dp, if (t.status == "BLOCKED") RvtDanger.copy(alpha = 0.55f) else RvtBorder)
                ) {
                    Column(modifier = Modifier.padding(15.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(taskStatusFr(t.status), color = statusColor, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            Text("Échéance ${t.dueDate}", color = RvtTextSecondary, fontSize = 11.sp)
                        }
                        Text(t.title, color = RvtTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        if (!t.projectName.isNullOrBlank()) {
                            Text(t.projectName, color = RvtAccentText, fontSize = 12.sp)
                        }
                        if (t.assigneeName.isNotBlank()) {
                            Text("Responsable : ${t.assigneeName}", color = RvtTextSecondary, fontSize = 11.sp)
                        }
                        if (!t.description.isBlank()) {
                            Text(t.description, color = RvtTextSecondary, fontSize = 12.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
                        }
                        if (!t.blockerReason.isNullOrBlank()) {
                            Text("Blocage : ${t.blockerReason}", color = RvtDanger, fontSize = 12.sp)
                        }
                        HorizontalDivider(color = RvtBorder, thickness = 1.dp)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(allowedNextTaskStatuses(t.status)) { next ->
                                OutlinedButton(
                                    onClick = { onTransition(t.id, next) },
                                    shape = RoundedCornerShape(11.dp),
                                    border = BorderStroke(1.dp, if (next == "BLOCKED") RvtDanger.copy(alpha = 0.7f) else RvtBorder),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                                ) {
                                    Text(taskStatusFr(next), color = if (next == "BLOCKED") RvtDanger else RvtTextPrimary, fontSize = 11.sp)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AlertsTab(
    notifications: List<NotificationItemDto>,
    onRefresh: () -> Unit,
    onMarkRead: (String) -> Unit,
    onMarkAllRead: () -> Unit
) {
    var query by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf("ALL") }
    val unreadCount = notifications.count { !it.isRead }
    val filtered = remember(notifications, query, filter) {
        notifications.filter { item ->
            (filter == "ALL" || (filter == "UNREAD" && !item.isRead) || (filter == "READ" && item.isRead)) &&
                (query.isBlank() || item.title.contains(query.trim(), ignoreCase = true) ||
                    item.summary.contains(query.trim(), ignoreCase = true))
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text("SURVEILLANCE SYSTÈME", color = RvtAccentText, fontSize = 9.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                    Text("Centre des alertes", color = RvtTextPrimary, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                    Text("$unreadCount notification(s) non lue(s)", color = RvtTextSecondary, fontSize = 12.sp)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (unreadCount > 0) {
                        TextButton(onClick = onMarkAllRead) {
                            Text("Tout lire", color = RvtAccentText, fontSize = 11.sp)
                        }
                    }
                    IconButton(onClick = onRefresh) {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_sync),
                            contentDescription = "Actualiser les alertes",
                            tint = RvtAccentText,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
            }
        }
        item {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                label = { Text("Rechercher une alerte") },
                placeholder = { Text("Titre ou contenu…") },
                trailingIcon = {
                    if (query.isNotBlank()) TextButton(onClick = { query = "" }) {
                        Text("Effacer", color = RvtAccentText, fontSize = 11.sp)
                    }
                },
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = RvtAccentText,
                    unfocusedBorderColor = RvtBorder,
                    focusedLabelColor = RvtAccentText,
                    cursorColor = RvtAccentText
                )
            )
        }
        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(listOf("ALL" to "Toutes", "UNREAD" to "Non lues", "READ" to "Lues")) { (key, label) ->
                    FilterChip(
                        selected = filter == key,
                        onClick = { filter = key },
                        label = { Text(label, fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = RvtAccentSoft,
                            selectedLabelColor = RvtAccentText,
                            labelColor = RvtTextSecondary
                        ),
                        border = FilterChipDefaults.filterChipBorder(
                            enabled = true,
                            selected = filter == key,
                            borderColor = RvtBorder,
                            selectedBorderColor = RvtAccent
                        )
                    )
                }
            }
        }
        if (filtered.isEmpty()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                ) {
                    Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text(
                            if (notifications.isEmpty()) "Aucune alerte pour le moment."
                            else "Aucune alerte ne correspond à ce filtre.",
                            color = RvtTextPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium
                        )
                        Text("Les nouvelles notifications apparaîtront ici.", color = RvtTextSecondary, fontSize = 11.sp)
                    }
                }
            }
        } else {
            items(filtered, key = { it.id }) { n ->
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = if (n.isRead) RvtPanel else RvtPanelElevated),
                    border = BorderStroke(1.dp, if (n.isRead) RvtBorder else RvtAccent.copy(alpha = 0.65f))
                ) {
                    Column(modifier = Modifier.padding(15.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                n.title,
                                modifier = Modifier.weight(1f),
                                color = RvtTextPrimary,
                                fontSize = 14.sp,
                                fontWeight = if (n.isRead) FontWeight.Medium else FontWeight.Bold
                            )
                            if (!n.isRead) {
                                Surface(color = RvtAccentSoft, shape = RoundedCornerShape(50)) {
                                    Text("NOUVEAU", modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp), color = RvtAccentText, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                        Text(n.summary, color = RvtTextSecondary, fontSize = 12.sp)
                        if (!n.isRead) {
                            OutlinedButton(
                                onClick = { onMarkRead(n.id) },
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f)),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 5.dp)
                            ) {
                                Text("Marquer comme lue", color = RvtAccentText, fontSize = 11.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ChangePasswordDialog(
    onDismiss: () -> Unit,
    onSubmit: suspend (String, String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var currentPassword by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var showPasswords by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = { if (!saving) onDismiss() },
        containerColor = RvtNav,
        title = {
            Text("Modifier mon mot de passe", color = RvtTextPrimary, fontWeight = FontWeight.SemiBold)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "Par sécurité, les autres sessions ouvertes seront déconnectées après la modification.",
                    color = RvtTextSecondary,
                    style = MaterialTheme.typography.bodySmall
                )
                OutlinedTextField(
                    value = currentPassword,
                    onValueChange = {
                        currentPassword = it
                        errorMsg = ""
                    },
                    label = { Text("Mot de passe actuel") },
                    visualTransformation = if (showPasswords) VisualTransformation.None else PasswordVisualTransformation(),
                    singleLine = true,
                    enabled = !saving,
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = RvtAccentText,
                        unfocusedBorderColor = RvtBorder,
                        focusedLabelColor = RvtAccentText,
                        cursorColor = RvtAccentText
                    )
                )
                OutlinedTextField(
                    value = newPassword,
                    onValueChange = {
                        newPassword = it
                        errorMsg = ""
                    },
                    label = { Text("Nouveau mot de passe (min. 8 caractères)") },
                    visualTransformation = if (showPasswords) VisualTransformation.None else PasswordVisualTransformation(),
                    singleLine = true,
                    enabled = !saving,
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = RvtAccentText,
                        unfocusedBorderColor = RvtBorder,
                        focusedLabelColor = RvtAccentText,
                        cursorColor = RvtAccentText
                    )
                )
                OutlinedTextField(
                    value = confirmPassword,
                    onValueChange = {
                        confirmPassword = it
                        errorMsg = ""
                    },
                    label = { Text("Confirmer le nouveau mot de passe") },
                    visualTransformation = if (showPasswords) VisualTransformation.None else PasswordVisualTransformation(),
                    singleLine = true,
                    enabled = !saving,
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = RvtAccentText,
                        unfocusedBorderColor = RvtBorder,
                        focusedLabelColor = RvtAccentText,
                        cursorColor = RvtAccentText
                    )
                )
                TextButton(
                    onClick = { showPasswords = !showPasswords },
                    contentPadding = PaddingValues(0.dp)
                ) {
                    Text(
                        if (showPasswords) "Masquer les mots de passe" else "Afficher les mots de passe",
                        color = RvtAccentText,
                        fontSize = 12.sp
                    )
                }
                if (errorMsg.isNotBlank()) {
                    Text(errorMsg, color = RvtDanger, style = MaterialTheme.typography.bodySmall)
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !saving && currentPassword.isNotBlank() && newPassword.isNotBlank() && confirmPassword.isNotBlank(),
                onClick = {
                    when {
                        newPassword.length < 8 -> errorMsg = "Le nouveau mot de passe doit contenir au moins 8 caractères."
                        newPassword == currentPassword -> errorMsg = "Choisissez un mot de passe différent de l’actuel."
                        newPassword != confirmPassword -> errorMsg = "Les nouveaux mots de passe ne correspondent pas."
                        else -> {
                            saving = true
                            errorMsg = ""
                            scope.launch {
                                runCatching { onSubmit(currentPassword, newPassword) }
                                    .onSuccess {
                                        saving = false
                                        onDismiss()
                                    }
                                    .onFailure {
                                        saving = false
                                        errorMsg = it.message ?: "Impossible de modifier le mot de passe."
                                    }
                            }
                        }
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = RvtAccent, contentColor = RvtTextPrimary)
            ) {
                Text(if (saving) "Enregistrement…" else "Mettre à jour")
            }
        },
        dismissButton = {
            TextButton(enabled = !saving, onClick = onDismiss) {
                Text("Annuler", color = RvtTextSecondary)
            }
        }
    )
}

@Composable
private fun ProfileTab(
    userName: String,
    userRole: String,
    bannerState: SyncBannerState,
    outboxItems: List<OutboxItem>,
    feedback: String,
    canManageServer: Boolean,
    onSyncAll: () -> Unit,
    onRetryItem: (String) -> Unit,
    onRemoveItem: (String) -> Unit,
    onChangePassword: suspend (String, String) -> Unit,
    onOpenServerSettings: () -> Unit,
    onLogout: () -> Unit
) {
    var showPasswordDialog by remember { mutableStateOf(false) }
    var passwordSuccess by remember { mutableStateOf("") }
    var pendingDiscardItem by remember { mutableStateOf<OutboxItem?>(null) }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
        contentPadding = PaddingValues(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("COMPTE & APPAREIL", color = RvtAccentText, fontSize = 9.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                Text("Profil & Synchronisation", color = RvtTextPrimary, fontSize = 23.sp, fontWeight = FontWeight.Bold)
            }
        }
        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(userName.ifBlank { "Utilisateur" }, color = RvtTextPrimary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                    Text("Rôle : ${roleLabelFr(userRole)}", color = RvtAccentText, fontSize = 13.sp)
                    if (passwordSuccess.isNotBlank()) {
                        Text(passwordSuccess, color = RvtSuccess, fontSize = 12.sp)
                    }
                    Spacer(Modifier.height(2.dp))
                    OutlinedButton(
                        onClick = {
                            passwordSuccess = ""
                            showPasswordDialog = true
                        },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                    ) {
                        Text("Modifier mon mot de passe", color = RvtTextPrimary, fontSize = 13.sp)
                    }
                    if (canManageServer) {
                        OutlinedButton(
                            onClick = onOpenServerSettings,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                        ) {
                            Icon(
                                painter = painterResource(id = R.drawable.ic_settings),
                                contentDescription = null,
                                tint = RvtTextSecondary,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(Modifier.width(6.dp))
                            Text("Administration avancée", color = RvtTextPrimary, fontSize = 13.sp)
                        }
                    }
                    Button(
                        onClick = onLogout,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF3E141E), contentColor = RvtDanger)
                    ) {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_logout),
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text("Déconnexion", fontSize = 13.sp)
                    }
                }
            }
        }
        item {
            SyncStatusStrip(state = bannerState, pendingCount = outboxItems.size, onClick = onSyncAll)
        }
        if (feedback.isNotBlank()) {
            item {
                Text(feedback, color = RvtTextSecondary, fontSize = 12.sp)
            }
        }
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("File hors ligne (${outboxItems.size})", color = RvtTextPrimary, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                if (outboxItems.isNotEmpty()) {
                    TextButton(onClick = onSyncAll) {
                        Text("Tout réessayer", color = RvtAccentText, fontSize = 12.sp)
                    }
                }
            }
        }
        if (outboxItems.isEmpty()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanel),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.82f))
                ) {
                    Text(
                        "Toutes les opérations terrain sont synchronisées.",
                        modifier = Modifier.padding(16.dp),
                        color = RvtSuccess,
                        fontSize = 13.sp
                    )
                }
            }
        } else {
            items(outboxItems, key = { it.id }) { item ->
                val stateColor = when (item.status) {
                    OutboxItemStatus.CONFLICT, OutboxItemStatus.FAILED -> RvtDanger
                    OutboxItemStatus.SYNCING -> RvtAccentText
                    OutboxItemStatus.PENDING -> RvtWarning
                }
                val stateLabel = when (item.status) {
                    OutboxItemStatus.CONFLICT -> "Conflit"
                    OutboxItemStatus.FAILED -> "Échec"
                    OutboxItemStatus.SYNCING -> "En cours"
                    OutboxItemStatus.PENDING -> "En attente"
                }
                val attemptLabel = if (item.attempts > 1) "${item.attempts} essais" else "${item.attempts} essai"
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanel),
                    border = BorderStroke(1.dp, stateColor.copy(alpha = 0.5f))
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(friendlyOutboxLabel(item.path), color = RvtTextPrimary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                            Text("$stateLabel ($attemptLabel)", color = stateColor, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                        }
                        if (!item.lastError.isNullOrBlank()) {
                            Text(item.lastError, color = RvtDanger, fontSize = 11.sp)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { onRetryItem(item.id) },
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = RvtAccent, contentColor = RvtTextPrimary),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                            ) {
                                Text("Réessayer", fontSize = 11.sp)
                            }
                            TextButton(onClick = { pendingDiscardItem = item }) {
                                Text("Retirer", color = RvtTextSecondary, fontSize = 11.sp)
                            }
                        }
                    }
                }
            }
        }
    }

    if (showPasswordDialog) {
        ChangePasswordDialog(
            onDismiss = { showPasswordDialog = false },
            onSubmit = { currentPwd, newPwd ->
                onChangePassword(currentPwd, newPwd)
                passwordSuccess = "Mot de passe mis à jour avec succès."
            }
        )
    }

    val itemToDiscard = pendingDiscardItem
    if (itemToDiscard != null) {
        AlertDialog(
            onDismissRequest = { pendingDiscardItem = null },
            containerColor = RvtNav,
            title = {
                Text("Retirer l’opération ?", color = RvtTextPrimary, fontWeight = FontWeight.SemiBold)
            },
            text = {
                Text(
                    "« ${friendlyOutboxLabel(itemToDiscard.path)} » sera supprimée définitivement de cet appareil sans être envoyée.",
                    color = RvtTextSecondary,
                    style = MaterialTheme.typography.bodySmall
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        onRemoveItem(itemToDiscard.id)
                        pendingDiscardItem = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = RvtDanger, contentColor = Color(0xFF1D070A))
                ) {
                    Text("Supprimer", fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDiscardItem = null }) {
                    Text("Annuler", color = RvtTextSecondary)
                }
            }
        )
    }
}
