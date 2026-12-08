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
}
