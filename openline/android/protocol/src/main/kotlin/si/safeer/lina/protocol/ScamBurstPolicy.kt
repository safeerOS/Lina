package si.safeer.lina.protocol

/**
 * Lastnik 18. 11. 2026: Lina se nauci vzorca prevar in jih ne spusti do uporabnika.
 * Izmerjeno v dnevniku klicev lastnika (14:49 in 17:36): 3-4 razlicne stevilke (SI in HR) v 7-10 s, vsak klic 0 s.
 * Pravilo: [minDistinct] RAZLICNIH neznanih stevilk v [windowMs] = val prevar. Prepoznane stevilke gredo v skupni seznam blokiranih
 * (NezeleniKlici.blokirajSamodejno), kjer jih uporabnik vidi in odblokira; svojega seznama ta razred nima.
 * Izvzeto in nikoli stetje: klic v sili, stevilka iz imenika ali s seznama dovoljenih, skrita stevilka (ne moremo soditi).
 * Cista logika brez Androida; cas dobi od klicatelja, da jo preizkusimo.
 */
class ScamBurstPolicy(
    private val windowMs: Long = DEFAULT_WINDOW_MS,
    private val minDistinct: Int = DEFAULT_MIN_DISTINCT,
) {
    private val recent = ArrayDeque<Pair<String, Long>>()

    /**
     * Stevilke, ki jih je treba blokirati; prazno = klic gre naprej. Nepravilna stevilka (npr. +386 z napacno dolzino) sama, ob valu pa vse
     * njegove (prevara se pogosto vrne s prejsnjo). [exempt]: stiki, seznam dovoljenih, klic v sili - ne stejejo in se ne blokirajo.
     */
    fun onIncoming(number: String, nowMs: Long, exempt: Boolean): List<String> {
        if (TakeoverPolicy.digits(number).isEmpty() || exempt || TakeoverPolicy.isEmergency(number)) return emptyList()
        if (ScamNumberSignals.malformed(number)) return listOf(number)
        while (recent.isNotEmpty() && nowMs - recent.first().second > windowMs) recent.removeFirst()
        recent.addLast(number to nowMs)
        val distinct = recent.map { it.first }.distinctBy(TakeoverPolicy::digits)
        if (distinct.size < minDistinct) return emptyList()
        recent.clear()
        return distinct
    }

    companion object {
        const val DEFAULT_WINDOW_MS = 15_000L
        const val DEFAULT_MIN_DISTINCT = 3
        const val WANGIRI_MS = 5_000L

        /**
         * Wangiri: tuja neznana stevilka zazvoni samo kratko ([WANGIRI_MS]) in prekine, da bi uporabnik poklical nazaj. Klic, ki ga je zavrnil
         * uporabnik ([declinedByUser]), je kratek zaradi njega.
         */
        fun isWangiri(number: String, ringMs: Long, exempt: Boolean, declinedByUser: Boolean): Boolean =
            !exempt && !declinedByUser && ringMs in 0 until WANGIRI_MS && ScamNumberSignals.foreign(number) && !TakeoverPolicy.isEmergency(number)
    }
}
