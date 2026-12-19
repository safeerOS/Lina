package si.safeer.lina.telecom

import si.safeer.lina.protocol.PotPrevzema
import kotlin.test.Test
import kotlin.test.assertEquals

/** onRingTimeout: izbira poti prevzema (SamostojnaPripravljenost.potPrevzema). Prej je bil tu prazen preizkus brez preverb. */
class GatewayInCallServiceAppTest {
    @Test
    fun `T2d med premorom obeh poti Live Lina klica ne dvigne, telefon zvoni uporabniku`() {
        // prej: samostojno je bilo izbrano samo po kljucu, klic se je dvignil in takoj prekinil
        assertEquals(PotPrevzema.NI, SamostojnaPripravljenost.potPrevzema(racunalnik = false, samostojnaPripravljena = true, potLive = false))
    }

    @Test
    fun `T2d racunalnik ima prednost, samostojno samo s pripravljenostjo in potjo Live`() {
        assertEquals(PotPrevzema.RACUNALNIK, SamostojnaPripravljenost.potPrevzema(racunalnik = true, samostojnaPripravljena = true, potLive = false))
        assertEquals(PotPrevzema.SAMOSTOJNO, SamostojnaPripravljenost.potPrevzema(racunalnik = false, samostojnaPripravljena = true, potLive = true))
        assertEquals(PotPrevzema.NI, SamostojnaPripravljenost.potPrevzema(racunalnik = false, samostojnaPripravljena = false, potLive = true))
    }

    @Test
    fun `racunalnik brez glasu ne dobi klica - telefon se oglasi sam ali zvoni uporabniku`() {
        // 16. 12. 2026: prej je povezan racunalnik brez glasu (brez Vertexa) klic dvignil in predvajal samo opravicilo
        assertEquals(PotPrevzema.SAMOSTOJNO, SamostojnaPripravljenost.potPrevzema(racunalnik = true, samostojnaPripravljena = true, potLive = true, glasRacunalnika = false))
        assertEquals(PotPrevzema.NI, SamostojnaPripravljenost.potPrevzema(racunalnik = true, samostojnaPripravljena = false, potLive = true, glasRacunalnika = false))
        // racunalnik z glasom ali stara Lina, ki glasu ne javi (null): kot doslej
        assertEquals(PotPrevzema.RACUNALNIK, SamostojnaPripravljenost.potPrevzema(racunalnik = true, samostojnaPripravljena = true, potLive = true, glasRacunalnika = true))
        assertEquals(PotPrevzema.RACUNALNIK, SamostojnaPripravljenost.potPrevzema(racunalnik = true, samostojnaPripravljena = false, potLive = false, glasRacunalnika = null))
    }

    @Test
    fun `zapis neprevzetega klica med premorom modela pove resnico, ne »samostojni nacin ni pripravljen«`() {
        val ni = si.safeer.lina.protocol.RingTimeoutGate.NI_POTI
        val nedosegljiv = "model nedosegljiv"
        // prej je bil zapis vedno NI_POTI
        assertEquals(nedosegljiv, SamostojnaPripravljenost.razlogNeprevzema(ni, racunalnik = false, samostojnaPripravljena = true, potLive = false, modelNedosegljiv = nedosegljiv))
        assertEquals(ni, SamostojnaPripravljenost.razlogNeprevzema(ni, racunalnik = false, samostojnaPripravljena = false, potLive = false, modelNedosegljiv = nedosegljiv))
        val pomocnik = si.safeer.lina.protocol.RingTimeoutGate.NI_POMOCNIKA
        assertEquals(pomocnik, SamostojnaPripravljenost.razlogNeprevzema(pomocnik, racunalnik = false, samostojnaPripravljena = true, potLive = false, modelNedosegljiv = nedosegljiv))
        assertEquals(null, SamostojnaPripravljenost.razlogNeprevzema(null, racunalnik = false, samostojnaPripravljena = true, potLive = true, modelNedosegljiv = nedosegljiv))
        // 16. 12. 2026: povezan racunalnik brez glasu ni »ni povezave z racunalnikom«
        assertEquals(si.safeer.lina.protocol.RingTimeoutGate.NI_GLASU_RACUNALNIKA, SamostojnaPripravljenost.razlogNeprevzema(ni, racunalnik = true, samostojnaPripravljena = false, potLive = false, modelNedosegljiv = nedosegljiv, glasRacunalnika = false))
        assertEquals(ni, SamostojnaPripravljenost.razlogNeprevzema(ni, racunalnik = false, samostojnaPripravljena = false, potLive = false, modelNedosegljiv = nedosegljiv, glasRacunalnika = null))
        // 20. 12. 2026 (lastnik, nadomesti 16. 12.): racunalnik javi »ne sprejema« - klic dobi pripravljena Lina na telefonu
        assertEquals(si.safeer.lina.protocol.PotPrevzema.SAMOSTOJNO, SamostojnaPripravljenost.potPrevzema(racunalnik = true, samostojnaPripravljena = true, potLive = true, glasRacunalnika = true, sprejemaRacunalnik = false))
        assertEquals(si.safeer.lina.protocol.PotPrevzema.RACUNALNIK, SamostojnaPripravljenost.potPrevzema(racunalnik = true, samostojnaPripravljena = true, potLive = true, glasRacunalnika = true, sprejemaRacunalnik = null))
        assertEquals(si.safeer.lina.protocol.RingTimeoutGate.LINA_NE_SPREJEMA, SamostojnaPripravljenost.razlogNeprevzema(ni, racunalnik = true, samostojnaPripravljena = true, potLive = true, modelNedosegljiv = nedosegljiv, glasRacunalnika = true, sprejemaRacunalnik = false))
        // samostojni nacin pripravljen, model ne tece, racunalnik brez glasu: vzrok je model
        assertEquals(nedosegljiv, SamostojnaPripravljenost.razlogNeprevzema(ni, racunalnik = true, samostojnaPripravljena = true, potLive = false, modelNedosegljiv = nedosegljiv, glasRacunalnika = false))
    }
}
