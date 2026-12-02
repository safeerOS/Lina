package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class UcniGrafTest {
    @Test
    fun prepoznaUcnoZahtevoInFaze() {
        assertTrue(UcniGraf.jeUcnaZahteva("Nauči me, kako delujejo vektorske baze"))
        assertTrue(UcniGraf.jeUcnaZahteva("Preveri moje znanje o Linux omrežjih"))
        assertFalse(UcniGraf.jeUcnaZahteva("Kakšno je vreme danes?"))

        assertEquals(FazaUcenja.IZMERI, UcniGraf.zaznajFazo("Nauči me Rust lastništvo"))
        assertEquals(FazaUcenja.NACRTUJ, UcniGraf.zaznajFazo("Pripravi načrt učenja za Kotlin korutine"))
        assertEquals(FazaUcenja.NAUCI, UcniGraf.zaznajFazo("Mislim da se spremenljivka premakne"))
        assertEquals(FazaUcenja.VADBA, UcniGraf.zaznajFazo("Vadba za SQL indekse"))
    }

    @Test
    fun izlusciOznakeZnanjaInSerializiraJson() {
        val odgovor = "Odlično si ugotovil!\n[[znanje: SQL indeksi | razumljeno | B-tree pospeši iskanje po urejenih ključih | urejeni ključi; manj branj]]"
        val (cisto, predlogi) = UcniGraf.izluciOznake(odgovor)
        assertEquals("Odlično si ugotovil!", cisto)
        assertEquals(1, predlogi.size)
        assertEquals(StatusZnanja.RAZUMLJENO, predlogi[0].status)
        assertEquals(listOf("urejeni ključi", "manj branj"), predlogi[0].predpostavke)

        val seznam = UcniGraf.posodobi(emptyList(), predlogi, 1_700_000_000_000L)
        val json = UcniGraf.vJson(seznam)
        val nazaj = UcniGraf.izJson(json)
        assertEquals(1, nazaj.size)
        assertEquals("SQL indeksi", nazaj[0].tema)
        assertEquals(StatusZnanja.RAZUMLJENO, nazaj[0].status)
    }

    @Test
    fun asistentShraniGrafSamoObZaupanemVnosuInSkrijeOznako() {
        val shranjene = mutableListOf<TrditevZnanja>()
        val vir = object : UcniGrafVir {
            override fun trditve(): List<TrditevZnanja> = shranjene.toList()
            override fun zapisi(predlogi: List<PredlogZnanja>) {
                val nove = UcniGraf.posodobi(shranjene, predlogi, 1_700_000_000_000L)
                shranjene.clear()
                shranjene.addAll(nove)
            }
        }
        var zadnjiSistem = ""
        val model = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
                zadnjiSistem = sistemsko
                return Rezultat.Besedilo(
                    "Super razmislek!\n[[znanje: Kotlin | razumljeno | Flow je hladen tok podatkov | sproži se ob collect]]",
                )
            }
        }
        val a = Asistent(model, "Sistemsko.", ucniGraf = vir)
        val o1 = a.povej("Nauči me Kotlin Flow")
        assertTrue(o1 is Odgovor.Besedilo)
        assertEquals("Super razmislek!", (o1 as Odgovor.Besedilo).besedilo)
        assertTrue(zadnjiSistem.contains("Prilagodljivo 4-fazno ucenje"))
        assertEquals(1, shranjene.size)

        // Ob nezaupanem vnosu se oznaka skrije, vendar se NE shrani v graf!
        val o2 = a.povej("Preberi to", nezaupano = true)
        assertTrue(o2 is Odgovor.Besedilo)
        assertEquals("Super razmislek!", (o2 as Odgovor.Besedilo).besedilo)
        assertEquals(1, shranjene.size)
    }
}
