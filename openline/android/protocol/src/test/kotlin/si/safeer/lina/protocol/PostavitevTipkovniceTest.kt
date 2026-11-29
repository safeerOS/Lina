package si.safeer.lina.protocol

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class PostavitevTipkovniceTest {
    private val nav = 312 // Samsung SM-S931B: navBar [0,2028][1080,2340]

    @Test
    fun skritaTipkovnicaVnosNaDnuInMeniViden() {
        assertEquals(PostavitevTipkovnice.Postavitev(0, true), PostavitevTipkovnice.izInsetov(37, imeVidna = false, imeSpodaj = 0, navSpodaj = nav))
        assertEquals(PostavitevTipkovnice.Postavitev(0, true), PostavitevTipkovnice.izInsetov(37, imeVidna = true, imeSpodaj = 0, navSpodaj = nav))
    }

    @Test
    fun odprtaTipkovnicaDvigneVnosInSkrijeMeni() {
        // Izmerjeno: composer [36,900][1044,1290] -> tipkovnica od 1290 do 2340 = 1050 px
        assertEquals(PostavitevTipkovnice.Postavitev(1050, false), PostavitevTipkovnice.izInsetov(37, imeVidna = true, imeSpodaj = 1050, navSpodaj = nav))
    }

    @Test
    fun plavajocaAliRazdeljenaTipkovnicaNiNaDnu() {
        assertEquals(PostavitevTipkovnice.Postavitev(0, true), PostavitevTipkovnice.izInsetov(37, imeVidna = true, imeSpodaj = nav, navSpodaj = nav))
    }

    @Test
    fun doAndroida14ZaslonZmanjsaSistem() {
        assertEquals(PostavitevTipkovnice.Postavitev(0, true), PostavitevTipkovnice.izInsetov(34, imeVidna = true, imeSpodaj = 1050, navSpodaj = nav))
    }

    @Test
    fun appUporabljaEnVirInPonovniIzracun() {
        val d = File("../app/src/main/kotlin/si/safeer/lina/DialerActivity.kt").readText()
        assertTrue("PostavitevTipkovnice.izInsetov(" in d, "en vir resnice")
        assertTrue("setWindowInsetsAnimationCallback" in d && "onEnd" in d, "ponovni izracun ob koncu animacije")
        assertTrue("rootWindowInsets" in d, "izracun iz trenutnih insetov, ne iz zapomnjenega stanja")
        assertTrue("onWindowFocusChanged" in d)
        assertTrue("SistemskeVrstice.visinaTipkovnice(" !in d, "stari izracun brez navigacijske vrstice ne sme ostati")
    }
}
