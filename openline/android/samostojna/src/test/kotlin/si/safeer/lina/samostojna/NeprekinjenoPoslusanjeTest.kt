package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals

class NeprekinjenoPoslusanjeTest {
    @Test fun ukaziZaKonecSlovenskoInAnglesko() {
        for (s in listOf(
            "Nehaj poslušati.", "nehaj poslusati", "NEHAJ POSLUŠATI!", "Lina, nehaj poslušati, hvala.", "Konec poslušanja",
            "Ustavi poslušanje", "Dovolj.", "Stop", "Stop listening.", "That's all", "That’s all.", "OK, hvala, nehaj poslušati",
            "V redu, nehaj poslušati", "Prenehaj poslušati",
        )) assertEquals(UkazPoslusanja.Konec, NeprekinjenoPoslusanje().odloci(s), s)
    }

    @Test fun stopVDaljsemNarociluNiKonec() {
        for (s in listOf(
            "Ustavi predvajanje glasbe na računalniku", "Stop the music on the computer", "Nehaj poslušati glasbo na računalniku",
            "Dovolj imam tega, pošlji mail Marku", "Konec tedna me opomni na sestanek", "Ne vem, kdaj je dovolj",
        )) assertEquals(UkazPoslusanja.Poslji(s), NeprekinjenoPoslusanje().odloci(s), s)
    }

    @Test fun narociloOhraniIzvirnoBesedilo() {
        assertEquals(UkazPoslusanja.Poslji("Pošlji nalogo na računalnik: preberi PDF."), NeprekinjenoPoslusanje().odloci("  Pošlji nalogo na računalnik: preberi PDF.\n"))
    }

    @Test fun trijePrazniZaporedUstavijo() {
        val p = NeprekinjenoPoslusanje()
        assertEquals(UkazPoslusanja.Prazno, p.odloci(""))
        assertEquals(UkazPoslusanja.Prazno, p.odloci("   "))
        assertEquals(UkazPoslusanja.PrevecPraznih, p.odloci("..."))
        // po ustavitvi stetje zacne znova
        assertEquals(UkazPoslusanja.Prazno, p.odloci(""))
    }

    @Test fun narociloVmesPonastaviStetjePraznih() {
        val p = NeprekinjenoPoslusanje()
        p.odloci(""); p.odloci("")
        assertEquals(UkazPoslusanja.Poslji("Kakšno bo vreme?"), p.odloci("Kakšno bo vreme?"))
        assertEquals(UkazPoslusanja.Prazno, p.odloci(""))
        assertEquals(UkazPoslusanja.Prazno, p.odloci(" ... "))
        assertEquals(UkazPoslusanja.PrevecPraznih, p.odloci(""))
    }

    @Test fun kratekOdgovorNiTisina() {
        val p = NeprekinjenoPoslusanje()
        for (s in listOf("Hvala.", "OK", "No", "Lina")) assertEquals(UkazPoslusanja.Poslji(s), p.odloci(s), s)
    }

    @Test fun ponastaviObVklopu() {
        val p = NeprekinjenoPoslusanje()
        p.odloci(""); p.odloci("")
        p.ponastavi()
        assertEquals(UkazPoslusanja.Prazno, p.odloci(""))
    }

    @Test
    fun tisinaMedNalogoNaRacunalnikuNeUstavi() {
        val p = NeprekinjenoPoslusanje(najvecPraznih = 3)
        repeat(10) { assertEquals(UkazPoslusanja.Prazno, p.odloci("", cakaRacunalnik = true)) }
        // po koncu naloge stetje zacne znova
        assertEquals(UkazPoslusanja.Prazno, p.odloci(""))
        assertEquals(UkazPoslusanja.Prazno, p.odloci(""))
        assertEquals(UkazPoslusanja.PrevecPraznih, p.odloci(""))
    }
}
