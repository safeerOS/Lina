package si.safeer.lina.protocol

/**
 * Kdaj mora biti mikrofon telefona med klicem utisan.
 * Lastnik 22. 11. in 4. 12. 2026: ko klic prevzame Lina, mora biti mikrofon izklopljen
 * (tudi ce sistem ob call.answer() mikrofon odklopi in v obeh poteh: samostojno in racunalnik);
 * vklopi se sele, ko uporabnik klikne Sprejmi ali Prevzemi klic oziroma po koncu Lininega klica.
 * Izjema (22. 12. 2026): dokler uporabnik sam govori v drugem klicu, mora biti slisan, tudi ce Linin klic caka na liniji.
 */
object MicMutePolicy {
    data class CallState(
        val callId: String,
        val ownedByLina: Boolean,
        val announcedByLina: Boolean,
        val answeringByLina: Boolean = false,
        val manual: Boolean,
        val phase: TakeoverPhase,
        /** Klic je na cakanju; faza je tudi takrat ACTIVE. */
        val held: Boolean = false,
    )

    fun callNeedsMute(call: CallState): Boolean =
        !call.manual &&
            call.phase != TakeoverPhase.ENDED &&
            (call.ownedByLina || call.announcedByLina || call.answeringByLina)

    /** Uporabnik govori v svojem klicu: dvignil je drugega (npr. povratni klic centra za klic v sili) ali ga je poklical sam. */
    fun userTalks(calls: Collection<CallState>): Boolean =
        calls.any { it.phase == TakeoverPhase.ACTIVE && !it.held && !callNeedsMute(it) }

    fun shouldMute(calls: Collection<CallState>, mutePrefEnabled: Boolean = true): Boolean =
        mutePrefEnabled && !userTalks(calls) && calls.any(::callNeedsMute)

    /**
     * Ob sistemskem dogodku onCallAudioStateChanged: ce Linin klic rabi utisanje in je sistem mikrofon
     * odklopil (npr. Samsung IncomingCallAnswered ob call.answer()), ga je treba znova utisati.
     */
    fun enforceOnAudioStateChanged(
        systemMuted: Boolean,
        calls: Collection<CallState>,
        mutePrefEnabled: Boolean = true,
    ): Boolean = !systemMuted && shouldMute(calls, mutePrefEnabled)

    /** Ali po uporabnikovem kliku Sprejmi / Prevzemi za [exceptCallId] ostane se drug Linin klic. */
    fun shouldUnmuteOnManualControl(
        calls: Collection<CallState>,
        exceptCallId: String,
        mutePrefEnabled: Boolean = true,
    ): Boolean {
        if (!mutePrefEnabled) return true
        return calls.none { it.callId != exceptCallId && callNeedsMute(it) }
    }
}
