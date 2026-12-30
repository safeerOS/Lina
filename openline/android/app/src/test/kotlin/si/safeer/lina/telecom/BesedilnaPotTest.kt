package si.safeer.lina.telecom

import android.content.Intent
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.withSettings
import org.mockito.Mockito.`when`
import si.safeer.lina.asistent.AsistentkaShramba
import si.safeer.lina.asistent.SkupniKljuci
import si.safeer.lina.asistent.potrjeniPonudniki
import si.safeer.lina.protocol.ZdravjeTajnice.Besedilo
import si.safeer.lina.samostojna.IzlocitveKljucev
import si.safeer.lina.samostojna.KandidatMozganov
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.OdgovorHttp
import si.safeer.lina.samostojna.PomnilniskiShranjevalnik
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.PonudnikOdjemalec
import si.safeer.lina.samostojna.Rezultat
import si.safeer.lina.samostojna.Prenos
import si.safeer.lina.samostojna.Sporocilo
import si.safeer.lina.samostojna.UsmerjanjeObrata
import si.safeer.lina.samostojna.live.GlasovnaPot
import si.safeer.lina.samostojna.live.OpenAiRealtimeOdjemalec
import si.safeer.lina.samostojna.live.PreizkusRazpoznave.Izid
import si.safeer.lina.shell.Dostopi
import si.safeer.lina.shell.ShellClient
import si.safeer.lina.shell.TajnicaZdravje
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val URA = 3_600_000L

/**
 * Lastnik 28. 12. 2026: »ce je drugi ponudnik mozganov deloval, bi se morala Lina oglasiti« in »Da« razpoznavi govora v telefonu. Kdo odgovarja,
 * kdaj je pot dokazana in kdaj ne: razpoznava, glas in kljuci so lazni, odlocitve prave.
 */
class BesedilnaPotTest {
    private val t = LazniTelefon()
    private val c = t.ctx
    private lateinit var d: Dostopi
    /** Prebrano, preden ga [Dostopi.govorTelefona] zamenja z laznim. */
    private val praviOdgovarja = BesedilnaPot.odgovarja
    @Before fun pripravi() { d = Dostopi(t); t.klicTece = false; d.govorTelefona(); SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE }
    @After fun pospravi() {
        d.close(); IzlocitveKljucev.pocisti(); LokalniPrehodUpravljalnik.besedilo = null; SkupniKljuci.shrambaAsistentkeTest = null
    }

    private fun kljuc(p: Ponudnik) = "sk-" + "izmisljen-${p.id}-".repeat(2)
    private fun potrdi(p: Ponudnik) { d.kljuc(p, kljuc(p)); AsistentkaShramba(c).potrdiKljuc(p.id, kljuc(p)) }
    private fun vrsta() = BesedilnaPot.ponudniki(c).map { it.first.ponudnik }
    private fun stanje() = BesedilnaPot.stanje(c)
    private fun postaraj(ure: Long) { t.prefs("lina_zvok").edit().putLong("govor_cas", System.currentTimeMillis() - ure * URA).apply() }

    /** Vsi kljuci so na telefonu (uskladitev z racunalnikom), lastnik je tu potrdil enega in izbral ponudnika. */
    @Test fun `klic dobi izbrani ponudnik, nato potrjeni, kljuc samo z racunalnika pa nikoli`() {
        val drugi = Ponudnik.entries - Ponudnik.VERTEX
        for (izbrani in Ponudnik.entries) for (potrjen in drugi) {
            drugi.forEach { d.kljuc(it, kljuc(it)); AsistentkaShramba(c).prekliciKljuc(it.id) }
            d.prijava(); potrdi(potrjen)
            SkupniKljuci.aktivniPonudnikTest = izbrani
            assertEquals(listOf(izbrani, potrjen).filter { it != Ponudnik.VERTEX }.distinct().map { it.id }, vrsta(), "izbran $izbrani, potrjen $potrjen")
        }
    }

    /** Lastnikova odlocitev: kljuc OpenRouter za asistentko je SAMO za asistentko. */
    @Test fun `kljuc samo za asistentko klica ne dobi`() {
        SkupniKljuci.shrambaAsistentkeTest = PomnilniskiShranjevalnik().apply { shrani(KljucGemini("sk-or-" + "izmisljen-".repeat(3))) }
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.OPENROUTER
        assertEquals(emptyList(), vrsta())
        assertEquals(Besedilo.NI, stanje())
        assertFalse(SamostojnaPripravljenost.imaNastavljenKljuc(c))
    }

    @Test fun `na klicu Claude odgovarja hitreje, v pogovoru kot doslej`() {
        d.kljuc(Ponudnik.CLAUDE, kljuc(Ponudnik.CLAUDE)); AsistentkaShramba(c).potrdiKljuc(Ponudnik.CLAUDE.id, kljuc(Ponudnik.CLAUDE))
        for (zaKlic in listOf(true, false)) {
            var telo = ""
            val splet = object : Prenos {
                override fun post(url: String, glave: Map<String, String>, t: String, casMs: Long) = OdgovorHttp(200, """{"content":[{"type":"text","text":"da"}]}""").also { telo = t }
            }
            potrjeniPonudniki(c, splet, zaKlic).single().second.poslji(listOf(Sporocilo("user", "a")), "")
            assertEquals(zaKlic, """"effort":"low"""" in telo, telo)
        }
    }

    @Test fun `uspel preizkus velja dva dni in se ponovi po pol dneva`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi)
        assertEquals(Besedilo.NEZNANO, stanje())
        assertTrue(BesedilnaPot.preizkusi(c))
        assertEquals(Besedilo.VELJA, stanje())
        assertFalse(BesedilnaPot.preizkusi(c), "svez izid")
        postaraj(11); assertFalse(BesedilnaPot.preizkusi(c))
        postaraj(13)
        assertEquals(Besedilo.VELJA, stanje(), "zamujena redna preverba poti ne vzame")
        assertTrue(BesedilnaPot.preizkusi(c))
        postaraj(47); assertEquals(Besedilo.VELJA, stanje())
        postaraj(49); assertEquals(Besedilo.NEZNANO, stanje())
        postaraj(-1); assertEquals(Besedilo.NEZNANO, stanje(), "ura telefona je bila prestavljena nazaj")
        assertEquals(2, d.preizkusov)
    }

    /** Glas odpove med zvonjenjem, medtem ko redni preizkus se caka ponudnika: starejsi preizkus poti ne sme obuditi. */
    @Test fun `razveljavitev med preizkusom ostane, dokler ne uspe poznejsi`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi)
        val lazni = BesedilnaPot.odgovarja
        BesedilnaPot.odgovarja = { BesedilnaPot.pozabiPreizkus(c); true }
        assertFalse(BesedilnaPot.preizkusi(c))
        assertEquals(Besedilo.NEZNANO, stanje())
        BesedilnaPot.odgovarja = lazni
        assertTrue(BesedilnaPot.preizkusi(c))
        assertEquals(Besedilo.VELJA, stanje())
    }

    @Test fun `neuspel preizkus je napaka telefona, dokler popravek ne uspe`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi)
        for ((razpoznava, glas) in listOf(Izid.MANJKA to true, Izid.NE_SLISI to true, Izid.DELA to false)) {
            d.govorTelefona(razpoznava, glas)
            repeat(2) { assertTrue(BesedilnaPot.preizkusi(c), "popravek velja ob naslednji preverbi") }
            assertEquals(Besedilo.GOVOR, stanje(), "$razpoznava, glas $glas")
            postaraj(100); assertEquals(Besedilo.GOVOR, stanje(), "napaka s casom ne mine")
        }
        d.govorTelefona(); BesedilnaPot.preizkusi(c)
        assertEquals(Besedilo.VELJA, stanje())
    }

    /** Izid brez dokaza ne sme niti pokvariti znanega niti obljubiti poti. */
    @Test fun `preizkus, ki ga ni bilo, prekinjen preizkus in izpad omrezja znanega izida ne spremenijo`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi)
        val brezIzida = listOf({ d.govorTelefona(null) }, { d.govorTelefona(Izid.PREKINJEN) }, { d.govorTelefona(Izid.NE_SLISI, omrezje = false) }, { t.klicTece = true })
        for ((i, pripravi) in brezIzida.withIndex()) {
            t.prefs("lina_zvok").edit().clear().apply(); t.klicTece = false
            pripravi()
            assertFalse(BesedilnaPot.preizkusi(c), "$i"); assertEquals(Besedilo.NEZNANO, stanje(), "$i")
            t.klicTece = false; d.govorTelefona(); BesedilnaPot.preizkusi(c); postaraj(13)
            pripravi()
            assertFalse(BesedilnaPot.preizkusi(c), "$i"); assertEquals(Besedilo.VELJA, stanje(), "$i")
        }
        t.klicTece = true
        val prej = d.preizkusov
        BesedilnaPot.preizkusi(c)
        assertEquals(prej, d.preizkusov, "med pogovorom razpoznava ne stece")
    }

    @Test fun `posodobljene govorne storitve razveljavijo izid, dober in slab`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi)
        val paket = c.packageManager.getPackageInfo("", 0)
        for ((i, razpoznava) in listOf(Izid.DELA, Izid.NE_SLISI).withIndex()) {
            d.govorTelefona(razpoznava); BesedilnaPot.preizkusi(c)
            assertNotEquals(Besedilo.NEZNANO, stanje())
            paket.lastUpdateTime = i + 1L
            assertEquals(Besedilo.NEZNANO, stanje())
        }
    }

    @Test fun `po klicu, na katerem je odpovedal telefon, pot pocaka premor in nov preizkus`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi); BesedilnaPot.preizkusi(c)
        BesedilnaPot.pozabiPreizkus(c)
        assertEquals(Besedilo.NEZNANO, stanje())
        BesedilnaPot.preizkusi(c)
        val pot = mock(OpenAiRealtimeOdjemalec::class.java); LokalniPrehodUpravljalnik.besedilo = pot
        assertEquals(Besedilo.GOVOR, stanje(), "premor")
        assertFalse(SamostojnaPripravljenost.imaBesedilnoPot(c))
        `when`(pot.imaPot()).thenReturn(true)
        assertEquals(Besedilo.VELJA, stanje())
        assertTrue(SamostojnaPripravljenost.imaBesedilnoPot(c))
    }

    @Test fun `zavrnjen kljuc klica ne dobi, odgovori naslednji, brez njega pa pot ne dela`() {
        d.kljuc(Ponudnik.CLAUDE, kljuc(Ponudnik.CLAUDE)); potrdi(Ponudnik.GROK); BesedilnaPot.preizkusi(c)
        fun zavrni(p: Ponudnik) = IzlocitveKljucev.izloci(p.id, UsmerjanjeObrata.odtis(kljuc(p)), 401)
        assertEquals("claude", BesedilnaPot.prvi(c)?.ponudnik)
        zavrni(Ponudnik.CLAUDE)
        assertEquals("grok" to Besedilo.VELJA, BesedilnaPot.prvi(c)?.ponudnik to stanje())
        zavrni(Ponudnik.GROK)
        assertEquals(null to Besedilo.PONUDNIKI, BesedilnaPot.prvi(c)?.ponudnik to stanje())
        d.kljuc(Ponudnik.CLAUDE, "sk-nov-izmisljen-kljuc")
        assertEquals(Besedilo.NEZNANO, stanje(), "nov kljuc se ni preizkusen")
        BesedilnaPot.preizkusi(c)
        assertEquals(Besedilo.VELJA, stanje())
    }

    @Test fun `shranjen kljuc brez odgovora ponudnika ni pripravljena pot`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi); d.govorTelefona(ponudnik = false)
        assertTrue(BesedilnaPot.preizkusi(c))
        assertEquals(Besedilo.PONUDNIKI, stanje())
        d.govorTelefona()
        assertTrue(BesedilnaPot.preizkusi(c), "neuspeh se meri ob vsaki preverbi")
        assertEquals(Besedilo.VELJA, stanje())
        d.kljuc(Ponudnik.CLAUDE, "sk-nov-izmisljen-kljuc")
        assertEquals(Besedilo.NEZNANO, stanje(), "uspeh velja za preizkusene kljuce")
        d.govorTelefona(omrezje = false, ponudnik = false)
        assertFalse(BesedilnaPot.preizkusi(c)); assertEquals(Besedilo.NEZNANO, stanje())
    }

    @Test fun `odgovarja prvi ponudnik, ki zna, napaka vseh pa pomeni nobeden`() {
        fun p(r: Rezultat) = KandidatMozganov("claude", "model") to object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String) = r
        }
        val napaka = p(Rezultat.Napaka(400, "credit balance is too low"))
        BesedilnaPot.odgovarja = praviOdgovarja
        assertTrue(BesedilnaPot.odgovarja(listOf(napaka, p(Rezultat.Besedilo("da")))))
        assertFalse(BesedilnaPot.odgovarja(listOf(napaka)))
        assertFalse(BesedilnaPot.odgovarja(emptyList()))
    }

    @Test fun `glas, ki odpove med zvonjenjem, pot zapre`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi); BesedilnaPot.preizkusi(c)
        val pot = mock(OpenAiRealtimeOdjemalec::class.java); `when`(pot.imaPot()).thenReturn(true)
        LokalniPrehodUpravljalnik.besedilo = pot
        preverbePozneje {
            BesedilnaPot.potrdiGlas(c)
            assertEquals(Besedilo.VELJA, stanje(), "glas dela")
            BesedilnaPot.glas = { false }
            BesedilnaPot.potrdiGlas(c)
            assertEquals(Besedilo.NEZNANO, stanje())
        }
    }

    @Test fun `z delujocim glasom OpenAI se kljuci tretje poti ne desifrirajo`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi); BesedilnaPot.preizkusi(c)
        var branj = 0
        val shrambe = SkupniKljuci.shrambaZaPonudnikaTest!!
        SkupniKljuci.shrambaZaPonudnikaTest = { p -> if (p == Ponudnik.CLAUDE) branj++; shrambe(p) }
        val pot = mock(OpenAiRealtimeOdjemalec::class.java); `when`(pot.imaPot()).thenReturn(true)
        LokalniPrehodUpravljalnik.besedilo = pot; LokalniPrehodUpravljalnik.openai = pot
        try {
            assertEquals(GlasovnaPot.OPENAI, SamostojnaPripravljenost.glasovnaPot(c))
            assertEquals(0, branj)
        } finally { LokalniPrehodUpravljalnik.openai = null }
    }

    /** Preverba zdravja, ki jo sprozi [delo], tece sele po njem (in vedno tece, sicer ostane zaklep »ena naenkrat« zaprt). */
    private fun preverbePozneje(delo: () -> Unit) {
        val nit = TajnicaZdravje.vNiti; val preverbe = ArrayList<() -> Unit>()
        TajnicaZdravje.vNiti = { preverbe += it }
        try { delo() } finally {
            TajnicaZdravje.vNiti = nit
            mockConstruction(ShellClient::class.java).use { mockConstruction(Intent::class.java, withSettings().defaultAnswer(RETURNS_SELF)).use { preverbe.forEach { it() } } }
        }
    }

    @Test fun `izklopljeno stikalo in Android do 12 pot zapreta v celoti`() {
        d.kljuc(Ponudnik.CLAUDE, d.drugi); BesedilnaPot.preizkusi(c)
        assertTrue(SamostojnaPripravljenost.imaNastavljenKljuc(c), "Claude zadostuje za klic")
        fun zaprto(opis: String) {
            assertEquals(Besedilo.NI, stanje(), opis); assertEquals(emptyList(), vrsta(), opis); assertNull(BesedilnaPot.odtisi(c).preberi(), opis)
            assertFalse(SamostojnaPripravljenost.imaNastavljenKljuc(c), opis); assertFalse(BesedilnaPot.preizkusi(c), opis)
        }
        BesedilnaPot.nastavi(c, false); zaprto("stikalo")
        BesedilnaPot.nastavi(c, true); assertEquals(Besedilo.VELJA, stanje())
        BesedilnaPot.sdk = 32; zaprto("Android 12")
    }

    /** Premor po neuspehu velja za nabor kljucev: menjava ga konca, v njem pa ni nobenega kljuca. */
    @Test fun `odtis poti se z vsakim kljucem spremeni in kljuca ne razkrije`() {
        fun odtis() = BesedilnaPot.odtisi(c).preberi()?.izpostavi()
        assertNull(odtis())
        d.kljuc(Ponudnik.CLAUDE, kljuc(Ponudnik.CLAUDE)); val prvi = odtis()
        potrdi(Ponudnik.GROK); val drugi = odtis()
        d.kljuc(Ponudnik.CLAUDE, "sk-nov-izmisljen-kljuc"); val tretji = odtis()
        assertEquals(3, setOf(prvi, drugi, tretji).size)
        for (o in listOf(prvi, drugi, tretji)) assertFalse("sk-" in o!!, o)
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.GROK
        assertFalse("|" in odtis()!!, "neizbrani Claude s kljucem z racunalnika ni vec v poti")
    }
}
