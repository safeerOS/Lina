package si.safeer.lina

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Izvozeno aktivnost lahko pozove katerakoli aplikacija. Preizkus bere vir (v naboru ni Robolectrica):
 * seznanitev iz zunanjega namena mora to povedati, tuja povratna povezava OAuth pa ne sme podreti prijave.
 */
class ZunanjiNamenVarnostTest {
    private fun vir(pot: String): String = File("src/main/$pot").readText()

    @Test fun seznanitevIzZunanjegaNamenaSeZavrne() {
        val v = vir("kotlin/si/safeer/lina/DialerActivity.kt")
        val zacetek = v.indexOf("private fun applyPairingIntent")
        val konec = v.indexOf("private fun", zacetek + 1)
        val telo = v.substring(zacetek, konec)
        // Odločitev je v čisti funkciji; zunanje vabilo se zavrne s toastom, ne gre v vrsto oken.
        assertTrue(telo.contains("ZunanjaSeznanitev.razsodi"))
        assertTrue(telo.contains("R.string.pair_external_rejected"))
        assertTrue(!telo.contains("cakajociPar"))
        assertTrue(!telo.contains("dodajOkno"))
        for (jezik in listOf("", "-sl", "-de", "-es", "-fr", "-it")) {
            assertTrue(jezik, vir("res/values$jezik/strings.xml").contains("name=\"pair_external_rejected\""))
        }
    }

    @Test fun prejemnikZagonaNiIzvozen() {
        // BOOT_COMPLETED in MY_PACKAGE_REPLACED sta zaščiteni oddaji sistema in ju dobi tudi
        // neizvožen prejemnik (enako kot OpomnikPrejemnik v istem manifestu); izvožen
        // BootReceiver bi lahko sprožila katerakoli aplikacija.
        val m = vir("AndroidManifest.xml")
        val zacetek = m.indexOf("android:name=\".shell.BootReceiver\"")
        val konec = m.indexOf("</receiver>", zacetek)
        val telo = m.substring(zacetek, konec)
        assertTrue(telo.contains("android:exported=\"false\""))
    }

    @Test fun zacetekPrijaveGoogleSePozabiSeleKoSeStanjeUjema() {
        val v = vir("kotlin/si/safeer/lina/asistent/NastavitveKljuciPogled.kt")
        // pregled 867517b9, 6: tuja povezava (napacen state) se prezre, preden se zacetek pozabi
        val zavrnitev = v.indexOf("if (!GoogleOAuth.jeNasOdgovor(povezava, zacetek.second)) return false")
        val pozaba = v.indexOf("googleShramba.pozabiZacetek()")
        assertTrue(zavrnitev >= 0 && pozaba > zavrnitev)
        val s = vir("kotlin/si/safeer/lina/asistent/SamostojniAndroid.kt")
        val beri = s.substringAfter("fun preberiZacetek(").substringBefore("fun pozabiZacetek")
        assertEquals(false, beri.contains("remove("))
    }
}
