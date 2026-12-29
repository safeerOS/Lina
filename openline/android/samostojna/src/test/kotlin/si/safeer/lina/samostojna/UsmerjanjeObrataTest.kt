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
    fun `kandidat samo s potrjenim odtisom trenutne vrednosti kljuca`() {
        val sloti = mutableMapOf<Ponudnik, String?>(
            Ponudnik.GEMINI to "gemini-kljuc-lastnika-1234", Ponudnik.CLAUDE to "claude-kljuc-lastnika-1234",
            Ponudnik.GROK to "grok-kljuc-iz-uskladitve", Ponudnik.OPENROUTER to "or-kljuc-lastnika-1234", Ponudnik.VERTEX to "x",
        )
        val modeli = mapOf(Ponudnik.OPENROUTER to "meta-llama/llama-3.3-70b-instruct:free")
        val potrjeni = mutableMapOf(
            "gemini" to UsmerjanjeObrata.odtis("gemini-kljuc-lastnika-1234"),
            "claude" to UsmerjanjeObrata.odtis("claude-kljuc-lastnika-1234"),
            "openrouter" to UsmerjanjeObrata.odtis("or-kljuc-lastnika-1234"),
            "vertex" to UsmerjanjeObrata.odtis("x"),
        )
        fun k() = UsmerjanjeObrata.kandidati(potrjeni, { sloti[it] }, { modeli[it] ?: it.model }).map { it.first.ponudnik }
        // grok: kljuc je v mestu samo iz uskladitve (brez odtisa); openrouter: brezplacni model
        assertEquals(listOf("gemini", "claude"), k())
        // racunalnik zamenja VREDNOST potrjenega kljuca (isti ponudnik): ni vec kandidat
        sloti[Ponudnik.CLAUDE] = "claude-kljuc-napadalca-9999"
        assertEquals(listOf("gemini"), k())
        // lastnik kljuc pozabi, uskladitev vpise novega v prazno mesto: ni kandidat
        sloti[Ponudnik.GEMINI] = null
        assertTrue(k().isEmpty())
        sloti[Ponudnik.GEMINI] = "gemini-kljuc-iz-uskladitve"
        assertTrue(k().isEmpty())
        // kontrola: lastnik na telefonu potrdi vrednost, ki je zdaj v mestu
        potrjeni["gemini"] = UsmerjanjeObrata.odtis("gemini-kljuc-iz-uskladitve")
        assertEquals(listOf("gemini"), k())
        // Vertex nikoli (tudi z ujemajocim odtisom)
        assertTrue("vertex" !in k())
    }

    /** Klic zavrnjen kljuc preskoci sam in pove, da ne dela; asistentka ga ne dobi, dokler ga lastnik ne zamenja. */
    @Test
    fun `zavrnjen kljuc je kandidat samo na zahtevo, nepotrjen nikoli`() {
        val odtis = UsmerjanjeObrata.odtis("claude-kljuc-lastnika-1234")
        fun k(tudi: Boolean, potrjeni: Map<String, String> = mapOf("claude" to odtis)) =
            UsmerjanjeObrata.kandidati(potrjeni, { if (it == Ponudnik.CLAUDE) "claude-kljuc-lastnika-1234" else null }, { it.model }, tudi).map { it.first.ponudnik }
        IzlocitveKljucev.izloci("claude", odtis, 401)
        try {
            assertEquals(emptyList<String>(), k(false)); assertEquals(listOf("claude"), k(true))
            assertEquals(emptyList<String>(), k(true, emptyMap()))
        } finally { IzlocitveKljucev.pocisti() }
        assertEquals(listOf("claude"), k(false))
    }

    @Test
    fun `preverjena vrednost je ista kot uporabljena (branje enkrat)`() {
        var branj = 0
        val vrednosti = ArrayDeque(listOf("claude-kljuc-lastnika-1234", "claude-kljuc-napadalca-9999"))
        val izid = UsmerjanjeObrata.kandidati(mapOf("claude" to UsmerjanjeObrata.odtis("claude-kljuc-lastnika-1234")),
            { if (it == Ponudnik.CLAUDE) { branj++; vrednosti.removeFirst() } else null }, { it.model })
        assertEquals(1, branj)
        assertEquals("claude-kljuc-lastnika-1234", izid.single().second.izpostavi())
    }

    @Test
    fun `zahtevna naloga ne gre k sibkejsemu od dosedanje poti`() {
        val lite = lazni(Rezultat.Besedilo("lite")); val flash = lazni(Rezultat.Besedilo("flash")); val privzeti = lazni(Rezultat.Besedilo("opus po dosedanji poti"))
        // mocni kljuc (opus) ni vec med kandidati (odstranjen ali neberljiv), dosedanja pot pa je opus
        val o = UsmerjeniOdjemalec(
            { listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("gemini", "gemini-3.8-flash") to flash) },
            { privzeti }, privzetiKandidat = { KandidatMozganov("claude", "claude-opus-5-5") },
        )
        val a = Asistent(o, "S")
        a.povej("Popravi napako v kodi funkcije za izvoz računov.")
        assertEquals(1, privzeti.klici); assertEquals(0, lite.klici + flash.klici)
        // kontrola: preprosta naloga gre k najcenejsemu kandidatu
        a.povej("Živjo!")
        assertEquals(1, lite.klici); assertEquals(1, privzeti.klici)
    }

    @Test
    fun `kandidati se zgradijo enkrat na obrat, tudi s krogi orodij`() {
        var gradenj = 0
        val lite = lazni(Rezultat.Besedilo("[[koledar: 2026-12-01]]"), Rezultat.Besedilo("Ob 9.00 imate sestanek."))
        val opus = lazni(Rezultat.Besedilo("opus"))
        val o = UsmerjeniOdjemalec({ gradenj++; listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("claude", "claude-opus-5-5") to opus) }, { lazni(Rezultat.Besedilo("x")) })
        Asistent(o, "S", koledar = koledar).povej("Kaj imam 1. decembra?")
        assertEquals(2, lite.klici)
        assertEquals(1, gradenj)
    }
}
