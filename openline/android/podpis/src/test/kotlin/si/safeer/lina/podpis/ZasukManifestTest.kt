package si.safeer.lina.podpis

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Zasuk zaslona (lezece <-> pokoncno) ne sme uniciti in znova zgraditi glavnih aktivnosti (brez crnega zaslona).
 * Preverja, da AndroidManifest.xml nastavi configChanges za zasuk in velikost zaslona ter NE potlaci uiMode.
 */
class ZasukManifestTest {
    private fun preberiManifest(): Map<String, String> {
        val kandidati = listOf(
            File("../app/src/main/AndroidManifest.xml"),
            File("app/src/main/AndroidManifest.xml"),
            File("openline/android/app/src/main/AndroidManifest.xml"),
        )
        val dat = kandidati.firstOrNull { it.isFile }
            ?: error("AndroidManifest.xml ni najden (delovna mapa: ${File(".").absolutePath})")
        val doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(dat)
        val aktivnosti = doc.getElementsByTagName("activity")
        val out = mutableMapOf<String, String>()
        for (i in 0 until aktivnosti.length) {
            val el = aktivnosti.item(i) as org.w3c.dom.Element
            val ime = el.getAttribute("android:name")
            val cfg = el.getAttribute("android:configChanges")
            out[ime] = cfg
        }
        return out
    }

    @Test
    fun glavneAktivnostiObvladajoZasukBrezPonovneGradnje() {
        val aktivnosti = preberiManifest()
        val obvezne = listOf(".DialerActivity", ".InCallActivity", ".asistent.ProsojnaPlastActivity")
        val zahtevaneZastavice = listOf("orientation", "screenSize", "screenLayout", "smallestScreenSize")
        for (ime in obvezne) {
            val cfg = aktivnosti[ime] ?: error("Aktivnost $ime manjka v AndroidManifest.xml")
            val deli = cfg.split("|").map { it.trim() }.toSet()
            for (z in zahtevaneZastavice) {
                assertTrue(z in deli, "Aktivnost $ime mora v configChanges vsebovati '$z' (ima: '$cfg')")
            }
            assertFalse("uiMode" in deli, "Aktivnost $ime ne sme potlaciti uiMode (menjava svetle/temne teme)")
        }
    }
}
