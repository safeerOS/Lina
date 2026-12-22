package si.safeer.lina.telecom

import android.content.Context
import android.media.AudioManager
import android.telecom.Call
import si.safeer.lina.protocol.AudioCallState
import si.safeer.lina.protocol.CallLineFacts
import si.safeer.lina.protocol.LineCall
import si.safeer.lina.protocol.TakeoverPhase
import si.safeer.lina.protocol.TelecomPhase

/**
 * Dejstva o liniji iz Telecoma. En vir za storitev klicev in za zajem: start preveri
 * isti pogoj kot CallAudioPolicy tik pred klicem lupine in po njem (N11-2).
 */
object CallLine {
    /** Posnetek registra. Vse odlocitve nad njim so v CallLineFacts (protocol, s preizkusi). */
    fun snapshot(): List<LineCall> = CallRegistry.snapshot().map { entry ->
        LineCall(
            entry.callId,
            LinaCallGate.isOwned(entry.callId),
            CallRegistry.androidState(entry.call),
            rejectedBusy = CallRegistry.wasBusyRejected(entry.callId),
        )
    }

    fun audioState(call: Call): AudioCallState = CallLineFacts.audioState(CallRegistry.androidState(call))

    fun hasOtherLiveCall(exceptCallId: String): Boolean = CallLineFacts.otherLive(snapshot(), exceptCallId)

    /**
     * Uporabnik govori v drugi aplikaciji (WhatsApp, Teams ...). Tega klica InCallService ne dobi, pove ga samo nacin zvoka. Na napravi se ni
     * izmerjeno (22. 12. 2026): med zvonjenjem lahko nacin zvoka doloca Telecom in klica aplikacije, ki je z njim ne povezuje, ne vidimo.
     * TelecomManager.isInCall ni primeren: steje tudi klic, ki samo zvoni, zato Lina ne bi dvignila nobenega.
     */
    fun klicDrugeAplikacije(context: Context): Boolean =
        context.getSystemService(AudioManager::class.java)?.mode == AudioManager.MODE_IN_COMMUNICATION

    /** Klic, ki Lininemu klicu zasede linijo. Dohodni klic, ki samo zvoni, je ne zasede. */
    fun blocksCapture(exceptCallId: String): Boolean = CallLineFacts.blocksCapture(snapshot(), exceptCallId)

    fun permitsCapture(callId: String): Boolean = CallLineFacts.permitsCapture(snapshot(), callId)

    /** Klic vodi Lina in tece (tudi na cakanju ali med zvonjenjem drugega): zaprta zvocna pot takrat ni konec pogovora z modelom. */
    fun linaVodi(callId: String): Boolean =
        LinaCallGate.isOwned(callId) && CallRegistry.get(callId)?.let { TelecomPhase.phase(CallRegistry.androidState(it)) } == TakeoverPhase.ACTIVE
}
