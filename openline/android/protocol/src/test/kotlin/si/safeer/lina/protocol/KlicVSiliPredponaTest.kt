package si.safeer.lina.protocol

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Pregled 0.2.37 #9: 112 z mednarodno predpono je klic v sili (sicer Lina lahko prevzame povratni klic). */
class KlicVSiliPredponaTest {
    @Test fun `112 s predpono 386 je klic v sili`() {
        for (n in listOf("+386112", "00386112", "+386 113", "+386112", "386112")) assertTrue(TakeoverPolicy.isEmergency(n), n)
    }

    @Test fun `navadna slovenska stevilka ni klic v sili`() {
        for (n in listOf("+38641112112", "+386 1 112 0000", "0038641123456")) assertFalse(TakeoverPolicy.isEmergency(n), n)
    }
}
