package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.GoogleOAuth
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.GoogleZetonOsvezevalnik
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.OdgovorHttp
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.PomnilniskiShranjevalnik
import si.safeer.lina.samostojna.Prenos
import si.safeer.lina.samostojna.UsmerjanjeObrata
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Po neuspelem klicu je glasovna pot v premoru 5 do 30 minut. Nova prijava Google ali nov kljuc ga konca: sicer bi se Lina po popravku
 * se do pol ure ne oglasila, zaslon pa bi kazal, da je vse v redu (28. 12. 2026).
 */
class NovDostop2812Test {
    private object BrezPovezave : WsFabrika {
        override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava = throw java.io.IOException("ni povezave")
    }

    /** Googlov streznik zetonov: prijava »stara« je potekla. */
    private object Google : Prenos {
        override fun get(url: String, glave: Map<String, String>, casMs: Long): OdgovorHttp = error("ni v rabi")
        override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp =
            if ("refresh_token=stara" in telo) OdgovorHttp(400, """{"error":"invalid_grant"}""") else OdgovorHttp(200, """{"access_token":"a","expires_in":3600}""")
    }

    private fun pocakaj(kaj: String, pogoj: () -> Boolean) {
        val rok = System.currentTimeMillis() + 3000
        while (!pogoj() && System.currentTimeMillis() < rok) Thread.sleep(10)
        assertTrue(pogoj(), kaj)
    }

    private fun kljuc(v: String) = PomnilniskiShranjevalnik().apply { shrani(KljucGemini(v)) }
    private fun dnevnik() = DnevnikKlicev(PomnilniskaShramba())
    private fun gemini(kljuc: PomnilniskiShranjevalnik = PomnilniskiShranjevalnik(), zeton: GoogleZeton = GoogleZeton { null }, projekt: () -> String? = { null }) =
        GeminiLiveOdjemalec(apiKljuc = kljuc, googleZeton = zeton, projekt = projekt, dnevnik = dnevnik(), wsFabrika = BrezPovezave)

    @Test fun `nova prijava Google konca premor, ista prijava ne`() {
        val prijava = kljuc("stara")
        var projekt: String? = "p"
        val osvezevalnik = GoogleZetonOsvezevalnik(prijava, Google)
        val g = gemini(zeton = osvezevalnik, projekt = { projekt })
        assertTrue(g.imaPotLive())
        g.pripraviKlic()
        pocakaj("po zavrnjeni prijavi je pot v premoru") { !g.imaPotLive() }
        g.konecKlica()
        prijava.shrani(KljucGemini("stara"))
        assertFalse(g.imaPotLive(), "ista prijava")
        osvezevalnik.novaPrijava(GoogleOAuth.Zetona("dostop", "nova", 3600)) { projekt = null }
        projekt = "p"
        assertTrue(g.imaPotLive(), "nova prijava")
    }

    /** Klic med prijavo, ko je zeton ze shranjen, projekt pa se ne: ta neuspeh ne sme veljati za koncano prijavo. */
    @Test fun `neuspeh med prijavo ne velja za prijavo z izbranim projektom`() {
        var projekt: String? = null
        val g = gemini(zeton = GoogleZetonOsvezevalnik(kljuc("nova"), Google), projekt = { projekt })
        g.pripraviKlic()
        pocakaj("brez projekta ni poti") { !g.imaPotLive() }
        projekt = "p"
        assertTrue(g.imaPotLive())
    }

    @Test fun `nov kljuc Gemini konca premor, isti ne`() {
        val k = kljuc("AIza" + "a".repeat(35))
        val g = gemini(kljuc = k)
        g.pripraviKlic()
        pocakaj("po padli povezavi je pot v premoru") { !g.imaPotLive() }
        k.shrani(KljucGemini("AIza" + "a".repeat(35)))
        assertFalse(g.imaPotLive(), "isti kljuc")
        k.shrani(KljucGemini("AIza" + "b".repeat(35)))
        assertTrue(g.imaPotLive(), "nov kljuc")
    }

    /** Dobroimetje je dopolnjeno, kljuc je isti: ponudnik ga ob shranjevanju spet sprejme. */
    @Test fun `znova potrjen kljuc Gemini konca premor`() {
        val g = gemini(kljuc = kljuc("AIza" + "a".repeat(35)))
        g.pripraviKlic()
        pocakaj("pot je v premoru") { !g.imaPotLive() }
        g.koncajPremorKljuca()
        assertTrue(g.imaPotLive())
    }

    /** Klic se odpoveduje s starim dostopom, uporabnik pa medtem vpise novega: neuspeh starega ne sme ustaviti novega. */
    @Test fun `dostop, vpisan med klicem, neuspeha starega ne podeduje`() {
        val poslusalci = java.util.concurrent.CopyOnWriteArrayList<WsPoslusalec>()
        val pocasna = object : WsFabrika {
            override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
                poslusalci += poslusalec
                return object : WsPovezava { override fun posiljiBesedilo(besedilo: String) {}; override fun zapri(koda: Int, razlog: String) {} }
            }
        }
        val star = "AIza" + "a".repeat(35)
        val k = kljuc(star)
        val izidi = java.util.concurrent.CopyOnWriteArrayList<Triple<PotLive, Boolean, String?>>()
        val g = GeminiLiveOdjemalec(apiKljuc = k, googleZeton = GoogleZeton { null }, projekt = { null }, dnevnik = dnevnik(), wsFabrika = pocasna)
        g.naIzidPoti = { pot, sprejeta, dostop -> izidi += Triple(pot, sprejeta, dostop) }
        g.pripraviKlic()
        pocakaj("povezava s starim kljucem") { poslusalci.size == 1 }
        k.shrani(KljucGemini("AIza" + "b".repeat(35)))
        poslusalci[0].onError(java.net.ProtocolException("Expected HTTP 101 response but was '403 Forbidden'"))
        assertTrue(g.imaPotLive())
        assertEquals(Triple(PotLive.API_KLJUC, false, UsmerjanjeObrata.odtis(star) as String?), izidi.single(), "zavrnjen je star kljuc")
        // enako sprejem: kljuc, vpisan po povezavi, ni sprejet, dokler ga klic ne uporabi
        val drugi = "AIza" + "b".repeat(35)
        g.konecKlica(); izidi.clear()
        val prej = poslusalci.size
        g.pripraviKlic()
        pocakaj("povezava z novim kljucem") { poslusalci.size == prej + 1 }
        k.shrani(KljucGemini("AIza" + "c".repeat(35)))
        poslusalci.last().onOpen(object : WsPovezava { override fun posiljiBesedilo(besedilo: String) {}; override fun zapri(koda: Int, razlog: String) {} })
        poslusalci.last().onText("""{"setupComplete":{}}""")
        assertEquals(Triple(PotLive.API_KLJUC, true, UsmerjanjeObrata.odtis(drugi) as String?), izidi.single(), "sprejet je kljuc, ki ga je klic uporabil")
    }

    /** Zdravje loci zavrnjeno prijavo od nove samo, ce klic pove, s katero ni uspel. */
    @Test fun `zavrnitev Vertexa pove, za katero prijavo in projekt velja`() {
        val izidi = java.util.concurrent.CopyOnWriteArrayList<Pair<PotLive, String?>>()
        val zavrne = object : WsFabrika {
            override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
                Thread { poslusalec.onError(java.net.ProtocolException("Expected HTTP 101 response but was '403 Forbidden'")) }.start()
                return object : WsPovezava { override fun posiljiBesedilo(besedilo: String) {}; override fun zapri(koda: Int, razlog: String) {} }
            }
        }
        val zeton = GoogleZetonOsvezevalnik(kljuc("nova"), Google)
        val g = GeminiLiveOdjemalec(apiKljuc = PomnilniskiShranjevalnik(), googleZeton = zeton, projekt = { "p" }, dnevnik = dnevnik(), wsFabrika = zavrne)
        g.naIzidPoti = { pot, _, dostop -> izidi += pot to dostop }
        g.pripraviKlic()
        pocakaj("zavrnitev") { izidi.isNotEmpty() }
        assertEquals(PotLive.VERTEX to odtisVertexa(zeton, "p") as String?, izidi.first())
        assertTrue(odtisVertexa(zeton, "p") != odtisVertexa(zeton, "q"), "drug projekt je drug dostop")
        assertTrue(odtisVertexa(zeton, "p") != odtisVertexa(GoogleZetonOsvezevalnik(kljuc("stara"), Google), "p"), "druga prijava je drug dostop")
    }

    @Test fun `kljuc, ki ga ponudnik ob shranjevanju spet sprejme, ni vec izlocen`() {
        val z = si.safeer.lina.samostojna.IzlocitveKljucev
        try {
            z.izloci("claude", "a", 401); z.izloci("claude", "b", 401)
            z.sprosti("claude", "a")
            assertEquals(false to true, z.jeIzlocen("claude", "a") to z.jeIzlocen("claude", "b"))
            assertTrue(z.izloci("claude", "a", 401), "nova zavrnitev spet obvesti")
        } finally { z.pocisti() }
    }

    /** Zavrnjen kljuc ali prazno dobroimetje ostane povedan tudi po premoru poti; prehodna napaka ni zavrnitev, uspeh jo pobrise. */
    @Test fun `OpenAI pove, da je kljuc zavrnjen ali da spet dela`() {
        val poslusalci = java.util.concurrent.CopyOnWriteArrayList<WsPoslusalec>()
        val f = object : WsFabrika {
            override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
                poslusalci += poslusalec
                return object : WsPovezava { override fun posiljiBesedilo(besedilo: String) {}; override fun zapri(koda: Int, razlog: String) {} }.also(poslusalec::onOpen)
            }
        }
        val k = "sk-test-izmisljen-0123456789"
        val izidi = java.util.concurrent.CopyOnWriteArrayList<Pair<Boolean, String?>>()
        val o = OpenAiRealtimeOdjemalec(kljuc = kljuc(k), dnevnik = dnevnik(), wsFabrika = f)
        o.naIzidPoti = { sprejeta, odtis -> izidi += sprejeta to odtis }
        fun klic(dogodek: WsPoslusalec.() -> Unit): List<Pair<Boolean, String?>> {
            izidi.clear()
            val prej = poslusalci.size
            o.pripraviKlic()
            pocakaj("povezava") { poslusalci.size == prej + 1 }
            Thread.sleep(30)
            poslusalci.last().dogodek()
            o.konecKlica()
            return izidi.toList()
        }
        fun napaka(vrsta: String, koda: String) = klic { onText("""{"type":"error","error":{"type":"$vrsta","code":"$koda","message":"x"}}""") }
        val ne = listOf(false to UsmerjanjeObrata.odtis(k) as String?); val da = listOf(true to UsmerjanjeObrata.odtis(k) as String?)
        assertEquals(ne, napaka("invalid_request_error", "invalid_api_key"))
        assertEquals(ne, napaka("insufficient_quota", "insufficient_quota"))
        assertEquals(emptyList(), napaka("server_error", "server_error"))
        assertEquals(emptyList(), napaka("rate_limit_error", "rate_limit_exceeded"))
        fun rokovanje(odgovor: String) = klic { onError(java.net.ProtocolException("Expected HTTP 101 response but was '$odgovor'")) }
        assertEquals(ne, rokovanje("401 Unauthorized"))
        assertEquals(emptyList(), rokovanje("429 Too Many Requests"))
        assertEquals(emptyList(), klic { onError(java.io.IOException("brez povezave")) })
        val zvok = """{"type":"response.output_audio.delta","delta":"${java.util.Base64.getEncoder().encodeToString(ByteArray(4800))}"}"""
        assertEquals(da, klic { onText("""{"type":"session.updated"}"""); onText(zvok); onText(zvok) }, "enkrat na klic")
        assertEquals(da, klic { onText(zvok); onText("""{"type":"error","error":{"message":"sredi pogovora"}}""") }, "napaka, ko Lina ze govori, ni zavrnitev")
    }

    @Test fun `nov kljuc OpenAI konca premor in njegovo podvajanje, isti ne`() {
        var zdaj = 1_000_000L
        val k = kljuc("sk-test-izmisljen-a")
        val o = OpenAiRealtimeOdjemalec(kljuc = k, dnevnik = dnevnik(), wsFabrika = BrezPovezave, ura = { zdaj })
        fun neuspeh() { o.pripraviKlic(); pocakaj("po padli povezavi je pot v premoru") { !o.imaPot() } }
        neuspeh()
        zdaj += 300_000L
        assertTrue(o.imaPot(), "prvi premor je 300 s")
        neuspeh()
        zdaj += 300_000L
        k.shrani(KljucGemini("sk-test-izmisljen-a"))
        assertFalse(o.imaPot(), "isti kljuc: drugi premor je 600 s")
        k.shrani(KljucGemini("sk-test-izmisljen-b"))
        assertTrue(o.imaPot(), "nov kljuc")
        neuspeh()
        zdaj += 300_000L
        assertTrue(o.imaPot(), "novemu kljucu se neuspehi starega ne stejejo")
        neuspeh()
        assertEquals(600_000L, o.premorMs())
        o.koncajPremor()
        assertTrue(o.imaPot(), "uporabnik je kljuc potrdil znova")
        assertEquals(0L, o.premorMs())
        neuspeh()
        assertEquals(300_000L, o.premorMs(), "prejsnji neuspehi se po potrditvi ne stejejo")
        zdaj += 300_000L
        k.izbrisi()
        assertFalse(o.imaPot(), "brez kljuca ni poti")
    }

    @Test fun `premor velja za dostop, s katerim pot ni delovala`() {
        var zdaj = 0L
        var dostop: String? = "a"
        val i = IzbiraPotiLive(naVoljo = { it == PotLive.VERTEX }, ura = { zdaj }, dostop = { dostop })
        i.neuspeh(PotLive.VERTEX); zdaj += 300; i.neuspeh(PotLive.VERTEX); zdaj += 300
        assertEquals(null, i.izberi(), "drugi premor istega dostopa je 600 s")
        dostop = "b"
        assertEquals(PotLive.VERTEX, i.izberi())
        i.neuspeh(PotLive.VERTEX); zdaj += 299
        assertEquals(null, i.izberi(), "tudi nov dostop ima premor po svojem neuspehu")
        zdaj += 1
        assertEquals(PotLive.VERTEX, i.izberi(), "neuspehi starega dostopa se mu ne stejejo")
    }
}
