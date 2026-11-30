package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * NALOGA-113: klic mora po zavrnitvi Vertexa (rokovanje WS 401/403 -> OkHttp onFailure brez onClosed, ali zaprtje po rokovanju)
 * takoj poskusiti kljuc Gemini in ta seja mora zares delati (setup poslan, ne zaprta sama od sebe). Lazna fabrika vrne povezavo
 * takoj, dogodke (onOpen/onError/onClose) pa sprozi preizkus POZNEJE, kot OkHttp na svoji niti.
 */
class Naloga113PonovitevPotiTest {
    private class Vticnica(val url: String, val poslusalec: WsPoslusalec) : WsPovezava {
        val poslano = CopyOnWriteArrayList<String>()
        @Volatile var zaprta = false
        override fun posiljiBesedilo(besedilo: String) { poslano += besedilo }
        override fun zapri(koda: Int, razlog: String) { zaprta = true }
        val vertex get() = url.contains("aiplatform")
    }

    private class Fabrika : WsFabrika {
        val odprte = CopyOnWriteArrayList<Vticnica>()
        override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava =
            Vticnica(url, poslusalec).also { odprte += it }
        fun cakaj(n: Int) { val t = System.currentTimeMillis() + 3000; while (odprte.size < n && System.currentTimeMillis() < t) Thread.sleep(5) }
    }

    private val kljuc = object : ShranjevalnikKljuca {
        override fun shrani(kljuc: KljucGemini) {}
        override fun preberi(): KljucGemini = KljucGemini("AIzaTestKljuc113000000000000000000000000")
        override fun izbrisi() {}
    }

    private fun odjemalec(f: Fabrika) = GeminiLiveOdjemalec(
        apiKljuc = kljuc,
        googleZeton = GoogleZeton { "zeton-113" },
        projekt = { "projekt-113" },
        dnevnik = DnevnikKlicev(PomnilniskaShramba()),
        wsFabrika = f,
    )

    private fun kljucDela(f: Fabrika) {
        f.cakaj(2)
        assertEquals(2, f.odprte.size, "po zavrnitvi Vertexa mora priti poskus s kljucem Gemini: ${f.odprte.map { it.url.take(40) }}")
        val k = f.odprte[1]
        assertTrue(!k.vertex, "drugi poskus je kljuc Gemini")
        k.poslusalec.onOpen(k)
        assertTrue(!k.zaprta, "seja s kljucem se ne sme zapreti sama (stanje ZAPRT ob ponovitvi)")
        assertTrue(k.poslano.any { it.contains("\"setup\"") }, "setup poslan na seji s kljucem")
        Thread.sleep(100)
        assertEquals(2, f.odprte.size, "brez dodatnih povezav")
    }

    @Test
    fun zavrnjenoRokovanjeVertexaMedPripravoPoskusiKljuc() {
        val f = Fabrika()
        val o = odjemalec(f)
        o.pripraviKlic()
        f.cakaj(1)
        val v = f.odprte[0]
        assertTrue(v.vertex, "prva pot je Vertex")
        v.poslusalec.onError(java.net.ProtocolException("Expected HTTP 101 response but was '401 Unauthorized'"))
        kljucDela(f)
    }

    @Test
    fun zaprtjeVertexaPoRokovanjuPoskusiKljucInSejaZivi() {
        val f = Fabrika()
        val o = odjemalec(f)
        o.pripraviKlic()
        f.cakaj(1)
        val v = f.odprte[0]
        v.poslusalec.onOpen(v)
        v.poslusalec.onClose(1008, "PERMISSION_DENIED")
        kljucDela(f)
    }

    @Test
    fun izidPotiZaZdravjeZavrnitevInSprejemNeOmrezje() {
        val f = Fabrika()
        val o = odjemalec(f)
        val izidi = CopyOnWriteArrayList<Pair<PotLive, Boolean>>()
        o.naIzidPoti = { p, ok, _ -> izidi += p to ok }
        o.pripraviKlic()
        f.cakaj(1)
        f.odprte[0].poslusalec.onError(java.net.ProtocolException("Expected HTTP 101 response but was '403 Forbidden'"))
        f.cakaj(2)
        val k = f.odprte[1]
        k.poslusalec.onOpen(k)
        k.poslusalec.onText("""{"setupComplete":{}}""")
        assertEquals(listOf(PotLive.VERTEX to false, PotLive.API_KLJUC to true), izidi.toList())
        // izpad omrezja sredi klica (po setupComplete) in pred njim ni zavrnitev poti
        k.poslusalec.onError(java.net.SocketException("Connection reset"))
        val f2 = Fabrika()
        val o2 = odjemalec(f2)
        val izidi2 = CopyOnWriteArrayList<Pair<PotLive, Boolean>>()
        o2.naIzidPoti = { p, ok, _ -> izidi2 += p to ok }
        o2.pripraviKlic()
        f2.cakaj(1)
        // preobremenitev ob rokovanju (429) ni trajna zavrnitev poti; omrezje tudi ne
        f2.odprte[0].poslusalec.onError(java.net.ProtocolException("Expected HTTP 101 response but was '429 Too Many Requests'"))
        f2.cakaj(2)
        assertEquals(2, izidi.size, "izpad omrezja po setupComplete ni nov izid")
        assertTrue(izidi2.isEmpty(), "omrezje ni zavrnitev: $izidi2")
        // zaprtje s strani streznika po rokovanju, pred setupComplete, s 1008 = zavrnitev
        val k2 = f2.odprte[1]
        k2.poslusalec.onOpen(k2)
        k2.poslusalec.onClose(1008, "API key not valid")
        assertEquals(listOf(PotLive.API_KLJUC to false), izidi2.toList())
        // omrezje pred setupComplete in preobremenitev (1011) nista zavrnitev; 404 ob rokovanju je
        for ((dogodek, pricakovano) in listOf<Pair<(WsPoslusalec, WsPovezava) -> Unit, List<Pair<PotLive, Boolean>>>>(
            { p: WsPoslusalec, _: WsPovezava -> p.onError(java.net.SocketException("Connection reset")) } to emptyList(),
            { p: WsPoslusalec, v: WsPovezava -> p.onOpen(v); p.onClose(1011, "Internal error") } to emptyList(),
            { p: WsPoslusalec, _: WsPovezava -> p.onError(java.net.ProtocolException("Expected HTTP 101 response but was '404 Not Found'")) } to listOf(PotLive.VERTEX to false),
        )) {
            val f3 = Fabrika()
            val o3 = odjemalec(f3)
            val izidi3 = CopyOnWriteArrayList<Pair<PotLive, Boolean>>()
            o3.naIzidPoti = { p, ok, _ -> izidi3 += p to ok }
            o3.pripraviKlic()
            f3.cakaj(1)
            dogodek(f3.odprte[0].poslusalec, f3.odprte[0])
            assertEquals(pricakovano, izidi3.toList())
        }
    }

    @Test
    fun zavrnjenaOsvezitevZetonaGreNaKljuc() {
        val f = Fabrika()
        val o = GeminiLiveOdjemalec(
            apiKljuc = kljuc, googleZeton = GoogleZeton { null }, projekt = { "projekt-113" },
            dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f,
        )
        o.pripraviKlic()
        f.cakaj(1)
        assertEquals(1, f.odprte.size)
        assertTrue(!f.odprte[0].vertex, "brez zetona Google naravnost kljuc Gemini")
    }

    @Test
    fun namernoZaprtjeStareSejeNeOdpreNove() {
        val f = Fabrika()
        val o = odjemalec(f)
        o.vKlic(ByteArray(640))
        f.cakaj(1)
        val v = f.odprte[0]
        v.poslusalec.onOpen(v)
        o.nastaviIzhod { } // ni predpriprave: stara seja se zapre namerno
        assertTrue(v.zaprta)
        v.poslusalec.onClose(1000, "Nov klic")
        Thread.sleep(100)
        assertEquals(1, f.odprte.size, "zaprtje stare seje ni napaka poti")
        o.vKlic(ByteArray(640))
        f.cakaj(2)
        assertTrue(f.odprte[1].vertex, "Vertex ni v premoru po namernem zaprtju")
    }

    @Test
    fun obePotiZavrnjeniNatankoDvaPoskusaBrezZanke() {
        val f = Fabrika()
        val o = odjemalec(f)
        o.pripraviKlic()
        f.cakaj(1)
        f.odprte[0].poslusalec.onError(java.net.ProtocolException("401"))
        f.cakaj(2)
        val k = f.odprte[1]
        k.poslusalec.onError(java.net.ProtocolException("403"))
        // OkHttp ne poklice obeh, a lazna fabrika iz GeminiLiveOdjemalecTest ju: drugi dogodek iste vticnice ne sme ponoviti
        k.poslusalec.onClose(1006, "")
        Thread.sleep(150)
        assertEquals(2, f.odprte.size, "Vertex + kljuc, nato konec (obe poti v premoru)")
    }
}
