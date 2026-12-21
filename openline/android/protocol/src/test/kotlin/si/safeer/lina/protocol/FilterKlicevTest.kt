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
