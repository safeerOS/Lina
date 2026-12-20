package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Pregled 20. 12. 2026: gola potrditev in »ustavi« v zanki »Pošlji računalniku« ter vrsta po koncu poslusanja (najdbe 3/8, 10, 2). */
class GlasZaRacunalnikTest {
    /** Isti nabor kot POTRDITEV_DA_RE (src/lib/lina/cevovod-izdaje.ts): tak izrek bi na racunalniku potrdil izdajo. */
    @Test fun golaPotrditevNeGreVOdlog() {
        for (b in listOf("da", "Da.", "ja", "JA!", "ok", "Ok.", " potrdi ", "Potrjujem", "dovoli", "dovolim", "odobrim", "odobri", "yes", "Yes!", "approve", "da ", "da ..")) {
            assertEquals(GlasZaRacunalnik.V_POLJE, glasZaRacunalnik(b), "»$b«")
        }
    }

    @Test fun narociloKiSeZacneZDaGreVOdlog() {
        for (b in listOf("da, pošlji mail Marku", "dajmo", "okej", "ja kaj pa vreme", "potrdi sestanek ob petih", "ne", "da da", "Odpri Safeer Browser")) {
            assertEquals(GlasZaRacunalnik.ODLOG, glasZaRacunalnik(b), "»$b«")
        }
    }

    /** Isti nabor kot USTAVI (src/components/lina2/ukaz-ustavi.ts): ves izrek, z nagovorom in vljudnostjo na robovih. */
    @Test fun ustaviJeUstaviVse() {
        for (b in listOf("ustavi", "Ustavi.", "USTAVI!", "ustavi se", "ustavi vse", "Lina, ustavi vse!", "lina ustavi", "ustavi, prosim", "ustavi lina", "stop", "Stop.", "stop everything", "Stop all, please", " ustavi ")) {
            assertEquals(GlasZaRacunalnik.USTAVI_VSE, glasZaRacunalnik(b), "»$b«")
        }
    }

    @Test fun ustaviVStavkuJeNarocilo() {
        for (b in listOf("ustavi glasbo", "kako ustavim gradnjo", "stop the music", "ustavi poslušanje", "ustavimo", "ne ustavi")) {
            assertEquals(GlasZaRacunalnik.ODLOG, glasZaRacunalnik(b), "»$b«")
        }
    }

    @Test fun narociloIzVrsteGreSamoMedPoslusanjemNaZaslonuPogovora() {
        assertTrue(smeIzVrste(neprekinjeno = true, pogovorViden = true))
        assertFalse(smeIzVrste(neprekinjeno = false, pogovorViden = true), "konec poslusanja zmaga")
        assertFalse(smeIzVrste(neprekinjeno = true, pogovorViden = false), "lastnik je odsel z zaslona")
    }

    private fun telo(vir: String, ime: String): String = vir.substringAfter("private fun $ime(").substringBefore("\n    }\n")

    /** Pogled: odlocitve so vezane (vrsta se izprazni ob koncu, izklopu stikala in ustavitvi; potrditev in ustavi ne gresta v odlog). */
    @Test fun pogledUporabiOdlocitve() {
        val vir = java.io.File("../app/src/main/kotlin/si/safeer/lina/asistent/LinaPogovorPogled.kt").readText()
        assertTrue("opustiCakajoco(" in telo(vir, "izklopiStikaloRacunalnik"), "konec poslusanja izprazni vrsto")
        assertTrue(Regex("""setOnCheckedChangeListener \{ _, vklop -> if \(!vklop\) \{[^\n]*opustiCakajoco\(""").containsMatchIn(vir), "rocni izklop stikala izprazni vrsto")
        assertTrue("smeIzVrste(neprekinjeno, klepetBlok.isShown)" in vir, "vrsta se ne poslje po odhodu z zaslona")
        val prepis = telo(vir, "obdelajPrepis")
        assertTrue("GlasZaRacunalnik.USTAVI_VSE" in prepis.substringBefore("ukazPoslusanja.odloci("), "ustavi pred koncem poslusanja in pred odlogom")
        val ustavi = telo(vir, "ustaviVseNaRacunalniku")
        assertTrue("AgentiLine.ustaviVse(" in ustavi && "podpisiUstaviVse(" in ustavi && "opustiCakajoco(" in ustavi, ustavi)
        assertFalse("zacniOdlog(" in ustavi)
        val glasovno = telo(vir, "posljiGlasovno")
        assertTrue("GlasZaRacunalnik.V_POLJE" in glasovno.substringBefore("zacniOdlog("), "gola potrditev ne gre v odlog")
        // gumb Poslji: nespremenjena slisana potrditev gre racunalniku samo ob dotiku (po isti veji kot rocno posiljanje odloga)
        val poslji = telo(vir, "poslji")
        assertTrue("val cakalo = odlog.rocno() || potrditevVPolju == vnos" in poslji && "potrditevVPolju = null" in poslji, poslji)
        assertTrue("if (cakalo && !nezaupano && glasRacunalniku()) posljiBesedilo(vnos, vnos, naRacunalnik = true)" in poslji)
        for (l in listOf("", "-sl", "-de", "-it", "-es", "-fr")) {
            val nizi = java.io.File("../app/src/main/res/values$l/strings.xml").readText()
            for (n in listOf("chat_confirm_in_field", "chat_stop_failed")) assertTrue("name=\"$n\"" in nizi, "values$l $n")
        }
    }
}
