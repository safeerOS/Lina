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
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ZdravjeTajniceTest {
    private val zdaj = 1_800_000_000_000L
    private val vRedu = ZdravjeTajnice.Dejstva(
        vertex = true, google = Google.VELJA, googleRokMs = 0, kljucGemini = Kljuc.NI, adb = Adb.VELJA, zvokTece = true,
        privzetaZaKlice = true, dovoljenjaKlicev = true, baterijaBrezOmejitev = true, zdajMs = zdaj,
    )

    private fun obvestilo(d: ZdravjeTajnice.Dejstva, opomniki: Boolean = true) = ZdravjeTajnice.zaObvestilo(ZdravjeTajnice.tezave(d), opomniki)

    @Test
    fun vseVReduBrezObvestilaInZeleno() {
        assertNull(obvestilo(vRedu))
        assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(vRedu))
        assertNull(obvestilo(vRedu.copy(vertex = false, google = Google.NI_V_RABI, kljucGemini = Kljuc.VELJA)))
    }

    @Test
    fun poteklaPrijavaGoogleJeNapakaInObvestilo() {
        val d = vRedu.copy(google = Google.ZAVRNJENO)
        assertEquals(Vzrok.PRIJAVA_GOOGLE_POTEKLA, obvestilo(d))
        assertEquals(Vzrok.PRIJAVA_GOOGLE_POTEKLA, obvestilo(d, opomniki = false), "napaka obvesti tudi brez opomnikov")
        assertEquals(Stanje.NAPAKA, ZdravjeTajnice.skupno(d))
    }

    @Test
    fun rokPrijaveOpomnikDanPrejInNapakaPoRoku() {
        val rok = zdaj + ZdravjeTajnice.OPOMNIK_PRED_MS - 1
        assertEquals(Vzrok.PRIJAVA_GOOGLE_KMALU, obvestilo(vRedu.copy(googleRokMs = rok)))
        assertNull(obvestilo(vRedu.copy(googleRokMs = rok), opomniki = false), "stikalo izklopi samo opomnike")
        assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(vRedu.copy(googleRokMs = rok)), "pred rokom se dela")
        assertNull(obvestilo(vRedu.copy(googleRokMs = zdaj + ZdravjeTajnice.OPOMNIK_PRED_MS + 1)))
        assertEquals(Vzrok.PRIJAVA_GOOGLE_POTEKLA, obvestilo(vRedu.copy(googleRokMs = zdaj)))
    }

    @Test
    fun brezMreznegaOdgovoraNeznanoNikoliZelenoInBrezObvestila() {
        val d = vRedu.copy(google = Google.NEZNANO)
        assertEquals(Stanje.NEZNANO, ZdravjeTajnice.skupno(d))
        assertNull(obvestilo(d))
        assertEquals(Stanje.NEZNANO, ZdravjeTajnice.skupno(vRedu.copy(adb = Adb.NEZNANO)))
    }

    @Test
    fun brezMozganovNiNastavljeno() {
        val vertex = vRedu.copy(google = Google.NI_PRIJAVLJEN)
        assertEquals(Stanje.NI_NASTAVLJENO, ZdravjeTajnice.skupno(vertex))
        val kljuc = vRedu.copy(vertex = false, google = Google.NI_V_RABI, kljucGemini = Kljuc.NI)
        assertEquals(listOf(Vzrok.MOZGANI_NISO_NASTAVLJENI), ZdravjeTajnice.tezave(kljuc).map { it.vzrok })
    }

    @Test
    fun preklicanKljucAdbObvestiTudiKoZvokSeTece() {
        val d = vRedu.copy(adb = Adb.PREKLICAN, zvokTece = true)
        assertEquals(Vzrok.KLJUC_ADB_PREKLICAN, obvestilo(d))
        assertTrue(ZdravjeTajnice.znovaSeznaniGlavno(Adb.PREKLICAN))
        assertFalse(ZdravjeTajnice.znovaSeznaniGlavno(Adb.VELJA))
    }

    @Test
    fun vlogaDovoljenjaInBaterija() {
        assertEquals(Vzrok.NI_PRIVZETA_ZA_KLICE, obvestilo(vRedu.copy(privzetaZaKlice = false)))
        assertEquals(Vzrok.DOVOLJENJA_KLICEV, obvestilo(vRedu.copy(dovoljenjaKlicev = false)))
        val bat = vRedu.copy(baterijaBrezOmejitev = false)
        assertEquals(Stanje.NI_NASTAVLJENO, ZdravjeTajnice.skupno(bat))
        assertNull(obvestilo(bat), "baterija je opozorilo na prvem zaslonu, ne obvestilo")
    }

    @Test
    fun prednostPrijavaPredAdbInVlogo() {
        val d = vRedu.copy(google = Google.ZAVRNJENO, adb = Adb.PREKLICAN, privzetaZaKlice = false)
        assertEquals(Vzrok.PRIJAVA_GOOGLE_POTEKLA, obvestilo(d))
    }

    @Test
    fun neznanoNePobriseZnaneNapakeZelenoPaZahtevaSvezoMeritev() {
        assertEquals(Adb.PREKLICAN, ZdravjeTajnice.ohrani(Adb.PREKLICAN, Adb.NEZNANO))
        assertEquals(Adb.VELJA, ZdravjeTajnice.ohrani(Adb.PREKLICAN, Adb.VELJA))
        assertEquals(Adb.NEZNANO, ZdravjeTajnice.ohrani(Adb.VELJA, Adb.NEZNANO))
        assertEquals(Google.ZAVRNJENO, ZdravjeTajnice.ohrani(Google.ZAVRNJENO, Google.NEZNANO))
        assertEquals(Google.VELJA, ZdravjeTajnice.ohrani(Google.ZAVRNJENO, Google.VELJA))
        assertEquals(Google.NEZNANO, ZdravjeTajnice.ohrani(Google.VELJA, Google.NEZNANO))
        // brez omrezja ostane obvestilo o potekli prijavi (prej: preklic in ponovni heads-up)
        val d = vRedu.copy(google = ZdravjeTajnice.ohrani(Google.ZAVRNJENO, Google.NEZNANO))
        assertEquals(Vzrok.PRIJAVA_GOOGLE_POTEKLA, obvestilo(d))
    }

    @Test
    fun brezSeznanitveInZvokaNiZeleno() {
        val d = vRedu.copy(adb = Adb.NI_SEZNANJENO, zvokTece = false)
        assertEquals(Stanje.NI_NASTAVLJENO, ZdravjeTajnice.skupno(d))
        assertNull(obvestilo(d), "prva nastavitev ni obvestilo, ampak korak Zvok klica")
        assertEquals(Stanje.POVEZANO, ZdravjeTajnice.skupno(vRedu.copy(adb = Adb.NI_SEZNANJENO, zvokTece = true)), "samostojna lupina")
    }

    /** Lastnik 23. 12. 2026: s seboj ima en telefon; po ponovnem zagonu brez Wi-Fi tajnica ni delala, Lina pa tega ni povedala. */
    @Test
    fun ustavljenZvokKlicaBrezPotiDoZagonaJeNapakaInObvestilo() {
        val d = vRedu.copy(adb = Adb.NEZNANO, zvokTece = false)
        assertEquals(Stanje.NAPAKA, ZdravjeTajnice.skupno(d))
        assertEquals(Vzrok.ZVOK_KLICA_NE_TECE, obvestilo(d, opomniki = false))
        assertNull(obvestilo(d.copy(zvokTece = true)), "zvok tece na mobilnih podatkih")
        assertNull(obvestilo(d.copy(adb = Adb.VELJA)), "klic ga zazene sam")
        assertNull(obvestilo(d.copy(zvokPotreben = false)), "sprejem klicev izklopljen ali klic v teku")
        assertEquals(listOf(Vzrok.NI_PRIVZETA_ZA_KLICE), ZdravjeTajnice.tezave(d.copy(privzetaZaKlice = false)).map { it.vzrok })
        assertEquals(listOf(Vzrok.DOVOLJENJA_KLICEV), ZdravjeTajnice.tezave(d.copy(dovoljenjaKlicev = false)).map { it.vzrok })
    }

    @Test
    fun obVrnitviWifiSeZvokKlicaZazeneTudiPriZaprtiLini() {
        val app = "../app/src/main/kotlin/si/safeer/lina"
        val omrezje = File("$app/transport/GatewayRuntime.kt").readText().substringAfter("override fun onAvailable(").substringBefore("override fun onLost(")
        assertTrue("CallAudioBridge.obOmrezju(context)" in omrezje)
        val zagon = File("$app/audio/CallAudioBridge.kt").readText().substringAfter("fun obOmrezju(").substringBefore("fun status(")
        for (pogoj in listOf("isOnWifi(c)", "!si.safeer.lina.shell.TajnicaZdravje.vKlicu(c)")) assertTrue(zagon.indexOf(pogoj) in 0 until zagon.indexOf("ensureRunning(c)"), pogoj)
        val lupina = File("$app/shell/ShellLauncher.kt").readText().substringAfter("fun ensureRunning(").substringBefore("fun stopAndWipe(")
        assertTrue("if (it.servesAudio()) TajnicaZdravje.poZagonuZvoka(context)" in lupina, "vsak uspesen zagon umakne obvestilo")
        val z = File("$app/shell/TajnicaZdravje.kt").readText()
        assertTrue("if (Vzrok.ZVOK_KLICA_NE_TECE in vzroki(c)) poSeznanitvi(c)" in z)
        assertTrue("zvokTece = (1..2).any {" in z, "en izpusceni ping ni ustavljen zvok")
        assertTrue("sprejemKlicev && !vKlicu(c)" in z)
        assertTrue("postDelayed({ vOzadju(c) }, PO_ZAGONU_MS)" in z.substringAfter("fun obZagonu(").substringBefore("fun obVrnitvi("))
        for (j in listOf("", "-sl", "-de", "-es", "-fr", "-it")) {
            assertEquals(2, File("../app/src/main/res/values$j/strings.xml").readText().split("name=\"zdravje_zvok_ne_tece\"").size, "values$j")
        }
    }

    @Test
    fun besediloRdeceVrsticeJePrvaNapaka() {
        val t = ZdravjeTajnice.tezave(vRedu.copy(google = Google.NI_PRIJAVLJEN, privzetaZaKlice = false))
        assertEquals(Vzrok.MOZGANI_NISO_NASTAVLJENI, t.first().vzrok)
        assertEquals(Vzrok.NI_PRIVZETA_ZA_KLICE, ZdravjeTajnice.prvaNapaka(t))
    }

    @Test
    fun istiVzrokEnkratPoIzginotjuSpet() {
        assertTrue(ZdravjeTajnice.najObvesti(Vzrok.PRIJAVA_GOOGLE_POTEKLA, null))
        assertFalse(ZdravjeTajnice.najObvesti(Vzrok.PRIJAVA_GOOGLE_POTEKLA, "PRIJAVA_GOOGLE_POTEKLA"))
        assertTrue(ZdravjeTajnice.najObvesti(Vzrok.KLJUC_ADB_PREKLICAN, "PRIJAVA_GOOGLE_POTEKLA"))
        assertFalse(ZdravjeTajnice.najObvesti(null, "X"))
    }

    @Test
    fun periodicnostInVrnitev() {
        assertEquals(3_600_000L, ZdravjeTajnice.PERIOD_MS, "lastnik: 1x na uro")
        assertTrue(ZdravjeTajnice.preveriObVrnitvi(0, zdaj))
        assertFalse(ZdravjeTajnice.preveriObVrnitvi(zdaj - 60_000, zdaj))
        assertTrue(ZdravjeTajnice.preveriObVrnitvi(zdaj - ZdravjeTajnice.NAJMANJ_MED_PREVERBAMI_MS, zdaj))
        assertTrue(ZdravjeTajnice.preveriObVrnitvi(zdaj + 60_000, zdaj), "premaknjena ura ne sme ustaviti preverbe")
        for (s in listOf(Stanje.NAPAKA, Stanje.NI_NASTAVLJENO, Stanje.NEZNANO)) {
            assertTrue(ZdravjeTajnice.preveriObVrnitvi(zdaj - 60_000, zdaj, s), "vrnitev iz popravka ($s) se preveri takoj")
        }
        assertFalse(ZdravjeTajnice.preveriObVrnitvi(zdaj - 60_000, zdaj, Stanje.POVEZANO))
    }

    @Test
    fun adbPreskusNikoliMedKlicem() {
        assertTrue(ZdravjeTajnice.smePreskusitiAdb(seznanjeno = true, klicTece = false))
        assertFalse(ZdravjeTajnice.smePreskusitiAdb(seznanjeno = true, klicTece = true))
        assertFalse(ZdravjeTajnice.smePreskusitiAdb(seznanjeno = false, klicTece = false))
    }

    /** Ozicenje v app (ne prevaja se lokalno): prvi zaslon, periodicna naloga, Znova seznani v Zvok klica. */
    @Test
    fun appJeOzicen() {
        val dialer = File("../app/src/main/kotlin/si/safeer/lina/DialerActivity.kt").readText()
        assertTrue("TajnicaZdravje.obVrnitvi(" in dialer, "preverba ob vrnitvi v aplikacijo")
        assertTrue("TajnicaZdravje.skupno(" in dialer, "prvi zaslon kaze posteno stanje, ne lazne zelene")
        assertTrue("R.id.stepAudioRepair" in dialer, "Znova seznani je vedno v koraku Zvok klica")
        val z = File("../app/src/main/kotlin/si/safeer/lina/shell/TajnicaZdravje.kt").readText()
        assertTrue("ZdravjeTajnice.PERIOD_MS" in z && "IMPORTANCE_HIGH" in z)
        val manifest = File("../app/src/main/AndroidManifest.xml").readText()
        assertTrue("TajnicaZdravjeJob" in manifest)
    }
}
