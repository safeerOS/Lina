package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.io.ByteArrayOutputStream

/** Googlova razpoznava dobi klicatelja samo v seji telefonovega lastnega prehoda in nikoli po koncu seje. */
class RazpoznavaSejeTest {
    private var odprtih = 0
    private val poslano = ArrayList<String>()
    private val motor = object : VodenjeRazpoznave.Motor {
        override fun manjka() = false
        override fun odpri(dogodki: VodenjeRazpoznave.Dogodki): VodenjeRazpoznave.Seja {
            odprtih++
            return object : VodenjeRazpoznave.Seja {
                override val zvok = ByteArrayOutputStream()
                override fun zapri() {}
            }
        }
        override fun kasneje(ms: Long, opravilo: () -> Unit) { if (ms == 0L) opravilo() }
    }
    private val manjka = GovorLupine.sporocilo(GovorLupine.Stanje.ODPOVED, GovorLupine.MANJKA)

    private fun seja(lokalna: Boolean) = RazpoznavaSeje(motor, lokalna) { poslano += it }

    @Test fun `seja racunalnika razpoznave ne zazene`() {
        val s = seja(lokalna = false)
        s.zvok(ByteArray(640)); s.ukaz(true)
        assertEquals(0 to listOf(manjka), odprtih to poslano)
    }

    @Test fun `lokalna seja jo zazene, zaprta pa ne vec`() {
        val s = seja(lokalna = true)
        s.ukaz(true)
        assertEquals(1, odprtih)
        s.zapri(); s.ukaz(true)
        assertEquals(1 to listOf(manjka), odprtih to poslano)
        s.ukaz(false)
    }
}
