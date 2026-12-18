package si.safeer.lina.asistent

import org.junit.Test
import si.safeer.lina.podpis.SporociloNapake
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Pregled 0250: neznan izid branja (dolgo poizvedovanje dogodkov) se pokaze sele po treh zaporednih. */
class NapakaPoizvedbeTest {
    @Test
    fun `neznan izid poizvedbe se ne pokaze ob prvem in drugem, pokaze se ob tretjem zaporednem`() {
        assertNull(napakaPoizvedbe(SporociloNapake.NEZNAN_IZID, 1))
        assertNull(napakaPoizvedbe(SporociloNapake.NEZNAN_IZID, 2))
        assertEquals(SporociloNapake.NEZNAN_IZID, napakaPoizvedbe(SporociloNapake.NEZNAN_IZID, 3))
    }

    @Test
    fun `druge napake poizvedbe se pokazejo takoj`() {
        assertEquals(SporociloNapake.NEDOSEGLJIVA, napakaPoizvedbe(SporociloNapake.NEDOSEGLJIVA, 1))
        assertEquals(SporociloNapake.ZAVRNJENO, napakaPoizvedbe(SporociloNapake.ZAVRNJENO, 1))
    }
}
