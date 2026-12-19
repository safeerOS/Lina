package si.safeer.lina

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/** ECC pregled 0.2.44 (A1, A2, A5, A6, A7): preizkus bere vir, ker v naboru ni Robolectrica (enako kot ZunanjiNamenVarnostTest). */
class PotrditevDejanjaVarnostTest {
    private fun vir(pot: String): String = File("src/main/$pot").readText()

    private fun aktivnostVManifestu(): String {
        val m = vir("AndroidManifest.xml")
        val zacetek = m.indexOf("android:name=\".asistent.PotrditevDejanjaActivity\"")
        assertTrue(zacetek > 0)
        return m.substring(zacetek, m.indexOf("/>", zacetek))
    }

    /** A1 + A5: lastno opravilo; po odgovoru se vrne ciljna aplikacija (ne Lina), okna ni mogoce podtakniti v tuje opravilo. */
    @Test fun potrditevTeceVLastnemOpravilu() {
        val a = aktivnostVManifestu()
        assertTrue(a, a.contains("android:taskAffinity=\"\""))
        assertTrue(a, a.contains("android:exported=\"false\""))
        assertTrue(a, a.contains("android:excludeFromRecents=\"true\""))
    }

    /** A2: lastnik vidi besedilo, ki ga bo Lina vpisala, ne samo stevila znakov. */
    @Test fun vnosPokazeBesedilo() {
        for (jezik in listOf("", "-sl", "-de", "-es", "-fr", "-it")) {
            val s = vir("res/values$jezik/strings.xml")
            val vrstica = s.lines().first { it.contains("name=\"app_ctrl_act_input\"") }
            assertTrue("$jezik: $vrstica", vrstica.contains("%1\$s") && vrstica.contains("%2\$s") && !vrstica.contains("%1\$d"))
        }
        val k = vir("kotlin/si/safeer/lina/asistent/UpravljanjeAplikacijAndroid.kt")
        assertTrue(k.contains("else OdgovorPotrditve.prikazVnosa(d.besedilo)"))
    }

    // pregled opomb 0.2.45: besedilo vnosa (lahko geslo ali koda) samo v oknu Line, v obvestilu le dolzina (poteg obvestil, poslusalci obvestil)
    @Test fun obvestiloNeKazeBesedilaVnosa() {
        val k = vir("kotlin/si/safeer/lina/asistent/UpravljanjeAplikacijAndroid.kt")
        assertTrue(k.contains("opisDejanja(p, skrijVnos = true)"))
        assertTrue(k.contains("if (skrijVnos) \"•••• (\${d.besedilo.length})\" else"))
        assertTrue(k.contains(".setContentText(zaObvestilo).setStyle(Notification.BigTextStyle().bigText(zaObvestilo))"))
    }

    /** A6: gumb Dovoli se odzove sele po kratkem zamiku (okno se pokaze pod prstom). */
    @Test fun dovoliZZamikom() {
        val a = vir("kotlin/si/safeer/lina/asistent/PotrditevDejanjaActivity.kt")
        assertTrue(a.contains("ZAMIK_GUMBA_MS"))
        assertTrue(a.contains(".pokaziVarno()"))
    }

    /** A7: cakanje na odgovor se vedno pocisti, tudi ce prikaz obvestila vrze izjemo. */
    @Test fun potrditevPocistiVFinally() {
        val k = vir("kotlin/si/safeer/lina/asistent/UpravljanjeAplikacijAndroid.kt")
        val zacetek = k.indexOf("fun potrdi(p: Potrditev)")
        val telo = k.substring(zacetek, k.indexOf("private fun opisDejanja", zacetek))
        assertTrue(telo.contains("} finally {"))
        assertTrue(telo.indexOf("nm?.notify(ID, o)") < telo.indexOf("} finally {"))
    }
}
