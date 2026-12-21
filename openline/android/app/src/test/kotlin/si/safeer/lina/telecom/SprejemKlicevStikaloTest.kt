package si.safeer.lina.telecom

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Stikalo »Sprejem klicev« na telefonu (P-3.3): velja za vse samodejne dvige, lastnikovega dviga ne ustavi. Preizkus vira. */
class SprejemKlicevStikaloTest {
    private fun vir(pot: String) = File("src/main/$pot").readText()
    private fun koda(pot: String) = vir("kotlin/si/safeer/lina/$pot")

    @Test fun `casovnik zvonjenja in ukaz za dvig upostevata stikalo`() {
        assertTrue(koda("telecom/GatewayInCallService.kt").substringAfter("private fun evaluate(")
            .contains("sprejemKlicev = settings.sprejemKlicev"))
        val k = koda("telecom/CallCommandController.kt")
        val ukaz = k.substringAfter("private fun execute(").substringBefore("private fun perform(")
        assertTrue(ukaz.contains("\"calls_disabled\""))
        assertTrue(ukaz.indexOf("\"calls_disabled\"") < ukaz.indexOf("beginAnswer("))
        // perform() izvede tudi lastnikov gumb »Dvigni«: ta dela tudi ob izklopljenem stikalu.
        assertFalse(k.substringAfter("private fun perform(").contains("calls_disabled"))
    }

    @Test fun `stikalo je v nastavitvah klicev in vrstica stanja ga pove pred povezavo z racunalnikom`() {
        val m = koda("asistent/NastavitveMeni.kt").substringAfter("private fun dodajStikaloSprejema(")
        assertTrue(m.contains("R.string.set_call_pickup)"))
        assertTrue(m.contains("saveSprejemKlicev(vklop)"))
        val v = koda("DialerActivity.kt").substringAfter("private fun renderConnection(s: StanjeVrstice)")
        val izklop = v.indexOf("!s.sprejemKlicev -> R.color.line to getString(R.string.call_pickup_off)")
        assertTrue(izklop >= 0)
        assertTrue(izklop < v.indexOf("s.pcConnected ->"))
    }

    @Test fun `stalno obvestilo ob izklopu ne trdi, da Lina odgovarja, in se ob preklopu osvezi`() {
        val o = koda("transport/GatewayConnectionService.kt").substringAfter("private fun buildNotification(")
        val izklop = o.indexOf("!sprejem -> getString(R.string.call_pickup_off)")
        assertTrue(izklop >= 0)
        assertTrue(izklop < o.indexOf("lokalno -> getString(R.string.lina_answers_local)"))
        assertTrue(koda("asistent/NastavitveMeni.kt").substringAfter("saveSprejemKlicev(vklop)").substringBefore("}, lp(12))")
            .contains("GatewayConnectionService.start(a)"))
    }

    @Test fun `besedila so enkrat v vseh jezikih`() {
        for (j in listOf("", "-sl", "-de", "-es", "-fr", "-it")) {
            val x = vir("res/values$j/strings.xml")
            for (k in listOf("set_call_pickup", "set_call_pickup_note", "call_pickup_off"))
                assertEquals("values$j $k", 1, x.split("name=\"$k\"").size - 1)
        }
    }
}
