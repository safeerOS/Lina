package si.safeer.lina

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Zunanji pregled 867517b9 (5, 6, 8, 10, opomba 2, 11): preizkus bere vir, kot ZunanjiNamenVarnostTest (v naboru ni Robolectrica). */
class Pregled867517b9VirTest {
    private fun vir(pot: String): String = File("src/main/$pot").readText()
    private val jeziki = listOf("", "-sl", "-de", "-es", "-fr", "-it")

    @Test fun `5 - PKCE preverjalnik in state nista v navadnem SharedPreferences`() {
        val s = vir("kotlin/si/safeer/lina/asistent/SamostojniAndroid.kt")
        val razred = s.substringAfter("class GoogleShramba(").substringBefore("/** Orodja s kljucem")
        assertFalse(razred.contains("putString(\"google_preverjalnik\""))
        assertFalse(razred.contains("putString(\"google_stanje\""))
        assertTrue("zapis s commit()", razred.contains("shraniTrajno"))
        // potekel zacetek se pobrise
        assertTrue(razred.substringAfter("fun preberiZacetek(").substringBefore("fun pozabiZacetek").contains("pozabiZacetek()"))
    }

    @Test fun `6 - zaslon kljucev se odpre sele po uspesni preverbi state`() {
        val d = vir("kotlin/si/safeer/lina/DialerActivity.kt")
        var i = d.indexOf("GoogleOAuth.SHEMA")
        var n = 0
        while (i >= 0) {
            val blok = d.substring(i, d.indexOf("}", i))
            assertTrue(blok, blok.contains("if (samostojniPogled.obdelajPovezavo(intent.data.toString())) odpriNastavitveKljucev()"))
            n++
            i = d.indexOf("GoogleOAuth.SHEMA", i + 1)
        }
        assertEquals(2, n)
        assertTrue(vir("AndroidManifest.xml").contains("android:path=\"/oauth2redirect\""))
    }

    @Test fun `8 - tipka slusalk porabi samo HEADSETHOOK, privzeto vklopljeno, pocisti ob prekinitvi`() {
        val t = vir("kotlin/si/safeer/lina/telecom/TipkaSlusalkStoritev.kt")
        for (k in listOf("KEYCODE_MEDIA_PLAY_PAUSE", "KEYCODE_MEDIA_PLAY,", "KEYCODE_MEDIA_PAUSE")) assertFalse(k, t.contains(k))
        assertTrue("brez stikala v vmesniku privzeto vklopljeno", t.contains("p.getBoolean(KLJUC, true)"))
        assertTrue(t.contains("override fun onInterrupt() { porabljeni.clear() }"))
    }

    @Test fun `10 - vrstica zdravja je cilj vsaj 48 dp z dejanjem za bralnik zaslona v vseh jezikih`() {
        val l = vir("res/layout/activity_dialer.xml")
        val vrstica = l.substringAfter("android:id=\"@+id/connectionRow\"").substringBefore("<View")
        assertTrue(vrstica, vrstica.contains("android:minHeight=\"48dp\""))
        val d = vir("kotlin/si/safeer/lina/DialerActivity.kt")
        assertTrue(d.contains("vrsticaZdravja.setOnClickListener"))
        assertFalse(d.contains("connectionText.setOnClickListener"))
        for (j in jeziki) assertTrue(j, vir("res/values$j/strings.xml").contains("name=\"health_row_fix_action\""))
    }

    @Test fun `opomba 2 - prijava Google pove, da je zeton za projekt in se lahko uskladi`() {
        val kljucne = mapOf("" to "paired devices", "-sl" to "seznanjenimi napravami", "-de" to "gekoppelten", "-es" to "vinculados",
            "-fr" to "associés", "-it" to "associati")
        for ((j, beseda) in kljucne) {
            val v = vir("res/values$j/strings.xml").substringAfter("name=\"local_google_info\">").substringBefore("</string>")
            assertTrue("$j: $v", v.contains(beseda))
        }
    }

    @Test fun `11 - razlicica enaka racunalniski lupini in versionCode iz nje`() {
        val g = File("build.gradle.kts").readText()
        val lupina = Regex("\"version\": \"(\\d+\\.\\d+\\.\\d+)\"").find(File("../../../lupina/package.json").readText())!!.groupValues[1]
        assertTrue(g, g.contains("versionName = \"$lupina\""))
        val (_, manjsa, popravek) = lupina.split(".").map { it.toInt() }
        assertTrue((Regex("versionCode = (\\d+)").find(g)!!.groupValues[1].toInt()) == manjsa * 100 + popravek)
    }
}
