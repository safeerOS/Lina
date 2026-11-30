package si.safeer.lina.protocol

import si.safeer.lina.protocol.ZdravjeTajnice.Adb
import si.safeer.lina.protocol.ZdravjeTajnice.Google
import si.safeer.lina.protocol.ZdravjeTajnice.Kljuc
import si.safeer.lina.protocol.ZdravjeTajnice.Pot
import si.safeer.lina.protocol.ZdravjeTajnice.Vrstica
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * NALOGA-113: zelena vrstica prvega zaslona se mora ujemati s tem, kar klic res naredi. Klic (GeminiLiveOdjemalec, preizkus
 * Naloga113PonovitevPotiTest): najprej Vertex (ce prijava da zeton in Vertex sprejme), nato kljuc Gemini (ce ga streznik Live
 * sprejme; izlocitev asistentke klic ne bere), sicer nobena pot. Zavrnjen = zavrnil ga je streznik Live (naIzidPoti). Kombinacije: Google velja/zavrnjen/ni x kljuc velja/izlocen/ni,
 * aktivni ponudnik asistentke Vertex ali drug.
 */
class Naloga113VrsticaKlicaTest {
    private val osnova = ZdravjeTajnice.Dejstva(
        vertex = true, google = Google.VELJA, googleRokMs = 0, kljucGemini = Kljuc.NI, adb = Adb.VELJA, zvokTece = true,
        privzetaZaKlice = true, dovoljenjaKlicev = true, baterijaBrezOmejitev = true, zdajMs = 1_800_000_000_000L,
    )

    private enum class K { VELJA, IZLOCEN, NI }

    /** Kaj klic dejansko izbere (najprej Vertex, nato kljuc). */
    private fun potKlica(g: Google, k: K): Pot? = when {
        g == Google.VELJA -> Pot.VERTEX
        k == K.VELJA -> Pot.KLJUC_GEMINI // izlocen = streznik Live ga je zavrnil
        else -> null
    }

    @Test
    fun zelenaVrsticaUstrezaPotiKlicaVVsehKombinacijah() {
        val napake = mutableListOf<String>()
        for (vertex in listOf(true, false)) for (g in listOf(Google.VELJA, Google.ZAVRNJENO, Google.NI_PRIJAVLJEN)) for (k in K.values()) {
            // TajnicaZdravje.kljucGemini: IZLOCEN samo, ce je kljuc zavrnil streznik Live (poIzidu), ne izlocitev asistentke
            val kljuc = when (k) { K.NI -> Kljuc.NI; K.VELJA -> Kljuc.VELJA; K.IZLOCEN -> Kljuc.IZLOCEN }
            val d = osnova.copy(vertex = vertex, google = g, kljucGemini = kljuc)
            // SamostojnaPripravljenost.imaNastavljenKljuc: kljuc Gemini ALI shranjena prijava (tudi brez izbranega projekta)
            val pripravljenosti = when {
                k != K.NI || g != Google.NI_PRIJAVLJEN -> listOf(true)
                else -> listOf(false, true) // brez prijave / prijava shranjena, projekt pa ne
            }
            for (prip in pripravljenosti) {
                val t = ZdravjeTajnice.tezave(d)
                val nad = ZdravjeTajnice.nadomestek(d)
                val v = ZdravjeTajnice.vrsticaLokalno(prip, ZdravjeTajnice.skupno(d), t.map { it.vzrok }, nad)
                val p = potKlica(g, k)
                val ime = "vertex=$vertex google=$g kljuc=$k pripravljena=$prip -> $v (pot klica $p, nadomestek $nad)"
                val zelena = v == Vrstica.LOKALNO || v == Vrstica.NADOMESTEK
                if (zelena != (p != null)) napake += "zelena=$zelena: $ime"
                if (v == Vrstica.NADOMESTEK && nad != p) napake += "besedilo nadomestka ni pot klica: $ime"
            }
        }
        assertTrue(napake.isEmpty(), napake.joinToString("\n"))
    }

    @Test
    fun napakaJeRdecaNepripravljenaNiZelena() {
        assertEquals(Vrstica.NAPAKA, ZdravjeTajnice.vrsticaLokalno(true, ZdravjeTajnice.Stanje.NAPAKA, emptyList(), Pot.VERTEX))
        assertEquals(Vrstica.BREZ_MOZGANOV, ZdravjeTajnice.vrsticaLokalno(false, ZdravjeTajnice.Stanje.POVEZANO, emptyList(), null))
    }
}
