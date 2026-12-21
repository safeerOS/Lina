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

    @Test fun `klic v sili, neznan imenik in napaka nikoli ne zavrnejo klica`() {
        val o = koda("telecom/NezeleniTelefon.kt").substringAfter("fun odlocitev(").substringBefore("fun zapisi(")
        for (x in listOf("povratniVSili", "isEmergencyNumber(", "inEmergencyCooldown(")) assertTrue(x, o.contains(x))
        assertTrue("brez dovoljenja za imenik tujina ni zavrnjena", o.contains(".jeStik(stevilka) != false"))
        assertTrue(o.contains("getOrNull()"))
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
        assertTrue(s.contains("nezeleni = { NezeleniTelefon.dobi(context).izmenjava() }") && s.contains("prejetiNezeleni = { NezeleniTelefon.sprejmi(context, it) }"))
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
        assertTrue(d.contains("OdprtaVprasanjaPogled(") && d.contains("odprtaVprasanja.osvezi()"))
        assertTrue(koda("asistent/OdprtaVprasanjaPogled.kt").contains("VprasanjeRacunalnikaActivity::class.java"))
    }

    @Test fun `besedila so enkrat v vseh jezikih`() {
        val kljuci = Regex("name=\"((?:unwanted|call_rejected)_\\w+|pcq_open_fmt)\"").findAll(vir("res/values/strings.xml")).map { it.groupValues[1] }.toList()
        assertTrue(kljuci.size >= 14)
        for (j in listOf("", "-sl", "-de", "-es", "-fr", "-it")) {
            val x = vir("res/values$j/strings.xml")
            for (k in kljuci) assertEquals("values$j $k", 1, x.split("name=\"$k\"").size - 1)
        }
    }
}
