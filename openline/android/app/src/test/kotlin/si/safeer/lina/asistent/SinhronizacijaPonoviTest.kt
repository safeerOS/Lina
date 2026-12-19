package si.safeer.lina.asistent

import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Pregled 0250 (E-I2): zahteva med tekoco izmenjavo se ne izgubi; tekoca izmenjava steci se enkrat (ne vec). */
class SinhronizacijaPonoviTest {
    @Test
    fun `zahteva med tekocim zagonom sprozi en dodatni zagon`() {
        val zagonov = AtomicInteger()
        val prviTece = CountDownLatch(1)
        val spusti = CountDownLatch(1)
        val konec = CountDownLatch(2)
        val delo = {
            if (zagonov.incrementAndGet() == 1) { prviTece.countDown(); spusti.await(5, TimeUnit.SECONDS) }
            konec.countDown()
        }
        SinhronizacijaZLino.zazeniDelo(delo)
        assertTrue(prviTece.await(5, TimeUnit.SECONDS))
        // dve zahtevi med tekocim zagonom (npr. konec klica): skupaj ena ponovitev
        SinhronizacijaZLino.zazeniDelo(delo)
        SinhronizacijaZLino.zazeniDelo(delo)
        spusti.countDown()
        assertTrue(konec.await(5, TimeUnit.SECONDS), "zahteva med zagonom je bila zavrzena")
        Thread.sleep(200)
        assertEquals(2, zagonov.get())
    }
}
