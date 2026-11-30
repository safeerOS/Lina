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
}
