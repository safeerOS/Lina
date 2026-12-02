package si.safeer.lina.protocol

/**
 * Naloga 89: Android po `adb_allowed_connection_time` (privzeto 7 dni) sam odstrani kljuc brezzicnega odpravljanja napak.
 * AOSP (AdbDebuggingManager, Android 14 in 16): cas kljuca nastavi onPairingResult (seznanitev); povezava prek Wi-Fi TLS
 * (sporocilo WE z vrsto WIFI -> MSG_WIFI_DEVICE_CONNECTED) ga NE osvezi, dnevna naloga osvezi samo mConnectedKeys (USB/klasicni).
 * Zato kljuca s povezavo ne moremo ohranjati: priblizno dan pred iztekom opomnimo, ob izgubi ali izklopu takoj obvestimo.
 * Brez dovoljenja za obvestila (Android 13+) ostane samo napis v aplikaciji; dovoljenje Lina zahteva ob seznanitvi.
 * JobScheduler periodo lahko zamakne (Doze), zato ob vsakem odprtju Line preverba tece tudi takoj.
 */
object AdbPairingWatch {
    /** Settings.Global.DEFAULT_ADB_ALLOWED_CONNECTION_TIME. */
    const val DEFAULT_ALLOWED_MS = 604_800_000L
    const val DAY_MS = 86_400_000L
    /** Opomnik toliko pred iztekom; naloga tece na PERIOD_MS (sistem jo lahko zamakne), cilj je vsaj 12 h pred iztekom. */
    const val WARN_BEFORE_MS = DAY_MS
    const val PERIOD_MS = 12 * 3_600_000L

    enum class Verdict { QUIET, WIRELESS_OFF, UNKNOWN_AGE, EXPIRES_SOON, EXPIRED }

    data class Facts(
        val watchOn: Boolean,
        val paired: Boolean,
        /** 0 = ni znano (seznanjeno pred to razlicico Line). */
        val pairedAtMs: Long,
        /** Vrednost nastavitve; 0 = Android kljucev ne odstranjuje. */
        val allowedMs: Long,
        val wirelessOn: Boolean,
        val nowMs: Long,
        /** Android brezzicno sam izklopi ob izgubi ali menjavi Wi-Fi (AdbDebuggingManager A16 650-693): brez Wi-Fi ni opozorila. */
        val onWifi: Boolean = true,
    )

    /** Kot AdbKeyStore.getAllowedConnectionTime: brez vrednosti ali neberljivo = privzeto. */
    fun allowedMs(raw: String?): Long = raw?.trim()?.toLongOrNull() ?: DEFAULT_ALLOWED_MS

    fun verdict(f: Facts): Verdict {
        if (!f.watchOn || !f.paired) return Verdict.QUIET
        // Kot AdbKeyStore.filterOutOldKeys: 0 = brez izteka; vsaka druga vrednost (tudi negativna) velja.
        val known = f.allowedMs != 0L && f.pairedAtMs > 0L
        if (known) {
            val end = f.pairedAtMs + f.allowedMs
            // isKeyAuthorized: dovoljeno le, ce now < zadnja + dovoljeno.
            if (f.nowMs >= end) return Verdict.EXPIRED
            if (f.nowMs >= end - WARN_BEFORE_MS) return Verdict.EXPIRES_SOON
        }
        // Izklop pred neznano starostjo: enkratni opomnik ne sme za vedno skriti izklopa.
        if (!f.wirelessOn) return if (f.onWifi) Verdict.WIRELESS_OFF else Verdict.QUIET
        if (f.allowedMs != 0L && !known) return Verdict.UNKNOWN_AGE
        return Verdict.QUIET
    }

    /** Isto stanje iste seznanitve obvesti enkrat; QUIET pozabi, da naslednji izklop spet obvesti. */
    fun noticeKey(v: Verdict, pairedAtMs: Long): String? = if (v == Verdict.QUIET) null else "$v:$pairedAtMs"

    fun shouldNotify(v: Verdict, pairedAtMs: Long, lastKey: String?): Boolean {
        val key = noticeKey(v, pairedAtMs) ?: return false
        return key != lastKey
    }

    // EXPIRED je samo izracun ure in seznanitve NE pozabi: AOSP za Android 17 in adbd ni preverjen, napacna predpostavka bi vsakih
    // 7 dni pokvarila delujoco seznanitev. Pozabi jo samo dejanska zavrnitev (AdbPairingRequiredException v ShellLauncher).

    /**
     * Zagon lupine je vrnil AdbPairingRequiredException. Uporabnik izve takoj, ce je bila Lina prej seznanjena
     * (prej je ShellLauncher le tiho postavil paired=false). Stikalo tega ne izklopi: izguba ni nikoli tiha.
     */
    fun notifyOnPairingRequired(wasPaired: Boolean, pairedAtMs: Long, nowMs: Long): Boolean =
        // Tik po seznanitvi PairingService ze pokaze pair_rejected; »Android je odstranil« bi bilo neresnicno (slepi pregled 2, 2.2).
        wasPaired && !(pairedAtMs > 0L && nowMs - pairedAtMs in 0 until PAIRING_GRACE_MS)

    const val PAIRING_GRACE_MS = 120_000L

    /**
     * Izvozena aktivnost sprejme akcijo iz obvestila le z zetonom, ki ga nosi samo Linina PendingIntent (slepi pregled n89, 2).
     * Brez zetona ali s prazno vrednostjo nikoli; primerjava v konstantnem casu.
     */
    fun acceptsNoticeIntent(received: String?, expected: String): Boolean =
        !received.isNullOrEmpty() && expected.isNotEmpty() && SecretCompare.equals(received, expected)

    /** Stevilo dni za stavek ob seznanitvi; null = Android ne odstranjuje (0) ali manj kot dan. */
    // shortcut: pod enim dnem (preizkusna vrednost) stavka z dnevi ni, takrat velja splosni stavek.
    fun daysForNote(allowedMs: Long): Long? = if (allowedMs < DAY_MS) null else (allowedMs + DAY_MS / 2) / DAY_MS
}
