package si.safeer.lina.podpis

import java.net.ServerSocket
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertTrue

/** S3 (pregled Global Linka, 9. 12. 2026): streznik, ki sprejme TCP in ne odgovori na ClientHello, ne drzi niti v nedogled. */
class ReleRokovanjeTest {
    @Test
    fun zaustavljenoRokovanjeTlsPoteceVRoku() {
        ServerSocket(0).use { tih ->
            thread(isDaemon = true) { runCatching { tih.accept().also { Thread.sleep(30_000) } } }
            var napaka: Exception? = null
            var koncal = false
            val t = thread(isDaemon = true) {
                try { ReleKanal.tlsDoReleja("127.0.0.1", tih.localPort, 1_000).close() } catch (e: Exception) { napaka = e }
                koncal = true
            }
            t.join(6_000)
            assertTrue(koncal, "rokovanje TLS brez roka visi")
            assertTrue(napaka != null, "tih streznik ni uspeh")
        }
    }
}
