package si.safeer.lina.asistent

import android.app.Activity
import android.app.role.RoleManager
import android.content.res.Configuration
import android.content.res.Resources
import android.os.Handler
import android.telecom.TelecomManager
import android.util.DisplayMetrics
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.MockedConstruction
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.withSettings
import org.mockito.Mockito.`when`
import org.mockito.invocation.InvocationOnMock
import org.mockito.stubbing.Answer
import si.safeer.lina.R
import si.safeer.lina.protocol.ZdravjeTajnice.Google
import si.safeer.lina.protocol.ZdravjeTajnice.Kljuc
import si.safeer.lina.protocol.ZdravjeTajnice.Pot
import si.safeer.lina.samostojna.IzlocitveKljucev
import si.safeer.lina.samostojna.OdgovorHttp
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.Prenos
import si.safeer.lina.samostojna.UsmerjanjeObrata
import si.safeer.lina.shell.Dostopi
import si.safeer.lina.shell.OdgovorGoogla
import si.safeer.lina.shell.ShellClient
import si.safeer.lina.shell.TajnicaZdravje
import si.safeer.lina.telecom.BesedilnaPot
import si.safeer.lina.telecom.LazniTelefon
import si.safeer.lina.telecom.praviNizi
import java.io.File
import java.util.IdentityHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Gradniki brez Androida si zapomnijo, kar jim pogled nastavi: setX(v) -> getX(), dodani otroci po vrsti. */
private class Gradniki : Answer<Any?> {
    private val vse = IdentityHashMap<Any, HashMap<String, Any?>>()
    private fun lastnosti(o: Any) = synchronized(vse) { vse.getOrPut(o) { HashMap() } }
    @Suppress("UNCHECKED_CAST") private fun otroci(o: Any) = lastnosti(o).getOrPut("otroci") { ArrayList<View>() } as ArrayList<View>
    fun kliki(v: View) = lastnosti(v).getValue("OnClickListener") as View.OnClickListener
    fun preklopi(v: Switch, vklop: Boolean) = (lastnosti(v).getValue("OnCheckedChangeListener") as android.widget.CompoundButton.OnCheckedChangeListener).onCheckedChanged(v, vklop)
    override fun answer(k: InvocationOnMock): Any? {
        val ime = k.method.name; val o = k.mock
        when {
            ime == "addView" -> otroci(o) += k.getArgument<View>(0)
            ime == "getChildCount" -> return otroci(o).size
            ime == "getChildAt" -> return otroci(o)[k.getArgument(0)]
            ime.startsWith("set") && k.arguments.size == 1 -> lastnosti(o)[ime.drop(3)] = k.arguments[0]
            ime.startsWith("get") && k.arguments.isEmpty() && ime.drop(3) in lastnosti(o) -> return lastnosti(o)[ime.drop(3)]
            ime.startsWith("is") && k.arguments.isEmpty() && ime.drop(2) in lastnosti(o) -> return lastnosti(o)[ime.drop(2)]
        }
        return RETURNS_DEFAULTS.answer(k)
    }
}

/**
 * Lastnik 28. 12. 2026: »Prijava google ni delovala, lina v mozganih to ni javila«. »Mozgani in kljuci« kazejo izmerjeno stanje prijave in glas
 * za klice pri vsakem izbranem ponudniku, z gumbom za novo prijavo.
 */
class MozganiInKljuci2812Test {
    @Test fun `prijava, ki ne dela, je povedana pri vsakem ponudniku, pripravljen je samo dostop, ki dela`() {
        val da = listOf(false, true)
        for (ima in da) for (vertex in da) for (zavrnjen in da) for (brezGlasu in da) for (g in Google.entries + null) for (k in if (vertex) listOf(null) else Kljuc.entries + null) {
            val p = prikazMozganov(ima, vertex, zavrnjen, g, brezGlasu, k)
            val opis = "ima=$ima vertex=$vertex zavrnjen=$zavrnjen brezGlasu=$brezGlasu google=$g zaKlic=$k: $p"
            val opozorilo = mapOf(
                Google.ZAVRNJENO to R.string.brains_google_bad, Google.NEZNANO to R.string.brains_google_unknown, Google.KLIC_ZAVRNJEN to R.string.brains_google_call,
            )[g]
            val klicNe = mapOf(Kljuc.IZLOCEN to R.string.assistant_provider_call_failed_fmt, Kljuc.NEPREPOZNAN to R.string.assistant_provider_key_unknown_fmt)[k]
            if (opozorilo != null) {
                assertTrue(p.googleBlok, opis)
                if (ima || !vertex) assertTrue(opozorilo in listOf(p.stanje, p.googleInfo), opis)
            } else {
                assertEquals(brezGlasu || (vertex && !ima), p.googleBlok, opis)
                assertEquals(R.string.local_google_info, p.googleInfo, opis)
            }
            val dela = ima && !zavrnjen && !(vertex && (opozorilo != null || g == null)) && klicNe == null
            assertEquals(dela, p.stanje == R.string.assistant_provider_ready_fmt, opis)
            if (ima && !zavrnjen && klicNe != null) assertEquals(klicNe, p.stanje, opis)
            if (ima && vertex && g == null) assertEquals(R.string.tool_checking, p.stanje, "med meritvijo Google ni »pripravljen«: $opis")
            assertEquals(!vertex && (!ima || zavrnjen || klicNe != null), p.kljucBlok, opis)
        }
    }

    private val t = LazniTelefon()
    private val glavnaNit = LinkedBlockingQueue<Runnable>()
    private val nit = Executors.newSingleThreadExecutor()
    private val gradniki = Gradniki()
    private val odprto = ArrayList<MockedConstruction<*>>()
    private val pogledi = HashMap<Int, View>()
    private val a = mock(Activity::class.java)
    private lateinit var d: Dostopi
    /** false = tablica brez telefonije. */
    @Volatile private var telefon = true
    @Volatile private var zapira = false

    private fun <V : View> gradnik(c: Class<V>, id: Int) = mock(c, gradniki).also { pogledi[id] = it }

    @Before fun pripravi() {
        d = Dostopi(t)
        for (id in listOf(R.id.assistantToolsList, R.id.assistantProviderRow)) gradnik(LinearLayout::class.java, id)
        for (id in listOf(R.id.assistantKeySave, R.id.assistantKeyForget, R.id.assistantGoogleSignIn)) gradnik(Button::class.java, id)
        for (id in listOf(R.id.assistantProviderStatus, R.id.assistantKeyProviderInfo, R.id.assistantCallsStatus, R.id.assistantGoogleInfo)) gradnik(TextView::class.java, id)
        for (id in listOf(R.id.assistantKeyBlock, R.id.assistantGoogleBlock, R.id.assistantCallsOthersNote)) gradnik(View::class.java, id)
        gradnik(Switch::class.java, R.id.assistantCallsOthers)
        gradnik(EditText::class.java, R.id.assistantKeyInput)
        val starsi = mock(LinearLayout::class.java)
        pogledi[R.id.assistantToolsTitle] = mock(View::class.java).also { `when`(it.parent).thenReturn(starsi) }
        val viri = mock(Resources::class.java)
        `when`(viri.displayMetrics).thenReturn(DisplayMetrics())
        `when`(viri.configuration).thenReturn(Configuration())
        val vloge = mock(RoleManager::class.java)
        `when`(vloge.isRoleAvailable(anyString())).thenAnswer { telefon }
        praviNizi(a)
        `when`(a.resources).thenReturn(viri)
        `when`(a.applicationContext).thenReturn(t.ctx)
        `when`(a.isFinishing).thenAnswer { zapira }
        `when`(a.getSharedPreferences(anyString(), anyInt())).thenAnswer { t.prefs(it.getArgument(0)) }
        `when`(a.getSystemService(RoleManager::class.java)).thenReturn(vloge)
        `when`(a.getSystemService(TelecomManager::class.java)).thenAnswer { t.ctx.getSystemService(TelecomManager::class.java) }
        doAnswer { pogledi.getValue(it.getArgument(0)) }.`when`(a).findViewById<View>(anyInt())
        for (c in listOf(Button::class.java, TextView::class.java, EditText::class.java, CheckBox::class.java, Switch::class.java, LinearLayout::class.java)) {
            odprto += mockConstruction(c, withSettings().defaultAnswer(gradniki))
        }
        for (c in listOf(ImeUporabnikaPogled::class.java, PaketDostavePogled::class.java, SpominPogovorovPogled::class.java, KljuciNaNapravahPogled::class.java)) odprto += mockConstruction(c)
    }

    @After fun pospravi() {
        d.close(); nit.shutdownNow(); odprto.forEach { it.close() }; IzlocitveKljucev.pocisti()
    }

    private fun nastavitve(prenos: Prenos = mock(Prenos::class.java)) = NastavitveKljuciPogled(a, prenos, nit, mock(Handler::class.java).also { h ->
        `when`(h.post(any())).thenAnswer { glavnaNit += it.getArgument<Runnable>(0); true }
    }) { sprememb++ }
    /** Kolikokrat se je pogovor z asistentko zacel znova. */
    private var sprememb = 0
    /** Izid meritve pride na glavno nit. */
    private fun izid() = checkNotNull(glavnaNit.poll(10, TimeUnit.SECONDS)) { "meritev nima izida" }.run()
    private fun besedilo(id: Int) = (pogledi.getValue(id) as TextView).text.toString()
    private fun viden(id: Int) = pogledi.getValue(id).visibility == View.VISIBLE
    private fun izberi(p: Ponudnik) {
        val vrstica = pogledi.getValue(R.id.assistantProviderRow) as LinearLayout
        val gumb = (0 until vrstica.childCount).map { vrstica.getChildAt(it) }.single { it.tag == p }
        (gradniki.kliki(gumb)).onClick(gumb)
    }

    @Test fun `Claude dela, prijava Google ne - Mozgani povesta oboje in ponudita novo prijavo`() {
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.CLAUDE)
        d.kljuc(Ponudnik.CLAUDE, d.drugi); d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        val n = nastavitve()
        assertFalse(viden(R.id.assistantGoogleBlock), "pred meritvijo se napaka ne trdi")
        assertEquals("Preverjam …", besedilo(R.id.assistantCallsStatus))
        n.izmeri(); izid()
        assertTrue(viden(R.id.assistantGoogleBlock))
        assertEquals("Prijava Google ne deluje. Prijavite se znova.", besedilo(R.id.assistantGoogleInfo))
        assertTrue("prijava Google ne deluje" in besedilo(R.id.assistantCallsStatus), besedilo(R.id.assistantCallsStatus))
        assertTrue("Claude" in besedilo(R.id.assistantProviderStatus), besedilo(R.id.assistantProviderStatus))
        assertFalse(viden(R.id.assistantKeyBlock))

        izberi(Ponudnik.VERTEX)
        assertTrue(viden(R.id.assistantGoogleBlock), "ob menjavi ponudnika razdelek ne utripne")
        assertEquals(a.getString(R.string.brains_google_bad), besedilo(R.id.assistantProviderStatus), "Google ni »pripravljen«, ce prijava ne dela")
        izid()
        izberi(Ponudnik.CLAUDE); izid()

        d.kljuc(Ponudnik.OPENAI, d.drugi); n.izmeri(); izid()
        assertEquals("Glas za klice: ključ OpenAI.", besedilo(R.id.assistantCallsStatus))
        assertTrue(viden(R.id.assistantGoogleBlock), "prijava se vedno ne dela")

        d.google = OdgovorGoogla.VELJA; n.izmeri(); izid()
        assertFalse(viden(R.id.assistantGoogleBlock))
        assertEquals("Glas za klice: prijava Google.", besedilo(R.id.assistantCallsStatus))
    }

    private fun stikalo() = pogledi.getValue(R.id.assistantCallsOthers) as Switch

    /** Kar je znano, je vidno takoj; samopreizkus razpoznave (nekaj sekund) stanje dopolni. */
    @Test fun `s kljucem Claude Lina klice sprejema z glasom telefona, dokler je stikalo vklopljeno`() {
        t.klicTece = false; d.govorTelefona()
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.CLAUDE); d.kljuc(Ponudnik.CLAUDE, d.drugi)
        val n = nastavitve()
        assertTrue(viden(R.id.assistantCallsOthers) && viden(R.id.assistantCallsOthersNote))
        assertTrue(stikalo().isChecked, "privzeto vklopljeno")
        n.izmeri(); izid()
        assertEquals(a.getString(R.string.brains_calls_speech_unknown), besedilo(R.id.assistantCallsStatus))
        izid()
        assertEquals("Glas za klice: glas telefona; odgovarja Claude.", besedilo(R.id.assistantCallsStatus))

        gradniki.preklopi(stikalo(), false); izid()
        assertEquals(a.getString(R.string.brains_calls_none), besedilo(R.id.assistantCallsStatus))
        assertFalse(BesedilnaPot.vklopljena(t.ctx))
        nastavitve()
        assertFalse(stikalo().isChecked, "izbira ostane")
        gradniki.preklopi(stikalo(), true); izid()
        assertEquals("Glas za klice: glas telefona; odgovarja Claude.", besedilo(R.id.assistantCallsStatus))
        assertEquals(1, d.preizkusov, "izid preizkusa velja naprej")
        assertEquals(0, sprememb, "pogovor z asistentko tece naprej")
    }

    @Test fun `stikala za druge ponudnike ni na tablici in na Androidu do 12`() {
        nastavitve()
        assertFalse(viden(R.id.assistantCallsOthers) || viden(R.id.assistantCallsOthersNote), "Android do 12")
        d.govorTelefona(); telefon = false
        nastavitve()
        assertFalse(viden(R.id.assistantCallsOthers) || viden(R.id.assistantCallsOthersNote), "tablica")
    }

    private fun zavrnjenKlic(pot: Pot, odtis: String) { TajnicaZdravje.poIzidu(t.ctx, pot, false, odtis); d.pocakajMeritve() }

    /** Dobroimetje pri OpenAI poide: pogovor se dela, klic ne. Po dopolnitvi uporabnik vpise ISTI kljuc. */
    @Test fun `kljuc, s katerim klic ni uspel, je povedan, isti kljuc, vpisan znova, pa je spet glas za klice`() {
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.OPENAI)
        d.kljuc(Ponudnik.OPENAI, d.drugi)
        zavrnjenKlic(Pot.KLJUC_OPENAI, UsmerjanjeObrata.odtis(d.drugi))
        nastavitve(object : Prenos {
            override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long) = OdgovorHttp(200, """{"choices":[{"message":{"content":"da"}}]}""")
        }).izmeri()
        izid()
        assertEquals(a.getString(R.string.assistant_provider_call_failed_fmt, "OpenAI"), besedilo(R.id.assistantProviderStatus))
        assertTrue(viden(R.id.assistantKeyBlock))
        assertEquals("Lina na telefonu ne more prevzeti klicev, ker ključ OpenAI ne deluje.", besedilo(R.id.assistantCallsStatus))

        val vneseno = mock(android.text.Editable::class.java)
        `when`(vneseno.toString()).thenReturn(d.drugi)
        org.mockito.Mockito.doReturn(vneseno).`when`(pogledi.getValue(R.id.assistantKeyInput) as EditText).text
        mockStatic(Toast::class.java).use { sporocila ->
            sporocila.`when`<Toast> { Toast.makeText(any(), any<CharSequence>(), anyInt()) }.thenReturn(mock(Toast::class.java))
            val shrani = pogledi.getValue(R.id.assistantKeySave)
            gradniki.kliki(shrani).onClick(shrani)
            // izidi meritve in uskladitve pridejo v poljubnem redu
            while (besedilo(R.id.assistantCallsStatus) != "Glas za klice: ključ OpenAI.") izid()
        }
        assertEquals(a.getString(R.string.assistant_provider_ready_fmt, "OpenAI"), besedilo(R.id.assistantProviderStatus))
        assertFalse(viden(R.id.assistantKeyBlock))
    }

    @Test fun `shranjen kljuc neznane oblike je povedan pri ponudniku, na tablici brez klicev pa ne`() {
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.GEMINI)
        d.kljuc(Ponudnik.GEMINI, "neznana-oblika-kljuca")
        nastavitve().izmeri(); izid()
        assertEquals(a.getString(R.string.assistant_provider_key_unknown_fmt, "Gemini"), besedilo(R.id.assistantProviderStatus))
        assertTrue(viden(R.id.assistantKeyBlock))
        telefon = false
        nastavitve().izmeri(); izid()
        assertEquals(a.getString(R.string.assistant_provider_ready_fmt, "Gemini"), besedilo(R.id.assistantProviderStatus))
        assertFalse(viden(R.id.assistantCallsStatus), "tablica klicev ne sprejema")
    }

    /** Klic izlocitev asistentke ne bere in kljuc poskusi, zato »Glas za klice: kljuc Gemini« brez pripombe obljubi prevec. */
    @Test fun `kljuc, ki ga je ponudnik zavrnil v pogovoru, za klic ni dokazan`() {
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.CLAUDE)
        for ((p, k) in listOf(Ponudnik.GEMINI to d.gemini, Ponudnik.OPENAI to d.drugi)) {
            d.izprazni(); d.kljuc(p, k)
            val n = nastavitve()
            n.izmeri(); izid()
            assertEquals("Glas za klice: ključ ${p.oznaka}.", besedilo(R.id.assistantCallsStatus))
            IzlocitveKljucev.izloci(p.id, UsmerjanjeObrata.odtis(k), 401)
            n.osvezi()
            assertEquals("Glas za klice: ključ ${p.oznaka}. V pogovoru ga je ponudnik zavrnil; ali ga sprejme za klic, pokaže šele klic.", besedilo(R.id.assistantCallsStatus))
        }
    }

    @Test fun `klic, ki ga Google zavrne ob veljavni prijavi, ne pravi, da prijava ne dela`() {
        d.prijava(); d.kljuc(Ponudnik.CLAUDE, d.drugi)
        zavrnjenKlic(Pot.VERTEX, d.odtisPrijave())
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.CLAUDE)
        nastavitve().izmeri(); izid()
        assertTrue(viden(R.id.assistantGoogleBlock))
        assertEquals(a.getString(R.string.brains_google_call), besedilo(R.id.assistantGoogleInfo))
        assertEquals("Lina na telefonu ne more prevzeti klicev, ker klic prek Googla ne deluje.", besedilo(R.id.assistantCallsStatus))
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.VERTEX)
        nastavitve().izmeri(); izid()
        assertEquals(a.getString(R.string.brains_google_call), besedilo(R.id.assistantProviderStatus))
    }

    @Test fun `kljuc, ki ga je ponudnik zavrnil, ni pripravljen in ga je mogoce takoj zamenjati`() {
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.CLAUDE)
        d.kljuc(Ponudnik.CLAUDE, d.drugi)
        IzlocitveKljucev.izloci(Ponudnik.CLAUDE.id, UsmerjanjeObrata.odtis(d.drugi), 401)
        nastavitve()
        assertEquals(a.getString(R.string.assistant_provider_rejected_fmt, Ponudnik.CLAUDE.oznaka), besedilo(R.id.assistantProviderStatus))
        assertTrue(viden(R.id.assistantKeyBlock))
    }

    @Test fun `izid starejse meritve novejsega ne prepise, zaprt zaslon ga ne dobi`() {
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.CLAUDE)
        d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        val n = nastavitve()
        n.izmeri()
        val stari = checkNotNull(glavnaNit.poll(10, TimeUnit.SECONDS))
        d.google = OdgovorGoogla.VELJA
        n.izmeri(); izid()
        stari.run()
        assertEquals("Glas za klice: prijava Google.", besedilo(R.id.assistantCallsStatus))
        d.google = OdgovorGoogla.PREKLICANA
        d.prijava("1//druga-izmisljena-prijava")
        n.izmeri()
        zapira = true
        izid()
        assertEquals("Glas za klice: prijava Google.", besedilo(R.id.assistantCallsStatus))
    }

    private fun shraniKljuc(kljuc: String) {
        val vneseno = mock(android.text.Editable::class.java)
        `when`(vneseno.toString()).thenReturn(kljuc)
        org.mockito.Mockito.doReturn(vneseno).`when`(pogledi.getValue(R.id.assistantKeyInput) as EditText).text
        val shrani = pogledi.getValue(R.id.assistantKeySave)
        mockStatic(Toast::class.java).use { s ->
            s.`when`<Toast> { Toast.makeText(any(), any<CharSequence>(), anyInt()) }.thenReturn(mock(Toast::class.java))
            gradniki.kliki(shrani).onClick(shrani)
            repeat(3) { izid() } // preizkus kljuca, meritev, uskladitev
        }
        d.pocakajMeritve()
    }

    /** Preverbe zdravja (prvi zaslon, obvestilo) stecejo sele ob klicu argumenta, na niti preizkusa: lazna lupina velja samo v njej. Vrne njihovo stevilo. */
    private fun zZdravjem(delo: (() -> Int) -> Unit) {
        val nit = TajnicaZdravje.vNiti
        val cakajo = LinkedBlockingQueue<() -> Unit>()
        val zdravje = {
            mockConstruction(ShellClient::class.java).use {
                mockConstruction(android.content.Intent::class.java, withSettings().defaultAnswer(org.mockito.Mockito.RETURNS_SELF)).use { generateSequence { cakajo.poll() }.onEach { it() }.count() }
            }
        }
        TajnicaZdravje.vNiti = { cakajo += it }
        try { delo(zdravje) } finally { d.pocakajMeritve(); zdravje(); TajnicaZdravje.vNiti = nit }
    }

    /** Vsaka meritev osvezi zeton Google (in ob spremembi preizkusi zvok): en nov kljuc jih je sprozil 3 do 4. */
    @Test fun `nov kljuc izmeri glas enkrat, dostop z druge naprave pa znova`() = zZdravjem { zdravje ->
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.CLAUDE)
        d.prijava()
        UskladitevKljucev.sprememb.incrementAndGet() // ena uskladitev je v tem zagonu ze prinesla kljuc
        var preverb = 0
        val n = nastavitve(object : Prenos {
            override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long) = OdgovorHttp(200, """{"content":[{"type":"text","text":"da"}]}""")
        })
        n.izmeri(); izid(); assertEquals(1, zdravje())
        d.obZahtevi = { preverb++ }
        shraniKljuc(d.drugi)
        assertEquals(1, preverb)
        assertEquals(0, zdravje(), "prvi zaslon ze ve")
        assertEquals("Glas za klice: prijava Google.", besedilo(R.id.assistantCallsStatus))

        // uskladitev iz ozadja (konec klica) medtem prinese kljuc OpenAI in odjavo Googla
        val sprememb = UskladitevKljucev.sprememb.get()
        preverb = 0
        val shrani = pogledi.getValue(R.id.assistantKeySave)
        mockStatic(Toast::class.java).use { s ->
            s.`when`<Toast> { Toast.makeText(any(), any<CharSequence>(), anyInt()) }.thenReturn(mock(Toast::class.java))
            gradniki.kliki(shrani).onClick(shrani)
            izid() // preizkus kljuca: meritev in uskladitev se zacneta
            val cakata = listOf(1, 2).map { checkNotNull(glavnaNit.poll(10, TimeUnit.SECONDS)) }
            UskladitevKljucev.inUporabi(t.ctx) { d.prijava(null, null); d.kljuc(Ponudnik.OPENAI, d.drugi) }
            assertEquals(sprememb + 1, UskladitevKljucev.sprememb.get())
            cakata.forEach { it.run() }
            izid()
        }
        assertEquals("Glas za klice: ključ OpenAI.", besedilo(R.id.assistantCallsStatus))
    }

    /** Brez interneta meritev traja do 20 s: pogovor (isti [nit]) in zaslon nanjo ne cakata. */
    @Test fun `meritev ne zadrzi niti pogovora`() {
        SkupniKljuci.nastaviAktivnegaPonudnika(a, Ponudnik.CLAUDE)
        d.prijava()
        val zacela = CountDownLatch(1); val spusti = CountDownLatch(1)
        d.obZahtevi = { zacela.countDown(); spusti.await(10, TimeUnit.SECONDS) }
        val n = nastavitve()
        n.izmeri()
        assertTrue(zacela.await(10, TimeUnit.SECONDS))
        try { assertEquals("pogovor", nit.submit<String> { "pogovor" }.get(2, TimeUnit.SECONDS)) } finally { spusti.countDown() }
        izid()
    }

    /** Dva poslusalca istega pogleda: velja zadnji. Od 19. 12. do 28. 12. 2026 je dotik rdece vrstice zato odprl Pripravo namesto popravka. */
    @Test fun `dotik vrstice stanja nastavi samo prvi zaslon in to enkrat`() {
        val koda = File("src/main/kotlin").walk().filter { it.extension == "kt" }.associate { it.name to it.readText() }
        assertEquals(emptyList(), koda.filterValues { Regex("""R\.id\.connectionRow\)\s*\.(setOnClickListener|apply|also|let|run)""").containsMatchIn(it) }.keys.toList())
        val zaslon = koda.getValue("DialerActivity.kt")
        assertEquals(1, Regex("""vrsticaZdravja\.setOnClickListener""").findAll(zaslon).count())
        assertTrue("vrsticaZdravja.setOnClickListener { popravekVrstice?.invoke() ?: showTab(Zavihek.TELEFON) }" in zaslon)
    }

    /** Dostop je shranjen, sprejem klicev pa se ni zagnal: »za klice nima glasu« bi poslalo po nov kljuc. */
    @Test fun `sprejem klicev, ki se ni zagnal, ima svoje besedilo in dotik ga zazene`() {
        val zaslon = File("src/main/kotlin/si/safeer/lina/DialerActivity.kt").readText()
        assertTrue("getString(if (s.seNiZagnal) R.string.lina_silent_not_running else R.string.lina_silent_no_key)" in zaslon)
        val popravek = zaslon.substringAfter("popravekVrstice = when {").substringBefore("else -> null")
        val zagon = popravek.indexOf("Vrstica.BREZ_MOZGANOV && s.seNiZagnal ->")
        assertTrue(zagon in 0 until popravek.indexOf("::odpriNastavitveKljucev"), "pred splosnim popravkom")
        assertTrue("GatewayRuntime.checkLokalniPrehod()" in popravek.substring(zagon))
    }
}
