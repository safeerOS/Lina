package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class UkazNaRacunalnikTest {
    @Test fun posnetekS25JeUkaz() {
        val v = "To je test ali lahko na racunalnik posljes nalogo da prebere ta pdf ki sem ti ga dal"
        assertEquals(v, UkazNaRacunalnik.razberi(v))
    }

    @Test fun sumniki() {
        assertNotNull(UkazNaRacunalnik.razberi("Pošlji nalogo na računalnik: preberi knjigo"))
        assertNotNull(UkazNaRacunalnik.razberi("prenesi to na moj računalnik"))
    }

    @Test fun navadnaVprasanjaNisoUkaz() {
        assertNull(UkazNaRacunalnik.razberi("Kaj je računalnik?"))
        assertNull(UkazNaRacunalnik.razberi("Pošlji sporočilo Anji"))
        assertNull(UkazNaRacunalnik.razberi("Na računalniku imam težavo z zvokom"))
        assertNull(UkazNaRacunalnik.razberi("   "))
    }

    @Test fun ukazZazeniNalogoGreNaRacunalnik() {
        assertEquals("Zaženi nalogo: popravi test", UkazNaRacunalnik.razberi("Zaženi nalogo: popravi test"))
        assertNull(UkazNaRacunalnik.razberi("Zaženi nalogo"))
    }
}
