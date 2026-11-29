package si.safeer.lina.protocol

/**
 * Naloga 93 (prednost 1): libadb-android 3.1.1 hrani SSLContext v staticnem polju `SslUtils.sslContext` (javap: getSslContext
 * vrne shranjenega, ce ni null). Prvi par kljucev v procesu zato ostane za VSE TLS povezave in seznanitve, PairingConnectionCtx
 * pa adbd v PeerInfo poslje javni kljuc TRENUTNEGA para. Po GatewayAdbManager.forget() (Ustavi in pocisti) v istem procesu adbd
 * vpise nov kljuc, TLS pa predstavi starega -> SSLV3_ALERT_CERTIFICATE_UNKNOWN takoj po uspesni seznanitvi (Samsung 29. 11. 2026
 * 22:45:48 in 22:49:20, dokaz v dnevniki/n93-dokaz). Vsiljena ustavitev Line je to doslej popravila (nov proces).
 */
object AdbTlsIdentity {
    const val SSL_UTILS = "io.github.muntashirakon.adb.SslUtils"
    const val FIELD = "sslContext"

    /** Pozabi predpomnjeni SSLContext, da naslednja povezava vzame trenutni kljuc. true = polje obstaja, je staticno in je null. */
    fun resetCachedContext(loader: ClassLoader?, className: String = SSL_UTILS, field: String = FIELD): Boolean = runCatching {
        val f = Class.forName(className, false, loader).getDeclaredField(field)
        if (!java.lang.reflect.Modifier.isStatic(f.modifiers)) return false
        f.isAccessible = true
        f.set(null, null)
        f.get(null) == null
    }.getOrDefault(false)

    /**
     * Kljuc je bil v tem procesu zamenjan, predpomnilnika pa ni bilo mogoce pozabiti (nova razlicica knjiznice): seznanitev bi
     * spet "uspela" in povezava padla. Takrat seznanitve ne zacnemo, ampak glasno povemo, da je treba Lino zapreti.
     */
    fun mustRestartBeforePairing(keyRotatedInProcess: Boolean, cacheReset: Boolean): Boolean = keyRotatedInProcess && !cacheReset

    /** Zamiki ponovnih poskusov povezave po USPESNI seznanitvi (adbd lahko kljuc vpise asinhrono). */
    val RETRY_AFTER_PAIR_MS = longArrayOf(500, 1_000, 2_000, 4_000)

    /**
     * Zagon lupine po uspesni seznanitvi: zavrnitev kljuca (pairingRequired) ponovi z zamiki, drugih izidov ne.
     * Vrne zadnji izid; klicatelj ga nikoli ne sme prikazati kot "seznanitev ni bila sprejeta".
     */
    fun <R> launchAfterPair(attempt: () -> R, pairingRequired: (R) -> Boolean, sleep: (Long) -> Unit): R {
        var r = attempt()
        for (d in RETRY_AFTER_PAIR_MS) {
            if (!pairingRequired(r)) return r
            sleep(d)
            r = attempt()
        }
        return r
    }

    enum class PairMessage { READY, READY_HELD, ACCEPTED_BUT_REFUSED, NEEDS_WIFI, FAILED }

    /**
     * Sporocilo po USPESNI seznanitvi. Zavrnitev povezave tu ni "ni sprejeto" (Android je Lino ze dodal med Seznanjene naprave),
     * ampak ACCEPTED_BUT_REFUSED: seznanitev ostane zapisana, uporabnik dobi pot naprej (zapri in odpri Lino).
     */
    fun messageAfterPair(running: Boolean, held: Boolean, pairingRequired: Boolean, needsWifi: Boolean): PairMessage = when {
        running -> PairMessage.READY
        held -> PairMessage.READY_HELD
        pairingRequired -> PairMessage.ACCEPTED_BUT_REFUSED
        needsWifi -> PairMessage.NEEDS_WIFI
        else -> PairMessage.FAILED
    }

    /** Takoj po uspesni seznanitvi zavrnitev ne sme pobrisati zapisa o seznanitvi (prej KEY_PAIRED=false + pair_rejected). */
    fun keepPairedOnRefusal(justPaired: Boolean): Boolean = justPaired
}
