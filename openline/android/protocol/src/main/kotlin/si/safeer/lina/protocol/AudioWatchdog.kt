package si.safeer.lina.protocol

/**
 * Ponovni zagon zajema in vticnice.
 * Po omejenem stevilu poskusov se stanje pocisti. Zanke ni.
 */
object AudioWatchdog {
    const val MAX_ATTEMPTS = 3

    /**
     * Toliko casa mora biti vticnica odprta pred napako, da se stevec napak ponastavi (vec kot zagata UplinkPacer.STALL_MS +
     * cakanje 1 s). Cas zagate se steje zraven: vticnica, ki dela ~20 s in se nato zatakne, se steje za zdravo.
     */
    const val HEALTHY_MS = 30_000L

    enum class Action { RETRY, STOP }

    /** attempt je 1 ob prvi napaki. Ob MAX_ATTEMPTS in cez je STOP (pocisti, ne zaganjaj znova). */
    fun afterFailure(attempt: Int, maxAttempts: Int = MAX_ATTEMPTS): Action =
        if (attempt in 1 until maxAttempts) Action.RETRY else Action.STOP

    fun releasesSession(action: Action): Boolean = action == Action.STOP

    /**
     * Napake ene seje zvoka (NALOGA-98d, T5). Stevec se ponastavi samo, ce je bila vticnica pred napako odprta vsaj
     * [healthyMs]: kratke prekinitve, locene z delovanjem, ne koncajo zvoka do konca klica. Ne ob samem onOpen (vticnica, ki se
     * odpre in takoj pade, bi se ponavljala brez konca) in ne po samem casu (pocasno rokovanje).
     */
    class FaultCounter(private val healthyMs: Long = HEALTHY_MS, private val maxAttempts: Int = MAX_ATTEMPTS) {
        private var faults = 0
        private var openedAtMs: Long? = null

        /** Vticnica zvoka je odprta. */
        @Synchronized
        fun onOpen(nowMs: Long) {
            openedAtMs = nowMs
        }

        @Synchronized
        fun onFault(nowMs: Long): Action {
            // Samo cas, ko je bila vticnica odprta (zagato zazna UplinkPacer v STALL_MS); pocasno rokovanje ne ponastavi.
            val opened = openedAtMs
            if (opened != null && nowMs - opened >= healthyMs) faults = 0
            openedAtMs = null
            faults += 1
            return afterFailure(faults, maxAttempts)
        }
    }
}
