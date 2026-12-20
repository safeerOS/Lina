package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Pregled 20. 12. 2026: slisan govor (druga oseba, TV) ne sme takoj postati podpisana naloga za racunalnik. */
class OdlogPosiljanjaTest {
    @Test fun izrekNajprejCakaInSePosljeSelePoIzteku() {
        val o = OdlogPosiljanja()
        assertEquals(StanjeOdloga.NIC, o.stanje)
        val r = o.nov("Odpri poročilo")
        assertEquals(StanjeOdloga.CAKA, o.stanje)
        assertEquals("Odpri poročilo", o.caka)
        assertEquals("Odpri poročilo", o.potece(r))
        assertEquals(StanjeOdloga.POSLANO, o.stanje)
        assertNull(o.potece(r), "isti iztek ne poslje dvakrat")
    }

    @Test fun preklicZavrzePosiljanje() {
        val o = OdlogPosiljanja()
        val r = o.nov("Izbriši mapo")
        assertTrue(o.preklici())
        assertEquals(StanjeOdloga.PREKLICANO, o.stanje)
        assertNull(o.potece(r))
        assertEquals(StanjeOdloga.PREKLICANO, o.stanje)
    }

    @Test fun konecPoslusanjaZmagaNadIztekom() {
        // ustaviNeprekinjeno poklice preklici(); stevec, ki je ze v vrsti glavne niti, ne sme poslati
        val o = OdlogPosiljanja()
        val r = o.nov("Pošlji mail Marku")
        o.preklici()
        assertNull(o.potece(r))
        assertFalse(o.rocno(), "po koncu tudi gumb Pošlji ne gre vec racunalniku")
    }

    @Test fun novIzrekZamenjaCakajocega() {
        val o = OdlogPosiljanja()
        val stari = o.nov("prvi")
        val novi = o.nov("drugi")
        assertFalse(o.tece(stari), "odstevanje starega izreka se ustavi")
        assertTrue(o.tece(novi))
        assertNull(o.potece(stari), "stari stevec ne poslje nicesar")
        assertEquals(StanjeOdloga.CAKA, o.stanje)
        assertEquals("drugi", o.potece(novi))
    }

    @Test fun gumbPosljiPredIztekomPosljeEnkrat() {
        val o = OdlogPosiljanja()
        val r = o.nov("Odpri poročilo")
        assertTrue(o.rocno())
        assertEquals(StanjeOdloga.POSLANO, o.stanje)
        assertNull(o.potece(r), "iztek po rocnem posiljanju ne poslje se enkrat")
        assertFalse(o.rocno())
    }

    @Test fun preklicBrezCakajocegaNeSpremeniStanja() {
        val o = OdlogPosiljanja()
        assertFalse(o.preklici())
        assertEquals(StanjeOdloga.NIC, o.stanje)
    }
}
