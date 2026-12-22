package si.safeer.lina.telecom

import android.app.role.RoleManager
import android.telecom.Call
import org.junit.Test
import si.safeer.lina.protocol.EmergencyLock
import si.safeer.lina.protocol.NezeleniKlici
import si.safeer.lina.protocol.RazlogZavrnitve
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** En seznam blokiranih, klic v sili in vsebina za racunalnik (prava koda z laznim Contextom). Stevilke so izmisljene. */
class NezeleniTelefonTest {
    private val avstrijec = "+4300000010"
    private val nemec = "+4900000010"
    private val domaca = "+38640000181"
    private val zdaj = System.currentTimeMillis()
    private val t = LazniTelefon()
    private val ctx = t.ctx
    private val stari = t.prefs("lina_scam")
    private val navaden = podrobnosti()

    private fun odloci(stevilka: String, stik: Boolean? = false, d: Call.Details = navaden) = t.zImenikom(stik) { NezeleniTelefon.odlocitev(ctx, stevilka, d) }
    private fun spremeni(f: (NezeleniKlici) -> NezeleniKlici) = assertTrue(NezeleniTelefon.spremeni(ctx, f))
    private fun tujina(izjeme: String = "") = spremeni { it.nastaviTujino(true, izjeme, zdaj) }
    private fun blokirane() = NezeleniTelefon.dobi(ctx).blokirane.toSet()
    private fun stare(vararg stevke: String) = stari.edit().putString("blocked", stevke.joinToString("\n")).commit()
    private fun klicVSiliPred(ms: Long) = t.prefs(EmergencyLock.PREFS).edit().putLong(EmergencyLock.KEY_EPOCH_MS, System.currentTimeMillis() - ms).commit()

    @Test fun `stari seznam prevar je v skupnem seznamu in se da odblokirati`() {
        stare("4300000010", "38640000181")
        assertEquals(setOf(avstrijec, domaca), blokirane())
        assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(avstrijec))
        spremeni { it.blokiraj(avstrijec, false, zdaj) }
        assertEquals(setOf(domaca), blokirane())
        assertNull(odloci(avstrijec))
    }

    /** Stari seznam je hranil samo stevke; ista kratka stevilka s plusom ne sme postati drug vnos. */
    @Test fun `kratka stevilka iz starega seznama je ena in se da odblokirati`() {
        stare("3861919", "1919")
        spremeni { it.blokirajSamodejno(listOf("+3861919", "+386 1919"), zdaj) }
        assertEquals(setOf("3861919", "1919"), blokirane())
        assertEquals(RazlogZavrnitve.BLOKIRANA, odloci("+3861919"))
        spremeni { it.blokiraj("3861919", false, zdaj) }
        assertNull(odloci("+3861919"))
        assertFalse(NezeleniTelefon.izmenjava(ctx).contains("1919"), "racunalnik pozna samo cele stevilke")
    }

    @Test fun `prenos starega seznama je enkraten, prekinjen se ponovi brez izgube, dvojnikov in vrnitve odblokiranih`() {
        stare("4300000010", "38640000181")
        t.prefs("lina_nezeleni").disk = false // poln disk ob nadgradnji
        NezeleniTelefon.prenesiStare(ctx)
        assertTrue(t.prefs("lina_nezeleni").vse.isEmpty() && "preneseno" !in stari.vse)
        assertEquals(setOf(avstrijec, domaca), blokirane(), "seznam velja tudi, dokler prenosa ni mogoce zapisati")
        t.prefs("lina_nezeleni").disk = true
        stari.disk = false // prekinitev med zapisom seznama in oznako
        spremeni { it.blokiraj(avstrijec, false, zdaj) }
        stari.disk = true
        NezeleniTelefon.prenesiStare(ctx)
        assertEquals(setOf(domaca), blokirane())
        assertEquals(1, NezeleniTelefon.dobi(ctx).vnosi.count { it.stevilka == domaca })
        assertEquals(stari.vse["blocked"], stari.vse["preneseno"])
        val zapis = t.prefs("lina_nezeleni").vse.toMap()
        NezeleniTelefon.prenesiStare(ctx)
        assertEquals(zapis, t.prefs("lina_nezeleni").vse.toMap(), "drugic se ne zgodi nic")
    }

    @Test fun `vrnitev na 0 2 63 obdrzi stari seznam, ponovna nadgradnja doda samo nove stevilke`() {
        stare("4300000010", "38640000181")
        spremeni { it.blokiraj(avstrijec, false, zdaj) }
        assertEquals("4300000010\n38640000181", stari.getString("blocked", null), "0.2.63 svoj seznam najde")
        stare("4300000010", "38640000181", "4300000099") // 0.2.63 se je naucila nove
        NezeleniTelefon.prenesiStare(ctx)
        assertEquals(setOf(domaca, "+4300000099"), blokirane())
        spremeni { it.blokiraj("+4300000099", false, zdaj) }
        assertEquals(setOf(domaca), blokirane())
    }

    @Test fun `po odblokadi in uskladitvi z racunalnikom se stevilka ne vrne`() {
        stare("4300000010")
        spremeni { it.blokiraj(avstrijec, false, zdaj) }
        assertTrue(NezeleniTelefon.izmenjava(ctx).contains("""{"s":"$avstrijec","b":false,"cas":$zdaj}"""))
        // racunalnik ima se starejso uporabnikovo blokado iste stevilke
        NezeleniTelefon.sprejmi(ctx, """{"stevilke":[{"s":"$avstrijec","b":true,"cas":${zdaj - 1000}}]}""")
        assertEquals(emptySet(), blokirane())
    }

    @Test fun `stik, ki ga je Lina nekoc blokirala, zvoni, uporabnikova blokada velja tudi zanj`() {
        stare("4300000010")
        assertNull(odloci(avstrijec, stik = true))
        assertNull(odloci(avstrijec, stik = null), "brez dovoljenja za imenik ne vemo, ali je stik")
        t.napakaImenika = true
        assertNull(odloci(avstrijec, stik = false), "napaka branja imenika")
        t.napakaImenika = false
        assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(avstrijec, stik = false))
        assertTrue(t.zImenikom(true) { NezeleniTelefon.izvzeta(ctx, avstrijec) })
        assertFalse(t.zImenikom(false) { NezeleniTelefon.izvzeta(ctx, avstrijec) })
        spremeni { it.blokiraj(avstrijec, true, zdaj) }
        for (stik in listOf(true, false, null)) assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(avstrijec, stik), "rocna blokada velja vedno, $stik")
    }

    @Test fun `povratni klic iz centra v tujini zvoni se 8 minut in 23 ur po klicu v sili`() {
        tujina()
        assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec))
        for (minut in listOf(8L, 23 * 60L)) {
            klicVSiliPred(minut * 60_000)
            assertNull(odloci(avstrijec), "$minut min po klicu v sili")
        }
        klicVSiliPred(25 * 3_600_000L)
        assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec))
    }

    /** Lastnik 22. 12. 2026: rocna blokada velja vedno. Vse drugo takrat zvoni, ker lahko center klice z neznane, tuje ali skrite stevilke. */
    @Test fun `v 24 urah po klicu v sili je zavrnjena samo stevilka, ki jo je blokiral uporabnik`() {
        val rocna = "+38640000182"
        tujina()
        spremeni { it.blokirajSamodejno(listOf(domaca), 1).blokiraj(rocna, true, zdaj) }
        for (minut in listOf(1L, 8L, 23 * 60L)) {
            klicVSiliPred(minut * 60_000)
            for (stik in listOf(true, false, null)) for (s in listOf(rocna, "040 000 182")) assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(s, stik), "$minut min, $s, stik=$stik")
            for (s in listOf(domaca, avstrijec, "+38640000183", "")) assertNull(odloci(s), "$minut min, »$s«")
            for (oznaka in listOf(Call.Details.PROPERTY_NETWORK_IDENTIFIED_EMERGENCY_CALL, Call.Details.PROPERTY_EMERGENCY_CALLBACK_MODE))
                assertNull(odloci(rocna, d = podrobnosti(oznaka)), "$minut min, klic centra")
            t.vSili = setOf(rocna)
            assertNull(odloci(rocna), "$minut min, stevilka v sili po podatkih omrezja")
            t.vSili = emptySet()
        }
        klicVSiliPred(25 * 3_600_000L)
        assertEquals(listOf(RazlogZavrnitve.BLOKIRANA, RazlogZavrnitve.TUJINA), listOf(domaca, avstrijec).map { odloci(it) }, "25 ur")
    }

    @Test fun `klic z oznako omrezja in stevilka v sili nista nikoli zavrnjena`() {
        tujina()
        spremeni { it.blokiraj(domaca, true, zdaj) }
        for (oznaka in listOf(Call.Details.PROPERTY_NETWORK_IDENTIFIED_EMERGENCY_CALL, Call.Details.PROPERTY_EMERGENCY_CALLBACK_MODE))
            for (s in listOf(avstrijec, domaca)) assertNull(odloci(s, d = podrobnosti(oznaka)), "$oznaka $s")
        assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec, d = podrobnosti(Call.Details.PROPERTY_HIGH_DEF_AUDIO)))
        t.vSili = setOf(avstrijec)
        assertNull(odloci(avstrijec))
    }

    @Test fun `ce telefon ne pove, ali je stevilka v sili, klic zvoni`() {
        spremeni { it.blokiraj(domaca, true, zdaj) }
        assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(domaca))
        t.napakaTelefonije = true
        assertNull(odloci(domaca))
    }

    /** Telefon stevilke z Lininega seznama (113) nima vedno med stevilkami v sili. */
    @Test fun `stevilka z Lininega seznama v sili ni zavrnjena, tudi ce jo je uporabnik blokiral in telefon ne pove, da je v sili`() {
        for (napaka in listOf(true, false)) for (s in listOf("112", "113", "+386113")) {
            t.napakaTelefonije = napaka
            spremeni { it.blokiraj(s, true, zdaj) }
            assertNull(odloci(s), "$s, telefon ne odgovori: $napaka")
            assertTrue(KlicVSili.morda(ctx, s, podrobnosti()), "$s, telefon ne odgovori: $napaka (zaseden znak, prevare)")
        }
    }

    @Test fun `klic v sili iz Line odpre okno za povratni klic, navaden klic ne`() {
        t.vSili = setOf("140")
        KlicVSili.obKlicanju(ctx, domaca)
        assertNull(KlicVSili.zadnji(ctx))
        tujina()
        for (s in listOf("112", "140")) { // 140: gorska resilna sluzba v Avstriji, pozna jo samo omrezje
            t.prefs(EmergencyLock.PREFS).edit().clear().commit()
            assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec))
            KlicVSili.obKlicanju(ctx, s)
            assertNull(odloci(avstrijec), s)
        }
    }

    // --- v tujini telefon ne zavrne stevilk drzave, v kateri je (lastnik 22. 12. 2026) ---

    private fun samodejno(stevilka: String) = spremeni { NezeleniKlici(tujina = it.tujina).blokirajSamodejno(listOf(stevilka), 1) }
    private fun izvzeta(stevilka: String) = t.zImenikom(false) { NezeleniTelefon.izvzeta(ctx, stevilka) }

    @Test fun `v tujini zvoni stevilka tiste drzave, druga tuja ne, cez mejo velja nova drzava, doma se nic ne spremeni`() {
        tujina()
        fun zavrnjeni() = listOf(avstrijec, nemec).filter { odloci(it) == RazlogZavrnitve.TUJINA }
        assertEquals(listOf(avstrijec, nemec), zavrnjeni(), "doma")
        t.omrezja = listOf("at")
        assertEquals(listOf(nemec), zavrnjeni(), "v Avstriji")
        assertNull(odloci("0043 00000010"))
        t.omrezja = listOf("de")
        assertEquals(listOf(avstrijec), zavrnjeni(), "v Nemciji")
        t.omrezja = listOf("si")
        assertEquals(listOf(avstrijec, nemec), zavrnjeni(), "spet doma")
    }

    @Test fun `dve kartici SIM - velja katero koli omrezje, Android 10 pozna samo privzeto`() {
        tujina()
        for (o in listOf(listOf("si", "at"), listOf("at", "si"), listOf("", "at"), listOf("at", ""))) {
            t.omrezja = o
            assertNull(odloci(avstrijec), "$o")
            assertEquals(RazlogZavrnitve.TUJINA, odloci(nemec), "$o")
        }
        t.android10 = true
        t.omrezja = listOf("de", "at") // zadnje znano je bilo Avstrija
        assertNull(odloci(nemec))
        assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec))
    }

    @Test fun `brez omrezja velja zadnje znano v 24 urah, sicer nobeno`() {
        tujina()
        fun zadnjePred(ure: Long) = t.prefs("lina_kraj").edit().putLong("cas", System.currentTimeMillis() - ure * 3_600_000).commit()
        for (brez in listOf(emptyList(), listOf(""), listOf("", " "), listOf("001"))) { // tudi oznaka, ki ni drzava
            t.prefs("lina_kraj").edit().clear().commit()
            t.omrezja = brez
            assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec), "omrezje se ni bilo znano")
            t.omrezja = listOf("at")
            assertNull(odloci(avstrijec))
            t.omrezja = brez // letalski nacin, menjava omrezja ob meji
            for (ure in listOf(0L, 23L)) {
                zadnjePred(ure)
                assertNull(odloci(avstrijec), "$ure h")
                assertEquals(RazlogZavrnitve.TUJINA, odloci(nemec), "$ure h")
            }
            zadnjePred(25)
            assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec), "25 h")
            t.omrezja = listOf("si")
            assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec))
            t.omrezja = brez
            assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec), "zadnje znano je bilo doma")
        }
    }

    @Test fun `v drzavi, ki je ni v tabeli klicnih kod, ni zavrnjena nobena tuja stevilka`() {
        tujina()
        t.omrezja = listOf("th")
        for (s in listOf("+66000000010", avstrijec, nemec)) assertNull(odloci(s), s)
    }

    @Test fun `rocna blokada velja tudi v tisti drzavi, Linina prepoznava ne`() {
        t.omrezja = listOf("at")
        spremeni { it.blokiraj(avstrijec, true, zdaj) }
        assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(avstrijec))
        for (s in listOf(avstrijec, "+43140")) { // tudi kratka stevilka resevalcev, ki je sicer videti ponarejena
            samodejno(s)
            assertNull(odloci(s), s)
            assertTrue(izvzeta(s), s)
        }
        samodejno(nemec)
        assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(nemec))
        assertFalse(izvzeta(nemec))
        t.omrezja = listOf("si")
        samodejno(avstrijec)
        assertEquals(RazlogZavrnitve.BLOKIRANA, odloci(avstrijec), "doma")
        assertFalse(izvzeta(avstrijec) || izvzeta(domaca), "doma")
    }

    @Test fun `neznan imenik in napaka nikoli ne zavrnejo tujega klica`() {
        tujina()
        assertNull(odloci(avstrijec, stik = null))
        assertNull(odloci(avstrijec, stik = true))
        assertEquals(RazlogZavrnitve.TUJINA, odloci(avstrijec, stik = false))
        t.napakaImenika = true
        assertNull(odloci(avstrijec, stik = false), "napaka imenika")
    }

    @Test fun `racunalniku pove, ali telefon klice res presoja`() {
        fun dejaven(stik: Boolean? = false) = t.zImenikom(stik) { NezeleniTelefon.izmenjava(ctx) }.let {
            assertTrue(it.endsWith(""","dejaven":true}""") || it.endsWith(""","dejaven":false}"""), it)
            it.endsWith("true}")
        }
        val klicalnik = setOf(RoleManager.ROLE_DIALER)
        assertFalse(dejaven(), "brez vloge")
        t.vloge = klicalnik
        assertTrue(dejaven(), "privzeta aplikacija za klice")
        t.vloge = setOf(RoleManager.ROLE_CALL_SCREENING)
        assertTrue(dejaven(), "samo vloga presejanja")
        t.vloge = emptySet()
        assertFalse(dejaven(), "uporabnik je vlogo odvzel: velja ze naslednja izmenjava")
        t.vloge = klicalnik
        assertTrue(dejaven(stik = null), "brez zavracanja tujine imenik ni potreben")
        tujina()
        assertFalse(dejaven(stik = null), "tujina brez imenika: tak klic zvoni")
        assertTrue(dejaven())
    }
}
