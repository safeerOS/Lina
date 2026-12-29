package si.safeer.lina.samostojna.live

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.IzbiraMozganov
import si.safeer.lina.samostojna.OdgovorHttp
import si.safeer.lina.samostojna.OpenAiOdjemalec
import si.safeer.lina.samostojna.PomnilniskiShranjevalnik
import si.safeer.lina.samostojna.Prenos
import si.safeer.lina.samostojna.GOVOREC_LINA
import si.safeer.lina.samostojna.ImeTozilnik
import si.safeer.lina.samostojna.IzlocitveKljucev
import si.safeer.lina.samostojna.KandidatMozganov
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.NAPAKA_KLJUC_BLOKIRAN
import si.safeer.lina.samostojna.NAPAKA_KLJUC_NEVELJAVEN
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.PonudnikOdjemalec
import si.safeer.lina.samostojna.Rezultat
import si.safeer.lina.samostojna.SejaKlica
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.SintetizatorPozdrava
import si.safeer.lina.samostojna.Sporocilo
import java.time.ZonedDateTime
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Lastnik 28. 12. 2026: »ce je drugi ponudnik mozganov deloval, bi se morala Lina oglasiti« in »Da« razpoznavi govora v telefonu. Klic vodita
 * pravi odjemalec in pravi besedilni kanal lupine; lazni so lupina, ponudniki in glas telefona. Roki so skrajsani, imena izmisljena.
 */
class BesedilniPogovorTest {
    private class LazniPonudnik(val ime: String, private val odgovor: (String) -> Rezultat) : PonudnikOdjemalec {
        val vhodi = CopyOnWriteArrayList<String>()
        val navodila = CopyOnWriteArrayList<String>()
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
            val v = zgodovina.single().besedilo
            navodila += sistemsko; vhodi += v
            return odgovor(izrek(v))
        }
    }

    private inner class Klic(
        vararg ponudniki: LazniPonudnik,
        roki: BesedilniPogovor.Roki = ROKI,
        samoZnanim: Boolean = false,
        rokOdzivaMs: Long = 5_000L,
        rokPozdravaMs: Long = 15_000L,
        zadrzanKlic: () -> Boolean = { true },
        /** Kar lupina odgovori na ukaz za razpoznavo; null = nic. */
        private val lupina: String? = PRIPRAVLJENA,
        /** Zvok telefona: 2 okvirja na znak. */
        glas: (String) -> ByteArray? = { ByteArray(it.length * 2 * 640) },
    ) {
        val dnevnik = DnevnikKlicev(PomnilniskaShramba())
        val prepis = PrepisLupine()
        val ukazi = CopyOnWriteArrayList<Boolean>()
        val dogodki = CopyOnWriteArrayList<Pair<Long, JsonObject>>()
        val koncev = AtomicInteger()
        val slisnost = AtomicInteger()
        val okvirjev = AtomicInteger()
        val odpovedi = AtomicInteger()
        val zaprtijGlasu = AtomicInteger()
        private val pogovor = BesedilniPogovor(
            prepis, { ponudniki.map { KandidatMozganov(it.ime, "model", odtis = "odtis-${it.ime}") to it } },
            object : SintetizatorPozdrava {
                override fun sintetiziraj(besedilo: String) = glas(besedilo)
                override fun koncaj() { zaprtijGlasu.incrementAndGet() }
            }, roki, naOdpoved = { odpovedi.incrementAndGet() }, zadrzanKlic = zadrzanKlic,
        )
        val odj = OpenAiRealtimeOdjemalec(
            kljuc = object : ShranjevalnikKljuca {
                override fun shrani(kljuc: KljucGemini) {}
                override fun preberi() = KljucGemini("odtisi")
                override fun izbrisi() {}
            },
            dnevnik = dnevnik, imeUporabnika = { "Zofija" to "Zofijo" }, imeSamoZnanim = { samoZnanim }, rokOdzivaMs = rokOdzivaMs, rokPozdravaMs = rokPozdravaMs,
            ime = "Besedilna pot", glasTelefona = true,
            wsFabrika = object : WsFabrika {
                override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec) =
                    pogovor.odpri(url, glave, object : WsPoslusalec by poslusalec {
                        override fun onText(besedilo: String) { dogodki += zdaj() to Json.parseToJsonElement(besedilo).jsonObject; poslusalec.onText(besedilo) }
                    })
            },
        )

        fun dvigni(predaja: PredajaKlica? = null) = apply {
            odj.naKonecPogovora = { koncev.incrementAndGet() }
            odj.naTezavoSlisnosti = { slisnost.incrementAndGet() }
            odj.stevilkaNaslednjegaKlica = "040000000"
            odj.pripraviKlic(predaja)
            odpriZvok()
            odj.nastaviIzhod { okvirjev.incrementAndGet() }
        }
        fun odpriZvok() = prepis.odprto { b ->
            val vklop = GovorLupine.preberiUkaz(b)!!
            ukazi += vklop
            if (vklop && lupina != null) prepis.sporocilo(lupina)
        }
        fun poPozdravu() = dvigni().apply { pocakaj("pozdrav") { obratov() == 1 } }
        fun rece(besedilo: String, koncno: Boolean = true) = prepis.sporocilo(GovorLupine.sporocilo(GovorLupine.Stanje.BESEDILO, besedilo, koncno))

        private fun dogodki(tip: String) = dogodki.filter { it.second["type"]!!.jsonPrimitive.content == tip }
        private fun govor() = dogodki("response.output_audio_transcript.done")
        /** Kar je Lina rekla, po stavkih. */
        fun izreceno() = govor().map { it.second["transcript"]!!.jsonPrimitive.content.trim() }
        fun casStavka(i: Int) = govor()[i].first
        fun obratov() = dogodki("response.done").size
        fun prekinjenih() = dogodki("response.done").count { it.second["response"]!!.jsonObject["status"]!!.jsonPrimitive.content == "cancelled" }
        fun zapis() = dnevnik.seznam().single { it.stevilka != "Sistem" }
        /** Zapis klica po vrsti: L = Lina, K = klicatelj. */
        fun potek() = zapis().prepisPogovora.map { (if (it.govorec == GOVOREC_LINA) "L: " else "K: ") + it.besedilo.trim() }
    }

    @AfterEach fun pocisti() = IzlocitveKljucev.pocisti()

    @Test
    fun `cel klic - pozdrav, sporocilo in slovo v enem zapisu`() {
        val claude = LazniPonudnik("claude") { i -> if ("Ja" in i) odgovor("Hvala, nasvidenje.", konec = true) else odgovor("Zapisala sem. Je to vse?", "Pride jutri ob devetih.") }
        val k = Klic(claude).poPozdravu()
        val pozdrav = ImeTozilnik.pozdrav("Zofija", "Zofijo", zdaj = ZonedDateTime.now())
        assertEquals(listOf(pozdrav), k.izreceno(), "pozdrav je stalen, ne od ponudnika")
        assertEquals(0, claude.vhodi.size)
        k.rece("Dober dan, Ana Izmišljena tukaj."); k.rece("Povejte, da pridem jutri ob devetih.")
        pocakaj("odgovor") { k.obratov() == 2 }
        val zvoka = 2 * k.izreceno().sumOf { it.length }
        assertTrue(k.okvirjev.get() in zvoka - 2..zvoka + 2, "klicatelj slisi cel glas telefona: ${k.okvirjev.get()} od $zvoka")
        assertEquals(0, k.zaprtijGlasu.get(), "glas med klicem ostane odprt: vsako odpiranje je pol sekunde tisine")
        k.rece("Ja, hvala.")
        pocakaj("konec klica") { k.koncev.get() == 1 }
        pocakaj("glas se zapre") { k.zaprtijGlasu.get() == 1 }
        val izrek = "Dober dan, Ana Izmišljena tukaj. Povejte, da pridem jutri ob devetih."
        assertEquals(listOf("L: $pozdrav", "K: $izrek", "L: Zapisala sem. Je to vse?", "K: Ja, hvala.", "L: Hvala, nasvidenje."), k.potek())
        assertEquals("Pride jutri ob devetih.", k.zapis().sporocilo)
        assertEquals("Ana Izmišljena", k.zapis().klicatelj)
        assertEquals(izrek, izrek(claude.vhodi.first()))
        assertTrue("Lina: $pozdrav" in claude.vhodi.first(), "ponudnik ve, kaj je ze povedano")
        assertTrue("Lina: Je to vse?\nKlicatelj je pravkar rekel: »Ja, hvala.«" in claude.vhodi.last())
        assertTrue("Pozdrava NE izgovori" in claude.navodila.first() && "V TEM KLICU PIŠEŠ" in claude.navodila.first())
        pocakaj("razpoznava se ustavi") { k.ukazi.toList() == listOf(true, false) }
    }

    @Test
    fun `neznan klicatelj v pozdravu ne izve imena`() {
        val k = Klic(samoZnanim = true).poPozdravu()
        assertTrue("Dosegli ste glasovno tajnico." in k.izreceno().single())
    }

    @Test
    fun `Lina spregovori, ko je klicatelj tiho, po nedokoncanem stavku ali stevilki pocaka dlje`() {
        for ((izrek, tisina) in listOf("povejte da pridem jutri" to ROKI.tisina, "povejte da pridem jutri in" to ROKI.nedokoncan, "moja številka je 040 123" to ROKI.nedokoncan)) {
            val claude = LazniPonudnik("claude") { odgovor("Razumem.") }
            val k = Klic(claude).poPozdravu()
            val besede = izrek.split(" ")
            for (n in 1 until besede.size) { k.rece(besede.take(n).joinToString(" "), koncno = false); Thread.sleep(20) }
            val zadnja = zdaj()
            k.rece(izrek, koncno = false)
            pocakaj("ponudnik je vprasan pred koncem tisine") { claude.vhodi.size == 1 }
            k.rece(izrek.replaceFirstChar(Char::uppercase)) // koncni prepis istih besed
            pocakaj("odgovor na »$izrek«") { k.izreceno().size == 2 }
            val cakala = k.casStavka(1) - zadnja
            assertTrue(cakala in tisina..tisina + 600, "»$izrek«: $cakala ms")
            assertEquals(1, claude.vhodi.size, "ista vsebina ni novo vprasanje")
        }
    }

    @Test
    fun `isti prepis, ki ga razpoznava posilja znova, cakanja ne podaljsa`() {
        val k = Klic(LazniPonudnik("claude") { odgovor("Razumem.") }).poPozdravu()
        val prvi = zdaj()
        while (k.izreceno().size == 1 && zdaj() - prvi < 2_000) { k.rece("Povejte, da pridem jutri.", koncno = false); Thread.sleep(20) }
        assertEquals("Razumem.", k.izreceno().last())
    }

    @Test
    fun `glas brez prepisa podaljsa cakanje, hrup odgovora ne ustavi`() {
        val k = Klic(LazniPonudnik("claude") { odgovor("Razumem.") }, roki = roki(brezGlasu = 300)).poPozdravu()
        repeat(5) { k.odj.vKlic(okvir(10)) }
        val zadnja = zdaj()
        k.rece("Povejte, da pridem jutri.")
        while (k.izreceno().size == 1 && zdaj() - zadnja < 3_000) { k.odj.vKlic(okvir(3_000)); Thread.sleep(10) }
        val cakala = k.casStavka(1) - zadnja
        assertTrue(cakala in ROKI.tisina + 600..ROKI.tisina + 1_400, "$cakala ms")
    }

    @Test
    fun `odgovor na pol izreka se zavrze, ko klicatelj nadaljuje`() {
        val prvi = CountDownLatch(1)
        val claude = LazniPonudnik("claude") { i -> if ("osmih" !in i) prvi.await(3, TimeUnit.SECONDS); odgovor("Torej: $i") }
        val k = Klic(claude).poPozdravu()
        k.rece("Povejte, da pridem jutri", koncno = false)
        pocakaj("prvo vprasanje") { claude.vhodi.size == 1 }
        k.rece("Povejte, da pridem jutri ob osmih", koncno = false)
        prvi.countDown()
        pocakaj("odgovor") { k.obratov() == 2 }
        assertEquals(listOf("Torej: Povejte, da pridem jutri ob osmih"), k.izreceno().drop(1))
        assertEquals(2, claude.vhodi.size)
    }

    @Test
    fun `ponudnik meni, da stavek ni koncan - Lina poslusa, nato povabi k nadaljevanju`() {
        val k = Klic(LazniPonudnik("claude") { odgovor("") }).poPozdravu()
        val zadnja = zdaj()
        k.rece("Moje ime je")
        pocakaj("povabilo") { k.izreceno().size == 2 }
        assertEquals(BesedilniPogovor.NADALJUJTE, k.izreceno().last())
        assertTrue(k.casStavka(1) - zadnja >= ROKI.nedokoncan)
    }

    @Test
    fun `ponudnik brez dostopa - odgovori naslednji, kljuc je izlocen`() {
        val claude = LazniPonudnik("claude") { Rezultat.Napaka(401, "invalid x-api-key") }
        val grok = LazniPonudnik("grok") { odgovor("Razumem.") }
        val k = Klic(claude, grok).poPozdravu()
        k.rece("Dober dan, kličem zaradi vode.")
        pocakaj("odgovor drugega ponudnika") { k.obratov() == 2 }
        assertEquals("Razumem.", k.izreceno().last())
        assertTrue(IzlocitveKljucev.jeIzlocen("claude", "odtis-claude"))
        k.rece("Pokličite me nazaj.")
        pocakaj("drugi odgovor") { k.obratov() == 3 }
        assertEquals(1 to 2, claude.vhodi.size to grok.vhodi.size)
    }

    @Test
    fun `kljuc, ki ga je ponudnik zavrnil ze pred klicem, vprasanja ne dobi`() {
        IzlocitveKljucev.izloci("claude", "odtis-claude", 401)
        val claude = LazniPonudnik("claude") { odgovor("Ne bi smel odgovoriti.") }
        val k = Klic(claude, LazniPonudnik("grok") { odgovor("Razumem.") }).poPozdravu()
        k.rece("Povejte, da pridem jutri.")
        pocakaj("odgovor") { k.obratov() == 2 }
        assertEquals("Razumem." to 0, k.izreceno().last() to claude.vhodi.size)
    }

    @Test
    fun `ponudnik, ki sploh ne odgovori, klicatelja ne pusti v tisini`() {
        val nikoli = CountDownLatch(1)
        val k = Klic(LazniPonudnik("claude") { nikoli.await(20, TimeUnit.SECONDS); odgovor("Prepozno.") }, roki = roki(odgovor = 900)).poPozdravu()
        k.rece("Povejte, da pridem jutri.")
        pocakaj("Lina pove, da ne more") { BesedilniPogovor.NE_MOREM in k.izreceno() }
        nikoli.countDown()
    }

    @Test
    fun `ponudnik, ki molci ali vrne pokvarjen odgovor, v naslednjem obratu ni prvi`() {
        val caka = CountDownLatch(1)
        val claude = LazniPonudnik("claude") { caka.await(5, TimeUnit.SECONDS); odgovor("Prepozno.") }
        val grok = LazniPonudnik("grok") { Rezultat.Besedilo("""{"povej":"Odrezan odg""", odrezano = true) }
        val router = LazniPonudnik("openrouter") { odgovor("Razumem.") }
        val k = Klic(claude, grok, router, roki = roki(trenutek = 2_500)).poPozdravu()
        val zadnja = zdaj()
        k.rece("Dober dan, kličem zaradi vode.")
        pocakaj("odgovor tretjega ponudnika") { k.obratov() == 2 }
        assertTrue(k.casStavka(1) - zadnja < ROKI.odgovor)
        k.rece("Pokličite me nazaj.")
        pocakaj("drugi odgovor") { k.obratov() == 3 }
        caka.countDown()
        assertEquals(listOf("Razumem.", "Razumem."), k.izreceno().drop(1))
        assertEquals(listOf(1, 1, 2), listOf(claude, grok, router).map { it.vhodi.size })
        assertFalse(IzlocitveKljucev.jeIzlocen("claude", "odtis-claude"), "pocasen kljuc ni slab kljuc")
    }

    @Test
    fun `ko ponudnik dolgo ne odgovori, Lina enkrat prosi za trenutek`() {
        val caka = CountDownLatch(1)
        val k = Klic(LazniPonudnik("claude") { caka.await(5, TimeUnit.SECONDS); odgovor("Razumem.") }).poPozdravu()
        k.rece("Dober dan, kličem zaradi vode.")
        pocakaj("prosnja") { k.izreceno().last() == BesedilniPogovor.TRENUTEK }
        Thread.sleep(200)
        caka.countDown()
        pocakaj("odgovor") { k.obratov() == 3 }
        k.odj.konecKlica()
        assertEquals(listOf("K: Dober dan, kličem zaradi vode.", "L: Trenutek, prosim.", "L: Razumem."), k.potek().drop(1))
    }

    @Test
    fun `po zavrnitvi narekovano sporocilo s premorom ostane celo`() {
        val k = Klic(LazniPonudnik("claude") { Rezultat.Napaka(500, "x") }).poPozdravu()
        k.rece("Dober dan, kličem zaradi računa.")
        pocakaj("prosnja za sporocilo") { k.obratov() == 2 }
        k.rece("Tukaj Ana Izmišljena.")
        Thread.sleep((ROKI.tisina + ROKI.nedokoncan) / 2)
        assertFalse(BesedilniPogovor.SLOVO_DOBESEDNO.substringAfter(". ") in k.izreceno(), "premor med narekovanjem ni konec: ${k.izreceno()}")
        k.rece("Povejte, da je ključ pri sosedi.")
        pocakaj("konec klica") { k.koncev.get() == 1 }
        assertEquals(
            listOf("K: Tukaj Ana Izmišljena. Povejte, da je ključ pri sosedi.", "L: " + BesedilniPogovor.SLOVO_DOBESEDNO),
            k.potek().takeLast(2),
        )
    }

    @Test
    fun `glas telefona enkrat odpove - drugi poskus, klic tece naprej`() {
        val poskusov = AtomicInteger()
        val k = Klic(glas = { if (poskusov.incrementAndGet() == 1) null else ByteArray(it.length * 2 * 640) }).poPozdravu()
        assertEquals(1 to 0, k.izreceno().size to k.koncev.get())
    }

    @Test
    fun `razpoznava, ki ne deluje ali ni nared, klicatelja ne pusti v tisini`() {
        val manjka = GovorLupine.sporocilo(GovorLupine.Stanje.ODPOVED, GovorLupine.MANJKA)
        for (k in listOf(Klic(lupina = manjka), Klic(lupina = null, roki = roki(razpoznava = 300)))) {
            val od = zdaj()
            k.dvigni()
            pocakaj("konec klica") { k.odj.vKlic(okvir(10)); k.koncev.get() == 1 }
            assertEquals(BesedilniPogovor.NE_SLISIM_ZACETEK, k.izreceno().joinToString(" "))
            assertTrue("umetna inteligenca" in k.izreceno().first())
            assertEquals(1, k.odpovedi.get(), "zdravje to izve")
            assertTrue(zdaj() - od < 4_000)
        }
    }

    @Test
    fun `lupina, ki se zaganja dlje od roka odziva, klica ne prekine`() {
        val k = Klic(lupina = null, rokOdzivaMs = 300).dvigni()
        Thread.sleep(600) // zvoka klica se ni
        k.odj.vKlic(okvir(10))
        k.prepis.sporocilo(PRIPRAVLJENA)
        pocakaj("pozdrav") { k.obratov() == 1 }
        assertEquals(0, k.koncev.get())
    }

    @Test
    fun `gol 403 kljuca ne izloci, sporocilo o kljucu pa ga`() {
        for ((sporocilo, izlocen) in listOf("moderation" to false, NAPAKA_KLJUC_BLOKIRAN to true, NAPAKA_KLJUC_NEVELJAVEN to true)) {
            IzlocitveKljucev.pocisti()
            val k = Klic(LazniPonudnik("claude") { Rezultat.Napaka(403, sporocilo) }).poPozdravu()
            k.rece("Povejte, da pridem jutri.")
            pocakaj("zavrnitev") { k.obratov() == 2 }
            pocakaj("$sporocilo") { IzlocitveKljucev.jeIzlocen("claude", "odtis-claude") == izlocen }
            Thread.sleep(100)
            assertEquals(izlocen, IzlocitveKljucev.jeIzlocen("claude", "odtis-claude"), sporocilo)
        }
    }

    @Test
    fun `zavrnjena vsebina z besedo blocked kljuca ne izloci, blokiran kljuc pa ga`() {
        for ((sporocilo, izlocen) in listOf(
            "Your request is blocked by our content filter." to false,
            "Requests like these are blocked." to false,
            "API_KEY_SERVICE_BLOCKED: requests are blocked." to true,
            "Your API key is blocked." to true,
        )) {
            IzlocitveKljucev.pocisti()
            val odgovor = OpenAiOdjemalec(
                PomnilniskiShranjevalnik().apply { shrani(KljucGemini("sk-" + "izmisljen-".repeat(3))) },
                prenos = object : Prenos {
                    override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long) = OdgovorHttp(403, """{"error":{"message":"$sporocilo"}}""")
                },
            ).poslji(listOf(Sporocilo("user", "a")), "") as Rezultat.Napaka
            assertEquals(NAPAKA_KLJUC_BLOKIRAN, odgovor.sporocilo, "asistentka kot doslej")
            assertTrue(IzbiraMozganov.jeDostopNapake(odgovor))
            val k = Klic(LazniPonudnik("claude") { odgovor }).poPozdravu()
            k.rece("Povejte, da pridem jutri.")
            pocakaj("zavrnitev") { k.obratov() == 2 }
            pocakaj(sporocilo) { IzlocitveKljucev.jeIzlocen("claude", "odtis-claude") == izlocen }
            Thread.sleep(100)
            assertEquals(izlocen, IzlocitveKljucev.jeIzlocen("claude", "odtis-claude"), sporocilo)
        }
    }

    @Test
    fun `ko noben ponudnik ne odgovori, to izve zdravje`() {
        val dela = Klic(LazniPonudnik("claude") { odgovor("Razumem.") }).poPozdravu()
        dela.rece("Povejte, da pridem jutri.")
        pocakaj("odgovor") { dela.obratov() == 2 }
        assertEquals(0, dela.odpovedi.get())
        val k = Klic(LazniPonudnik("claude") { Rezultat.Napaka(400, "credit balance is too low") }).poPozdravu()
        k.rece("Povejte, da pridem jutri.")
        pocakaj("zavrnitev") { k.obratov() == 2 }
        assertEquals(1, k.odpovedi.get())
    }

    @Test
    fun `klic ima najvec toliko zahtev ponudnikom`() {
        assertEquals(120, BesedilniPogovor.Roki().zahtev)
        val claude = LazniPonudnik("claude") { odgovor("Razumem.") }
        val k = Klic(claude, roki = roki(zahtev = 1)).poPozdravu()
        k.rece("Povejte, da pridem jutri.")
        pocakaj("odgovor") { k.obratov() == 2 }
        k.rece("Pokličite me nazaj.")
        pocakaj("zavrnitev") { k.obratov() == 3 }
        assertEquals(BesedilniPogovor.NE_MOREM to 1, k.izreceno().last() to claude.vhodi.size)
        assertEquals(0, k.odpovedi.get(), "meja klica ni okvara ponudnika")
    }

    @Test
    fun `po Lininem govoru glas brez prepisa steje znova`() {
        val k = Klic(LazniPonudnik("claude") { odgovor("Razumem.") }, roki = roki(opomnik = 1_500, preslisano = 300, slovo = 20_000)).poPozdravu()
        fun glas() = repeat(12) { k.odj.vKlic(okvir(3_000)); Thread.sleep(2) }
        repeat(5) { k.odj.vKlic(okvir(10)) } // tiho ozadje: brez njega je prvi glas sam »ozadje«
        Thread.sleep(1_000)
        glas()
        pocakaj("opomnik") { k.obratov() == 2 }
        Thread.sleep(1_000)
        glas()
        Thread.sleep(700)
        assertEquals(BesedilniPogovor.OPOMNIK, k.izreceno().drop(1).joinToString(" "))
    }

    @Test
    fun `brez odgovora vseh ponudnikov Lina sporocilo zapise dobesedno in se poslovi`() {
        val k = Klic(LazniPonudnik("claude") { Rezultat.Napaka(500, "x") }, LazniPonudnik("grok") { throw IllegalStateException("izmisljeno") }).poPozdravu()
        k.rece("Dober dan, tukaj Ana.")
        pocakaj("prosnja za sporocilo") { k.obratov() == 2 }
        assertEquals(BesedilniPogovor.NE_MOREM, k.izreceno().last())
        k.rece("Povejte, da je ključ pri sosedi.")
        pocakaj("konec klica") { k.koncev.get() == 1 }
        assertEquals("L: " + BesedilniPogovor.SLOVO_DOBESEDNO, k.potek().last())
        assertTrue("K: Povejte, da je ključ pri sosedi." in k.potek())
    }

    @Test
    fun `klicatelj Lino prekine, pritrjevanje je ne`() {
        val dolgo = "Vaše sporočilo sem si zapisala natančno tako kot ste ga povedali in ga bom posredovala takoj ko bo mogoče".let { "$it, $it." }
        val claude = LazniPonudnik("claude") { odgovor(dolgo) }
        val k = Klic(claude).poPozdravu()
        fun zacniOdgovor(stavkov: Int) { pocakaj("Lina govori") { k.izreceno().size == stavkov }; Thread.sleep(100) }
        k.rece("Povejte, da pridem jutri.")
        zacniOdgovor(2)
        k.rece("Aha, ja, dobro", koncno = false)
        pocakaj("cel odgovor") { k.obratov() == 2 }
        assertEquals(0, k.prekinjenih())
        k.rece("Aha, ja, dobro.")
        zacniOdgovor(3) // na »Aha, ja, dobro« Lina odgovori znova
        val pred = k.okvirjev.get()
        k.rece("Ne, počakajte, narobe ste razumeli")
        pocakaj("prekinitev") { k.prekinjenih() == 1 }
        assertTrue(k.okvirjev.get() - pred < dolgo.length, "po prekinitvi Lina utihne")
        zacniOdgovor(4)
        assertEquals("Ne, počakajte, narobe ste razumeli", izrek(claude.vhodi.last()))
        assertTrue("(Klicatelj je Lino prekinil.)" in claude.vhodi.last())
    }

    @Test
    fun `klicatelj se oglasi med slovesom - klic se ne konca`() {
        val slovo = "Hvala za klic, sporočilo bom posredovala takoj, ko bo mogoče, in vam želim prav lep dan."
        val k = Klic(LazniPonudnik("claude") { i -> if ("pozabila" in i) odgovor("Seveda, povejte.") else odgovor(slovo, konec = true) }).poPozdravu()
        k.rece("Povejte, da pridem jutri.")
        pocakaj("slovo") { k.izreceno().last() == slovo }
        k.rece("Počakajte, nekaj sem pozabila povedati.")
        pocakaj("odgovor") { k.izreceno().last() == "Seveda, povejte." }
        assertEquals(1 to 0, k.prekinjenih() to k.koncev.get())
    }

    @Test
    fun `odmev Lininega glasu ni izrek, kratek odgovor je`() {
        val claude = LazniPonudnik("claude") { odgovor("Zapisala sem, da pridete jutri ob devetih zvečer in da prinesete ključe. Je tako prav?") }
        val k = Klic(claude).poPozdravu()
        k.rece("Povejte, da pridem jutri.")
        pocakaj("Lina govori") { k.izreceno().size == 2 }
        k.rece("zapisala sem da pridete", koncno = false)
        pocakaj("cel odgovor") { k.obratov() == 2 }
        k.rece("Zapisala sem, da pridete jutri.")
        k.rece("ob devetih zvečer")
        Thread.sleep(ROKI.nedokoncan + 200)
        assertEquals(0 to 1, k.prekinjenih() to claude.vhodi.size)
        k.rece("Tako je.")
        pocakaj("odgovor na »Tako je.«") { claude.vhodi.size == 2 }
        assertEquals("Tako je.", izrek(claude.vhodi.last()))
    }

    @Test
    fun `odsek, ki tece cez Linin odgovor, se ne odgovori dvakrat`() {
        val claude = LazniPonudnik("claude") { odgovor("Razumem.") }
        val k = Klic(claude).poPozdravu()
        k.rece("povejte da pridem jutri", koncno = false)
        pocakaj("odgovor") { k.obratov() == 2 }
        Thread.sleep(ODMEV)
        k.rece("povejte da pridem jutri zvečer okrog dvajsetih", koncno = false)
        pocakaj("odgovor na nadaljevanje") { k.obratov() == 3 }
        k.rece("Povejte, da pridem jutri zvečer okrog 20. ure") // koncni prepis ima besedo vec
        Thread.sleep(ROKI.nedokoncan + 200)
        assertEquals(listOf("povejte da pridem jutri", "zvečer okrog dvajsetih"), claude.vhodi.map(::izrek))
    }

    @Test
    fun `prazen prepis ob hrupu ne izbrise besed klicatelja`() {
        val claude = LazniPonudnik("claude") { odgovor("Razumem.") }
        val k = Klic(claude).poPozdravu()
        k.rece("Povejte, da pridem jutri", koncno = false); k.rece("", koncno = false); k.rece("")
        pocakaj("odgovor") { k.obratov() == 2 }
        assertEquals("Povejte, da pridem jutri", izrek(claude.vhodi.single()))
    }

    @Test
    fun `odlozitev sredi stavka - zadnje besede ostanejo v zapisu`() {
        val k = Klic(LazniPonudnik("claude") { odgovor("Razumem.") }).poPozdravu()
        k.rece("Povejte, da pridem jutri", koncno = false)
        k.odj.konecKlica()
        assertEquals("K: Povejte, da pridem jutri", k.potek().last())
    }

    @Test
    fun `zadrzan klic - brez opomnika, po vrnitvi razpoznava tece znova`() {
        val claude = LazniPonudnik("claude") { odgovor("Razumem.") }
        val k = Klic(claude, roki = roki(opomnik = 300)).poPozdravu()
        k.odj.zadrzi(); k.prepis.zaprto()
        Thread.sleep(700)
        assertEquals(1, k.izreceno().size, "klicatelj Line ta cas ne slisi")
        assertTrue(k.odj.nadaljuj { k.okvirjev.incrementAndGet() })
        k.odpriZvok()
        k.rece("Povejte, da pridem jutri.")
        pocakaj("odgovor po vrnitvi") { "Razumem." in k.izreceno() }
        assertEquals(listOf(true, true), k.ukazi.toList())
    }

    @Test
    fun `molk - en opomnik, nato slovo`() {
        val k = Klic(roki = roki(opomnik = 300)).dvigni()
        pocakaj("konec klica") { k.koncev.get() == 1 }
        assertEquals(listOf(BesedilniPogovor.OPOMNIK, "Hvala za klic.", "Nasvidenje."), k.izreceno().drop(1))
    }

    @Test
    fun `glas brez prepisa - Lina po tisini enkrat prosi za ponovitev, njen odmev in kratek sum tega ne sprozita`() {
        val k = Klic(LazniPonudnik("claude") { odgovor("Razumem.") }, roki = roki(preslisano = 300)).poPozdravu()
        fun glas(okvirjev: Int) = repeat(okvirjev) { k.odj.vKlic(okvir(3_000)); Thread.sleep(2) }
        repeat(5) { k.odj.vKlic(okvir(10)) }
        glas(30) // takoj za Lininim glasom: odmev
        Thread.sleep(1_000)
        glas(5)
        Thread.sleep(500)
        assertEquals(1, k.izreceno().size, "${k.izreceno()}")
        glas(30)
        val zadnji = zdaj()
        pocakaj("prosnja") { k.obratov() == 2 }
        assertEquals(BesedilniPogovor.NISEM_RAZUMELA, k.izreceno().last())
        assertTrue(k.casStavka(1) - zadnji in 280..900, "${k.casStavka(1) - zadnji} ms")
        Thread.sleep(1_000); glas(30); Thread.sleep(1_000)
        assertEquals(2, k.izreceno().size, "brez razumljene besede samo enkrat")
        k.rece("Povejte, da pridem jutri.")
        pocakaj("odgovor") { k.obratov() == 3 }
        assertEquals("Razumem.", k.izreceno().last())
        Thread.sleep(1_000); glas(30)
        pocakaj("spet preslisano") { k.obratov() == 4 }
        assertEquals(BesedilniPogovor.NISEM_RAZUMELA, k.izreceno().last())
    }

    @Test
    fun `beseda med pozdravom ni izrek, sporocilo je`() {
        val claude = LazniPonudnik("claude") { odgovor("Razumem.") }
        val halo = Klic(claude).dvigni()
        pocakaj("Lina pozdravlja") { halo.izreceno().size == 1 }
        halo.rece("Halo?")
        pocakaj("pozdrav") { halo.obratov() == 1 }
        Thread.sleep(ROKI.nedokoncan)
        assertEquals(0, claude.vhodi.size)
        val sporocilo = Klic(claude).dvigni()
        pocakaj("Lina pozdravlja") { sporocilo.izreceno().size == 1 }
        sporocilo.rece("Povejte, da pridem jutri.")
        pocakaj("odgovor") { sporocilo.obratov() == 2 }
        assertEquals(0, sporocilo.prekinjenih())
        assertEquals("Povejte, da pridem jutri.", izrek(claude.vhodi.single()))
    }

    @Test
    fun `brez glasu ze pred prvo besedo klicatelj slisi posneto opravicilo, nato se klic konca`() {
        val k = Klic(glas = { null }).dvigni()
        pocakaj("konec klica") { k.odj.vKlic(okvir(10)); k.koncev.get() == 1 }
        assertEquals(listOf(BesedilniPogovor.GLAS_NE_DELA), k.izreceno())
        assertTrue("umetna inteligenca" in BesedilniPogovor.GLAS_NE_DELA)
        val posnetek = checkNotNull(javaClass.getResourceAsStream("/govor-opravicilo.pcm")).use { it.readBytes() }
        assertTrue(posnetek.size in 250_000..450_000 && posnetek.size % 2 == 0, "${posnetek.size}")
        assertTrue(k.okvirjev.get() in posnetek.size / 640 - 2..posnetek.size / 640 + 2, "cel posnetek: ${k.okvirjev.get()}")
        assertEquals(1, k.odpovedi.get(), "zdravje to izve")
        assertEquals("L: " + BesedilniPogovor.GLAS_NE_DELA, k.potek().last())
    }

    @Test
    fun `glas, ki visi dlje od roka pozdrava - klicatelj slisi posnetek`() {
        assertEquals(8_000, BesedilniPogovor.Roki().prviGlas)
        val nikoli = CountDownLatch(1)
        val k = Klic(glas = { nikoli.await(10, TimeUnit.SECONDS); null }, roki = roki(prviGlas = 400), rokPozdravaMs = 1_500).dvigni()
        pocakaj("konec klica") { k.odj.vKlic(okvir(10)); k.koncev.get() == 1 }
        nikoli.countDown()
        assertEquals(listOf(BesedilniPogovor.GLAS_NE_DELA), k.izreceno())
    }

    private fun posnetekOkvirjev() = checkNotNull(javaClass.getResourceAsStream("/govor-opravicilo.pcm")).use { it.readBytes().size } / 640

    @Test
    fun `klic, zadrzan med opravicilom, ostane - po vrnitvi ga slisi od zacetka`() {
        // zadrzan dlje od roka pozdrava in od roka brez zvoka
        val k = Klic(glas = { null }, roki = roki(brezZvoka = 200), rokPozdravaMs = 600).dvigni()
        pocakaj("opravicilo tece") { k.okvirjev.get() > 20 }
        k.odj.zadrzi(); k.prepis.zaprto()
        Thread.sleep(1_200)
        assertEquals(0, k.koncev.get(), "zadrzanega klica ne prekine")
        val pred = k.okvirjev.get()
        assertTrue(pred < posnetekOkvirjev() - 20, "med zadrzanjem posnetek ne tece naprej: $pred")
        assertTrue(k.odj.nadaljuj { k.okvirjev.incrementAndGet() })
        k.odpriZvok()
        pocakaj("konec klica") { k.odj.vKlic(okvir(10)); k.koncev.get() == 1 }
        assertTrue(k.okvirjev.get() - pred >= posnetekOkvirjev() - 2, "cel posnetek po vrnitvi: ${k.okvirjev.get() - pred}")
    }

    @Test
    fun `klic, zadrzan pred prvim zvokom, po vrnitvi ne pade zaradi roka pozdrava`() {
        val zacel = CountDownLatch(1); val spusti = CountDownLatch(1)
        val k = Klic(glas = { zacel.countDown(); spusti.await(5, TimeUnit.SECONDS); null }, rokPozdravaMs = 500).dvigni()
        assertTrue(zacel.await(3, TimeUnit.SECONDS))
        k.odj.zadrzi(); k.prepis.zaprto()
        Thread.sleep(900)
        assertTrue(k.odj.nadaljuj { k.okvirjev.incrementAndGet() })
        k.odj.vKlic(okvir(10))
        k.odpriZvok(); spusti.countDown()
        pocakaj("konec klica") { k.odj.vKlic(okvir(10)); k.koncev.get() == 1 }
        assertEquals(listOf(BesedilniPogovor.GLAS_NE_DELA), k.izreceno())
        assertTrue(k.okvirjev.get() >= posnetekOkvirjev() - 2, "${k.okvirjev.get()}")
    }

    @Test
    fun `zadrzan klic, ki se ne vrne, ima mejo`() {
        val k = Klic(glas = { null }, roki = roki(zadrzan = 1_200)).dvigni()
        pocakaj("opravicilo tece") { k.okvirjev.get() > 0 }
        k.odj.zadrzi(); k.prepis.zaprto()
        pocakaj("konec klica") { k.koncev.get() == 1 }
    }

    @Test
    fun `povezava z lupino, ki pred sejo pade in se ne vrne, klica ne pusti v tisini`() {
        assertEquals(30_000, BesedilniPogovor.Roki().brezZvoka)
        for (zadrzan in listOf(true, false)) {
            val k = Klic(lupina = null, roki = roki(razpoznava = 300, brezZvoka = 400), zadrzanKlic = { zadrzan }).dvigni()
            pocakaj("ukaz lupini") { k.ukazi.isNotEmpty() }
            k.odj.zadrzi(); k.prepis.zaprto()
            if (zadrzan) Thread.sleep(GeminiLiveOdjemalec.KONEC_PO_OBRATU_MS + 1_000) else pocakaj("konec klica") { k.koncev.get() == 1 }
            assertEquals(if (zadrzan) 0 else 1, k.koncev.get(), "zadrzan $zadrzan")
            assertEquals(k.koncev.get(), k.odpovedi.get())
        }
    }

    @Test
    fun `po dolgem zadrzanju rok brez zvoka tece od vrnitve klica - pred sejo`() {
        val zadrzan = AtomicBoolean()
        val k = Klic(lupina = null, roki = roki(brezZvoka = 400), zadrzanKlic = { zadrzan.get() }).dvigni()
        pocakaj("ukaz lupini") { k.ukazi.isNotEmpty() }
        zadrzan.set(true); k.odj.zadrzi(); k.prepis.zaprto()
        Thread.sleep(1_000)
        zadrzan.set(false) // klic je spet aktiven, lupina se se ni povezala
        Thread.sleep(150)
        assertTrue(k.odj.nadaljuj { k.okvirjev.incrementAndGet() })
        k.odpriZvok()
        k.prepis.sporocilo(PRIPRAVLJENA)
        pocakaj("pozdrav") { k.obratov() == 1 }
        assertEquals(0 to 0, k.koncev.get() to k.odpovedi.get())
    }

    @Test
    fun `po dolgem zadrzanju rok brez zvoka tece od vrnitve klica - med opravicilom`() {
        val zadrzan = AtomicBoolean()
        val k = Klic(glas = { null }, roki = roki(brezZvoka = 400), zadrzanKlic = { zadrzan.get() }).dvigni()
        pocakaj("opravicilo tece") { k.okvirjev.get() > 20 }
        zadrzan.set(true); k.odj.zadrzi(); k.prepis.zaprto()
        Thread.sleep(1_000)
        val pred = k.okvirjev.get()
        zadrzan.set(false)
        Thread.sleep(150)
        assertTrue(k.odj.nadaljuj { k.okvirjev.incrementAndGet() })
        k.odpriZvok()
        pocakaj("konec klica") { k.odj.vKlic(okvir(10)); k.koncev.get() == 1 }
        assertTrue(k.okvirjev.get() - pred >= posnetekOkvirjev() - 2, "cel posnetek po vrnitvi: ${k.okvirjev.get() - pred}")
    }

    @Test
    fun `seja, sprejeta med zadrzanjem, roka pozdrava ne potisne v prihodnost`() {
        val spusti = CountDownLatch(1)
        val k = Klic(lupina = null, glas = { spusti.await(20, TimeUnit.SECONDS); null }, roki = roki(prviGlas = 30_000), rokPozdravaMs = 600).dvigni()
        pocakaj("ukaz lupini") { k.ukazi.isNotEmpty() }
        k.odj.zadrzi()
        Thread.sleep(2_500)
        k.prepis.sporocilo(PRIPRAVLJENA)
        pocakaj("seja sprejeta") { k.dogodki.any { it.second["type"]!!.jsonPrimitive.content == "session.updated" } }
        Thread.sleep(100)
        assertTrue(k.odj.nadaljuj { k.okvirjev.incrementAndGet() })
        val od = zdaj()
        pocakaj("rok pozdrava") { k.odj.vKlic(okvir(10)); k.koncev.get() == 1 }
        spusti.countDown()
        assertTrue(zdaj() - od < 1_800, "${zdaj() - od} ms")
    }

    @Test
    fun `klic, zadrzan preden je razpoznava nared, ostane`() {
        val k = Klic(lupina = null, roki = roki(razpoznava = 300)).dvigni()
        pocakaj("ukaz lupini") { k.ukazi.isNotEmpty() }
        k.odj.zadrzi(); k.prepis.zaprto()
        Thread.sleep(700)
        assertEquals(0 to 0, k.koncev.get() to k.izreceno().size, "${k.izreceno()}")
        assertTrue(k.odj.nadaljuj { k.okvirjev.incrementAndGet() })
        k.odpriZvok()
        k.prepis.sporocilo(PRIPRAVLJENA)
        pocakaj("pozdrav") { k.obratov() == 1 }
        assertEquals(0, k.koncev.get())
    }

    @Test
    fun `razpoznava odpove sredi sporocila - Lina to pove enkrat, sporocilo ostane`() {
        val caka = CountDownLatch(1)
        val k = Klic(LazniPonudnik("claude") { caka.await(5, TimeUnit.SECONDS); odgovor("Razumem.") }).poPozdravu()
        k.rece("Povejte, da pridem jutri zvečer okrog osmih.")
        k.prepis.sporocilo(GovorLupine.sporocilo(GovorLupine.Stanje.ODPOVED, "izmisljeno"))
        pocakaj("konec klica") { k.koncev.get() == 1 }
        caka.countDown()
        assertEquals(BesedilniPogovor.NE_SLISIM, k.izreceno().drop(1).joinToString(" "))
        assertEquals("K: Povejte, da pridem jutri zvečer okrog osmih.", k.potek().last())
    }

    @Test
    fun `predaja sredi pogovora - Lina se opravici in ve, kaj je bilo povedano`() {
        val seja = SejaKlica(System.currentTimeMillis(), "040000000").apply { dodajIzhod("Dober dan."); konecObrata(); dodajVhod("Kličem zaradi računa.") }
        val claude = LazniPonudnik("claude") { odgovor("Razumem.") }
        val k = Klic(claude).dvigni(PredajaKlica(seja, samoPozdrav = false, klicOd = System.currentTimeMillis()))
        pocakaj("opravicilo") { k.obratov() == 1 }
        assertEquals("$OPRAVICILO_PREKINITVE ${BesedilniPogovor.NADALJUJTE}", k.izreceno().single())
        k.rece("Račun je napačen.")
        pocakaj("odgovor") { k.obratov() == 2 }
        assertTrue("Kličem zaradi računa." in claude.vhodi.single())
    }

    @Test
    fun `predaja po pozdravu - Lina samo poslusa, dolgo sporocilo je ne prekine`() {
        val seja = SejaKlica(System.currentTimeMillis(), "040000000").apply { dodajIzhod("Dober dan.") }
        val claude = LazniPonudnik("claude") { odgovor("Razumem.") }
        val k = Klic(claude).dvigni(PredajaKlica(seja, samoPozdrav = true, klicOd = System.currentTimeMillis()))
        for (n in 1..12) { k.rece("in potem se del $n"); k.odj.vKlic(okvir(10)); Thread.sleep(100) }
        assertEquals(0, k.izreceno().size + k.koncev.get())
        k.rece("To je vse.")
        pocakaj("odgovor") { k.obratov() == 1 }
        assertEquals(listOf("Razumem."), k.izreceno())
    }

    @Test
    fun `odgovor ponudnika - JSON z okvirjem ali brez, na glas gre samo cisto besedilo`() {
        fun povej(s: String) = BesedilniPogovor.razberiOdgovor(s)?.povej
        assertEquals("Dober dan.", povej("```json\n{\"povej\":\"Dober dan.\"}\n```\n\n(Model je preklopljen.)"))
        assertEquals("Dober dan.", povej("Dober dan.\n\n(Model izmišljen ne deluje, preklopila na drugega.)"))
        assertEquals("Sem Lina, umetna inteligenca.", povej("""{"povej":"Sem **Lina**, um-ET-na in-te-li-GEN-ca. 😀"}"""))
        for (slabo in listOf("", "{", "{\"povej\":\"Odre", "{\"konec\":true}", "[1]{x}")) assertNull(povej(slabo), slabo)
        val konec = BesedilniPogovor.razberiOdgovor("""{"povej":"","konec":true,"ne_slisi":true,"sporocilo":{"ime":"Ana","sporocilo":" "}}""")!!
        assertEquals(listOf(BesedilniPogovor.SLOVO, true, true, null), listOf(konec.povej, konec.konec, konec.neSlisi, konec.sporocilo))
        val dolgo = BesedilniPogovor.zaGlas("Stavek je dolg. ".repeat(60))
        assertTrue(dolgo.length in 300..400 && dolgo.endsWith("dolg."), dolgo)
        assertEquals(listOf("Prvi.", "Drugi ob 8.30?", "»Tretji« in tako"), BesedilniPogovor.stavki("Prvi. Drugi ob 8.30? »Tretji« in tako"))
    }

    @Test
    fun `klicatelj Line ne slisi - glas se okrepi`() {
        val k = Klic(LazniPonudnik("claude") { Rezultat.Besedilo("""{"povej":"Me zdaj slišite?","ne_slisi":true}""") }).poPozdravu()
        k.rece("Halo, nič ne slišim.")
        pocakaj("odgovor") { k.obratov() == 2 }
        assertEquals(1, k.slisnost.get())
    }

    private companion object {
        val ROKI = roki()
        const val ODMEV = 1_600L
        val PRIPRAVLJENA = GovorLupine.sporocilo(GovorLupine.Stanje.PRIPRAVLJENA)

        fun roki(opomnik: Long = 4_000, brezGlasu: Long = 60, trenutek: Long = 500, preslisano: Long = 60_000, odgovor: Long = 3_000, slovo: Long = 300, razpoznava: Long = 6_000, zahtev: Int = 120, prviGlas: Long = 8_000, brezZvoka: Long = 30_000, zadrzan: Long = 600_000) = BesedilniPogovor.Roki(
            zgodaj = 40, tisina = 200, nedokoncan = 1_000, brezGlasu = brezGlasu, trenutek = trenutek, drugiPonudnik = 250, odgovor = odgovor, opomnik = opomnik, preslisano = preslisano, slovo = slovo, okvir = 2, razpoznava = razpoznava, zahtev = zahtev, prviGlas = prviGlas, brezZvoka = brezZvoka, zadrzan = zadrzan,
        )
        fun zdaj() = System.nanoTime() / 1_000_000
        fun okvir(raven: Int) = ByteArray(640) { if (it % 2 == 0) (raven and 0xFF).toByte() else (raven shr 8).toByte() }
        fun izrek(vhod: String) = vhod.substringAfter("pravkar rekel: »").substringBefore("«\nOdgovori")
        fun odgovor(povej: String, sporocilo: String? = null, konec: Boolean = false) = Rezultat.Besedilo(
            """{"povej":"$povej","konec":$konec,"sporocilo":""" + (sporocilo?.let { """{"ime":"Ana","priimek":"Izmišljena","podjetje":"","sporocilo":"$it"}""" } ?: "null") + "}",
        )
        fun pocakaj(kaj: String, pogoj: () -> Boolean) {
            val rok = zdaj() + 8_000
            while (!pogoj() && zdaj() < rok) Thread.sleep(5)
            assertTrue(pogoj(), kaj)
        }
    }
}
