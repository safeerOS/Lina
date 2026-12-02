package si.safeer.lina.protocol

import si.safeer.lina.protocol.ZdravjeTajnice.Adb
import si.safeer.lina.protocol.ZdravjeTajnice.Google
import si.safeer.lina.protocol.ZdravjeTajnice.Kljuc
import si.safeer.lina.protocol.ZdravjeTajnice.Pot
import si.safeer.lina.protocol.ZdravjeTajnice.Stanje
import si.safeer.lina.protocol.ZdravjeTajnice.Vzrok
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * NALOGA-105 (lastnik: »Ce prijava google potece ce ima uporabnik vnesenih vec api prijav bi morala tajnica in asistentka tudi
 * delovati brez google prijave.«): klic Gemini Live ima dve poti (prijava Google = Vertex, kljuc Gemini). Ce glavna ne dela,
 * nadomestek pa, zdravje pove »deluje prek nadomestka«; rdece samo, ko ni nobene delujoce poti.
 */
class Naloga105ZdravjeNadomestekTest {
    private val zdaj = 1_800_000_000_000L
    private val vertex = ZdravjeTajnice.Dejstva(
        vertex = true, google = Google.VELJA, googleRokMs = 0, kljucGemini = Kljuc.NI, adb = Adb.VELJA, zvokTece = true,
        privzetaZaKlice = true, dovoljenjaKlicev = true, baterijaBrezOmejitev = true, zdajMs = zdaj,
    )
    private val kljuc = vertex.copy(vertex = false, google = Google.NI_V_RABI, kljucGemini = Kljuc.VELJA)

    private fun vzroki(d: ZdravjeTajnice.Dejstva) = ZdravjeTajnice.tezave(d).map { it.vzrok }

    @Test
    fun poteklaPrijavaZVeljavnimKljucemGeminiDelujePrekNadomestka() {
        for (google in listOf(Google.ZAVRNJENO, Google.NI_PRIJAVLJEN)) {
            val d = vertex.copy(google = google, kljucGemini = Kljuc.VELJA)
            assertEquals(Pot.KLJUC_GEMINI, ZdravjeTajnice.nadomestek(d), "$google")
            assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(d), "$google: ni rdece, klic dela prek kljuca Gemini")
            assertNull(ZdravjeTajnice.prvaNapaka(ZdravjeTajnice.tezave(d)), "$google: ni rdece vrstice")
            assertNull(ZdravjeTajnice.zaObvestilo(ZdravjeTajnice.tezave(d), true), "$google: ni obvestila »Lina ne more sprejemati klicev«")
        }
        // pretekel rok osvezitvenega zetona: enako
        val rok = vertex.copy(googleRokMs = zdaj - 1, kljucGemini = Kljuc.VELJA)
        assertEquals(Pot.KLJUC_GEMINI, ZdravjeTajnice.nadomestek(rok))
        assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(rok))
    }

    @Test
    fun neveljavenKljucGeminiZVeljavnoPrijavoDelujePrekNadomestka() {
        val d = kljuc.copy(kljucGemini = Kljuc.IZLOCEN, google = Google.VELJA)
        assertEquals(Pot.VERTEX, ZdravjeTajnice.nadomestek(d))
        assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(d))
        assertEquals(emptyList(), vzroki(d))
    }

    /** Slepi pregled 105 (8): kljuca Gemini ni bilo nikoli (aktiven npr. Claude), prijava velja - klic gre prek Vertexa kot glavne poti. */
    @Test
    fun brezKljucaGeminiPrijavaJeGlavnaNeNadomestek() {
        val d = kljuc.copy(kljucGemini = Kljuc.NI, google = Google.VELJA)
        assertNull(ZdravjeTajnice.nadomestek(d), "ni »ker kljuc Gemini ne deluje«, ko kljuca ni")
        assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(d))
        assertEquals(emptyList(), vzroki(d))
    }

    @Test
    fun brezDelujocePotiJeRdece() {
        // glavna Vertex potekla, kljuca ni / je izlocen
        assertEquals(listOf(Vzrok.PRIJAVA_GOOGLE_POTEKLA), vzroki(vertex.copy(google = Google.ZAVRNJENO)))
        val oba = vertex.copy(google = Google.ZAVRNJENO, kljucGemini = Kljuc.IZLOCEN)
        assertEquals(listOf(Vzrok.PRIJAVA_GOOGLE_POTEKLA, Vzrok.KLJUC_GEMINI_NE_DELUJE), vzroki(oba))
        assertEquals(Stanje.NAPAKA, ZdravjeTajnice.skupno(oba))
        assertNull(ZdravjeTajnice.nadomestek(oba))
        // glavna kljuc izlocen, prijave ni: napaka kljuca, ne »mozgani niso nastavljeni«
        val izlocen = kljuc.copy(kljucGemini = Kljuc.IZLOCEN, google = Google.NI_PRIJAVLJEN)
        assertEquals(listOf(Vzrok.KLJUC_GEMINI_NE_DELUJE), vzroki(izlocen))
        assertEquals(Stanje.NAPAKA, ZdravjeTajnice.skupno(izlocen))
        assertEquals(Vzrok.KLJUC_GEMINI_NE_DELUJE, ZdravjeTajnice.zaObvestilo(ZdravjeTajnice.tezave(izlocen), false))
        // glavna kljuc izlocen, nadomestna prijava potekla: obe napaki
        assertEquals(listOf(Vzrok.PRIJAVA_GOOGLE_POTEKLA, Vzrok.KLJUC_GEMINI_NE_DELUJE), vzroki(izlocen.copy(google = Google.ZAVRNJENO)))
        // nicesar nastavljenega: ni nastavljeno (ne rdece), kot prej
        assertEquals(listOf(Vzrok.MOZGANI_NISO_NASTAVLJENI), vzroki(kljuc.copy(kljucGemini = Kljuc.NI, google = Google.NI_PRIJAVLJEN)))
    }

    @Test
    fun glavnaDelaBrezNadomestka() {
        assertNull(ZdravjeTajnice.nadomestek(vertex.copy(kljucGemini = Kljuc.VELJA)))
        assertNull(ZdravjeTajnice.nadomestek(kljuc.copy(google = Google.VELJA)))
        // opomnik pred rokom ostane, ko Vertex se dela (tudi z vnesenim kljucem Gemini)
        val kmalu = vertex.copy(googleRokMs = zdaj + 1000, kljucGemini = Kljuc.VELJA)
        assertEquals(listOf(Vzrok.PRIJAVA_GOOGLE_KMALU), vzroki(kmalu))
        assertNull(ZdravjeTajnice.nadomestek(kmalu))
    }

    @Test
    fun neznanoNiNadomestekInNiZeleno() {
        // brez omrezja glavna ni dokazano neveljavna: posteno NEZNANO, ne »prek nadomestka«
        val d = vertex.copy(google = Google.NEZNANO, kljucGemini = Kljuc.VELJA)
        assertNull(ZdravjeTajnice.nadomestek(d))
        assertEquals(Stanje.NEZNANO, ZdravjeTajnice.skupno(d))
        // glavna kljuc manjka, nadomestna prijava neznana: NEZNANO, ne zeleno in ne »ni nastavljeno«
        val k = kljuc.copy(kljucGemini = Kljuc.NI, google = Google.NEZNANO)
        assertEquals(Stanje.NEZNANO, ZdravjeTajnice.skupno(k))
        // NALOGA-113b (CodeRabbit 4): vzrok brez stanja NAPAKA/NI_NASTAVLJENO, samo za ne-zeleno vrstico prvega zaslona
        assertEquals(listOf(ZdravjeTajnice.Vzrok.MOZGANI_NEIZMERJENI), vzroki(k))
    }

    @Test
    fun kljucDrugegaPonudnikaNiPotKlica() {
        // aktivni ponudnik Claude/OpenAI (vertex=false) brez kljuca Gemini in brez prijave: klic nima mozganov (prej lazno zeleno)
        val d = kljuc.copy(kljucGemini = Kljuc.NI, google = Google.NI_PRIJAVLJEN)
        assertEquals(Stanje.NI_NASTAVLJENO, ZdravjeTajnice.skupno(d))
    }

    /** Ozicenje v app (ne prevaja se lokalno): pravi kljuc Gemini in izlocitve, besedilo nadomestka v vseh jezikih. */
    @Test
    fun appJeOzicen() {
        val z = File("../app/src/main/kotlin/si/safeer/lina/shell/TajnicaZdravje.kt").readText()
        assertTrue("Ponudnik.GEMINI" in z && "jeKljucGoogleApi" in z, "kljuc Gemini kot v klicu")
        // NALOGA-113: klic izlocitev asistentke ne bere, zato jih zdravje klica tudi ne sme (prej lazno rdece)
        assertTrue("IzlocitveKljucev.jeIzlocen" !in z, "zdravje klica brez izlocitev asistentke")
        assertTrue("NI_V_RABI" !in z, "prijava Google se meri neodvisno od ponudnika asistentke, kot v klicu")
        assertTrue("fun poIzidu(" in z && "K_ZAVRNJEN_KLJUC" in z, "NALOGA-113: zdravje bere izid klica")
        val prehod = File("../app/src/main/kotlin/si/safeer/lina/telecom/LokalniPrehodUpravljalnik.kt").readText()
        assertTrue("TajnicaZdravje.poIzidu(" in prehod, "NALOGA-113: klic javi izid poti zdravju")
        assertTrue("preberiKljucAktivnegaPonudnika" !in z, "kljuc aktivnega ponudnika ni pot klica")
        assertTrue("ZdravjeTajnice.nadomestek(" in z)
        val dialer = File("../app/src/main/kotlin/si/safeer/lina/DialerActivity.kt").readText()
        assertTrue("TajnicaZdravje.besediloNadomestka(" in dialer, "prvi zaslon pove »prek nadomestka«")
        assertTrue("ZdravjeTajnice.vrsticaLokalno(" in dialer && "localReady &&" !in dialer, "NALOGA-113: vrstica po preizkusenem pravilu")
        val res = File("../app/src/main/res")
        val mape = res.listFiles()!!.filter { it.name.startsWith("values") && File(it, "strings.xml").exists() }
        assertTrue(mape.size >= 6)
        for (m in mape) {
            val x = File(m, "strings.xml").readText()
            for (ime in listOf("zdravje_nadomestek", "zdravje_kljuc_gemini", "zdravje_pot_google", "zdravje_pot_gemini")) {
                assertTrue("name=\"$ime\"" in x, "${m.name}: $ime")
            }
            assertTrue(Regex("name=\"zdravje_nadomestek\">[^<]*%1\\\$s[^<]*%2\\\$s").containsMatchIn(x), "${m.name}: oba parametra")
        }
    }
}
