package si.safeer.lina.asistent

import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.assertFalse
import org.mockito.Mockito.mock
import android.content.Context
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.telecom.SamostojnaPripravljenost
import si.safeer.lina.telecom.LokalniPrehodUpravljalnik
import si.safeer.lina.samostojna.ShranjevalnikKljuca

class KljuciTest {
    class LaznaShramba : ShranjevalnikKljuca {
        var kljuc: KljucGemini? = null
        override fun preberi(): KljucGemini? = kljuc
        override fun shrani(k: KljucGemini) { kljuc = k }
        override fun izbrisi() { kljuc = null }
    }

    @Test
    fun testEnaNastavitevKljucaHkratiPripraviObePoti() {
        // NALOGA-95: locena shramba na ponudnika (tajnica gleda kljuc Gemini ali prijavo Vertex, ne enega skupnega mesta)
        val shrambe = mutableMapOf<Ponudnik, LaznaShramba>()
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.GEMINI
        SkupniKljuci.shrambaZaPonudnikaTest = { p -> shrambe.getOrPut(p) { LaznaShramba() } }

        val context = mock(Context::class.java)

        // Na zacetku ni kljuca
        assertFalse(SamostojnaPripravljenost.imaNastavljenKljuc(context), "Tajnici manjka kljuc")
        var asistentKljuc = SkupniKljuci.preberiKljucAktivnegaPonudnika(context)
        assertEquals(null, asistentKljuc, "Asistentki manjka kljuc")

        // Uporabnik vnese kljuc na enem mestu (v Nastavitvah)
        val testniKljuc = KljucGemini("AIzaSkrivnost12345678901234567890123456")
        SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.GEMINI).shrani(testniKljuc)

        // Obe poti (asistentka in tajnica) sta hkrati pripravljeni
        assertTrue(SamostojnaPripravljenost.imaNastavljenKljuc(context), "Tajnica ima kljuc")
        asistentKljuc = SkupniKljuci.preberiKljucAktivnegaPonudnika(context)
        assertEquals("AIzaSkrivnost12345678901234567890123456", asistentKljuc?.izpostavi(), "Asistentka ima isti kljuc")

        // Pocisti
        SkupniKljuci.aktivniPonudnikTest = null
        SkupniKljuci.shrambaZaPonudnikaTest = null
    }

    @Test
    fun `brez razpoznave govora v telefonu za klic zadostuje kljuc OpenAI, kljuc Claude ali OpenRouter ne`() {
        // lastnik 8. 12. 2026: »ce ima uporabnik vnesen drugi api lahko uporabi model drugega api«; prej je bil to vedno false
        val shrambe = mutableMapOf<Ponudnik, LaznaShramba>()
        SkupniKljuci.shrambaZaPonudnikaTest = { p -> shrambe.getOrPut(p) { LaznaShramba() } }
        try {
            val context = mock(Context::class.java)
            SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.CLAUDE).shrani(KljucGemini("sk-ant-test"))
            SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.OPENROUTER).shrani(KljucGemini("sk-or-test"))
            assertFalse(SamostojnaPripravljenost.imaNastavljenKljuc(context))
            SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.OPENAI).shrani(KljucGemini("sk-test-openai"))
            assertTrue(SamostojnaPripravljenost.imaNastavljenKljuc(context))
            assertTrue(SamostojnaPripravljenost.imaKljucOpenAi(context))
            assertFalse(SamostojnaPripravljenost.imaKljucGemini(context), "Gemini ostane brez kljuca: klic gre na OpenAI")
        } finally {
            SkupniKljuci.shrambaZaPonudnikaTest = null
        }
    }
}
