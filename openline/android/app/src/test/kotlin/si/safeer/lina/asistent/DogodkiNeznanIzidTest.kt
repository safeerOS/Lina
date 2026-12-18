package si.safeer.lina.asistent

import android.util.Log
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import org.junit.Test
import org.mockito.Mockito.mockStatic
import si.safeer.lina.podpis.IzidOddaje
import si.safeer.lina.protocol.TlsPin
import si.safeer.lina.seznanitev.AsistentNaslov
import java.math.BigInteger
import java.net.InetAddress
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.util.Date
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocket
import kotlin.concurrent.thread
import kotlin.test.assertTrue

/**
 * Pregled 0250: dolgo poizvedovanje `dogodki` nosi podpisan enkratni niz. Ce je zahteva ze dosegla Lino in se povezava pretrga,
 * izid je neznan; IzbirnaPovezava je ne sme ponoviti po drugi poti z istim nizom (Lina bi vrnila 403, kontroler bi nehal
 * spremljati nalogo, ki se tece).
 */
class DogodkiNeznanIzidTest {
    @Test
    fun `pretrgano poizvedovanje dogodkov po oddani glavi je neznan izid, ne nedosegljiva pot`() {
        val kp = KeyPairGenerator.getInstance("EC").apply { initialize(256) }.generateKeyPair()
        val ime = X500Name("CN=localhost")
        val zdaj = System.currentTimeMillis()
        val cert = JcaX509CertificateConverter().getCertificate(
            JcaX509v3CertificateBuilder(ime, BigInteger.ONE, Date(zdaj - 60_000), Date(zdaj + 3_600_000), ime, kp.public)
                .build(JcaContentSignerBuilder("SHA256withECDSA").build(kp.private)),
        )
        val geslo = "test".toCharArray()
        val ks = KeyStore.getInstance("PKCS12").apply { load(null, null); setKeyEntry("k", kp.private, geslo, arrayOf(cert)) }
        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(ks, geslo) }
        val ctx = SSLContext.getInstance("TLS").apply { init(kmf.keyManagers, null, null) }
        val streznik = ctx.serverSocketFactory.createServerSocket(0, 5, InetAddress.getLoopbackAddress()) as SSLServerSocket
        // Lazna Lina: prebere glavo zahteve in prekine povezavo brez odgovora (izpad omrezja po oddaji).
        thread(isDaemon = true) {
            while (!streznik.isClosed) runCatching {
                streznik.accept().use { s ->
                    val vhod = s.getInputStream()
                    var zadnji = 0
                    while (zadnji != 0x0d0a0d0a) { val b = vhod.read(); if (b < 0) break; zadnji = (zadnji shl 8) or b }
                }
            }
        }
        try {
            mockStatic(Log::class.java).use {
                val pov = HttpPovezavaZLino(AsistentNaslov("127.0.0.1", streznik.localPort, TlsPin.sha256Hex(cert.encoded)))
                val odg = pov.dogodki("naloga1", "naprava", zdaj, "n".repeat(32), "podpis", 0, 25)
                pov.zapri()
                assertTrue(IzidOddaje.jeNeznan(odg), "pricakovan neznan izid, dobljeno: $odg")
            }
        } finally {
            streznik.close()
        }
    }

    @Test
    fun `nedosegljiva pot pri poizvedovanju dogodkov ostane nedosegljiva, rele se poskusi`() {
        val zaprta = java.net.ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }
        mockStatic(Log::class.java).use {
            val pov = HttpPovezavaZLino(AsistentNaslov("127.0.0.1", zaprta, "a".repeat(64)))
            val odg = pov.dogodki("naloga1", "naprava", System.currentTimeMillis(), "n".repeat(32), "podpis", 0, 25)
            pov.zapri()
            assertTrue(odg == si.safeer.lina.podpis.OdgovorLine.Nedosegljiva, "pricakovana nedosegljiva pot, dobljeno: $odg")
        }
    }
}
