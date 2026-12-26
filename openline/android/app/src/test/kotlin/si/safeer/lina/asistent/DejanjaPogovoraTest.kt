package si.safeer.lina.asistent

import android.content.Context
import android.content.res.Resources
import android.util.DisplayMetrics
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import org.junit.Assert.assertEquals
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import si.safeer.lina.R

/** Gumbi pod mehurcki in fokus po ponovnem risanju (tipkovnica in TalkBack). */
class DejanjaPogovoraTest {
    private val prvo = false to "Kaj je bit?"
    private val drugo = true to "Razmišljam …"
    private val odgovor = true to "Enota."

    private fun mehurcek(s: Any, bralnik: Boolean = false) = mock(TextView::class.java).also { `when`(it.tag).thenReturn(s); `when`(it.isAccessibilityFocused).thenReturn(bralnik) }
    private fun gumb(napis: String, tipke: Boolean = false, bralnik: Boolean = false) = mock(Button::class.java).also {
        `when`(it.text).thenReturn(napis); `when`(it.isFocused).thenReturn(tipke); `when`(it.isAccessibilityFocused).thenReturn(bralnik)
    }
    private fun vrstica(vararg g: View) = mock(LinearLayout::class.java).also { v -> `when`(v.childCount).thenReturn(g.size); `when`(v.getChildAt(anyInt())).thenAnswer { g[it.getArgument(0)] } }

    private var pogledi: List<View> = emptyList()
    private val dnevnik = mock(LinearLayout::class.java).also { d ->
        `when`(d.childCount).thenAnswer { pogledi.size }
        `when`(d.getChildAt(anyInt())).thenAnswer { pogledi[it.getArgument(0)] }
        `when`(d.post(any())).thenAnswer { it.getArgument<Runnable>(0).run(); true }
    }
    private fun poRisanju(prej: List<View>, zdaj: List<View>) {
        pogledi = prej
        val vrni = zapomniFokus(dnevnik as ViewGroup)
        pogledi = zdaj
        vrni()
    }
    private fun prebral(v: View) = verify(v).performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)

    @Test fun `fokus ostane na istem gumbu istega sporocila, tudi ko pride novo`() {
        val drugi = gumb("Kopiraj"); val isti = gumb("Kopiraj")
        poRisanju(
            listOf(mehurcek(prvo), mehurcek(odgovor), vrstica(gumb("Kopiraj", tipke = true, bralnik = true), gumb("Ponovi"))),
            // najstarejse sporocilo je odpadlo, dodano je novo
            listOf(mehurcek(odgovor), vrstica(isti), mehurcek(drugo), vrstica(drugi)),
        )
        verify(isti).requestFocus()
        prebral(isti)
        verify(drugi, never()).requestFocus()
    }

    @Test fun `ko gumba Ustavi ali mehurcka Razmisljam ni vec, gre fokus na odgovor`() {
        for (prej in listOf(listOf(mehurcek(prvo), mehurcek(drugo), gumb("Ustavi", tipke = true, bralnik = true)), listOf(mehurcek(prvo), mehurcek(drugo, bralnik = true), gumb("Ustavi", tipke = true)))) {
            val nov = mehurcek(odgovor); val kopiraj = gumb("Kopiraj")
            poRisanju(prej, listOf(mehurcek(prvo), nov, vrstica(kopiraj)))
            prebral(nov)
            verify(kopiraj).requestFocus()
        }
    }

    @Test fun `brez fokusa v pogovoru ga risanje ne vzame polju za vnos`() {
        val nov = mehurcek(odgovor); val kopiraj = gumb("Kopiraj")
        poRisanju(listOf(mehurcek(prvo), gumb("Ustavi")), listOf(nov, vrstica(kopiraj)))
        verify(kopiraj, never()).requestFocus()
        verify(nov, never()).performAccessibilityAction(anyInt(), any())
        verify(kopiraj, never()).performAccessibilityAction(anyInt(), any())
    }

    @Test fun `dejanje je gumb, visok 48 dp, z vidnim fokusom`() {
        val mere = DisplayMetrics().apply { density = 2f }
        val viri = mock(Resources::class.java)
        `when`(viri.displayMetrics).thenReturn(mere)
        val a = mock(Context::class.java)
        `when`(a.resources).thenReturn(viri)
        var klikov = 0
        mockConstruction(Button::class.java) { b, _ -> `when`(b.setOnClickListener(any())).thenAnswer { it.getArgument<View.OnClickListener>(0).onClick(b) } }.use { gumbi ->
            gumbPogovora(a, "Ustavi") { klikov++ }
            val b = gumbi.constructed().single()
            verify(b).text = "Ustavi"
            verify(b).minHeight = 96
            verify(b).setBackgroundResource(R.drawable.bg_chat_action)
            verify(b).isFocusable = true
        }
        assertEquals(1, klikov)
        val ozadje = java.io.File("src/main/res/drawable/bg_chat_action.xml").readText()
        assertEquals("fokus ima obrobo", 1, Regex("""<item android:state_focused="true"><shape><stroke android:width="2dp"""").findAll(ozadje).count())
    }
}
