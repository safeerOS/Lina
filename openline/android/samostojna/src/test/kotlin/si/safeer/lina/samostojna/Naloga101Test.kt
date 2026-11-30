package si.safeer.lina.samostojna

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/**
 * NALOGA-101 (CodeRabbit na 95): (1) napaka ponudnika iz telesa ohrani kodo HTTP, sicer preklop na drug kljuc (401) in na enako mocnega
 * (429) ne steče; (2) obvestilo o preklopu imenuje kandidata, ki je res odgovoril. Oba preizkusa brez popravka padeta.
 */
class Naloga101Test {
    private class Zaporedje(vararg val odgovori: Pair<Int, String>) : Prenos {
        var klici = 0
        override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp {
            klici++
            val (k, t) = odgovori[minOf(klici - 1, odgovori.size - 1)]
            return OdgovorHttp(k, t)
        }
    }
    private class Lazni(val izid: () -> Rezultat) : PonudnikOdjemalec {
        var klici = 0
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat { klici++; return izid() }
    }
    private fun claude(p: Prenos) = ClaudeOdjemalec(PomnilniskiShranjevalnik().apply { shrani(KljucGemini("sk-ant-test")) }, prenos = p).also { it.spanje = {} }
    private fun UsmerjeniOdjemalec.povej(b: String): Rezultat { nastaviNalogo(IzbiraMozganov.razvrsti(b)); return poslji(listOf(Sporocilo("user", b)), "") }

    @BeforeEach fun zacetek() = IzlocitveKljucev.pocisti()
    @AfterEach fun konec() = IzlocitveKljucev.pocisti()

    @Test
    fun napakaIzTelesaOhraniKodoHttp() {
        val telo = """{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}"""
        val r401 = claude(Zaporedje(401 to telo)).poslji(listOf(Sporocilo("user", "x")), "")
        assertTrue(r401 is Rezultat.Napaka && r401.koda == 401, "401 iz telesa: $r401")
        assertTrue(IzbiraMozganov.jeDostop((r401 as Rezultat.Napaka).koda), "napaka dostopa sprozi preklop na drug kljuc")
        val p = Zaporedje(429 to """{"type":"error","error":{"type":"rate_limit_error","message":"rate limited"}}""")
        val r429 = claude(p).poslji(listOf(Sporocilo("user", "x")), "")
        assertTrue(r429 is Rezultat.Napaka && r429.koda == 429, "429 po ponovitvah: $r429")
        assertEquals(3, p.klici, "kontrola: tri poskusi")
        assertEquals(Rezultat.Besedilo("ok"), claude(Zaporedje(200 to """{"content":[{"type":"text","text":"ok"}]}""")).poslji(listOf(Sporocilo("user", "x")), ""), "kontrola 200")
    }

    @Test
    fun obvestiloImenujeKandidataKiJeOdgovoril() {
        val privzeti = Lazni { Rezultat.Napaka(401, "x") }
        val opus = Lazni { Rezultat.Napaka(null, "Brez povezave") }
        val lite = Lazni { Rezultat.Besedilo("lite") }
        val o = UsmerjeniOdjemalec({ listOf(
            KandidatMozganov("gemini", "gemini-3.5-flash-lite", odtis = "l") to lite,
            KandidatMozganov("claude", "claude-opus-5-5", odtis = "o") to opus,
        ) }, { privzeti }, privzetiKandidat = { KandidatMozganov("vertex", "vertex") }, samoNadomestek = { true })
        val r1 = o.povej("Sprogramiraj skripto v Pythonu.")
        assertTrue(r1 is Rezultat.Napaka, "kontrola: mocnejsi nadomestek ni odgovoril: $r1")
        assertEquals(1, opus.klici)
        val r2 = o.povej("Živjo!")
        assertEquals(1, lite.klici, "kontrola: preprost obrat gre na lite")
        assertTrue(r2 is Rezultat.Besedilo && r2.besedilo.contains("gemini-3.5-flash-lite"), "obvestilo imenuje kandidata, ki je odgovoril: $r2")
        assertFalse((r2 as Rezultat.Besedilo).besedilo.contains("claude-opus"), "obvestilo ne imenuje kandidata z napako: $r2")
    }
}
