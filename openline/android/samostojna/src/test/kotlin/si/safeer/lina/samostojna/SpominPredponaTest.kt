package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files

/**
 * Naloga 52 (kot racunalnik 54dd8c3, iskanje-predpona.ts): priklic iz spomina najde drugo obliko besede, ko je beseda v vprasanju
 * daljsa od besede v zapisu (»zobozdravniku« proti »zobozdravnik«). Stevilke ostanejo cele. Podatki so izmisljeni.
 */
class SpominPredponaTest {
    private fun spomin() = SpominPogovorov(Files.createTempDirectory("lina-spomin-predpona").toFile().also { it.deleteOnExit() }, { 1_761_991_200_000L })

    @Test
    fun `predpona kot na racunalniku`() {
        assertEquals("zoboz", predponaIskanja("zobozdravniku"))
        assertEquals("vlak", predponaIskanja("vlak"))
        assertEquals("nečak", predponaIskanja("nečakinji"))
        assertEquals("031234567", predponaIskanja("031234567"))
        assertEquals("a1234567", predponaIskanja("a1234567"))
    }

    @Test
    fun `daljsa oblika v vprasanju najde krajso v zapisu`() {
        val s = spomin()
        s.zapisi("Jutri grem k zobozdravnik Novak ob devetih.", "Zapisala sem.")
        s.zapisi("Knjigovodja pride v sredo.", "V redu.")
        assertTrue(s.prikliči("Termin pri zobozdravniku?").contains("zobozdravnik Novak"))
        assertTrue(s.prikliči("Termin za knjigovodjo?").contains("Knjigovodja pride"))
    }

    @Test
    fun `stevilka se ne skrajsa`() {
        val s = spomin()
        s.zapisi("Moja stevilka je 031999888.", "Zapisala sem.")
        // kontrola: cela stevilka najde zapis
        assertTrue(s.prikliči("Kaj je 031999888?").contains("031999888"))
        // drugacna stevilka z istim zacetkom ne najde zapisa
        assertFalse(s.prikliči("Kaj je 031999000?").contains("031999888"))
    }
}
