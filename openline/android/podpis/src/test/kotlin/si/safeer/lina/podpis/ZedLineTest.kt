package si.safeer.lina.podpis

import kotlinx.serialization.json.JsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Delo Line v urejevalniku Zed (zed-delo.server.ts): samo prikaz, brez vpliva na bujenje telefona in na Linin zaslon. */
class ZedLineTest {
    private val zed = "zed-lina-m1x2-abc123"
    private val glava = listOf("Projekt: moja-trgovina", "Naloga: Popravi košarico")

    private fun tek(naloga: String, vrstice: List<String>, stanje: String = "tece") =
        """{"naloga":"$naloga","mapa":"","stanje":"$stanje","vrstice":[${vrstice.joinToString(",") { JsonPrimitive(it).toString() }}]}"""
    private fun stanje(vararg teki: String) = VprasanjaLine.razcleni("""{"teki":[${teki.joinToString(",")}],"vprasanja":[]}""")!!

    @Test
    fun `tek iz Zeda pokaze projekt, nalogo in zadnje tri korake`() {
        val d = stanje(tek(zed, glava + (1..5).map { "Dela: Berem src/a$it.ts" })).zed.single()
        assertEquals(DeloZeda("lina-m1x2-abc123", "moja-trgovina", "Popravi košarico", listOf("Berem src/a3.ts", "Berem src/a4.ts", "Berem src/a5.ts"), caka = false), d)
    }

    @Test
    fun `caka velja samo, dokler je zadnji korak cakanje`() {
        val caka = glava + listOf("Dela: Berem src/a.ts", "Čaka: Čakam na tvoje dovoljenje v Zedu")
        assertTrue(ZedLine.delo(zed, caka)!!.caka)
        assertFalse(ZedLine.delo(zed, caka + "Dela: Pišem src/a.ts")!!.caka)
        assertFalse(ZedLine.delo(zed, glava)!!.caka)
        // besedilo koraka ni oznaka stanja
        assertFalse(ZedLine.delo(zed, glava + "Dela: Čaka: x")!!.caka)
        assertEquals(listOf("Čaka: x"), ZedLine.delo(zed, glava + "Dela: Čaka: x")!!.koraki)
    }

    @Test
    fun `koraki prejsnje naloge se ne pokazejo, ponovljena glava iste naloge jih ne skrije`() {
        val nova = glava + "Dela: star korak" + "Projekt: moja-trgovina" + "Naloga: Dodaj preizkus" + "Dela: prvi" + "Projekt: moja-trgovina" + "Naloga: Dodaj preizkus" + "Dela: drugi"
        val d = ZedLine.delo(zed, nova)!!
        assertEquals("Dodaj preizkus", d.naloga)
        assertEquals(listOf("prvi", "drugi"), d.koraki)
    }

    @Test
    fun `prazna naloga in prazen korak ne pokazeta prejsnjih`() {
        val d = ZedLine.delo(zed, glava + "Dela: star korak" + "Projekt: drug" + "Naloga:" + "Čaka:")!!
        assertEquals(DeloZeda("lina-m1x2-abc123", "drug", "", emptyList(), caka = true), d)
    }

    @Test
    fun `samo tek, ki tece, in samo pravo ime`() {
        val vrstice = glava + "Dela: x"
        for (s in listOf("koncano", "napaka")) assertEquals(emptyList(), stanje(tek(zed, vrstice, s)).zed)
        for (ime in listOf("zed-", "zed-lina-", "zed-lina-A", "zed-lina-a/../b", "xzed-lina-a", "zaslon-N-0012", "o-0123456789abcdef", "zed-lina-" + "a".repeat(61))) assertNull(ZedLine.delo(ime, vrstice), ime)
    }

    @Test
    fun `delo v Zedu telefona ne budi pogosteje in ni delo na Lininem zaslonu`() {
        val s = stanje(tek(zed, glava + "Čaka: x"))
        assertFalse(s.tece)
        assertNull(s.zaslon)
        assertEquals(VprasanjaLine.RAZMIK_MIROVANJA_MS, VprasanjaLine.razmikMs(s.tece, s.caka.isNotEmpty(), zaslon = s.zaslon != null))
        // druga naloga ob njem steje kot prej
        val oba = stanje(tek(zed, glava), tek("zaslon-N-0012", listOf("Naloga: x", "Korak 1 od 25: y")))
        assertTrue(oba.tece)
        assertEquals("N-0012", oba.zaslon?.koda)
        assertEquals(1, oba.zed.size)
    }

    @Test
    fun `starejsa Lina brez teh tekov dela kot prej`() {
        val s = stanje(tek("x", listOf("Projekt: y")))
        assertTrue(s.tece)
        assertEquals(emptyList(), s.zed)
        assertEquals(emptyList(), stanje().zed)
    }

    @Test
    fun `nezaupano besedilo je brez nevidnih znakov in omejeno`() {
        val d = ZedLine.delo(zed, listOf("Projekt: a\u202Eb", "Naloga: ${"x".repeat(900)}", "Dela: y\u200Bz"))!!
        assertEquals("ab", d.projekt)
        assertEquals(300, d.naloga.length)
        assertEquals(listOf("yz"), d.koraki)
        assertEquals(DeloZeda("lina-m1x2-abc123", "", "", emptyList(), caka = false), ZedLine.delo(zed, emptyList()))
    }
}
