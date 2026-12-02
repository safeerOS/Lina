/*
 * Lina: upravljanje aplikacij na telefonu (NALOGA-114a). Nabor dejanj (odpri, tap, vnos, drsenje, nazaj, konec) po zgledu
 * projekta Mika, Copyright 2026 wangzan101, Apache-2.0. Koda je napisana na novo; glej NOTICE v tej mapi.
 */
package si.safeer.lina.samostojna.mika

/** Smer drsenja vsebine. Točke drsenja določi koda (sredina zaslona), model jih ne poda. */
enum class Smer { GOR, DOL, LEVO, DESNO }

/** Eno dejanje na zaslonu. Model naslavlja element samo s številko iz zadnjega branja ([ref]). */
sealed class Dejanje {
    data class Odpri(val paket: String) : Dejanje()
    data class Tap(val ref: Int) : Dejanje()
    data class Vnos(val ref: Int, val besedilo: String) : Dejanje()
    data class Drsi(val smer: Smer) : Dejanje()
    data object Nazaj : Dejanje()
    data class Konec(val povzetek: String) : Dejanje()

    /** Zapis za dnevnik in poročilo: BREZ besedila z zaslona in brez vnesenega besedila (lahko je geslo ali ključ). */
    fun zaDnevnik(): String = when (this) {
        is Odpri -> "odpri $paket"
        is Tap -> "tap $ref"
        is Vnos -> "vnos $ref (${besedilo.length} znakov)"
        is Drsi -> "drsi ${smer.name.lowercase()}"
        Nazaj -> "nazaj"
        is Konec -> "konec"
    }

    companion object {
        const val PREDPONA = "[[dejanje:"
        /** Paket Androida: vsaj dva dela, samo črke, števke in podčrtaj (gre v ukaz lupine, zato strogo). */
        val PAKET = Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$")
        const val NAJVEC_VNOSA = 500

        /** Prvo veljavno dejanje v odgovoru modela (ena vrstica `[[dejanje: ...]]`), sicer null. */
        fun izOdgovora(besedilo: String): Dejanje? {
            for (vrstica in besedilo.lines()) {
                val v = vrstica.trim()
                if (!v.startsWith(PREDPONA) || !v.endsWith("]]")) continue
                razclenji(v.substring(PREDPONA.length, v.length - 2).trim())?.let { return it }
            }
            return null
        }

        fun razclenji(vsebina: String): Dejanje? {
            val glava = vsebina.substringBefore('|').trim()
            val rep = if (vsebina.contains('|')) vsebina.substringAfter('|').trim() else null
            val deli = glava.split(Regex("\\s+"))
            return when (deli[0].lowercase()) {
                "odpri" -> deli.getOrNull(1)?.takeIf { deli.size == 2 && it.length <= 150 && PAKET.matches(it) }?.let { Odpri(it) }
                "tap" -> deli.getOrNull(1)?.toIntOrNull()?.takeIf { deli.size == 2 && it > 0 }?.let { Tap(it) }
                "vnos" -> {
                    val ref = deli.getOrNull(1)?.toIntOrNull()?.takeIf { deli.size == 2 && it > 0 } ?: return null
                    val b = rep ?: return null
                    if (b.isEmpty() || b.length > NAJVEC_VNOSA) null else Vnos(ref, b)
                }
                "drsi" -> when (deli.getOrNull(1)?.lowercase()) {
                    "gor" -> Smer.GOR; "dol" -> Smer.DOL; "levo" -> Smer.LEVO; "desno" -> Smer.DESNO; else -> null
                }?.takeIf { deli.size == 2 }?.let { Drsi(it) }
                "nazaj" -> if (deli.size == 1 && rep == null) Nazaj else null
                "konec" -> Konec((rep ?: "").take(600))
                else -> null
            }
        }
    }
}
