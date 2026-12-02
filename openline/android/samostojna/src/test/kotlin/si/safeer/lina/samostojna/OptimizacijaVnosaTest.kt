package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class OptimizacijaVnosaTest {
    @Test
    fun odstraniNevidneZnakeInStisnePonovljeneVrstice() {
        val surovo = "Pozdrav\u200B\r\n\r\n\r\n\r\nNapaka 502\nNapaka 502\nNapaka 502\nKončno sporočilo"
        val r = OptimizacijaVnosa.optimiziraj(surovo)
        assertFalse(r.besedilo.contains("\u200B"))
        assertFalse(r.besedilo.contains("\n\n\n"))
        assertTrue(r.besedilo.contains("ponovljena vrstica"))
        assertTrue(r.besedilo.contains("Končno sporočilo"))
        assertTrue(r.skrajsano)
    }

    @Test
    fun ohraniBlokeKodeNedotaknjene() {
        val koda = "Poglej:\n```kotlin\nval a = 1\nval a = 1\n```"
        val r = OptimizacijaVnosa.optimiziraj(koda)
        assertEquals(2, Regex("val a = 1").findAll(r.besedilo).count())
    }

    @Test
    fun priPredolgemVnosuOhraniZacetekInKonec() {
        val dolg = "ZACETEK_KLJUCNO " + "x".repeat(5_000) + " KONEC_NAPAKA_404"
        val r = OptimizacijaVnosa.optimiziraj(dolg, najvecZnakov = 1_000)
        assertTrue(r.skrajsano)
        assertTrue(r.besedilo.startsWith("ZACETEK_KLJUCNO"))
        assertTrue(r.besedilo.endsWith("KONEC_NAPAKA_404"))
        assertTrue(r.besedilo.length <= 1_100)
    }
}
