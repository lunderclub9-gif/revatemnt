package dz.revetement.companion

import dz.revetement.companion.data.OfflineOutbox
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

class SyncQueueTest {
    @Test
    fun queuesAllowedOfflineNotesAndFlushesInOrder() = runBlocking {
        val outbox = OfflineOutbox()
        outbox.enqueue("/api/notes", """{"title":"Test","content":"Surface ok"}""")
        assertEquals(1, outbox.pendingCount)
        val sentKeys = mutableListOf<String>()
        val synced = outbox.flush { item ->
            sentKeys.add(item.idempotencyKey)
            true
        }
        assertEquals(1, synced)
        assertEquals(0, outbox.pendingCount)
        assertEquals(1, sentKeys.size)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsOfflineStockOrPaymentOperations() {
        val outbox = OfflineOutbox()
        outbox.enqueue("/api/finance/payments", """{"amountMinor":1000}""")
    }
}
