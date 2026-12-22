package si.safeer.lina

import android.net.Uri
import android.os.Bundle
import android.telecom.Call
import android.view.View
import android.view.Window
import android.widget.Button
import android.widget.GridLayout
import org.junit.After
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.doReturn
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import si.safeer.lina.protocol.TelecomPhase
import si.safeer.lina.telecom.CallRegistry
import si.safeer.lina.telecom.LazniTelefon
import si.safeer.lina.telecom.LinaCallGate
import si.safeer.lina.telecom.podrobnosti
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Pravi zaslon klica nad pravim registrom klicev; lazni so samo pogledi in Telecom. Stevilke so izmisljene. */
class ZaslonKlicaTest {
    /** Pogled, kot ga vidi uporabnik ali bralnik zaslona. */
    private class Pogled(val v: Button) {
        var besedilo = ""; var opis = ""; var vidnost = View.VISIBLE; var klik: View.OnClickListener? = null
        /** Koliko sprememb besedila bi ziva regija prebrala. */
        var sprememb = 0

        init {
            `when`(v.text).thenAnswer { besedilo }
            doAnswer { besedilo = it.getArgument<CharSequence?>(0)?.toString().orEmpty(); sprememb++; null }.`when`(v).setText(any<CharSequence>())
            doAnswer { opis = it.getArgument<CharSequence>(0).toString(); null }.`when`(v).contentDescription = any()
            doAnswer { vidnost = it.getArgument(0); null }.`when`(v).visibility = anyInt()
            doAnswer { klik = it.getArgument(0); null }.`when`(v).setOnClickListener(any())
        }
    }

    private val t = LazniTelefon()
    private val pogledi = HashMap<Int, Pogled>()
    private val klici = ArrayList<Call>()
    private val a = "+38640000001"
    private val b = "+38640000002"
    private val c = "+38640000003"
    private val zaslon: InCallActivity = Mockito.spy(InCallActivity::class.java)

    private fun pogled(id: Int) = pogledi.getOrPut(id) { Pogled(mock(Button::class.java)) }
    private val stanje get() = pogled(R.id.stateText)
    private val prikazan get() = pogled(R.id.numberText).besedilo
    /** Vrstica z gumboma Sprejmi in Zavrni. */
    private val sprejmi get() = pogled(R.id.ringingRow).vidnost == View.VISIBLE

    private fun poklici(ime: String, vararg vrste: Class<*>, arg: Any? = null) {
        InCallActivity::class.java.getDeclaredMethod(ime, *vrste).apply { isAccessible = true }.let { if (vrste.isEmpty()) it.invoke(zaslon) else it.invoke(zaslon, arg) }
    }

    private fun odpri() {
        val viri = mock(android.content.res.Resources::class.java)
        `when`(viri.displayMetrics).thenReturn(android.util.DisplayMetrics())
        val tipkovnica = mock(GridLayout::class.java)
        val okno = mock(Window::class.java)
        doReturn(viri).`when`(zaslon).resources
        doReturn(okno).`when`(zaslon).window
        doReturn(t.ctx).`when`(zaslon).applicationContext
        doAnswer { t.ctx.checkSelfPermission(it.getArgument<String>(0)) }.`when`(zaslon).checkSelfPermission(anyString())
        doAnswer { "niz ${it.getArgument<Int>(0)}" }.`when`(zaslon).getString(anyInt())
        doReturn("naslednji").`when`(zaslon).getString(anyInt(), any(), any())
        doAnswer { it.getArgument<Runnable>(0).run(); null }.`when`(zaslon).runOnUiThread(any())
        doAnswer { val id = it.getArgument<Int>(0); if (id == R.id.keypad) tipkovnica else pogled(id).v }.`when`(zaslon).findViewById<View>(anyInt())
        poklici("onCreate", Bundle::class.java)
        poklici("onStart")
    }

    /** [zasedeno]: storitev je klic zavrnila z zasedenim znakom. */
    private inner class Klic(stevilka: String, zasedeno: Boolean = false) {
        private var stanje = TelecomPhase.STATE_RINGING
        private val klic = mock(Call::class.java)
        val id: String

        init {
            val d = podrobnosti()
            val u = mock(Uri::class.java)
            `when`(u.schemeSpecificPart).thenReturn(stevilka)
            `when`(d.handle).thenReturn(u)
            `when`(d.callDirection).thenReturn(Call.Details.DIRECTION_INCOMING)
            `when`(klic.details).thenReturn(d)
            @Suppress("DEPRECATION") `when`(klic.state).thenAnswer { stanje }
            klici += klic
            id = CallRegistry.register(klic).callId
            if (zasedeno) CallRegistry.markBusyRejected(id)
            CallRegistry.notifyChanged()
        }

        fun vStanje(n: Int) = apply { stanje = n; CallRegistry.notifyChanged() }
        fun konec() { CallRegistry.remove(klic)?.let(LinaCallGate::clear) }
        fun dvigneLina() = apply {
            LinaCallGate.announce(id)
            assertTrue(LinaCallGate.beginAnswer(id) && LinaCallGate.confirmOwnedOnActive(id))
            vStanje(TelecomPhase.STATE_ACTIVE)
        }
    }

    @After fun zapri() {
        poklici("onStop")
        for (k in klici) CallRegistry.remove(k)?.let(LinaCallGate::clear)
    }

    @Test fun `klic, ki zazvoni med Lininim klicem, je na zaslonu z gumboma Sprejmi in Zavrni, rocni preklop ostane`() {
        Klic(a).dvigneLina()
        odpri()
        assertEquals(a to false, prikazan to sprejmi)
        val drugi = Klic(b)
        assertEquals(b to true, prikazan to sprejmi)
        assertEquals("niz ${R.string.incoming_call} · 2/2", stanje.besedilo)
        assertEquals("${stanje.besedilo}, $b", stanje.opis, "bralnik zaslona pove, kdo klice")

        pogled(R.id.callPicker).run { klik!!.onClick(v) }
        assertEquals(a to false, prikazan to sprejmi)
        CallRegistry.notifyChanged()
        assertEquals(a, prikazan, "uporabnik je preklopil sam")
        drugi.konec()
        assertEquals(a, prikazan)
        Klic(b, zasedeno = true)
        assertEquals(a to false, prikazan to sprejmi, "zavrnjen klic ne zvoni")
        Klic(c)
        assertEquals(c to true, prikazan to sprejmi, "nov klic se spet pokaze")
    }

    @Test fun `zaslon, odprt sele ob zvonjenju drugega klica, pokaze zvonecega`() {
        Klic(a).dvigneLina()
        Klic(b)
        odpri()
        assertEquals(b to true, prikazan to sprejmi)
    }

    @Test fun `med dvema zvonecima klicema se prikazani ne zamenja pod prstom, drugi pride za njim`() {
        val prvi = Klic(a)
        odpri()
        Klic(b)
        assertEquals(a to true, prikazan to sprejmi)
        prvi.vStanje(TelecomPhase.STATE_ACTIVE)
        assertEquals(b to true, prikazan to sprejmi)
    }

    @Test fun `ziva regija se oglasi samo ob spremembi stanja klica`() {
        val prvi = Klic(a)
        odpri()
        repeat(5) { CallRegistry.notifyChanged() }
        assertEquals(1, stanje.sprememb)
        prvi.vStanje(TelecomPhase.STATE_ACTIVE)
        assertEquals(2, stanje.sprememb)
        val postavitev = javax.xml.parsers.DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(java.io.File("src/main/res/layout/activity_in_call.xml"))
        val regije = postavitev.getElementsByTagName("*").let { n -> (0 until n.length).map { n.item(it) as org.w3c.dom.Element } }
            .filter { it.hasAttribute("android:accessibilityLiveRegion") }.map { it.getAttribute("android:id") to it.getAttribute("android:accessibilityLiveRegion") }
        assertEquals(listOf("@+id/stateText" to "polite"), regije, "stevec trajanja ni ziva regija")
    }
}
