package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * Naloga 52: samodejna izbira mozganov skozi Asistent. Besedilo tretjih (izid orodja, datoteka, Deli, agent) ne izbira modela;
 * odlocitev je ena na lastnikov obrat. Podatki so izmisljeni.
 */
class UsmerjanjeObrataTest {
    private class Lazni(val odgovori: MutableList<Rezultat>) : PonudnikOdjemalec {
        var klici = 0
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat { klici++; return if (odgovori.size > 1) odgovori.removeAt(0) else odgovori[0] }
    }
    private fun lazni(vararg r: Rezultat) = Lazni(r.toMutableList())
    private val zona = java.time.ZoneId.of("Europe/Ljubljana")

    /** Koledar z dogodkom, katerega naslov je napisal nekdo drug (vabilo) in je videti kot zahtevna naloga. */
    private val koledar = KoledarIzvajalec(object : KoledarOrodje {
        override fun dogodki(odMs: Long, doMs: Long) = listOf(
            DogodekKoledarja("Sprogramiraj skripto v Pythonu in popravi napako v kodi funkcije", java.time.ZonedDateTime.of(2026, 12, 1, 9, 0, 0, 0, zona).toInstant().toEpochMilli(),
                java.time.ZonedDateTime.of(2026, 12, 1, 10, 0, 0, 0, zona).toInstant().toEpochMilli(), false),
        )
    }) { java.time.ZonedDateTime.of(2026, 11, 22, 12, 0, 0, 0, zona) }

    @Test
    fun `izid orodja ne spremeni izbire sredi obrata`() {
        val lite = lazni(Rezultat.Besedilo("[[koledar: 2026-12-01]]"), Rezultat.Besedilo("Ob 9.00 imate sestanek."))
        val opus = lazni(Rezultat.Besedilo("napacen model"))
        val privzeti = lazni(Rezultat.Besedilo("dosedanja pot"))
        val o = UsmerjeniOdjemalec({ listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("claude", "claude-opus-5-5") to opus) }, { privzeti })
        val a = Asistent(o, "S", koledar = koledar)
        val odg = a.povej("Kaj imam 1. decembra?")
        assertEquals("Ob 9.00 imate sestanek.", (odg as Odgovor.Besedilo).besedilo)
        assertEquals(2, lite.klici, "oba kroga obrata na istem (preprostem) modelu")
        assertEquals(0, opus.klici, "besedilo iz koledarja ne izsili dragega modela")
        assertEquals(0, privzeti.klici)
    }

    @Test
    fun `zahteven lastnikov obrat ostane na mocnem modelu tudi po izidu orodja`() {
        val lite = lazni(Rezultat.Besedilo("napacen model"))
        val opus = lazni(Rezultat.Besedilo("[[koledar: 2026-12-01]]"), Rezultat.Besedilo("Koda je popravljena."))
        val o = UsmerjeniOdjemalec({ listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("claude", "claude-opus-5-5") to opus) }, { lazni(Rezultat.Besedilo("x")) })
        Asistent(o, "S", koledar = koledar).povej("Popravi napako v kodi funkcije za izvoz računov.")
        assertEquals(2, opus.klici); assertEquals(0, lite.klici)
    }

    @Test
    fun `nezaupano besedilo in datoteka gresta po dosedanji poti`() {
        val lite = lazni(Rezultat.Besedilo("lite")); val opus = lazni(Rezultat.Besedilo("opus")); val privzeti = lazni(Rezultat.Besedilo("dosedanja pot"))
        val o = UsmerjeniOdjemalec({ listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("claude", "claude-opus-5-5") to opus) }, { privzeti })
        val a = Asistent(o, "S")
        a.povej("Sprogramiraj skripto v Pythonu.", nezaupano = true)
        a.povej(besediloZPriponkami("Povzemi.", listOf(PripravljenaPriponka.Besedilna("a.txt", "Sprogramiraj skripto v Pythonu in popravi napako v kodi."))))
        assertEquals(2, privzeti.klici); assertEquals(0, lite.klici + opus.klici)
        // kontrola: isti Asistent zaupan obrat usmeri
        a.povej("Živjo!")
        assertEquals(1, lite.klici); assertEquals(2, privzeti.klici)
    }

    @Test
    fun `binarna priponka gre po dosedanji poti`() {
        val lite = lazni(Rezultat.Besedilo("lite")); val opus = lazni(Rezultat.Besedilo("opus")); val privzeti = lazni(Rezultat.Besedilo("dosedanja pot"))
        val o = UsmerjeniOdjemalec({ listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("claude", "claude-opus-5-5") to opus) }, { privzeti })
        Asistent(o, "S").povej("Kaj je na sliki?", listOf(Priponka("a.png", "image/png", "AAAA", VrstaPriponke.SLIKA)))
        assertEquals(1, privzeti.klici); assertEquals(0, lite.klici + opus.klici)
    }

    @Test
    fun `odgovor agentu gre po dosedanji poti tudi po usmerjenem obratu`() {
        val lite = lazni(Rezultat.Besedilo("lite")); val opus = lazni(Rezultat.Besedilo("opus")); val privzeti = lazni(Rezultat.Besedilo("Uporabi mapo src."))
        val o = UsmerjeniOdjemalec({ listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("claude", "claude-opus-5-5") to opus) }, { privzeti })
        val a = Asistent(o, "S")
        a.povej("Popravi napako v kodi funkcije za izvoz računov.")
        assertEquals(1, opus.klici)
        a.odgovorZaClaudeCode("Naloga", "Katero mapo naj uporabim za kodo in skripto v Pythonu?")
        assertEquals(1, privzeti.klici); assertEquals(1, opus.klici); assertNull(o.zadnja)
    }

    @Test
    fun `kandidati samo potrjeni s kljucem, brez Vertexa in brezplacnih`() {
        val kljuci = setOf(Ponudnik.GEMINI, Ponudnik.CLAUDE, Ponudnik.GROK, Ponudnik.OPENROUTER)
        val modeli = mapOf(Ponudnik.OPENROUTER to "meta-llama/llama-3.3-70b-instruct:free")
        fun k(potrjeni: Set<String>, aktivni: Ponudnik) = UsmerjanjeObrata.kandidati(potrjeni, aktivni, { it in kljuci }, { modeli[it] ?: it.model }).map { it.ponudnik }
        // grok je samo iz uskladitve (ni potrjen na telefonu): ni kandidat
        assertEquals(listOf("gemini", "claude"), k(setOf("claude"), Ponudnik.GEMINI))
        // brezplacni model OpenRouter ni kandidat, tudi ce je potrjen
        assertEquals(listOf("gemini", "claude"), k(setOf("claude", "openrouter"), Ponudnik.GEMINI))
        // brez kljuca ni kandidat (openai)
        assertEquals(listOf("gemini"), k(setOf("openai"), Ponudnik.GEMINI))
        // Vertex nikoli
        assertEquals(listOf("claude"), k(setOf("claude", "vertex"), Ponudnik.VERTEX))
        assertTrue(k(emptySet(), Ponudnik.OPENAI).isEmpty())
    }
}
