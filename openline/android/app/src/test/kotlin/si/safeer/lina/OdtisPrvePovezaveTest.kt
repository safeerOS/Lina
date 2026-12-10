package si.safeer.lina

import si.safeer.lina.asistent.OdtisPrvePovezave
import kotlin.test.Test
import kotlin.test.assertNotNull

class OdtisPrvePovezaveTest {
    /** Brez init() SSLContext vrže ob prvem branju socketFactory in seznanitev s kodo sesuje aplikacijo. */
    @Test fun `odjemalec se sestavi`() {
        assertNotNull(OdtisPrvePovezave().client().sslSocketFactory)
    }
}
