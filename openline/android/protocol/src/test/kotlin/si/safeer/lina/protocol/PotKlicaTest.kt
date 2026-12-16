package si.safeer.lina.protocol

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** 16. 12. 2026: pot zvoka se odloci enkrat ob prevzemu; sprememba glasu racunalnika sredi klica je ne preobrne (tisina). */
class PotKlicaTest {
    @Test
    fun potOstaneDoKoncaKlica() {
        val p = PotKlica()
        assertNull(p.lokalno("k1"))
        p.zapomni("k1", lokalno = true)
        p.zapomni("k2", lokalno = false)
        assertEquals(true, p.lokalno("k1"))
        assertEquals(false, p.lokalno("k2"))
        p.pozabi("k1")
        assertNull(p.lokalno("k1"))
        assertEquals(false, p.lokalno("k2"))
    }

    @Test
    fun omejenoStevilo() {
        val p = PotKlica()
        repeat(100) { p.zapomni("k$it", lokalno = true) }
        assertNull(p.lokalno("k0"), "najstarejsi izpade")
        assertEquals(true, p.lokalno("k99"))
    }
}
