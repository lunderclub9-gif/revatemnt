package dz.revetement.companion.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dz.revetement.companion.R
import dz.revetement.companion.data.*
import kotlinx.coroutines.launch
import java.time.LocalDate

private fun leaveTypeFr(type: String): String = when (type.uppercase()) {
    "ANNUAL" -> "Congé annuel"
    "SICK" -> "Arrêt maladie"
    "UNPAID" -> "Sans solde"
    else -> type
}

@Composable
internal fun FinanceScreen(
    api: ApiClient,
    onBack: () -> Unit,
    onError: (Throwable) -> Unit,
    onMessage: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var summary by remember { mutableStateOf<FinanceSummaryDto?>(null) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf("INVOICES") }
    var query by remember { mutableStateOf("") }
    var showExpenseModal by remember { mutableStateOf(false) }
    var deleteInvoiceTarget by remember { mutableStateOf<InvoiceDto?>(null) }
    var deleteExpenseTarget by remember { mutableStateOf<ExpenseDto?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun load() {
        scope.launch {
            loading = true
            loadError = ""
            runCatching { api.fetchFinanceSummary() }
                .onSuccess { summary = it }
                .onFailure {
                    loadError = it.message ?: "Impossible de charger la finance."
                    onError(it)
                }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }
    BackHandler { onBack() }

    val data = summary
    val totalBilled = data?.invoices?.filter { it.type == "INVOICE" && it.status != "CANCELLED" }?.sumOf { it.totalTtcMinor } ?: 0L
    val totalPaid = data?.invoices?.filter { it.type == "INVOICE" }?.sumOf { it.paidMinor } ?: 0L
    val totalCash = data?.accounts?.sumOf { it.balanceMinor } ?: 0L
    val collectionRate = if (totalBilled > 0L) ((totalPaid * 100L) / totalBilled).toInt().coerceIn(0, 100) else 0

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(top = 16.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            ModuleTopBar(
                groupLabel = "GESTION & RESSOURCES",
                title = "Finance & Facturation",
                onBack = onBack,
                onRefresh = { load() },
                onAdd = { showExpenseModal = true },
                addLabel = "Dépense"
            )
        }
        if (data != null) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    KpiMiniTile("Facturé TTC", formatDzd(totalBilled), Modifier.weight(1f))
                    KpiMiniTile("Encaissé", formatDzd(totalPaid), Modifier.weight(1f), RvtSuccess)
                }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    KpiMiniTile("À recouvrer", formatDzd((totalBilled - totalPaid).coerceAtLeast(0L)), Modifier.weight(1f), RvtWarning)
                    KpiMiniTile("Trésorerie", formatDzd(totalCash), Modifier.weight(1f), RvtGold)
                }
            }
            item {
                GlassCard(elevated = true, shapeRadius = 16.dp) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Taux de recouvrement", color = RvtTextSecondary, fontSize = 11.5.sp, fontWeight = FontWeight.Medium)
                            Text(
                                "$collectionRate%",
                                color = if (collectionRate >= 70) RvtSuccess else RvtGold,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum")
                            )
                        }
                        GradientProgressBar(percent = collectionRate, height = 7.dp, startColor = RvtSuccess, endColor = RvtGold)
                    }
                }
            }
        }
        item {
            ModuleFilterChips(
                options = listOf("INVOICES" to "Devis & Factures", "EXPENSES" to "Dépenses", "ACCOUNTS" to "Comptes"),
                selected = tab,
                onSelect = { tab = it }
            )
        }
        item { ModuleSearchField(query, { query = it }, "Numéro, client, libellé…") }

        when {
            loading -> item { LoadingStateBox() }
            loadError.isNotBlank() && data == null -> item { ErrorStateCard(loadError) { load() } }
            data != null && tab == "INVOICES" -> {
                val filtered = data.invoices.filter { matchesQuery(query, it.number, it.customerName, it.projectName) }
                if (filtered.isEmpty()) item {
                    EmptyStateCard("Aucune pièce", "Aucun devis ou facture ne correspond.", R.drawable.ic_mod_finance)
                } else items(filtered, key = { it.id }) { inv ->
                    val tone = when (inv.status) {
                        "PAID" -> RvtSuccess
                        "OVERDUE", "CANCELLED" -> RvtDanger
                        "PARTIAL" -> RvtWarning
                        else -> RvtAccentText
                    }
                    AccentStripeCard(stripeColor = tone, accentBorder = inv.status == "OVERDUE") {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${inv.number} · ${if (inv.type == "QUOTE") "Devis" else "Facture"}", color = RvtAccentText, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                            StatusBadge(invoiceStatusFr(inv.status), tone)
                        }
                        Text(inv.customerName, color = RvtTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                        Text(
                            "TTC : ${formatDzd(inv.totalTtcMinor)} · Payé : ${formatDzd(inv.paidMinor)}",
                            color = RvtGold,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum")
                        )
                        Text("Échéance : ${inv.dueDate}", color = if (inv.status == "OVERDUE") RvtDanger else RvtTextSecondary, fontSize = 11.5.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (inv.type == "QUOTE" && inv.status != "CANCELLED") {
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching { api.convertQuoteToInvoice(inv.id) }
                                                .onSuccess { onMessage("Devis ${inv.number} converti en facture."); load() }
                                                .onFailure { onError(it) }
                                        }
                                    },
                                    shape = RoundedCornerShape(10.dp),
                                    border = BorderStroke(1.dp, RvtAccent.copy(alpha = 0.55f)),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                                ) { Text("Convertir", color = RvtAccentText, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold) }
                            }
                            TextButton(onClick = { deleteInvoiceTarget = inv }) {
                                Text("Supprimer", color = RvtDanger, fontSize = 11.5.sp)
                            }
                        }
                    }
                }
            }
            data != null && tab == "EXPENSES" -> {
                val filtered = data.expenses.filter { matchesQuery(query, it.reference, it.category, it.description, it.projectName) }
                if (filtered.isEmpty()) item {
                    EmptyStateCard("Aucune dépense", "Ajoutez une dépense pour déclencher son suivi.", R.drawable.ic_mod_finance)
                } else items(filtered, key = { it.id }) { exp ->
                    val expTone = if (exp.status == "APPROVED") RvtSuccess else if (exp.status == "REJECTED") RvtDanger else RvtWarning
                    AccentStripeCard(stripeColor = expTone) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${exp.reference} · ${exp.category}", color = RvtAccentText, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            StatusBadge(approvalStatusFr(exp.status), expTone)
                        }
                        Text(exp.description, color = RvtTextPrimary, fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold)
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                "${formatDzd(exp.amountTtcMinor)} · ${exp.expenseDate}",
                                color = RvtGold,
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum")
                            )
                            TextButton(onClick = { deleteExpenseTarget = exp }) { Text("Supprimer", color = RvtDanger, fontSize = 11.5.sp) }
                        }
                    }
                }
            }
            data != null && tab == "ACCOUNTS" -> {
                val filtered = data.accounts.filter { matchesQuery(query, it.name, it.kind, it.iban) }
                if (filtered.isEmpty()) item {
                    EmptyStateCard("Aucun compte", "Aucun compte bancaire ou caisse.", R.drawable.ic_mod_finance)
                } else items(filtered, key = { it.id }) { acc ->
                    AccentStripeCard(stripeColor = RvtSuccess, elevated = true) {
                        Text(if (acc.kind == "BANK") "COMPTE BANCAIRE" else "CAISSE ESPÈCES", color = RvtAccentText, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                        Text(acc.name, color = RvtTextPrimary, fontSize = 15.5.sp, fontWeight = FontWeight.Bold)
                        Text(
                            formatDzd(acc.balanceMinor, acc.currency),
                            color = RvtSuccess,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum")
                        )
                        if (acc.iban.isNotBlank()) Text(acc.iban, color = RvtTextSecondary, fontSize = 11.sp)
                    }
                }
            }
        }
    }

    if (showExpenseModal) {
        var category by remember { mutableStateOf("Matériaux") }
        var desc by remember { mutableStateOf("") }
        var amountDzd by remember { mutableStateOf("") }
        var formError by remember { mutableStateOf("") }
        FormDialogShell(
            title = "Nouvelle dépense",
            subtitle = "Soumise au flux de validation interne.",
            confirmLabel = if (busy) "Envoi…" else "Enregistrer",
            confirmEnabled = desc.trim().length >= 2 && (amountDzd.replace(',', '.').toDoubleOrNull() ?: 0.0) > 0,
            busy = busy,
            onConfirm = {
                val minor = ((amountDzd.replace(',', '.').toDoubleOrNull() ?: 0.0) * 100.0).toLong()
                busy = true
                scope.launch {
                    runCatching { api.createExpense(category, desc, minor, LocalDate.now().toString()) }
                        .onSuccess { showExpenseModal = false; onMessage("Dépense enregistrée."); load() }
                        .onFailure { formError = it.message ?: "Erreur d’enregistrement." }
                    busy = false
                }
            },
            onDismiss = { showExpenseModal = false }
        ) {
            OutlinedTextField(value = category, onValueChange = { category = it }, label = { Text("Catégorie") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
            OutlinedTextField(value = desc, onValueChange = { desc = it; formError = "" }, label = { Text("Description") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
            OutlinedTextField(
                value = amountDzd,
                onValueChange = { amountDzd = it },
                label = { Text("Montant HT (DZD)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                colors = rvtInputColors()
            )
            if (formError.isNotBlank()) Text(formError, color = RvtDanger, fontSize = 11.5.sp)
        }
    }

    deleteInvoiceTarget?.let { inv ->
        ConfirmDeleteDialog("Supprimer la pièce ?", "« ${inv.number} » sera supprimée définitivement.", busy, {
            busy = true
            scope.launch {
                runCatching { api.deleteInvoice(inv.id) }
                    .onSuccess { deleteInvoiceTarget = null; onMessage("Pièce supprimée."); load() }
                    .onFailure { onError(it) }
                busy = false
            }
        }, { deleteInvoiceTarget = null })
    }

    deleteExpenseTarget?.let { exp ->
        ConfirmDeleteDialog("Supprimer la dépense ?", "« ${exp.reference} » sera supprimée définitivement.", busy, {
            busy = true
            scope.launch {
                runCatching { api.deleteExpense(exp.id) }
                    .onSuccess { deleteExpenseTarget = null; onMessage("Dépense supprimée."); load() }
                    .onFailure { onError(it) }
                busy = false
            }
        }, { deleteExpenseTarget = null })
    }
}

@Composable
internal fun StockScreen(
    api: ApiClient,
    onBack: () -> Unit,
    onError: (Throwable) -> Unit,
    onMessage: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var summary by remember { mutableStateOf<StockSummaryDto?>(null) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf("PRODUCTS") }
    var query by remember { mutableStateOf("") }
    var stockFilter by remember { mutableStateOf("ALL") }
    var moveTarget by remember { mutableStateOf<StockProductDto?>(null) }
    var deleteProductTarget by remember { mutableStateOf<StockProductDto?>(null) }
    var deletePoTarget by remember { mutableStateOf<PurchaseOrderDto?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun load() {
        scope.launch {
            loading = true
            loadError = ""
            runCatching { api.fetchStockSummary() }
                .onSuccess { summary = it }
                .onFailure {
                    loadError = it.message ?: "Impossible de charger le stock."
                    onError(it)
                }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }
    BackHandler { onBack() }

    val data = summary
    val outCount = data?.products?.count { it.availableQty <= 0.0 } ?: 0
    val lowCount = data?.products?.count { it.availableQty > 0.0 && it.availableQty <= it.minQty } ?: 0

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(top = 16.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { ModuleTopBar("GESTION & RESSOURCES", "Stock & Achats", onBack, { load() }) }
        if (data != null && data.products.isNotEmpty()) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    KpiMiniTile("Articles", "${data.products.size}", Modifier.weight(1f))
                    KpiMiniTile("Ruptures", "$outCount", Modifier.weight(1f), if (outCount > 0) RvtDanger else RvtSuccess)
                    KpiMiniTile("Stock bas", "$lowCount", Modifier.weight(1f), if (lowCount > 0) RvtWarning else RvtSuccess)
                }
            }
        }
        item {
            ModuleFilterChips(
                options = listOf("PRODUCTS" to "Articles", "MOVEMENTS" to "Mouvements", "PO" to "Commandes"),
                selected = tab,
                onSelect = { tab = it }
            )
        }
        item { ModuleSearchField(query, { query = it }, "Article, SKU, entrepôt, fournisseur…") }
        if (tab == "PRODUCTS") {
            item {
                ModuleFilterChips(
                    options = listOf("ALL" to "Tous", "OUT" to "Ruptures ($outCount)", "LOW" to "Stock bas ($lowCount)"),
                    selected = stockFilter,
                    onSelect = { stockFilter = it }
                )
            }
        }
        when {
            loading -> item { LoadingStateBox() }
            loadError.isNotBlank() && data == null -> item { ErrorStateCard(loadError) { load() } }
            data != null && tab == "PRODUCTS" -> {
                val filtered = data.products.filter { p ->
                    val matchesState = when (stockFilter) {
                        "OUT" -> p.availableQty <= 0.0
                        "LOW" -> p.availableQty > 0.0 && p.availableQty <= p.minQty
                        else -> true
                    }
                    matchesState && matchesQuery(query, p.sku, p.name, p.category, p.warehouse, p.supplierName)
                }
                if (filtered.isEmpty()) item {
                    EmptyStateCard("Aucun article", "Aucun produit ne correspond aux filtres sélectionnés.", R.drawable.ic_mod_stock)
                } else items(filtered, key = { it.id }) { p ->
                    val isOut = p.availableQty <= 0.0
                    val isLow = !isOut && p.availableQty <= p.minQty
                    val tone = when {
                        isOut -> RvtDanger
                        isLow -> RvtWarning
                        else -> RvtSuccess
                    }
                    val label = when {
                        isOut -> "Rupture"
                        isLow -> "Stock bas"
                        else -> "OK"
                    }
                    val targetCap = (p.minQty * 2.0).coerceAtLeast(1.0)
                    val gaugePct = ((p.availableQty / targetCap) * 100.0).toInt().coerceIn(0, 100)

                    AccentStripeCard(stripeColor = tone, accentBorder = isOut) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${p.sku} · ${p.warehouse}", color = RvtAccentText, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            StatusBadge(label, tone)
                        }
                        Text(p.name, color = RvtTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                        Text(
                            "Dispo : ${p.availableQty} ${p.unit} (seuil ${p.minQty}) · ${formatDzd(p.unitCostMinor)}",
                            color = RvtTextSecondary,
                            fontSize = 12.sp
                        )
                        GradientProgressBar(
                            percent = gaugePct,
                            height = 6.dp,
                            startColor = tone,
                            endColor = if (isOut) RvtDanger else RvtGold
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(
                                onClick = { moveTarget = p },
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, RvtAccent.copy(alpha = 0.55f)),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                            ) { Text("Mouvement", color = RvtAccentText, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold) }
                            TextButton(onClick = { deleteProductTarget = p }) { Text("Supprimer", color = RvtDanger, fontSize = 11.5.sp) }
                        }
                    }
                }
            }
            data != null && tab == "MOVEMENTS" -> {
                val filtered = data.movements.filter { matchesQuery(query, it.productName, it.reason, it.createdBy) }
                if (filtered.isEmpty()) item {
                    EmptyStateCard("Aucun mouvement", "L’historique des mouvements est vide.", R.drawable.ic_mod_stock)
                } else items(filtered, key = { it.id }) { m ->
                    val tone = if (m.kind == "IN") RvtSuccess else RvtWarning
                    AccentStripeCard(stripeColor = tone) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(m.productName, color = RvtTextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                            StatusBadge("${moveKindFr(m.kind)} (${m.quantity})", tone)
                        }
                        Text(m.reason, color = RvtTextSecondary, fontSize = 12.sp)
                        Text("${m.createdBy} · ${m.createdAt.take(10)}", color = RvtTextSecondary, fontSize = 11.sp)
                    }
                }
            }
            data != null && tab == "PO" -> {
                val filtered = data.purchaseOrders.filter { matchesQuery(query, it.number, it.supplierName, it.itemsSummary) }
                if (filtered.isEmpty()) item {
                    EmptyStateCard("Aucun bon de commande", "Aucune commande fournisseur trouvée.", R.drawable.ic_mod_stock)
                } else items(filtered, key = { it.id }) { po ->
                    val tone = if (po.status == "RECEIVED") RvtSuccess else RvtWarning
                    AccentStripeCard(stripeColor = tone) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(po.number, color = RvtAccentText, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                            StatusBadge(poStatusFr(po.status), tone)
                        }
                        Text(po.supplierName, color = RvtTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                        Text("${po.itemsSummary} · ${formatDzd(po.totalTtcMinor)}", color = RvtGold, fontSize = 12.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (po.status == "ORDERED") {
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching { api.receivePurchaseOrder(po.id) }
                                                .onSuccess { onMessage("Commande ${po.number} réceptionnée."); load() }
                                                .onFailure { onError(it) }
                                        }
                                    },
                                    shape = RoundedCornerShape(10.dp),
                                    border = BorderStroke(1.dp, RvtSuccess.copy(alpha = 0.6f)),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                                ) { Text("Réceptionner", color = RvtSuccess, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold) }
                            }
                            TextButton(onClick = { deletePoTarget = po }) { Text("Supprimer", color = RvtDanger, fontSize = 11.5.sp) }
                        }
                    }
                }
            }
        }
    }

    moveTarget?.let { prod ->
        var kind by remember { mutableStateOf("OUT") }
        var qty by remember { mutableStateOf("1") }
        var reason by remember { mutableStateOf("") }
        FormDialogShell(
            title = "Mouvement de stock",
            subtitle = "${prod.name} (${prod.availableQty} ${prod.unit} dispo)",
            confirmLabel = if (busy) "Validation…" else "Valider",
            confirmEnabled = (qty.replace(',', '.').toDoubleOrNull() ?: 0.0) > 0 && reason.trim().length >= 2,
            busy = busy,
            onConfirm = {
                busy = true
                scope.launch {
                    runCatching { api.createStockMovement(prod.id, kind, qty.replace(',', '.').toDouble(), reason) }
                        .onSuccess { moveTarget = null; onMessage("Mouvement enregistré."); load() }
                        .onFailure { onError(it) }
                    busy = false
                }
            },
            onDismiss = { moveTarget = null }
        ) {
            ModuleFilterChips(listOf("IN" to "Entrée", "OUT" to "Sortie", "RESERVE" to "Réserver"), kind) { kind = it }
            OutlinedTextField(
                value = qty,
                onValueChange = { qty = it },
                label = { Text("Quantité (${prod.unit})") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                colors = rvtInputColors()
            )
            OutlinedTextField(value = reason, onValueChange = { reason = it }, label = { Text("Motif") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
        }
    }

    deleteProductTarget?.let { p ->
        ConfirmDeleteDialog("Supprimer l’article ?", "« ${p.name} » sera supprimé du stock.", busy, {
            busy = true
            scope.launch {
                runCatching { api.deleteStockProduct(p.id) }
                    .onSuccess { deleteProductTarget = null; onMessage("Article supprimé."); load() }
                    .onFailure { onError(it) }
                busy = false
            }
        }, { deleteProductTarget = null })
    }

    deletePoTarget?.let { po ->
        ConfirmDeleteDialog("Supprimer la commande ?", "« ${po.number} » sera supprimée définitivement.", busy, {
            busy = true
            scope.launch {
                runCatching { api.deletePurchaseOrder(po.id) }
                    .onSuccess { deletePoTarget = null; onMessage("Commande supprimée."); load() }
                    .onFailure { onError(it) }
                busy = false
            }
        }, { deletePoTarget = null })
    }
}

@Composable
internal fun HrScreen(
    api: ApiClient,
    onBack: () -> Unit,
    onError: (Throwable) -> Unit,
    onMessage: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var summary by remember { mutableStateOf<HrSummaryDto?>(null) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf("EMPLOYEES") }
    var query by remember { mutableStateOf("") }
    var showCreate by remember { mutableStateOf(false) }
    var deleteEmp by remember { mutableStateOf<EmployeeDto?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun load() {
        scope.launch {
            loading = true
            loadError = ""
            runCatching { api.fetchHrSummary() }
                .onSuccess { summary = it }
                .onFailure {
                    loadError = it.message ?: "Impossible de charger les ressources humaines."
                    onError(it)
                }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }
    BackHandler { onBack() }

    val data = summary
    val activeEmpCount = data?.employees?.count { it.status == "ACTIVE" } ?: 0
    val pendingLeavesCount = data?.leaves?.count { it.status == "PENDING" } ?: 0

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(top = 16.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            ModuleTopBar("GESTION & RESSOURCES", "RH & Congés", onBack, { load() }, { showCreate = true }, "Employé")
        }
        if (data != null) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    KpiMiniTile("Effectif", "${data.employees.size}", Modifier.weight(1f))
                    KpiMiniTile("Actifs", "$activeEmpCount", Modifier.weight(1f), RvtSuccess)
                    KpiMiniTile("Congés att.", "$pendingLeavesCount", Modifier.weight(1f), if (pendingLeavesCount > 0) RvtWarning else RvtSuccess)
                }
            }
        }
        item {
            ModuleFilterChips(listOf("EMPLOYEES" to "Collaborateurs", "LEAVES" to "Congés ($pendingLeavesCount)"), tab) { tab = it }
        }
        item { ModuleSearchField(query, { query = it }, "Nom, matricule, poste, service…") }
        when {
            loading -> item { LoadingStateBox() }
            loadError.isNotBlank() && data == null -> item { ErrorStateCard(loadError) { load() } }
            data != null && tab == "EMPLOYEES" -> {
                val filtered = data.employees.filter { matchesQuery(query, it.employeeCode, it.fullName, it.roleTitle, it.department, it.assignedProject) }
                if (filtered.isEmpty()) item {
                    EmptyStateCard("Aucun collaborateur", "Ajoutez un employé ou modifiez votre recherche.", R.drawable.ic_mod_hr)
                } else items(filtered, key = { it.id }) { e ->
                    val empTone = if (e.status == "ACTIVE") RvtSuccess else RvtWarning
                    AccentStripeCard(stripeColor = empTone) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            UserInitialsAvatar(name = e.fullName, size = 40.dp)
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("${e.employeeCode} · ${e.contractType}", color = RvtAccentText, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                                Text(e.fullName, color = RvtTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            }
                            StatusBadge(employeeStatusFr(e.status), empTone)
                        }
                        Text("${e.roleTitle} · ${e.department}", color = RvtTextSecondary, fontSize = 12.sp)
                        if (e.phone.isNotBlank()) Text(e.phone, color = RvtTextSecondary, fontSize = 11.5.sp)
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Présence", color = RvtTextSecondary, fontSize = 11.sp)
                            Text("${e.attendanceRate}%", color = RvtGold, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                        }
                        GradientProgressBar(percent = e.attendanceRate, height = 6.dp, startColor = RvtSuccess, endColor = RvtGold)
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            TextButton(onClick = { deleteEmp = e }) { Text("Supprimer", color = RvtDanger, fontSize = 11.5.sp) }
                        }
                    }
                }
            }
            data != null && tab == "LEAVES" -> {
                val filtered = data.leaves.filter { matchesQuery(query, it.employeeName, it.leaveType, it.reason) }
                if (filtered.isEmpty()) item {
                    EmptyStateCard("Aucune demande de congé", "Toutes les absences apparaîtront ici.", R.drawable.ic_mod_hr)
                } else items(filtered, key = { it.id }) { l ->
                    val tone = if (l.status == "APPROVED") RvtSuccess else if (l.status == "REJECTED") RvtDanger else RvtWarning
                    AccentStripeCard(stripeColor = tone, accentBorder = l.status == "PENDING") {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(l.employeeName, color = RvtTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                            StatusBadge(leaveStatusFr(l.status), tone)
                        }
                        Text("${leaveTypeFr(l.leaveType)} · Du ${l.startDate} au ${l.endDate}", color = RvtTextSecondary, fontSize = 12.sp)
                        if (l.reason.isNotBlank()) Text(l.reason, color = RvtTextSecondary, fontSize = 11.5.sp)
                        if (l.status == "PENDING") {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                GradientPrimaryButton(
                                    text = "Approuver",
                                    onClick = {
                                        scope.launch {
                                            runCatching { api.updateLeaveStatus(l.id, "APPROVED") }
                                                .onSuccess { onMessage("Congé approuvé."); load() }
                                                .onFailure { onError(it) }
                                        }
                                    },
                                    height = 36.dp,
                                    modifier = Modifier.weight(1f)
                                )
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching { api.updateLeaveStatus(l.id, "REJECTED") }
                                                .onSuccess { onMessage("Congé refusé."); load() }
                                                .onFailure { onError(it) }
                                        }
                                    },
                                    shape = RoundedCornerShape(10.dp),
                                    border = BorderStroke(1.dp, RvtDanger.copy(alpha = 0.7f)),
                                    modifier = Modifier.height(36.dp)
                                ) { Text("Refuser", color = RvtDanger, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold) }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCreate) {
        var name by remember { mutableStateOf("") }
        var roleTitle by remember { mutableStateOf("") }
        var dept by remember { mutableStateOf("Chantiers") }
        var contract by remember { mutableStateOf("CDI") }
        var phone by remember { mutableStateOf("") }
        FormDialogShell(
            title = "Nouveau collaborateur",
            confirmLabel = if (busy) "Ajout…" else "Ajouter",
            confirmEnabled = name.trim().length >= 2 && roleTitle.trim().length >= 2,
            busy = busy,
            onConfirm = {
                busy = true
                scope.launch {
                    runCatching { api.createEmployee(name, roleTitle, dept, contract, phone) }
                        .onSuccess { showCreate = false; onMessage("Collaborateur ajouté."); load() }
                        .onFailure { onError(it) }
                    busy = false
                }
            },
            onDismiss = { showCreate = false }
        ) {
            OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Nom complet") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
            OutlinedTextField(value = roleTitle, onValueChange = { roleTitle = it }, label = { Text("Poste") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
            OutlinedTextField(value = dept, onValueChange = { dept = it }, label = { Text("Service") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
            ModuleFilterChips(listOf("CDI" to "CDI", "CDD" to "CDD", "MISSION" to "Mission"), contract) { contract = it }
            OutlinedTextField(
                value = phone,
                onValueChange = { phone = it },
                label = { Text("Téléphone") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                colors = rvtInputColors()
            )
        }
    }

    deleteEmp?.let { e ->
        ConfirmDeleteDialog("Supprimer ce collaborateur ?", "« ${e.fullName} » sera supprimé.", busy, {
            busy = true
            scope.launch {
                runCatching { api.deleteEmployee(e.id) }
                    .onSuccess { deleteEmp = null; onMessage("Collaborateur supprimé."); load() }
                    .onFailure { onError(it) }
                busy = false
            }
        }, { deleteEmp = null })
    }
}

@Composable
internal fun AssetsScreen(
    api: ApiClient,
    onBack: () -> Unit,
    onError: (Throwable) -> Unit,
    onMessage: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var summary by remember { mutableStateOf<AssetsSummaryDto?>(null) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var kindFilter by remember { mutableStateOf("ALL") }
    var showCreate by remember { mutableStateOf(false) }
    var deleteTarget by remember { mutableStateOf<AssetDto?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun load() {
        scope.launch {
            loading = true
            loadError = ""
            runCatching { api.fetchAssetsSummary() }
                .onSuccess { summary = it }
                .onFailure {
                    loadError = it.message ?: "Impossible de charger le parc."
                    onError(it)
                }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }
    BackHandler { onBack() }

    val allAssets = summary?.assets.orEmpty()
    val vehicleCount = allAssets.count { it.kind == "VEHICLE" }
    val maintCount = allAssets.count { it.conditionState == "MAINTENANCE" || it.conditionState == "OUT_OF_SERVICE" }
    val filtered = remember(allAssets, query, kindFilter) {
        allAssets.filter { a ->
            (kindFilter == "ALL" || a.kind == kindFilter) &&
                matchesQuery(query, a.code, a.name, a.category, a.registrationNumber, a.assignedTo)
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(top = 16.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { ModuleTopBar("GESTION & RESSOURCES", "Parc & Matériel", onBack, { load() }, { showCreate = true }, "Ajouter") }
        if (allAssets.isNotEmpty()) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    KpiMiniTile("Parc total", "${allAssets.size}", Modifier.weight(1f))
                    KpiMiniTile("Véhicules", "$vehicleCount", Modifier.weight(1f), RvtAccentText)
                    KpiMiniTile("Maintenance", "$maintCount", Modifier.weight(1f), if (maintCount > 0) RvtWarning else RvtSuccess)
                }
            }
        }
        item { ModuleSearchField(query, { query = it }, "Code, nom, immatriculation, affectation…") }
        item {
            ModuleFilterChips(listOf("ALL" to "Tous", "VEHICLE" to "Véhicules", "EQUIPMENT" to "Équipements"), kindFilter) { kindFilter = it }
        }
        when {
            loading -> item { LoadingStateBox() }
            loadError.isNotBlank() && summary == null -> item { ErrorStateCard(loadError) { load() } }
            filtered.isEmpty() -> item {
                EmptyStateCard("Aucun équipement trouvé", "Ajustez votre recherche ou ajoutez un véhicule/matériel.", R.drawable.ic_mod_assets)
            }
            else -> items(filtered, key = { it.id }) { a ->
                val tone = when (a.conditionState) {
                    "EXCELLENT", "GOOD" -> RvtSuccess
                    "MAINTENANCE" -> RvtWarning
                    else -> RvtDanger
                }
                AccentStripeCard(stripeColor = tone) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("${a.code} · ${if (a.kind == "VEHICLE") "Véhicule" else "Équipement"}", color = RvtAccentText, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        StatusBadge(assetConditionFr(a.conditionState), tone)
                    }
                    Text(a.name, color = RvtTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    Text("${a.usageHoursOrKm.toInt()} ${a.usageUnit} · Maintenance : ${a.nextMaintenanceDate}", color = RvtTextSecondary, fontSize = 12.sp)
                    if (a.assignedTo.isNotBlank()) Text("Affecté à : ${a.assignedTo}", color = RvtTextSecondary, fontSize = 11.5.sp)
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            formatDzd(a.totalCostMinor),
                            color = RvtGold,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum")
                        )
                        TextButton(onClick = { deleteTarget = a }) { Text("Supprimer", color = RvtDanger, fontSize = 11.5.sp) }
                    }
                }
            }
        }
    }

    if (showCreate) {
        var name by remember { mutableStateOf("") }
        var kind by remember { mutableStateOf("VEHICLE") }
        var category by remember { mutableStateOf("") }
        var reg by remember { mutableStateOf("") }
        var assigned by remember { mutableStateOf("") }
        var nextMaint by remember { mutableStateOf(LocalDate.now().plusMonths(3).toString()) }
        FormDialogShell(
            title = "Ajouter au parc",
            confirmLabel = if (busy) "Enregistrement…" else "Enregistrer",
            confirmEnabled = name.trim().length >= 2,
            busy = busy,
            onConfirm = {
                busy = true
                scope.launch {
                    runCatching { api.createAsset(name, kind, category, reg, assigned, nextMaint.trim()) }
                        .onSuccess { showCreate = false; onMessage("Élément ajouté au parc."); load() }
                        .onFailure { onError(it) }
                    busy = false
                }
            },
            onDismiss = { showCreate = false }
        ) {
            ModuleFilterChips(listOf("VEHICLE" to "Véhicule", "EQUIPMENT" to "Équipement"), kind) { kind = it }
            OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Nom") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
            OutlinedTextField(value = category, onValueChange = { category = it }, label = { Text("Catégorie") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
            OutlinedTextField(value = reg, onValueChange = { reg = it }, label = { Text("Immatriculation / Série") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
            OutlinedTextField(value = assigned, onValueChange = { assigned = it }, label = { Text("Affecté à") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
            OutlinedTextField(value = nextMaint, onValueChange = { nextMaint = it }, label = { Text("Prochaine maintenance") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = rvtInputColors())
        }
    }

    deleteTarget?.let { a ->
        ConfirmDeleteDialog("Supprimer cet équipement ?", "« ${a.name} » (${a.code}) sera supprimé.", busy, {
            busy = true
            scope.launch {
                runCatching { api.deleteAsset(a.id) }
                    .onSuccess { deleteTarget = null; onMessage("Élément supprimé."); load() }
                    .onFailure { onError(it) }
                busy = false
            }
        }, { deleteTarget = null })
    }
}

@Composable
internal fun DocumentsScreen(
    api: ApiClient,
    onBack: () -> Unit,
    onError: (Throwable) -> Unit,
    onMessage: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var docs by remember { mutableStateOf<List<DocumentDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf("") }
    var showTrash by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var deleteTarget by remember { mutableStateOf<DocumentDto?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun load() {
        scope.launch {
            loading = true
            loadError = ""
            runCatching { api.fetchDocuments(trashed = showTrash) }
                .onSuccess { docs = it }
                .onFailure {
                    loadError = it.message ?: "Impossible de charger les documents."
                    onError(it)
                }
            loading = false
        }
    }

    LaunchedEffect(showTrash) { load() }
    BackHandler { onBack() }

    val totalBytes = docs.sumOf { it.sizeBytes }
    val filtered = remember(docs, query) {
        docs.filter { matchesQuery(query, it.title, it.fileName, it.linkedLabel, it.tags, it.uploadedBy) }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(top = 16.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { ModuleTopBar("GESTION & RESSOURCES", "Documents & Archive", onBack, { load() }) }
        if (docs.isNotEmpty()) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    KpiMiniTile(if (showTrash) "Corbeille" else "Documents", "${docs.size}", Modifier.weight(1f))
                    KpiMiniTile("Volume", formatFileSize(totalBytes), Modifier.weight(1f), RvtGold)
                }
            }
        }
        item {
            ModuleFilterChips(
                options = listOf("ACTIVE" to "Actifs", "TRASH" to "Corbeille"),
                selected = if (showTrash) "TRASH" else "ACTIVE",
                onSelect = { showTrash = it == "TRASH" }
            )
        }
        item { ModuleSearchField(query, { query = it }, "Titre, fichier, tag, chantier…") }
        when {
            loading -> item { LoadingStateBox() }
            loadError.isNotBlank() && docs.isEmpty() -> item { ErrorStateCard(loadError) { load() } }
            filtered.isEmpty() -> item {
                EmptyStateCard(
                    if (showTrash) "Corbeille vide" else "Aucun document",
                    "Les pièces et photos apparaîtront ici.",
                    R.drawable.ic_mod_documents
                )
            }
            else -> items(filtered, key = { it.id }) { doc ->
                val tint = if (doc.isTrashed) RvtWarning else RvtGold
                GlassCard {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        AccentIconBox(
                            iconRes = R.drawable.ic_mod_documents,
                            tint = tint,
                            size = 42.dp,
                            iconSize = 20.dp
                        )
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text("${docCategoryFr(doc.category)} · v${doc.version}", color = RvtAccentText, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                Text(formatFileSize(doc.sizeBytes), color = RvtTextSecondary, fontSize = 11.sp)
                            }
                            Text(doc.title, color = RvtTextPrimary, fontSize = 14.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(doc.fileName, color = RvtTextSecondary, fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (!doc.linkedLabel.isNullOrBlank()) Text("Lié : ${doc.linkedLabel}", color = RvtGold, fontSize = 11.5.sp)
                            if (!doc.expiresAt.isNullOrBlank()) {
                                Text("Expiration : ${doc.expiresAt}", color = RvtWarning, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching { api.setDocumentTrashed(doc.id, !doc.isTrashed) }
                                                .onSuccess {
                                                    onMessage(if (doc.isTrashed) "Document restauré." else "Déplacé en corbeille.")
                                                    load()
                                                }
                                                .onFailure { onError(it) }
                                        }
                                    },
                                    shape = RoundedCornerShape(10.dp),
                                    border = BorderStroke(1.dp, RvtBorder),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                                ) { Text(if (doc.isTrashed) "Restaurer" else "Corbeille", color = RvtAccentText, fontSize = 11.5.sp) }
                                if (doc.isTrashed) {
                                    TextButton(onClick = { deleteTarget = doc }) { Text("Supprimer", color = RvtDanger, fontSize = 11.5.sp) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    deleteTarget?.let { doc ->
        ConfirmDeleteDialog("Suppression définitive ?", "« ${doc.title} » sera effacé définitivement.", busy, {
            busy = true
            scope.launch {
                runCatching { api.deleteDocumentPermanently(doc.id) }
                    .onSuccess { deleteTarget = null; onMessage("Document supprimé."); load() }
                    .onFailure { onError(it) }
                busy = false
            }
        }, { deleteTarget = null })
    }
}
