package si.safeer.lina.asistent

import android.app.Activity
import android.content.res.Configuration
import android.content.res.Resources
import android.os.Handler
import android.text.Editable
import android.util.DisplayMetrics
import android.view.View
import android.view.ViewTreeObserver
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.MockedConstruction
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import si.safeer.lina.R
import si.safeer.lina.podpis.IzidSvetovalca
import si.safeer.lina.podpis.OddanoVprasanje
import si.safeer.lina.podpis.SvetovalecVTeku
import si.safeer.lina.samostojna.Asistent
import si.safeer.lina.samostojna.LokalniMotorOdjemalec
import si.safeer.lina.samostojna.PogovorShramba
import si.safeer.lina.samostojna.PomnilniskiShranjevalnik
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.PonudnikOdjemalec
import si.safeer.lina.samostojna.Rezultat
import si.safeer.lina.samostojna.SamodejniOdgovor.Odlocitev
import si.safeer.lina.samostojna.Shramba
import si.safeer.lina.samostojna.SpletnaOrodja
import si.safeer.lina.samostojna.Sporocilo
import si.safeer.lina.samostojna.ZgodovinaSeje
import si.safeer.lina.telecom.LazniTelefon
import java.time.LocalDate
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ExecutorService
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Vprasanje svetovalcu v pravem Pogovoru: prava pogled in Asistent, lazni so gradniki, ura glavne niti in racunalnik. */
class PogovorSvetovalecTest {
    private val t = LazniTelefon()
    private val glavnaNit = LinkedBlockingQueue<Runnable>()
    private val odprto = ArrayList<MockedConstruction<*>>()
    private class VPomnilniku : Shramba {
        private var v: String? = null
        override fun preberi() = v
        override fun shrani(vsebina: String) { v = vsebina }
    }
    private val trajen = PogovorShramba(VPomnilniku())

    // racunalnik: vsako vprasanje caka na [odgovori]
    private inner class Vprasanje(val v: OddanoVprasanje, val besedilo: String?, val ustavljeno: () -> Boolean) { val izid = CompletableFuture<IzidSvetovalca>() }
    private val racunalnik = LinkedBlockingQueue<Vprasanje>()
    private val disk = object : SvetovalecVTeku.Zapis {
        @Volatile var vsebina: String? = null
        override fun preberi() = vsebina
        override fun shrani(zapis: String) { vsebina = zapis }
        override fun izbrisi() { vsebina = null }
    }
    private fun nastavi(cilj: Any, polje: String, vrednost: Any?) = (cilj as? Class<*> ?: cilj.javaClass).getDeclaredField(polje).apply { isAccessible = true }.set(cilj, vrednost)
    private fun nov() = nastavi(SvetovalecSkupni, "vTeku", SvetovalecVTeku(disk, System::currentTimeMillis, { v, b, u -> Vprasanje(v, b, u).also { racunalnik += it }.izid.get(20, TimeUnit.SECONDS) }))
    private fun vprasanje() = assertNotNull(racunalnik.poll(10, TimeUnit.SECONDS), "racunalnik je dobil vprasanje")

    @Before fun pripravi() {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.GEMINI
        SkupniKljuci.shrambaZaPonudnikaTest = { PomnilniskiShranjevalnik() }
        SkupniKljuci.shrambaAsistentkeTest = PomnilniskiShranjevalnik()
        `when`(t.ctx.filesDir).thenReturn(java.nio.file.Files.createTempDirectory("lina-pogovor").toFile())
        pozabi()
        nastavi(PogovorSkupni, "primerek", trajen)
        nov()
        // naslov, kjer nihce ne poslusa
        t.prefs(PREFS_RACUNALNIKA).edit().putString("naslov", "127.0.0.1").putInt("vrata", 1).putString("odtis", "a".repeat(64)).apply()
        odprto += mockConstruction(Handler::class.java) { h, _ -> `when`(h.post(any())).thenAnswer { glavnaNit += it.getArgument<Runnable>(0); true } }
        val orodja = SpletnaOrodja(AndroidPrenos(), { null }, { null })
        odprto += mockConstruction(NastavitveKljuciPogled::class.java) { n, k -> `when`(n.orodja()).thenReturn(orodja); @Suppress("UNCHECKED_CAST") run { obSpremembi = k.arguments()[4] as () -> Unit } }
        odprto += mockConstruction(Button::class.java) { b, _ -> besedilo(b); klik(b) }
        odprto += mockConstruction(TextView::class.java) { b, _ -> besedilo(b) }
        odprto += mockConstruction(LinearLayout::class.java) { v, _ -> otroci(v) }
    }

    @After fun pospravi() {
        odprto.forEach { it.close() }
        SkupniKljuci.aktivniPonudnikTest = null
        SkupniKljuci.shrambaZaPonudnikaTest = null
        SkupniKljuci.shrambaAsistentkeTest = null
        pozabi()
    }

    /** Skupni primerki procesa: vsak preizkus zacne na praznem. */
    private fun pozabi() {
        nastavi(PogovorSkupni, "primerek", null)
        nastavi(SvetovalecSkupni, "vTeku", null)
        for (p in listOf("edini", "seja")) nastavi(SpominPogovorovPogled::class.java, p, null)
    }

    private lateinit var obSpremembi: () -> Unit
    private val kliki = HashMap<View, View.OnClickListener>()
    private fun besedilo(v: TextView) {
        var b: CharSequence = ""
        doAnswer { b = it.getArgument<CharSequence?>(0) ?: ""; null }.`when`(v).setText(any<CharSequence>())
        `when`(v.text).thenAnswer { b }
        var oznaka: Any? = null
        doAnswer { oznaka = it.getArgument(0); null }.`when`(v).setTag(any())
        `when`(v.tag).thenAnswer { oznaka }
    }
    private fun klik(v: View) { doAnswer { kliki[v] = it.getArgument(0); null }.`when`(v).setOnClickListener(any()) }
    private fun otroci(v: LinearLayout) {
        val o = ArrayList<View>()
        doAnswer { o += it.getArgument<View>(0); null }.`when`(v).addView(any())
        doAnswer { o += it.getArgument<View>(0); null }.`when`(v).addView(any(), any<android.view.ViewGroup.LayoutParams>())
        doAnswer { o.clear(); null }.`when`(v).removeAllViews()
        `when`(v.childCount).thenAnswer { o.size }
        `when`(v.getChildAt(anyInt())).thenAnswer { o.getOrNull(it.getArgument(0)) }
    }

    /** Ena aktivnost s svojim pogledom. */
    private inner class Zaslon {
        @Volatile var unicen = false
        private val pogledi = HashMap<Int, View>()
        private val a = mock(Activity::class.java)
        private val dnevnik = mock(LinearLayout::class.java).also(::otroci).also { d -> `when`(d.post(any())).thenAnswer { it.getArgument<Runnable>(0).run(); true } }
        val izrecno = CopyOnWriteArrayList<String>()
        val pogled: LinaPogovorPogled

        init {
            val opazovalec = mock(ViewTreeObserver::class.java)
            val vnos = mock(EditText::class.java)
            var besedilo = ""
            doAnswer { besedilo = it.getArgument<CharSequence>(0).toString(); null }.`when`(vnos).setText(any<CharSequence>())
            `when`(vnos.text).thenAnswer { val b = besedilo; mock(Editable::class.java) { k -> if (k.method.name == "toString") b else if (k.method.name == "length") b.length else null } }
            `when`(vnos.viewTreeObserver).thenReturn(opazovalec)
            pogledi[R.id.assistantChatInput] = vnos
            pogledi[R.id.assistantChatLog] = dnevnik
            pogledi[R.id.assistantChatSend] = mock(View::class.java).also(::klik)
            val blok = mock(View::class.java)
            `when`(blok.isShown).thenReturn(true)
            pogledi[R.id.assistantChatBlock] = blok
            for (id in listOf(R.id.assistantLocalInfo, R.id.assistantSetupHint, R.id.assistantNotesTitle, R.id.notesStorageInfo, R.id.notesStorageStatus, R.id.assistantListenStatus)) pogledi[id] = mock(TextView::class.java).also(::besedilo)
            for (id in listOf(R.id.chatChips, R.id.assistantNotesList, R.id.assistantComposerAttachments)) pogledi[id] = mock(LinearLayout::class.java)
            for (id in listOf(R.id.notesStoragePick, R.id.notesStorageDefault, R.id.assistantBackToAssistant, R.id.assistantListenToggle)) pogledi[id] = mock(Button::class.java).also(::besedilo)
            for (id in listOf(R.id.assistantListenToComputer, R.id.assistantShareSwitch)) pogledi[id] = mock(Switch::class.java)
            pogledi[R.id.chatScroll] = mock(ScrollView::class.java)
            val viri = mock(Resources::class.java)
            `when`(viri.displayMetrics).thenReturn(DisplayMetrics())
            `when`(viri.configuration).thenReturn(Configuration())
            doAnswer { k -> pogledi.getOrPut(k.getArgument(0)) { mock(View::class.java) } }.`when`(a).findViewById<View>(anyInt())
            `when`(a.resources).thenReturn(viri)
            `when`(a.applicationContext).thenReturn(t.ctx)
            `when`(a.filesDir).thenAnswer { t.ctx.filesDir }
            `when`(a.getString(anyInt())).thenAnswer { "niz ${it.getArgument<Int>(0)}" }
            `when`(a.getString(anyInt(), any())).thenAnswer { "niz ${it.getArgument<Int>(0)}: ${it.arguments.drop(1)}" }
            `when`(a.getSharedPreferences(anyString(), anyInt())).thenAnswer { t.prefs(it.getArgument(0)) }
            `when`(a.isDestroyed).thenAnswer { unicen }
            pogled = LinaPogovorPogled(a, posljiRacunalniku = { b, _ -> izrecno += "naloga: $b" })
        }

        private fun polje(ime: String) = LinaPogovorPogled::class.java.getDeclaredField(ime).apply { isAccessible = true }
        fun nastavi(ime: String, v: Any?) = polje(ime).set(pogled, v)
        fun nit(ime: String) = polje(ime).get(pogled) as ExecutorService

        fun poslji(b: String) {
            (pogledi[R.id.assistantChatInput] as EditText).setText(b)
            kliki.getValue(pogledi.getValue(R.id.assistantChatSend)).onClick(null)
        }
        fun slisi(b: String) {
            nastavi("neprekinjeno", true)
            LinaPogovorPogled::class.java.getDeclaredMethod("obdelajPrepis", String::class.java).apply { isAccessible = true }.invoke(pogled, b)
        }
        /** Neprekinjeno poslusanje: kar pogled pove, gre v lazni govor. */
        fun govori() {
            nastavi("neprekinjeno", true)
            nastavi("glas", mock(GlasOdgovorov::class.java).also { g -> doAnswer { izrecno += "glas: ${it.getArgument<String>(0)}"; null }.`when`(g).povej(anyString()) })
        }
        fun novPogovor() { LinaPogovorPogled::class.java.getDeclaredMethod("novPogovor").apply { isAccessible = true }.invoke(pogled) }
        fun mozgani(m: PonudnikOdjemalec) { nastavi("asistent", Asistent(m, "")); nastavi("asistentDan", LocalDate.now()) }

        /** Gumbi z napisom [id] pod mehurcki, po vrsti. */
        fun gumbi(id: Int): List<View> = naZaslonu().flatMap { v -> if (v is LinearLayout) (0 until v.childCount).map { v.getChildAt(it) } else listOf(v) }.filter { it is Button && it.text == "niz $id" }
        private fun naZaslonu(): List<View> = (0 until dnevnik.childCount).map { dnevnik.getChildAt(it) }
        val mehurcki get(): List<String> = naZaslonu().filter { it is TextView && it !is Button }.map { (it as TextView).text.toString() }
        fun gumb(id: Int): View? = naZaslonu().firstOrNull { it is Button && it.text == "niz $id" }
        fun klikni(id: Int) = kliki.getValue(assertNotNull(gumb(id), "gumb $id")).onClick(null)
        fun zapri(konec: Boolean = false) { if (konec) `when`(a.isFinishing).thenReturn(true); unicen = true; pogled.zapri() }
    }

    /** Glavna nit: opravila po vrsti, dokler [pogoj] ne velja. */
    private fun pocakaj(kaj: String, pogoj: () -> Boolean) {
        val konec = System.nanoTime() + 10_000_000_000
        while (!pogoj()) {
            glavnaNit.poll(20, TimeUnit.MILLISECONDS)?.run()
            assertTrue(System.nanoTime() < konec, "ni dočakano: $kaj")
        }
    }
    private fun umiri() { while (true) (glavnaNit.poll(200, TimeUnit.MILLISECONDS) ?: return).run() }
    private val razmislja = "niz ${R.string.local_thinking}"
    private fun Zaslon.cakaj() = pocakaj("Ustavi") { gumb(R.string.advisor_stop) != null }
    private fun odgovor(b: String) = IzidSvetovalca.Odgovor(b)

    @Test fun `menjava teme med cakanjem - nov zaslon prevzame vprasanje, stari ne naredi nicesar`() {
        val star = Zaslon()
        star.poslji("Kaj je bit?")
        star.cakaj()
        val v = vprasanje()
        star.govori()
        star.zapri()

        val zaslon = Zaslon()
        zaslon.pogled.osvezi()
        zaslon.cakaj()
        assertEquals(listOf("Kaj je bit?", razmislja), zaslon.mehurcki)
        val prej = star.mehurcki
        v.izid.complete(odgovor("Enota."))
        pocakaj("odgovor") { zaslon.mehurcki.last().startsWith("Enota.") }
        umiri()
        assertEquals("Kaj je bit?", zaslon.mehurcki.first())
        assertEquals(2, zaslon.mehurcki.size)
        assertNull(zaslon.gumb(R.string.advisor_stop))
        assertTrue(racunalnik.isEmpty(), "vprasanje je slo enkrat")
        assertNull(disk.vsebina, "po prevzemu ni sledi")
        assertEquals(prej, star.mehurcki)
        assertEquals(emptyList(), star.izrecno.toList(), "uniceni zaslon ne govori in ne oddaja")
        // S1: odgovor svetovalca je v trajnem pogovoru podatek, vprasanje lastnika ne
        assertEquals(listOf("lastnik" to false, "lina" to true), trajen.vsa().map { it.vloga to it.podatek })
    }

    @Test fun `smrt procesa med cakanjem - po vrnitvi isti id brez nove oddaje`() {
        val prej = Zaslon()
        prej.slisi("Kaj je bit")
        prej.cakaj()
        val prvo = vprasanje()
        assertTrue(prvo.v.glas, "vprasanje je bilo izgovorjeno")
        assertNotNull(prvo.besedilo)
        nov() // drug proces: ostal je samo zapis na disku
        val zaslon = Zaslon()
        zaslon.pogled.osvezi()
        zaslon.cakaj()
        val drugo = vprasanje()
        assertEquals(prvo.v, drugo.v)
        assertNull(drugo.besedilo)
        drugo.izid.complete(odgovor("Enota."))
        pocakaj("odgovor") { zaslon.mehurcki.last().startsWith("Enota.") }
        prvo.izid.complete(IzidSvetovalca.Ustavljen)
    }

    @Test fun `nov pogovor med branjem cakajocega vprasanja - staro vprasanje se ne poslje znova`() {
        val prej = Zaslon()
        prej.poslji("Kaj je bit?")
        prej.cakaj()
        val prvo = vprasanje()
        nov() // drug proces: ostal je samo zapis na disku
        val zaslon = Zaslon()
        val pusti = java.util.concurrent.CountDownLatch(1)
        zaslon.nit("nit").execute { pusti.await(10, TimeUnit.SECONDS) }
        zaslon.pogled.osvezi() // prevzem caka v vrsti
        // branje je koncano, izid pa je se v vrsti glavne niti
        pusti.countDown()
        zaslon.nit("nit").submit {}.get(10, TimeUnit.SECONDS)
        zaslon.novPogovor()
        umiri()
        assertEquals(emptyList(), zaslon.mehurcki)
        assertNull(racunalnik.poll(200, TimeUnit.MILLISECONDS), "staro vprasanje ni oddano znova")
        prvo.izid.complete(IzidSvetovalca.Ustavljen)
    }

    @Test fun `tipkano vprasanje ni izgovorjeno`() {
        Zaslon().poslji("Kaj je bit?")
        val v = vprasanje()
        assertFalse(v.v.glas)
        v.izid.complete(odgovor("Enota."))
    }

    @Test fun `gumb Ustavi v mehurcku takoj sprosti pogovor`() {
        val z = Zaslon()
        z.poslji("Kaj je bit?")
        z.cakaj()
        val v = vprasanje()
        z.klikni(R.string.advisor_stop)
        // racunalnik se bere: izida ni
        pocakaj("ustavljeno") { z.mehurcki.last().startsWith("niz ${R.string.advisor_stopped}") }
        assertNull(z.gumb(R.string.advisor_stop))
        assertTrue(v.ustavljeno())
        v.izid.complete(IzidSvetovalca.UstavitevNepotrjena)
        pocakaj("opozorilo") { z.mehurcki.last() == "niz ${R.string.advisor_stop_unconfirmed}" }
        z.poslji("Kaj je bajt?")
        assertEquals("Kaj je bajt?", vprasanje().also { it.izid.complete(odgovor("Osem bitov.")) }.v.vnos)
        pocakaj("naslednji odgovor") { z.mehurcki.last().startsWith("Osem bitov.") }
    }

    @Test fun `novo sporocilo v pogovoru ne vzame fokusa gumbu, na katerem je lastnik`() {
        val z = Zaslon()
        z.poslji("Kaj je bit?")
        vprasanje().izid.complete(odgovor("Enota."))
        pocakaj("odgovor") { z.gumbi(R.string.chat_copy).size == 1 }
        val prej = z.gumbi(R.string.chat_copy).single()
        `when`(prej.isFocused).thenReturn(true)
        `when`(prej.isAccessibilityFocused).thenReturn(true)
        z.pogled.obvestilo("Novo obvestilo", naGlas = false)
        val (isti, nov) = z.gumbi(R.string.chat_copy)
        assertTrue(isti !== prej, "pogovor je narisan znova")
        verify(isti).requestFocus()
        verify(isti).performAccessibilityAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
        verify(nov, never()).requestFocus()
    }

    @Test fun `sprememba nastavitev ustavi vprasanje in odgovor zavrze`() {
        val z = Zaslon()
        z.poslji("Kaj je bit?")
        z.cakaj()
        val v = vprasanje()
        obSpremembi()
        assertTrue(v.ustavljeno())
        v.izid.complete(odgovor("Enota."))
        pocakaj("brez odgovora") { z.mehurcki == listOf("Kaj je bit?") }
        umiri()
        assertEquals(listOf("Kaj je bit?"), z.mehurcki)
        assertEquals(emptyList(), trajen.vsa())
    }

    @Test fun `nov pogovor ustavi vprasanje svetovalcu, pozen odgovor vanj ne pride`() {
        // dnevna seja kot v aplikaciji: iz nje Asistent obnovi tekoci pogovor za model
        val seja = ZgodovinaSeje(VPomnilniku())
        nastavi(SpominPogovorovPogled::class.java, "seja", seja)
        fun tekoci() = seja.obnovi(LocalDate.now(), java.time.ZoneId.systemDefault()).danes
        val z = Zaslon()
        z.poslji("Kaj je zlog?")
        vprasanje().izid.complete(odgovor("Osem bitov."))
        pocakaj("prvi odgovor") { z.mehurcki.last().startsWith("Osem bitov.") }
        umiri()
        z.poslji("Kaj je bit?")
        z.cakaj()
        val v = vprasanje()
        assertTrue("Kaj je zlog?" in v.besedilo!!, "kontrola: isti pogovor ima zgodovino")
        assertTrue(tekoci().any { it.besedilo == "Kaj je zlog?" }, "kontrola: seja ima stari pogovor")
        z.novPogovor()
        assertTrue(v.ustavljeno())
        assertEquals(emptyList(), z.mehurcki)
        assertNull(disk.vsebina)
        v.izid.complete(odgovor("Enota."))
        umiri()
        assertEquals(emptyList(), z.mehurcki)
        assertEquals(emptyList(), trajen.vsa())
        pocakaj("nova seja brez starega pogovora") { tekoci().isEmpty() }
        z.poslji("Kaj je bajt?")
        val novo = vprasanje()
        assertFalse("Kaj je zlog?" in novo.besedilo!! || "Kaj je bit?" in novo.besedilo, "svetovalec starega pogovora ne dobi: ${novo.besedilo}")
        novo.izid.complete(odgovor("Osem bitov."))
        pocakaj("odgovor") { z.mehurcki.last().startsWith("Osem bitov.") }
    }

    @Test fun `agent ne caka za svetovalcem - odloci lastnik`() {
        val z = Zaslon()
        z.poslji("Kaj je bit?")
        // vprasanje agenta v vrsti, preden svetovalec sploh zacne cakati, in med cakanjem
        val odlocitve = ArrayList<Odlocitev>()
        z.pogled.odgovoriClaudeCode("naloga", "Smem?", false) { odlocitve += it }
        z.cakaj()
        val v = vprasanje()
        pocakaj("odlocitev") { odlocitve.size == 1 }
        z.pogled.odgovoriClaudeCode("naloga", "Smem?", false) { odlocitve += it }
        val zaseden = Odlocitev.VprasajLastnika("niz ${R.string.advisor_auto_busy}")
        assertEquals<List<Odlocitev>>(listOf(zaseden, zaseden), odlocitve)
        v.izid.complete(odgovor("Enota."))
        pocakaj("odgovor") { z.mehurcki.last().startsWith("Enota.") }
        umiri()
        assertEquals(2, odlocitve.size, "vsako vprasanje agenta dobi en odgovor")
    }

    @Test fun `navaden odgovor po menjavi teme ostane v pogovoru, dejanje pa se ne izvede`() {
        for ((besedilo, vPogovoru) in listOf("Enota." to "Enota.", "[[zapisek: kupi mleko]]" to "niz ${R.string.local_action_not_done}")) {
            val pusti = CompletableFuture<Unit>()
            val z = Zaslon()
            z.mozgani(object : PonudnikOdjemalec {
                override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat { pusti.get(10, TimeUnit.SECONDS); return Rezultat.Besedilo(besedilo) }
            })
            z.poslji("Vprašanje o $besedilo")
            z.govori()
            z.zapri()
            pusti.complete(Unit)
            assertTrue(z.nit("nitAsistenta").awaitTermination(10, TimeUnit.SECONDS))
            umiri()
            assertEquals(vPogovoru, trajen.vsa().last().besedilo)
            assertEquals(emptyList(), z.izrecno.toList())
        }
    }

    @Test fun `navaden odgovor je v trajnem pogovoru besedilo, na nezaupano prosnjo podatek`() {
        val z = Zaslon()
        z.mozgani(object : PonudnikOdjemalec { override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat = Rezultat.Besedilo("Enota.") })
        z.poslji("Kaj je bit?")
        pocakaj("odgovor") { trajen.vsa().size == 2 }
        umiri()
        z.pogled.posljiPoziv("Povzemi klic", "besedilo klicatelja")
        pocakaj("odgovor na klic") { trajen.vsa().size == 4 }
        assertEquals(listOf(false, true), trajen.vsa().filter { it.vloga == "lina" }.map { it.podatek })
    }

    @Test fun `zaprt zaslon sprosti niti in poznega dela ne sprejme`() {
        val z = Zaslon()
        z.pogled.osvezi()
        umiri()
        z.zapri(konec = true)
        for (n in listOf("nit", "nitAsistenta")) assertTrue(z.nit(n).awaitTermination(10, TimeUnit.SECONDS), n)
        z.pogled.osvezi() // pozen klic ne vrze izjeme
        z.pogled.odgovoriClaudeCode("naloga", "Smem?", false) { z.izrecno += "$it" }
        umiri()
        assertEquals(emptyList(), z.izrecno.toList())
    }

    @Test fun `lokalni model odgovori pred rezervo svetovalca, izbira svetovalec prvi pa velja`() {
        t.prefs(PREFS_LOKALNI).edit().putBoolean("samodejni_preklop", true).apply()
        mockConstruction(LokalniMotorOdjemalec::class.java) { m, _ -> `when`(m.poslji(any() ?: emptyList(), any() ?: "")).thenReturn(Rezultat.Besedilo("Lokalno.")) }.use {
            val z = Zaslon()
            z.poslji("Kaj je bit?")
            pocakaj("lokalni odgovor") { z.mehurcki.last().startsWith("Lokalno.") }
            assertTrue(racunalnik.isEmpty(), "vprasanje ne gre v oblak")
            AsistentkaShramba(t.ctx).nastaviSvetovalcaPrvega(true)
            z.poslji("Kaj je bajt?")
            vprasanje().izid.complete(odgovor("Osem bitov."))
            pocakaj("svetovalec") { z.mehurcki.last().startsWith("Osem bitov.") }
        }
    }

    @Test fun `kartica svetovalca je v Nastavitvah pod Mozgani`() {
        val kartica = mock(View::class.java)
        val a = mock(Activity::class.java)
        val plosca = mock(LinearLayout::class.java)
        val prazen = mock(View::class.java)
        val viri = mock(Resources::class.java)
        `when`(viri.displayMetrics).thenReturn(DisplayMetrics())
        `when`(a.resources).thenReturn(viri)
        `when`(a.getString(anyInt())).thenReturn("x")
        `when`(a.applicationContext).thenReturn(t.ctx)
        `when`(a.getSharedPreferences(anyString(), anyInt())).thenAnswer { t.prefs(it.getArgument(0)) }
        `when`(plosca.childCount).thenReturn(4)
        `when`(plosca.rootView).thenReturn(prazen)
        `when`(viri.configuration).thenReturn(Configuration())
        val otroci = List(4) { mock(View::class.java) }
        `when`(plosca.getChildAt(anyInt())).thenAnswer { otroci[it.getArgument(0)] }
        doAnswer { k ->
            when (k.getArgument<Int>(0)) {
                R.id.tabSettings, R.id.assistantSetupPanel -> plosca
                R.id.assistantGoogleBlock -> otroci[0]
                R.id.assistantToolsTitle -> otroci[2]
                R.id.assistantKeyForget -> otroci[3]
                else -> prazen
            }
        }.`when`(a).findViewById<View>(anyInt())
        val drugi = listOf(DovoljenjaPogled::class.java, NezeleniKliciPogled::class.java, DokumentiPogled::class.java, PosodobitevPogled::class.java)
        mockStatic(Class.forName("si.safeer.lina.asistent.SvetovalecTelefonKt")).use { s ->
            s.`when`<View> { karticaSvetovalca(a) }.thenReturn(kartica)
            mockConstruction(LokalniGgufPogled::class.java) { _, k -> plosceMozganov += k.arguments()[1] as LinearLayout }.use {
                val zaprti = drugi.map { mockConstruction(it) }
                try { NastavitveMeni(a, {}, {}, {}, { izmerjeno++ }).odpri(NastavitveMeni.Podmeni.MOZGANI) } finally { zaprti.forEach { it.close() } }
            }
        }
        verify(plosceMozganov.single()).addView(kartica)
        assertEquals(1, izmerjeno, "odprti Mozgani izmerijo prijavo in glas za klice")
    }
    private var izmerjeno = 0
    private val plosceMozganov = ArrayList<LinearLayout>()

    @Test fun `stikali svetovalca se shranita vsako zase`() {
        val a = mock(Activity::class.java)
        val viri = mock(Resources::class.java)
        `when`(viri.displayMetrics).thenReturn(DisplayMetrics())
        `when`(a.resources).thenReturn(viri)
        `when`(a.getSharedPreferences(anyString(), anyInt())).thenAnswer { t.prefs(it.getArgument(0)) }
        val gumb = mock(android.widget.CheckBox::class.java)
        val stikala = LinkedHashMap<Int, android.widget.CompoundButton.OnCheckedChangeListener>()
        mockConstruction(android.widget.CheckBox::class.java) { c, _ ->
            var niz = 0
            doAnswer { niz = it.getArgument(0); null }.`when`(c).setText(anyInt())
            doAnswer { stikala[niz] = it.getArgument(0); null }.`when`(c).setOnCheckedChangeListener(any())
        }.use { karticaSvetovalca(a) }
        fun stanje() = AsistentkaShramba(t.ctx).let { it.svetovalecRezerva() to it.svetovalecPrvi() }
        assertEquals(true to false, stanje())
        stikala.getValue(R.string.advisor_first).onCheckedChanged(gumb, true)
        assertEquals(true to true, stanje())
        stikala.getValue(R.string.advisor_fallback).onCheckedChanged(gumb, false)
        assertEquals(false to true, stanje())
        stikala.getValue(R.string.advisor_first).onCheckedChanged(gumb, false)
        assertEquals(false to false, stanje())
    }

    private companion object {
        const val PREFS_RACUNALNIKA = "lina_asistent"
        const val PREFS_LOKALNI = "lina_offline_gguf"
    }
}
