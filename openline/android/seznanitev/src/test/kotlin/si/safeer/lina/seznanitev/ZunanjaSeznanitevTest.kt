package si.safeer.lina.seznanitev

import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * Seznanitev iz zunanjega namena je zavrnjena (0.2.38): vsako veljavno vabilo starega
 * formata httpgateway://pair iz zunanjega namena se zavrne, ne glede na to, od kod prihaja.
 * Brez popravka (stara politika: zunanje vabilo gre v dialog za seznanitev) bi razsodi
 * vrnila BREZ_VABILA in bi ta preizkus padel na prvem primeru.
 */
class ZunanjaSeznanitevTest {
    private val fp = "ab".repeat(32)
    private val vabilo = "httpgateway://pair?url=https://192.168.1.20:8787&code=K7QM4TZP&fp=$fp"

    @Test
    fun `veljavno zunanje vabilo se zavrne`() {
        assertEquals(OdlocitevZunanjeSeznanitve.ZAVRNJENO, ZunanjaSeznanitev.razsodi(vabilo))
    }

    @Test
    fun `zunanje vabilo z javnim naslovom se zavrne`() {
        // Razclenjevanje starega formata ne preverja zasebnosti naslova; zavrnitev velja za vsako
        // veljavno vabilo, ne samo za zasebni naslov.
        assertEquals(
            OdlocitevZunanjeSeznanitve.ZAVRNJENO,
            ZunanjaSeznanitev.razsodi("httpgateway://pair?url=https://example.com:8787&code=K7QM4TZP&fp=$fp"),
        )
    }

    @Test
    fun `brez vabila ni zavrnitve`() {
        assertEquals(OdlocitevZunanjeSeznanitve.BREZ_VABILA, ZunanjaSeznanitev.razsodi(null))
        assertEquals(OdlocitevZunanjeSeznanitve.BREZ_VABILA, ZunanjaSeznanitev.razsodi(""))
        assertEquals(OdlocitevZunanjeSeznanitve.BREZ_VABILA, ZunanjaSeznanitev.razsodi("tel:+38640123456"))
        assertEquals(OdlocitevZunanjeSeznanitve.BREZ_VABILA, ZunanjaSeznanitev.razsodi("https://example.com"))
        // Vabilo brez odtisa ni veljavno vabilo (stariOpenLine vrne null) in se prezre.
        assertEquals(
            OdlocitevZunanjeSeznanitve.BREZ_VABILA,
            ZunanjaSeznanitev.razsodi("httpgateway://pair?url=https://192.168.1.20:8787&code=K7QM4TZP"),
        )
        // Vabilo v1 gre po drugi poti (skener QR) in ga zunanji namen nikoli ni sprejel.
        assertEquals(
            OdlocitevZunanjeSeznanitve.BREZ_VABILA,
            ZunanjaSeznanitev.razsodi("$vabilo&v=1"),
        )
    }
}
