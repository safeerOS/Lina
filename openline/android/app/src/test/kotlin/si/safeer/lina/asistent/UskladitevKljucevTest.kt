package si.safeer.lina.asistent

import android.content.Context
import android.content.SharedPreferences
import org.junit.Test
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.KljuciMozganov
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class UskladitevKljucevTest {
    private val zetonA = "1//0gTESTzeton-prijava-A-0123456789"
    private val zetonB = "1//0gTESTzeton-prijava-B-0123456789"

    @Test
    fun `zamenjava prijave Vertex na disku nikoli ne pusti novega zetona s starim projektom`() {
        // CodeRabbit (razsodba 3): zeton (Keystore) in projekt (SharedPreferences) sta locena zapisa; padec procesa med njima ne sme
        // pustiti »zeton B + projekt A«, ki ga sloti().preberi sestavi v veljavno prijavo in uskladitev objavi na vse naprave
        var zeton: String? = zetonA
        var projekt: String? = "projekt-a"
        val posnetki = ArrayList<Pair<String?, String?>>()
        val vertex = object : ShranjevalnikKljuca {
            override fun preberi(): KljucGemini? = zeton?.let { KljucGemini(it) }
            override fun shrani(k: KljucGemini) { zeton = k.izpostavi(); posnetki += zeton to projekt }
            override fun izbrisi() { zeton = null; posnetki += zeton to projekt }
        }
        // SharedPreferences: apply() zapise celoten posnetek urejanja na disk
        var caka: String? = null
        val urejanje = mock(SharedPreferences.Editor::class.java)
        `when`(urejanje.remove(anyString())).thenAnswer { caka = null; urejanje }
        `when`(urejanje.putString(anyString(), anyString())).thenAnswer { caka = it.getArgument(1); urejanje }
        doAnswer { projekt = caka; posnetki += zeton to projekt; null }.`when`(urejanje).apply()
        val prefs = mock(SharedPreferences::class.java)
        `when`(prefs.edit()).thenReturn(urejanje)
        val ctx = mock(Context::class.java)
        `when`(ctx.applicationContext).thenReturn(ctx)
        `when`(ctx.getSharedPreferences(anyString(), anyInt())).thenReturn(prefs)
        SkupniKljuci.shrambaZaPonudnikaTest = { p -> if (p == Ponudnik.VERTEX) vertex else error("samo mesto Vertex") }
        try {
            UskladitevKljucev.sloti(ctx).zapisi("vertex", KljuciMozganov.sestaviVertex("projekt-b", zetonB)!!)
        } finally {
            SkupniKljuci.shrambaZaPonudnikaTest = null
        }
        assertEquals(zetonB to "projekt-b", zeton to projekt, "na koncu je nova prijava")
        for (p in posnetki) {
            assertTrue(p.second == null || p == (zetonA to "projekt-a") || p == (zetonB to "projekt-b"), "vmesno stanje na disku: $p")
        }
    }
}
