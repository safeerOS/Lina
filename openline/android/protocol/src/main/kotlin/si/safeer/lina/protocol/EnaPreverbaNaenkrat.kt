package si.safeer.lina.protocol

import java.util.concurrent.atomic.AtomicInteger

/**
 * NALOGA-113b (CodeRabbit 3, TajnicaZdravje.vOzadju): ena preverba zdravja naenkrat; zahteva med tekom se ne izgubi.
 * Eno stanje za lastnistvo delavca in cakajoco zahtevo (prej dve zastavici: zahteva med »ni vec zahtev« in sprostitvijo se je
 * izgubila). Zahteva pride do tekocega delavca ALI zazene novega. [predSprostitvijo] = samo za preizkus.
 */
class EnaPreverbaNaenkrat(private val predSprostitvijo: () -> Unit = {}) {
    private companion object { const val PROSTO = 0; const val TECE = 1; const val TECE_IN_ZAHTEVA = 2 }
    private val stanje = AtomicInteger(PROSTO)

    /** true = klicatelj mora zagnati delavca ([teci]); false = zahteva je pripeta tekocemu delavcu. */
    fun zahtevaj(): Boolean {
        while (true) {
            when (stanje.get()) {
                PROSTO -> if (stanje.compareAndSet(PROSTO, TECE)) return true
                TECE -> if (stanje.compareAndSet(TECE, TECE_IN_ZAHTEVA)) return false
                else -> return false
            }
        }
    }

    /** Delavec: izvaja [delo], dokler so zahteve; izjema dela ne pusti zaklenjenega stanja. */
    fun teci(delo: () -> Unit) {
        while (true) {
            runCatching(delo)
            predSprostitvijo()
            if (stanje.compareAndSet(TECE, PROSTO)) return
            stanje.set(TECE) // bila je TECE_IN_ZAHTEVA: samo delavec jo spremeni nazaj
        }
    }
}
