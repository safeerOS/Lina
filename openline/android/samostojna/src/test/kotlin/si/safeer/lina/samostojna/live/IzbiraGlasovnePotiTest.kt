package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.prehod.ZvocniMost
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class IzbiraGlasovnePotiTest {
    @Test
    fun `vrstni red - Gemini, OpenAI, ponudnik brez govora, sicer Lina ne dvigne`() {
        assertEquals(GlasovnaPot.GEMINI, izberiGlasovnoPot(gemini = true, openAi = true, besedilo = true))
        assertEquals(GlasovnaPot.OPENAI, izberiGlasovnoPot(gemini = false, openAi = true, besedilo = true), "Gemini v premoru ali brez kljuca, kljuc OpenAI je")
        assertEquals(GlasovnaPot.BESEDILO, izberiGlasovnoPot(gemini = false, openAi = false, besedilo = true), "lastnik 28. 12. 2026: dela samo Claude")
        assertNull(izberiGlasovnoPot(gemini = false, openAi = false, besedilo = false))
    }

    @Test
    fun `po odpovedi gre klic samo naprej`() {
        assertEquals(GlasovnaPot.OPENAI, naslednjaGlasovnaPot(GlasovnaPot.GEMINI, openAi = true, besedilo = true))
        assertEquals(GlasovnaPot.BESEDILO, naslednjaGlasovnaPot(GlasovnaPot.GEMINI, openAi = false, besedilo = true))
        assertEquals(GlasovnaPot.BESEDILO, naslednjaGlasovnaPot(GlasovnaPot.OPENAI, openAi = true, besedilo = true))
        assertNull(naslednjaGlasovnaPot(GlasovnaPot.BESEDILO, openAi = true, besedilo = true))
        assertNull(naslednjaGlasovnaPot(GlasovnaPot.GEMINI, openAi = false, besedilo = false))
    }

    @Test
    fun `preklopni most preda klic izbrani poti`() {
        class Most(val ime: String, val dnevnik: MutableList<String>) : ZvocniMost {
            override fun vKlic(okvir: ByteArray) { dnevnik += "$ime vKlic" }
            override fun nastaviIzhod(posljiOkvir: (ByteArray) -> Unit) { dnevnik += "$ime izhod" }
            override fun pocisti() {}
            override fun konecKlica() { dnevnik += "$ime konec" }
            override fun zadrzi() { dnevnik += "$ime zadrzan" }
            override fun nadaljuj(posljiOkvir: (ByteArray) -> Unit): Boolean { dnevnik += "$ime nadaljuje"; return true }
        }
        val d = mutableListOf<String>()
        val m = PreklopniMost(Most("gemini", d))
        m.vKlic(ByteArray(2))
        m.cilj = Most("openai", d)
        m.nastaviIzhod { }; m.vKlic(ByteArray(2)); m.konecKlica()
        assertEquals(listOf("gemini vKlic", "openai izhod", "openai vKlic", "openai konec"), d)
        m.zadrzi()
        assertTrue(m.nadaljuj { })
        assertEquals(listOf("openai zadrzan", "openai nadaljuje"), d.drop(4))
    }
}
