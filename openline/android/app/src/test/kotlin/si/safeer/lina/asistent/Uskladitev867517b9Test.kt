package si.safeer.lina.asistent

import android.content.Context
import android.content.SharedPreferences
import org.junit.Test
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.KljuciMozganov
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** Zunanji pregled 867517b9, 3: prijava z racunalnika se na telefon zapise brez client_secret (telefon je javni odjemalec). */
class Uskladitev867517b9Test {
    @Test
    fun `uvoz prijave z racunalnika ne shrani client_secret`() {
        var zeton: String? = null
        val vertex = object : ShranjevalnikKljuca {
            override fun preberi(): KljucGemini? = zeton?.let { KljucGemini(it) }
            override fun shrani(k: KljucGemini) { zeton = k.izpostavi() }
            override fun izbrisi() { zeton = null }
        }
        val urejanje = mock(SharedPreferences.Editor::class.java)
        `when`(urejanje.remove(anyString())).thenReturn(urejanje)
        `when`(urejanje.putString(anyString(), anyString())).thenReturn(urejanje)
        val prefs = mock(SharedPreferences::class.java)
        `when`(prefs.edit()).thenReturn(urejanje)
        val ctx = mock(Context::class.java)
        `when`(ctx.applicationContext).thenReturn(ctx)
        `when`(ctx.getSharedPreferences(anyString(), anyInt())).thenReturn(prefs)
        val odjemalec = "123456-abcdefghijklmnop.apps.googleusercontent.com"
        val vrednost = KljuciMozganov.sestaviVertex("projekt-b", "1//0gTESTzeton-prijava-B-0123456789|$odjemalec|skrivnost-x1")!!
        SkupniKljuci.shrambaZaPonudnikaTest = { p -> if (p == Ponudnik.VERTEX) vertex else error("samo mesto Vertex") }
        try {
            UskladitevKljucev.sloti(ctx).zapisi("vertex", vrednost)
        } finally {
            SkupniKljuci.shrambaZaPonudnikaTest = null
        }
        assertEquals("1//0gTESTzeton-prijava-B-0123456789|$odjemalec", zeton)
        assertFalse(zeton!!.contains("skrivnost"))
    }
}
