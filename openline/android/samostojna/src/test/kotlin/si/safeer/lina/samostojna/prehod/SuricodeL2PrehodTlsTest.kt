package si.safeer.lina.samostojna.prehod

import kotlin.test.Test
import kotlin.test.assertContentEquals

/**
 * Suricode L2 (7. 12. 2026): strezniska vticnica lokalnega prehoda sprejme samo TLS 1.2 in novejsi. Privzeti nabor doloca
 * platforma (Android 10-13 ima TLS 1.0 in 1.1 se omogocena), zato ga prehod zozi sam.
 */
class SuricodeL2PrehodTlsTest {
    @Test
    fun `od podprtih protokolov ostaneta samo TLS 1_2 in 1_3`() {
        assertContentEquals(
            arrayOf("TLSv1.2", "TLSv1.3"),
            samoTls12Plus(arrayOf("SSLv3", "TLSv1", "TLSv1.1", "TLSv1.2", "TLSv1.3")),
        )
        assertContentEquals(arrayOf("TLSv1.2"), samoTls12Plus(arrayOf("TLSv1", "TLSv1.2")))
        assertContentEquals(emptyArray(), samoTls12Plus(arrayOf("SSLv3", "TLSv1", "TLSv1.1")))
    }
}
