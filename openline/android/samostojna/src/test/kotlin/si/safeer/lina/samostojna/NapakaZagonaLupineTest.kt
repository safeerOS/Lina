package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class NapakaZagonaLupineTest {
    @Test fun potekIskanjaNaslovaJeNedosegljivNeNapaka() {
        val e = InterruptedException("Timed out while trying to find a valid host address and port")
        assertTrue(NapakaZagonaLupine.jePotekIskanja(e))
        assertEquals("wireless_unreachable", NapakaZagonaLupine.oznaka(e))
    }

    @Test fun drugeNapakeOstanejoShellDidNotStart() {
        assertFalse(NapakaZagonaLupine.jePotekIskanja(IllegalStateException("Timed out")))
        assertFalse(NapakaZagonaLupine.jePotekIskanja(InterruptedException("prekinjeno")))
        assertEquals("shell_did_not_start", NapakaZagonaLupine.oznaka(RuntimeException("x")))
    }
}
