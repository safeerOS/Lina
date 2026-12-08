package si.safeer.lina.asistent

import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertSame

class PonovitevPogovoraTest {
    @Test
    fun `T11 obvestilo racunalnika po napaki ostane, odstranita se prosnja in napaka`() {
        val prosnja = false to "Kdaj je dobava?"
        val napaka = true to "Lina se ni odzvala."
        val obvestilo = true to "Naloga na računalniku je končana."
        val s = mutableListOf(true to "Pozdravljeni", prosnja, napaka, obvestilo)
        PonovitevPogovora.odstraniNeuspelo(s, prosnja, napaka)
        // staro vedenje (zadnji dve vrstici): izbrisano obvestilo, prosnja ostane in se ob ponovitvi podvoji
        assertEquals(listOf(true to "Pozdravljeni", obvestilo), s)
    }

    @Test
    fun `T11 obvestilo med prosnjo in napako ostane, starejsa enaka prosnja se ne dotakne`() {
        val starejsa = false to "ponovi"
        val prosnja = false to "ponovi"
        val obvestilo = true to "Gradnja teče."
        val napaka = true to "Lina se ni odzvala."
        val s = mutableListOf(starejsa, prosnja, obvestilo, napaka)
        PonovitevPogovora.odstraniNeuspelo(s, prosnja, napaka)
        assertEquals(2, s.size)
        assertSame(starejsa, s[0])
        assertSame(obvestilo, s[1])
    }

    // Vezava v LinaPogovorPogled: gumb pod vrstico, zapis ob napaki in odstranitev ob ponovitvi gredo skozi VrsticiPonovitve.
    @Test
    fun `T11 vezava - gumb samo pod napako neuspele prosnje, ponovitev ohrani obvestilo in se ne ponovi`() {
        val v = VrsticiPonovitve()
        val starejsaNapaka = true to "Lina se ni odzvala."
        val prosnja = false to "Kdaj je dobava?"
        val napaka = true to "Lina se ni odzvala."
        val obvestilo = true to "Naloga na računalniku je končana."
        val s = mutableListOf(starejsaNapaka, prosnja, napaka, obvestilo)
        v.zapomni(prosnja, napaka)
        kotlin.test.assertTrue(v.imaGumb(napaka, ponovitevMogoca = true))
        kotlin.test.assertFalse(v.imaGumb(starejsaNapaka, ponovitevMogoca = true), "enako besedilo, druga vrstica")
        kotlin.test.assertFalse(v.imaGumb(obvestilo, ponovitevMogoca = true), "zadnja vrstica ni napaka")
        kotlin.test.assertFalse(v.imaGumb(napaka, ponovitevMogoca = false))
        v.odstrani(s)
        assertEquals(listOf(starejsaNapaka, obvestilo), s)
        assertSame(starejsaNapaka, s[0])
        kotlin.test.assertFalse(v.imaGumb(napaka, ponovitevMogoca = true), "po ponovitvi gumba ni vec")
        v.odstrani(s)
        assertEquals(2, s.size)
    }
}
