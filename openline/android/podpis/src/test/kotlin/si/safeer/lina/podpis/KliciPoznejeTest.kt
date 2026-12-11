package si.safeer.lina.podpis

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class KliciPoznejeTest {
    @Test fun samo_en_klicatelj_dobi_poskus() {
        val k = KliciPozneje()
        assertFalse(k.vzemi(false, ""))
        assertFalse(k.vzemi(true, "zeton"))
        assertTrue(k.vzemi(true, ""))
        assertFalse(k.vzemi(true, ""))
    }

    @Test fun nedosegljiv_racunalnik_sprosti_poskus() {
        val k = KliciPozneje()
        assertTrue(k.vzemi(true, ""))
        k.obOdgovoru(OdgovorLine.Nedosegljiva)
        assertTrue(k.vzemi(true, ""))
        k.obOdgovoru(OdgovorLine.Ok("{}"))
        assertFalse(k.vzemi(true, ""))
    }

    @Test fun po_vabilu_iz_seznanitve_ne_vprasa_se_enkrat() {
        val k = KliciPozneje()
        k.vabiloZePrineseno()
        assertFalse(k.vzemi(true, ""))
    }
}
