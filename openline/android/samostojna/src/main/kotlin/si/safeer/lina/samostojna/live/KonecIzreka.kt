package si.safeer.lina.samostojna.live

import java.text.Normalizer
import kotlin.math.abs

/** Besede, s katerimi se slovenski stavek ne konca. Isti seznam kot NEDOKONCANO v src/lib/lina/tisina.ts (preizkus ju primerja). */
internal val NEDOKONCANO = setOf(
    "in", "ali", "ker", "da", "pa", "ter", "oziroma", "ampak", "vendar", "toda", "saj", "ce", "ko", "kot", "torej",
    "za", "na", "v", "z", "s", "iz", "do", "od", "pri", "po", "o", "k", "h", "ob", "med", "brez", "pred", "cez", "proti",
    "moj", "moja", "moje",
    "ki", "zato", "kjer", "kateri", "katera", "katero",
)

/** Pomozni glagol brez dopolnila: izrek ni cel, ce ima vsaj toliko besed. Isti kot NEDOKONCAN_GLAGOL v tisina.ts. */
internal val NEDOKONCAN_GLAGOL = mapOf(
    "lahko" to 2, "bom" to 3, "bomo" to 3, "bi" to 3, "bo" to 4, "hocem" to 3, "zelim" to 3, "moram" to 3, "moramo" to 3, "rad" to 3, "rada" to 3,
)

private val NAGLASI = Regex("\\p{M}+")
private val NE_BESEDA = Regex("[^\\p{L}\\p{N}]+")

/** Besede brez locil, velikih crk in stresic: za primerjavo dveh prepisov istega govora. */
internal fun besede(besedilo: String): List<String> =
    Normalizer.normalize(besedilo.lowercase(), Normalizer.Form.NFD).replace(NAGLASI, "").split(NE_BESEDA).filter { it.isNotEmpty() }

/** Klicatelj je ocitno sredi stavka ali sredi narekovane stevilke. Prekinitev klicatelja je hujsa napaka od pocasnejsega odziva (lastnik 14. 11. 2026). */
internal fun jeNedokoncan(besedilo: String): Boolean {
    if (besedilo.trimEnd().endsWith(",")) return true
    val b = besede(besedilo)
    val zadnja = b.lastOrNull() ?: return false
    if (b.size >= 2 && zadnja in NEDOKONCANO) return true
    if (b.size >= (NEDOKONCAN_GLAGOL[zadnja] ?: Int.MAX_VALUE)) return true
    // telefonska stevilka ima 9 stevk; med skupinami je premor
    return b.takeLastWhile { it.all(Char::isDigit) }.sumOf { it.length } in 3..8
}

/** Ali okvir nosi govor: raven nad sprotno oceno ozadja (ideja ekspanderja v [FiltrKlicatelja]). Pove, da klicatelj spet govori, preden pride prepis. */
internal class ZaznavaGovora {
    private var ozadje = 0.0

    fun govor(pcm: ByteArray): Boolean {
        val n = pcm.size / 2
        if (n == 0) return false
        var vsota = 0L
        for (i in 0 until n) vsota += abs((pcm[2 * i].toInt() and 0xFF) or (pcm[2 * i + 1].toInt() shl 8))
        val raven = vsota.toDouble() / n
        ozadje = if (ozadje == 0.0 || raven < ozadje) maxOf(raven, NAJTISJE) else ozadje * DVIG
        return raven > ozadje * PRAG
    }

    private companion object {
        const val PRAG = 3.0
        const val NAJTISJE = 40.0
        /** Ocena ozadja se v 7 s podvoji: sum, ki se zacne med klicem, ne ostane »govor«. */
        const val DVIG = 1.002
    }
}
