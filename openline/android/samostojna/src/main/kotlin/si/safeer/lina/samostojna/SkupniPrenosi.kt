package si.safeer.lina.samostojna

import java.util.concurrent.ConcurrentHashMap

/**
 * Ena skupna izbira poti na racunalnik (odtis; "" = privzeti) za CEL proces: premor neuspele poti (IzbiraPoti, 300 s -> 1800 s) je v spominu
 * PrenosPoPoti, zato nov PrenosPoPoti() pri vsakem klicu (UskladitevKljucev) pozabi, da domace omrezje ni dosegljivo, in vsak klic na
 * mobilnih podatkih znova caka 5 s na LAN pred relejem (dnevnik S25 12. 12. 2026 19:27, E0g tocka 2).
 */
object SkupniPrenosi {
    private val prenosi = ConcurrentHashMap<String, PrenosPoPoti>()
    fun za(odtis: String?): PrenosPoPoti = prenosi.computeIfAbsent(odtis ?: "") { PrenosPoPoti() }
    fun spremembaOmrezja() { for (p in prenosi.values) p.spremembaOmrezja() }
    internal fun pozabi() = prenosi.clear()
}
