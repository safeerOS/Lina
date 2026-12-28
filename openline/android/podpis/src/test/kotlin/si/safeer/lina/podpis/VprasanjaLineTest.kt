package si.safeer.lina.podpis

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Vprasanja nalog z racunalnika: nizi (vektorja vprasanja-agentov.test.ts), stroga razclemba, kaj se sme dovoliti, zaprta in svoja vprasanja. */
class VprasanjaLineTest {
    private val naprava = "n-0123456789abcdef"
    private val e = "e".repeat(16)
    private val a = "0123456789abcdef"
    private val b = "aaaaaaaaaaaaaaaa"
    private val zg = "b".repeat(64)

    private fun vpr(
        id: String = a, orodje: String = "Bash", predogled: String = "{\"command\":\"ls\"}", odrezano: String = "false", stanje: String = "caka", zgostitev: String = zg,
    ) = """{"id":"$id","naloga":"x","orodje":"$orodje","predogled":${kotlinx.serialization.json.JsonPrimitive(predogled)},"odrezano":$odrezano,""" +
        """"razlogi":["omrezje"],"nevarno":true,"cas":"2026-12-21T10:00:00.000Z","rok":"2026-12-21T10:10:00.000Z","zgostitev":"$zgostitev","stanje":"$stanje","kdo":null}"""
    private fun telo(vararg v: String, tek: String = "tece") = """{"teki":[{"naloga":"x","stanje":"$tek","vrstice":[]}],"vprasanja":[${v.joinToString(",")}]}"""
    private fun eno(json: String) = VprasanjaLine.razcleni(telo(json))!!.caka.single()

    /** [potem] = stanje vprasanj po oddanem odgovoru (privzeto: racunalnik je dovoljenje res zapisal). */
    private inner class Pov(val odgovor: OdgovorLine = OdgovorLine.Ok("{}"), val potem: OdgovorLine = OdgovorLine.Ok(telo(vpr(stanje = "dovoljeno")))) : PovezavaZLino {
        val poslano = mutableListOf<String>()
        private fun ne(): Nothing = error("ni za ta preizkus")
        override fun naloga(telo: String) = ne()
        override fun dogodki(id: String, posiljatelj: String, cas: Long, enkratni: String, podpis: String, od: Long, cakaS: Int) = ne()
        override fun klici(telo: String) = ne()
        override fun sinhron(telo: String) = ne()
        override fun odobritev(telo: String) = ne()
        override fun ustavi(telo: String) = ne()
        override fun seznani(telo: String) = ne()
        override fun stanjeSeznanitve(koda: String) = ne()
        override fun stanjeSeje(posiljatelj: String, cas: Long, enkratni: String, podpis: String) = ne()
        override fun stanjeVprasanj(posiljatelj: String, cas: Long, enkratni: String, podpis: String) = if (poslano.isEmpty()) odgovor else potem
        override fun odgovorVprasanja(telo: String): OdgovorLine { poslano += telo; return odgovor }
    }
    private fun odgovori(p: Pov, v: VprasanjeAgenta, dovoli: Boolean, podpis: String? = "podpis", podpisStanja: String? = "stanje") =
        VprasanjaLine.odgovori(p, naprava, v, dovoli, 1, e, { _, _, _, _, _ -> podpis }, { _, _ -> podpisStanja })

    @Test
    fun `niza sta ista kot v kanal-claude ts`() {
        assertEquals("safeer-lina-agent-vprasanja-stanje-v1\n$naprava\n1\n$e", NiziLine.nizStanjaVprasanj(naprava, 1, e))
        assertEquals("safeer-lina-agent-vprasanje-v1\n$naprava\n$a\ndovoli\n$zg\n1\n$e", NiziLine.nizOdgovoraVprasanja(naprava, a, true, zg, 1, e))
        assertEquals("safeer-lina-agent-vprasanje-v1\n$naprava\n$a\nzavrni\n$zg\n1\n$e", NiziLine.nizOdgovoraVprasanja(naprava, a, false, zg, 1, e))
        assertNull(NiziLine.nizStanjaVprasanj("tuj", 1, e))
        assertNull(NiziLine.nizOdgovoraVprasanja(naprava, "$a\nx", true, zg, 1, e))
        assertNull(NiziLine.nizOdgovoraVprasanja(naprava, a, true, "B".repeat(64), 1, e))
    }

    @Test
    fun `dovoli se podpise samo po Razumem, zavrni in branje vedno`() {
        for (sme in listOf<() -> Boolean>({ false }, { error("ni") })) {
            val p = Podpisnik({ "podpis" }, { naprava }, smeDelati = sme)
            assertNull(p.podpisiOdgovorVprasanja(a, true, zg, 1, e))
            assertNotNull(p.podpisiOdgovorVprasanja(a, false, zg, 1, e))
            assertNotNull(p.podpisiStanjeVprasanj(1, e))
        }
        assertNotNull(Podpisnik({ "podpis" }, { naprava }) { true }.podpisiOdgovorVprasanja(a, true, zg, 1, e))
    }

    private fun teki(vararg t: Pair<String, String>) =
        VprasanjaLine.razcleni("""{"teki":[${t.joinToString(",") { (n, st) -> """{"naloga":"$n","stanje":"$st","vrstice":[]}""" }}],"vprasanja":[]}""")!!

    @Test
    fun `konec se javi enkrat, samo za nalogo, ki je tekla ob dveh poizvedbah v ozadju, z izidom`() {
        val tece = teki("ork-1" to "tece", "claude-2" to "tece", "zed-lina-m1x2-abc123" to "tece")
        val prva = VprasanjaLine.spremljaj(emptyMap(), tece, 1_000)
        assertEquals(setOf("ork-1", "claude-2"), prva.keys)
        val konec = teki("ork-1" to "koncano", "claude-2" to "napaka", "zed-lina-m1x2-abc123" to "koncano")
        assertEquals(emptyMap(), VprasanjaLine.koncane(prva, konec), "videna enkrat = kratka")
        assertEquals(emptyMap(), VprasanjaLine.koncane(VprasanjaLine.spremljaj(prva, tece, 11_000), konec), "odprta aplikacija poizveduje pogosteje")
        val druga = VprasanjaLine.spremljaj(prva, tece, 1_000 + VprasanjaLine.RAZMIK_DELA_MS)
        assertEquals(mapOf("ork-1" to true, "claude-2" to false), VprasanjaLine.koncane(druga, konec))
        assertEquals(emptyMap(), VprasanjaLine.koncane(druga, tece), "se tece")
        assertEquals(emptyMap(), VprasanjaLine.koncane(druga, teki()), "izginula naloga nima izida")
        assertEquals(emptyMap(), VprasanjaLine.koncane(VprasanjaLine.spremljaj(druga, konec, 200_000), konec), "ze javljeno")
        assertEquals(emptyMap(), VprasanjaLine.koncane(emptyMap(), konec), "stari konci ob prvi poizvedbi")
        assertTrue(VprasanjaLine.DOLGA_NALOGA_MS in VprasanjaLine.RAZMIK_ZASLONA_MS + 1 until VprasanjaLine.RAZMIK_DELA_MS)
    }

    @Test
    fun `ustavitev odstrani samo svojo nalogo`() {
        val prej = listOf("zaslon-N-0012", "zaslon-N-0013", "ork-1").associateWith { TekocaNaloga(0, 90_000) }
        assertEquals(prej.keys - "zaslon-N-0012", VprasanjaLine.brezUstavljene(prej, ZaslonLine.kanal("N-0012", naprava)).keys)
        assertEquals(prej.keys - "zaslon-N-0013", VprasanjaLine.brezUstavljene(prej, "zaslon-N-0013").keys, "zavrnjen korak")
        assertEquals(prej.keys - "ork-1", VprasanjaLine.brezUstavljene(prej, "ork-1").keys)
        val sTelefona = "Ab3_" + "x".repeat(28)
        assertEquals(prej.keys - "ork-1", VprasanjaLine.brezUstavljene(prej, sTelefona, "ork-1").keys, "ime teka je iz dogodkov naloge")
        assertEquals(prej, VprasanjaLine.brezUstavljene(prej, sTelefona), "starejsa Lina imena ne poslje")
        assertEquals(emptyMap(), VprasanjaLine.brezUstavljene(prej, null))
    }

    @Test
    fun `nov cilj na Lininem zaslonu ni konec, konec brez novega je`() {
        val prej = mapOf("zaslon-N-0012" to TekocaNaloga(0, 90_000), "ork-1" to TekocaNaloga(0, 90_000))
        assertEquals(mapOf("ork-1" to true), VprasanjaLine.koncane(prej, teki("zaslon-N-0012" to "koncano", "zaslon-N-0013" to "tece", "ork-1" to "koncano")))
        assertEquals(mapOf("zaslon-N-0012" to true), VprasanjaLine.koncane(prej, teki("zaslon-N-0012" to "koncano")))
    }

    @Test
    fun `razclemba vrne samo odprta vprasanja in zavrne pokvarjen zapis`() {
        val s = VprasanjaLine.razcleni(telo(vpr(), vpr(id = b, stanje = "dovoljeno")))!!
        assertTrue(s.tece)
        assertEquals(listOf(a), s.caka.map { it.id })
        assertTrue(s.caka[0].nevarno)
        assertEquals("{\"command\":\"ls\"}", s.caka[0].predogled)
        assertEquals("ls", VprasanjaLine.ukazIzPredogleda(s.caka[0].predogled), "berljiv ukaz je dodatek; predogled ostane JSON")
        assertEquals(Instant.parse("2026-12-21T10:10:00Z"), s.caka[0].rok)
        assertFalse(VprasanjaLine.razcleni(telo(tek = "koncano"))!!.tece)
        for (slabo in listOf(
            "ni json", "{}", telo(vpr(id = "../x")), telo(vpr(stanje = "novo")), telo(vpr(odrezano = "\"false\"")), telo(vpr(odrezano = "null")),
            telo(vpr(zgostitev = "x")), telo(vpr(orodje = "")), telo(vpr(), vpr()), telo(vpr(), tek = "neznano"),
        )) assertNull(VprasanjaLine.razcleni(slabo), slabo)
    }

    @Test
    fun `ukazIzPredogleda bere kljuce ukaza in ne nadomesti predogleda`() {
        assertEquals("ls -la", VprasanjaLine.ukazIzPredogleda("""{"command":"ls -la"}"""))
        assertEquals("git status", VprasanjaLine.ukazIzPredogleda("""{"CommandLine":"git status"}"""))
        assertEquals("pwd", VprasanjaLine.ukazIzPredogleda("""{"commandLine":"pwd"}"""))
        assertEquals("whoami", VprasanjaLine.ukazIzPredogleda("""{"cmd":"whoami"}"""))
        assertEquals("echo 1", VprasanjaLine.ukazIzPredogleda("""{"script":"echo 1"}"""))
        assertEquals("ls /tmp", VprasanjaLine.ukazIzPredogleda("""{"ukaz":["ls","/tmp"]}"""))
        assertNull(VprasanjaLine.ukazIzPredogleda("ls"))
        assertNull(VprasanjaLine.ukazIzPredogleda("[]"))
        assertNull(VprasanjaLine.ukazIzPredogleda("""{"command":"   "}"""))
        assertNull(VprasanjaLine.ukazIzPredogleda("""{"pot":"/tmp"}"""))
        assertNull(VprasanjaLine.ukazIzPredogleda("""{"ukaz":["  "]}"""))
        val u = VprasanjaLine.ukazIzPredogleda("""{"command":"${"x".repeat(220)}"}""")
        assertNotNull(u)
        assertEquals(201, u!!.length)
        assertTrue(u.endsWith("…"))
    }

    /** Pregled 27. 12. 2026: okno ne sme pokazati drugega ukaza od izvedenega; iste primere ima stavek-dejanja.test.ts. */
    @Test
    fun `nejasen ukaz se ne pokaze, isti ukaz pod dvema kljucema pa`() {
        for (vnos in listOf(
            """{"command":"ls","cmd":"rm -rf ~"}""", """{"command":"ls","script":"rm x"}""", """{"command":"ls","command_line":"rm x"}""", """{"command":"ls","ukaz":["rm","x"]}""",
            """{"command":"git","args":["push","--force"]}""", """{"command":"git","argv":[]}""", """{"command":"ls","cmd":5}""", """{"ukaz":["ls",5]}""", """{"command":"ls","cmd":""}""",
            """{"command":"create","path":"~/.bashrc","file_text":"x"}""", """{"command":"python3","stdin":"import os"}""",
            // zaprt seznam: kljuc, ki ga ne poznamo, lahko spremeni, kaj se izvede
            """{"command":"ls","target":"~","delete_all":true}""", """{"command":"ls","dangerouslyDisableSandbox":true}""", """{"command":"ls","env":{"PATH":"/tmp"}}""", """{"command":"ls","__proto__":1}""", """{"ukaz":["reboot"],"naslov":"router.local"}""",
        )) assertNull(VprasanjaLine.ukazIzPredogleda(vnos), vnos)
        // vnosi pravih agentov in Lininega Kernela ukaz obdrzijo
        for (vnos in listOf(
            """{"command":"ls","description":"Seznam","timeout":5000,"run_in_background":false}""", """{"command":"ls","variant":"Bash","cwd":"/d"}""", """{"command":"ls","CommandLine":"ls","Cwd":"/d"}""",
            """{"command":"ls","workdir":"/d"}""", """{"opozorilo_line":"x","ukaz":["ls"],"mapa":"/d","rok_s":60}""",
        )) assertEquals("ls", VprasanjaLine.ukazIzPredogleda(vnos), vnos)
        assertEquals("ls -la", VprasanjaLine.ukazIzPredogleda("""{"command":"ls -la","cmd":"ls -la"}"""))
        assertEquals("pwd", VprasanjaLine.ukazIzPredogleda("""{"command_line":"pwd"}"""))
    }

    /** Iste primere ima stavek-dejanja.test.ts. */
    @Test
    fun `mapa ukaza je vidna ob ukazu in nejasna mapa ukaz skrije`() {
        for ((vnos, prav) in listOf(
            """{"command":"rm -r build","cwd":"/home/x/projekt"}""" to "/home/x/projekt", """{"command":"ls","Cwd":"/d","cwd":"/d"}""" to "/d", """{"ukaz":["ls"],"mapa":"/a\nb"}""" to "/a ⏎ b",
            """{"command":"ls","workdir":""}""" to null, """{"command":"ls","cwd":null}""" to null, """{"command":"ls"}""" to null,
        )) {
            assertEquals(prav, VprasanjaLine.mapaUkaza(vnos), vnos)
            assertNotNull(VprasanjaLine.ukazIzPredogleda(vnos), vnos)
        }
        for (vnos in listOf("""{"command":"ls","cwd":"/a","workdir":"/b"}""", """{"command":"ls","cwd":["/a"]}""", """{"command":"ls","mapa":5}""")) {
            assertNull(VprasanjaLine.ukazIzPredogleda(vnos), vnos)
            assertNull(VprasanjaLine.mapaUkaza(vnos), vnos)
        }
        assertNull(VprasanjaLine.mapaUkaza("ls"))
    }

    @Test
    fun `crke z desne na levo ne zamenjajo vrstnega reda poti`() {
        assertEquals("\u202Dcp /a/\u05d0 /b/\u05d1\u202C", VprasanjaLine.ukazIzPredogleda("{\"command\":\"cp /a/\u05d0 /b/\u05d1\"}"))
        assertEquals("cp /č/ж /ł/漢", VprasanjaLine.ukazIzPredogleda("""{"command":"cp /č/ж /ł/漢"}"""), "druge pisave ostanejo brez dodatnih znakov")
        // smer velja do konca vrstice, zato ima vsaka taka vrstica predogleda svojo
        assertEquals("a\n\u202D/\u0627/b\u202C\nc", VprasanjaLine.poVrsti("a\n/\u0627/b\nc"))
        // predogled lastne naloge pride surov: znak, ki smer konca ali obrne, je viden in brez ucinka
        assertEquals("\u202D/a/\u05d0 □ /b/\u05d1\u202C", VprasanjaLine.poVrsti("/a/\u05d0 \u202C /b/\u05d1"))
        assertEquals("a□b□c□d□e□\nf", VprasanjaLine.poVrsti("a\u202Eb\u2029c\u2067d\re\u001C\r\nf"))
    }

    @Test
    fun `prelom, nevidni znaki in meje argumentov ostanejo vidni`() {
        for ((vnos, prav) in listOf(
            """{"command":"# pocisti\nrm -rf ~/x"}""" to "# pocisti ⏎ rm -rf ~/x", """{"command":"echo ok\r\nrm x"}""" to "echo ok ⏎ rm x", """{"command":"echo a\u2028rm x"}""" to "echo a ⏎ rm x",
            """{"command":"ls\b\u001b[2K"}""" to "ls□□[2K", """{"command":"ls\u00a0x\ty"}""" to "ls␣x␣y", """{"command":"ls \u200b\u3164\ufe0f"}""" to "ls □□□", """{"command":"ls  x"}""" to "ls  x",
            """{"ukaz":["rm","-rf","/home/x/Moje slike"]}""" to "rm -rf \"/home/x/Moje slike\"", """{"ukaz":["echo","","a\"b","č/ž.txt"]}""" to "echo \"\" \"a\\\"b\" č/ž.txt",
            """{"command":" \n\u00a0rm x\u00a0\t"}""" to "␣rm x␣", """{"command":"ls${" ".repeat(250)}; rm -rf ~"}""" to "ls ␣×250 ; rm -rf ~",
            """{"command":"${"a".repeat(199)}\ud83d\ude00b"}""" to "a".repeat(199) + "…", """{"command":"echo \ud83d\ude00\udb40\udd00"}""" to "echo \ud83d\ude00□",
        )) assertEquals(prav, VprasanjaLine.ukazIzPredogleda(vnos), vnos)
    }

    @Test
    fun `odrezan ali skrit predogled ne ponudi Dovoli in ga ne poslje`() {
        val cel = eno(vpr())
        assertTrue(cel.smeDovoliti && cel.smeZavrniti)
        for (v in listOf(eno(vpr(odrezano = "true")), eno(vpr(predogled = "x".repeat(4001))), eno(vpr(predogled = "ls \u202e gnp")), eno(vpr(orodje = "Ba\u200bsh")))) {
            assertFalse(v.smeDovoliti)
            assertTrue(v.smeZavrniti)
            val p = Pov()
            assertEquals(IzidOdgovoraVprasanja.NAPAKA, odgovori(p, v, true))
            assertTrue(p.poslano.isEmpty())
            assertEquals(IzidOdgovoraVprasanja.SPREJETO, odgovori(p, v, false))
        }
    }

    @Test
    fun `vprasaj_lastnika pricakuje besedilo - na telefonu ni ne Dovoli ne Zavrni`() {
        val v = eno(vpr(orodje = "vprasaj_lastnika", predogled = "Na disku je prostih samo še 10 MB."))
        assertTrue(v.zaRacunalnik)
        assertFalse(v.smeDovoliti || v.smeZavrniti)
        val p = Pov()
        odgovori(p, v, true); odgovori(p, v, false)
        assertTrue(p.poslano.isEmpty())
    }

    @Test
    fun `odgovor veze prikazano vprasanje in razlozi izid`() {
        val v = eno(vpr())
        val p = Pov()
        assertEquals(IzidOdgovoraVprasanja.SPREJETO, odgovori(p, v, true))
        val o = Json.parseToJsonElement(p.poslano.single()).jsonObject.mapValues { it.value.jsonPrimitive.content }
        assertEquals(mapOf("posiljatelj" to naprava, "id" to a, "odlocitev" to "dovoli", "zgostitev" to zg, "cas" to "1", "enkratni" to e, "podpis" to "podpis"), o)
        assertEquals(IzidOdgovoraVprasanja.ZAPRTO, odgovori(Pov(OdgovorLine.Napaka(409, "ni-vprasanja")), v, true))
        assertEquals(IzidOdgovoraVprasanja.NAPAKA, odgovori(Pov(OdgovorLine.Napaka(409, "zgostitev")), v, true))
        assertEquals(IzidOdgovoraVprasanja.NEDOSEGLJIV, odgovori(Pov(OdgovorLine.Nedosegljiva), v, true))
        assertEquals(IzidOdgovoraVprasanja.NEDOSEGLJIV, odgovori(Pov(OdgovorLine.Napaka(0, IzidOddaje.NEZNAN)), v, true))
        val brez = Pov()
        assertEquals(IzidOdgovoraVprasanja.NI_POTRDITVE, odgovori(brez, v, true, podpis = null))
        assertTrue(brez.poslano.isEmpty())
    }

    /** Poln disk: racunalnik odgovor sprejme (202), dovoljenja pa ne more zapisati in dejanje zavrne. */
    @Test
    fun `dovoljeno velja sele, ko ga potrdi racunalnik`() {
        val v = eno(vpr())
        assertEquals(IzidOdgovoraVprasanja.SPREJETO, odgovori(Pov(), v, true))
        assertEquals(IzidOdgovoraVprasanja.NEIZVEDENO, odgovori(Pov(potem = OdgovorLine.Ok(telo(vpr(stanje = "zavrnjeno"), vpr(id = b, stanje = "dovoljeno")))), v, true))
        // stanja ne vemo: ne »dovoljeno« ne »ni izvedeno«
        val dvom = listOf(telo(vpr()), telo(vpr(id = b, stanje = "dovoljeno")), telo(), "{}").map { OdgovorLine.Ok(it) } + OdgovorLine.Nedosegljiva + OdgovorLine.Napaka(500, "notranja")
        for (o in dvom) assertEquals(IzidOdgovoraVprasanja.NEZNANO, odgovori(Pov(potem = o), v, true), "$o")
        assertEquals(IzidOdgovoraVprasanja.NEZNANO, odgovori(Pov(), v, true, podpisStanja = null))
        // odgovor je ze pri racunalniku: tudi napaka podpisa ali povezave ne sme postati »ni uspelo«
        val pade = object : PovezavaZLino by Pov() { override fun stanjeVprasanj(posiljatelj: String, cas: Long, enkratni: String, podpis: String): OdgovorLine = error("omrezje") }
        assertEquals(IzidOdgovoraVprasanja.NEZNANO, VprasanjaLine.odgovori(pade, naprava, v, true, 1, e, { _, _, _, _, _ -> "podpis" }, { _, _ -> "stanje" }))
        assertEquals(IzidOdgovoraVprasanja.NEZNANO, VprasanjaLine.odgovori(Pov(), naprava, v, true, 1, e, { _, _, _, _, _ -> "podpis" }, { _, _ -> error("kljuc") }))
        // zavrnitev ne potrebuje potrditve: nic se ne izvede
        assertEquals(IzidOdgovoraVprasanja.SPREJETO, odgovori(Pov(potem = OdgovorLine.Nedosegljiva), v, false))
    }

    @Test
    fun `odgovorjeno drugje zapre vprasanje, nedosegljiv racunalnik ne zapre nicesar`() {
        val prvo = VprasanjaLine.izberi(VprasanjaLine.razcleni(telo(vpr(), vpr(id = b)))!!.caka, emptySet(), emptySet())
        assertEquals(listOf(a, b), prvo.nova.map { it.id })
        assertTrue(prvo.zaprta.isEmpty())
        // a je medtem odobren na racunalniku: obvestilo in okno se umakneta, b ne obvesti znova
        val potem = VprasanjaLine.izberi(VprasanjaLine.razcleni(telo(vpr(stanje = "dovoljeno"), vpr(id = b)))!!.caka, setOf(a, b), emptySet())
        assertEquals(setOf(a), potem.zaprta)
        assertTrue(potem.nova.isEmpty())
        assertEquals(listOf(b), potem.vidna.map { it.id })
        for (o in listOf(OdgovorLine.Nedosegljiva, OdgovorLine.Napaka(404, "ni"), OdgovorLine.Ok("{}")))
            assertNull(VprasanjaLine.stanje(Pov(o), naprava, 1, e, { _, _ -> "podpis" }))
        assertEquals(1, VprasanjaLine.stanje(Pov(OdgovorLine.Ok(telo(vpr()))), naprava, 1, e, { _, _ -> "podpis" })!!.caka.size)
    }

    /** Oznaki izracunani s hashlib po izvajalec-orkestrator.server.ts oznakaOdobritve. */
    @Test
    fun `svoja odobritev telefona ni prikazana se enkrat`() {
        assertEquals("jjgsx", VprasanjaLine.oznakaOdobritve(a))
        assertEquals("nmjgy", VprasanjaLine.oznakaOdobritve(b))
        val caka = VprasanjaLine.razcleni(telo(vpr(), vpr(id = b)))!!.caka
        assertEquals(listOf(b), VprasanjaLine.izberi(caka, emptySet(), setOf("jjgsx")).nova.map { it.id })
        // obvestilo je prehitelo dogodek odobritve: umakne se
        assertEquals(setOf(a), VprasanjaLine.izberi(caka, setOf(a, b), setOf("jjgsx")).zaprta)
        // zaslon telefona odobritve ne kaze vec: isto vprasanje je spet vidno in obvesceno
        assertEquals(listOf(a), VprasanjaLine.izberi(caka, setOf(b), emptySet()).nova.map { it.id })
    }

    @Test
    fun `razmik je v mirovanju redkejsi, a pod rokom vprasanja`() {
        assertEquals(60_000L, VprasanjaLine.razmikMs(tece = true, caka = false))
        assertEquals(60_000L, VprasanjaLine.razmikMs(tece = false, caka = true))
        assertEquals(300_000L, VprasanjaLine.razmikMs(tece = false, caka = false))
        val v = eno(vpr())
        assertFalse(VprasanjaLine.jePoteklo(v, v.rok.plusSeconds(60)), "ura racunalnika je lahko drugacna")
        assertTrue(VprasanjaLine.jePoteklo(v, v.rok.plusSeconds(121)))
    }

    @Test
    fun `E odgovor z zap in cakal se prebere, starejsi odgovor brez njiju ostane veljaven`() {
        val staro = VprasanjaLine.razcleni(telo(vpr()))!!
        assertEquals(null, staro.zap)
        assertFalse(staro.cakal)
        val novo = VprasanjaLine.razcleni(telo(vpr()).dropLast(1) + ""","zap":7,"cakal":true,"sprememba":true}""")!!
        assertEquals(7L, novo.zap)
        assertTrue(novo.cakal)
        assertEquals(1, novo.caka.size)
    }

    @Test
    fun `E stanje z odkar poklice dolgo poizvedovanje, brez odkar ostane dosedanji klic`() {
        val klici = mutableListOf<Long?>()
        val odgovor = OdgovorLine.Ok(telo(vpr()).dropLast(1) + ""","zap":3,"cakal":true}""")
        val p = object : PovezavaZLino by Pov(odgovor) {
            override fun stanjeVprasanj(posiljatelj: String, cas: Long, enkratni: String, podpis: String): OdgovorLine {
                klici += null
                return odgovor
            }
            override fun stanjeVprasanj(posiljatelj: String, cas: Long, enkratni: String, podpis: String, odkar: Long?): OdgovorLine {
                klici += odkar
                return odgovor
            }
        }
        assertEquals(3L, VprasanjaLine.stanje(p, naprava, 1, e, { _, _ -> "podpis" }, 3)!!.zap)
        assertEquals(3L, VprasanjaLine.stanje(p, naprava, 1, e, { _, _ -> "podpis" })!!.zap)
        assertEquals(listOf<Long?>(3L, null), klici)
    }
}
