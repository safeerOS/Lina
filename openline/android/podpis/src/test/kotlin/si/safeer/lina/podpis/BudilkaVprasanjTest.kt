package si.safeer.lina.podpis

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Budilka v globokem spanju samo, dokler na racunalniku kaj tece ali caka. */
class BudilkaVprasanjTest {
    @Test fun `tece ali caka - budilka, mirovanje - brez nje`() {
        assertEquals(VprasanjaLine.RAZMIK_BUDILKE_MS, VprasanjaLine.budilkaMs(aktivno = true, neuspehov = 0))
        assertNull(VprasanjaLine.budilkaMs(aktivno = false, neuspehov = 0))
    }

    @Test fun `ugasnjen racunalnik telefona ne budi v nedogled`() {
        assertEquals(VprasanjaLine.RAZMIK_BUDILKE_MS, VprasanjaLine.budilkaMs(aktivno = true, neuspehov = 2))
        assertNull(VprasanjaLine.budilkaMs(aktivno = true, neuspehov = 3))
    }
}
