package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.UsmerjanjeObrata
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * NALOGA-113b (CodeRabbit na kodi NALOGE-113): (1) pozdrav po padcu prve vticnice pred prvim zvokom, (2) nadaljevanje
 * zakljucenega klica A ne sme poseci v klic B, (5) zdravje dobi odtis kljuca, ki ga je klic res poskusil.
 */
class Naloga113bLiveTest {
    private class Vticnica(val url: String, val poslusalec: WsPoslusalec) : WsPovezava {
        val poslano = CopyOnWriteArrayList<String>()
        @Volatile var zaprta = false
        override fun posiljiBesedilo(besedilo: String) { poslano += besedilo }
        override fun zapri(koda: Int, razlog: String) { zaprta = true }
        val vertex get() = url.contains("aiplatform")
        // samo sporocilo uvoda (sistemsko navodilo v "setup" besedilo tudi omenja)
        fun uvodi() = poslano.count { it == """{"realtimeInput":{"text":"Lina se predstavi."}}""" }
        fun zvokModelu() = poslano.any { it.contains("audio/pcm") }
    }

    private class Fabrika : WsFabrika {
        val odprte = CopyOnWriteArrayList<Vticnica>()
        override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava =
            Vticnica(url, poslusalec).also { odprte += it }
        fun cakaj(n: Int) { val t = System.currentTimeMillis() + 3000; while (odprte.size < n && System.currentTimeMillis() < t) Thread.sleep(5) }
    }

    private class Kljuc(@Volatile var vrednost: String) : ShranjevalnikKljuca {
        override fun shrani(kljuc: KljucGemini) {}
        override fun preberi(): KljucGemini = KljucGemini(vrednost)
        override fun izbrisi() {}
    }

    private val kljucA = "AIzaKljucA113b0000000000000000000000000"
    private val kljucB = "AIzaKljucB113b1111111111111111111111111"

    private fun odjemalec(f: Fabrika, k: Kljuc = Kljuc(kljucA), izbira: IzbiraPotiLive = IzbiraPotiLive(naVoljo = { true }),
                          zeton: GoogleZeton = GoogleZeton { "zeton-113b" }) = GeminiLiveOdjemalec(
        apiKljuc = k, googleZeton = zeton, projekt = { "projekt-113b" },
        dnevnik = DnevnikKlicev(PomnilniskaShramba()), izbiraPoti = izbira, wsFabrika = f,
    )

    /** 960 vzorcev 24 kHz = 640 vzorcev 16 kHz = dva okvirja po 640 B. */
    private val zvokModela = """{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"mimeType":"audio/pcm;rate=24000","data":"${
        Base64.getEncoder().encodeToString(ByteArray(1920) { 40 })}"}}]}}}"""

    /** Prva vticnica (Vertex) da setupComplete, nato izpad omrezja; vrne drugo vticnico (kljuc) po njenem setupComplete. */
    private fun izpadPoSetupu(f: Fabrika, o: GeminiLiveOdjemalec, predIzpadom: (Vticnica) -> Unit): Pair<Vticnica, Vticnica> {
        f.cakaj(1)
        val v = f.odprte[0]
        assertTrue(v.vertex)
        v.poslusalec.onOpen(v)
        v.poslusalec.onText("""{"setupComplete":{}}""")
        assertEquals(1, v.uvodi(), "uvod na prvi seji")
        predIzpadom(v)
        v.poslusalec.onError(java.net.SocketException("Connection reset"))
        f.cakaj(2)
        val k = f.odprte[1]
        k.poslusalec.onOpen(k)
        k.poslusalec.onText("""{"setupComplete":{}}""")
        return v to k
    }

    @Test
    fun izpadPredPrvimZvokomPonoviPozdravNaNadomestniSeji() {
        val f = Fabrika()
        val o = odjemalec(f)
        o.pripraviKlic()
        val (_, k) = izpadPoSetupu(f, o) {}
        assertEquals(1, k.uvodi(), "klicatelj pozdrava se ni slisal: nadomestna seja ga mora poslati (natanko enkrat)")
    }

    @Test
    fun pozdravZePriselDoKlicateljaBrezPodvojitveInKlicateljSlisan() {
        val f = Fabrika()
        val o = odjemalec(f)
        val prejeto = CopyOnWriteArrayList<ByteArray>()
        o.pripraviKlic()
        o.nastaviIzhod { prejeto += it } // zvocna pot je ze nared: zvok gre klicatelju takoj
        val (_, k) = izpadPoSetupu(f, o) { v -> v.poslusalec.onText(zvokModela) }
        assertTrue(prejeto.isNotEmpty(), "del pozdrava je prisel do klicatelja")
        assertEquals(0, k.uvodi(), "pozdrav je ze prisel do klicatelja: brez podvojenega")
        o.vKlic(ByteArray(640))
        assertTrue(k.zvokModelu(), "star rok pozdrava (do 15 s) ne sme dusiti klicatelja na novi seji")
    }

    @Test
    fun predpomnjenDelPozdravaSeZavrzeInPozdravPonovi() {
        val f = Fabrika()
        val o = odjemalec(f)
        o.pripraviKlic()
        val (_, k) = izpadPoSetupu(f, o) { v -> v.poslusalec.onText(zvokModela) } // zvocne poti se ni: zvok samo v predpomnilniku
        assertEquals(1, k.uvodi(), "pozdrav ni prisel do klicatelja: nova seja ga poslje")
        val prejeto = CopyOnWriteArrayList<ByteArray>()
        o.nastaviIzhod { prejeto += it }
        assertTrue(prejeto.isEmpty(), "odrezan pozdrav prve seje ne sme pred novega (podvojen zacetek): ${prejeto.size} okvirjev")
    }

    /**
     * Klic A: kljuc zavrnjen (401) na niti OkHttp; nadaljevanje A se ustavi takoj po sinhroniziranem bloku (v naIzidPoti). Medtem se
     * zacne klic B, ki ima samo Vertex. Ko A nadaljuje, ne sme odpreti nove povezave s stanjem B ne zapreti seje B.
     */
    @Test
    fun nadaljevanjeKlicaANePoseZeVKlicB() {
        val f = Fabrika()
        val dovoljene = java.util.concurrent.CopyOnWriteArraySet(setOf(PotLive.API_KLJUC))
        val o = odjemalec(f, izbira = IzbiraPotiLive(naVoljo = { it in dovoljene }))
        val vNadaljevanju = CountDownLatch(1)
        val nadaljuj = CountDownLatch(1)
        val prvic = AtomicBoolean(true)
        o.naIzidPoti = { _, _, _ -> if (prvic.getAndSet(false)) { vNadaljevanju.countDown(); nadaljuj.await(5, TimeUnit.SECONDS) } }
        o.pripraviKlic()
        f.cakaj(1)
        val a = f.odprte[0]
        assertTrue(!a.vertex)
        val nitA = Thread { a.poslusalec.onError(java.net.ProtocolException("Expected HTTP 101 response but was '401 Unauthorized'")) }
        nitA.start()
        assertTrue(vNadaljevanju.await(3, TimeUnit.SECONDS), "A je v nadaljevanju")
        dovoljene.clear(); dovoljene += PotLive.VERTEX
        o.pripraviKlic() // klic B
        f.cakaj(2)
        assertEquals(2, f.odprte.size)
        val b = f.odprte[1]
        assertTrue(b.vertex, "B gre na Vertex")
        nadaljuj.countDown()
        nitA.join(3000)
        Thread.sleep(100)
        b.poslusalec.onOpen(b)
        assertTrue(!b.zaprta, "seja B ne sme biti zaprta zaradi nadaljevanja A")
        assertTrue(b.poslano.any { it.contains("\"setup\"") }, "B poslje setup")
        assertEquals(2, f.odprte.size, "A ne sme odpreti nove povezave za klic B: ${f.odprte.map { it.url.take(40) }}")
    }

    /** Slepi pregled 113b (2): zamujeni setupComplete prejsnjega klica ne sme novemu klicu porabiti pozdrava pred njegovim setupom. */
    @Test
    fun zamujenoSporociloStareVticniceNeVplivaNaNovKlic() {
        val f = Fabrika()
        val o = odjemalec(f)
        o.pripraviKlic() // klic 1
        f.cakaj(1)
        val s1 = f.odprte[0]
        s1.poslusalec.onOpen(s1)
        o.pripraviKlic() // klic 2: s1 se zapira, a sporocila se lahko se pridejo
        f.cakaj(2)
        val s2 = f.odprte[1]
        s1.poslusalec.onText("""{"setupComplete":{}}""")
        s2.poslusalec.onOpen(s2)
        s2.poslusalec.onText("""{"setupComplete":{}}""")
        val setup = s2.poslano.indexOfFirst { it.contains("\"setup\"") }
        val uvod = s2.poslano.indexOfFirst { it == """{"realtimeInput":{"text":"Lina se predstavi."}}""" }
        assertTrue(setup >= 0 && uvod > setup, "uvod klica 2 sele po njegovem setupu (setup=$setup, uvod=$uvod)")
        assertEquals(1, s2.uvodi())
    }

    /** Slepi pregled 113b (3): priprava klica A obvisi v osvezitvi zetona; ko se zbudi med klicem B, ne odpre povezave za B. */
    @Test
    fun zamujenaPripravaStaregaKlicaNeOdpreVticnice() {
        val f = Fabrika()
        val vZetonu = CountDownLatch(1)
        val zbudi = CountDownLatch(1)
        val prvic = AtomicBoolean(true)
        val o = odjemalec(f, zeton = GoogleZeton {
            if (prvic.getAndSet(false)) { vZetonu.countDown(); zbudi.await(5, TimeUnit.SECONDS) }
            "zeton-113b"
        })
        o.pripraviKlic() // klic A: nit priprave obvisi v zeton()
        assertTrue(vZetonu.await(3, TimeUnit.SECONDS))
        o.konecKlica()
        o.pripraviKlic() // klic B
        f.cakaj(1)
        assertEquals(1, f.odprte.size)
        val b = f.odprte[0]
        zbudi.countDown()
        Thread.sleep(200)
        b.poslusalec.onOpen(b)
        assertTrue(!b.zaprta, "seja B ostane")
        assertEquals(1, f.odprte.size, "zamujena priprava A ne odpre druge povezave: ${f.odprte.size}")
    }

    @Test
    fun zavrnitevNoseOdtisPoskusenegaKljucaNeTrenutnega() {
        val f = Fabrika()
        val k = Kljuc(kljucA)
        val o = odjemalec(f, k = k, zeton = GoogleZeton { null }) // brez zetona naravnost kljuc
        val izidi = CopyOnWriteArrayList<Triple<PotLive, Boolean, String?>>()
        o.naIzidPoti = { p, ok, odtis -> izidi += Triple(p, ok, odtis) }
        o.pripraviKlic()
        f.cakaj(1)
        val s = f.odprte[0]
        assertTrue(!s.vertex)
        k.vrednost = kljucB // uporabnik zamenja kljuc, preden streznik zavrne A
        s.poslusalec.onError(java.net.ProtocolException("Expected HTTP 101 response but was '403 Forbidden'"))
        assertEquals(listOf(Triple(PotLive.API_KLJUC, false, UsmerjanjeObrata.odtis(kljucA))), izidi.toList(),
            "zavrnjen je bil kljuc A, ne B")
    }
}
