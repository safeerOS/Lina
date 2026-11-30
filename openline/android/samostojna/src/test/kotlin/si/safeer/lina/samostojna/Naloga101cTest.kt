package si.safeer.lina.samostojna

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/**
 * NALOGA-101c (slepi pregled zdravja): H1 Googlov 400 »kljuc neveljaven« je napaka kljuca (preklop in izlocitev; prej zelena tajnica
 * in napaka brez preklopa); H4 prehodna napaka streznika zetonov (503) ni potekla prijava (prej null -> odjava, izbris osvezitvenega).
 */
class Naloga101cTest {
    private class Lazni(val izid: () -> Rezultat) : PonudnikOdjemalec {
        var klici = 0
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat { klici++; return izid() }
    }
    private class Lazen(private val odg: List<OdgovorHttp>) : Prenos {
        var klici = 0
        override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp = odg[minOf(klici++, odg.size - 1)]
    }
    private fun UsmerjeniOdjemalec.povej(b: String): Rezultat { nastaviNalogo(IzbiraMozganov.razvrsti(b)); return poslji(listOf(Sporocilo("user", b)), "") }

    @BeforeEach fun zacetek() = IzlocitveKljucev.pocisti()
    @AfterEach fun konec() = IzlocitveKljucev.pocisti()

    @Test
    fun neveljavenKljucGoogle400PreklopiInIzloci() {
        fun obrat(napaka: Rezultat.Napaka): Pair<Rezultat, Lazni> {
            val privzeti = Lazni { napaka }
            val cl = Lazni { Rezultat.Besedilo("Odgovor.") }
            val o = UsmerjeniOdjemalec({ listOf(KandidatMozganov("claude", "claude-sonnet-5-5", odtis = "c") to cl) }, { privzeti },
                privzetiKandidat = { KandidatMozganov("gemini", "gemini-3.5-flash") }, samoNadomestek = { true })
            return o.povej("Živjo!") to cl
        }
        val (r, cl) = obrat(Rezultat.Napaka(400, NAPAKA_KLJUC_NEVELJAVEN))
        assertTrue(r is Rezultat.Besedilo, "neveljaven kljuc Google (400) preklopi na shranjen kljuc: $r")
        assertEquals(1, cl.klici)
        val (r2, cl2) = obrat(Rezultat.Napaka(400, "Bad request"))
        assertTrue(r2 is Rezultat.Napaka && cl2.klici == 0, "kontrola: drug 400 ni napaka kljuca: $r2")
    }

    @Test
    fun prehodnaNapakaStreznikaZetonovNiPoteklaPrijava() {
        val s = PomnilniskiShranjevalnik().also { it.shrani(KljucGemini("1//osvezitveni")) }
        assertThrows(java.io.IOException::class.java) { GoogleZetonOsvezevalnik(s, Lazen(listOf(OdgovorHttp(503, "{}")))).zeton() }
        assertNotNull(s.preberi(), "osvezitveni ostane")
        assertNull(GoogleZetonOsvezevalnik(s, Lazen(listOf(OdgovorHttp(400, """{"error":"invalid_grant"}""")))).zeton(), "kontrola: invalid_grant ostane null")
    }
}
