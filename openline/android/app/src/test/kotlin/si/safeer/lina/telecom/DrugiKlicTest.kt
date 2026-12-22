package si.safeer.lina.telecom

import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.telecom.Call
import org.junit.After
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import si.safeer.lina.protocol.CommandAction
import si.safeer.lina.protocol.GatewayCommand
import si.safeer.lina.protocol.TelecomPhase
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Telefon zmore en klic naenkrat: dokler Lina vodi svojega, drugega ne dvigne, tudi v 24 urah po klicu v sili, ko zasedenega znaka ni. */
class DrugiKlicTest {
    private val klici = ArrayList<Call>()

    /** Dohodni klic v pravem registru; [linin] = Lina ga je dvignila, sicer je najavljen in caka na ukaz za dvig. */
    private fun klic(stanje: Int, linin: Boolean): Pair<String, Call> {
        val podrobnosti = mock(Call.Details::class.java)
        val c = mock(Call::class.java)
        `when`(c.details).thenReturn(podrobnosti)
        @Suppress("DEPRECATION") `when`(c.state).thenReturn(stanje)
        klici += c
        val id = CallRegistry.register(c).callId
        LinaCallGate.announce(id)
        if (linin) assertTrue(LinaCallGate.beginAnswer(id) && LinaCallGate.confirmOwnedOnActive(id))
        return id to c
    }

    @After fun pocisti() { for (c in klici) CallRegistry.remove(c)?.let(LinaCallGate::clear) }

    /** Razlog zavrnitve ukaza ANSWER (racunalnik ali lokalni prehod). */
    private fun dvigni(id: String, t: LazniTelefon = LazniTelefon()): String? {
        var izid: CallCommandController.Result? = null
        mockStatic(Looper::class.java).use {
            mockConstruction(Handler::class.java) { h, _ -> `when`(h.post(any())).thenAnswer { it.getArgument<Runnable>(0).run(); true } }.use {
                CallCommandController(t.ctx).handle(GatewayCommand("u1", id, CommandAction.ANSWER)) { r -> izid = r }
            }
        }
        return izid!!.error
    }

    @Test fun `drugi klic med Lininim ni prevzet ne po izteku zvonjenja ne na ukaz`() {
        val (a, _) = klic(TelecomPhase.STATE_ACTIVE, linin = true)
        val (b, drugi) = klic(TelecomPhase.STATE_RINGING, linin = false)
        assertTrue(CallLine.hasOtherLiveCall(b))
        assertEquals("would_hold_user_call", dvigni(b))
        verify(drugi, never()).answer(anyInt())
        // drugi klic zvoni: Linin prvi ga vidi kot do zdaj
        assertTrue(CallLine.hasOtherLiveCall(a))
    }

    /** Klica druge aplikacije ni v registru, pove ga nacin zvoka; ukaz racunalnika uporabnika ne sme vreci iz pogovora. */
    @Test fun `ukaz za dvig med klicem druge aplikacije je zavrnjen`() {
        val (b, zvoni) = klic(TelecomPhase.STATE_RINGING, linin = false)
        val t = LazniTelefon()
        val zvok = mock(AudioManager::class.java)
        `when`(t.ctx.getSystemService(AudioManager::class.java)).thenReturn(zvok)
        `when`(zvok.mode).thenReturn(AudioManager.MODE_IN_COMMUNICATION)
        assertEquals("would_hold_user_call", dvigni(b, t))
        verify(zvoni, never()).answer(anyInt())
        for (nacin in listOf(AudioManager.MODE_NORMAL, AudioManager.MODE_RINGTONE, AudioManager.MODE_IN_CALL)) {
            `when`(zvok.mode).thenReturn(nacin)
            assertEquals("line_not_allowed", dvigni(b, t), "$nacin")
        }
    }

    /** SDK_INT je v preizkusu 0: veje za Android 12 in novejse sicer ne izvede nihce. */
    @Test fun `stanje klica je do Androida 11 v klicu, od Androida 12 v podrobnostih`() {
        val (_, c) = klic(TelecomPhase.STATE_RINGING, linin = false)
        `when`(c.details.state).thenReturn(TelecomPhase.STATE_ACTIVE)
        val stanja = listOf(29, 30, 31, 35).map { CallRegistry.androidState(c, it) }
        assertEquals(listOf(TelecomPhase.STATE_RINGING, TelecomPhase.STATE_RINGING, TelecomPhase.STATE_ACTIVE, TelecomPhase.STATE_ACTIVE), stanja)
    }

    @Test fun `en sam klic in klic po koncanem Lininem gresta naprej`() {
        val (b, _) = klic(TelecomPhase.STATE_RINGING, linin = false)
        assertFalse(CallLine.hasOtherLiveCall(b))
        assertEquals("line_not_allowed", dvigni(b), "ustavi ga sele naslednja preverba (linija SIM v preizkusu ni izbrana)")
        klic(TelecomPhase.STATE_DISCONNECTED, linin = true)
        assertFalse(CallLine.hasOtherLiveCall(b))
        assertEquals("line_not_allowed", dvigni(b))
    }
}
