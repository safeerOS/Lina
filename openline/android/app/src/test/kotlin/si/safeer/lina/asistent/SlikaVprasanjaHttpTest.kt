package si.safeer.lina.asistent

import android.util.Log
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import org.junit.Test
import org.mockito.Mockito.mockStatic
import si.safeer.lina.podpis.OdgovorLine
import si.safeer.lina.podpis.ZaslonLine
import si.safeer.lina.protocol.TlsPin
import si.safeer.lina.seznanitev.AsistentNaslov
import java.math.BigInteger
import java.net.InetAddress
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.util.Date
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import kotlin.concurrent.thread
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/** L1b: slika okna pride skozi odjemalca cela in nespremenjena, z napredkom; nad mejo ali prekinjena pa nikoli delno. */
class SlikaVprasanjaHttpTest {
    @Test
    fun `slika gre skozi do meje, zahteva nosi id in podpis`() {
        val kp = KeyPairGenerator.getInstance("EC").apply { initialize(256) }.generateKeyPair()
        val ime = X500Name("CN=localhost")
        val zdaj = System.currentTimeMillis()
        val cert = JcaX509CertificateConverter().getCertificate(
            JcaX509v3CertificateBuilder(ime, BigInteger.ONE, Date(zdaj - 60_000), Date(zdaj + 3_600_000), ime, kp.public).build(JcaContentSignerBuilder("SHA256withECDSA").build(kp.private)),
        )
        val geslo = "test".toCharArray()
        val ks = KeyStore.getInstance("PKCS12").apply { load(null, null); setKeyEntry("k", kp.private, geslo, arrayOf(cert)) }
        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(ks, geslo) }
        val streznik = SSLContext.getInstance("TLS").apply { init(kmf.keyManagers, null, null) }.serverSocketFactory.createServerSocket(0, 5, InetAddress.getLoopbackAddress())
        val zahteve = LinkedBlockingQueue<String>()
        val najvec = ZaslonLine.NAJVEC_SLIKE_B
        /** Poslani in napovedani bajti. */
        val telesa = LinkedBlockingQueue(listOf(najvec to najvec, 1000 to 1000, najvec + 1 to najvec + 1, najvec to najvec, 100_000 to 200_000))
        thread(isDaemon = true) {
            while (!streznik.isClosed) runCatching {
                streznik.accept().use { s ->
                    val vhod = s.getInputStream().bufferedReader(Charsets.ISO_8859_1)
                    zahteve += vhod.readLine()
                    while (vhod.readLine().isNotEmpty()) Unit
                    val (poslano, napovedano) = telesa.take()
                    val telo = ByteArray(poslano) { it.toByte() }
                    s.getOutputStream().apply { write("HTTP/1.1 200 OK\r\ncontent-type: image/png\r\ncontent-length: $napovedano\r\nconnection: close\r\n\r\n".toByteArray()); write(telo); flush() }
                }
            }
        }
        try {
            mockStatic(Log::class.java).use {
                val pov = HttpPovezavaZLino(AsistentNaslov("127.0.0.1", streznik.localPort, TlsPin.sha256Hex(cert.encoded)))
                val koraki = mutableListOf<Pair<Long, Long>>()
                fun slika(ziv: () -> Boolean = { true }) = pov.slikaVprasanja("0123456789abcdef", "n-0123456789abcdef", 5, "e".repeat(16), "pod+pis") { p, v -> koraki += p to v; ziv() }
                val cela = assertIs<OdgovorLine.Ok>(slika()).telo.toByteArray(Charsets.ISO_8859_1)
                assertEquals(najvec, cela.size)
                assertTrue(cela.indices.all { cela[it] == it.toByte() }, "vsi bajti, tudi nad 127")
                assertTrue(koraki.size > 100 && koraki.all { it.second == najvec.toLong() } && koraki.zipWithNext().all { (a, b) -> a.first < b.first }, "napredek raste do vseh bajtov")
                assertEquals("GET /api/asistent/v1/agent-vprasanje/slika?id=0123456789abcdef&posiljatelj=n-0123456789abcdef&cas=5&enkratni=${"e".repeat(16)}&podpis=pod%2Bpis HTTP/1.1", zahteve.poll(5, TimeUnit.SECONDS))
                assertEquals(1000, assertIs<OdgovorLine.Ok>(slika()).telo.length, "manjsa od enega kosa")
                assertTrue(slika() !is OdgovorLine.Ok, "nad mejo slike ni, tudi delne ne")
                koraki.clear()
                assertTrue(slika { koraki.size < 3 } !is OdgovorLine.Ok, "zaprto okno prenos prekine")
                assertEquals(3, koraki.size)
                assertTrue(slika() !is OdgovorLine.Ok, "prenos, prekinjen na polovici, ni slika")
                pov.zapri()
            }
        } finally {
            streznik.close()
        }
    }
}
