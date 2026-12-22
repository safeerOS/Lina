package si.safeer.lina.protocol

import java.util.Locale
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Isti primeri kot src/lib/lina/filter-klicev.test.ts (pravili morata biti enaki na racunalniku in telefonu). Stevilke so izmisljene. */
class FilterKlicevTest {
    private val nemec = "+4900000010"
    private val domaca = "+38640000181"
    private val dan = 86_400_000L
    private val zdaj = 1_800_000_000_000L

    private fun stanje(blokirane: List<String> = emptyList(), tujina: Boolean = true, izjeme: String = "") =
        NezeleniKlici(blokirane.map { VnosSeznama(it, true, 1) }, Tujina(tujina, izjeme, 1))

    private fun odloci(od: String, s: NezeleniKlici, znane: List<String> = emptyList()) = FilterKlicev.odlocitev(od, s, znane)

    @Test fun `stevilke v sili niso nikoli blokirane in ne gredo na seznam`() {
        for (s in listOf("112", "113", "+386112", "00386113", "0112", "911", "999")) {
            assertTrue(TakeoverPolicy.isEmergency(s), s)
            assertNull(odloci(s, stanje(listOf("112", "+386112", s))), s)
            assertFalse(FilterKlicev.jeBlokirljiva(s), s)
            assertEquals(NezeleniKlici(), NezeleniKlici().blokiraj(s, true, zdaj))
        }
        assertFalse(TakeoverPolicy.isEmergency(domaca))
    }

    @Test fun `crna lista v vsaki obliki, velja tudi za stik`() {
        for (s in listOf(domaca, "040 000 181", "0038640000181"))
            assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(s, stanje(listOf(domaca), tujina = false), listOf(domaca)), s)
        assertNull(odloci("+4940000181", stanje(listOf(domaca), tujina = false)), "cela stevilka, ne zadnjih 8 stevk")
        assertEquals(listOf(domaca), NezeleniKlici().blokiraj("040 000 181", true, 1).blokiraj(domaca, true, 2).blokirane)
    }

    @Test fun `tujina - samo E164 brez 386, izjeme po drzavi, stevilki in znanih`() {
        assertEquals(RazlogZavrnitve.TUJINA, odloci(nemec, stanje()))
        assertEquals(RazlogZavrnitve.TUJINA, odloci("004900000555", stanje()))
        assertNull(odloci(nemec, stanje(tujina = false)))
        assertNull(odloci(nemec, NezeleniKlici()), "privzeto izklopljeno")
        assertNull(odloci(nemec, stanje(izjeme = "+385, +49")))
        assertNull(odloci(nemec, stanje(izjeme = nemec)))
        assertNull(odloci(nemec, stanje(), listOf("0049 00000010")))
        // »41...« brez + je lahko slovenska 041 brez nicle: ne ugibamo
        for (s in listOf(domaca, "040000181", "41000181", "4900000555", "", "anonymous", "+anonymous")) assertNull(odloci(s, stanje()), s)
        for (s in listOf("+266696687", "+7378742833", "+2562533", "+8566696", "+86282452253")) {
            assertNull(odloci(s, stanje()), s)
            assertFalse(FilterKlicev.jeBlokirljiva(s), s)
        }
    }

    @Test fun `stevilke znanih z racunalnika smejo iz tujine, blokada velja tudi zanje`() {
        assertNull(odloci(nemec, stanje().copy(znane = listOf(nemec))))
        assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(nemec, stanje(listOf(nemec)).copy(znane = listOf(nemec))))
    }

    @Test fun `izjeme - napacen vnos je viden`() {
        assertEquals(listOf("+385", "+43", "+3902555") to emptyList<String>(), FilterKlicev.razberiIzjeme("+385; 0043\n+39 02 555"))
        assertEquals(listOf("Hrvaška"), FilterKlicev.razberiIzjeme("Hrvaška").second)
    }

    @Test fun `izbira drzave po imenu`() {
        val sl = FilterKlicev.drzaveZaIzbiro(Locale("sl"))
        assertTrue(sl.any { it.first == "+43" && it.second == "Avstrija (+43)" }, sl.take(3).toString())
        assertTrue(sl.all { Regex("^\\+[1-9]\\d{0,2}$").matches(it.first) && it.first != "+386" })
        assertEquals("Austria (+43)", FilterKlicev.drzaveZaIzbiro(Locale.ENGLISH).first { it.first == "+43" }.second)
        val s = NezeleniKlici().nastaviTujino(true, "+385, 0043, +43, Avstrija", 5)
        assertEquals("+385, +43", s.tujina.izjeme)
        assertNull(odloci("+431234567", s))
        assertNull(odloci("+3851234567", s))
        assertEquals(RazlogZavrnitve.TUJINA, odloci("+491234567", s))
    }

    // --- stevilke, ki jih je blokirala Lina: isti seznam, a samo ugibanje ---

    @Test fun `prepoznana stevilka je v istem seznamu, zavrnjena in se da odblokirati za vedno`() {
        val s = NezeleniKlici().blokiraj(domaca, true, 5).blokirajSamodejno(listOf(nemec, "0049 00000010", "040 000 181", "112", "", "+266696687"), 1)
        assertEquals(listOf(domaca, nemec), s.blokirane, "brez dvojnikov, sile in skritih")
        assertEquals(false, s.vnos(domaca)!!.samodejno, "uporabnikova blokada ostane njegova")
        assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(nemec, s))
        val odblokirana = s.blokiraj(nemec, false, 10)
        assertNull(odloci(nemec, odblokirana))
        assertEquals(odblokirana, odblokirana.blokirajSamodejno(listOf(nemec), 99), "odblokirane Lina ne blokira znova")
        assertTrue(FilterKlicev.izvzeta(nemec, odblokirana, emptyList()))
    }

    @Test fun `prepoznava ne velja za dovoljeno drzavo, zaupano ali znano stevilko, uporabnikova blokada velja`() {
        val s = NezeleniKlici().blokirajSamodejno(listOf(nemec), 1)
        assertFalse(FilterKlicev.izvzeta(nemec, s, emptyList()))
        for (x in listOf(s.nastaviTujino(false, "+49", 5) to emptyList(), s.copy(znane = listOf(nemec)) to emptyList(), s to listOf("0049 00000010"))) {
            assertNull(odloci(nemec, x.first, x.second), "$x")
            assertTrue(FilterKlicev.izvzeta(nemec, x.first, x.second), "$x")
            val sam = x.first.blokiraj(nemec, true, 7)
            assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(nemec, sam, x.second), "uporabnik je blokado potrdil")
            assertEquals(listOf(nemec), sam.blokirane)
        }
    }

    @Test fun `odlocitev uporabnika z racunalnika zamenja prepoznavo ne glede na cas`() {
        val s = NezeleniKlici().blokirajSamodejno(listOf(nemec), 500)
        fun racunalnik(b: Boolean) = Json.parseToJsonElement("""{"stevilke":[{"s":"$nemec","b":$b,"cas":9,"samodejno":true}]}""")
        assertEquals(listOf(VnosSeznama(nemec, false, 9)), s.sprejmi(racunalnik(false), zdaj).vnosi)
        assertEquals(listOf(VnosSeznama(nemec, true, 9)), s.sprejmi(racunalnik(true), zdaj).vnosi, "polje samodejno iz omrezja ne velja")
    }

    @Test fun `prepoznane ostanejo na telefonu, odblokada gre na racunalnik in se od tam ne vrne`() {
        val s = NezeleniKlici().blokirajSamodejno(listOf(nemec, domaca), 1)
        assertEquals(0, s.zaIzmenjavo()["stevilke"]!!.jsonArray.size)
        val o = s.blokiraj(nemec, false, 10)
        assertEquals("""[{"s":"$nemec","b":false,"cas":10}]""", o.zaIzmenjavo()["stevilke"].toString())
        assertEquals(o, o.sprejmi(o.zaIzmenjavo(), zdaj))
        assertEquals(o, NezeleniKlici.preberi(o.zapis()), "oznaka prezivi zapis")
        assertEquals(listOf(domaca), o.blokirane)
    }

    @Test fun `kratka ali nepravilna stevilka je vidna in se da odblokirati, racunalnik je ne dobi`() {
        for (st in listOf("+3860701599", "+1234567", "0001234567", "1919", "+12345678901234567")) {
            val s = NezeleniKlici.preberi(NezeleniKlici().blokirajSamodejno(listOf(st), 1).zapis())
            assertEquals(1, s.blokirane.size, st)
            assertEquals(s.blokirane.single(), FilterKlicev.kljuc(s.blokirane.single()), st)
            assertTrue(s.jeBlokirana(st), st)
            assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(st, s), st)
            val o = NezeleniKlici.preberi(s.blokiraj(s.blokirane.single(), false, 5).zapis())
            assertNull(odloci(st, o), st)
            assertTrue(FilterKlicev.izvzeta(st, o, emptyList()), st)
        }
        val o = NezeleniKlici().blokirajSamodejno(listOf("1919"), 1).blokiraj("1919", false, 5)
        assertEquals(0, o.zaIzmenjavo()["stevilke"]!!.jsonArray.size)
        for (s in listOf("anonymous", "+anonymous", "", "sip:100@x")) assertNull(FilterKlicev.kljuc(s), s)
    }

    @Test fun `prepoznane imajo svoj prostor - ne izrinejo uporabnikovih in se zaradi njih ne izgubijo`() {
        fun st(i: Int) = "+4930${1_000_000 + i}"
        val moje = (0 until FilterKlicev.NAJVEC_BLOKIRANIH).fold(NezeleniKlici()) { s, i -> s.blokiraj(st(i), true, i + 1L) }
        for (cas in listOf(1L, zdaj)) {
            val s = moje.blokirajSamodejno((1000 until 1400).map(::st), cas)
            assertTrue((0 until FilterKlicev.NAJVEC_BLOKIRANIH).all { s.jeBlokirana(st(it)) })
            assertEquals(FilterKlicev.NAJVEC_BLOKIRANIH + FilterKlicev.NAJVEC_SAMODEJNIH, s.blokirane.size)
        }
    }

    @Test fun `vsebina za racunalnik pove, ali telefon klice res presoja`() {
        val s = NezeleniKlici().nastaviTujino(true, "+43", 5)
        for (d in listOf(true, false)) assertEquals("""{"stevilke":[],"tujina":{"vklop":true,"izjeme":"+43","cas":5},"dejaven":$d}""", s.izmenjava(d))
        assertEquals("""{"stevilke":[],"dejaven":false}""", NezeleniKlici().izmenjava(false))
    }

    @Test fun `stevilka iz drzave, v kateri je telefon - doma nobena, tudi kratka, drzava brez vnosa vsaka tuja`() {
        fun iz(vararg drzave: String) = listOf(nemec, "+4300000010", "0043 000 000 10", "+43140", "+12025550100", domaca, "040 000 181", "140", "", "anonymous")
            .filter { FilterKlicev.izKraja(it, drzave.toList()) }
        val avstrijske = listOf("+4300000010", "0043 000 000 10", "+43140")
        for (doma in listOf(iz(), iz("si"), iz("SI", "si"))) assertEquals(emptyList(), doma)
        for (tam in listOf(iz("at"), iz("AT"), iz("si", "at"), iz("at", "si"))) assertEquals(avstrijske, tam)
        assertEquals(listOf("+12025550100"), iz("ca"), "skupna koda +1")
        assertEquals(avstrijske + nemec, iz("at", "de").sortedBy { it == nemec })
        for (neznana in listOf(iz("th"), iz("si", "th"))) assertEquals(listOf(nemec) + avstrijske + "+12025550100", neznana)
    }

    // --- skupen seznam z racunalnikom ---

    @Test fun `zadnja sprememba zmaga, izbris se ne vrne`() {
        val a = NezeleniKlici().blokiraj(domaca, true, 100)
        val b = a.blokiraj(domaca, false, 200)
        assertEquals(emptyList(), b.blokirane)
        assertEquals(emptyList(), b.sprejmi(a.zaIzmenjavo(), zdaj).blokirane, "stara blokada z druge naprave")
        assertEquals(emptyList(), a.sprejmi(b.zaIzmenjavo(), zdaj).blokirane)
        assertEquals(listOf(domaca), b.blokiraj(domaca, true, 300).sprejmi(b.zaIzmenjavo(), zdaj).blokirane)
        // ura telefona zaostaja: lokalna sprememba je vseeno novejsa od znane
        assertEquals(201, b.blokiraj(domaca, true, 50).vnosi.single().cas)
    }

    @Test fun `stikalo tujine - novejse zmaga, ob istem casu velja racunalnik`() {
        val s = NezeleniKlici().nastaviTujino(true, "+43", 100)
        fun racunalnik(vklop: Boolean, cas: Long) = Json.parseToJsonElement("""{"stevilke":[],"tujina":{"vklop":$vklop,"izjeme":"+385","cas":$cas}}""").jsonObject
        assertEquals("+43", s.sprejmi(racunalnik(false, 99), zdaj).tujina.izjeme)
        assertEquals(Tujina(false, "+385", 100), s.sprejmi(racunalnik(false, 100), zdaj).tujina)
        assertEquals(Tujina(false, "+385", 101), s.sprejmi(racunalnik(false, 101), zdaj).tujina)
    }

    @Test fun `podatek iz omrezja je nezaupan`() {
        val slab = Json.parseToJsonElement(
            """{"stevilke":[null,5,{"s":"112","b":true,"cas":5},{"s":"040000181","b":true,"cas":5},{"s":"$domaca","b":"da","cas":5},
            {"s":"$domaca","b":true,"cas":-1},{"s":"$domaca","b":true,"cas":${zdaj + dan + 1}},{"s":"$domaca","b":true,"cas":1.5},{"s":"$nemec","b":true,"cas":7}],
            "tujina":{"vklop":"da","izjeme":"+43","cas":9},"znane":["112","x",4,"$domaca","+43 0000010","+430000010"]}""",
        ).jsonObject
        val s = NezeleniKlici().sprejmi(slab, zdaj)
        assertEquals(listOf(VnosSeznama(nemec, true, 7)), s.vnosi)
        assertEquals(Tujina(), s.tujina)
        assertEquals(listOf("+430000010"), s.znane, "samo cele tuje stevilke")
        for (x in listOf("[]", "{}", """{"stevilke":{},"tujina":[],"znane":5}""", "null")) assertEquals(s, s.sprejmi(Json.parseToJsonElement(x), zdaj), x)
        val velik = Json.parseToJsonElement("""{"stevilke":[${(0 until 3000).joinToString(",") { """{"s":"+4930${1000000 + it}","b":${it % 2 == 0},"cas":${it + 1}}""" }}]}""")
        val v = NezeleniKlici().sprejmi(velik, zdaj)
        assertTrue(v.blokirane.size <= FilterKlicev.NAJVEC_BLOKIRANIH && v.vnosi.count { !it.blokirana } <= FilterKlicev.NAJVEC_BLOKIRANIH)
    }

    @Test fun `zapis na disk in nazaj, pokvarjen zapis je prazen`() {
        val s = NezeleniKlici().blokiraj(domaca, true, 5).blokiraj(nemec, false, 6).nastaviTujino(true, "+43", 7).copy(znane = listOf("+430000010"))
        assertEquals(s, NezeleniKlici.preberi(s.zapis()))
        for (x in listOf(null, "", "{", "[]", "5")) assertEquals(NezeleniKlici(), NezeleniKlici.preberi(x), "$x")
        val i = s.zaIzmenjavo()
        assertEquals(setOf("stevilke", "tujina"), i.keys, "znane ostanejo na telefonu")
        assertEquals(1, i["stevilke"]!!.jsonArray.size, "odblokada nikoli blokirane se ne zapise")
        assertFalse("tujina" in NezeleniKlici().zaIzmenjavo(), "nikoli nastavljeno stikalo ne prepise racunalnika")
    }
}
