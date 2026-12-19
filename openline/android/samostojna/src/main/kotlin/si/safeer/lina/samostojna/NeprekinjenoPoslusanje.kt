package si.safeer.lina.samostojna

import java.text.Normalizer
import java.util.Locale

/** Odlocitev za en prepis med neprekinjenim poslusanjem. */
sealed interface UkazPoslusanja {
    /** Uporabnik je rekel, naj Lina neha poslusati. */
    data object Konec : UkazPoslusanja
    /** Brez govora (tisina, hrup, neuspel prepis): poslusaj znova. */
    data object Prazno : UkazPoslusanja
    /** Vec praznih izrekov zapored: nehaj poslusati (baterija) in to povej. */
    data object PrevecPraznih : UkazPoslusanja
    /** Narocilo za Lino: gre po isti poti kot gumb Poslji. */
    data class Poslji(val besedilo: String) : UkazPoslusanja
}

/**
 * Neprekinjeno poslusanje v Pogovoru (lastnik 17. 12. 2026: »Lina naj uporabnika lahko posluša ... Uporabnik naj lahko tudi sam
 * določi, kdaj neha poslušati.«). Za vsak prepis odloci: konec, prazno ali narocilo. Ukaz za konec mora biti ves izrek (vljudnostne
 * besede in »Lina« na robovih se ne stejejo) ali se koncati z izrecnim »nehaj poslušati«; »ustavi predvajanje glasbe« je narocilo.
 */
class NeprekinjenoPoslusanje(private val najvecPraznih: Int = NAJVEC_PRAZNIH) {
    private var praznih = 0

    /** cakaRacunalnik: naloga na racunalniku tece - tisina je cakanje na izid, ne konec (ne steje). */
    fun odloci(prepis: String, cakaRacunalnik: Boolean = false): UkazPoslusanja {
        val n = normaliziraj(prepis)
        // »Hvala«, »OK«, »No« so odgovor uporabnika (gre Lini), ne tisina
        if (n.isEmpty()) {
            if (cakaRacunalnik) { praznih = 0; return UkazPoslusanja.Prazno }
            praznih++
            if (praznih < najvecPraznih) return UkazPoslusanja.Prazno
            praznih = 0
            return UkazPoslusanja.PrevecPraznih
        }
        praznih = 0
        val brez = brezMasil(n)
        if (brez in KONEC || IZRECNI_KONEC.any { brez.endsWith(" $it") }) return UkazPoslusanja.Konec
        return UkazPoslusanja.Poslji(prepis.trim())
    }

    /** Ob vsakem vklopu: stetje praznih izrekov zacne znova. */
    fun ponastavi() { praznih = 0 }

    companion object {
        const val NAJVEC_PRAZNIH = 3

        /** Izrecni ukazi za konec poslusanja: veljajo tudi na koncu daljsega izreka (»v redu, nehaj poslušati«). */
        private val IZRECNI_KONEC = listOf(
            "nehaj poslusati", "nehaj poslusat", "prenehaj poslusati", "konec poslusanja", "ustavi poslusanje", "stop listening",
        )
        /** Kratki ukazi: samo kot ves izrek (»stop« v »stop the music« je narocilo). */
        private val KONEC = IZRECNI_KONEC.toSet() + setOf("dovolj", "dovolj je", "to je vse", "to bo vse", "konec", "nehaj", "stop", "thats all")
        /** Besede na robovih izreka, ki ne spremenijo pomena (nagovor, vljudnost). */
        private val MASILA = setOf("lina", "prosim", "hvala", "ok", "okej", "okay", "no", "dobro", "please", "thanks", "zdaj", "sedaj")

        /** Male crke, brez sumnikov in locil (»That’s all.« -> »thats all«, »Nehaj POSLUŠATI!« -> »nehaj poslusati«). */
        internal fun normaliziraj(s: String): String =
            Normalizer.normalize(s.lowercase(Locale.ROOT), Normalizer.Form.NFD)
                .replace(Regex("\\p{M}+"), "")
                .replace(Regex("['’`]"), "")
                .replace(Regex("[^\\p{L}\\p{N}]+"), " ")
                .trim()

        private fun brezMasil(n: String): String {
            val besede = n.split(' ').filter { it.isNotEmpty() }.toMutableList()
            while (besede.isNotEmpty() && besede.first() in MASILA) besede.removeAt(0)
            while (besede.isNotEmpty() && besede.last() in MASILA) besede.removeAt(besede.size - 1)
            return besede.joinToString(" ")
        }
    }
}
