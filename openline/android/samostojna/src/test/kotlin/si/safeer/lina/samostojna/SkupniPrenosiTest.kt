package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotSame
import kotlin.test.assertSame

class SkupniPrenosiTest {
    @Test fun istiRacunalnikDobiIstoIzbiroPoti() {
        SkupniPrenosi.pozabi()
        assertSame(SkupniPrenosi.za("a"), SkupniPrenosi.za("a"))
        assertNotSame(SkupniPrenosi.za("a"), SkupniPrenosi.za("b"))
    }

    @Test fun neuspehLanSeSpominaTudiPriNaslednjemKlicu() {
        SkupniPrenosi.pozabi()
        val klici = mutableListOf<String>()
        SkupniPrenosi.za("a").izvedi<String>({ klici += "lan"; null }, null, { klici += "rele"; "ok" })
        klici.clear()
        // drugi klic (npr. nova uskladitev kljucev): LAN je v premoru, zato gre rele prvi in LAN ne zakasni klica za 5 s
        val odg = SkupniPrenosi.za("a").izvedi<String>({ klici += "lan"; null }, null, { klici += "rele"; "ok" })
        assertEquals("ok", odg)
        assertEquals(listOf("rele"), klici)
    }
}
