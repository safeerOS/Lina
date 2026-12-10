package si.safeer.lina

import okhttp3.TlsVersion
import org.junit.Assert.assertTrue
import org.junit.Test

/** N6 (0.2.38): žive glasovne wss povezave (OkHttpWsFabrika) smejo ponuditi samo TLS 1.2/1.3. */
class OkHttpWsFabrikaTlsTest {
    @Test fun odjemalecPonudiSamoTls12In13() {
        val tls = OkHttpWsFabrika.odjemalec().connectionSpecs.filter { it.isTls }
        assertTrue(tls.isNotEmpty())
        for (spec in tls) {
            val razlicice = spec.tlsVersions.orEmpty()
            assertTrue(razlicice.isNotEmpty())
            assertTrue(razlicice.all { it == TlsVersion.TLS_1_2 || it == TlsVersion.TLS_1_3 })
        }
    }
}
