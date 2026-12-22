package si.safeer.lina.podpis

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Linin zaslon s telefona (zaslon-telefon.server.ts): delo, vrsta vprasanja, dopolni, spremeni, samo prvi korak in ustavi. */
class ZaslonLineTest {
    private val naprava = "n-0123456789abcdef"
    private val e = "e".repeat(16)
    private val zg = "b".repeat(64)
    private val kanal = "zaslon-N-0012-22efdab53ae8dd3aefb8d8ae"

    private fun vpr(orodje: String, naloga: String = "zaslon-N-0012", odrezano: Boolean = false, id: String = "0123456789abcdef") =
        """{"id":"$id","naloga":"$naloga","orodje":"$orodje","predogled":"Kliknem gumb »Pošlji«?","odrezano":$odrezano,"razlogi":[],"nevarno":false,""" +
            """"cas":"2026-12-22T10:00:00.000Z","rok":"2026-12-22T10:30:00.000Z","zgostitev":"$zg","stanje":"caka","kdo":null}"""
    private fun tek(naloga: String, vararg vrstice: String, stanje: String = "tece") =
        """{"naloga":"$naloga","mapa":"","stanje":"$stanje","vrstice":[${vrstice.joinToString(",") { JsonPrimitive(it).toString() }}]}"""
    private fun teloStanja(teki: String, vararg v: String) = """{"teki":[$teki],"vprasanja":[${v.joinToString(",")}]}"""
    private fun stanje(teki: String, vararg v: String) = VprasanjaLine.razcleni(teloStanja(teki, *v))!!

    private class Pov(var priklop: OdgovorLine = OdgovorLine.Ok("{}"), var ukaz: OdgovorLine = OdgovorLine.Ok("{}"), var stanje: OdgovorLine = OdgovorLine.Nedosegljiva) : PovezavaZLino {
        val poslano = mutableListOf<Pair<String, String>>()
        private fun ne(): Nothing = error("ni za ta preizkus")
        override fun naloga(telo: String) = ne()
        override fun dogodki(id: String, posiljatelj: String, cas: Long, enkratni: String, podpis: String, od: Long, cakaS: Int): OdgovorLine {
            poslano += "dogodki" to "$id|$posiljatelj|$cas|$enkratni|$podpis|$od|$cakaS"; return priklop
        }
        override fun klici(telo: String) = ne()
        override fun sinhron(telo: String) = ne()
        override fun odobritev(telo: String) = ne()
        override fun ustavi(telo: String): OdgovorLine { poslano += "ustavi" to telo; return ukaz }
        override fun nadaljuj(telo: String): OdgovorLine { poslano += "nadaljuj" to telo; return ukaz }
        override fun seznani(telo: String) = ne()
        override fun stanjeSeznanitve(koda: String) = ne()
        override fun stanjeSeje(posiljatelj: String, cas: Long, enkratni: String, podpis: String) = ne()
        override fun stanjeVprasanj(posiljatelj: String, cas: Long, enkratni: String, podpis: String): OdgovorLine { poslano += "stanje" to podpis; return stanje }
        override fun slikaVprasanja(id: String, posiljatelj: String, cas: Long, enkratni: String, podpis: String, napredek: (Long, Long) -> Boolean): OdgovorLine {
            poslano += "slika" to "$id|$posiljatelj|$cas|$enkratni|$podpis"
            if (stanje is OdgovorLine.Ok) napredek(5, 10)
            return stanje
        }
        fun telo(i: Int = poslano.size - 1) = Json.parseToJsonElement(poslano[i].second).jsonObject.mapValues { it.value.jsonPrimitive.content }
    }

    /** Pravi podpisnik (nizi iz NiziLine); podpis = niz sam, da preizkus vidi, kaj je podpisano. */
    private fun podpisi(sme: Boolean = true): ZaslonLine.Podpisi {
        val p = Podpisnik({ it.toString(Charsets.UTF_8) }, { naprava }) { sme }
        var n = 0
        return ZaslonLine.Podpisi({ 1000L + n }, { e + ++n }, p::podpisiDogodke, p::podpisiNadaljevanje, p::podpisiUstavitev, p::podpisiStanjeVprasanj, p::podpisiSlikoVprasanja)
    }

    @Test
    fun `delo na Lininem zaslonu pride iz teka z njeno oznako, drugi teki in koncano delo ne`() {
        val z = stanje(
            tek("x", "Korak 9 od 9: tuje") + "," + tek("zaslon-N-0011", "Korak 1 od 25: staro", stanje = "koncano") + "," +
                tek("zaslon-N-0012", "Naloga: Uredi mapo", "Korak 2 od 25: Berem okno.", "Vprasanje: zaslon_potrditev", "Naloga: Uredi mapo + samo december", "Korak 3 od 25: klik na »Naprej«"),
        ).zaslon!!
        assertEquals(DeloZaslona("N-0012", "Uredi mapo + samo december", 3, 25, "klik na »Naprej«"), z)
        assertNull(stanje(tek("o-0123456789abcdef", "Korak 1 od 2: x")).zaslon)
        assertNull(stanje(tek("zaslon-N-0012", stanje = "koncano")).zaslon)
        // brez vrstic ali z neznano vrstico (novejsa Lina): delo tece, korak ni znan
        assertEquals(DeloZaslona("N-0012", "", null, null, ""), stanje(tek("zaslon-N-0012", "Korak: nekaj novega")).zaslon)
        assertEquals("ab", stanje(tek("zaslon-N-0012", "Korak 1 od 2: a‮b")).zaslon!!.opis)
        for (slabo in listOf("zaslon-", "zaslon-N-12", "zaslon-N-0012-x", "xzaslon-N-0012", "zaslon-N-0012\n")) assertNull(ZaslonLine.koda(slabo), slabo)
    }

    @Test
    fun `vrsto vprasanja doloci Linin tek, ne ime orodja agenta`() {
        val v = stanje(tek("zaslon-N-0012"), vpr("zaslon_potrditev"), vpr("zaslon_nacrt_prvi", id = "a".repeat(16)), vpr("zaslon_cakam", id = "b".repeat(16)), vpr("zaslon_novo", id = "c".repeat(16)),
            vpr("zaslon_potrditev", naloga = "o-0123456789abcdef", id = "d".repeat(16))).caka
        assertEquals(listOf(VrstaVprasanjaZaslona.POTRDITEV, VrstaVprasanjaZaslona.NACRT_ALI_PRVI, VrstaVprasanjaZaslona.CAKAM, null, null), v.map { it.zaslon })
        assertEquals(listOf("N-0012", "N-0012", "N-0012", "N-0012", null), v.map { it.koda })
        assertTrue(v.all { it.smeDovoliti && it.smeZavrniti }, "neznana vrsta ostane navadno vprasanje")
        assertEquals(listOf(false, false, false, true, true, false), VrstaVprasanjaZaslona.entries.map { it.zavrniUstavi })
    }

    /** Kanal izracunan s hashlib: sha256("n-0123456789abcdef\nN-0012")[:24]. */
    @Test
    fun `kanal je svoj za napravo in nalogo in ga racunalnik sprejme`() {
        assertEquals(kanal, ZaslonLine.kanal("N-0012", naprava))
        assertNotEquals(kanal, ZaslonLine.kanal("N-0013", naprava))
        assertNotEquals(kanal, ZaslonLine.kanal("N-0012", "n-fedcba9876543210"))
        assertTrue(Regex("^[A-Za-z0-9_-]{22,64}$").matches(kanal))
    }

    @Test
    fun `dopolni in spremeni - priklop, nato podpisano besedilo z oznako in virom`() {
        val p = Pov()
        assertEquals(IzidZaslona.SPREJETO, ZaslonLine.poslji(p, naprava, "N-0012", UkazZaslona.DOPOLNI, "  samo december ", VirOdgovora.TIPKANO, podpisi()))
        assertEquals(listOf("dogodki", "nadaljuj"), p.poslano.map { it.first })
        assertEquals("$kanal|$naprava|1000|${e}1|safeer-lina-dogodki-v1\n$kanal\n$naprava\n1000\n${e}1|0|0", p.poslano[0].second)
        val t = p.telo()
        assertEquals("[zaslon:dopolni]\nsamo december", t["besedilo"])
        assertEquals("tipkano", t["vir"])
        assertEquals("safeer-lina-nadaljuj-v2\n$kanal\n$naprava\n1001\n${e}2\ntipkano\n[zaslon:dopolni]\nsamo december", t["podpis"])
        ZaslonLine.poslji(p, naprava, "N-0012", UkazZaslona.SPREMENI, "Uredi slike", VirOdgovora.GLAS, podpisi())
        assertEquals("[zaslon:spremeni]\nUredi slike" to "glas", p.telo()["besedilo"] to p.telo()["vir"])
    }

    @Test
    fun `predolgo, prazno ali ne lastnikovo besedilo ne zapusti telefona`() {
        val p = Pov()
        assertTrue(ZaslonLine.smePoslati(UkazZaslona.DOPOLNI, "x".repeat(300)) && ZaslonLine.smePoslati(UkazZaslona.SPREMENI, "x".repeat(1000)))
        for ((u, b) in listOf(UkazZaslona.DOPOLNI to "x".repeat(301), UkazZaslona.SPREMENI to "x".repeat(1001), UkazZaslona.DOPOLNI to "  ", UkazZaslona.DOPOLNI to "a\ud800")) {
            assertFalse(ZaslonLine.smePoslati(u, b))
            assertEquals(IzidZaslona.NAPAKA, ZaslonLine.poslji(p, naprava, "N-0012", u, b, VirOdgovora.TIPKANO, podpisi()))
        }
        for (vir in listOf(VirOdgovora.SAMODEJNO, VirOdgovora.NEJASNO)) assertEquals(IzidZaslona.NAPAKA, ZaslonLine.poslji(p, naprava, "N-0012", UkazZaslona.DOPOLNI, "x", vir, podpisi()))
        assertTrue(p.poslano.isEmpty())
        // brez »Razumem« se navodilo ne podpise; priklop je samo branje
        assertEquals(IzidZaslona.NI_POTRDITVE, ZaslonLine.poslji(p, naprava, "N-0012", UkazZaslona.DOPOLNI, "x", VirOdgovora.TIPKANO, podpisi(sme = false)))
        assertEquals(listOf("dogodki"), p.poslano.map { it.first })
    }

    @Test
    fun `izidi - koncana ali spremenjena naloga, nedosegljiv racunalnik, neznan izid`() {
        fun po(priklop: OdgovorLine, ukaz: OdgovorLine = OdgovorLine.Ok("{}")) = Pov(priklop, ukaz).let { p ->
            ZaslonLine.poslji(p, naprava, "N-0012", UkazZaslona.DOPOLNI, "x", VirOdgovora.TIPKANO, podpisi()) to p.poslano.size
        }
        val ok = OdgovorLine.Ok("{}")
        val neznan = OdgovorLine.Napaka(0, IzidOddaje.NEZNAN)
        assertEquals(IzidZaslona.NE_TECE to 1, po(OdgovorLine.Napaka(404, "ni")))
        assertEquals(IzidZaslona.NEDOSEGLJIV to 1, po(OdgovorLine.Nedosegljiva))
        assertEquals(IzidZaslona.NEDOSEGLJIV to 1, po(neznan), "branje ni nicesar spremenilo")
        assertEquals(IzidZaslona.NAPAKA to 1, po(OdgovorLine.Napaka(403, "zavrnjeno")))
        assertEquals(IzidZaslona.NE_TECE to 2, po(ok, OdgovorLine.Napaka(409, "ni-v-teku")))
        assertEquals(IzidZaslona.NEZNAN to 2, po(ok, neznan))
    }

    @Test
    fun `ustavi gre brez priklopa in brez Razumem`() {
        val p = Pov()
        assertEquals(Ustavitev(true), ZaslonLine.ustavi(p, naprava, "N-0012", podpisi(sme = false)))
        assertEquals(mapOf("id" to kanal, "posiljatelj" to naprava, "cas" to "1000", "enkratni" to "${e}1", "podpis" to "safeer-lina-ustavi-v1\n$kanal\n$naprava\n1000\n${e}1"), p.telo())
        assertEquals(1, p.poslano.size, "potrjene ustavitve ni treba preverjati")
    }

    /** Pregled 22. 12. 2026: »Ustavi« s starega obvestila je trdil »Lina je ustavljena«, tekla pa je druga naloga. */
    @Test
    fun `ustavljeno sele po potrditvi racunalnika, druga naloga je povedana`() {
        val druga = OdgovorLine.Ok(teloStanja(tek("zaslon-N-0012", stanje = "koncano") + "," + tek("zaslon-N-0013", "Naloga: Druga", "Korak 2 od 25: x")))
        val ista = OdgovorLine.Ok(teloStanja(tek("zaslon-N-0012")))
        val nic = OdgovorLine.Ok(teloStanja(tek("zaslon-N-0012", stanje = "koncano") + "," + tek("o-0123456789abcdef")))
        fun po(ukaz: OdgovorLine, stanje: OdgovorLine) = ZaslonLine.ustavi(Pov(ukaz = ukaz, stanje = stanje), naprava, "N-0012", podpisi())
        for (zavrnjeno in listOf(OdgovorLine.Napaka(500, "notranja"), OdgovorLine.Nedosegljiva, OdgovorLine.Napaka(0, IzidOddaje.NEZNAN))) {
            assertEquals(Ustavitev(false, DeloZaslona("N-0013", "Druga", 2, 25, "x")), po(zavrnjeno, druga))
            assertEquals(Ustavitev(false), po(zavrnjeno, ista), "ista naloga se tece")
            assertEquals(Ustavitev(true), po(zavrnjeno, nic), "na Lininem zaslonu ne tece nic")
            for (dvom in listOf(OdgovorLine.Nedosegljiva, OdgovorLine.Ok("{}"), OdgovorLine.Napaka(500, "notranja"))) assertEquals(Ustavitev(false), po(zavrnjeno, dvom), "stanja ne vemo")
        }
    }

    /** Pregled 22. 12. 2026: 202 pomeni samo, da je odgovor zapisan; okno ga je lahko prehitelo. Izid pove vrstica teka. */
    @Test
    fun `odgovor velja sele, ko ga sprejme zanka`() {
        val v = stanje(tek("zaslon-N-0012"), vpr("zaslon_potrditev")).caka.single()
        fun po(vararg teki: String) = ZaslonLine.potrdi(Pov(stanje = OdgovorLine.Ok(teloStanja(teki.joinToString(",")))), naprava, v, podpisi())
        assertEquals(IzidOdgovoraVprasanja.SPREJETO, po(tek("zaslon-N-0012", "Odgovor 0123456789abcdef: velja", "Korak 4 od 25: x")))
        assertEquals(IzidOdgovoraVprasanja.SPREJETO, po(tek("zaslon-N-0013"), tek("zaslon-N-0012", "Odgovor 0123456789abcdef: velja", stanje = "napaka")), "z odgovorom se je naloga koncala")
        assertEquals(IzidOdgovoraVprasanja.ZAPRTO, po(tek("zaslon-N-0012", "Odgovor 0123456789abcdef: ne velja")))
        // ne vemo: ne »dovoljeno« ne »zavrnjeno«; vrstico drugega agenta si vsak napise sam
        for (dvom in listOf(tek("zaslon-N-0012"), tek("zaslon-N-0012", "Odgovor aaaaaaaaaaaaaaaa: velja"), tek("o-0123456789abcdef", "Odgovor 0123456789abcdef: velja"), tek("zaslon-N-0012", "Odgovor 0123456789abcdef: velja in se kaj"))) {
            assertEquals(IzidOdgovoraVprasanja.NEZNANO, po(dvom), dvom)
        }
        assertEquals(IzidOdgovoraVprasanja.NEZNANO, ZaslonLine.potrdi(Pov(), naprava, v, podpisi()))
        // odgovor je ze pri racunalniku: tudi napaka povezave ne sme postati »ni uspelo«
        val pade = object : PovezavaZLino by Pov() { override fun stanjeVprasanj(posiljatelj: String, cas: Long, enkratni: String, podpis: String): OdgovorLine = error("omrezje") }
        assertEquals(IzidOdgovoraVprasanja.NEZNANO, ZaslonLine.potrdi(pade, naprava, v, podpisi()))
    }

    @Test
    fun `samo prvi korak je odgovor na prikazano vprasanje, ce ga je telefon pokazal celega`() {
        val p = Pov()
        fun v(orodje: String, odrezano: Boolean = false) = stanje(tek("zaslon-N-0012"), vpr(orodje, odrezano = odrezano)).caka.single()
        assertEquals(IzidZaslona.SPREJETO, ZaslonLine.dovoliSamoPrvi(p, naprava, v("zaslon_nacrt_prvi"), podpisi()))
        assertEquals("[zaslon:samo_prvi]\n0123456789abcdef\n$zg", p.telo()["besedilo"])
        val koliko = p.poslano.size
        for (slabo in listOf(v("zaslon_nacrt"), v("zaslon_potrditev"), v("zaslon_nacrt_prvi", odrezano = true))) assertEquals(IzidZaslona.NAPAKA, ZaslonLine.dovoliSamoPrvi(p, naprava, slabo, podpisi()))
        assertEquals(koliko, p.poslano.size)
    }

    /** Zacetek veljavnega PNG [s] x [v] (glava in IHDR); vec telefon pred prikazom ne preverja. */
    private fun png(s: Int, v: Int): ByteArray = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A) +
        java.nio.ByteBuffer.allocate(20).putInt(13).put("IHDR".toByteArray()).putInt(s).putInt(v).putInt(0).array()
    private fun teloSlike(b: ByteArray) = OdgovorLine.Ok(String(b, Charsets.ISO_8859_1))
    private fun slika(p: Pov, v: VprasanjeAgenta, sme: Boolean = true) = ZaslonLine.slika(p, naprava, v, podpisi(sme)) { _, _ -> true }

    @Test
    fun `slika okna - podpisana poizvedba za to vprasanje, samo veljaven PNG`() {
        val v = stanje(tek("zaslon-N-0012"), vpr("zaslon_slika", odrezano = true)).caka.single()
        assertEquals(VrstaVprasanjaZaslona.SLIKA, v.zaslon)
        assertFalse(v.smeDovoliti, "po navadni poti slike ni mogoce dovoliti")
        val p = Pov(stanje = teloSlike(png(1920, 1080)))
        assertTrue((slika(p, v, sme = false) as SlikaOkna.Png).bajti.contentEquals(png(1920, 1080)), "branje brez Razumem")
        assertEquals("0123456789abcdef|$naprava|1000|${e}1|safeer-lina-agent-vprasanje-slika-v1\n$naprava\n0123456789abcdef\n1000\n${e}1", p.poslano.single().second)
        val slabi = listOf(OdgovorLine.Napaka(404, "ni"), OdgovorLine.Napaka(413, "prevelika"), OdgovorLine.Nedosegljiva, OdgovorLine.Ok(""), OdgovorLine.Ok("{}"),
            teloSlike("ni slika, ampak besedilo dovolj dolgo".toByteArray()), teloSlike(png(0, 10)), teloSlike(png(10, 4097)), teloSlike(png(10, 10).copyOf(20)))
        for (o in slabi) assertEquals(SlikaOkna.Ni, slika(Pov(stanje = o), v), "$o")
        assertEquals(SlikaOkna.Zasedeno, slika(Pov(stanje = OdgovorLine.Napaka(429, "prevec")), v))
        val navadno = stanje(tek("zaslon-N-0012"), vpr("zaslon_potrditev", odrezano = true)).caka.single()
        assertEquals(SlikaOkna.Ni, slika(p, navadno))
        assertEquals(1, p.poslano.size)
        assertNull(NiziLine.nizSlikeVprasanja(naprava, "0123456789abcdef\nx", 1, e))
    }

    /** Lastnik 22. 12. 2026 07:52: tudi zunaj doma. */
    @Test
    fun `slika okna pride tudi prek releja, napredek gre skozi izbrano pot`() {
        val png = teloSlike(png(10, 10))
        val rele = Pov(stanje = png)
        val i = IzbirnaPovezava(Pov(stanje = OdgovorLine.Nedosegljiva), null, rele, { l, _, g -> l() ?: g?.invoke() })
        val koraki = mutableListOf<Pair<Long, Long>>()
        assertEquals(png, i.slikaVprasanja("0123456789abcdef", naprava, 1, e, "p") { p, v -> koraki += p to v; true })
        assertEquals(listOf(5L to 10L), koraki)
    }

    @Test
    fun `dovoli sliko veze prikazano vprasanje in gre samo za vprasanje o sliki`() {
        val p = Pov()
        val v = stanje(tek("zaslon-N-0012"), vpr("zaslon_slika", odrezano = true)).caka.single()
        val odtis = "0f".repeat(32)
        assertEquals(IzidZaslona.SPREJETO, ZaslonLine.dovoliSliko(p, naprava, v, odtis, podpisi()))
        assertEquals("[zaslon:dovoli_sliko]\n0123456789abcdef\n$zg\n$odtis" to "tipkano", p.telo()["besedilo"] to p.telo()["vir"])
        assertEquals(IzidZaslona.NE_TECE, ZaslonLine.dovoliSliko(Pov(ukaz = OdgovorLine.Napaka(409, "ni-v-teku")), naprava, v, odtis, podpisi()))
        assertEquals(IzidZaslona.NI_POTRDITVE, ZaslonLine.dovoliSliko(p, naprava, v, odtis, podpisi(sme = false)))
        val koliko = p.poslano.size
        for (drugo in listOf("zaslon_potrditev", "zaslon_nacrt_prvi")) assertEquals(IzidZaslona.NAPAKA, ZaslonLine.dovoliSliko(p, naprava, stanje(tek("zaslon-N-0012"), vpr(drugo)).caka.single(), odtis, podpisi()))
        assertEquals(IzidZaslona.NAPAKA, ZaslonLine.dovoliSliko(p, naprava, stanje(tek("x"), vpr("zaslon_slika", naloga = "o-0123456789abcdef")).caka.single(), odtis, podpisi()))
        assertEquals(koliko, p.poslano.size)
    }

    @Test
    fun `lega slike - cela ob odprtju, povecava okoli prstov, nikoli s povrsine`() {
        val cela = LegaSlike(100f, 200f, 1000f, 500f).naSredino()
        assertEquals(listOf(0.1f, 0f, 75f), listOf(cela.faktor, cela.x, cela.y))
        assertEquals(cela, cela.premakni(30f, -40f), "cele slike ni kam premakniti")
        val dvakrat = cela.povecaj(2f, 100f, 100f)
        assertEquals(listOf(0.2f, -100f, 50f), listOf(dvakrat.faktor, dvakrat.x, dvakrat.y), "desni rob pod prstom ostane")
        assertEquals(0f, dvakrat.premakni(500f, 0f).x)
        assertEquals(-100f, dvakrat.premakni(-500f, 0f).x)
        assertEquals(cela, dvakrat.povecaj(0.5f), "manj kot cela ni mogoce")
        assertEquals(LegaSlike.NAJVEC, cela.povecaj(99f).merilo)
    }

    @Test
    fun `med delom na Lininem zaslonu telefon bere pogosteje`() {
        assertEquals(10_000L, VprasanjaLine.razmikMs(tece = true, caka = false, zaslon = true))
        assertEquals(60_000L, VprasanjaLine.razmikMs(tece = true, caka = false))
    }
}
