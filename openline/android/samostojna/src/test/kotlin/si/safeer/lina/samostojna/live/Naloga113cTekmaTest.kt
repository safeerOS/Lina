package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.ZapisKlica
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * NALOGA-113c (CodeRabbit na 113b): tekma med klicema A in B. Nit vticnice A preveri generacijo (poskus) in obstane; medtem se zacne
 * klic B. Ko A nadaljuje, noben njen ucinek ne sme pristati v klicu B (prepis, orodje koncaj_klic, zvok, kazen edine poti B).
 * Cakanje je samo na stanje (CountDownLatch) ali kratek deterministicen rok (ZAMIK_MS): s popravkom B caka na kljucavnico, ki jo drzi A,
 * zato A svoj rok izcrpa in nadaljuje; brez popravka B zacne takoj in A to zazna.
 */
class Naloga113cTekmaTest {
    private class Vticnica(val url: String, val poslusalec: WsPoslusalec) : WsPovezava {
        val poslano = CopyOnWriteArrayList<String>()
        @Volatile var zaprta = false
        override fun posiljiBesedilo(besedilo: String) { poslano += besedilo }
        override fun zapri(koda: Int, razlog: String) { zaprta = true }
    }

    private class Fabrika(val predOdpiranjem: (Int) -> Unit = {}) : WsFabrika {
        val odprte = CopyOnWriteArrayList<Vticnica>()
        val klici = AtomicInteger(0)
        override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
            predOdpiranjem(klici.incrementAndGet())
            return Vticnica(url, poslusalec).also { odprte += it }
        }
        fun cakaj(n: Int) { val t = System.currentTimeMillis() + 3000; while (odprte.size < n && System.currentTimeMillis() < t) Thread.sleep(5) }
    }

    private class Kljuc(val vrednost: String, val obBranju: () -> Unit = {}) : ShranjevalnikKljuca {
        override fun shrani(kljuc: KljucGemini) {}
        override fun preberi(): KljucGemini { obBranju(); return KljucGemini(vrednost) }
        override fun izbrisi() {}
    }

    private val kljuc = "AIzaKljucA113c0000000000000000000000000"
    private val ZAMIK_MS = 400L

    /** Kljuka v uri izbire poti: ob [n]-tem klicu ure na niti [cilj] (to je znotraj IzbiraPotiLive.neuspeh) A obstane in caka na B. */
    private class KljukaKazni {
        val cilj = AtomicReference<Thread?>(null)
        private val stevec = AtomicInteger(0)
        val aVKazni = CountDownLatch(1)
        val bZacel = CountDownLatch(1)
        val bZacelMedKaznijo = AtomicBoolean(false)
        fun ciljaj(n: Thread) { stevec.set(0); cilj.set(n) }
        fun ura(zamikMs: Long): Long {
            if (Thread.currentThread() === cilj.get() && stevec.incrementAndGet() == 1) {
                aVKazni.countDown()
                if (bZacel.await(zamikMs, TimeUnit.MILLISECONDS)) bZacelMedKaznijo.set(true)
            }
            return System.nanoTime() / 1_000_000_000L
        }
    }

    /** B se zacne na lastni niti (s popravkom caka na kljucavnico, ki jo drzi A). */
    private fun zacniB(o: GeminiLiveOdjemalec, k: KljukaKazni): Thread {
        assertTrue(k.aVKazni.await(3, TimeUnit.SECONDS), "A je v kaznovanju poti")
        return Thread { o.pripraviKlic(); k.bZacel.countDown() }.also { it.start() }
    }

    /** Najdba 2 (vrstica ~438): konec vticnice A ne sme kaznovati poti, ko je klic B ze zacet. */
    @Test
    fun konecVticniceANeKaznujePotiPoZacetkuB() {
        val k = KljukaKazni()
        val f = Fabrika()
        val o = GeminiLiveOdjemalec(apiKljuc = Kljuc(kljuc), googleZeton = GoogleZeton { null }, projekt = { null },
            dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.API_KLJUC }, ura = { k.ura(ZAMIK_MS) }))
        o.pripraviKlic()
        f.cakaj(1)
        val a = f.odprte[0]
        val nitA = Thread { a.poslusalec.onError(java.net.ProtocolException("Expected HTTP 101 response but was '401 Unauthorized'")) }
        k.ciljaj(nitA)
        nitA.start()
        val nitB = zacniB(o, k)
        nitA.join(3000); nitB.join(3000)
        assertFalse(k.bZacelMedKaznijo.get(), "A je kaznoval pot po zacetku klica B (preverba in kazen nista atomarni)")
    }

    /** Isti vzorec v catch pri odpiranju vticnice (vrstica ~456). */
    @Test
    fun napakaOdpiranjaANeKaznujePotiPoZacetkuB() {
        val k = KljukaKazni()
        val f = Fabrika { st -> if (st == 1) { k.ciljaj(Thread.currentThread()); throw java.io.IOException("omrezje A") } }
        val o = GeminiLiveOdjemalec(apiKljuc = Kljuc(kljuc), googleZeton = GoogleZeton { null }, projekt = { null },
            dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.API_KLJUC }, ura = { k.ura(ZAMIK_MS) }))
        o.pripraviKlic()
        val nitB = zacniB(o, k)
        nitB.join(3000)
        Thread.sleep(50)
        assertFalse(k.bZacelMedKaznijo.get(), "A je po napaki odpiranja kaznoval pot po zacetku klica B")
    }

    /** Isti vzorec pri kljucu, ki ni kljuc Google API (vrstica ~251): prej kazen sploh brez preverbe generacije. */
    @Test
    fun neveljavenKljucANeKaznujePotiPoZacetkuB() {
        val k = KljukaKazni()
        val prvic = AtomicBoolean(true)
        val o = GeminiLiveOdjemalec(apiKljuc = Kljuc("ni-google-kljuc") { if (prvic.getAndSet(false)) k.ciljaj(Thread.currentThread()) },
            googleZeton = GoogleZeton { null }, projekt = { null },
            dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = Fabrika(),
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.API_KLJUC }, ura = { k.ura(ZAMIK_MS) }))
        o.pripraviKlic()
        val nitB = zacniB(o, k)
        nitB.join(3000)
        Thread.sleep(50)
        assertFalse(k.bZacelMedKaznijo.get(), "A je zaradi kljuca kaznoval pot po zacetku klica B")
    }

    /** 960 vzorcev 24 kHz = dva okvirja po 640 B. */
    private val zvokModela = """{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"mimeType":"audio/pcm;rate=24000","data":"${
        Base64.getEncoder().encodeToString(ByteArray(1920) { 40 })}"}}]}}}"""

    /**
     * Najdba 1 (vrstica ~361): sporocilo A (prepis + koncaj_klic) prestane preverbo generacije, A obstane (kljuka naIzidPoti), zacne se
     * klic B. Prepis A ne sme v zapis B, koncaj_klic A ne sme utisati ali koncati B.
     */
    @Test
    fun sporociloANePoseZeVKlicBPoPreverbi() {
        val f = Fabrika()
        val konci = AtomicInteger(0)
        val zapisi = CopyOnWriteArrayList<ZapisKlica>()
        val o = GeminiLiveOdjemalec(apiKljuc = Kljuc(kljuc), googleZeton = GoogleZeton { null }, projekt = { null },
            dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f)
        o.naKonecPogovora = { konci.incrementAndGet() }
        o.naKlicZakljucen = { zapisi += it }
        val aObstal = CountDownLatch(1)
        val nadaljujA = CountDownLatch(1)
        val prvic = AtomicBoolean(true)
        o.naIzidPoti = { _, _, _ -> if (prvic.getAndSet(false)) { aObstal.countDown(); nadaljujA.await(3, TimeUnit.SECONDS) } }
        o.stevilkaNaslednjegaKlica = "A"
        o.pripraviKlic()
        f.cakaj(1)
        val a = f.odprte[0]
        a.poslusalec.onOpen(a)
        o.nastaviIzhod { }
        val sporociloA = """{"setupComplete":{},"serverContent":{"inputTranscription":{"text":"PREPIS-KLICA-A"}},""" +
            """"toolCall":{"functionCalls":[{"id":"a1","name":"koncaj_klic","args":{}}]}}"""
        val nitA = Thread { a.poslusalec.onText(sporociloA) }
        nitA.start()
        assertTrue(aObstal.await(3, TimeUnit.SECONDS), "A je po preverbi generacije")
        // klic B, kot ga zacne prava aplikacija: dvig (pripraviKlic), nato zvocna pot (nastaviIzhod)
        o.stevilkaNaslednjegaKlica = "B"
        o.pripraviKlic()
        f.cakaj(2)
        val b = f.odprte[1]
        val zvokB = CopyOnWriteArrayList<ByteArray>()
        o.nastaviIzhod { zvokB += it }
        nadaljujA.countDown()
        nitA.join(3000)
        b.poslusalec.onOpen(b)
        b.poslusalec.onText("""{"setupComplete":{}}""")
        b.poslusalec.onText(zvokModela)
        assertTrue(zvokB.isNotEmpty(), "koncaj_klic A je utisal Lino v klicu B")
        b.poslusalec.onText("""{"serverContent":{"turnComplete":true}}""")
        Thread.sleep(GeminiLiveOdjemalec.KONEC_PO_OBRATU_MS + 300)
        assertEquals(0, konci.get(), "koncaj_klic A je koncal klic B")
        o.konecKlica()
        val zapisB = zapisi.last { it.stevilka == "B" }
        assertFalse(zapisB.prepis.contains("PREPIS-KLICA-A"), "prepis A je v zapisu klica B: ${zapisB.prepis}")
    }

    /**
     * Slepi pregled 113c: A obstane PO zajemu seje (kljuka odgovorPaketa, klicana sredi obdelajPrepisInOrodje), pred koncaj_klic,
     * interrupted in turnComplete istega sporocila. Medtem B pripravi sejo in zacne pozdrav. Noben od teh ucinkov A ne sme v B.
     */
    @Test
    fun ucinkiAPoZajemuSejeNePosezejoVKlicB() = poZajemu(
        """{"serverContent":{"inputTranscription":{"text":"Dober dan, tukaj DPD"},"interrupted":true,"turnComplete":true},""" +
            """"toolCall":{"functionCalls":[{"id":"a1","name":"koncaj_klic","args":{}}]}}""")

    /** Brez interrupted (ta blok se ob zastarelem poskusu vrne prej): sam turnComplete A ne sme koncati pozdrava B (mutacija 3). */
    @Test
    fun konecObrataAPoZajemuNeKoncaPozdravaB() = poZajemu(
        """{"serverContent":{"inputTranscription":{"text":"Dober dan, tukaj DPD"},"turnComplete":true}}""")

    private fun poZajemu(sporociloA: String) {
        val f = Fabrika()
        val konci = AtomicInteger(0)
        val prekinitve = AtomicInteger(0)
        val aObstal = CountDownLatch(1)
        val nadaljujA = CountDownLatch(1)
        val prvic = AtomicBoolean(true)
        val o = GeminiLiveOdjemalec(apiKljuc = Kljuc(kljuc), googleZeton = GoogleZeton { null }, projekt = { null },
            dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f,
            odgovorPaketa = { if (prvic.getAndSet(false)) { aObstal.countDown(); nadaljujA.await(3, TimeUnit.SECONDS) }; "Pustite ga pred vrati." })
        o.naKonecPogovora = { konci.incrementAndGet() }
        o.pripraviKlic()
        f.cakaj(1)
        val a = f.odprte[0]
        a.poslusalec.onOpen(a)
        a.poslusalec.onText("""{"setupComplete":{}}""")
        o.nastaviIzhod { }
        o.naPrekinitev = { prekinitve.incrementAndGet() }
        val nitA = Thread { a.poslusalec.onText(sporociloA) }
        nitA.start()
        assertTrue(aObstal.await(3, TimeUnit.SECONDS), "A je po zajemu seje")
        o.pripraviKlic()
        f.cakaj(2)
        val b = f.odprte[1]
        b.poslusalec.onOpen(b)
        b.poslusalec.onText("""{"setupComplete":{}}""") // pozdrav B tece: zvok klicatelja ne gre modelu do konca obrata B
        val zvokB = CopyOnWriteArrayList<ByteArray>()
        o.nastaviIzhod { zvokB += it }
        nadaljujA.countDown()
        nitA.join(3000)
        assertEquals(0, prekinitve.get(), "interrupted A je prekinil predvajanje v klicu B")
        o.vKlic(ByteArray(640))
        assertFalse(b.poslano.any { it.contains("audio/pcm") }, "turnComplete A je koncal pozdrav B (zvok klicatelja B gre modelu med pozdravom)")
        b.poslusalec.onText(zvokModela)
        assertTrue(zvokB.isNotEmpty(), "koncaj_klic A je utisal Lino v klicu B")
        b.poslusalec.onText("""{"serverContent":{"turnComplete":true}}""")
        Thread.sleep(GeminiLiveOdjemalec.KONEC_PO_OBRATU_MS + 300)
        assertEquals(0, konci.get(), "koncaj_klic A je koncal klic B")
        o.konecKlica()
    }

    /**
     * Casovnik konca klica A (upravicen koncaj_klic + turnComplete) ne sme porabiti zastavice koncaj_klic klica B (sprozikKonec: seja === s).
     * B se nato konca sam, ko pride njegov konec obrata.
     */
    @Test
    fun casovnikKoncaKlicaANeKoncaKlicaB() {
        val f = Fabrika()
        val konci = AtomicInteger(0)
        val o = GeminiLiveOdjemalec(apiKljuc = Kljuc(kljuc), googleZeton = GoogleZeton { null }, projekt = { null },
            dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f)
        o.naKonecPogovora = { konci.incrementAndGet() }
        val koncaj = """{"toolCall":{"functionCalls":[{"id":"k","name":"koncaj_klic","args":{}}]}}"""
        val konecObrata = """{"serverContent":{"turnComplete":true}}"""
        fun klic(n: Int): Vticnica {
            o.pripraviKlic()
            f.cakaj(n)
            val v = f.odprte[n - 1]
            v.poslusalec.onOpen(v)
            v.poslusalec.onText("""{"setupComplete":{}}""")
            o.nastaviIzhod { }
            return v
        }
        val a = klic(1)
        a.poslusalec.onText(koncaj)
        a.poslusalec.onText(konecObrata) // casovnik A: KONEC_PO_OBRATU_MS
        val b = klic(2)
        b.poslusalec.onText(koncaj) // zastavica klica B
        Thread.sleep(GeminiLiveOdjemalec.KONEC_PO_OBRATU_MS + 300)
        assertEquals(0, konci.get(), "casovnik klica A je koncal klic B")
        b.poslusalec.onText(konecObrata)
        Thread.sleep(GeminiLiveOdjemalec.KONEC_PO_OBRATU_MS + 300)
        assertEquals(1, konci.get(), "klic B se mora koncati po svojem koncu obrata")
        o.konecKlica()
    }

    /** Najdba 1, zvok: nit A obstane sredi oddaje zvoka (kljuka casovniZapis »prvi zvok«), zacne se B. Zvok A ne sme v izhod B. */
    @Test
    fun zvokANeGreVIzhodBPoPreverbi() {
        val f = Fabrika()
        val aObstal = CountDownLatch(1)
        val bZacel = CountDownLatch(1)
        val bZacelMedZvokomA = AtomicBoolean(false)
        val nitA = AtomicReference<Thread?>(null)
        val o = GeminiLiveOdjemalec(apiKljuc = Kljuc(kljuc), googleZeton = GoogleZeton { null }, projekt = { null },
            dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f,
            casovniZapis = { z ->
                if (z.startsWith("prvi zvok") && Thread.currentThread() === nitA.get()) {
                    aObstal.countDown()
                    if (bZacel.await(ZAMIK_MS, TimeUnit.MILLISECONDS)) bZacelMedZvokomA.set(true)
                }
            })
        o.pripraviKlic()
        f.cakaj(1)
        val a = f.odprte[0]
        a.poslusalec.onOpen(a)
        a.poslusalec.onText("""{"setupComplete":{}}""")
        val zvokA = CopyOnWriteArrayList<ByteArray>()
        o.nastaviIzhod { zvokA += it }
        val t = Thread { a.poslusalec.onText(zvokModela) }
        nitA.set(t)
        t.start()
        assertTrue(aObstal.await(3, TimeUnit.SECONDS), "A oddaja zvok")
        val zvokB = CopyOnWriteArrayList<ByteArray>()
        val nitB = Thread { o.pripraviKlic(); o.nastaviIzhod { zvokB += it }; bZacel.countDown() }
        nitB.start()
        t.join(3000); nitB.join(3000)
        assertTrue(zvokB.isEmpty(), "zvok klica A je sel v izhod klica B: ${zvokB.size} okvirjev (B zacel med zvokom A: ${bZacelMedZvokomA.get()})")
    }

    /** NALOGA-113d: casovnik konca klica A se sprozi po pripraviKlic klica B, a pred njegovim nastaviIzhod (seja je se A): klica B ne sme koncati. */
    @Test
    fun casovnikKoncaKlicaANeKoncaKlicaBMedPripravo() {
        val f = Fabrika()
        val konci = AtomicInteger(0)
        val o = GeminiLiveOdjemalec(apiKljuc = Kljuc(kljuc), googleZeton = GoogleZeton { null }, projekt = { null },
            dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f)
        o.naKonecPogovora = { konci.incrementAndGet() }
        o.pripraviKlic()
        f.cakaj(1)
        val a = f.odprte[0]
        a.poslusalec.onOpen(a)
        a.poslusalec.onText("""{"setupComplete":{}}""")
        o.nastaviIzhod { }
        a.poslusalec.onText("""{"toolCall":{"functionCalls":[{"id":"k","name":"koncaj_klic","args":{}}]}}""")
        a.poslusalec.onText("""{"serverContent":{"turnComplete":true}}""") // casovnik A: KONEC_PO_OBRATU_MS
        o.pripraviKlic() // B se pripravlja; nastaviIzhod se ni bil poklican
        Thread.sleep(GeminiLiveOdjemalec.KONEC_PO_OBRATU_MS + 400)
        assertEquals(0, konci.get(), "casovnik A je koncal klic B med njegovo pripravo")
        o.konecKlica()
    }
}
