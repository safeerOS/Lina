package si.safeer.lina.telecom

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Zavrnitev blokiranih in tujih stevilk pred dvigom, nastavitve in budilka vprasanj: ozicenje v Androidu (preizkus bere vir, v naboru ni Robolectrica). */
class NezeleniKliciVirTest {
    private fun vir(pot: String) = File("src/main/$pot").readText()
    private fun koda(ime: String) = vir("kotlin/si/safeer/lina/$ime")

    @Test fun `filter klicev je pred zvonjenjem, brez novega dovoljenja ali vloge`() {
        val m = vir("AndroidManifest.xml")
        val s = m.substringAfter("android:name=\".telecom.FilterKlicevStoritev\"").substringBefore("</service>")
        assertTrue(s.contains("android.permission.BIND_SCREENING_SERVICE") && s.contains("android.telecom.CallScreeningService"))
        val k = koda("telecom/FilterKlicevStoritev.kt")
        assertTrue(k.contains(".setDisallowCall(true)") && k.contains(".setRejectCall(true)"))
        assertFalse("nikoli dvigni", k.contains("answer(") || k.contains("disconnect("))
        assertTrue("dovoljen klic dobi odgovor takoj", k.contains("CallResponse.Builder().build()"))
        assertFalse(m.contains("ROLE_CALL_SCREENING"))
    }

    @Test fun `druga plast zavrne zvoneci klic pred prevaro, zasedenostjo in prevzemom`() {
        val k = koda("telecom/GatewayInCallService.kt")
        val u = k.substringAfter("private fun onCallUpdated(").substringBefore("private fun onRingTimeout(")
        assertTrue(u.indexOf("rejectIfNezelen(") in 0 until u.indexOf("rejectIfScam("))
        assertTrue(u.indexOf("rejectIfNezelen(") < u.indexOf("armRingTimer("))
        assertTrue("stevilka, ki pride pozneje", k.substringAfter("override fun onDetailsChanged(").substringBefore("override fun onCallRemoved(").contains("rejectIfNezelen("))
        val r = k.substringAfter("private fun rejectIfNezelen(").substringBefore("private fun rejectIfScam(")
        assertTrue("samo med zvonjenjem", r.contains("phaseOf(call) != TakeoverPhase.RINGING"))
        assertTrue("oznaka pred zavrnitvijo", r.indexOf("markManual(callId)") in 0 until r.indexOf("call.reject("))
        assertTrue("zapis samo po uspeli zavrnitvi", r.indexOf("isFailure") in 0 until r.indexOf("NezeleniTelefon.zapisi("))
    }

    /** Odlocitev sama je v NezeleniTelefonTest; tu, da mimo nje ne zavrne nobena pot. */
    @Test fun `vsaka zavrnitev in samodejna blokada najprej preveri klic v sili`() {
        val k = koda("telecom/GatewayInCallService.kt")
        for ((od, do_) in listOf("private fun learnWangiri(" to "private fun rejectIfNezelen(", "private fun rejectIfScam(" to "private val lineRecheck", "private fun rejectIfLinaBusy(" to "private fun rejectRingingOthers("))
            assertTrue(od, k.substringAfter(od).substringBefore(do_).contains("KlicVSili.morda("))
        assertEquals("zavrnitvi sta samo dve: neželen klic in zaseden znak", 2, Regex("\\.reject\\(").findAll(k).count())
        assertTrue("oznacen klic odpre okno, tudi ce klica v sili Lina ni vodila", k.substringAfter("EmergencyNote.record(").substringBefore("KlicVSili.zapisi(").contains("|| KlicVSili.jeOznacen("))
        val p = koda("telecom/CallCommandController.kt").substringAfter("private fun place(")
        assertTrue("zapis pred klicem", p.indexOf("KlicVSili.obKlicanju(") in 0 until p.indexOf("placeCall("))
        assertTrue(koda("DialerActivity.kt").substringAfter("private fun odpriSistemskiKlicalnik(").substringBefore("startActivity(").contains("KlicVSili.obKlicanju("))
    }

    @Test fun `prevare gredo v skupni seznam, svojega skritega ni vec`() {
        val k = koda("telecom/GatewayInCallService.kt")
        assertFalse(k.contains("getSharedPreferences(\"lina_scam\"") || k.contains("blockedNumbers"))
        val w = k.substringAfter("private fun learnWangiri(").substringBefore("private fun rejectIfNezelen(")
        assertTrue("rocna zavrnitev ni kratko zvonjenje", w.contains("LinaCallGate.isManual(callId)") && w.contains("DisconnectCause.REJECTED"))
        assertTrue(w.contains("NezeleniTelefon.izvzeta(") && w.contains("NezeleniTelefon.zapomni("))
        val s = k.substringAfter("private fun rejectIfScam(").substringBefore("private val lineRecheck")
        assertTrue(s.contains("NezeleniTelefon.izvzeta(") && s.contains("NezeleniTelefon.zapomni(this, prevare)") && s.contains("zavrniNezelen("))
        assertTrue("nadgradnja ob zagonu", koda("GatewayApplication.kt").contains("NezeleniTelefon.prenesiStare(this)"))
        assertTrue("zadnje znano omrezje tudi brez klicev in brez racunalnika", koda("transport/GatewayRuntime.kt").substringAfter("fun initialize(").substringBefore("fun checkLokalniPrehod(").contains("KrajTelefona.drzave(context)"))
        assertTrue("oznaka v seznamu", koda("asistent/NezeleniKliciPogled.kt").contains("R.string.unwanted_auto"))
        assertTrue("odblokada iz seznama klicev tudi za nepravilno stevilko", koda("asistent/PovzetekKlicevPogled.kt").contains("if (blokirana || FilterKlicev.jeBlokirljiva(z.stevilka))"))
    }

    @Test fun `zavrnjen klic se zapise z razlogom, ne prizge znacke in je viden v seznamu`() {
        assertTrue(koda("telecom/NezeleniTelefon.kt").contains("zavrnjen = razlog.oznaka"))
        assertTrue(koda("asistent/PreverjeniKliciTelefon.kt").contains("if (z.zavrnjen.isNotEmpty()) return true"))
        val p = koda("asistent/PovzetekKlicevPogled.kt")
        assertTrue(p.contains("zapisi.filter(::jeKlicZapis)") && p.contains("NezeleniTelefon.besediloRazloga("))
        assertTrue(p.contains("R.string.unwanted_block") && p.contains("R.string.unwanted_unblock"))
    }

    @Test fun `seznam gre skozi obstojeco izmenjavo`() {
        val s = koda("asistent/SinhronizacijaZLino.kt")
        assertTrue(s.contains("nezeleni = { NezeleniTelefon.izmenjava(context) }") && s.contains("prejetiNezeleni = { NezeleniTelefon.sprejmi(context, it) }"))
    }

    @Test fun `stikalo tujine je privzeto izklopljeno in v nastavitvah klicev`() {
        assertTrue(koda("asistent/NastavitveMeni.kt").contains("NezeleniKliciPogled(a, plosca)"))
        val p = koda("asistent/NezeleniKliciPogled.kt")
        for (x in listOf("nastaviTujino(", "drzaveZaIzbiro(", "R.string.unwanted_contacts", "minimumHeight = dp(48)")) assertTrue(x, p.contains(x))
    }

    @Test fun `budilka vprasanj ne rabi natancnega alarma, tece samo ob delu in se preklice`() {
        val v = koda("asistent/VprasanjaRacunalnika.kt")
        assertTrue(v.contains(".setAndAllowWhileIdle("))
        assertFalse(v.contains("setExact"))
        assertTrue(v.substringAfter("fun ustavi(").substringBefore("private fun razporedi(").contains("budilka(context, null)"))
        assertTrue(v.contains("VprasanjaLine.budilkaMs("))
        val p = v.substringAfter("class VprasanjaPrejemnik")
        assertTrue(p.contains("goAsync()") && p.contains(".finish()"))
        val m = vir("AndroidManifest.xml").substringAfter("android:name=\".asistent.VprasanjaPrejemnik\"").substringBefore("/>")
        assertTrue(m.contains("android:exported=\"false\""))
    }

    @Test fun `odprta vprasanja so v aplikaciji tudi po zavrzenem obvestilu in brez dovoljenja za obvestila`() {
        val v = koda("asistent/VprasanjaRacunalnika.kt")
        assertTrue(v.contains("fun vsaOdprta()"))
        assertTrue(v.substringAfter("fun osvezi(").substringBefore("fun svojaOdobritev(").contains("poizvedi(app, vAplikaciji = true)"))
        val d = koda("DialerActivity.kt")
        assertTrue("pod zgornjo vrstico, v vsakem zavihku", d.contains("OdprtaVprasanjaPogled(this, findViewById(R.id.vsebina), {") && d.contains("odprtaVprasanja.osvezi()"))
        assertTrue("tudi odobritev lastne naloge", d.contains("::asistent.isInitialized && asistent.odprta != null }"))
        assertTrue("sproti", d.substringAfter("private val ticker").substringBefore("override fun onCreate(").contains("odprtaVprasanja.pokazi()"))
        assertTrue(koda("asistent/OdprtaVprasanjaPogled.kt").contains("VprasanjeRacunalnikaActivity::class.java"))
    }

    @Test fun `besedila so enkrat v vseh jezikih`() {
        val kljuci = Regex("name=\"((?:unwanted|call_rejected)_\\w+|pcq_open_fmt|pcq_not_recorded|pcq_sent_unknown|local_task_predolga|call_not_taken_other_app|call_not_taken_emergency|chat_attach_not_text)\"").findAll(vir("res/values/strings.xml")).map { it.groupValues[1] }.toList()
        assertTrue(kljuci.size >= 19 && kljuci.containsAll(listOf("unwanted_auto", "pcq_not_recorded", "pcq_sent_unknown", "local_task_predolga", "call_not_taken_other_app", "call_not_taken_emergency", "chat_attach_not_text")))
        for (j in listOf("", "-sl", "-de", "-es", "-fr", "-it")) {
            val x = vir("res/values$j/strings.xml")
            for (k in kljuci) assertEquals("values$j $k", 1, x.split("name=\"$k\"").size - 1)
        }
    }

    /** Lastnik 23. 12. 2026: tuji Wi-Fi je za uporabnika tveganje, zato Lina ne sme svetovati »kateremu koli omrezju«. */
    @Test fun `nasvet za Wi-Fi ne vabi v tuje omrezje`() {
        for ((j, ne, mora) in listOf(
            Triple("", "any network", "not a public network"), Triple("-sl", "kateremu koli", "ne javnega ali tujega"),
            Triple("-de", "beliebigen", "kein öffentliches"), Triple("-es", "cualquier red", "no una red pública"),
            Triple("-fr", "importe quel", "pas un réseau public"), Triple("-it", "rete qualsiasi", "non una rete pubblica"),
        )) {
            val x = vir("res/values$j/strings.xml").substringAfter("name=\"wifi_body\">").substringBefore("</string>")
            assertFalse("values$j: $x", x.contains(ne))
            assertTrue("values$j: $x", x.contains(mora))
        }
    }
}
