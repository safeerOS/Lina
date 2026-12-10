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

    @Test fun seznanitevIzZunanjegaNamenaOpozori() {
        val v = vir("kotlin/si/safeer/lina/DialerActivity.kt")
        assertTrue(v.contains("confirmAndPair(inv, zunanja = true)"))
        assertTrue(v.contains("R.string.pair_external"))
        for (jezik in listOf("", "-sl", "-de", "-es", "-fr", "-it")) {
            assertTrue(jezik, vir("res/values$jezik/strings.xml").contains("name=\"pair_external\""))
        }
    }

    @Test fun zacetekPrijaveGoogleSePozabiSeleKoSeStanjeUjema() {
        val v = vir("kotlin/si/safeer/lina/asistent/NastavitveKljuciPogled.kt")
        val zavrnitev = v.indexOf("if (zacetek == null || koda == null)")
        val pozaba = v.indexOf("googleShramba.pozabiZacetek()")
        assertTrue(zavrnitev >= 0 && pozaba > zavrnitev)
        val s = vir("kotlin/si/safeer/lina/asistent/SamostojniAndroid.kt")
        val beri = s.substringAfter("fun preberiZacetek(").substringBefore("fun pozabiZacetek")
        assertEquals(false, beri.contains("remove("))
    }
}
