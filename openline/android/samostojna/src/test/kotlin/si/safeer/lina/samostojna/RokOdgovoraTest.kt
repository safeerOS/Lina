package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RokOdgovoraTest {
    @Test fun kratkaZahtevaOstaneNa30s() {
        assertEquals(30_000L, rokOdgovoraMs(0))
        assertEquals(30_000L, rokOdgovoraMs(5_000))
    }

    @Test fun velikaPriponkaDobiDaljsiRokDoNajvec120s() {
        assertTrue(rokOdgovoraMs(2_000_000) > 30_000L)
        assertEquals(120_000L, rokOdgovoraMs(20_000_000))
    }

    @Test fun rokNeUpadeInNiPod30s() {
        var prej = 0L
        for (n in listOf(0, 10_000, 100_000, 1_000_000, 10_000_000)) {
            val r = rokOdgovoraMs(n); assertTrue(r >= prej && r >= 30_000L); prej = r
        }
    }
}
