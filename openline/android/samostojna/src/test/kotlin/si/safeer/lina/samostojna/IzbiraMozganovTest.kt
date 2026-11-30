package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** NALOGA-42 na telefonu: isti vektorji kot izbira-mozganov.test.ts na racunalniku (VEKTORJI_RAZVRSTITVE, K). */
class IzbiraMozganovTest {
    private val vektorji = listOf(
        Triple("Živjo!", false, "preprosto"),
        Triple("hvala", false, "preprosto"),
        Triple("Koliko je ura v Tokiu?", false, "preprosto"),
        Triple("Prevedi v angleščino: Dobimo se jutri ob devetih.", false, "preprosto"),
        Triple("Povzemi: Sestanek je bil prestavljen na petek, ker dobavitelj zamuja.", false, "preprosto"),
        Triple("Napiši e-pošto dobavitelju, da zamujamo z naročilom.", false, "srednje"),
        Triple("Razišči, kateri tiskalniki za majice so primerni za majhno delavnico.", false, "srednje"),
        Triple("Popravi napako v kodi funkcije za izvoz računov.", false, "zahtevno"),
        Triple("Naredi varnostni pregled prijave.", false, "zahtevno"),
        Triple("Sprogramiraj skripto v Pythonu, ki prešteje datoteke.", false, "zahtevno"),
        Triple("Pripravi načrt večjega dela za selitev strežnika.", false, "zahtevno"),
        Triple("kar koli", true, "zahtevno"),
        Triple("Hello, thanks!", false, "preprosto"),
        Triple("Write a short report about our sales this week and compare it with last week.", false, "srednje"),
        Triple("Refactor this TypeScript module and fix the bug.", false, "zahtevno"),
    )

    private val k = listOf(
        KandidatMozganov("grok", "grok-4.7"),
        KandidatMozganov("claude", "claude-opus-5-5"),
        KandidatMozganov("gemini", "gemini-3.5-flash-lite"),
        KandidatMozganov("gemini", "gemini-3.8-flash"),
        KandidatMozganov("claude", "claude-sonnet-5-5"),
    )

    @Test
    fun razvrstitevEnakoKotRacunalnik() {
        for ((besedilo, orodja, stopnja) in vektorji) assertEquals(stopnja, IzbiraMozganov.razvrsti(besedilo, orodja).stopnja.id, besedilo)
        assertEquals(Stopnja.ZAHTEVNO, IzbiraMozganov.razvrsti("a ".repeat(4000)).stopnja)
        val srednje = "Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil in malo ljudi na voljo, sobota pa je že zasedena?"
        assertEquals(Razvrstitev(Stopnja.SREDNJE, "privzeto"), IzbiraMozganov.razvrsti(srednje))
        assertEquals(Stopnja.SREDNJE, IzbiraMozganov.razvrsti("Povzemi: " + "beseda ".repeat(400)).stopnja)
    }

    @Test
    fun izbiraPoStopnji() {
        assertEquals("gemini-3.5-flash-lite", IzbiraMozganov.vrstniRed(Stopnja.PREPROSTO, k)[0].model)
        assertEquals("gemini-3.8-flash", IzbiraMozganov.vrstniRed(Stopnja.SREDNJE, k)[0].model)
        assertEquals("claude-opus-5-5", IzbiraMozganov.vrstniRed(Stopnja.ZAHTEVNO, k)[0].model)
        assertEquals("claude-sonnet-5-5", IzbiraMozganov.vrstniRed(Stopnja.ZAHTEVNO, k, "claude|claude-sonnet-5-5")[0].model)
        assertEquals("claude-opus-5-5", IzbiraMozganov.vrstniRed(Stopnja.ZAHTEVNO, k, "neznan|x")[0].model)
    }

    @Test
    fun nadomestkiNikoliNizje() {
        assertTrue(IzbiraMozganov.nadomestki(IzbiraMozganov.vrstniRed(Stopnja.ZAHTEVNO, k)).isEmpty())
        val dva = IzbiraMozganov.vrstniRed(Stopnja.ZAHTEVNO, k + KandidatMozganov("claude", "claude-opus-5-5", "Rezerva"))
        assertEquals(listOf("Rezerva"), IzbiraMozganov.nadomestki(dva).map { it.oznaka })
        assertTrue(IzbiraMozganov.nadomestki(IzbiraMozganov.vrstniRed(Stopnja.SREDNJE, k)).all { IzbiraMozganov.oceni(it.ponudnik, it.model).moc >= 2 })
    }

    @Test
    fun ocenaModela() {
        assertEquals(Ocena(2, 1), IzbiraMozganov.oceni("gemini", "gemini-3.8-flash"))
        assertEquals(Ocena(1, 1), IzbiraMozganov.oceni("openai", "gpt-5.4-mini"))
        assertEquals(Ocena(1, 1), IzbiraMozganov.oceni("claude", "claude-haiku-5-5"))
        assertEquals(Ocena(1, 0), IzbiraMozganov.oceni("openrouter", "meta-llama/llama-3.3-70b-instruct:free"))
    }

    @Test
    fun prehodneNapake() {
        assertTrue(IzbiraMozganov.jePrehodna(429))
        assertTrue(IzbiraMozganov.jePrehodna(503))
        assertTrue(IzbiraMozganov.jePrehodna(null, casovnaOmejitev = true))
        assertFalse(IzbiraMozganov.jePrehodna(401))
        assertFalse(IzbiraMozganov.jePrehodna(400))
    }
}

class UsmerjeniOdjemalecTest {
    private class Lazni(val izid: () -> Rezultat) : PonudnikOdjemalec {
        var klici = 0
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat { klici++; return izid() }
    }
    private val ok = { Rezultat.Besedilo("Odgovor.") }
    private val privzeti = Lazni { Rezultat.Besedilo("Dosedanja pot.") }

    /** Naloga 52: nalogo obrata pove Asistent (iz lastnikovega besedila); tu jo nastavi preizkus enako kot Asistent. */
    private fun usmerjen(k: List<Pair<KandidatMozganov, PonudnikOdjemalec>>) = UsmerjeniOdjemalec({ k }, { privzeti })
    private fun UsmerjeniOdjemalec.povej(besedilo: String, zgodovina: List<Sporocilo> = listOf(Sporocilo("user", besedilo))): Rezultat {
        nastaviNalogo(IzbiraMozganov.razvrsti(besedilo)); return poslji(zgodovina, "")
    }

    @Test
    fun preprostoNajcenejsiZahtevnoNajmocnejsi() {
        val lite = Lazni(ok); val opus = Lazni(ok)
        val o = usmerjen(listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("claude", "claude-opus-5-5") to opus))
        o.povej("Živjo!")
        assertEquals(1, lite.klici); assertEquals(0, opus.klici)
        o.povej("Popravi napako v kodi funkcije za izvoz računov.")
        assertEquals(1, opus.klici)
        assertEquals("claude-opus-5-5", o.zadnja?.first?.model)
        assertEquals(0, privzeti.klici)
    }

    @Test
    fun prehodnaNaIstoMocNikoliNizje() {
        val opus = Lazni { Rezultat.Napaka(429, "omejitev") }
        val rezerva = Lazni(ok)
        val lite = Lazni(ok)
        val o = usmerjen(listOf(
            KandidatMozganov("claude", "claude-opus-5-5") to opus,
            KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite,
            KandidatMozganov("claude", "claude-opus-5-5", "Rezerva") to rezerva,
        ))
        assertTrue(o.povej("Sprogramiraj skripto v Pythonu.") is Rezultat.Besedilo)
        assertEquals(1, rezerva.klici); assertEquals(0, lite.klici)
        val brez = usmerjen(listOf(KandidatMozganov("claude", "claude-opus-5-5") to Lazni { Rezultat.Napaka(null, "Brez povezave") }, KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite))
        val r = brez.povej("Sprogramiraj skripto v Pythonu.")
        assertTrue(r is Rezultat.Napaka && r.sporocilo.contains("Šibkejšega modela nisem uporabila sama"))
        assertEquals(0, lite.klici)
        assertEquals(0, privzeti.klici)
    }

    @Test
    fun napakaKljucaTakojNaslednji() {
        // NALOGA-95 (lastnik 29. 11. 2026): napaka kljuca ni vec konec - takoj naslednji vneseni kljuc
        val opus = Lazni { Rezultat.Napaka(401, "kljuc") }; val rezerva = Lazni(ok)
        val o = usmerjen(listOf(KandidatMozganov("claude", "claude-opus-5-5") to opus, KandidatMozganov("claude", "claude-opus-5-5", "Rezerva") to rezerva))
        assertTrue(o.povej("Sprogramiraj skripto v Pythonu.") is Rezultat.Besedilo)
        assertEquals(1, opus.klici); assertEquals(1, rezerva.klici)
        assertTrue(o.preklop)
    }

    @Test
    fun brezNalogeAliZEnimKandidatomDosedanjaPot() {
        val lite = Lazni(ok); val opus = Lazni(ok)
        val o = usmerjen(listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("claude", "claude-opus-5-5") to opus))
        o.nastaviNalogo(null)
        o.poslji(listOf(Sporocilo("user", "Sprogramiraj skripto v Pythonu.")), "")
        assertEquals(1, privzeti.klici); assertEquals(0, lite.klici + opus.klici); assertEquals(null, o.zadnja)
        val en = usmerjen(listOf(KandidatMozganov("claude", "claude-opus-5-5") to opus))
        en.povej("Sprogramiraj skripto v Pythonu.")
        assertEquals(2, privzeti.klici); assertEquals(0, opus.klici)
    }

    @Test
    fun kandidatiObVsakemObratu() {
        val lite = Lazni(ok); val opus = Lazni(ok)
        var vklopljeno = true
        val o = UsmerjeniOdjemalec({ if (vklopljeno) listOf(KandidatMozganov("gemini", "gemini-3.5-flash-lite") to lite, KandidatMozganov("claude", "claude-opus-5-5") to opus) else emptyList() }, { privzeti })
        o.povej("Živjo!")
        assertEquals(1, lite.klici)
        vklopljeno = false
        o.povej("Živjo!")
        assertEquals(1, lite.klici); assertEquals(1, privzeti.klici)
    }
}
