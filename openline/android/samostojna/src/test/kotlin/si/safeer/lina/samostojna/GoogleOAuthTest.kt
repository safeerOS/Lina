package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class GoogleOAuthTest {
    class Lazen(private val odg: List<OdgovorHttp>) : Prenos {
        val telesa = mutableListOf<String>()
        val glave = mutableListOf<Map<String, String>>()
        val naslovi = mutableListOf<String>()
        override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp {
            naslovi += url; this.glave += glave; telesa += telo
            return odg[minOf(telesa.size - 1, odg.size - 1)]
        }
    }

    @Test
    fun `izziv S256 ustreza vzorcu iz RFC 7636`() {
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", GoogleOAuth.izzivIzPreverjalnika("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
    }

    @Test
    fun `naslov prijave je vgrajen Googlov, z izzivom in stanjem, brez preverjalnika`() {
        val z = GoogleOAuth.zacni()
        assertTrue(z.naslov.startsWith("https://accounts.google.com/o/oauth2/v2/auth?"))
        assertTrue(z.naslov.contains("code_challenge=" + GoogleOAuth.izzivIzPreverjalnika(z.preverjalnik)))
        assertTrue(z.naslov.contains("state=" + z.stanje) && z.naslov.contains("code_challenge_method=S256"))
        assertFalse(z.naslov.contains(z.preverjalnik), "preverjalnik ne sme v naslov")
        assertTrue(z.preverjalnik.length in 43..128)
        assertNotEquals(z.preverjalnik, GoogleOAuth.zacni().preverjalnik)
    }

    private val shema = GoogleOAuth.SHEMA

    @Test
    fun `koda se sprejme samo z nasim stanjem, shemo in potjo`() {
        assertEquals("4/abc", GoogleOAuth.kodaIzPovezave("$shema:/oauth2redirect?state=S1&code=4%2Fabc&scope=x", "S1"))
        assertNull(GoogleOAuth.kodaIzPovezave("$shema:/oauth2redirect?state=TUJ&code=4%2Fabc", "S1"), "tuje stanje")
        assertNull(GoogleOAuth.kodaIzPovezave("$shema:/oauth2redirect?code=4%2Fabc", "S1"), "brez stanja")
        assertNull(GoogleOAuth.kodaIzPovezave("tuja.shema:/oauth2redirect?state=S1&code=c", "S1"), "tuja shema")
        assertNull(GoogleOAuth.kodaIzPovezave("$shema:/drugo?state=S1&code=c", "S1"), "druga pot")
        assertNull(GoogleOAuth.kodaIzPovezave("$shema:/oauth2redirect?state=S1&error=access_denied", "S1"), "napaka Googla")
    }

    @Test
    fun `zamenjava kode poslje obrazec brez skrivnosti in razbere zetona`() {
        val p = Lazen(listOf(OdgovorHttp(200, """{"access_token":"ya29.a","refresh_token":"1//r","expires_in":3599}""")))
        val z = GoogleOAuth.zamenjajKodo(p, "4/abc", "prev")!!
        assertEquals("ya29.a", z.dostop); assertEquals("1//r", z.osvezitveni); assertEquals(3599, z.potecePoS)
        assertEquals("https://oauth2.googleapis.com/token", p.naslovi[0])
        assertEquals("application/x-www-form-urlencoded", p.glave[0]["Content-Type"])
        assertTrue(p.telesa[0].contains("code_verifier=prev") && p.telesa[0].contains("grant_type=authorization_code"))
        assertFalse(p.telesa[0].contains("client_secret"))
    }

    @Test
    fun `zavrnjena zamenjava ali neveljaven odgovor da null`() {
        assertNull(GoogleOAuth.zamenjajKodo(Lazen(listOf(OdgovorHttp(400, """{"error":"invalid_grant"}"""))), "c", "p"))
        assertNull(GoogleOAuth.zamenjajKodo(Lazen(listOf(OdgovorHttp(200, "ni json"))), "c", "p"))
        assertNull(GoogleOAuth.zamenjajKodo(Lazen(listOf(OdgovorHttp(200, """{"expires_in":5}"""))), "c", "p"))
    }

    @Test
    fun `osvezevalnik hrani zeton, osvezi pred iztekom in po preklicu zahteva novo prijavo`() {
        var cas = 1_000_000L
        val shramba = PomnilniskiShranjevalnik()
        val p = Lazen(listOf(OdgovorHttp(200, """{"access_token":"ya29.nov","expires_in":3600}"""), OdgovorHttp(400, """{"error":"invalid_grant"}""")))
        val o = GoogleZetonOsvezevalnik(shramba, p) { cas }
        assertNull(o.zeton(), "brez prijave ni zetona")
        assertFalse(o.prijavljen())
        o.nastavi(GoogleOAuth.Zetona("ya29.star", "1//r", 3600))
        assertTrue(o.prijavljen())
        assertEquals("ya29.star", o.zeton()); assertEquals(0, p.telesa.size, "veljaven zeton se ne osvezuje")
        cas += 3_600_000L - 30_000L // manj kot 60 s do izteka
        assertEquals("ya29.nov", o.zeton()); assertTrue(p.telesa[0].contains("refresh_token=1%2F%2Fr"))
        assertEquals("1//r", shramba.preberi()!!.izpostavi(), "osvezitveni ostane, ce ga Google ne zamenja")
        cas += 4_000_000L
        assertNull(o.zeton(), "preklican osvezitveni: nova prijava")
    }

    @Test
    fun `naloga 93 preverba prijave loci zavrnjeno od neznanega in ne klice modela`() {
        val ok = Lazen(listOf(OdgovorHttp(200, """{"access_token":"ya29.x","expires_in":3600}""")))
        assertEquals(GoogleOAuth.IzidPreverbe.VELJA, GoogleOAuth.preveriPrijavo(ok, "1//r").first)
        assertEquals(listOf(GoogleOAuth.NASLOV_ZETONA), ok.naslovi, "samo osvezitev zetona, nikoli model")
        assertEquals(GoogleOAuth.IzidPreverbe.ZAVRNJENO, GoogleOAuth.preveriPrijavo(Lazen(listOf(OdgovorHttp(400, """{"error":"invalid_grant"}"""))), "r").first)
        assertEquals(GoogleOAuth.IzidPreverbe.NEZNANO, GoogleOAuth.preveriPrijavo(Lazen(listOf(OdgovorHttp(401, """{"error":"invalid_client"}"""))), "r").first, "napaka odjemalca ni potek prijave")
        assertEquals(GoogleOAuth.IzidPreverbe.NEZNANO, GoogleOAuth.preveriPrijavo(Lazen(listOf(OdgovorHttp(400, """{"error":"invalid_request"}"""))), "r").first)
        assertEquals(GoogleOAuth.IzidPreverbe.NEZNANO, GoogleOAuth.preveriPrijavo(Lazen(listOf(OdgovorHttp(400, "ni json"))), "r").first)
        for (k in listOf(500, 503, 429)) assertEquals(GoogleOAuth.IzidPreverbe.NEZNANO, GoogleOAuth.preveriPrijavo(Lazen(listOf(OdgovorHttp(k, ""))), "r").first, "koda $k")
        val brez = object : Prenos {
            override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp = throw java.io.IOException("brez omrezja")
        }
        assertEquals(GoogleOAuth.IzidPreverbe.NEZNANO, GoogleOAuth.preveriPrijavo(brez, "r").first)
    }

    @Test
    fun `naloga 93 rok osvezitvenega zetona se razbere in osvezevalnik preveri brez odjave`() {
        val z = GoogleOAuth.zamenjajKodo(Lazen(listOf(OdgovorHttp(200, """{"access_token":"a","refresh_token":"r","expires_in":3599,"refresh_token_expires_in":604799}"""))), "c", "p")!!
        assertEquals(604799L, z.osvezitveniPotecePoS)
        assertNull(GoogleOAuth.zamenjajKodo(Lazen(listOf(OdgovorHttp(200, """{"access_token":"a","refresh_token":"r","expires_in":1}"""))), "c", "p")!!.osvezitveniPotecePoS)
        val shramba = PomnilniskiShranjevalnik()
        val o = GoogleZetonOsvezevalnik(shramba, Lazen(listOf(OdgovorHttp(400, """{"error":"invalid_grant"}"""))))
        assertEquals(GoogleOAuth.IzidPreverbe.NEZNANO, o.preveri(), "brez prijave ni kaj preveriti")
        o.nastavi(GoogleOAuth.Zetona("a", "r", 60))
        assertEquals(GoogleOAuth.IzidPreverbe.ZAVRNJENO, o.preveri())
        assertTrue(o.prijavljen(), "preverba ne odjavi: uporabnik vidi napako in se prijavi znova")
    }

    @Test
    fun `G3 zamenjava kode brez osvezitvenega zetona je zavrnjena`() {
        assertNull(GoogleOAuth.zamenjajKodo(Lazen(listOf(OdgovorHttp(200, """{"access_token":"a","expires_in":3599}"""))), "c", "p"))
        assertNull(GoogleOAuth.zamenjajKodo(Lazen(listOf(OdgovorHttp(200, """{"access_token":"a","refresh_token":"","expires_in":3599}"""))), "c", "p"))
    }

    @Test
    fun `G4 prazen refresh_token pri osvezitvi ne prepise veljavnega`() {
        var cas = 1_000_000L
        val shramba = PomnilniskiShranjevalnik()
        val o = GoogleZetonOsvezevalnik(shramba, Lazen(listOf(OdgovorHttp(200, """{"access_token":"ya29.nov","refresh_token":"","expires_in":3600}""")))) { cas }
        o.nastavi(GoogleOAuth.Zetona("ya29.star", "1//r", 60))
        cas += 60_000L
        assertEquals("ya29.nov", o.zeton())
        assertEquals("1//r", shramba.preberi()!!.izpostavi())
    }

    @Test
    fun `obticala zahteva pri Googlu ne zadrzi naslednjega klica`() {
        for (obtici in listOf<(GoogleZetonOsvezevalnik) -> Unit>({ it.zeton() }, { it.preveri() })) {
            val vZahtevi = java.util.concurrent.CountDownLatch(1); val spusti = java.util.concurrent.CountDownLatch(1)
            val zahtev = java.util.concurrent.atomic.AtomicInteger()
            val o = GoogleZetonOsvezevalnik(PomnilniskiShranjevalnik(), object : Prenos {
                override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp {
                    val n = zahtev.incrementAndGet()
                    if (n == 1) { vZahtevi.countDown(); spusti.await(10, java.util.concurrent.TimeUnit.SECONDS) }
                    return OdgovorHttp(200, """{"access_token":"ya29.$n","expires_in":3600}""")
                }
            }) { 1_000_000L }
            o.nastavi(GoogleOAuth.Zetona("star", "1//r", 0))
            val prvi = Thread { obtici(o) }.apply { isDaemon = true; start() }
            assertTrue(vZahtevi.await(3, java.util.concurrent.TimeUnit.SECONDS))
            var drugi: String? = null
            Thread { drugi = o.zeton() }.apply { isDaemon = true; start(); join(3000) }
            assertEquals("ya29.2", drugi)
            assertTrue(prvi.isAlive, "prva zahteva se vedno caka")
            spusti.countDown()
        }
    }

    @Test
    fun `G10 odjava caka na zaklep uskladitve kljucev`() {
        val shramba = PomnilniskiShranjevalnik()
        val o = GoogleZetonOsvezevalnik(shramba, Lazen(listOf(OdgovorHttp(200, "{}"))))
        o.nastavi(GoogleOAuth.Zetona("a", "r", 60))
        val nit: Thread
        synchronized(SinhronKljucev.zaklep) {
            nit = Thread { o.odjava() }.also { it.start() }
            nit.join(300)
            assertNotNull(shramba.preberi(), "odjava je izbrisala mimo zaklepa uskladitve")
        }
        nit.join(5000)
        assertNull(shramba.preberi())
    }

    @Test
    fun `odjava izbrise osvezitveni zeton`() {
        val shramba = PomnilniskiShranjevalnik()
        val o = GoogleZetonOsvezevalnik(shramba, Lazen(listOf(OdgovorHttp(200, "{}"))))
        o.nastavi(GoogleOAuth.Zetona("a", "r", 60)); o.odjava()
        assertNull(shramba.preberi()); assertNull(o.zeton())
    }

    @Test
    fun `brez povezave osvezevalnik ne odjavi uporabnika`() {
        val shramba = PomnilniskiShranjevalnik()
        val p = object : Prenos {
            override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp = throw java.io.IOException("brez omrezja")
        }
        var cas = 0L
        val o = GoogleZetonOsvezevalnik(shramba, p) { cas }
        o.nastavi(GoogleOAuth.Zetona("a", "r", 60))
        cas += 10_000_000L
        assertThrows(java.io.IOException::class.java) { o.zeton() }
        assertTrue(o.prijavljen(), "osvezitveni zeton ostane")
        val v = VertexOdjemalec(o, { "my-first-project-12345" }, prenos = p).poslji(emptyList(), "")
        assertEquals("Brez povezave", (v as Rezultat.Napaka).sporocilo)
    }

    @Test
    fun `prijava z racunalnika se osvezi s svojim odjemalcem in ga ob zamenjavi zetona obdrzi`() {
        var cas = 1_000_000L
        val shramba = PomnilniskiShranjevalnik()
        shramba.shrani(KljucGemini("1//racunalnik|123-abc.apps.googleusercontent.com|skrivnost-x"))
        val p = Lazen(listOf(OdgovorHttp(200, """{"access_token":"ya29.a","expires_in":3600}"""), OdgovorHttp(200, """{"access_token":"ya29.b","refresh_token":"1//nov","expires_in":3600}""")))
        val o = GoogleZetonOsvezevalnik(shramba, p) { cas }
        assertEquals("ya29.a", o.zeton())
        assertEquals("client_id=123-abc.apps.googleusercontent.com&refresh_token=1%2F%2Fracunalnik&grant_type=refresh_token", p.telesa[0], "pregled 867517b9, 3: brez client_secret")
        assertEquals("1//racunalnik|123-abc.apps.googleusercontent.com|skrivnost-x", shramba.preberi()!!.izpostavi())
        cas += 3_600_000L
        assertEquals("ya29.b", o.zeton())
        assertEquals("1//nov|123-abc.apps.googleusercontent.com", shramba.preberi()!!.izpostavi(), "zamenjan zeton obdrzi odjemalca, ne skrivnosti")
        // nova prijava na telefonu (lastni odjemalec, brez skrivnosti) odjemalca racunalnika ne podeduje
        o.nastavi(GoogleOAuth.Zetona("ya29.c", "1//telefon", 3600))
        assertEquals("1//telefon", shramba.preberi()!!.izpostavi())
        assertFalse(GoogleOAuth.teloOsvezitve("1//telefon").contains("client_secret"))
        // uskladitev zamenja prijavo mimo tega primerka: predpomnjen zeton prejsnjega racuna ne velja vec; po odjavi ni zetona
        assertEquals("ya29.c", o.zeton())
        shramba.shrani(KljucGemini("1//drug-racun"))
        assertEquals("ya29.b", o.zeton(), "nova prijava se osvezi (lazni prenos vrne zadnji odgovor)")
        shramba.izbrisi()
        assertNull(o.zeton())
        assertTrue(GoogleOAuth.teloOsvezitve("1//telefon").startsWith("client_id=" + java.net.URLEncoder.encode(GoogleOAuth.ID_ODJEMALCA, "UTF-8") + "&refresh_token="))
    }

    @Test
    fun `prijava zamenjana med osvezitvijo - odgovor stare prijave se ne shrani cez novo in je ne odjavi`() {
        val shramba = PomnilniskiShranjevalnik()
        shramba.shrani(KljucGemini("1//stara"))
        val telesa = ArrayList<String>()
        // prvi klic: uskladitev med zahtevo zamenja prijavo, Google staro zavrne z zamenjanim zetonom; drugi klic je ze za novo prijavo
        val p = object : Prenos {
            override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp {
                telesa.add(telo)
                if (telesa.size == 1) { shramba.shrani(KljucGemini("1//nova")); return OdgovorHttp(200, """{"access_token":"ya29.stara","refresh_token":"1//stara-2","expires_in":3600}""") }
                return OdgovorHttp(200, """{"access_token":"ya29.nova","expires_in":3600}""")
            }
        }
        val o = GoogleZetonOsvezevalnik(shramba, p) { 1_000_000L }
        assertEquals("ya29.nova", o.zeton())
        assertEquals("1//nova", shramba.preberi()!!.izpostavi(), "zamenjan zeton stare prijave ne prepise nove")
        assertTrue(telesa[1].contains("refresh_token=1%2F%2Fnova"))
        // zavrnjena stara prijava (invalid_grant) ne pomeni, da je nova zavrnjena
        val shramba2 = PomnilniskiShranjevalnik()
        shramba2.shrani(KljucGemini("1//stara"))
        var klic = 0
        val p2 = object : Prenos {
            override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp {
                klic += 1
                if (klic == 1) { shramba2.shrani(KljucGemini("1//nova")); return OdgovorHttp(400, """{"error":"invalid_grant"}""") }
                return OdgovorHttp(200, """{"access_token":"ya29.nova","expires_in":3600}""")
            }
        }
        assertEquals("ya29.nova", GoogleZetonOsvezevalnik(shramba2, p2) { 1_000_000L }.zeton())
    }

    @Test
    fun `uskladitev vpise prijavo med primerjavo in zapisom zamenjanega zetona - zapis uskladitve ostane`() {
        // CodeRabbit (razsodba 6): primerjava »shranjeno == os« in zapis zamenjanega osvezitvenega zetona tecejo pod zaklepom
        // uskladitve kljucev (SinhronKljucev), sicer zamenjan zeton stare prijave prepise prijavo, ki jo je uskladitev vpisala vmes
        val prijava = PomnilniskiShranjevalnik().apply { shrani(KljucGemini("1//stara")) }
        val jaz = "n-aaaaaaaaaaaaaaaa"
        val usk = ShrambaUskladitve(PomnilniskiShranjevalnik())
        val z = ZapisKljuca("0123456789abcdef", "gemini", "Druga prijava", 5, jaz, false, "", "AIzaTESTkljuc-ena-1111")
        usk.shrani(usk.preberi()!!.let { it.copy(stanje = StanjeKljucev(listOf(z))) })
        // »Uporabi« v uskladitvi: lazno mesto vpise drugo prijavo v shrambo, ki jo bere osvezevalnik
        val sloti = object : SlotiKljucev {
            override fun preberi(): Map<String, String> = emptyMap()
            override fun zapisi(ponudnik: String, vrednost: String?) { prijava.shrani(KljucGemini("1//nova")) }
        }
        var branj = 0
        var uskladitev: Thread? = null
        val shramba = object : ShranjevalnikKljuca {
            override fun preberi(): KljucGemini? = prijava.preberi().also {
                // drugo branje = primerjava po odgovoru Googla: uskladitev na drugi niti hkrati poskusi vpisati drugo prijavo
                if (++branj == 2) uskladitev = Thread { SinhronKljucev.uporabi(usk, sloti, jaz, 6, z.id) }.also { t -> t.start(); t.join(2000) }
            }
            override fun shrani(k: KljucGemini) = prijava.shrani(k)
            override fun izbrisi() = prijava.izbrisi()
        }
        val p = Lazen(listOf(OdgovorHttp(200, """{"access_token":"ya29.a","refresh_token":"1//stara-2","expires_in":3600}""")))
        assertEquals("ya29.a", GoogleZetonOsvezevalnik(shramba, p) { 1_000_000L }.zeton())
        val t = uskladitev!!
        t.join(5000)
        assertFalse(t.isAlive, "uskladitev se je koncala")
        assertEquals("1//nova", prijava.preberi()!!.izpostavi(), "zamenjan zeton stare prijave ne prepise prijave, ki jo je vmes vpisala uskladitev")
    }

    @Test
    fun `nova prijava na telefonu caka zaklep uskladitve - izmenjava je ne prepise sredi zapisa`() {
        // slepi pregled delte c0f435e9, najdba 2: izpraznitev projekta in zapis novega zetona tecejo pod SinhronKljucev.zaklep
        val prijava = PomnilniskiShranjevalnik().apply { shrani(KljucGemini("1//stara")) }
        val g = GoogleZetonOsvezevalnik(prijava, Lazen(emptyList())) { 1_000_000L }
        var projektIzpraznjen = false
        val zaklenjeno = java.util.concurrent.CountDownLatch(1)
        val sprosti = java.util.concurrent.CountDownLatch(1)
        // niti so demonske in zaklep se sprosti v finally: padec preizkusa ne sme pustiti zaklenjenega SinhronKljucev.zaklep (CI je obvisel)
        val izmenjava = Thread { synchronized(SinhronKljucev.zaklep) { zaklenjeno.countDown(); sprosti.await(5, java.util.concurrent.TimeUnit.SECONDS) } }.apply { isDaemon = true; start() }
        zaklenjeno.await()
        val prijavaNit = Thread { g.novaPrijava(GoogleOAuth.Zetona("ya29.b", "1//nova", 3600)) { projektIzpraznjen = true } }.apply { isDaemon = true; start() }
        try {
            prijavaNit.join(500)
            assertFalse(projektIzpraznjen, "projekt se ne izprazni, dokler izmenjava drzi zaklep")
            assertEquals("1//stara", prijava.preberi()!!.izpostavi(), "nov zeton se ne zapise, dokler izmenjava drzi zaklep")
        } finally {
            sprosti.countDown()
        }
        izmenjava.join(2000); prijavaNit.join(2000)
        assertFalse(prijavaNit.isAlive, "prijava se konca po sprostitvi zaklepa")
        assertTrue(projektIzpraznjen)
        assertEquals("1//nova", prijava.preberi()!!.izpostavi())
    }
}
