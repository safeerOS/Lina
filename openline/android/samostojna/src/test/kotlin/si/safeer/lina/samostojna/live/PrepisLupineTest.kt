package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** Rok priprave razpoznave tece od trenutka, ko gre ukaz res lupini, ne glede na to, ali je bila povezava prej odprta ali se odpre pozneje. */
class PrepisLupineTest {
    private val potek = ArrayList<String>()
    private val poslusalec = object : PrepisKlica.Poslusalec {
        override fun zahtevana() { potek += "zahtevana" }
        override fun pripravljen() {}
        override fun besedilo(besedilo: String, koncno: Boolean) {}
        override fun prekinjen() {}
        override fun odpoved(razlog: String) {}
    }
    private val lupina: (String) -> Unit = { potek += "ukaz " + GovorLupine.preberiUkaz(it) }

    @Test fun `povezava z lupino se odpre po zacetku klica`() {
        val p = PrepisLupine()
        p.zacni(poslusalec)
        assertEquals(emptyList<String>(), potek)
        p.odprto(lupina)
        assertEquals(listOf("zahtevana", "ukaz true"), potek)
    }

    @Test fun `povezava z lupino je odprta ze pred klicem`() {
        val p = PrepisLupine()
        p.odprto(lupina)
        assertEquals(emptyList<String>(), potek)
        p.zacni(poslusalec)
        assertEquals(listOf("zahtevana", "ukaz true"), potek)
    }

    @Test fun `zapoznel ustavitveni ukaz prejsnjega klica ne ustavi razpoznave naslednjega`() {
        val p = PrepisLupine()
        val ukazi = CopyOnWriteArrayList<Boolean>()
        val vUstavitvi = CountDownLatch(1)
        val spusti = CountDownLatch(1)
        p.odprto {
            val vklop = GovorLupine.preberiUkaz(it)!!
            if (!vklop) { vUstavitvi.countDown(); spusti.await(3, TimeUnit.SECONDS) }
            ukazi += vklop
        }
        p.zacni(poslusalec)
        val ustavi = thread { p.koncaj(poslusalec) }
        vUstavitvi.await(3, TimeUnit.SECONDS)
        val nov = thread { p.zacni(object : PrepisKlica.Poslusalec by poslusalec {}) }
        nov.join(500)
        spusti.countDown()
        ustavi.join(3_000); nov.join(3_000)
        assertEquals(listOf(true, false, true), ukazi.toList())
    }

    /** Sicer ukaz poslje ze druga nit in »pripravljen« prehiti »zahtevana«. */
    @Test fun `zahtevana pride tik pred svojim ukazom, tudi ko ukaz poslje druga nit`() {
        val p = PrepisLupine()
        val vUstavitvi = CountDownLatch(1)
        val spusti = CountDownLatch(1)
        p.odprto {
            val vklop = GovorLupine.preberiUkaz(it)!!
            if (!vklop) { vUstavitvi.countDown(); spusti.await(3, TimeUnit.SECONDS) }
            potek += "ukaz $vklop"
        }
        p.zacni(poslusalec)
        val ustavi = thread { p.koncaj(poslusalec) }
        vUstavitvi.await(3, TimeUnit.SECONDS)
        val nov = thread { p.zacni(object : PrepisKlica.Poslusalec by poslusalec { override fun zahtevana() { potek += "zahtevana nov" } }) }
        nov.join(500)
        spusti.countDown()
        ustavi.join(3_000); nov.join(3_000)
        assertEquals(listOf("zahtevana", "ukaz true", "ukaz false", "zahtevana nov", "ukaz true"), potek)
    }
}
