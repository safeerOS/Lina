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

/** Kam gre glasovno narocilo med neprekinjenim poslusanjem. */
enum class SmerNarocila { TELEFON, RACUNALNIK }

/**
 * Stikalo »Pošlji računalniku« (lastnik 20. 12. 2026: »poslušaj na telefonu«, ukaz se prenese na racunalnik). Racunalniku gre po
 * obstojeci podpisani poti naloge (enaka varovala kot »pošlji nalogo na računalnik«); brez seznanjenega racunalnika ostane na telefonu.
 */
fun smerGlasovnegaNarocila(stikalo: Boolean, seznanjen: Boolean): SmerNarocila =
    if (stikalo && seznanjen) SmerNarocila.RACUNALNIK else SmerNarocila.TELEFON

/** Kaj narediti s prepisom, ko pride iz modela (prepis traja; vmes lahko lastnik poslusanje konca ali zacne znova). */
enum class KamSPrepisom { ZANKA, POLJE, NAPAKA, ZAVRZI }

/**
 * [sejaIzreka]: stevec neprekinjenega poslusanja ob koncu zajema; null = narek z dotikom mikrofona (besedilo v polje za pregled).
 * Konec poslusanja zmaga: izrek ustavljenega ali prejsnjega poslusanja se nikoli ne poslje; besedilo gre v polje (nic se ne
 * izgubi, lastnik ga poslje sam), prazen prepis se zavrze brez napake.
 */
fun kamSPrepisom(sejaIzreka: Int?, sejaZdaj: Int, neprekinjeno: Boolean, prepis: String): KamSPrepisom = when {
    sejaIzreka != null && neprekinjeno && sejaIzreka == sejaZdaj -> KamSPrepisom.ZANKA
    prepis.isNotEmpty() -> KamSPrepisom.POLJE
    sejaIzreka == null -> KamSPrepisom.NAPAKA
    else -> KamSPrepisom.ZAVRZI
}

enum class StanjeOdloga { NIC, CAKA, PREKLICANO, POSLANO }

/**
 * Odlog glasovnega narocila za racunalnik (pregled 20. 12. 2026): prepis najprej caka v polju z vidnim odstevanjem in gumbom
 * Preklici, da slisan govor (druga oseba, TV) ne postane takoj podpisana naloga. Preklic in konec poslusanja zmagata nad iztekom;
 * nov izrek zamenja cakajocega (stari stevec ne poslje nicesar).
 */
class OdlogPosiljanja {
    var stanje = StanjeOdloga.NIC
        private set
    /** Besedilo, ki caka na iztek (null, ce nic ne caka). */
    var caka: String? = null
        private set
    private var rod = 0

    /** Nov izrek: vrne oznako stevca za [potece]. */
    fun nov(besedilo: String): Int { caka = besedilo; stanje = StanjeOdloga.CAKA; return ++rod }

    private var napovedan = 0

    /**
     * Bralnik zaslona: odstevanje izreka z oznako [r] se napove ENKRAT (ob zacetku); klic ob vsaki sekundi vrne true samo prvic,
     * vidna stevilka se potem spreminja brez napovedi. Zamenjan ali preklican izrek se ne napove.
     */
    fun napovej(r: Int): Boolean {
        if (!tece(r) || napovedan == r) return false
        napovedan = r
        return true
    }

    /** Ali stevec z oznako [r] se velja (odstevanje zamenjanega ali preklicanega izreka se ustavi). */
    fun tece(r: Int): Boolean = stanje == StanjeOdloga.CAKA && r == rod

    /** Preklic (gumb, izklop stikala, konec poslusanja): true, ce je kaj cakalo. */
    fun preklici(): Boolean {
        if (stanje != StanjeOdloga.CAKA) return false
        caka = null; stanje = StanjeOdloga.PREKLICANO; rod++
        return true
    }

    /** Iztek stevca z oznako [r]: besedilo za posiljanje ali null (preklicano, zamenjano, ze poslano). */
    fun potece(r: Int): String? {
        if (stanje != StanjeOdloga.CAKA || r != rod) return null
        return caka.also { caka = null; stanje = StanjeOdloga.POSLANO }
    }

    /** Gumb Poslji pred iztekom: true, ce je narocilo cakalo (gre racunalniku zdaj; stevec ne poslje se enkrat). */
    fun rocno(): Boolean {
        if (stanje != StanjeOdloga.CAKA) return false
        caka = null; stanje = StanjeOdloga.POSLANO; rod++
        return true
    }

    companion object { const val SEKUND = 3 }
}
