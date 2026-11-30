package si.safeer.lina.protocol

/**
 * Ponovni zagon zajema in vticnice.
 * Po omejenem stevilu poskusov se stanje pocisti. Zanke ni.
 */
object AudioWatchdog {
    const val MAX_ATTEMPTS = 3

    /** Po toliko casu brez napake se stevec napak ponastavi (vec kot zagata UplinkPacer.STALL_MS + cakanje 1 s). */
    const val HEALTHY_MS = 30_000L

    enum class Action { RETRY, STOP }

    /** attempt je 1 ob prvi napaki. Ob MAX_ATTEMPTS in cez je STOP (pocisti, ne zaganjaj znova). */
    fun afterFailure(attempt: Int, maxAttempts: Int = MAX_ATTEMPTS): Action =
        if (attempt in 1 until maxAttempts) Action.RETRY else Action.STOP

    fun releasesSession(action: Action): Boolean = action == Action.STOP

    /**
     * Napake ene seje zvoka (NALOGA-98d, T5). Po [healthyMs] brez napake se stevec ponastavi: kratke prekinitve, locene
     * z delovanjem, ne koncajo zvoka do konca klica. Ne ob onOpen: vticnica, ki se odpre in takoj pade, bi se ponavljala brez konca.
     */
    class FaultCounter(private val healthyMs: Long = HEALTHY_MS, private val maxAttempts: Int = MAX_ATTEMPTS) {
        private var faults = 0
        private var lastFaultMs = 0L

        @Synchronized
        fun onFault(nowMs: Long): Action {
            if (faults > 0 && nowMs - lastFaultMs >= healthyMs) faults = 0
            lastFaultMs = nowMs
            faults += 1
            return afterFailure(faults, maxAttempts)
        }
    }
}
