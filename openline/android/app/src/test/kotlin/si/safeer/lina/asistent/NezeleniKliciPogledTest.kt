package si.safeer.lina.asistent

import android.app.Activity
import android.content.res.Resources
import android.util.DisplayMetrics
import android.widget.Button
import android.widget.LinearLayout
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.`when`
import si.safeer.lina.R
import si.safeer.lina.protocol.NezeleniKlici
import si.safeer.lina.telecom.LazniTelefon
import si.safeer.lina.telecom.NezeleniTelefon
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Kdaj Nastavitve ponudijo dostop do imenika (pravi pogled, lazni so samo gradniki). Stevilke so izmisljene. */
class NezeleniKliciPogledTest {
    private val t = LazniTelefon()
    private val zdaj = System.currentTimeMillis()
    private val okno = mock(Activity::class.java).also { a ->
        val viri = mock(Resources::class.java)
        `when`(viri.displayMetrics).thenReturn(DisplayMetrics())
        `when`(a.resources).thenReturn(viri)
        `when`(a.applicationContext).thenReturn(t.ctx)
        `when`(a.getString(anyInt())).thenAnswer { "niz ${it.getArgument<Int>(0)}" }
        `when`(a.getString(anyInt(), any())).thenAnswer { "niz ${it.getArgument<Int>(0)}" }
        `when`(a.getSharedPreferences(anyString(), anyInt())).thenAnswer { t.prefs(it.getArgument(0)) }
        `when`(a.checkSelfPermission(anyString())).thenAnswer { t.ctx.checkSelfPermission(it.getArgument(0)) }
    }

    /** Koliko gumbov za dostop do imenika pokaze pogled; [stik] = null: dovoljenja ni. */
    private fun gumbovImenika(stik: Boolean? = null): Int = t.zImenikom(stik) {
        val napisi = ArrayList<String?>()
        mockConstruction(Button::class.java) { g, _ ->
            doAnswer { napisi += it.getArgument<CharSequence?>(0)?.toString(); null }.`when`(g).setText(any<CharSequence>())
        }.use { NezeleniKliciPogled(okno, mock(LinearLayout::class.java)) }
        assertTrue("niz ${R.string.unwanted_add}" in napisi, "pogled je zgrajen: $napisi")
        napisi.count { it == "niz ${R.string.unwanted_contacts}" }
    }

    private fun spremeni(f: (NezeleniKlici) -> NezeleniKlici) = assertTrue(NezeleniTelefon.spremeni(t.ctx, f))

    @Test fun `dostop do imenika ponudi, kadar ga rabi tujina ali stevilka, ki jo je blokirala Lina`() {
        assertEquals(0, gumbovImenika(), "ni razloga za vprasanje")
        spremeni { it.blokiraj("+4300000010", true, zdaj) }
        assertEquals(0, gumbovImenika(), "rocna blokada velja tudi brez imenika")
        spremeni { it.blokirajSamodejno(listOf("+4900000010"), zdaj) }
        assertEquals(1, gumbovImenika(), "brez imenika stevilka, ki jo je blokirala Lina, zvoni")
        assertEquals(0, gumbovImenika(stik = false), "dovoljenje ze ima")
        spremeni { it.nastaviTujino(true, "", zdaj) }
        assertEquals(1, gumbovImenika())
        spremeni { it.blokiraj("+4900000010", false, zdaj) }
        assertEquals(1, gumbovImenika(), "tujina sama")
        assertEquals(0, gumbovImenika(stik = true))
        spremeni { it.nastaviTujino(false, "", zdaj + 1) }
        assertEquals(0, gumbovImenika(), "odblokirana")
    }
}
