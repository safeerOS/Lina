package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class NapredniNaciniTest {
    @Test
    fun prepoznaVseTriNapredneNacineInNeSprozObNavadnemPogovoru() {
        assertTrue(NapredniNacini.jeN8n("Pripravi n8n avtomatizacijo za račune"))
        assertTrue(NapredniNacini.jeGlobokoRaziskovanje("Globoko razišči primarne vire za Android Keystore"))
        assertTrue(NapredniNacini.jeUiVizualizacija("Načrtuj mikro-interakcije in dizajn zaslona"))
        assertFalse(NapredniNacini.jeN8n("Kakšno je vreme?"))
        assertEquals("", NapredniNacini.zgradiKontekst("Kakšno je vreme?"))

        val k = NapredniNacini.zgradiKontekst("Globoko razišči n8n workflow in mikro-interakcije")
        assertTrue(k.contains("n8n avtomatizacije"))
        assertTrue(k.contains("Preverjena dejstva"))
        assertTrue(k.contains("150-250 ms"))

        assertTrue(NapredniNacini.jeCevovodIzdaje("Daj v CI na GitHub, preveri s CodeRabbit in naredi namestitveni paket"))
        assertFalse(NapredniNacini.jeCevovodIzdaje("Kako si danes?"))
        val kc = NapredniNacini.zgradiKontekst("Poženi cevovod izdaje s CodeRabbit")
        assertTrue(kc.contains("1-klik cevovod izdaje"))
        assertTrue(kc.contains("na telefonu ALI na racunalniku"))
    }
}
