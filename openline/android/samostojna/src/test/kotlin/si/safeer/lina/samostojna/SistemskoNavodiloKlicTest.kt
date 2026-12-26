package si.safeer.lina.samostojna

import java.time.ZonedDateTime
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue

class SistemskoNavodiloKlicTest {
    private val zdaj = ZonedDateTime.parse("2026-11-19T10:00:00+01:00")

    @Test
    fun `navodilo za klic nima oznak, ki bi jih model prebral na glas`() {
        val n = SistemskoNavodilo.zgradiZaKlic(zdaj)
        assertFalse(n.contains("[["))
        assertFalse(n.contains("zapisek"))
        assertTrue(n.contains("telefonski klic"))
        assertTrue(n.contains("2026-11-19T10:00"))
    }

    /** Znanje 22. 11. 2026: nujni primer (112) in prepoved placilnih podatkov sta v navodilu vsakega klica. */
    @Test fun `navodilo klica vsebuje 112 in prepoved kartic in gesel`() {
        val n = SistemskoNavodilo.zgradiZaKlic(java.time.ZonedDateTime.parse("2026-11-22T10:00:00+01:00[Europe/Ljubljana]"), "Ana")
        kotlin.test.assertTrue("(112)" in n)
        kotlin.test.assertTrue("placilne kartice" in n && "gesla" in n)
    }

    /** Lastnik 22. 11. 2026 (klic 10:53): pozdrav se je ponavljal, naglas je bil hrvaski, »umetnikova inteligenca«. */
    @Test fun `navodilo klica zahteva slovenski naglas, pravilno izgovorjavo in en sam pozdrav`() {
        val n = SistemskoNavodilo.zgradiZaKlic(ZonedDateTime.parse("2026-11-22T10:00:00+01:00[Europe/Ljubljana]"), "Ana")
        assertTrue("nikoli hrvascina" in n)
        assertTrue("um-ET-na in-te-li-GEN-ca" in n)
        assertTrue("Lina se predstavi." in n && "tocno enkrat" in n)
        assertTrue("Pozdrava ne ponavljaj" in n)
        // pozdrav je v navodilu natanko enkrat (ne se enkrat kot »vedno zacni«)
        assertTrue(Regex("Tukaj Lina, umetna inteligenca").findAll(n).count() == 1)
    }

    @Test
    fun `ime, ki ga klicatelj pove o sebi, je ime klicatelja in ne Linino`() {
        val n = SistemskoNavodilo.zgradiZaKlic(java.time.ZonedDateTime.parse("2026-11-22T13:00:00+01:00[Europe/Ljubljana]"), "Ana", "Ano")
        assertTrue(n.contains("je ime KLICATELJA, ne tvoje"), n)
        assertTrue(n.contains("ti si vedno Lina"), n)
        assertTrue(n.contains("ne vprasaj znova po imenu"), n)
    }

    /** Lastnik 9. 12. 2026: Lina o uporabniku govori v pravem spolu; neznanemu klicatelju (brez imena) ostane nevtralno. */
    @Test fun `spol uporabnika gre v navodilo klepeta, brez izbire ostane kot prej`() {
        assertTrue("Uporabnica je zenska" in SistemskoNavodilo.zgradi(zdaj, spol = "zenski"))
        assertTrue("spolno nevtralno" in SistemskoNavodilo.zgradi(zdaj, spol = "neopredeljeno"))
        assertFalse("Uporabnik je moski" in SistemskoNavodilo.zgradi(zdaj))
    }

    @Test fun `spol uporabnika gre v navodilo klica samo z imenom`() {
        assertTrue("je zasedena" in SistemskoNavodilo.zgradiZaKlic(zdaj, "Ana", "", spol = "zenski"))
        assertTrue("je zaseden" in SistemskoNavodilo.zgradiZaKlic(zdaj, "Marko", "", spol = "moski"))
        assertFalse("spol (»je" in SistemskoNavodilo.zgradiZaKlic(zdaj, "", "", spol = "zenski"), "brez imena ni spola")
        assertFalse("spol (»je" in SistemskoNavodilo.zgradiZaKlic(zdaj, "Ana", "", spol = "neopredeljeno"))
        assertFalse("spol (»je" in SistemskoNavodilo.zgradiZaKlic(zdaj, "Ana"), "brez izbire ostane kot prej")
    }
}
