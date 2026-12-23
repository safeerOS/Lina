package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue

class SodelovanjeModelovTest {
    @Test
    fun prepoznaZahtevoZaSodelovanjeModelov() {
        assertTrue(SodelovanjeModelov.jeZahtevaZaSodelovanje("Preveri z drugim modelom ta nacrt"))
        assertTrue(SodelovanjeModelov.jeZahtevaZaSodelovanje("Uporabi sodelovanje modelov za primerjavo"))
        assertTrue(SodelovanjeModelov.jeZahtevaZaSodelovanje("Give me a second opinion on this architecture"))
        assertFalse(SodelovanjeModelov.jeZahtevaZaSodelovanje("Koliko je ura?"))
    }

    @Test
    fun sodelujociOdjemalecZdruziOsnutekInPregledTerVarnoPadeNazaj() {
        val glavni = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat =
                Rezultat.Besedilo("Prvi osnutek odgovora.")
        }
        val drugiOk = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat =
                Rezultat.Besedilo("Izboljsan in preverjen odgovor obeh modelov.")
        }
        val drugiNapaka = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat =
                Rezultat.Napaka(null, "Nedosegljiv")
        }

        val r1 = SodelujociOdjemalec(glavni, drugiOk, imeGlavnega = { "Claude" }, imeDrugega = { "Gemma 3 4B" })
            .poslji(listOf(Sporocilo("user", "Preveri z drugim modelom to arhitekturo")), "")
        assertIs<Rezultat.Besedilo>(r1)
        assertTrue(r1.besedilo.contains("Izboljsan in preverjen odgovor"))
        assertTrue(r1.besedilo.contains("Sodelovanje modelov: Claude + Gemma 3 4B"))
        val rJezik = SodelujociOdjemalec(glavni, drugiOk, imeGlavnega = { "Claude" }, imeDrugega = { "Gemma" }, oznaka = { prvi, drugi -> "[$prvi/$drugi]" })
            .poslji(listOf(Sporocilo("user", "Preveri z drugim modelom to arhitekturo")), "")
        assertTrue(rJezik is Rezultat.Besedilo && rJezik.besedilo.endsWith("\n\n[Claude/Gemma]"), "oznako v jeziku uporabnika poda pogled: $rJezik")

        val r2 = SodelujociOdjemalec(glavni, drugiNapaka, imeGlavnega = { "Claude" }, imeDrugega = { "Gemma 3 4B" })
            .poslji(listOf(Sporocilo("user", "Preveri z drugim modelom to arhitekturo")), "")
        assertIs<Rezultat.Besedilo>(r2)
        assertEquals("Prvi osnutek odgovora.", r2.besedilo)

        // Obicajno vprasanje ne klice drugega modela
        var drugiKlican = false
        val sledilni = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
                drugiKlican = true
                return Rezultat.Besedilo("Ne sme biti klican.")
            }
        }
        val r3 = SodelujociOdjemalec(glavni, sledilni)
            .poslji(listOf(Sporocilo("user", "Zdravo, kako si?")), "")
        assertIs<Rezultat.Besedilo>(r3)
        assertFalse(drugiKlican)

        // Samodejno online sodelovanje z 2. zunanjim API ponudnikom pri zahtevni nalogi
        val zunanjiApi = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat =
                Rezultat.Besedilo("Preverjena arhitektura z dvema zunanjima API ponudnikoma.")
        }
        val r4 = SodelujociOdjemalec(
            glavni = glavni,
            drugi = drugiNapaka,
            imeGlavnega = { "claude" },
            samodejnoVklopljeno = { true },
            drugiZunanji = { "gemini/gemini-2.5-flash" to zunanjiApi },
        ).poslji(listOf(Sporocilo("user", "Primerjaj arhitekturo za našo aplikacijo")), "")
        assertIs<Rezultat.Besedilo>(r4)
        assertTrue(r4.besedilo.contains("Sodelovanje modelov: claude + gemini/gemini-2.5-flash"))
    }

    @Test
    fun pregledovalecDobiCeloDolgoVprasanje() {
        val vprasanje = "a".repeat(20_000) + " KONEC-VPRASANJA"
        for (en in listOf(false, true)) assertTrue(SodelovanjeModelov.besediloZaPregledovalca(vprasanje, "osnutek", en).contains(vprasanje))
    }

    @Test
    fun zeloDolgVnosSamodejnoNeGreDrugemuModelu() {
        val glavni = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat = Rezultat.Besedilo("Odgovor glavnega modela.")
        }
        var klicev = 0
        val drugi = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat { klicev++; return Rezultat.Besedilo("Odgovor drugega modela.") }
        }
        val o = SodelujociOdjemalec(glavni, drugi, samodejnoVklopljeno = { true })
        o.poslji(listOf(Sporocilo("user", "analiziraj " + "a".repeat(OptimizacijaVnosa.NAJVEC_STAREGA))), "")
        assertEquals(0, klicev)
        o.poslji(listOf(Sporocilo("user", "analiziraj " + "a".repeat(500))), "")
        assertEquals(1, klicev)
    }
}
