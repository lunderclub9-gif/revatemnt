package dz.revetement.companion.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import dz.revetement.companion.R
import dz.revetement.companion.data.ApiClient
import dz.revetement.companion.data.NoteItemDto
import kotlinx.coroutines.launch

/**
 * Clears all WebView session cookies on logout or session expiry so
 * revoked credentials cannot linger inside the embedded ERP browser.
 */
fun clearErpWebViewCookies() {
    runCatching {
        CookieManager.getInstance().apply {
            removeAllCookies(null)
            flush()
        }
    }
}

private fun extractOrigin(url: String): String? {
    val parsed = runCatching { Uri.parse(url.trim().trimEnd('/')) }.getOrNull() ?: return null
    val scheme = parsed.scheme?.lowercase() ?: return null
    val host = parsed.host ?: return null
    if (scheme != "https" && scheme != "http") return null
    val port = if (parsed.port > 0 && !((scheme == "https" && parsed.port == 443) || (scheme == "http" && parsed.port == 80))) {
        ":${parsed.port}"
    } else ""
    return "$scheme://$host$port"
}

/**
 * Native offline-ready field notes screen (part of OPÉRATIONS & TERRAIN).
 * Creation queues through OfflineOutbox so field teams can write notes without network.
 */
@Composable
internal fun NotesScreen(
    api: ApiClient,
    onBack: () -> Unit,
    onQueueNote: (title: String, body: String, visibility: String) -> Unit,
    onError: (Throwable) -> Unit,
    onMessage: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var notes by remember { mutableStateOf<List<NoteItemDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var query by remember { mutableStateOf("") }
    var noteTitle by remember { mutableStateOf("") }
    var noteBody by remember { mutableStateOf("") }
    var visibility by remember { mutableStateOf("SHARED") }
    var loadError by remember { mutableStateOf("") }
    var pendingDelete by remember { mutableStateOf<NoteItemDto?>(null) }
    var deleting by remember { mutableStateOf(false) }

    fun loadNotes() {
        scope.launch {
            loading = true
            loadError = ""
            runCatching { api.fetchNotes() }
                .onSuccess { notes = it }
                .onFailure {
                    loadError = it.message ?: "Impossible de charger les notes terrain."
                    onError(it)
                }
            loading = false
        }
    }

    LaunchedEffect(Unit) { loadNotes() }
    BackHandler { onBack() }

    val filtered = remember(notes, query) {
        val q = query.trim()
        if (q.isBlank()) notes
        else notes.filter { n ->
            n.title.contains(q, ignoreCase = true) ||
                n.body.contains(q, ignoreCase = true) ||
                n.authorName.contains(q, ignoreCase = true)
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
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    IconButton(onClick = onBack) {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_back),
                            contentDescription = "Retour aux modules",
                            tint = RvtTextPrimary
                        )
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            "OPÉRATIONS & TERRAIN",
                            color = RvtAccentText,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 1.4.sp
                        )
                        Text(
                            "Notes terrain",
                            color = RvtTextPrimary,
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
                IconButton(onClick = { loadNotes() }) {
                    Icon(
                        painter = painterResource(id = R.drawable.ic_sync),
                        contentDescription = "Actualiser les notes",
                        tint = RvtAccentText,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }

        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = RvtPanelElevated),
                border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.9f))
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Text(
                        "Nouvelle note terrain",
                        color = RvtTextPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    OutlinedTextField(
                        value = noteTitle,
                        onValueChange = { noteTitle = it },
                        label = { Text("Titre") },
                        placeholder = { Text("Ex. Zone A — préparation support") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = RvtAccentText,
                            unfocusedBorderColor = RvtBorder,
                            focusedLabelColor = RvtAccentText,
                            cursorColor = RvtAccentText
                        )
                    )
                    OutlinedTextField(
                        value = noteBody,
                        onValueChange = { noteBody = it },
                        label = { Text("Observation") },
                        placeholder = { Text("Détails, humidité, matériel requis…") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = RvtAccentText,
                            unfocusedBorderColor = RvtBorder,
                            focusedLabelColor = RvtAccentText,
                            cursorColor = RvtAccentText
                        )
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = visibility == "SHARED",
                            onClick = { visibility = "SHARED" },
                            label = { Text("Partagée", fontSize = 12.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = RvtAccentSoft,
                                selectedLabelColor = RvtAccentText,
                                labelColor = RvtTextSecondary
                            ),
                            border = FilterChipDefaults.filterChipBorder(
                                enabled = true,
                                selected = visibility == "SHARED",
                                borderColor = RvtBorder,
                                selectedBorderColor = RvtAccent
                            )
                        )
                        FilterChip(
                            selected = visibility == "PRIVATE",
                            onClick = { visibility = "PRIVATE" },
                            label = { Text("Privée", fontSize = 12.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = RvtAccentSoft,
                                selectedLabelColor = RvtAccentText,
                                labelColor = RvtTextSecondary
                            ),
                            border = FilterChipDefaults.filterChipBorder(
                                enabled = true,
                                selected = visibility == "PRIVATE",
                                borderColor = RvtBorder,
                                selectedBorderColor = RvtAccent
                            )
                        )
                    }
                    Button(
                        onClick = {
                            val cleanTitle = noteTitle.trim().ifBlank { "Note terrain" }
                            val cleanBody = noteBody.trim()
                            if (cleanBody.isNotEmpty()) {
                                onQueueNote(cleanTitle, cleanBody, visibility)
                                noteTitle = ""
                                noteBody = ""
                                loadNotes()
                            }
                        },
                        enabled = noteBody.isNotBlank(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = RvtAccent,
                            contentColor = RvtTextPrimary
                        )
                    ) {
                        Text("Enregistrer la note", fontWeight = FontWeight.SemiBold)
                    }
                    Text(
                        "Fonctionne hors ligne : la note sera synchronisée automatiquement dès que le réseau est disponible.",
                        color = RvtTextSecondary,
                        fontSize = 11.sp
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
                label = { Text("Rechercher une note") },
                placeholder = { Text("Titre, contenu ou auteur…") },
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

        if (loading) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 24.dp),
                    contentAlignment = Alignment.Center
                ) {
                    CircularProgressIndicator(color = RvtAccentText, strokeWidth = 2.dp)
                }
            }
        } else if (loadError.isNotBlank() && notes.isEmpty()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF2D1218)),
                    border = BorderStroke(1.dp, RvtDanger.copy(alpha = 0.55f))
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(loadError, color = RvtTextPrimary, fontSize = 12.sp)
                        OutlinedButton(
                            onClick = { loadNotes() },
                            border = BorderStroke(1.dp, RvtBorder)
                        ) {
                            Text("Réessayer", color = RvtTextPrimary)
                        }
                    }
                }
            }
        } else if (filtered.isEmpty()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanel),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.85f))
                ) {
                    Text(
                        if (notes.isEmpty()) "Aucune note enregistrée pour le moment."
                        else "Aucune note ne correspond à cette recherche.",
                        modifier = Modifier.padding(16.dp),
                        color = RvtTextSecondary,
                        fontSize = 13.sp
                    )
                }
            }
        } else {
            items(filtered, key = { it.id }) { note ->
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = RvtPanel),
                    border = BorderStroke(1.dp, RvtBorder.copy(alpha = 0.85f))
                ) {
                    Column(
                        modifier = Modifier.padding(15.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                note.title,
                                color = RvtTextPrimary,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.weight(1f),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                if (note.visibility == "PRIVATE") "Privée" else "Partagée",
                                color = if (note.visibility == "PRIVATE") RvtGold else RvtAccentText,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Medium
                            )
                        }
                        Text(note.body, color = RvtTextPrimary.copy(alpha = 0.92f), fontSize = 13.sp)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                "${note.authorName} · ${note.updatedAt.take(10)}",
                                color = RvtTextSecondary,
                                fontSize = 11.sp
                            )
                            TextButton(
                                onClick = { pendingDelete = note },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Text("Supprimer", color = RvtDanger, fontSize = 11.sp)
                            }
                        }
                    }
                }
            }
        }
    }

    val target = pendingDelete
    if (target != null) {
        AlertDialog(
            onDismissRequest = { if (!deleting) pendingDelete = null },
            containerColor = RvtNav,
            title = {
                Text("Supprimer la note ?", color = RvtTextPrimary, fontWeight = FontWeight.SemiBold)
            },
            text = {
                Text(
                    "« ${target.title} » sera supprimée définitivement.",
                    color = RvtTextSecondary,
                    style = MaterialTheme.typography.bodySmall
                )
            },
            confirmButton = {
                Button(
                    enabled = !deleting,
                    onClick = {
                        deleting = true
                        scope.launch {
                            runCatching { api.deleteNote(target.id) }
                                .onSuccess {
                                    onMessage("Note supprimée.")
                                    pendingDelete = null
                                    loadNotes()
                                }
                                .onFailure { err ->
                                    pendingDelete = null
                                    onError(err)
                                }
                            deleting = false
                        }
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = RvtDanger,
                        contentColor = Color(0xFF1D070A)
                    )
                ) {
                    Text(if (deleting) "Suppression…" else "Supprimer", fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(enabled = !deleting, onClick = { pendingDelete = null }) {
                    Text("Annuler", color = RvtTextSecondary)
                }
            }
        )
    }
}

/**
 * Authenticated in-app WebView for ERP modules backed by the Web interface.
 * Injects the existing session via HttpOnly cookie (never in URL parameters),
 * keeps navigation strictly on the configured ERP origin, and honestly labels
 * the view as an integrated Web module.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
internal fun ErpWebModuleScreen(
    moduleTitle: String,
    moduleKey: String,
    serverUrl: String,
    sessionToken: String,
    onBack: () -> Unit,
    onSessionExpired: () -> Unit
) {
    val context = LocalContext.current
    val baseOrigin = remember(serverUrl) { extractOrigin(serverUrl) }
    val targetUrl = remember(baseOrigin, moduleKey) {
        baseOrigin?.let { "$it/?module=${Uri.encode(moduleKey)}&embed=android" }
    }

    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var progress by remember { mutableIntStateOf(0) }
    var pageError by remember { mutableStateOf<String?>(null) }
    var fileCallback by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }

    val filePicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        fileCallback?.onReceiveValue(uris.toTypedArray())
        fileCallback = null
    }

    // Configure session cookie before the WebView opens the ERP URL.
    DisposableEffect(baseOrigin, sessionToken) {
        if (baseOrigin != null && sessionToken.isNotBlank()) {
            val isHttps = baseOrigin.startsWith("https://", ignoreCase = true)
            val cookieValue = buildString {
                append("revetement_session=").append(Uri.encode(sessionToken))
                append("; Path=/; HttpOnly; SameSite=Lax")
                if (isHttps) append("; Secure")
            }
            CookieManager.getInstance().apply {
                setAcceptCookie(true)
                setCookie(baseOrigin, cookieValue)
                flush()
            }
        }
        onDispose {
            fileCallback?.onReceiveValue(null)
            fileCallback = null
            webViewRef?.destroy()
            webViewRef = null
        }
    }

    BackHandler {
        val wv = webViewRef
        if (wv != null && wv.canGoBack()) {
            wv.goBack()
        } else {
            onBack()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(RvtCanvas)
    ) {
        // Compact single-row header with back, honest label, and reload action.
        Surface(
            color = RvtNav,
            tonalElevation = 0.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    IconButton(onClick = onBack) {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_back),
                            contentDescription = "Retour aux modules",
                            tint = RvtTextPrimary
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            moduleTitle,
                            color = RvtTextPrimary,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            "Module ERP Web intégré",
                            color = RvtTextSecondary,
                            fontSize = 10.sp
                        )
                    }
                    IconButton(
                        onClick = {
                            pageError = null
                            val wv = webViewRef
                            if (wv != null && targetUrl != null) {
                                wv.reload()
                            }
                        }
                    ) {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_sync),
                            contentDescription = "Recharger le module",
                            tint = RvtAccentText,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
                if (progress in 1..99) {
                    LinearProgressIndicator(
                        progress = { progress / 100f },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(2.dp),
                        color = RvtAccentText,
                        trackColor = RvtBorder
                    )
                } else {
                    HorizontalDivider(color = RvtBorder, thickness = 1.dp)
                }
            }
        }

        when {
            targetUrl == null -> {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Card(
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = RvtPanel),
                        border = BorderStroke(1.dp, RvtBorder)
                    ) {
                        Column(
                            modifier = Modifier.padding(20.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text(
                                "Adresse serveur invalide",
                                color = RvtTextPrimary,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                "Vérifiez la configuration du serveur dans votre profil.",
                                color = RvtTextSecondary,
                                fontSize = 13.sp
                            )
                            Button(
                                onClick = onBack,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = RvtAccent,
                                    contentColor = RvtTextPrimary
                                )
                            ) {
                                Text("Retour aux modules")
                            }
                        }
                    }
                }
            }
            pageError != null -> {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Card(
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = RvtPanel),
                        border = BorderStroke(1.dp, RvtDanger.copy(alpha = 0.55f))
                    ) {
                        Column(
                            modifier = Modifier.padding(20.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text(
                                "Impossible d’ouvrir ce module",
                                color = RvtTextPrimary,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                pageError.orEmpty(),
                                color = RvtTextSecondary,
                                fontSize = 13.sp
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Button(
                                    onClick = {
                                        pageError = null
                                        webViewRef?.loadUrl(
                                            targetUrl,
                                            mapOf("skip_zrok_interstitial" to "1")
                                        )
                                    },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = RvtAccent,
                                        contentColor = RvtTextPrimary
                                    )
                                ) {
                                    Text("Réessayer")
                                }
                                OutlinedButton(
                                    onClick = onBack,
                                    border = BorderStroke(1.dp, RvtBorder)
                                ) {
                                    Text("Retour", color = RvtTextPrimary)
                                }
                            }
                        }
                    }
                }
            }
            else -> {
                AndroidView(
                    modifier = Modifier
                        .fillMaxSize()
                        .clip(RoundedCornerShape(0.dp)),
                    factory = { ctx ->
                        WebView(ctx).apply {
                            setBackgroundColor(android.graphics.Color.parseColor("#08080C"))
                            CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
                            settings.apply {
                                javaScriptEnabled = true
                                domStorageEnabled = true
                                allowFileAccess = false
                                allowContentAccess = true
                                setSupportZoom(true)
                                builtInZoomControls = true
                                displayZoomControls = false
                                useWideViewPort = true
                                loadWithOverviewMode = true
                                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                            }
                            webChromeClient = object : WebChromeClient() {
                                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                                    progress = newProgress
                                }

                                override fun onShowFileChooser(
                                    webView: WebView?,
                                    filePathCallback: ValueCallback<Array<Uri>>?,
                                    fileChooserParams: FileChooserParams?
                                ): Boolean {
                                    fileCallback?.onReceiveValue(null)
                                    fileCallback = filePathCallback
                                    val accept = fileChooserParams?.acceptTypes
                                        ?.filter { it.isNotBlank() }
                                        ?.toTypedArray()
                                        ?.takeIf { it.isNotEmpty() }
                                        ?: arrayOf("*/*")
                                    return runCatching {
                                        filePicker.launch(accept)
                                        true
                                    }.getOrElse {
                                        fileCallback?.onReceiveValue(null)
                                        fileCallback = null
                                        false
                                    }
                                }
                            }
                            webViewClient = object : WebViewClient() {
                                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                                    pageError = null
                                }

                                override fun shouldOverrideUrlLoading(
                                    view: WebView?,
                                    request: WebResourceRequest?
                                ): Boolean {
                                    val uri = request?.url ?: return false
                                    val reqOrigin = extractOrigin(uri.toString())
                                    if (reqOrigin != null && reqOrigin.equals(baseOrigin, ignoreCase = true)) {
                                        return false
                                    }
                                    // Open external links outside the authenticated ERP WebView.
                                    runCatching {
                                        context.startActivity(Intent(Intent.ACTION_VIEW, uri))
                                    }
                                    return true
                                }

                                override fun onReceivedError(
                                    view: WebView?,
                                    request: WebResourceRequest?,
                                    error: WebResourceError?
                                ) {
                                    if (request?.isForMainFrame == true) {
                                        pageError = "Connexion au serveur interrompue. Vérifiez votre réseau et réessayez."
                                    }
                                }

                                override fun onReceivedHttpError(
                                    view: WebView?,
                                    request: WebResourceRequest?,
                                    errorResponse: android.webkit.WebResourceResponse?
                                ) {
                                    if (request?.isForMainFrame == true && errorResponse?.statusCode == 401) {
                                        clearErpWebViewCookies()
                                        onSessionExpired()
                                    }
                                }
                            }
                            webViewRef = this
                            loadUrl(targetUrl, mapOf("skip_zrok_interstitial" to "1"))
                        }
                    },
                    onRelease = { wv ->
                        if (webViewRef === wv) webViewRef = null
                        wv.destroy()
                    }
                )
            }
        }
    }
}
