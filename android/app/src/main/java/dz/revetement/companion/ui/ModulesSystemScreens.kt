package dz.revetement.companion.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dz.revetement.companion.R
import dz.revetement.companion.data.*
import kotlinx.coroutines.launch

@Composable
internal fun ReportsScreen(
    api: ApiClient,
    onBack: () -> Unit,
    onError: (Throwable) -> Unit
) {
    val scope = rememberCoroutineScope()
    var analytics by remember { mutableStateOf<ReportsAnalyticsDto?>(null) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf("") }

    fun load() {
        scope.launch {
            loading = true
            loadError = ""
            runCatching { api.fetchReportsAnalytics() }
                .onSuccess { analytics = it }
                .onFailure {
                    loadError = it.message ?: "Impossible de charger les rapports."
                    onError(it)
                }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }
    BackHandler { onBack() }

    val data = analytics
    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(top = 16.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { ModuleTopBar("PILOTAGE & SYSTÈME", "Rapports & Synthèse", onBack, { load() }) }
        when {
            loading -> item { LoadingStateBox() }
            loadError.isNotBlank() && data == null -> item { ErrorStateCard(loadError) { load() } }
            data != null -> {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        KpiMiniTile("Chantiers", "${data.totals.totalProjects}", Modifier.weight(1f))
                        KpiMiniTile("Surface", "${data.totals.totalSurfaceM2.toInt()} m²", Modifier.weight(1f), RvtAccentText)
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        KpiMiniTile("Revenus", formatDzd(data.totals.totalRevenueMinor), Modifier.weight(1f), RvtSuccess)
                        KpiMiniTile(
                            "Marge nette",
                            formatDzd(data.totals.totalMarginMinor),
                            Modifier.weight(1f),
                            if (data.totals.totalMarginMinor >= 0L) RvtGold else RvtDanger
                        )
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        KpiMiniTile("Valeur stock", formatDzd(data.totals.stockValuationMinor), Modifier.weight(1f))
                        KpiMiniTile("Coût parc", formatDzd(data.totals.fleetCostMinor), Modifier.weight(1f))
                    }
                }
                if (data.monthlyCashflow.isNotEmpty()) {
                    item {
                        GlassCard(elevated = true, accentBorder = true, shapeRadius = 20.dp) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text(
                                    "FLUX DE TRÉSORERIE (6 MOIS)",
                                    color = RvtAccentText,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 1.4.sp
                                )
                                CashflowMiniChart(
                                    labels = data.monthlyCashflow.map { it.month },
                                    revenues = data.monthlyCashflow.map { it.revenueMinor },
                                    expenses = data.monthlyCashflow.map { it.expensesMinor }
                                )
                            }
                        }
                    }
                }
                item {
                    SectionHeader(eyebrow = "DÉTAIL MENSUEL", title = "Soldes par mois")
                }
                items(data.monthlyCashflow, key = { it.month }) { m ->
                    val netColor = if (m.netMinor >= 0L) RvtSuccess else RvtDanger
                    AccentStripeCard(stripeColor = netColor) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(m.month, color = RvtTextPrimary, fontSize = 14.5.sp, fontWeight = FontWeight.Bold)
                            StatusBadge(formatDzd(m.netMinor), netColor)
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Revenus : ${formatDzd(m.revenueMinor)}", color = RvtTextSecondary, fontSize = 11.5.sp)
                            Text("Dépenses : ${formatDzd(m.expensesMinor)}", color = RvtTextSecondary, fontSize = 11.5.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun AdminScreen(
    api: ApiClient,
    onBack: () -> Unit,
    onError: (Throwable) -> Unit,
    onMessage: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var overview by remember { mutableStateOf<AdminOverviewDto?>(null) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf("COMPANY") }
    var backingUp by remember { mutableStateOf(false) }

    fun load() {
        scope.launch {
            loading = true
            loadError = ""
            runCatching { api.fetchAdminOverview() }
                .onSuccess { overview = it }
                .onFailure {
                    loadError = it.message ?: "Accès refusé ou erreur réseau."
                    onError(it)
                }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }
    BackHandler { onBack() }

    val data = overview
    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(top = 16.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { ModuleTopBar("PILOTAGE & SYSTÈME", "Administration", onBack, { load() }) }
        item {
            ModuleFilterChips(
                options = listOf("COMPANY" to "Entreprise", "USERS" to "Utilisateurs", "BACKUPS" to "Sauvegardes", "AUDIT" to "Journal"),
                selected = tab,
                onSelect = { tab = it }
            )
        }
        when {
            loading -> item { LoadingStateBox() }
            loadError.isNotBlank() && data == null -> item { ErrorStateCard(loadError) { load() } }
            data != null && tab == "COMPANY" -> item {
                GlassCard(elevated = true, accentBorder = true, shapeRadius = 20.dp) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            AccentIconBox(iconRes = R.drawable.ic_mod_admin, tint = RvtGold, size = 46.dp, iconSize = 22.dp)
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(data.company.companyName.ifBlank { "REVÊTEMENT" }, color = RvtTextPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                                Text(data.company.legalForm.ifBlank { "Identité entreprise" }, color = RvtAccentText, fontSize = 11.5.sp)
                            }
                        }
                        HorizontalDivider(color = RvtBorder.copy(alpha = 0.55f))
                        if (data.company.taxId.isNotBlank()) Text("NIF / Fiscal : ${data.company.taxId}", color = RvtTextSecondary, fontSize = 12.5.sp)
                        if (data.company.address.isNotBlank()) Text("Adresse : ${data.company.address}", color = RvtTextSecondary, fontSize = 12.5.sp)
                        if (data.company.phone.isNotBlank()) Text("Tél : ${data.company.phone}", color = RvtTextSecondary, fontSize = 12.5.sp)
                        if (data.company.email.isNotBlank()) Text("E-mail : ${data.company.email}", color = RvtTextSecondary, fontSize = 12.5.sp)
                        Text("Devise : ${data.company.currency} · TVA par défaut : ${data.company.defaultTvaBps / 100.0}%", color = RvtGold, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        StatusBadge(
                            if (data.company.autoBackupEnabled) "Sauvegarde auto (${data.company.autoBackupIntervalHours} h)"
                            else "Sauvegarde manuelle",
                            if (data.company.autoBackupEnabled) RvtSuccess else RvtWarning
                        )
                    }
                }
            }
            data != null && tab == "USERS" -> items(data.users, key = { it.id }) { u ->
                GlassCard {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        UserInitialsAvatar(name = u.fullName, size = 40.dp)
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(u.fullName, color = RvtTextPrimary, fontSize = 14.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text("${u.email} · ${u.role}", color = RvtTextSecondary, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        OutlinedButton(
                            onClick = {
                                scope.launch {
                                    runCatching { api.toggleAdminUser(u.id) }
                                        .onSuccess { onMessage("Statut du compte mis à jour."); load() }
                                        .onFailure { onError(it) }
                                }
                            },
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, if (u.isActive) RvtSuccess.copy(alpha = 0.6f) else RvtDanger.copy(alpha = 0.6f)),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                        ) {
                            Text(if (u.isActive) "Actif" else "Suspendu", color = if (u.isActive) RvtSuccess else RvtDanger, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
            data != null && tab == "BACKUPS" -> {
                item {
                    GradientPrimaryButton(
                        text = if (backingUp) "Sauvegarde en cours…" else "Créer une sauvegarde maintenant",
                        onClick = {
                            backingUp = true
                            scope.launch {
                                runCatching { api.triggerBackup() }
                                    .onSuccess { onMessage("Sauvegarde créée avec succès."); load() }
                                    .onFailure { onError(it) }
                                backingUp = false
                            }
                        },
                        enabled = !backingUp,
                        modifier = Modifier.fillMaxWidth(),
                        leadingIcon = R.drawable.ic_shield
                    )
                }
                if (data.backups.isEmpty()) item {
                    EmptyStateCard("Aucune sauvegarde", "Déclenchez une première sauvegarde sécurisée.", R.drawable.ic_shield)
                } else items(data.backups, key = { it.fileName }) { b ->
                    GlassCard {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            AccentIconBox(iconRes = R.drawable.ic_shield, tint = RvtSuccess, size = 38.dp, iconSize = 18.dp)
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(b.fileName, color = RvtTextPrimary, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(b.createdAt.replace("T", " ").take(16), color = RvtTextSecondary, fontSize = 11.sp)
                            }
                            StatusBadge(formatFileSize(b.sizeBytes), RvtGold)
                        }
                    }
                }
            }
            data != null && tab == "AUDIT" -> items(data.auditEvents, key = { it.id }) { ev ->
                AccentStripeCard(stripeColor = RvtAccentText) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(ev.actorName, color = RvtAccentText, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        Text(ev.createdAt.replace("T", " ").take(16), color = RvtTextSecondary, fontSize = 10.5.sp)
                    }
                    Text(ev.summary, color = RvtTextPrimary, fontSize = 12.5.sp)
                }
            }
        }
    }
}
