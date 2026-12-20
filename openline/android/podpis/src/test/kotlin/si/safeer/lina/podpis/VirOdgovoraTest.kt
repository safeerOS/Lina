package si.safeer.lina.podpis

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.assertNull

class VirOdgovoraTest {
    private val id = "n-5ef0fcb562008e97"

    @Test
    fun `v2 niz enak TS nizNadaljevanja z virom - neznan vir ni podpisan`() {
        assertEquals("safeer-lina-nadaljuj-v2\nnaloga-vektor-01\n$id\n1763120000000\nenkratni-vektor-0010\nglas\nDodaj sneg.",
            NiziLine.nizNadaljevanja("naloga-vektor-01", id, "Dodaj sneg.", 1763120000000, "enkratni-vektor-0010", VirOdgovora.GLAS))
        assertNull(NiziLine.nizNadaljevanja("naloga-vektor-01", id, "x", 1763120000000, "enkratni-vektor-0010", "lastnik"))
    }

    @Test
    fun `samo glas in tipkano sta lastnikova - samodejno in nejasno ostaneta podatek`() {
        assertEquals(listOf(true, true, false, false), listOf(VirOdgovora.GLAS, VirOdgovora.TIPKANO, VirOdgovora.SAMODEJNO, VirOdgovora.NEJASNO).map(VirOdgovora::jeLastnikov))
        assertEquals(VirOdgovora.NEJASNO, VirOdgovora.zaGlas("Dodaj sneg.", slisano = false), "vprasanja ni slisal v celoti")
    }

    @Test
    fun `glas med cakajocim vprasanjem je podatek, gumb Poslji je tipkano, usmerjanje je glas`() {
        assertEquals(VirOdgovora.NEJASNO, VirOdgovora.zaOdgovor(pritisnjeno = false, cakaVprasanje = true, besedilo = "Da, shrani."))
        assertEquals(VirOdgovora.TIPKANO, VirOdgovora.zaOdgovor(pritisnjeno = true, cakaVprasanje = true, besedilo = "da"))
        assertEquals(VirOdgovora.GLAS, VirOdgovora.zaOdgovor(pritisnjeno = false, cakaVprasanje = false, besedilo = "Dodaj še sneg."))
        assertEquals(VirOdgovora.NEJASNO, VirOdgovora.zaOdgovor(pritisnjeno = false, cakaVprasanje = false, besedilo = "mogoče sneg"))
    }

    @Test
    fun `neznan izid ali nejasen izrek gre v polje, dokoncna zavrnitev glasu sme v vrsto`() {
        val neznan = IzidOddaje.poNapaki(oddano = true, spreminja = true)
        assertTrue(VirOdgovora.vPoljeObNeuspehu(VirOdgovora.GLAS, neznan)) // morda ze dostavljeno: brez druge naloge
        assertTrue(VirOdgovora.vPoljeObNeuspehu(VirOdgovora.TIPKANO, neznan))
        assertTrue(VirOdgovora.vPoljeObNeuspehu(VirOdgovora.NEJASNO, OdgovorLine.Napaka(409, "zaseden")))
        assertFalse(VirOdgovora.vPoljeObNeuspehu(VirOdgovora.GLAS, OdgovorLine.Napaka(409, "zaseden")))
        assertFalse(VirOdgovora.vPoljeObNeuspehu(VirOdgovora.GLAS, OdgovorLine.Nedosegljiva))
    }

    /** Pregled 20. 12. 2026: Android (ICU) ne pozna (?U); regex v objektu bi ob prvem klicu sesul aplikacijo. Preizkus JVM tega ne ujame. */
    @Test
    fun `nobena koda za Android ne uporablja vgrajene zastavice U`() {
        val koren = java.io.File("..")
        val krsitve = listOf("podpis", "samostojna", "app", "protocol", "seznanitev").flatMap { m ->
            java.io.File(koren, "$m/src/main").walkTopDown().filter { it.isFile && it.extension == "kt" }
                .filter { f -> f.readLines().any { it.contains("(?U)") && !it.trimStart().startsWith("//") } }.map { it.path }.toList()
        }
        assertEquals(emptyList(), krsitve)
        assertEquals(true, java.io.File(koren, "app/src/main").isDirectory, "pot do modulov")
    }

    @Test
    fun `glas je navodilo - negotovost, vprasanje in prekratek izrek so nejasni`() {
        assertEquals(VirOdgovora.GLAS, VirOdgovora.zaGlas("Na voščilnico dodaj še sneg in zvezde."))
        assertEquals(VirOdgovora.GLAS, VirOdgovora.zaGlas("Shrani na namizje."))
        assertEquals(VirOdgovora.GLAS, VirOdgovora.zaGlas("Pomoč ni potrebna, nadaljuj."), "č pred besedo ni meja negotovosti")
        for (n in listOf("Mogoče rdeče ozadje", "MOGOČE modro", "ne vem, kaj misliš", "Ali naj bo modro?", "nisem prepričan", "kaj predlagaš", "a bi dal zvezde", "x"))
            assertEquals(VirOdgovora.NEJASNO, VirOdgovora.zaGlas(n), n)
    }

    @Test
    fun `telo nadaljevanja nosi vir samo, ce je podpisan`() {
        val p = PodpisanaNaloga("a".repeat(22), id, "x", 1, "e", "p")
        assertEquals(false, AsistentProtokol.teloNadaljevanja(p).contains("\"vir\""))
        assertEquals(true, AsistentProtokol.teloNadaljevanja(p.copy(vir = VirOdgovora.GLAS)).contains("\"vir\":\"glas\""))
    }
}
