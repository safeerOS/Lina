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
    fun dosedanjaPotZNapakoDostopaGreNaVneseniKljucObvestiloEnkratInPremor() {
        var zdaj = 0L
        val privzetiNapaka = Lazni { Rezultat.Napaka(null, "Prijava poteka") }
        val gemini = Lazni(ok)
        val o = UsmerjeniOdjemalec({ listOf(KandidatMozganov("gemini", "gemini-3.8-flash", odtis = "g") to gemini) }, { privzetiNapaka },
            privzetiKandidat = { KandidatMozganov("vertex", "vertex") }, ura = { zdaj }, samoNadomestek = { true })
        val r1 = o.povej("Živjo!")
        assertTrue(r1 is Rezultat.Besedilo && r1.besedilo.contains("Prijava Google ne deluje"), r1.toString())
        assertEquals(1, privzetiNapaka.klici); assertTrue(o.preklop)
        val r2 = o.povej("Živjo!")
        assertTrue(r2 is Rezultat.Besedilo && !r2.besedilo.contains("ne deluje"), "obvestilo samo enkrat")
        assertEquals(1, privzetiNapaka.klici, "dosedanja pot v premoru ni klicana ob vsakem obratu")
        zdaj += IzlocitveKljucev.RAZMIK_DOBROIMETJA_MS
        o.povej("Živjo!")
        assertEquals(2, privzetiNapaka.klici, "po premoru znova poskusi dosedanjo pot")
        // priponke / nezaupano besedilo (naloga null) ostane na dosedanji poti
        o.nastaviNalogo(null); o.poslji(listOf(Sporocilo("user", "x")), "")
        assertEquals(3, gemini.klici, "nadomestek trikrat, nezaupan obrat ne")
        assertEquals(3, privzetiNapaka.klici, "nezaupan obrat gre na dosedanjo pot")
    }

    @Test
    fun obvestiloSeNeIzgubiInZahtevnoNajprejMocnejsi() {
        val privzeti = Lazni { Rezultat.Napaka(401, "x") }
        var lite = 0; var opus = 0
        val izidOpus = mutableListOf<Rezultat>(Rezultat.Napaka(null, "Brez povezave"), Rezultat.Besedilo("Odgovor."))
        val o = UsmerjeniOdjemalec({ listOf(
            KandidatMozganov("gemini", "gemini-3.5-flash-lite", odtis = "l") to object : PonudnikOdjemalec { override fun poslji(z: List<Sporocilo>, s: String): Rezultat { lite++; return Rezultat.Besedilo("lite") } },
            KandidatMozganov("claude", "claude-opus-5-5", odtis = "o") to object : PonudnikOdjemalec { override fun poslji(z: List<Sporocilo>, s: String): Rezultat { opus++; return izidOpus.removeAt(0) } },
        ) }, { privzeti }, privzetiKandidat = { KandidatMozganov("vertex", "vertex") }, samoNadomestek = { true })
        val r1 = o.povej("Sprogramiraj skripto v Pythonu.")
        assertTrue(r1 is Rezultat.Napaka, "prvi nadomestek (mocnejsi) ni odgovoril z besedilom: $r1")
        assertEquals(1, opus); assertEquals(0, lite)
        val r2 = o.povej("Sprogramiraj skripto v Pythonu.")
        assertTrue(r2 is Rezultat.Besedilo && r2.besedilo.contains("Prijava Google ne deluje"), "obvestilo se pokaze ob prvem besedilu: $r2")
    }

    @Test
    fun vsiIzloceniVrneNapakoDostopa() {
        IzlocitveKljucev.izloci("claude", "a", 401); IzlocitveKljucev.izloci("gemini", "b", 401)
        val o = UsmerjeniOdjemalec({ listOf(KandidatMozganov("claude", "claude-opus-5-5", odtis = "a") to Lazni(ok), KandidatMozganov("gemini", "gemini-3.5-flash-lite", odtis = "b") to Lazni(ok)) }, { privzeti })
        val r = o.povej("Sprogramiraj skripto v Pythonu.")
        assertTrue(r is Rezultat.Napaka && r.koda == 401 && !r.sporocilo.contains("Šibkejšega"), r.toString())
    }

    @Test
    fun liveSamoKljucGoogleApi() {
        assertTrue(jeKljucGoogleApi("AIzaIzmisljen0000000000000000000000095"))
        // Google od 28. 5. 2026 izdaja kljuce z zacetkom »AQ.«; klic jih je do 28. 12. 2026 tiho zavrnil
        assertTrue(jeKljucGoogleApi("AQ." + "Ab8Izmisljen_0000-0000000000000000000000000000095"))
        for (k in listOf("sk-ant-izmisljen-kljuc-claude-0095", "sk-proj-izmisljen", "xai-izmisljen", "AIza", "AIza kratek",
            "AQ.", "AQ.kratek", "AQ" + "x".repeat(40), "AQ. " + "x".repeat(40), "AQ." + "x".repeat(40) + "\nx", "")) assertFalse(jeKljucGoogleApi(k), k)
    }
}
