package si.safeer.lina.shell

import org.junit.After
import org.junit.Before
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.withSettings
import org.mockito.Mockito.`when`
import si.safeer.lina.asistent.GoogleShramba
import si.safeer.lina.asistent.SkupniKljuci
import si.safeer.lina.asistent.UskladitevKljucev
import si.safeer.lina.protocol.ZdravjeTajnice
import si.safeer.lina.protocol.ZdravjeTajnice.Google
import si.safeer.lina.protocol.ZdravjeTajnice.Kljuc
import si.safeer.lina.protocol.ZdravjeTajnice.Pot
import si.safeer.lina.protocol.ZdravjeTajnice.Stanje
import si.safeer.lina.protocol.ZdravjeTajnice.Vzrok
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.IzlocitveKljucev
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.OdgovorHttp
import si.safeer.lina.samostojna.PomnilniskiShranjevalnik
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.Prenos
import si.safeer.lina.samostojna.UsmerjanjeObrata
import si.safeer.lina.samostojna.live.GeminiLiveOdjemalec
import si.safeer.lina.samostojna.live.PreizkusRazpoznave
import si.safeer.lina.samostojna.live.OpenAiRealtimeOdjemalec
import si.safeer.lina.samostojna.live.odtisVertexa
import si.safeer.lina.samostojna.prehod.LokalniPrehod
import si.safeer.lina.telecom.BesedilnaPot
import si.safeer.lina.telecom.LazniTelefon
import si.safeer.lina.telecom.LokalniPrehodUpravljalnik
import si.safeer.lina.telecom.praviNizi
import si.safeer.lina.transport.GatewayRuntime
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Odgovori prijavnega streznika Google in kaj pomenijo za prijavo. */
internal enum class OdgovorGoogla(val prijava: Google, val daj: () -> OdgovorHttp) {
    VELJA(Google.VELJA, { OdgovorHttp(200, """{"access_token":"t","expires_in":3600}""") }),
    PREKLICANA(Google.ZAVRNJENO, { OdgovorHttp(400, """{"error":"invalid_grant"}""") }),
    DRUGA_400(Google.NEZNANO, { OdgovorHttp(400, """{"error":"invalid_request"}""") }),
    TUJ_ODJEMALEC(Google.NEZNANO, { OdgovorHttp(401, """{"error":"invalid_client"}""") }),
    STREZNIK(Google.NEZNANO, { OdgovorHttp(503, "") }),
    BREZ_INTERNETA(Google.NEZNANO, { throw IOException("brez interneta") }),
}

/** Lazna shramba kljucev in prijavni streznik; kljuci so izmisljeni in sestavljeni iz delov. */
internal class Dostopi(private val t: LazniTelefon) : AutoCloseable {
    private val shrambe = HashMap<Ponudnik, PomnilniskiShranjevalnik>()
    var google = OdgovorGoogla.VELJA
    /** Tece ob vsaki zahtevi prijavnemu strezniku. */
    var obZahtevi: () -> Unit = {}
    val gemini = "AIza" + "0".repeat(35)
    val drugi = "sk-" + "izmisljen-".repeat(3)
    /** Kolikokrat je telefon preizkusil razpoznavo govora. */
    var preizkusov = 0
    private val pravaPot = BesedilnaPot.run { listOf(sdk, razpoznava, glas, brezOmrezja, odgovarja) }

    init {
        SkupniKljuci.shrambaZaPonudnikaTest = { p -> synchronized(shrambe) { shrambe.getOrPut(p) { PomnilniskiShranjevalnik() } } }
        TajnicaZdravje.prenosTest = object : Prenos {
            override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp { obZahtevi(); return google.daj() }
        }
    }

    fun kljuc(p: Ponudnik, v: String?) = SkupniKljuci.shrambaZaPonudnika(t.ctx, p).let { if (v == null) it.izbrisi() else it.shrani(KljucGemini(v)) }
    fun prijava(zeton: String? = "1//izmisljena-prijava-A", projekt: String? = "projekt-a") { kljuc(Ponudnik.VERTEX, zeton); GoogleShramba(t.ctx).shraniProjekt(projekt) }
    fun odtisPrijave(projekt: String = "projekt-a") = SkupniKljuci.shrambaZaPonudnika(t.ctx, Ponudnik.VERTEX).preberi()!!.izpostavi().let { z ->
        odtisVertexa(object : GoogleZeton { override fun zeton(): String? = null; override fun odtisPrijave() = UsmerjanjeObrata.odtis(z) }, projekt)
    }
    fun izprazni() = synchronized(shrambe) { shrambe.clear() }

    /** Telefon z Androidom 14, katerega samopreizkus da tak izid. Brez tega klica razpoznave zvoka iz programa v preizkusih ni. */
    fun govorTelefona(razpoznava: PreizkusRazpoznave.Izid? = PreizkusRazpoznave.Izid.DELA, glas: Boolean = true, omrezje: Boolean = true, ponudnik: Boolean = true) {
        BesedilnaPot.sdk = 34
        BesedilnaPot.odgovarja = { ponudnik }
        BesedilnaPot.razpoznava = { preizkusov++; razpoznava }
        BesedilnaPot.glas = { glas }
        BesedilnaPot.brezOmrezja = { !omrezje }
    }

    @Suppress("UNCHECKED_CAST")
    override fun close() {
        pocakajMeritve()
        BesedilnaPot.sdk = pravaPot[0] as Int
        BesedilnaPot.razpoznava = pravaPot[1] as (android.content.Context) -> PreizkusRazpoznave.Izid?
        BesedilnaPot.glas = pravaPot[2] as (android.content.Context) -> Boolean
        BesedilnaPot.brezOmrezja = pravaPot[3] as (android.content.Context) -> Boolean
        BesedilnaPot.odgovarja = pravaPot[4] as (List<Pair<si.safeer.lina.samostojna.KandidatMozganov, si.safeer.lina.samostojna.PonudnikOdjemalec>>) -> Boolean
        SkupniKljuci.shrambaZaPonudnikaTest = null; SkupniKljuci.aktivniPonudnikTest = null; TajnicaZdravje.prenosTest = null
    }
    /** Meritve v ozadju pisejo iste shrambe: preizkus jih pocaka. */
    fun pocakajMeritve() = Thread.getAllStackTraces().keys.filter { it.name == "lina-zdravje" || it.name == "lina-glas" }.forEach { it.join(10_000) }
}

/**
 * Lastnik 28. 12. 2026: »Prijava google ni delovala, lina v mozganih to ni javila« in »ce je drugi ponudnik mozganov deloval, bi se morala Lina
 * oglasiti«. Zdravje in »Mozgani in kljuci« merijo isto kot klic: prijavo Google pri vsakem izbranem ponudniku in vse tri glasovne poti.
 */
class GlasZaKlice2812Test {
    private val t = LazniTelefon().also { praviNizi(it.ctx) }
    private val c = t.ctx
    private lateinit var d: Dostopi
    @Before fun pripravi() { d = Dostopi(t) }
    @After fun pospravi() { d.close(); IzlocitveKljucev.pocisti() }
    private fun glas() = TajnicaZdravje.glas(c)

    @Test fun `prijava Google in glas sta izmerjena pri vsakem izbranem ponudniku in odgovoru Googla`() {
        val rezerve = listOf<Pair<Pot?, () -> Unit>>(
            null to {},
            null to { d.kljuc(Ponudnik.CLAUDE, d.drugi); d.kljuc(Ponudnik.GROK, d.drugi); d.kljuc(Ponudnik.OPENROUTER, d.drugi) },
            Pot.KLJUC_GEMINI to { d.kljuc(Ponudnik.GEMINI, d.gemini) },
            Pot.KLJUC_OPENAI to { d.kljuc(Ponudnik.OPENAI, d.drugi) },
        )
        for (p in Ponudnik.entries) for (o in OdgovorGoogla.entries) for ((i, rezerva) in rezerve.withIndex()) {
            d.izprazni(); t.prefs("tajnica_zdravje").edit().clear().apply()
            SkupniKljuci.aktivniPonudnikTest = p
            d.prijava(); rezerva.second(); d.google = o
            val m = glas()
            val opis = "$p, $o, rezerva $i"
            assertEquals(o.prijava, m.google, opis)
            val pot = if (o.prijava == Google.VELJA) Pot.VERTEX else rezerva.first
            assertEquals(pot, ZdravjeTajnice.potGlasu(m), opis)
            val vzrok = if (pot != null) null else if (o.prijava == Google.ZAVRNJENO) Vzrok.PRIJAVA_GOOGLE_POTEKLA else Vzrok.MOZGANI_NEIZMERJENI
            assertEquals(vzrok, ZdravjeTajnice.vzrokGlasu(m), opis)
        }
    }

    @Test fun `brez shranjene prijave ali projekta Google ni vprasan`() {
        d.obZahtevi = { error("brez prijave ni zahteve") }
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        assertEquals(Google.NI_PRIJAVLJEN, glas().google)
        d.prijava(projekt = null)
        assertEquals(Google.NI_PRIJAVLJEN, glas().google)
        assertEquals(Vzrok.MOZGANI_NISO_NASTAVLJENI, ZdravjeTajnice.vzrokGlasu(glas()))
    }

    /** Rdece ob izpadu interneta ne utripa, nova prijava (tudi usklajena z racunalnika) pa zavrnitve stare ne podeduje. */
    @Test fun `znana zavrnitev prezivi izpad interneta, druga prijava je ne podeduje`() {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        fun meri(o: OdgovorGoogla): Google { d.google = o; return glas().google }
        d.prijava()
        assertEquals(Google.ZAVRNJENO, meri(OdgovorGoogla.PREKLICANA))
        assertEquals(Google.ZAVRNJENO, meri(OdgovorGoogla.BREZ_INTERNETA))
        d.prijava("1//izmisljena-prijava-B")
        assertEquals(Google.NEZNANO, meri(OdgovorGoogla.BREZ_INTERNETA))
        assertEquals(Google.VELJA, meri(OdgovorGoogla.VELJA))
        assertEquals(Google.NEZNANO, meri(OdgovorGoogla.BREZ_INTERNETA), "zelena zahteva svezo meritev")
    }

    @Test fun `rok prijave velja samo za prijavo, za katero ga je Google povedal, in samo do potrditve po njem`() {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.VERTEX
        d.prijava()
        TajnicaZdravje.poPrijaviGoogle(c, 3600L)
        assertTrue(glas().googleRokMs > System.currentTimeMillis())
        d.prijava("1//usklajena-z-racunalnika")
        assertEquals(0L, glas().googleRokMs, "nova prijava roka stare ne podeduje")
        TajnicaZdravje.poPrijaviGoogle(c, 3600L)
        TajnicaZdravje.poPrijaviGoogle(c, null)
        assertEquals(0L, glas().googleRokMs)
        TajnicaZdravje.poPrijaviGoogle(c, -1L)
        assertEquals(Pot.VERTEX, ZdravjeTajnice.potGlasu(glas()), "Google prijavo po roku potrdi: ni lazne rdece")
    }

    /** Kar je klic res dozivel: zavrnjen dostop ostane povedan do novega dostopa ali uspelega klica, za vsako pot posebej. */
    @Test fun `zavrnitev ob klicu velja za isti dostop, pobrise jo uspeh ali nov dostop`() {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        fun izid(pot: Pot, sprejeta: Boolean, odtis: String?) { TajnicaZdravje.poIzidu(c, pot, sprejeta, odtis); d.pocakajMeritve() }
        d.prijava()
        val prijava = d.odtisPrijave()
        izid(Pot.VERTEX, false, prijava)
        assertEquals(Google.KLIC_ZAVRNJEN, glas().google, "osvezitev zetona uspe, Live pa klica s to prijavo ne sprejme")
        d.google = OdgovorGoogla.BREZ_INTERNETA
        assertEquals(Google.KLIC_ZAVRNJEN, glas().google, "brez interneta znana zavrnitev klica ne postane neznana")
        d.google = OdgovorGoogla.PREKLICANA
        assertEquals(Google.ZAVRNJENO, glas().google, "preklicana prijava je tocnejsi vzrok")
        d.google = OdgovorGoogla.VELJA
        d.prijava(projekt = "projekt-b")
        assertEquals(Google.VELJA, glas().google)
        d.prijava()
        assertEquals(Google.KLIC_ZAVRNJEN, glas().google)
        izid(Pot.VERTEX, true, prijava)
        assertEquals(Google.VELJA, glas().google)
        for ((pot, p, k) in listOf(Triple(Pot.KLJUC_GEMINI, Ponudnik.GEMINI, d.gemini), Triple(Pot.KLJUC_OPENAI, Ponudnik.OPENAI, d.drugi))) {
            fun stanje() = glas().let { if (p == Ponudnik.GEMINI) it.kljucGemini else it.kljucOpenAi }
            assertEquals(Kljuc.NI, stanje(), "$p")
            d.kljuc(p, k)
            assertEquals(Kljuc.VELJA, stanje(), "$p")
            izid(pot, false, UsmerjanjeObrata.odtis(k))
            assertEquals(Kljuc.IZLOCEN, stanje(), "$p")
            d.kljuc(p, k.dropLast(1) + "1")
            assertEquals(Kljuc.VELJA, stanje(), "$p: nov kljuc")
            d.kljuc(p, k)
            izid(pot, true, UsmerjanjeObrata.odtis(k))
            assertEquals(Kljuc.VELJA, stanje(), "$p: klic je uspel")
        }
    }

    /** Do 0.2.64 je bila zavrnitev klica zapisana brez podatka, katere prijave: po posodobitvi ne sme ne izginiti ne ostati novi prijavi. */
    @Test fun `zavrnitev klica, zapisana pred posodobitvijo, ostane prijavi, ki je takrat veljala`() {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        fun staro() = t.prefs("tajnica_zdravje").edit().putBoolean("live_zavrnjen_vertex", true).apply()
        d.prijava(); staro()
        assertEquals(Google.KLIC_ZAVRNJEN, glas().google)
        d.prijava("1//izmisljena-prijava-B")
        assertEquals(Google.VELJA, glas().google)
        staro(); TajnicaZdravje.poPrijaviGoogle(c, null)
        assertEquals(Google.VELJA, glas().google, "nova prijava pred prvo meritvijo")
        staro(); TajnicaZdravje.poIzidu(c, Pot.VERTEX, true, d.odtisPrijave()); d.pocakajMeritve()
        assertEquals(Google.VELJA, glas().google, "uspel klic pred prvo meritvijo")
    }

    /** Dobroimetje pri OpenAI dopolnjeno, isti kljuc vpisan znova: Lina ga pri naslednjem klicu spet poskusi in ga ne kaze vec kot okvaro. */
    @Test fun `znova potrjen kljuc konca zavrnitev in premor svoje poti`() {
        val gemini = mock(GeminiLiveOdjemalec::class.java); val openai = mock(OpenAiRealtimeOdjemalec::class.java)
        `when`(openai.imaPot()).thenReturn(true)
        LokalniPrehodUpravljalnik.gemini = gemini; LokalniPrehodUpravljalnik.openai = openai
        try {
            SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
            d.kljuc(Ponudnik.GEMINI, d.gemini); d.kljuc(Ponudnik.OPENAI, d.drugi)
            TajnicaZdravje.poIzidu(c, Pot.KLJUC_GEMINI, false, UsmerjanjeObrata.odtis(d.gemini))
            TajnicaZdravje.poIzidu(c, Pot.KLJUC_OPENAI, false, UsmerjanjeObrata.odtis(d.drugi))
            d.pocakajMeritve()
            assertEquals(Kljuc.IZLOCEN to Kljuc.IZLOCEN, glas().let { it.kljucGemini to it.kljucOpenAi })
            TajnicaZdravje.poPotrjenemKljucu(c, Ponudnik.CLAUDE, d.drugi)
            TajnicaZdravje.poPotrjenemKljucu(c, Ponudnik.OPENAI, d.drugi); d.pocakajMeritve()
            assertEquals(Kljuc.IZLOCEN to Kljuc.VELJA, glas().let { it.kljucGemini to it.kljucOpenAi })
            verify(openai).koncajPremor(); verify(gemini, never()).koncajPremorKljuca()
            TajnicaZdravje.poPotrjenemKljucu(c, Ponudnik.GEMINI, d.gemini); d.pocakajMeritve()
            assertEquals(Kljuc.VELJA, glas().kljucGemini)
            verify(gemini).koncajPremorKljuca()
        } finally { LokalniPrehodUpravljalnik.gemini = null; LokalniPrehodUpravljalnik.openai = null }
    }

    /** Lastnikov primer 28. 12. 2026: prijava Google ne dela, kljuc Claude dela. */
    @Test fun `prijava Google ne dela, Claude dela - Lina klice sprejema z glasom telefona in to pove`() = brezLupine {
        t.imaKlice = true; t.klicTece = false
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        d.kljuc(Ponudnik.CLAUDE, d.drugi); d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        fun glasovni() = TajnicaZdravje.preveri(c).let { TajnicaZdravje.vzroki(c).filter { it in ZdravjeTajnice.GLASOVNI } }
        d.govorTelefona()
        assertEquals(emptyList(), glasovni())
        assertEquals("Lina sprejema klice prek nadomestka (drug ključ z glasom telefona), ker prijava Google ne deluje. Tapnite za popravek.", TajnicaZdravje.besediloNadomestka(c))
        assertEquals("Glas za klice: glas telefona; odgovarja Claude.", TajnicaZdravje.besediloGlasu(c, glas()))

        BesedilnaPot.pozabiPreizkus(c); d.govorTelefona(PreizkusRazpoznave.Izid.MANJKA)
        assertEquals(listOf(Vzrok.PRIJAVA_GOOGLE_POTEKLA, Vzrok.GOVOR_TELEFONA_NE_DELA), glasovni())
        assertEquals("Lina na telefonu ne more prevzeti klicev, ker prijava Google ne deluje. Za klice ne deluje: drug ključ z glasom telefona.", TajnicaZdravje.besediloGlasu(c, glas()))
        d.prijava(null, null)
        assertTrue(TajnicaZdravje.besediloGlasu(c, glas()).startsWith("Lina na telefonu ne more prevzeti klicev: Googlova razpoznava govora ali slovenski glas na telefonu ne deluje."))

        d.govorTelefona()
        assertEquals(emptyList(), glasovni(), "popravek velja ob naslednji preverbi")
        IzlocitveKljucev.izloci(Ponudnik.CLAUDE.id, UsmerjanjeObrata.odtis(d.drugi), 401)
        assertEquals(listOf(Vzrok.PONUDNIKI_NE_ODGOVARJAJO), glasovni())
        assertEquals("Lina na telefonu ne more prevzeti klicev: noben ključ za možgane ne odgovarja (ključ, dobroimetje ali povezava).", TajnicaZdravje.besediloGlasu(c, glas()))
        t.imaKlice = false
        assertEquals(ZdravjeTajnice.Besedilo.NI, glas().besedilo, "tablica brez klicev")
    }

    /** Samopreizkus zasede zvok telefona: med pogovorom ga ni, po njem pa stece sam, ne sele ob naslednji redni preverbi. */
    @Test fun `samopreizkus razpoznave pocaka konec pogovora in zagon zvoka klica`() = brezLupine {
        t.imaKlice = true; t.klicTece = true
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        d.kljuc(Ponudnik.CLAUDE, d.drugi); d.govorTelefona()
        val cakajo = ArrayList<Pair<Long, Runnable>>()
        mockConstruction(android.os.Handler::class.java) { h, _ ->
            `when`(h.postDelayed(any(), anyLong())).thenAnswer { cakajo += it.getArgument<Long>(1) to it.getArgument(0); true }
        }.use {
            TajnicaZdravje.preveri(c)
            assertEquals(0 to listOf(61_000L), d.preizkusov to cakajo.map { it.first })
            assertEquals("Lina razpoznave govora na telefonu še ni mogla preizkusiti, zato klici morda ne bodo sprejeti. Preizkusi jo sama, ko teče zvok klica.", TajnicaZdravje.besediloNeizmerjenega(c))
            t.klicTece = false
            cakajo.single().second.run()
            assertEquals(1, d.preizkusov)
            assertFalse(Vzrok.GOVOR_NEIZMERJEN in TajnicaZdravje.vzroki(c))
            assertEquals(1, cakajo.size, "izmerjeno: ni vec cesa cakati")

            // zvocni pomocnik se ni tekel: samopreizkus nima kje steci, dokler ga Lina ne zazene
            BesedilnaPot.pozabiPreizkus(c); d.govorTelefona(razpoznava = null); TajnicaZdravje.preveri(c)
            assertTrue(Vzrok.GOVOR_NEIZMERJEN in TajnicaZdravje.vzroki(c))
            t.prefs("tajnica_zdravje").edit().putString("vzroki", Vzrok.GOVOR_NEIZMERJEN.name).apply()
            d.govorTelefona(); TajnicaZdravje.poZagonuZvoka(c)
            assertEquals(3, d.preizkusov)
            assertFalse(Vzrok.GOVOR_NEIZMERJEN in TajnicaZdravje.vzroki(c))
        }
    }

    /** Samopreizkus traja do pol minute: stanje, ki je ze izmerjeno, nanj ne caka. */
    @Test fun `stanje je shranjeno pred samopreizkusom in po njem izmerjeno znova`() = brezLupine {
        t.imaKlice = true; t.klicTece = false
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        d.kljuc(Ponudnik.CLAUDE, d.drugi); d.govorTelefona()
        var predPreizkusom = false
        BesedilnaPot.razpoznava = { predPreizkusom = TajnicaZdravje.izmerjeno(c); PreizkusRazpoznave.Izid.DELA }
        TajnicaZdravje.preveri(c)
        assertTrue(predPreizkusom)
        assertFalse(Vzrok.GOVOR_NEIZMERJEN in TajnicaZdravje.vzroki(c))
    }

    @Test fun `nov kljuc kateregakoli ponudnika konca premor besedilne poti`() {
        val besedilo = mock(OpenAiRealtimeOdjemalec::class.java)
        LokalniPrehodUpravljalnik.besedilo = besedilo
        try {
            SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
            TajnicaZdravje.poPotrjenemKljucu(c, Ponudnik.CLAUDE, d.drugi)
            verify(besedilo).koncajPremor()
        } finally { LokalniPrehodUpravljalnik.besedilo = null }
    }

    /** Neznano stanje prijave ne sme skriti kljuca, za katerega je ze znano, da klic z njim ne dela. */
    @Test fun `prvi zaslon ob neizmerjeni prijavi pove tudi, kar dokazano ne dela`() = brezLupine {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        assertFalse(TajnicaZdravje.izmerjeno(c))
        d.prijava(); d.google = OdgovorGoogla.BREZ_INTERNETA; TajnicaZdravje.preveri(c)
        assertTrue(TajnicaZdravje.izmerjeno(c))
        val neznano = TajnicaZdravje.besediloNeizmerjenega(c)
        assertEquals(c.getString(si.safeer.lina.R.string.zdravje_mozgani_neizmerjeni), neznano)
        d.kljuc(Ponudnik.OPENAI, d.drugi); TajnicaZdravje.poIzidu(c, Pot.KLJUC_OPENAI, false, UsmerjanjeObrata.odtis(d.drugi)); d.pocakajMeritve()
        assertEquals("$neznano Za klice ne deluje: ključ OpenAI.", TajnicaZdravje.besediloNeizmerjenega(c))
    }

    /** Po izpadu povezave je pot OpenAI nekaj minut v premoru: rdece mine z njim, ne sele ob naslednji redni preverbi (do ene ure). */
    @Test fun `po koncu premora OpenAI se stanje izmeri samo, enkrat`() = brezLupine {
        val cakajo = ArrayList<Pair<Long, Runnable>>()
        val openai = mock(OpenAiRealtimeOdjemalec::class.java)
        `when`(openai.imaPot()).thenReturn(false); `when`(openai.premorMs()).thenReturn(300_000L)
        LokalniPrehodUpravljalnik.openai = openai
        try {
            mockConstruction(android.os.Handler::class.java) { h, _ ->
                `when`(h.postDelayed(any(), anyLong())).thenAnswer { cakajo += it.getArgument<Long>(1) to it.getArgument(0); true }
            }.use {
                SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
                d.kljuc(Ponudnik.OPENAI, d.drugi)
                TajnicaZdravje.preveri(c)
                assertEquals(Stanje.NAPAKA, TajnicaZdravje.preveri(c))
            }
            assertEquals(listOf(301_000L, 301_000L), cakajo.map { it.first })
            `when`(openai.imaPot()).thenReturn(true); `when`(openai.premorMs()).thenReturn(0L)
            cakajo[0].second.run()
            assertEquals(Vzrok.OPENAI_NE_ODGOVARJA, TajnicaZdravje.prvaNapaka(c), "caka samo zadnja meritev")
            cakajo[1].second.run()
            assertNull(TajnicaZdravje.prvaNapaka(c))
        } finally { LokalniPrehodUpravljalnik.openai = null }
    }

    /** »Mozgani in kljuci« in neprevzet klic izmerita sama: prvi zaslon in obvestilo ne smeta trditi drugega. */
    @Test fun `kar izmeri zaslon ali klic, pove tudi prvi zaslon`() = brezLupine {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        fun izmeri() { TajnicaZdravje.izmeriGlas(c) }
        d.prijava(); TajnicaZdravje.preveri(c)
        assertNull(TajnicaZdravje.prvaNapaka(c))
        d.google = OdgovorGoogla.PREKLICANA; izmeri()
        assertEquals(Vzrok.PRIJAVA_GOOGLE_POTEKLA, TajnicaZdravje.prvaNapaka(c))
        d.kljuc(Ponudnik.OPENAI, d.drugi); izmeri()
        assertEquals(Pot.KLJUC_OPENAI, TajnicaZdravje.nadomestek(c))
        assertNull(TajnicaZdravje.prvaNapaka(c))
        d.google = OdgovorGoogla.VELJA; izmeri()
        assertNull(TajnicaZdravje.nadomestek(c))
        var zahtev = 0; d.obZahtevi = { zahtev++ }
        izmeri()
        assertEquals(1, zahtev, "brez spremembe ni druge preverbe")
    }

    /** Prvi zaslon nasteje poti, ki za klic ne delajo: tudi sprememba samo tega seznama mora priti nanj. */
    @Test fun `kljuc, ki za klic ne dela, pride na prvi zaslon z meritvijo glasu`() = brezLupine {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.VERTEX
        t.imaKlice = true
        d.prijava(); d.google = OdgovorGoogla.BREZ_INTERNETA; TajnicaZdravje.izmeriGlas(c)
        val neznano = TajnicaZdravje.besediloNeizmerjenega(c)
        d.kljuc(Ponudnik.GEMINI, "neznana-oblika-kljuca"); TajnicaZdravje.izmeriGlas(c)
        assertEquals("$neznano Za klice ne deluje: ključ Gemini.", TajnicaZdravje.besediloNeizmerjenega(c))
    }

    /** Prijava je obnovljena, klic pa Google z njo zavrne: »prijava Google ne deluje« bi bila neresnica. */
    @Test fun `prvi zaslon po meritvi loci zavrnjen klic od prijave, ki ne dela`() = brezLupine {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        d.prijava(); d.kljuc(Ponudnik.OPENAI, d.drugi)
        TajnicaZdravje.poIzidu(c, Pot.VERTEX, false, d.odtisPrijave())
        val prek = "Lina sprejema klice prek nadomestka (ključ OpenAI), ker"
        d.google = OdgovorGoogla.PREKLICANA; TajnicaZdravje.preveri(c)
        assertEquals("$prek prijava Google ne deluje. Tapnite za popravek.", TajnicaZdravje.besediloNadomestka(c))
        d.google = OdgovorGoogla.VELJA; TajnicaZdravje.izmeriGlas(c)
        assertEquals("$prek klic prek Googla ne deluje. Tapnite za popravek.", TajnicaZdravje.besediloNadomestka(c))
    }

    /** Opomnik pred rokom prijave in glavna pot nista vzrok brez glasu, prvi zaslon pa ju vseeno pove: tudi ta morata slediti meritvi. */
    @Test fun `nova prijava brez roka in menjava ponudnika prideta na prvi zaslon z meritvijo glasu`() = brezLupine {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.VERTEX
        d.prijava(); TajnicaZdravje.poPrijaviGoogle(c, 3_600L); TajnicaZdravje.izmeriGlas(c)
        assertTrue(Vzrok.PRIJAVA_GOOGLE_KMALU in TajnicaZdravje.vzroki(c))
        d.prijava("1//izmisljena-prijava-B"); TajnicaZdravje.poPrijaviGoogle(c, null); TajnicaZdravje.izmeriGlas(c)
        assertFalse(Vzrok.PRIJAVA_GOOGLE_KMALU in TajnicaZdravje.vzroki(c))

        d.google = OdgovorGoogla.PREKLICANA; d.kljuc(Ponudnik.GEMINI, d.gemini); d.kljuc(Ponudnik.OPENAI, d.drugi)
        TajnicaZdravje.poIzidu(c, Pot.KLJUC_GEMINI, false, UsmerjanjeObrata.odtis(d.gemini)); TajnicaZdravje.izmeriGlas(c)
        val prek = "Lina sprejema klice prek nadomestka (ključ OpenAI), ker"
        assertEquals("$prek prijava Google ne deluje. Tapnite za popravek.", TajnicaZdravje.besediloNadomestka(c))
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE; TajnicaZdravje.izmeriGlas(c)
        assertEquals("$prek ključ Gemini ne deluje. Tapnite za popravek.", TajnicaZdravje.besediloNadomestka(c))
    }

    /** Dokler Google ni izmerjen (ali ce dela), je bil kljuc, s katerim klic ne dela, skrit. */
    @Test fun `ob glasu za klice so povedani vsi kljuci, ki za klic ne delajo`() = brezLupine {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        t.imaKlice = true
        fun besedilo() = TajnicaZdravje.besediloGlasu(c, glas())
        val neznano = "Glas za klice: Google prijave trenutno ne potrdi, zato Lina klicev morda ne bo prevzela."
        d.prijava(); d.google = OdgovorGoogla.BREZ_INTERNETA
        assertEquals(neznano, besedilo())
        d.kljuc(Ponudnik.OPENAI, d.drugi); TajnicaZdravje.poIzidu(c, Pot.KLJUC_OPENAI, false, UsmerjanjeObrata.odtis(d.drugi))
        assertEquals("$neznano Za klice ne deluje: ključ OpenAI.", besedilo())
        d.kljuc(Ponudnik.GEMINI, "neznana-oblika-kljuca")
        assertEquals("$neznano Za klice ne deluje: ključ Gemini, ključ OpenAI.", besedilo())
        d.google = OdgovorGoogla.VELJA
        assertEquals("Glas za klice: prijava Google. Za klice ne deluje: ključ Gemini, ključ OpenAI.", besedilo())
        d.google = OdgovorGoogla.PREKLICANA
        assertEquals("Lina na telefonu ne more prevzeti klicev, ker prijava Google ne deluje. Za klice ne deluje: ključ Gemini, ključ OpenAI.", besedilo())
        d.prijava(null, null)
        assertEquals("Lina na telefonu ne more prevzeti klicev, ker ključ Gemini ne deluje. Za klice ne deluje: ključ OpenAI.", besedilo())
        d.kljuc(Ponudnik.OPENAI, null)
        assertEquals("Lina na telefonu ne more prevzeti klicev, ker ključ Gemini ne deluje.", besedilo())
    }

    @Test fun `neznana oblika kljuca Gemini je napaka na telefonu, na napravi brez klicev pa ne`() = brezLupine {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.GEMINI
        d.kljuc(Ponudnik.GEMINI, "neznana-oblika-kljuca")
        assertEquals(Kljuc.NI, glas().kljucGemini)
        assertFalse(TajnicaZdravje.preveri(c) == Stanje.NAPAKA)
        t.imaKlice = true
        assertEquals(Kljuc.NEPREPOZNAN, glas().kljucGemini)
        assertEquals(Stanje.NAPAKA, TajnicaZdravje.preveri(c))
        assertEquals(Vzrok.KLJUC_GEMINI_NEPREPOZNAN, TajnicaZdravje.prvaNapaka(c))
    }

    /** Kljuc, ki pride z racunalnika, ali odjava tam: do 28. 12. 2026 je sprejem klicev to izvedel sele ob ponovnem zagonu aplikacije. */
    @Test fun `sprememba dostopa z druge naprave velja takoj`() = zagnanaLina {
        LokalniPrehodUpravljalnik.prehod = mock(LokalniPrehod::class.java)
        d.kljuc(Ponudnik.GEMINI, d.gemini)
        val prej = UskladitevKljucev.sprememb.get()
        UskladitevKljucev.inUporabi(c) {}
        assertNotNull(LokalniPrehodUpravljalnik.prehod)
        assertEquals(emptyList(), TajnicaZdravje.vzroki(c), "brez spremembe ni meritve")
        assertEquals(prej, UskladitevKljucev.sprememb.get())
        // stanje uskladitve se po zapisu kljuca ni shranilo: kljuc je vseeno nov
        UskladitevKljucev.inUporabi(c) { d.kljuc(Ponudnik.GEMINI, null); error("shramba") }
        assertNull(LokalniPrehodUpravljalnik.prehod, "Lina brez glasu klicev ne sprejema vec")
        assertTrue(Vzrok.MOZGANI_NISO_NASTAVLJENI in TajnicaZdravje.vzroki(c))
        assertEquals(prej + 1, UskladitevKljucev.sprememb.get())
    }

    /** Uskladitev sprozijo nastavitve, konec klica in vrnitev omrezja; do pregleda 28. 12. 2026 je ucinek imela samo prva. */
    @Test fun `vsaka izmenjava kljucev velja takoj, ne glede na sprozilec`() {
        val koda = File("src/main/kotlin").walk().filter { it.extension == "kt" }.map { it.readText() }.toList()
        val izmenjava = Regex("""SinhronKljucev\.izmenjaj\(""")
        assertEquals(1, koda.sumOf { izmenjava.findAll(it).count() })
        assertTrue(koda.any { Regex("""inUporabi\(context\) \{\s*SinhronKljucev\.izmenjaj\(""").containsMatchIn(it) })
    }

    /** Shramba kljucev je po zagonu telefona lahko nedosegljiva: Lina brez prehoda do ponovnega zagona aplikacije ni prevzela nobenega klica. */
    @Test fun `prehod, ki se ne zazene, ne podre aplikacije in se zazene pozneje`() = zagnanaLina {
        d.kljuc(Ponudnik.GEMINI, d.gemini) // AndroidKeyStore v preizkusu ne obstaja, zato zagon spodleti
        GatewayRuntime.checkLokalniPrehod()
        val prvi = assertNotNull(GatewayRuntime.ponovniZagon)
        assertTrue(prvi.getDelay(TimeUnit.SECONDS) in 30..60)
        GatewayRuntime.checkLokalniPrehod()
        assertTrue(prvi.isCancelled, "caka en sam ponovni zagon")
        assertFalse(assertNotNull(GatewayRuntime.ponovniZagon).isCancelled)
        d.kljuc(Ponudnik.GEMINI, null)
        GatewayRuntime.checkLokalniPrehod()
        assertNull(GatewayRuntime.ponovniZagon, "brez kljuca ni cesa zagnati")
    }

    /** GatewayRuntime po initialize, brez omreznih opravil. */
    private fun zagnanaLina(delo: () -> Unit) = brezLupine {
        val polje = GatewayRuntime::class.java.getDeclaredField("appContext").apply { isAccessible = true }
        val prej = polje.get(GatewayRuntime)
        polje.set(GatewayRuntime, c)
        try { delo() } finally { LokalniPrehodUpravljalnik.prehod = null; GatewayRuntime.ponovniZagon?.cancel(false); polje.set(GatewayRuntime, prej) }
    }

    /** Zvocna lupina ne tece (na tablici brez klicev to ni napaka); preverba tece v isti niti. */
    private fun brezLupine(delo: () -> Unit) = mockConstruction(ShellClient::class.java).use {
        val namen = mockConstruction(android.content.Intent::class.java, withSettings().defaultAnswer(RETURNS_SELF))
        val nit = TajnicaZdravje.vNiti
        TajnicaZdravje.vNiti = { it() }
        try { delo() } finally { TajnicaZdravje.vNiti = nit; namen.close() }
    }

    @Test fun `prvi zaslon pove, da prijava Google ne dela, ali prek cesa klici vseeno delajo`() = brezLupine {
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        d.kljuc(Ponudnik.CLAUDE, d.drugi)
        d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        assertEquals(Stanje.NAPAKA, TajnicaZdravje.preveri(c))
        assertEquals("Tajnica ne more sprejemati klicev: prijava Google ne deluje. Tapnite in se prijavite znova.", TajnicaZdravje.besediloStanja(c))
        assertEquals(null, TajnicaZdravje.besediloNadomestka(c))
        d.kljuc(Ponudnik.OPENAI, d.drugi)
        assertFalse(TajnicaZdravje.preveri(c) == Stanje.NAPAKA)
        assertEquals("Lina sprejema klice prek nadomestka (ključ OpenAI), ker prijava Google ne deluje. Tapnite za popravek.", TajnicaZdravje.besediloNadomestka(c))
        d.kljuc(Ponudnik.GEMINI, d.gemini)
        TajnicaZdravje.preveri(c)
        assertNull(TajnicaZdravje.besediloNadomestka(c), "ključ Gemini je glavna pot, dokler je Claude izbran")

        // prijava dela, klic s tem projektom pa ne: »prijava ne deluje« bi bila neresnica
        d.google = OdgovorGoogla.VELJA; d.kljuc(Ponudnik.GEMINI, null)
        t.prefs("tajnica_zdravje").edit().putBoolean("live_zavrnjen_vertex", true).apply()
        TajnicaZdravje.preveri(c)
        assertEquals("Lina sprejema klice prek nadomestka (ključ OpenAI), ker klic prek Googla ne deluje. Tapnite za popravek.", TajnicaZdravje.besediloNadomestka(c))
        d.kljuc(Ponudnik.OPENAI, null)
        assertEquals(Stanje.NAPAKA, TajnicaZdravje.preveri(c))
        assertEquals("Tajnica ne more sprejemati klicev: Google je zadnji klic zavrnil (projekt, obračun ali model). Tapnite za popravek.", TajnicaZdravje.besediloStanja(c))
        assertEquals("Lina na telefonu ne more prevzeti klicev, ker klic prek Googla ne deluje.", TajnicaZdravje.besediloGlasu(c, glas()))
    }
}
