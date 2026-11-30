package si.safeer.lina.samostojna

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.live.jeKljucGoogleApi

/** NALOGA-95: ob napaki dostopa (401/403/402) naslednji vneseni kljuc; izlocitev do spremembe kljuca; Live samo s kljucem Google. */
class Naloga95PreklopTest {
    private class Lazni(val izid: () -> Rezultat) : PonudnikOdjemalec {
        var klici = 0
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat { klici++; return izid() }
    }
    private val ok = { Rezultat.Besedilo("Odgovor.") }
    private val privzeti = Lazni { Rezultat.Besedilo("Dosedanja pot.") }
    private fun UsmerjeniOdjemalec.povej(b: String): Rezultat { nastaviNalogo(IzbiraMozganov.razvrsti(b)); return poslji(listOf(Sporocilo("user", b)), "") }

    @BeforeEach fun zacetek() = IzlocitveKljucev.pocisti()
    @AfterEach fun konec() { IzlocitveKljucev.pocisti(); IzlocitveKljucev.ura = { System.currentTimeMillis() } }

    @Test
    fun dostopTakojNaslednjiTudiSibkejsiInIzlocenDoSpremembeKljuca() {
        for (koda in listOf(401, 403, 402)) {
            IzlocitveKljucev.pocisti()
            val opus = Lazni { Rezultat.Napaka(koda, "x") }; val lite = Lazni(ok)
            val k = listOf(KandidatMozganov("claude", "claude-opus-5-5", odtis = "o1") to opus, KandidatMozganov("gemini", "gemini-3.5-flash-lite", odtis = "o2") to lite)
            val o = UsmerjeniOdjemalec({ k }, { privzeti })
            assertTrue(o.povej("Sprogramiraj skripto v Pythonu.") is Rezultat.Besedilo, "koda $koda")
            assertEquals(1, opus.klici); assertEquals(1, lite.klici); assertTrue(o.preklop)
            o.povej("Sprogramiraj skripto v Pythonu.")
            assertEquals(1, opus.klici, "izlocen kljuc ni klican znova ($koda)")
            assertFalse(IzlocitveKljucev.jeIzlocen("claude", "o1-nov"), "nov kljuc ni izlocen")
        }
    }

    @Test
    fun dobroimetjeSamoZaRazmik() {
        var zdaj = 1_000_000L
        IzlocitveKljucev.ura = { zdaj }
        IzlocitveKljucev.izloci("grok", "o", 402)
        assertTrue(IzlocitveKljucev.jeIzlocen("grok", "o"))
        zdaj += IzlocitveKljucev.RAZMIK_DOBROIMETJA_MS
        assertFalse(IzlocitveKljucev.jeIzlocen("grok", "o"))
        IzlocitveKljucev.izloci("grok", "o", 401)
        zdaj += 10 * IzlocitveKljucev.RAZMIK_DOBROIMETJA_MS
        assertTrue(IzlocitveKljucev.jeIzlocen("grok", "o"), "napaka kljuca do spremembe kljuca")
    }

    @Test
    fun prehodnaPaNikoliNizje() {
        val opus = Lazni { Rezultat.Napaka(429, "x") }; val lite = Lazni(ok)
        val o = UsmerjeniOdjemalec({ listOf(KandidatMozganov("claude", "claude-opus-5-5") to opus, KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite) }, { privzeti })
        val r = o.povej("Sprogramiraj skripto v Pythonu.")
        assertTrue(r is Rezultat.Napaka && r.sporocilo.contains("Šibkejšega modela nisem uporabila sama"))
        assertEquals(0, lite.klici)
    }

    @Test
    fun izlocenKljucNiKandidatUsmerjanja() {
        val v = "AIzaIzmisljen0000000000000000000000095"
        val o = UsmerjanjeObrata.odtis(v)
        val potrjeni = mapOf("gemini" to o)
        assertEquals(1, UsmerjanjeObrata.kandidati(potrjeni, { if (it == Ponudnik.GEMINI) v else null }, { "gemini-3.8-flash" }).size)
        IzlocitveKljucev.izloci("gemini", o, 401)
        assertEquals(0, UsmerjanjeObrata.kandidati(potrjeni, { if (it == Ponudnik.GEMINI) v else null }, { "gemini-3.8-flash" }).size)
    }

    @Test
    fun liveSamoKljucGoogleApi() {
        assertTrue(jeKljucGoogleApi("AIzaIzmisljen0000000000000000000000095"))
        for (k in listOf("sk-ant-izmisljen-kljuc-claude-0095", "sk-proj-izmisljen", "xai-izmisljen", "AIza", "AIza kratek")) assertFalse(jeKljucGoogleApi(k), k)
    }
}
