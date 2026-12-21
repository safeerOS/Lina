package si.safeer.lina

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Vprasanja z racunalnika, nocni nacin in izmenjava po vrnitvi omrezja: ozicenje v Androidu (preizkus bere vir, v naboru ni Robolectrica). */
class VprasanjaRacunalnikaVirTest {
    private fun vir(pot: String): String = File("src/main/$pot").readText()
    private fun koda(ime: String) = vir("kotlin/si/safeer/lina/$ime")

    @Test fun oknoNiIzvozenoInNiVidnoNaZaklenjenemZaslonu() {
        val a = vir("AndroidManifest.xml").substringAfter("android:name=\".asistent.VprasanjeRacunalnikaActivity\"").substringBefore("/>")
        assertTrue(a, a.contains("android:exported=\"false\"") && a.contains("android:taskAffinity=\"\"") && a.contains("android:excludeFromRecents=\"true\""))
        assertFalse(a, a.contains("showWhenLocked"))
    }

    @Test fun obvestiloSamoOdpreOknoInNeNosiVsebine() {
        val o = koda("asistent/VprasanjaRacunalnika.kt").substringAfter("private fun obvesti(").substringBefore("/** Odgovor na prikazano")
        assertFalse("brez gumbov na obvestilu", o.contains("addAction") || o.contains("getBroadcast") || o.contains("getService("))
        for (polje in listOf("v.predogled", "v.orodje", "v.nevarno")) assertFalse(polje, o.contains(polje))
        assertTrue(o.contains("VISIBILITY_PRIVATE") && o.contains("setOnlyAlertOnce(true)") && o.contains("setTimeoutAfter("))
        assertTrue(o.contains("VprasanjeRacunalnikaActivity::class.java"))
    }

    @Test fun oknoPonudiGumbaPoPravilihInPreveriOdklenjenost() {
        val a = koda("asistent/VprasanjeRacunalnikaActivity.kt")
        assertTrue(a.contains("if (v.smeDovoliti) gradnja.setPositiveButton("))
        assertTrue(a.contains("if (v.smeZavrniti) gradnja.setNegativeButton("))
        assertTrue(a.contains("ZAMIK_GUMBA_MS") && a.contains(".pokaziVarno()"))
        assertTrue("odklenjenost ob kliku", a.substringAfter("private fun odgovori(").trimStart().substringBefore("val app").contains("if (!odklenjena())"))
    }

    @Test fun vprasanjeJeVezanoNaRacunalnikInPoteklegaNeOdda() {
        val o = koda("asistent/VprasanjaRacunalnika.kt")
        assertTrue(o.contains("private fun kljuc(odtis: String, id: String) = \"\$odtis|\$id\""))
        assertFalse("mapa samo po id-ju", o.contains("odprta[v.id]") || o.contains("putExtra(EXTRA_ID, v.id)") || o.contains("umakni(app, id)"))
        val p = o.substringAfter("private fun poizvedi(")
        assertTrue("obvestilo odstranjenega racunalnika", p.indexOf("obvescena += prikazana(app)") in 0 until p.indexOf("racunalniki.isEmpty()"))
        assertTrue("poteklo se ne javlja znova", o.contains("caka.filterNot { VprasanjaLine.jePoteklo(it, zdaj) }"))
        assertTrue("spomin je omejen", o.contains("if (svoje.size > NAJVEC_SVOJIH) svoje.remove(svoje.first())"))
        val a = koda("asistent/VprasanjeRacunalnikaActivity.kt").substringAfter("private fun odgovori(")
        assertTrue(a.indexOf("jePoteklo(") in 0 until a.indexOf("VprasanjaRacunalnika.odgovori("))
    }

    @Test fun svojaOdobritevUmakneVprasanjeRacunalnika() {
        assertTrue(koda("asistent/AsistentKontroler.kt").substringAfter("is DogodekLine.Odobritev -> {").substringBefore("odprta = d").contains("VprasanjaRacunalnika.svojaOdobritev(context, d.zahtevaId)"))
    }

    @Test fun brezSeznanitveNiOmrezja() {
        val p = koda("asistent/VprasanjaRacunalnika.kt").substringAfter("private fun poizvedi(")
        assertTrue(p.indexOf("racunalniki.isEmpty()") in 0 until p.indexOf("NapravaKljuc.id()"))
        assertTrue(p.indexOf("racunalniki.isEmpty()") < p.indexOf("PovezavaLine.ustvari("))
        assertTrue(koda("transport/GatewayConnectionService.kt").contains("VprasanjaRacunalnika.zazeni(applicationContext)"))
    }

    @Test fun casovnikInOdlocitevUporabitaIstiCasZvonjenja() {
        val s = koda("telecom/GatewayInCallService.kt")
        assertEquals(2, Regex("casZvonjenjaMs\\(minutaDneva\\(\\)\\)").findAll(s).count())
        assertFalse(s.contains("ringTimeoutSec"))
    }

    @Test fun vrnitevOmrezjaSproziIzmenjavo() {
        val o = koda("transport/GatewayRuntime.kt").substringAfter("override fun onAvailable(").substringBefore("override fun onLost(")
        assertTrue(o.contains("SinhronizacijaZLino.poVrnitviOmrezja(context)"))
        val p = koda("asistent/SinhronizacijaZLino.kt").substringAfter("fun poVrnitviOmrezja(").substringBefore("internal fun zamikPoOmrezju")
        assertTrue("dva dogodka zapored sta ena izmenjava", p.indexOf("removeCallbacks") in 0 until p.indexOf("postDelayed"))
        assertTrue(p.contains("zazeni(app)"))
    }
}
