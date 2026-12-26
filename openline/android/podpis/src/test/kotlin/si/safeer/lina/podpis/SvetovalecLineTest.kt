package si.safeer.lina.podpis

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

/** Vprasanje svetovalcu na racunalniku (svetovalec-telefon.server.ts) po podpisani poti dogodki, nadaljuj, ustavi. */
class SvetovalecLineTest {
    private val naprava = "n-0123456789abcdef"
    private val vprasanje = """{"novo":"Kaj je bit?","zgodovina":[]}"""
    private val ok = OdgovorLine.Ok("{}")
    private val neznan = OdgovorLine.Napaka(0, IzidOddaje.NEZNAN)

    private fun stanje(st: Int, b: String) = """{"st":$st,"vrsta":"stanje","besedilo":${JsonPrimitive(b)}}"""
    private fun izid(st: Int, uspeh: Boolean, b: String) = """{"st":$st,"vrsta":"izid","ok":$uspeh,"besedilo":${JsonPrimitive(b)}}"""
    private fun dogodki(vararg d: String, koncano: Boolean = false) = OdgovorLine.Ok("""{"dogodki":[${d.joinToString(",")}],"koncano":$koncano}""")
    private val sprejem = stanje(1, "Vprašanje je pri svetovalcu na računalniku.")

    /** Racunalnik: [branja] so odgovori na zaporedna branja dogodkov po oddaji; ko jih zmanjka, ni novih dogodkov. */
    private inner class Racunalnik(vararg val branja: OdgovorLine, val priklop: OdgovorLine = ok, val oddaja: OdgovorLine = ok, val ustavitev: OdgovorLine = ok, val brezPriklopa: Boolean = false) : PovezavaZLino {
        val klici = mutableListOf<String>()
        val idji = mutableSetOf<String>()
        val enkratni = mutableListOf<String>()
        val od = mutableListOf<Long>()
        var oddano: Map<String, String> = emptyMap()
        var ustavljeno: Map<String, String> = emptyMap()
        private fun ne(): Nothing = error("ni za ta preizkus")
        private fun telo(t: String) = Json.parseToJsonElement(t).jsonObject.mapValues { it.value.jsonPrimitive.content }.also { idji += it.getValue("id"); enkratni += it.getValue("enkratni") }
        override fun dogodki(id: String, posiljatelj: String, cas: Long, enkratni: String, podpis: String, od: Long, cakaS: Int): OdgovorLine {
            assertEquals("safeer-lina-dogodki-v1\n$id\n$posiljatelj\n$cas\n$enkratni", podpis)
            idji += id; this.enkratni += enkratni
            if (klici.isEmpty() && !brezPriklopa) { klici += "priklop"; return priklop }
            klici += "branje"; this.od += od
            return branja.getOrElse(this.od.size - 1) { dogodki() }
        }
        override fun nadaljuj(telo: String): OdgovorLine { klici += "oddaja"; oddano = telo(telo); return oddaja }
        override fun ustavi(telo: String): OdgovorLine { klici += "ustavi"; ustavljeno = telo(telo); return ustavitev }
        override fun naloga(telo: String) = ne()
        override fun klici(telo: String) = ne()
        override fun sinhron(telo: String) = ne()
        override fun odobritev(telo: String) = ne()
        override fun seznani(telo: String) = ne()
        override fun stanjeSeznanitve(koda: String) = ne()
        override fun stanjeSeje(posiljatelj: String, cas: Long, enkratni: String, podpis: String) = ne()
    }

    private var ura = 0L
    private var n = 0
    private fun podpisi(sme: Boolean = true) = Podpisnik({ it.toString(Charsets.UTF_8) }, { naprava }) { sme }.let { p ->
        ZaslonLine.Podpisi({ 1000L + n }, { "e".repeat(16) + ++n }, p::podpisiDogodke, p::podpisiNadaljevanje, p::podpisiUstavitev, p::podpisiStanjeVprasanj, p::podpisiSlikoVprasanja)
    }
    private fun vprasaj(r: Racunalnik, vir: String = VirOdgovora.TIPKANO, sme: Boolean = true, ustavljeno: () -> Boolean = { false }) =
        SvetovalecLine.vprasaj(r, naprava, SvetovalecLine.novId(), vprasanje, vir, podpisi(sme), ustavljeno, ura = { ura }, spi = { ura += it })
    /** Telefon je bil vmes ugasnjen: vprasanje je ze na racunalniku. */
    private fun prevzemi(r: Racunalnik, ustavljeno: () -> Boolean = { false }) =
        SvetovalecLine.vprasaj(r, naprava, "svet-shranjeno0123456789abc", null, VirOdgovora.TIPKANO, podpisi(), ustavljeno, ura = { ura }, spi = { ura += it })

    @Test
    fun `priklop, podpisana oddaja z virom, sprejem ni del odgovora`() {
        val r = Racunalnik(dogodki(sprejem), dogodki(izid(2, true, "Bit je enota."), koncano = true))
        assertEquals(IzidSvetovalca.Odgovor("Bit je enota."), vprasaj(r, VirOdgovora.GLAS))
        assertEquals(listOf("priklop", "oddaja", "branje", "branje"), r.klici)
        val id = r.idji.single()
        assertTrue(Regex("^svet-[A-Za-z0-9_-]{20,48}$").matches(id), id)
        assertEquals(vprasanje to "glas", r.oddano["besedilo"] to r.oddano["vir"])
        assertTrue(r.oddano.getValue("podpis").startsWith("safeer-lina-nadaljuj-v2\n$id\n$naprava\n"))
        assertEquals(r.enkratni.size, r.enkratni.toSet().size, "vsaka zahteva ima svoj enkratni niz")
        assertEquals(listOf(0L, 1L), r.od)
        val drugo = Racunalnik(dogodki(sprejem, izid(2, true, "x"), koncano = true)).also { vprasaj(it) }
        assertNotEquals(id, drugo.idji.single(), "vsako vprasanje ima svoj id")
    }

    @Test
    fun `dolg odgovor se zlozi iz delov, tudi ce pridejo v razlicnih branjih`() {
        val enkrat = Racunalnik(dogodki(sprejem, stanje(2, "Prvi del. "), stanje(3, "Drugi\n\n"), izid(4, true, "del."), koncano = true))
        assertEquals(IzidSvetovalca.Odgovor("Prvi del. Drugi\n\ndel."), vprasaj(enkrat))
        val poDelih = Racunalnik(dogodki(sprejem), dogodki(), dogodki(stanje(2, "Prvi del. ")), dogodki(stanje(3, "Drugi\n\n")), dogodki(izid(4, true, "del."), koncano = true))
        assertEquals(IzidSvetovalca.Odgovor("Prvi del. Drugi\n\ndel."), vprasaj(poDelih))
        assertEquals(listOf(0L, 1L, 1L, 2L, 3L), poDelih.od)
    }

    @Test
    fun `neznan izid oddaje bere isti id in ne vprasa znova`() {
        val r = Racunalnik(dogodki(sprejem), dogodki(izid(2, true, "Da."), koncano = true), oddaja = neznan)
        assertEquals(IzidSvetovalca.Odgovor("Da."), vprasaj(r))
        assertEquals(1, r.klici.count { it == "oddaja" })
        assertEquals(1, r.idji.size)
        val niPrislo = Racunalnik(dogodki(), dogodki(izid(1, false, "Vprašanje ni prišlo."), koncano = true), oddaja = neznan)
        assertEquals(IzidSvetovalca.Razlog("Vprašanje ni prišlo."), vprasaj(niPrislo))
    }

    @Test
    fun `prekinjena povezava, zaseden streznik in pokvarjen odgovor med cakanjem se poskusijo znova`() {
        val r = Racunalnik(OdgovorLine.Nedosegljiva, dogodki(sprejem), neznan, OdgovorLine.Napaka(503, "x"), OdgovorLine.Napaka(429, "x"), OdgovorLine.Ok("ni json"), dogodki(izid(2, true, "Da."), koncano = true))
        assertEquals(IzidSvetovalca.Odgovor("Da."), vprasaj(r))
        assertEquals(listOf(0L, 0L, 1L, 1L, 1L, 1L, 1L), r.od)
        assertEquals(5 * 2_000L, ura, "med neuspelimi branji je premor")
    }

    @Test
    fun `do sprejema en sam poskus, razlog je jasen`() {
        for ((o, izid) in listOf(
            OdgovorLine.Napaka(404, "ni") to IzidSvetovalca.NiSvetovalca, OdgovorLine.Nedosegljiva to IzidSvetovalca.Nedosegljiv, neznan to IzidSvetovalca.Nedosegljiv,
            OdgovorLine.Napaka(503, "x") to IzidSvetovalca.Nedosegljiv, OdgovorLine.Napaka(429, "x") to IzidSvetovalca.Nedosegljiv, OdgovorLine.Napaka(403, "x") to IzidSvetovalca.Zavrnjen,
        )) {
            val r = Racunalnik(priklop = o)
            assertEquals(izid, vprasaj(r))
            assertEquals(listOf("priklop"), r.klici)
        }
        val zavrnjeno = Racunalnik(oddaja = OdgovorLine.Napaka(409, "x"))
        assertEquals(IzidSvetovalca.Zavrnjen, vprasaj(zavrnjeno))
        assertEquals(listOf("priklop", "oddaja"), zavrnjeno.klici)
        assertEquals(IzidSvetovalca.Nedosegljiv, vprasaj(Racunalnik(oddaja = OdgovorLine.Nedosegljiva)))
        assertEquals(0L, ura, "brez cakanja")
        val izgubljen = Racunalnik(dogodki(sprejem), OdgovorLine.Napaka(404, "ni"))
        assertEquals(IzidSvetovalca.BrezOdgovora, vprasaj(izgubljen), "po ponovnem zagonu Line vprasanje ni izgubilo svetovalca, samo odgovor")
    }

    @Test
    fun `brez Razumem in brez lastnikovega vira vprasanje ne zapusti telefona`() {
        val r = Racunalnik()
        assertEquals(IzidSvetovalca.NiPotrditve, vprasaj(r, sme = false))
        assertTrue(r.klici.isEmpty(), "brez vprasanja tudi priklopa ni")
        for (vir in listOf(VirOdgovora.SAMODEJNO, VirOdgovora.NEJASNO)) Racunalnik().let { assertEquals(IzidSvetovalca.Zavrnjen, vprasaj(it, vir)); assertTrue(it.klici.isEmpty()) }
    }

    @Test
    fun `ustavi po oddaji ustavi isti id, pred oddajo nicesar ne odda`() {
        val r = Racunalnik(dogodki(sprejem))
        assertEquals(IzidSvetovalca.Ustavljen, vprasaj(r) { r.od.size == 2 })
        assertEquals(listOf("priklop", "oddaja", "branje", "branje", "ustavi"), r.klici)
        assertEquals(r.idji.single(), r.ustavljeno["id"])
        assertTrue(r.ustavljeno.getValue("podpis").startsWith("safeer-lina-ustavi-v1\n"))
        val prej = Racunalnik()
        assertEquals(IzidSvetovalca.Ustavljen, vprasaj(prej) { true })
        assertEquals(listOf("priklop", "ustavi"), prej.klici, "kanal brez vprasanja se sprosti")
    }

    @Test
    fun `odgovor, ki pride hkrati z ustavitvijo, ni odgovor`() {
        val r = Racunalnik(dogodki(sprejem), dogodki(izid(2, true, "Bit je enota."), koncano = true))
        assertEquals(IzidSvetovalca.Ustavljen, vprasaj(r) { r.od.size == 2 })
    }

    @Test
    fun `nepotrjena ustavitev ni ustavitev`() {
        for (o in listOf(neznan, OdgovorLine.Nedosegljiva, OdgovorLine.Napaka(503, "x"), OdgovorLine.Napaka(403, "x"))) {
            val r = Racunalnik(dogodki(sprejem), ustavitev = o)
            assertEquals(IzidSvetovalca.UstavitevNepotrjena, vprasaj(r) { r.od.size == 1 }, "$o")
        }
        val niVec = Racunalnik(dogodki(sprejem), ustavitev = OdgovorLine.Napaka(404, "ni"))
        assertEquals(IzidSvetovalca.Ustavljen, vprasaj(niVec) { niVec.od.size == 1 }, "racunalnik vprasanja nima vec")
        assertEquals(IzidSvetovalca.Ustavljen, vprasaj(Racunalnik(ustavitev = neznan)) { true }, "vprasanje ni bilo oddano")
    }

    @Test
    fun `trije zaporedni nerazumljivi odgovori koncajo cakanje`() {
        val slab = OdgovorLine.Ok("ni json")
        val r = Racunalnik(dogodki(sprejem), slab, slab, dogodki(), slab, slab, slab, dogodki(izid(2, true, "Prepozno."), koncano = true))
        assertEquals(IzidSvetovalca.Neveljaven, vprasaj(r))
        assertEquals("ustavi", r.klici.last(), "racunalnik ne dela v prazno")
        assertTrue(ura < 60_000, "$ura")
    }

    @Test
    fun `shranjeno vprasanje se samo prevzame, nikoli ne odda znova`() {
        val r = Racunalnik(dogodki(sprejem, stanje(2, "Bit je "), izid(3, true, "enota."), koncano = true), brezPriklopa = true)
        assertEquals(IzidSvetovalca.Odgovor("Bit je enota."), prevzemi(r))
        assertEquals(listOf("branje"), r.klici)
        assertEquals("svet-shranjeno0123456789abc", r.idji.single())
        val seDela = Racunalnik(OdgovorLine.Nedosegljiva, dogodki(sprejem), dogodki(), dogodki(izid(2, true, "Da."), koncano = true), brezPriklopa = true)
        assertEquals(IzidSvetovalca.Odgovor("Da."), prevzemi(seDela), "povezava se sele vzpostavlja")
        assertEquals(IzidSvetovalca.BrezOdgovora, prevzemi(Racunalnik(OdgovorLine.Napaka(404, "ni"), brezPriklopa = true)), "izteklo")
        ura = 0
        val brez = Racunalnik(OdgovorLine.Nedosegljiva, neznan, OdgovorLine.Napaka(503, "x"), dogodki(izid(1, true, "x"), koncano = true), brezPriklopa = true)
        assertEquals(IzidSvetovalca.Prekinjen, prevzemi(brez))
        assertTrue(ura < 60_000 && "ustavi" !in brez.klici, "lastnik ne caka 9 min, odgovor ostane na racunalniku")
        val ustavljen = Racunalnik(dogodki(sprejem), brezPriklopa = true)
        assertEquals(IzidSvetovalca.Ustavljen, prevzemi(ustavljen) { ustavljen.od.size == 1 })
        assertEquals("ustavi", ustavljen.klici.last())
    }

    @Test
    fun `koda razloga pride do telefona, neznana ali neveljavna ga ne pokvari`() {
        fun razlog(koda: String, b: String = "V jeziku racunalnika.") = vprasaj(Racunalnik(dogodki(sprejem, """{"st":2,"vrsta":"izid","ok":false,"besedilo":"$b"$koda}""", koncano = true)))
        assertEquals(IzidSvetovalca.Razlog("V jeziku racunalnika.", "zaseden"), razlog(""","koda":"zaseden""""))
        assertEquals(IzidSvetovalca.Razlog("", "predolgo"), razlog(""","koda":"predolgo"""", ""))
        for (k in listOf("", ""","koda":7""", ""","koda":null""", ""","koda":"${"x".repeat(41)}"""")) assertEquals(IzidSvetovalca.Razlog("V jeziku racunalnika."), razlog(k), k)
        assertEquals(IzidSvetovalca.BrezOdgovora, razlog("", " "))
    }

    @Test
    fun `po roku brez stika odgovor ostane na racunalniku`() {
        val r = Racunalnik(dogodki(sprejem), *Array(400) { OdgovorLine.Nedosegljiva })
        assertEquals(IzidSvetovalca.Prekinjen, vprasaj(r))
        assertTrue("ustavi" !in r.klici)
    }

    @Test
    fun `po roku telefon vprasanje ustavi, prazen ali manjkajoc izid ni odgovor`() {
        val r = Racunalnik(dogodki(sprejem))
        assertEquals(IzidSvetovalca.BrezOdgovora, vprasaj(r))
        assertEquals("ustavi", r.klici.last())
        assertTrue(ura >= SvetovalecLine.ROK_MS && SvetovalecLine.ROK_MS > 8 * 60_000L, "racunalnik ima 8 min")
        assertEquals(IzidSvetovalca.BrezOdgovora, vprasaj(Racunalnik(dogodki(sprejem, izid(2, true, " "), koncano = true))))
        assertEquals(IzidSvetovalca.BrezOdgovora, vprasaj(Racunalnik(dogodki(sprejem, koncano = true))))
    }
}
