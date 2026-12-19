package si.safeer.lina.telecom

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import si.safeer.lina.protocol.PotPrevzema
import si.safeer.lina.protocol.RingTimeoutGate

/** Lastnik 20. 12. 2026: »Lina more sprejemati klice tudi neodvisno od racunalnika« (nadomesti pravilo 16. 12. »ne sprejema velja povsod«). */
class SprejemaNeodvisnoTest {
    private fun pot(racunalnik: Boolean, pripravljena: Boolean, live: Boolean, glas: Boolean?, sprejema: Boolean?) =
        SamostojnaPripravljenost.potPrevzema(racunalnik, pripravljena, live, glas, sprejema)

    @Test fun `racunalnik ne sprejema - klic dobi Lina na telefonu, ce je pripravljena, sicer zvoni`() {
        assertEquals(PotPrevzema.SAMOSTOJNO, pot(true, true, true, true, false))
        assertEquals(PotPrevzema.SAMOSTOJNO, pot(true, true, true, null, false))
        assertEquals(PotPrevzema.NI, pot(true, false, true, true, false))
        assertEquals(PotPrevzema.NI, pot(true, true, false, true, false))
        // racunalnik sprejema in ima glas (ali ga ne javi): racunalnik
        assertEquals(PotPrevzema.RACUNALNIK, pot(true, true, true, true, true))
        assertEquals(PotPrevzema.RACUNALNIK, pot(true, false, false, null, null))
        // brez glasu ali brez povezave: telefon
        assertEquals(PotPrevzema.SAMOSTOJNO, pot(true, true, true, false, true))
        assertEquals(PotPrevzema.SAMOSTOJNO, pot(false, true, true, null, null))
        assertEquals(PotPrevzema.NI, pot(false, false, false, null, null))
    }

    @Test fun `razlog LINA_NE_SPREJEMA samo, ce tudi telefon ne more`() {
        val ni = RingTimeoutGate.NI_POTI
        val nedosegljiv = "model nedosegljiv"
        fun r(pripravljena: Boolean, live: Boolean) =
            SamostojnaPripravljenost.razlogNeprevzema(ni, true, pripravljena, live, nedosegljiv, true, false)
        assertEquals(RingTimeoutGate.LINA_NE_SPREJEMA, r(false, false))
        // telefon je nastavljen, a model ne tece: vzrok je model, ne »Lina ne sprejema«
        assertEquals(nedosegljiv, r(true, false))
    }

    @Test fun `predgretje in vrstica Domov ne ustavita telefona, ko racunalnik ne sprejema`() {
        val s = File("src/main/kotlin/si/safeer/lina/telecom/GatewayInCallService.kt").readText()
        assertFalse(s.contains("if (GatewayRuntime.sprejemaRacunalnik() == false) return@Runnable"))
        val d = File("src/main/kotlin/si/safeer/lina/DialerActivity.kt").readText()
        assertTrue(d.contains("R.string.lina_ne_sprejema_racunalnik"))
        for (j in listOf("", "-sl", "-de", "-es", "-fr", "-it"))
            assertTrue(j, File("src/main/res/values$j/strings.xml").readText().contains("name=\"lina_ne_sprejema_racunalnik\""))
    }
}
