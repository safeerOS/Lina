package si.safeer.lina.samostojna.live

import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.UsmerjanjeObrata

enum class PotLive {
    VERTEX,
    API_KLJUC
}

/** Odtis dostopa do Vertexa (prijava in projekt), ne njegova vrednost. */
fun odtisVertexa(zeton: GoogleZeton, projekt: String?): String = UsmerjanjeObrata.odtis("${zeton.odtisPrijave()}|$projekt")

class IzbiraPotiLive(
    private val naVoljo: (PotLive) -> Boolean,
    private val ura: () -> Long = { System.nanoTime() / 1_000_000_000L },
    /** Odtis prijave ali kljuca poti. Premor velja samo za dostop, s katerim pot ni delovala: nova prijava ali nov kljuc ga konca. */
    val dostop: (PotLive) -> String? = { null },
) {
    companion object {
        const val ZACETNI_PREMOR_S: Long = 300L
        const val NAJVECJI_PREMOR_S: Long = 1800L
    }

    private class Premor(val neuspehov: Int, val doCasa: Long, val dostop: String?)
    private val premori = mutableMapOf<PotLive, Premor>()

    // slepi pregled 113c (3): neuspeh tece pod vhodniMutex odjemalca, izberi in uspeh na drugih nitih - zemljevid samo pod tem zaklepom
    @Synchronized fun izberi(razen: PotLive? = null): PotLive? {
        val zdaj = ura()
        return listOf(PotLive.VERTEX, PotLive.API_KLJUC).firstOrNull { pot ->
            pot != razen && naVoljo(pot) && premori[pot].let { it == null || zdaj >= it.doCasa || dostop(pot) != it.dostop }
        }
    }

    /** [z] = dostop, ki ga je poskus res uporabil. */
    @Synchronized fun neuspeh(pot: PotLive, z: String? = dostop(pot)) {
        val st = (premori[pot]?.takeIf { it.dostop == z }?.neuspehov ?: 0) + 1
        val eksponent = (st - 1).coerceIn(0, 4)
        val premor = (ZACETNI_PREMOR_S * (1L shl eksponent)).coerceAtMost(NAJVECJI_PREMOR_S)
        premori[pot] = Premor(st, ura() + premor, z)
    }

    @Synchronized fun uspeh(pot: PotLive) { premori.remove(pot) }
}
