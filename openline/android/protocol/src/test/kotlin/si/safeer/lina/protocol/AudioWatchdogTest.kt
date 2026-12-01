package si.safeer.lina.protocol

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AudioWatchdogTest {
    @Test
    fun `po treh napakah se zajem pocisti in se ne zaganza znova`() {
        assertEquals(AudioWatchdog.Action.RETRY, AudioWatchdog.afterFailure(1))
        assertEquals(AudioWatchdog.Action.RETRY, AudioWatchdog.afterFailure(2))
        assertEquals(AudioWatchdog.Action.STOP, AudioWatchdog.afterFailure(3))
        assertEquals(AudioWatchdog.Action.STOP, AudioWatchdog.afterFailure(4))
        assertEquals(AudioWatchdog.Action.STOP, AudioWatchdog.afterFailure(0))
        assertTrue(AudioWatchdog.releasesSession(AudioWatchdog.Action.STOP))
        assertFalse(AudioWatchdog.releasesSession(AudioWatchdog.Action.RETRY))
    }

    @Test
    fun `NALOGA-98d T5 - kratke prekinitve, locene z zdravim delovanjem, ne koncajo zvoka`() {
        val c = AudioWatchdog.FaultCounter()
        var t = 0L
        repeat(10) {
            assertEquals(AudioWatchdog.Action.RETRY, c.onFault(t), "prekinitev ${it + 1}")
            t += 1_000
            c.onOpen(t)
            t += AudioWatchdog.HEALTHY_MS
        }
    }

    @Test
    fun `NALOGA-98d T5 - brez odprte vticnice (pocasno rokovanje) cas sam ne ponastavi stevca`() {
        val c = AudioWatchdog.FaultCounter()
        assertEquals(AudioWatchdog.Action.RETRY, c.onFault(0))
        assertEquals(AudioWatchdog.Action.RETRY, c.onFault(AudioWatchdog.HEALTHY_MS + 1))
        assertEquals(AudioWatchdog.Action.STOP, c.onFault(2 * AudioWatchdog.HEALTHY_MS + 2))
        // Vticnica, ki je bila odprta manj kot HEALTHY_MS (npr. rokovanje 19 s, nato zagata 10 s), ne ponastavi.
        val d = AudioWatchdog.FaultCounter()
        d.onFault(0)
        d.onOpen(19_000)
        assertEquals(AudioWatchdog.Action.RETRY, d.onFault(19_000 + UplinkPacer.STALL_MS))
        d.onOpen(40_000)
        assertEquals(AudioWatchdog.Action.STOP, d.onFault(40_000 + UplinkPacer.STALL_MS))
    }

    @Test
    fun `NALOGA-98d T5 - zaporedne napake brez zdravega obdobja (npr zagata vsakih 11 s) se vedno ustavijo`() {
        val c = AudioWatchdog.FaultCounter()
        assertEquals(AudioWatchdog.Action.RETRY, c.onFault(0))
        assertEquals(AudioWatchdog.Action.RETRY, c.onFault(11_000))
        assertEquals(AudioWatchdog.Action.STOP, c.onFault(22_000))
        // Vticnica, odprta 1 ms manj od zdravega obdobja, ne ponastavi (slepi pregled 102a: prej brez onOpen, meja ni bila preizkusena).
        val d = AudioWatchdog.FaultCounter()
        d.onFault(0)
        d.onOpen(1_000)
        assertEquals(AudioWatchdog.Action.RETRY, d.onFault(1_000 + AudioWatchdog.HEALTHY_MS - 1))
        d.onOpen(40_000)
        assertEquals(AudioWatchdog.Action.STOP, d.onFault(40_000 + AudioWatchdog.HEALTHY_MS - 1))
        assertTrue(AudioWatchdog.HEALTHY_MS > UplinkPacer.STALL_MS + 1_000)
    }
}
