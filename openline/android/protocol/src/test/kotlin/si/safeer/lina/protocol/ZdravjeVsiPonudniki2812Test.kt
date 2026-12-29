package si.safeer.lina.protocol

import si.safeer.lina.protocol.ZdravjeTajnice.Adb
import si.safeer.lina.protocol.ZdravjeTajnice.Besedilo
import si.safeer.lina.protocol.ZdravjeTajnice.Dejstva
import si.safeer.lina.protocol.ZdravjeTajnice.Google
import si.safeer.lina.protocol.ZdravjeTajnice.Kljuc
import si.safeer.lina.protocol.ZdravjeTajnice.Pot
import si.safeer.lina.protocol.ZdravjeTajnice.Stanje
import si.safeer.lina.protocol.ZdravjeTajnice.Vrstica
import si.safeer.lina.protocol.ZdravjeTajnice.Vzrok
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Lastnik 28. 12. 2026: »ce je drugi ponudnik mozganov deloval, bi se morala Lina oglasiti« in »prijava Google ni delovala, Lina v
 * mozganih tega ni javila«. Zdravje zato pozna vse glasovne poti klica (prijava Google, kljuc Gemini, OpenAI Realtime) in pove
 * tudi shranjen kljuc Gemini, ki ga klic ne prepozna.
 */
class ZdravjeVsiPonudniki2812Test {
    private val zdaj = 1_800_000_000_000L
    private val osnova = Dejstva(
        vertex = false, google = Google.NI_PRIJAVLJEN, googleRokMs = 0, kljucGemini = Kljuc.NI, adb = Adb.VELJA, zvokTece = true,
        privzetaZaKlice = true, dovoljenjaKlicev = true, baterijaBrezOmejitev = true, zdajMs = zdaj, kljucOpenAi = Kljuc.VELJA,
    )
    private fun vzroki(d: Dejstva) = ZdravjeTajnice.tezave(d).map { it.vzrok }

    @Test fun `samo OpenAI - klic ima pot, ni ne tezave ne nadomestka`() {
        assertEquals(emptyList(), vzroki(osnova))
        assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(osnova))
        assertNull(ZdravjeTajnice.nadomestek(osnova))
        assertEquals(Pot.KLJUC_OPENAI, ZdravjeTajnice.glavna(osnova))
    }

    @Test fun `prijava Google zavrnjena, OpenAI dela - prek nadomestka, ne rdece`() {
        for (vertex in listOf(true, false)) {
            val d = osnova.copy(vertex = vertex, google = Google.ZAVRNJENO)
            assertEquals(Pot.KLJUC_OPENAI, ZdravjeTajnice.nadomestek(d), "vertex=$vertex")
            assertEquals(Pot.VERTEX, ZdravjeTajnice.glavna(d), "vertex=$vertex: ne dela prijava Google")
            assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(d))
        }
        val kljuc = osnova.copy(kljucGemini = Kljuc.IZLOCEN)
        assertEquals(Pot.KLJUC_OPENAI, ZdravjeTajnice.nadomestek(kljuc))
        assertEquals(Pot.KLJUC_GEMINI, ZdravjeTajnice.glavna(kljuc))
    }

    /** Projekt brez obracuna ali brez modela Live: prijava dela, klic pa ne - »prijavite se znova« bi bil napacen nasvet. */
    @Test fun `klic, ki ga Google zavrne ob veljavni prijavi, ni potekla prijava`() {
        val d = osnova.copy(vertex = true, google = Google.KLIC_ZAVRNJEN, kljucOpenAi = Kljuc.NI)
        assertEquals(listOf(Vzrok.KLIC_GOOGLE_ZAVRNJEN), vzroki(d))
        assertEquals(Stanje.NAPAKA, ZdravjeTajnice.skupno(d))
        assertEquals(Vzrok.KLIC_GOOGLE_ZAVRNJEN, ZdravjeTajnice.vzrokGlasu(d))
        assertEquals(Pot.KLJUC_OPENAI, ZdravjeTajnice.nadomestek(d.copy(kljucOpenAi = Kljuc.VELJA)))
    }

    @Test fun `kljuc Gemini neznane oblike je povedan, ne tiho prezrt`() {
        val d = osnova.copy(kljucGemini = Kljuc.NEPREPOZNAN, kljucOpenAi = Kljuc.NI)
        assertEquals(listOf(Vzrok.KLJUC_GEMINI_NEPREPOZNAN), vzroki(d))
        assertEquals(Stanje.NAPAKA, ZdravjeTajnice.skupno(d))
        assertEquals(Vzrok.KLJUC_GEMINI_NEPREPOZNAN, ZdravjeTajnice.zaObvestilo(ZdravjeTajnice.tezave(d), opomniki = false))
        // z veljavno prijavo klic dela prek nje, zaslon pa pove, da kljuc ne
        assertEquals(Pot.VERTEX, ZdravjeTajnice.nadomestek(d.copy(google = Google.VELJA)))
        // 28. 12. 2026: prijava zavrnjena IN neprepoznan kljuc - oba vzroka
        assertEquals(listOf(Vzrok.PRIJAVA_GOOGLE_POTEKLA, Vzrok.KLJUC_GEMINI_NEPREPOZNAN), vzroki(d.copy(vertex = true, google = Google.ZAVRNJENO)))
    }

    @Test fun `OpenAI, ki ob zadnjem klicu ni odgovoril, je povedan`() {
        val d = osnova.copy(kljucOpenAi = Kljuc.IZLOCEN)
        assertEquals(listOf(Vzrok.OPENAI_NE_ODGOVARJA), vzroki(d))
        assertEquals(Stanje.NAPAKA, ZdravjeTajnice.skupno(d))
    }

    /** Vse kombinacije: neodvisna resnica (katera pot dela) proti temu, kar pove zdravje. */
    @Test fun `rdece natanko tedaj, ko klic nima nobene delujoce poti`() {
        var n = 0
        for (vertex in listOf(true, false)) for (google in Google.values()) for (rok in listOf(0L, zdaj - 1, zdaj + 1000))
            for (gemini in Kljuc.values()) for (openAi in Kljuc.values()) for (besedilo in Besedilo.values()) {
                n++
                val d = osnova.copy(vertex = vertex, google = google, googleRokMs = rok, kljucGemini = gemini, kljucOpenAi = openAi, besedilo = besedilo)
                val googleDela = google == Google.VELJA && !(rok in 1..zdaj)
                val dela = mapOf(
                    Pot.VERTEX to googleDela, Pot.KLJUC_GEMINI to (gemini == Kljuc.VELJA), Pot.KLJUC_OPENAI to (openAi == Kljuc.VELJA),
                    Pot.BESEDILO to (besedilo == Besedilo.VELJA),
                )
                val samoBesedilo = !vertex && google in listOf(Google.NI_PRIJAVLJEN, Google.NI_V_RABI) && gemini == Kljuc.NI && openAi == Kljuc.NI
                val mozgani = vzroki(d).filter { it in ZdravjeTajnice.GLASOVNI }
                val opis = "$d"
                assertEquals(dela.entries.firstOrNull { it.value }?.key, ZdravjeTajnice.potGlasu(d), opis)
                assertEquals(mozgani.firstOrNull(), ZdravjeTajnice.vzrokGlasu(d), "vzrok glasu je natanko tedaj, ko poti ni: $opis")
                if (dela.values.any { it }) assertEquals(emptyList(), mozgani, opis)
                else {
                    assertTrue(mozgani.isNotEmpty(), opis)
                    assertTrue(ZdravjeTajnice.skupno(d) != Stanje.POVEZANO, opis)
                    assertEquals(google == Google.NEZNANO, Vzrok.MOZGANI_NEIZMERJENI in mozgani, opis)
                    assertEquals(samoBesedilo && besedilo == Besedilo.NEZNANO, Vzrok.GOVOR_NEIZMERJEN in mozgani, opis)
                    // kar dokazano ne dela, je povedano tudi, ko je prvi vzrok drug
                    val znano = google != Google.NEZNANO
                    assertEquals(znano && besedilo == Besedilo.PONUDNIKI, Vzrok.PONUDNIKI_NE_ODGOVARJAJO in mozgani, opis)
                    assertEquals(znano && besedilo == Besedilo.GOVOR, Vzrok.GOVOR_TELEFONA_NE_DELA in mozgani, opis)
                }
                assertEquals(
                    listOf(gemini, openAi).map { it == Kljuc.IZLOCEN || it == Kljuc.NEPREPOZNAN } + (besedilo == Besedilo.PONUDNIKI || besedilo == Besedilo.GOVOR),
                    listOf(Pot.KLJUC_GEMINI, Pot.KLJUC_OPENAI, Pot.BESEDILO).map { it in ZdravjeTajnice.nedelujoce(d) }, opis,
                )
                ZdravjeTajnice.nadomestek(d)?.let {
                    assertTrue(dela.getValue(it), "nadomestek dela: $opis")
                    assertFalse(dela.getValue(ZdravjeTajnice.glavna(d)), "glavna ne dela: $opis")
                }
                // vrstica prvega zaslona: nikoli zelena brez delujoce poti
                val v = ZdravjeTajnice.vrsticaLokalno(true, ZdravjeTajnice.skupno(d), vzroki(d), ZdravjeTajnice.nadomestek(d))
                assertEquals(dela.values.any { it }, v == Vrstica.LOKALNO || v == Vrstica.NADOMESTEK, opis)
                assertEquals(mozgani.any { it == Vzrok.MOZGANI_NEIZMERJENI || it == Vzrok.GOVOR_NEIZMERJEN }, v == Vrstica.NEZNANO, opis)
            }
        assertEquals(2 * 6 * 3 * 4 * 4 * 5, n)
    }

    /** Lastnikov primer 28. 12. 2026: prijava Google ne dela, kljuc Claude dela. */
    @Test fun `samo drug ponudnik - klic ima pot, ko razpoznava in glas telefona delata`() {
        val claude = osnova.copy(kljucOpenAi = Kljuc.NI, besedilo = Besedilo.VELJA)
        assertEquals(Pot.BESEDILO to Pot.BESEDILO, ZdravjeTajnice.glavna(claude) to ZdravjeTajnice.potGlasu(claude))
        assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(claude))
        assertNull(ZdravjeTajnice.nadomestek(claude))
        val potekla = claude.copy(vertex = true, google = Google.ZAVRNJENO)
        assertEquals(Pot.BESEDILO, ZdravjeTajnice.nadomestek(potekla))
        assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(potekla))
        for ((b, v) in mapOf(Besedilo.PONUDNIKI to Vzrok.PONUDNIKI_NE_ODGOVARJAJO, Besedilo.GOVOR to Vzrok.GOVOR_TELEFONA_NE_DELA)) {
            assertEquals(v to Stanje.NAPAKA, claude.copy(besedilo = b).let { ZdravjeTajnice.vzrokGlasu(it) to ZdravjeTajnice.skupno(it) })
        }
        val neizmerjeno = claude.copy(besedilo = Besedilo.NEZNANO)
        assertEquals(Vzrok.GOVOR_NEIZMERJEN to Stanje.NEZNANO, ZdravjeTajnice.vzrokGlasu(neizmerjeno) to ZdravjeTajnice.skupno(neizmerjeno))
        assertNull(ZdravjeTajnice.zaObvestilo(ZdravjeTajnice.tezave(neizmerjeno), opomniki = true), "preizkus se bo stekel: ni obvestila")
        assertEquals(Vzrok.PRIJAVA_GOOGLE_POTEKLA to Stanje.NAPAKA, potekla.copy(besedilo = Besedilo.NEZNANO).let { ZdravjeTajnice.vzrokGlasu(it) to ZdravjeTajnice.skupno(it) })
    }

    @Test fun `pred prvo meritvijo prvi zaslon ne trdi nicesar`() {
        fun v(pripravljena: Boolean, izmerjeno: Boolean) = ZdravjeTajnice.vrsticaLokalno(pripravljena, Stanje.NEZNANO, emptyList(), null, izmerjeno)
        assertEquals(Vrstica.PREVERJAM, v(true, false))
        assertEquals(Vrstica.LOKALNO, v(true, true), "neizmerjen je lahko samo ADB")
        assertEquals(Vrstica.BREZ_MOZGANOV, v(false, false))
    }

    @Test fun `vzrok neprevzetega klica je prvi glasovni vzrok, drugih tezav ne podtakne`() {
        val d = osnova.copy(kljucOpenAi = Kljuc.NI, vertex = true, google = Google.ZAVRNJENO, kljucGemini = Kljuc.NEPREPOZNAN)
        assertEquals(Vzrok.PRIJAVA_GOOGLE_POTEKLA, ZdravjeTajnice.vzrokGlasu(d))
        val drugo = d.copy(adb = Adb.PREKLICAN, zvokTece = false, baterijaBrezOmejitev = false)
        assertEquals(Vzrok.MOZGANI_NEIZMERJENI, ZdravjeTajnice.vzrokGlasu(drugo.copy(google = Google.NEZNANO)))
        assertNull(ZdravjeTajnice.vzrokGlasu(drugo.copy(google = Google.VELJA, googleRokMs = zdaj + 1000)), "opomnik in zvok nista vzrok glasu")
    }
}
