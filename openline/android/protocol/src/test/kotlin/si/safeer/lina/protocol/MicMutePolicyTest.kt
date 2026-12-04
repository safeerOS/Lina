package si.safeer.lina.protocol

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class MicMutePolicyTest {
    private fun call(
        id: String = "c1",
        owned: Boolean = false,
        announced: Boolean = false,
        answering: Boolean = false,
        manual: Boolean = false,
        phase: TakeoverPhase = TakeoverPhase.ACTIVE,
    ) = MicMutePolicy.CallState(
        callId = id,
        ownedByLina = owned,
        announcedByLina = announced,
        answeringByLina = answering,
        manual = manual,
        phase = phase,
    )

    @Test
    fun `mikrofon je utisan v vseh fazah Lininega prevzema dokler uporabnik ne prevzame`() {
        assertTrue(MicMutePolicy.shouldMute(listOf(call(announced = true, phase = TakeoverPhase.RINGING))))
        assertTrue(MicMutePolicy.shouldMute(listOf(call(answering = true, phase = TakeoverPhase.RINGING))))
        assertTrue(MicMutePolicy.shouldMute(listOf(call(owned = true, phase = TakeoverPhase.ACTIVE))))
        assertFalse(MicMutePolicy.shouldMute(listOf(call(owned = true, phase = TakeoverPhase.ENDED))))
        assertFalse(MicMutePolicy.shouldMute(listOf(call(owned = false, announced = false, manual = false))))
        assertFalse(MicMutePolicy.shouldMute(listOf(call(owned = true)), mutePrefEnabled = false))
    }

    @Test
    fun `Samsung unmute ob answer ponovno utisa mikrofon, ko je klic Linin`() {
        val activeLina = listOf(call(owned = true, phase = TakeoverPhase.ACTIVE))
        val answeringLina = listOf(call(answering = true, phase = TakeoverPhase.RINGING))
        assertTrue(MicMutePolicy.enforceOnAudioStateChanged(systemMuted = false, activeLina))
        assertTrue(MicMutePolicy.enforceOnAudioStateChanged(systemMuted = false, answeringLina))
        assertFalse(MicMutePolicy.enforceOnAudioStateChanged(systemMuted = true, activeLina))

        val manual = listOf(call(owned = true, manual = true, phase = TakeoverPhase.ACTIVE))
        assertFalse(MicMutePolicy.enforceOnAudioStateChanged(systemMuted = false, manual))
    }

    @Test
    fun `rocni Sprejmi ali Prevzemi odutisa mikrofon razen ce tece drug Linin klic`() {
        assertTrue(
            MicMutePolicy.shouldUnmuteOnManualControl(
                calls = listOf(call(id = "c1", owned = true, manual = true)),
                exceptCallId = "c1",
            ),
        )
        assertFalse(
            MicMutePolicy.shouldUnmuteOnManualControl(
                calls = listOf(
                    call(id = "c1", manual = true),
                    call(id = "c2", owned = true, phase = TakeoverPhase.ACTIVE),
                ),
                exceptCallId = "c1",
            ),
        )
    }
}
