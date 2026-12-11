package si.safeer.lina.podpis

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class KliciPoznejeTest {
    @Test fun brez_zetona_in_ko_racunalnik_odgovarja_vprasa() {
        val k = KliciPozneje()
        assertTrue(k.smeVprasati(true, ""))
        assertFalse(k.smeVprasati(false, ""))
        assertFalse(k.smeVprasati(true, "zeton"))
    }

    @Test fun nedosegljiv_racunalnik_ne_porabi_poskusa() {
        val k = KliciPozneje()
        k.obOdgovoru(OdgovorLine.Nedosegljiva)
        assertTrue(k.smeVprasati(true, ""))
        k.obOdgovoru(OdgovorLine.Ok("{}"))
        assertFalse(k.smeVprasati(true, ""))
    }

    @Test fun po_vabilu_iz_seznanitve_ne_vprasa_se_enkrat() {
        val k = KliciPozneje()
        k.vabiloZePrineseno()
        assertFalse(k.smeVprasati(true, ""))
    }
}
