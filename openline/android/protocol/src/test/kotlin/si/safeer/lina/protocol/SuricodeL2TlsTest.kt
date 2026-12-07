package si.safeer.lina.protocol

import okhttp3.TlsVersion
import kotlin.test.Test
import kotlin.test.assertTrue

/**
 * Suricode L2 (7. 12. 2026): odjemalec s pripetim odtisom ne sme ponuditi TLS pod 1.2. OkHttp 4.12.0 to ze jamci s privzeto
 * specifikacijo MODERN_TLS (TLS 1.3 in 1.2), zato je ta preizkus VAROVALO: zelen je brez spremembe kode in pade, ce kdo
 * doda COMPATIBLE_TLS ali zamenja knjiznico.
 */
class SuricodeL2TlsTest {
    @Test
    fun `pripeti odjemalec ponuja samo TLS 1_2 in 1_3`() {
        val tls = PinnedHttp.client("ab".repeat(32)).connectionSpecs.filter { it.isTls }
        assertTrue(tls.isNotEmpty())
        for (spec in tls) {
            val razlicice = spec.tlsVersions.orEmpty()
            assertTrue(razlicice.isNotEmpty(), "specifikacija brez seznama razlicic prepusti izbiro platformi")
            assertTrue(razlicice.all { it == TlsVersion.TLS_1_2 || it == TlsVersion.TLS_1_3 }, "razlicice: $razlicice")
        }
    }
}
