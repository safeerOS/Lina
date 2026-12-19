package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

/** A1: gumb »Zaženi nalogo« na telefonu: ukaz iz ponudbe na koncu odgovora, nikoli iz sredine besedila. */
class PonudbaNalogeTest {
    @Test fun razbereSlovenskoPonudbo() = assertEquals(
        "zazeni nalogo: popravi napako v ~/projekt",
        ukazIzPonudbeNaloge("Odgovor.\n\n(Če želiš, da to izvedem kot nalogo na računalniku, napiši: »zazeni nalogo: popravi napako v ~/projekt«)"),
    )

    @Test fun razbereAngleskoPonudbo() = assertEquals(
        "run task: fix the bug in ~/app",
        ukazIzPonudbeNaloge("Reply.\n\n(If you want me to do this as a task on the computer, send: \"run task: fix the bug in ~/app\")"),
    )

    @Test fun brezPonudbeAliSrediBesedilaNiGumba() {
        assertNull(ukazIzPonudbeNaloge("Navaden odgovor."))
        assertNull(ukazIzPonudbeNaloge("Napiši »zazeni nalogo: nekaj« in nato še kaj drugega."))
    }
}
