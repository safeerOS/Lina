package si.safeer.lina.protocol

import si.safeer.lina.protocol.ZdravjeTajnice.Adb
import si.safeer.lina.protocol.ZdravjeTajnice.Google
import si.safeer.lina.protocol.ZdravjeTajnice.Kljuc
import si.safeer.lina.protocol.ZdravjeTajnice.Vrstica
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** NALOGA-113b (CodeRabbit na kodi NALOGE-113): najdbe 3, 4 in 5 v zdravju tajnice. */
class Naloga113bZdravjeTest {
    private val osnova = ZdravjeTajnice.Dejstva(
        vertex = true, google = Google.VELJA, googleRokMs = 0, kljucGemini = Kljuc.NI, adb = Adb.VELJA, zvokTece = true,
        privzetaZaKlice = true, dovoljenjaKlicev = true, baterijaBrezOmejitev = true, zdajMs = 1_800_000_000_000L,
    )

    private fun vrstica(d: ZdravjeTajnice.Dejstva, pripravljena: Boolean = true): Vrstica = ZdravjeTajnice.vrsticaLokalno(
        pripravljena, ZdravjeTajnice.skupno(d), ZdravjeTajnice.tezave(d).map { it.vzrok }, ZdravjeTajnice.nadomestek(d))

    /** Najdba 4: shranjena prijava Google, brez kljuca Gemini, prijava ni izmerjena (brez omrezja) - pot klica neznana, ni zeleno. */
    @Test
    fun neizmerjenaPotKlicaNiZelena() {
        for (vertex in listOf(true, false)) {
            val v = vrstica(osnova.copy(vertex = vertex, google = Google.NEZNANO))
            assertTrue(v != Vrstica.LOKALNO && v != Vrstica.NADOMESTEK, "vertex=$vertex google=NEZNANO kljuc=NI -> $v (zeleno brez izmerjene poti)")
        }
    }

    /** Najdba 4, meja: izmerjena pot ostane zelena, tudi ce ADB ni izmerjen (telefon na mobilnih podatkih: sondaAdb = NEZNANO). */
    @Test
    fun izmerjenaPotOstaneZelenaTudiZNeizmerjenimAdb() {
        assertEquals(Vrstica.LOKALNO, vrstica(osnova.copy(adb = Adb.NEZNANO)))
        assertEquals(Vrstica.LOKALNO, vrstica(osnova.copy(vertex = false, google = Google.NEZNANO, kljucGemini = Kljuc.VELJA, adb = Adb.NEZNANO)))
        assertEquals(Vrstica.NADOMESTEK, vrstica(osnova.copy(vertex = false, kljucGemini = Kljuc.IZLOCEN)))
        // glavna Vertex neizmerjena, kljuc Gemini velja: klic ima pot prek kljuca
        assertEquals(Vrstica.LOKALNO, vrstica(osnova.copy(google = Google.NEZNANO, kljucGemini = Kljuc.VELJA)))
    }

    /** Najdba 5: zavrnitev zapise kljuc, ki ga je klic poskusil; sprejem pobrise samo zavrnitev istega kljuca. */
    @Test
    fun zavrnjenKljucPoIzidu() {
        assertEquals("A", ZdravjeTajnice.zavrnjenKljucPoIzidu(null, "A", sprejeta = false))
        // B je bil zavrnjen; sprejem starega kljuca A (klic se je povezal z A, preden ga je uporabnik zamenjal) zavrnitve B ne pobrise
        assertEquals("B", ZdravjeTajnice.zavrnjenKljucPoIzidu("B", "A", sprejeta = true))
        assertNull(ZdravjeTajnice.zavrnjenKljucPoIzidu("A", "A", sprejeta = true))
        // brez odtisa (pot ni kljuc) se nic ne spremeni
        assertEquals("B", ZdravjeTajnice.zavrnjenKljucPoIzidu("B", null, sprejeta = false))
    }

    /** Najdba 3: zahteva, ki pride tik preden delavec odda lastnistvo, se ne izgubi (ponovi se natanko enkrat). */
    @Test
    fun zahtevaTikPredSprostitvijoSeNeIzgubi() {
        val teki = AtomicInteger()
        val enkrat = AtomicBoolean(true)
        lateinit var p: EnaPreverbaNaenkrat
        val delo = { teki.incrementAndGet(); Unit }
        val pripeta = AtomicBoolean(false)
        // tik preden delavec odda lastnistvo: zahteva se mora pripeti temu delavcu (ne zazene novega in se ne izgubi)
        p = EnaPreverbaNaenkrat(predSprostitvijo = { if (enkrat.getAndSet(false)) pripeta.set(!p.zahtevaj()) })
        assertTrue(p.zahtevaj())
        p.teci(delo)
        val rok = System.currentTimeMillis() + 2000
        while (teki.get() < 2 && System.currentTimeMillis() < rok) Thread.sleep(5)
        Thread.sleep(50)
        assertTrue(pripeta.get(), "zahteva je pripeta tekocemu delavcu")
        assertEquals(2, teki.get(), "zahteva med koncem preverbe se je izgubila")
        assertTrue(p.zahtevaj(), "po koncu ni nobenega delavca: nova zahteva zazene novega")
    }

    /**
     * Slepi pregled 113b (1): app/ se lokalno ne prevaja - izcrpni when nad Vzrok in Vrstica v app/ mora nasteti vsako vrednost
     * (nova vrednost brez veje = app se ne prevede).
     */
    @Test
    fun appNastejeVsakVzrokInVrstico() {
        fun telo(pot: String, zacetek: String, konec: String = "\n    }\n"): String {
            val t = java.io.File(pot).readText()
            val i = t.indexOf(zacetek)
            assertTrue(i >= 0, "$zacetek v $pot")
            val k = t.indexOf(konec, i)
            assertTrue(k > i, "konec $zacetek v $pot")
            return t.substring(i, k)
        }
        val dialer = "../app/src/main/kotlin/si/safeer/lina/DialerActivity.kt"
        val resitev = telo(dialer, "private fun odpriResitevZdravja(")
        val besedilo = telo("../app/src/main/kotlin/si/safeer/lina/shell/TajnicaZdravje.kt", "private fun besedilo(", "\n    )\n")
        val vrstica = telo(dialer, "private fun renderConnection(")
        val manjka = ZdravjeTajnice.Vzrok.values().flatMap { v ->
            listOfNotNull("odpriResitevZdravja: $v".takeIf { "Vzrok.$v" !in resitev }, "besedilo: $v".takeIf { "Vzrok.$v" !in besedilo })
        } + Vrstica.values().mapNotNull { v -> "renderConnection: $v".takeIf { "Vrstica.$v" !in vrstica } }
        assertTrue(manjka.isEmpty(), "manjkajo veje: $manjka")
    }

    @Test
    fun zahtevaMedTekomSePripneInIzjemaNeZaklene() {
        val p = EnaPreverbaNaenkrat()
        val teki = AtomicInteger()
        assertTrue(p.zahtevaj())
        var pripeta = false
        p.teci {
            if (teki.incrementAndGet() == 1) { pripeta = !p.zahtevaj(); error("preverba pade") }
        }
        assertTrue(pripeta, "med tekom: pripeta")
        assertEquals(2, teki.get(), "pripeta zahteva tece po izjemi")
        assertTrue(p.zahtevaj(), "izjema ne pusti zaklenjenega stanja")
    }
}
