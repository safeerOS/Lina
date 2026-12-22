package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.time.Instant

class PogovorShrambaTest {
    private val t0 = Instant.parse("2026-11-20T10:00:00Z")

    @Test
    fun `sporocilo se ohrani po ponovnem zagonu in se ne podvoji`() {
        val s = PomnilniskaShramba()
        val p = PogovorShramba(s)
        assertTrue(p.dodaj("lastnik", "Zapisi opomnik za jutri", t0))
        assertFalse(p.dodaj("lastnik", "Zapisi opomnik za jutri", t0))
        assertTrue(p.dodaj("lina", "Zapisano.", t0.plusSeconds(2)))
        val novo = PogovorShramba(s)
        assertEquals(listOf("lastnik", "lina"), novo.vsa().map { it.vloga })
    }

    @Test
    fun `sporocila z racunalnika se zlijejo po casu, neveljavna se zavrnejo`() {
        val p = PogovorShramba(PomnilniskaShramba())
        p.dodaj("lina", "Odgovor", t0.plusSeconds(10))
        val dodanih = p.zlij(listOf(
            PogovorSinhron("lastnik", "Vprasanje", t0.toString()),
            PogovorSinhron("tuja", "x", t0.toString()),
            PogovorSinhron("lastnik", "", t0.toString()),
            PogovorSinhron("lastnik", "slab cas", "včeraj"),
        ))
        assertEquals(1, dodanih)
        assertEquals(listOf("Vprasanje", "Odgovor"), p.vsa().map { it.besedilo })
    }

    @Test
    fun `najvec 200 sporocil, najstarejsa odpadejo, pokvarjena shramba ni zrusitev`() {
        val p = PogovorShramba(PomnilniskaShramba())
        repeat(PogovorShramba.NAJVEC + 20) { p.dodaj("lastnik", "sporocilo $it", t0.plusSeconds(it.toLong())) }
        assertEquals(PogovorShramba.NAJVEC, p.vsa().size)
        assertEquals("sporocilo 20", p.vsa().first().besedilo)
        assertEquals(0, PogovorShramba(PomnilniskaShramba("to ni json")).vsa().size)
    }

    /** Zapis v datoteki pogovora, [s] sekund po [t0]; [polje] pride za cas. */
    private fun zapis(vloga: String, besedilo: String, s: Long, polje: String = "") = """{"vloga":"$vloga","besedilo":"$besedilo","cas":"${t0.plusSeconds(s)}"$polje}"""
    private fun disk(vararg zapisi: String) = PomnilniskaShramba(zapisi.joinToString(",", "[", "]"))

    /** Pregled 22. 12. 2026: en neberljiv zapis je dal prazen pogovor, naslednje sporocilo pa je prepisalo vsega. Neznana oznaka podatek ne sme postati »ni zasebno«. */
    @Test
    fun `neberljiv zapis odpade sam, drugi prezivijo novo sporocilo in nov pogovor`() {
        val neberljivi = listOf("5", "null", "[]", "{}", "\"x\"", zapis("lina", "x", 2, ",\"podatek\":null"), zapis("lina", "x", 2, ",\"podatek\":\"PRIHODNOST\""), zapis("tuja", "x", 2), zapis("lina", "x", 2).replace("2026-", "leta "))
        val izgubljeno = neberljivi.filterNot { n ->
            val d = disk(zapis("lastnik", "v1", 0), zapis("lina", "o1", 1), n, zapis("lastnik", "v2", 3), zapis("lina", "o2", 4))
            PogovorShramba(d).dodaj("lastnik", "v3", t0.plusSeconds(5))
            val po = PogovorShramba(d).vsa().map { it.besedilo }
            PogovorShramba(d).novPogovor(t0.plusSeconds(6))
            po == listOf("v1", "o1", "v2", "o2", "v3") && po.all { d.preberi()!!.contains("\"$it\"") }
        }
        assertEquals(emptyList<String>(), izgubljeno)
    }

    @Test
    fun `zapis iz 0263 in zapis te razlicice se bereta kot prej`() {
        val d = disk(zapis("lastnik", "staro", 0), zapis("meja", "-", 1), zapis("lastnik", "v1", 2), zapis("lina", "o1", 3), zapis("lina", "o2", 4, ",\"podatek\":true"), zapis("lina", "o3", 5, ",\"podatek\":false"))
        fun p(vloga: String, besedilo: String, s: Long, podatek: Boolean = false) = PogovorSinhron(vloga, besedilo, t0.plusSeconds(s).toString(), podatek)
        val prej = listOf(p("lastnik", "v1", 2), p("lina", "o1", 3), p("lina", "o2", 4, true), p("lina", "o3", 5))
        val s = PogovorShramba(d)
        assertEquals(prej, s.vsa())
        s.dodaj("lastnik", "v4", t0.plusSeconds(6))
        assertEquals(prej + p("lastnik", "v4", 6), PogovorShramba(d).vsa())
    }

    /** Racunalnik odpadli zapis se ima (telefonov seznam tam nicesar ne izbrise): ko ga poslje znova, pride nazaj enkrat. */
    @Test
    fun `po odpadlem zapisu sinhronizacija nic ne podvoji`() {
        val d = disk(zapis("lastnik", "v1", 0), zapis("lina", "o1", 1, ",\"podatek\":null"), zapis("lastnik", "v2", 2))
        val s = PogovorShramba(d)
        assertEquals(listOf("v1", "v2"), s.vsa().map { it.besedilo }, "to gre na racunalnik")
        val zRacunalnika = listOf("lastnik" to "v1", "lina" to "o1", "lastnik" to "v2").mapIndexed { i, (v, b) -> PogovorSinhron(v, b, t0.plusSeconds(i.toLong()).toString()) }
        assertEquals(listOf("o1"), s.zlijInVrni(zRacunalnika).map { it.besedilo })
        assertEquals(0, s.zlij(zRacunalnika))
        assertEquals(listOf("v1", "o1", "v2"), PogovorShramba(d).vsa().map { it.besedilo })
    }

    @Test
    fun `rez dolgega sporocila ne razpolovi znaka`() {
        val p = PogovorShramba(PomnilniskaShramba())
        // Emoji (dva znaka UTF-16) natanko cez mejo: brez varnega reza ostane osamljena polovica, ki jo racunalnik zavrne.
        assertTrue(p.dodaj("lastnik", "a".repeat(PogovorShramba.NAJVEC_ZNAKOV - 1) + "\uD83D\uDE00" + "rep", t0))
        val b = p.vsa().single().besedilo
        assertEquals(PogovorShramba.NAJVEC_ZNAKOV - 1, b.length)
        assertFalse(b.last().isSurrogate())
    }
}
