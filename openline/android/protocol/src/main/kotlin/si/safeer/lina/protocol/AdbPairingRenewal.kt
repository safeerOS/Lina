package si.safeer.lina.protocol

import java.security.SecureRandom

/**
 * Naloga 94: Lina sama obnovi seznanitev svojega kljuca ADB, preden jo Android po `adb_allowed_connection_time` odstrani.
 * AOSP 14/16 (AdbDebuggingManager): cas kljuca osvezi samo onPairingResult (A16 1410-1437), povezava ne (POROCILO-89).
 * Lupina (uid shell, MANAGE_DEBUGGING, Shell manifest A14:508) odpre seznanjanje z geslom, ki ga izbere Lina
 * (IAdbManager.enablePairingByQrCode, AdbService A14:403, A16:368), Lina najde vrata po mDNS pod svojim imenom storitve,
 * se seznani na 127.0.0.1 in lupina seznanjanje takoj zapre (disablePairing). Kode iz sistema ni treba brati.
 * Platforma sama ne omeji: preverbe Wi-Fi (MSG_PAIR_QR_CODE je nima), casa odprtja (native_pairing_wait nima roka) in
 * dvojnega odprtja (prepise mPairingThread brez preklica) - to dela ta modul.
 * NEPREVERJENO na napravi: ali libadb sprejme geslo QR kot kodo, ali mDNS na istem telefonu vidi to storitev.
 */
object AdbPairingRenewal {
    /** Pri 7 dneh: obnova po 5 dneh (dva dni rezerve za zamaknjene naloge JobSchedulerja in neuspehe). */
    private const val RENEW_NUM = 5L
    private const val RENEW_DEN = 7L
    /**
     * Najvec en poskus na toliko (odprtja Line ne smejo vsakic odpirati vrat). Kratko, ker napadalec v Wi-Fi lahko posamezen
     * poskus pokvari (slepi pregled 94, 5). Poskuse sprozita naloga na 12 h in odprtje Line, zato je med 5. in 7. dnem le
     * nekaj poskusov: vztrajen napadalec v istem Wi-Fi obnovo lahko prepreci (ostane opomnik naloge 89).
     */
    const val RETRY_MS = 30 * 60_000L
    /** Najdaljse odprtje seznanjanja; cuvaj v lupini ga zapre, tudi ce Lina umre. */
    const val WINDOW_MS = 20_000L
    /**
     * Po toliko zaporednih neuspehih obnova do nove seznanitve ne odpira vec vrat (telefon, kjer pot ne dela, ali napadalec):
     * velja opomnik naloge 89. Preklice obSeznanitvi.
     */
    const val MAX_FAILURES = 6
    const val DISCOVER_MS = 8_000L
    const val PASSWORD_LENGTH = 24
    private const val NAME_PREFIX = "lina-"
    private const val NAME_RANDOM = 10
    private val NAME_RE = Regex("^lina-[a-z0-9]{$NAME_RANDOM}$")
    private val PASSWORD_RE = Regex("^[A-Za-z0-9]{$PASSWORD_LENGTH}$")
    private const val NAME_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"
    private const val PASSWORD_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    const val OP_OPEN = "pair-open"
    const val OP_CLOSE = "pair-close"

    enum class Decision { RENEW, WAIT, OFF }

    enum class Outcome { RENEWED, OPEN_FAILED, NOT_FOUND, PAIR_FAILED }

    data class Facts(
        val enabled: Boolean,
        val paired: Boolean,
        val lost: Boolean,
        /** 0 = ni znano. */
        val pairedAtMs: Long,
        val allowedMs: Long,
        /** adb_wifi_enabled == 1: Android ga drzi vklopljenega samo v omrezju, ki ga je uporabnik potrdil (A16 650-693). */
        val wirelessOn: Boolean,
        val onWifi: Boolean,
        val shellRunning: Boolean,
        /** Klic v teku ali seznanjanje, ki ga je odprl kdo drug (uporabnik v Nastavitvah, PairingService): ne odpiraj. */
        val busy: Boolean,
        /** Zaporedni neuspehi od zadnje uspesne seznanitve. */
        val failures: Int,
        val lastAttemptMs: Long,
        val nowMs: Long,
    )

    class Secret(val name: String, val password: String) {
        override fun equals(other: Any?) = other is Secret && other.name == name && SecretCompare.equals(other.password, password)
        override fun hashCode() = name.hashCode()
        override fun toString() = "Secret($name)"
    }

    /** null = Android kljuca ne odstranjuje (0) ali ga odstrani takoj (negativno): obnova ne pomaga. */
    fun nextAt(pairedAtMs: Long, allowedMs: Long): Long? {
        if (allowedMs <= 0L) return null
        if (pairedAtMs <= 0L) return 0L
        // najvec 5/7 Long.MAX_VALUE: s casom seznanitve (> 0, realna ura) se ne prelije (preizkus z Long.MAX_VALUE)
        return pairedAtMs + allowedMs / RENEW_DEN * RENEW_NUM + allowedMs % RENEW_DEN * RENEW_NUM / RENEW_DEN
    }

    fun decide(f: Facts): Decision {
        if (!f.enabled || !f.paired || f.lost) return Decision.OFF
        val at = nextAt(f.pairedAtMs, f.allowedMs) ?: return Decision.OFF
        if (f.failures >= MAX_FAILURES) return Decision.OFF
        if (!f.onWifi || !f.wirelessOn || !f.shellRunning || f.busy) return Decision.WAIT
        val since = f.nowMs - f.lastAttemptMs
        // poskus v prihodnosti (ura premaknjena nazaj) ne ustavi obnove za vedno
        if (f.lastAttemptMs > 0L && since in 0 until RETRY_MS) return Decision.WAIT
        return if (f.nowMs >= at) Decision.RENEW else Decision.WAIT
    }

    fun newSecret(random: SecureRandom): Secret {
        fun pick(alphabet: String, n: Int) = buildString { repeat(n) { append(alphabet[random.nextInt(alphabet.length)]) } }
        return Secret(NAME_PREFIX + pick(NAME_ALPHABET, NAME_RANDOM), pick(PASSWORD_ALPHABET, PASSWORD_LENGTH))
    }

    fun validName(s: String?): Boolean = s != null && NAME_RE.matches(s)

    fun validPassword(s: String?): Boolean = s != null && PASSWORD_RE.matches(s)

    /** Polji imata samo crke, stevke in '-', zato JSON brez ubezanja. */
    fun openRequest(s: Secret): String = """{"op":"$OP_OPEN","ime":"${s.name}","geslo":"${s.password}"}"""

    fun parseOpen(raw: String?): Secret? {
        if (raw == null) return null
        if (Regex("\"op\"\\s*:\\s*\"([^\"]*)\"").find(raw)?.groupValues?.get(1) != OP_OPEN) return null
        val name = Regex("\"ime\"\\s*:\\s*\"([^\"]*)\"").find(raw)?.groupValues?.get(1)
        val password = Regex("\"geslo\"\\s*:\\s*\"([^\"]*)\"").find(raw)?.groupValues?.get(1)
        if (!validName(name) || !validPassword(password)) return null
        return Secret(name!!, password!!)
    }

    interface Steps {
        fun open(secret: Secret): Boolean
        fun findPort(secret: Secret, timeoutMs: Long): Int?
        fun pair(port: Int, secret: Secret): Boolean
        /** Vedno, tudi ce odprtje ni potrjeno (odgovor se je lahko izgubil). */
        fun close()
    }

    fun run(steps: Steps, secret: Secret): Outcome {
        try {
            if (!steps.open(secret)) return Outcome.OPEN_FAILED
            val port = steps.findPort(secret, DISCOVER_MS)?.takeIf { it in 1..65_535 } ?: return Outcome.NOT_FOUND
            return if (steps.pair(port, secret)) Outcome.RENEWED else Outcome.PAIR_FAILED
        } finally {
            steps.close()
        }
    }

    /**
     * Stanje v lupini: najvec eno odprto seznanjanje, cuvaj ga po WINDOW_MS zapre. now = monotona ura (elapsedRealtime).
     * Zaprto je sele, ko klic disablePairing ni vrgel izjeme (slepi pregled 94, 1 in 2); sistem sporocilo obdela asinhrono,
     * zato to ni dokaz, da je nit seznanjanja res koncana.
     */
    class Window(private val now: () -> Long) {
        private var openedAt = 0L
        private var open = false

        @Synchronized
        fun tryOpen(): Boolean {
            if (open) return false
            open = true
            openedAt = now()
            return true
        }

        @Synchronized
        fun overdue(): Boolean {
            if (!open) return false
            val d = now() - openedAt
            // ura nazaj (negativna razlika) steje kot pretek, nikoli kot »se odprto za vedno«
            return d < 0 || d >= WINDOW_MS
        }

        @Synchronized
        fun isOpen(): Boolean = open

        @Synchronized
        fun close() { open = false }
    }
}
