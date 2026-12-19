package si.safeer.lina.asistent

import android.content.Context
import android.content.SharedPreferences
import org.junit.Test
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Pregled 867517b9, 5: zacetek prijave v sifrirani shrambi; potekel se pobrise, tuj povratek (napacen state) ga ne pobrise. */
class GoogleShrambaTest {
    @Test
    fun `zacetek prijave potece in se pobrise`() {
        var zapis: String? = null
        val shramba = object : ShranjevalnikKljuca {
            override fun preberi(): KljucGemini? = zapis?.let { KljucGemini(it) }
            override fun shrani(k: KljucGemini) { zapis = k.izpostavi() }
            override fun izbrisi() { zapis = null }
        }
        val prefs = mock(SharedPreferences::class.java)
        val ctx = mock(Context::class.java)
        `when`(ctx.getSharedPreferences(anyString(), anyInt())).thenReturn(prefs)
        val g = GoogleShramba(ctx, shramba)
        g.shraniZacetek("preverjalnik-1", "stanje-1", 1_000L)
        assertEquals("preverjalnik-1" to "stanje-1", g.preberiZacetek(999L))
        assertEquals("preverjalnik-1" to "stanje-1", g.preberiZacetek(999L), "branje ne pobrise")
        assertNull(g.preberiZacetek(1_000L))
        assertNull(zapis, "potekel zacetek je pobrisan")
        g.shraniZacetek("p2", "s2", 5_000L)
        g.pozabiZacetek()
        assertNull(zapis)
    }
}
