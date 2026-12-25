package dz.revetement.companion.util

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import androidx.core.content.FileProvider
import dz.revetement.companion.data.InvoiceDto
import dz.revetement.companion.data.formatDzd
import dz.revetement.companion.data.invoiceStatusFr
import java.io.File
import java.io.FileOutputStream

/**
 * Lightweight native Android PDF generator using the platform PdfDocument API.
 * Requires zero external PDF libraries and works completely offline.
 */
object PdfDocumentExporter {

    private fun sharePdf(context: Context, file: File, subject: String) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "application/pdf"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, subject)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(intent, "Partager le PDF"))
    }

    fun exportAndShareInvoicePdf(context: Context, invoice: InvoiceDto) {
        val pdf = PdfDocument()
        val pageInfo = PdfDocument.PageInfo.Builder(595, 842, 1).create() // A4 portrait (72 dpi)
        val page = pdf.startPage(pageInfo)
        val canvas = page.canvas

        val bgPaint = Paint().apply { color = Color.WHITE }
        canvas.drawRect(0f, 0f, 595f, 842f, bgPaint)

        val headerPaint = Paint().apply { color = Color.rgb(74, 19, 36) } // REVÊTEMENT Burgundy
        canvas.drawRect(0f, 0f, 595f, 96f, headerPaint)

        val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = 22f
            isFakeBoldText = true
        }
        val subtitlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(240, 196, 214)
            textSize = 10f
        }
        canvas.drawText("REVÊTEMENT", 36f, 46f, titlePaint)
        canvas.drawText("PEINTURE · DÉCORATION · PROTECTION", 36f, 68f, subtitlePaint)

        val docKind = if (invoice.type == "QUOTE") "DEVIS" else "FACTURE"
        val rightTitle = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = 18f
            isFakeBoldText = true
            textAlign = Paint.Align.RIGHT
        }
        canvas.drawText(docKind, 559f, 46f, rightTitle)
        subtitlePaint.textAlign = Paint.Align.RIGHT
        canvas.drawText(invoice.number, 559f, 68f, subtitlePaint)

        val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(110, 88, 98)
            textSize = 10f
        }
        val bodyPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(26, 17, 21)
            textSize = 12f
        }
        val boldPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(26, 17, 21)
            textSize = 12.5f
            isFakeBoldText = true
        }

        var y = 140f
        canvas.drawText("CLIENT", 36f, y, labelPaint)
        canvas.drawText("STATUT", 360f, y, labelPaint)
        y += 18f
        canvas.drawText(invoice.customerName, 36f, y, boldPaint)
        canvas.drawText(invoiceStatusFr(invoice.status), 360f, y, boldPaint)

        y += 28f
        canvas.drawText("DATE D’ÉMISSION", 36f, y, labelPaint)
        canvas.drawText("ÉCHÉANCE", 210f, y, labelPaint)
        if (!invoice.projectName.isNullOrBlank()) {
            canvas.drawText("CHANTIER", 360f, y, labelPaint)
        }
        y += 18f
        canvas.drawText(invoice.issueDate, 36f, y, bodyPaint)
        canvas.drawText(invoice.dueDate, 210f, y, bodyPaint)
        if (!invoice.projectName.isNullOrBlank()) {
            canvas.drawText(invoice.projectName.take(30), 360f, y, bodyPaint)
        }

        y += 38f
        val boxPaint = Paint().apply { color = Color.rgb(248, 243, 246) }
        canvas.drawRect(36f, y, 559f, y + 116f, boxPaint)

        val valRight = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(26, 17, 21)
            textSize = 12.5f
            textAlign = Paint.Align.RIGHT
        }
        val totalRight = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(122, 22, 43)
            textSize = 15f
            isFakeBoldText = true
            textAlign = Paint.Align.RIGHT
        }

        val remaining = (invoice.totalTtcMinor - invoice.paidMinor).coerceAtLeast(0L)
        y += 28f
        canvas.drawText("Total HT", 54f, y, bodyPaint)
        canvas.drawText(formatDzd(invoice.totalHtMinor), 541f, y, valRight)
        y += 24f
        canvas.drawText("TVA", 54f, y, bodyPaint)
        canvas.drawText(formatDzd(invoice.totalTvaMinor), 541f, y, valRight)
        y += 28f
        canvas.drawText("TOTAL TTC", 54f, y, boldPaint)
        canvas.drawText(formatDzd(invoice.totalTtcMinor), 541f, y, totalRight)
        y += 24f
        canvas.drawText("Montant payé : ${formatDzd(invoice.paidMinor)} · Reste dû : ${formatDzd(remaining)}", 54f, y, labelPaint)

        val footerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(120, 102, 112)
            textSize = 9.5f
            textAlign = Paint.Align.CENTER
        }
        canvas.drawText(
            "Document récapitulatif généré par REVÊTEMENT ERP Companion — vérifiez les mentions légales avant émission officielle.",
            297.5f,
            806f,
            footerPaint
        )

        pdf.finishPage(page)

        val outDir = File(context.cacheDir, "pdfs").apply { mkdirs() }
        val safeName = invoice.number.replace(Regex("[^A-Za-z0-9_-]"), "_")
        val file = File(outDir, "revetement-$safeName.pdf")
        FileOutputStream(file).use { pdf.writeTo(it) }
        pdf.close()

        sharePdf(context, file, "$docKind ${invoice.number}")
    }
}
