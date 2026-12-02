package si.safeer.lina.podpis

import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Diagnostika neuspeha Global Link releja: ReleKanal zapise pravi vzrok, ne tiho null. */
class ReleDiagnostikaTest {
    @Test
    fun zapiseVzrokObNeveljavnemIdInManjkajocemKljucu() {
        val k1 = ReleKanal(odpri = { throw IOException("ne sme se klicati") }, kljuc = { "abc" }, podpisi = { _, _ -> "sig" })
        assertNull(k1.odpri("neveljaven"))
        assertTrue(k1.zadnjaNapaka?.contains("id") == true)

        val k2 = ReleKanal(odpri = { throw IOException("ne sme se klicati") }, kljuc = { null }, podpisi = { _, _ -> "sig" })
        assertNull(k2.odpri("n-0123456789abcdef"))
        assertTrue(k2.zadnjaNapaka?.contains("kljuc") == true)

        val k3 = ReleKanal(odpri = { throw IOException("brez omrezja") }, kljuc = { "abc" }, podpisi = { _, _ -> "sig" })
        assertNull(k3.odpri("n-0123456789abcdef"))
        assertNotNull(k3.zadnjaNapaka)
        assertTrue(k3.zadnjaNapaka!!.contains("IOException"))
    }
}
