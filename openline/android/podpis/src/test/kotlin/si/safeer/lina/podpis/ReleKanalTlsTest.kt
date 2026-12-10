package si.safeer.lina.podpis

import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertTrue

/** N6 (0.2.38): kanal do releja sme ponuditi samo TLS 1.2/1.3. */
class ReleKanalTlsTest {
    @Test
    fun `od podprtih protokolov ostaneta samo TLS 1_2 in 1_3`() {
        assertContentEquals(
            arrayOf("TLSv1.2", "TLSv1.3"),
            ReleKanal.tls12Plus(arrayOf("SSLv3", "TLSv1", "TLSv1.1", "TLSv1.2", "TLSv1.3")),
        )
        assertContentEquals(arrayOf("TLSv1.2"), ReleKanal.tls12Plus(arrayOf("TLSv1", "TLSv1.2")))
        assertContentEquals(emptyArray(), ReleKanal.tls12Plus(arrayOf("SSLv3", "TLSv1", "TLSv1.1")))
    }

    @Test
    fun `nastaviTls omeji protokole nepovezane vticnice na TLS 1_2 in 1_3`() {
        val vticnica = SSLSocketFactory.getDefault().createSocket() as SSLSocket
        try {
            ReleKanal.nastaviTls(vticnica)
            assertTrue(vticnica.enabledProtocols.isNotEmpty())
            assertTrue(vticnica.enabledProtocols.all { it == "TLSv1.2" || it == "TLSv1.3" })
        } finally {
            runCatching { vticnica.close() }
        }
    }
}
