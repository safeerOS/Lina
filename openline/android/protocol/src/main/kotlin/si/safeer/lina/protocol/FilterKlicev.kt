package si.safeer.lina.protocol

import java.text.Collator
import java.text.Normalizer
import java.util.Locale
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/**
 * Crna lista in »zavrni klice iz tujine« na telefonu (lastnik 21. 12. 2026): ista pravila kot src/lib/lina/filter-klicev.ts. Klic se
 * zavrne PRED dvigom. Stevilka v sili ni nikoli zavrnjena; skrita ali nejasna stevilka ni tujina. Klicatelj lahko stevilko ponaredi.
 */
enum class RazlogZavrnitve(val oznaka: String) { BLOKIRANA("blokirana"), TUJINA("tujina") }

/**
 * Sprememba ene stevilke; blokirana = false je odblokada, ki ostane zapisana, da se izbris z druge naprave ne vrne. samodejno = stevilko je
 * prepoznala Lina (ScamBurstPolicy), ne uporabnik: ostane na telefonu, ne velja za dovoljene klicatelje in jo vsaka odlocitev uporabnika zamenja.
 */
data class VnosSeznama(val stevilka: String, val blokirana: Boolean, val cas: Long, val samodejno: Boolean = false)

/** Stikalo tujine z izjemami (»+43, +385«); cas 0 = uporabnik ga na tej napravi se ni nastavil. */
data class Tujina(val vklop: Boolean = false, val izjeme: String = "", val cas: Long = 0)

object FilterKlicev {
    const val NAJVEC_BLOKIRANIH = 500
    const val NAJVEC_SAMODEJNIH = 300
    const val NAJVEC_ZNANIH = 300
    const val NAJVEC_IZJEM_ZNAKOV = 1000
    internal const val DAN_MS = 86_400_000L
    private const val NAJVEC_STEVK = 30

    /** Skrita stevilka pri Twiliu (ANONYMOUS, RESTRICTED ...): ni tujina in ni ena oseba. */
    private val SKRITE = setOf("+266696687", "+7378742833", "+2562533", "+8566696", "+86282452253")
    private val CRKA = Regex("\\p{L}")
    private val LOCILA = Regex("[\\s()./-]")
    private val E164 = Regex("^\\+[1-9]\\d{7,14}$")
    private val IZJEMA = Regex("^\\+[1-9]\\d{0,14}$")

    /** Klicna koda -> drzave (ISO 3166); ista tabela kot KLICNE_KODE v filter-klicev.ts (enakost preveri filter-klicev.test.ts). */
    private val KLICNE_KODE = mapOf(
        "+1" to "US CA", "+7" to "RU KZ", "+20" to "EG", "+27" to "ZA", "+30" to "GR", "+31" to "NL", "+32" to "BE", "+33" to "FR", "+34" to "ES",
        "+36" to "HU", "+39" to "IT", "+40" to "RO", "+41" to "CH", "+43" to "AT", "+44" to "GB", "+45" to "DK", "+46" to "SE", "+47" to "NO", "+48" to "PL",
        "+49" to "DE", "+52" to "MX", "+54" to "AR", "+55" to "BR", "+61" to "AU", "+64" to "NZ", "+81" to "JP", "+82" to "KR", "+86" to "CN", "+90" to "TR",
        "+91" to "IN", "+351" to "PT", "+352" to "LU", "+353" to "IE", "+354" to "IS", "+355" to "AL", "+356" to "MT", "+357" to "CY", "+358" to "FI",
        "+359" to "BG", "+370" to "LT", "+371" to "LV", "+372" to "EE", "+373" to "MD", "+376" to "AD", "+377" to "MC", "+378" to "SM", "+380" to "UA",
        "+381" to "RS", "+382" to "ME", "+383" to "XK", "+385" to "HR", "+387" to "BA", "+389" to "MK", "+420" to "CZ", "+421" to "SK", "+423" to "LI",
        "+971" to "AE", "+972" to "IL",
    )

    /** Cela stevilka E.164 ali null (kot vE164 v plast.ts); nacionalna 0 je slovenska. */
    fun cela(stevilka: String): String? {
        val surova = Normalizer.normalize(stevilka, Normalizer.Form.NFKC)
        if (CRKA.containsMatchIn(surova)) return null
        var s = surova.replace("(0)", "").replace(LOCILA, "")
        if (s.startsWith("00")) s = "+" + s.drop(2)
        if (s.startsWith("0")) s = "+386" + s.drop(1)
        if (s.isNotEmpty() && s.all { it in '0'..'9' }) s = "+$s"
        return s.takeIf { E164.matches(it) }
    }

    /**
     * Pod cim je stevilka v seznamu: cela, kratka ali nepravilna (ponarejena) pa s svojimi stevkami brez plusa (tako je bila v seznamu do 0.2.63),
     * da jo uporabnik vidi in lahko odblokira. null = brez stevk, skrita ali v sili.
     */
    fun kljuc(stevilka: String): String? {
        if (CRKA.containsMatchIn(stevilka) || TakeoverPolicy.isEmergency(stevilka)) return null
        val stevke = TakeoverPolicy.digits(stevilka)
        if (stevke.isEmpty() || stevke.length > NAJVEC_STEVK) return null
        return (cela(stevilka) ?: cela(stevke) ?: stevke).takeIf { it !in SKRITE }
    }

    /** Cela, vidna stevilka, ki ni v sili. */
    fun jeBlokirljiva(stevilka: String): Boolean {
        val c = cela(stevilka) ?: return false
        return !TakeoverPolicy.isEmergency(stevilka) && c !in SKRITE
    }

    /** Izjeme in napacni vnosi: klicna koda drzave ali posamezna stevilka, ujemanje po zacetku. */
    fun razberiIzjeme(v: String): Pair<List<String>, List<String>> {
        val izjeme = LinkedHashSet<String>()
        val napacne = ArrayList<String>()
        for (del in v.split(',', ';', '\n')) {
            val s = del.trim()
            if (s.isEmpty()) continue
            val n = s.replace(LOCILA, "").let { if (it.startsWith("00")) "+" + it.drop(2) else it }
            if (IZJEMA.matches(n)) izjeme += n else napacne += s
        }
        return izjeme.toList() to napacne
    }

    /** Koda in napis »Avstrija (+43)«, urejeno po imenu v jeziku vmesnika. */
    fun drzaveZaIzbiro(jezik: Locale): List<Pair<String, String>> {
        val red = Collator.getInstance(jezik)
        return KLICNE_KODE.map { (koda, _) -> koda to imeIzjeme(koda, jezik) }.sortedWith { a, b -> red.compare(a.second, b.second) }
    }

    /** Ime drzave s kodo; neznana koda ali posamezna stevilka ostane, kot je. */
    fun imeIzjeme(koda: String, jezik: Locale): String {
        val d = KLICNE_KODE[koda] ?: return koda
        return d.split(' ').joinToString(", ") { Locale("", it).getDisplayCountry(jezik) } + " ($koda)"
    }

    /** null = klic gre naprej. [znane]: zaupane stevilke telefona; stike telefona preveri klicatelj (imenik se bere samo, ko je razlog). */
    fun odlocitev(od: String, s: NezeleniKlici, znane: Collection<String>): RazlogZavrnitve? {
        if (od.isEmpty() || TakeoverPolicy.isEmergency(od)) return null
        val v = s.vnos(od)
        if (v?.blokirana == true && !(v.samodejno && dovoljena(od, s, znane))) return RazlogZavrnitve.BLOKIRANA
        val c = cela(od)
        // brez + ali 00 drzava ni znana: ne ugibamo
        val zacetek = od.trimStart()
        if (!s.tujina.vklop || !(zacetek.startsWith("+") || zacetek.startsWith("00"))) return null
        if (c == null || c.startsWith("+386") || c in SKRITE) return null
        return if (dovoljena(od, s, znane)) null else RazlogZavrnitve.TUJINA
    }

    /** Zaupana stevilka telefona, znana z racunalnika ali iz drzave, ki jo je uporabnik dovolil. */
    private fun dovoljena(od: String, s: NezeleniKlici, znane: Collection<String>): Boolean {
        val c = cela(od) ?: return false
        return c in s.znane || znane.any { cela(it) == c } || razberiIzjeme(s.tujina.izjeme).first.any { c.startsWith(it) }
    }

    /** Lina je sama ne sme blokirati: dovoljena stevilka ali stevilka, o kateri je uporabnik ze odlocil (tudi odblokirana). */
    fun izvzeta(od: String, s: NezeleniKlici, znane: Collection<String>): Boolean = s.vnos(od)?.samodejno == false || dovoljena(od, s, znane)

    /**
     * Ali je stevilka (tudi kratka) lahko iz drzave, v kateri je telefon; [drzave] = ISO 3166 iz omrezja. Doma (SI) se nic ne spremeni. Drzave,
     * ki je ni v tabeli, po stevilki ne prepoznamo: takrat velja za vsako tujo.
     */
    fun izKraja(od: String, drzave: Collection<String>): Boolean {
        val s = razberiIzjeme(od).first.singleOrNull()?.takeIf { !it.startsWith("+386") } ?: return false
        return drzave.map { it.uppercase() }.any { d -> d != "SI" && KLICNE_KODE.entries.find { d in it.value.split(' ') }?.let { s.startsWith(it.key) } ?: true }
    }

    internal fun ocistiIzjeme(v: String): String {
        val b = StringBuilder()
        for (i in razberiIzjeme(v).first) if (b.length + i.length + 2 <= NAJVEC_IZJEM_ZNAKOV) b.append(if (b.isEmpty()) "" else ", ").append(i)
        return b.toString()
    }
}

/**
 * Nastavitve nezelenih klicev na telefonu in njihova izmenjava z racunalnikom (sinhron-telefon.server.ts): zadnja sprememba zmaga po casu
 * vsake stevilke posebej, ob istem casu velja racunalnik. [znane]: stevilke iz imenika Line in VIP z racunalnika (smejo iz tujine).
 */
data class NezeleniKlici(
    val vnosi: List<VnosSeznama> = emptyList(),
    val tujina: Tujina = Tujina(),
    val znane: List<String> = emptyList(),
) {
    /** Najnovejsa blokada na vrhu. */
    val blokirane: List<String> get() = vnosi.filter { it.blokirana }.sortedByDescending { it.cas }.map { it.stevilka }

    fun vnos(stevilka: String): VnosSeznama? = FilterKlicev.kljuc(stevilka)?.let { k -> vnosi.find { it.stevilka == k } }

    fun jeBlokirana(stevilka: String): Boolean = vnos(stevilka)?.blokirana == true

    /** Sprememba uporabnika; cas je vedno novejsi od znanega, tudi ce ura telefona zaostaja. */
    fun blokiraj(stevilka: String, blokirana: Boolean, zdaj: Long): NezeleniKlici {
        val k = FilterKlicev.kljuc(stevilka)?.takeIf { !blokirana || FilterKlicev.jeBlokirljiva(stevilka) } ?: return this
        val prej = vnosi.find { it.stevilka == k }
        if ((prej?.blokirana ?: false) == blokirana && prej?.samodejno != true) return this
        return copy(vnosi = omeji(vnosi.filter { it.stevilka != k } + VnosSeznama(k, blokirana, maxOf(zdaj, (prej?.cas ?: 0) + 1))))
    }

    /** Stevilke, ki jih je prepoznala Lina. O kateri je v seznamu ze kaj (tudi odblokada), ostane, kot je. */
    fun blokirajSamodejno(stevilke: Collection<String>, cas: Long): NezeleniKlici {
        val nove = stevilke.mapNotNull(FilterKlicev::kljuc).distinct().filter { k -> vnosi.none { it.stevilka == k } }
        return if (nove.isEmpty()) this else copy(vnosi = omeji(vnosi + nove.map { VnosSeznama(it, true, cas, samodejno = true) }))
    }

    fun nastaviTujino(vklop: Boolean, izjeme: String, zdaj: Long): NezeleniKlici =
        copy(tujina = Tujina(vklop, FilterKlicev.ocistiIzjeme(izjeme), maxOf(zdaj, tujina.cas + 1)))

    /** Odgovor racunalnika je nezaupan: neveljaven vnos se preskoci, seznam je omejen. */
    fun sprejmi(odgovor: String, zdaj: Long): NezeleniKlici = runCatching { sprejmi(Json.parseToJsonElement(odgovor), zdaj) }.getOrDefault(this)

    /** [lokalno]: lasten zapis telefona (samodejno prepoznane in nepravilne stevilke); racunalnik pozna samo cele. */
    internal fun sprejmi(odgovor: JsonElement, zdaj: Long, lokalno: Boolean = false): NezeleniKlici {
        val o = odgovor as? JsonObject ?: return this
        val najvecCas = zdaj + FilterKlicev.DAN_MS
        val m = vnosi.associateByTo(LinkedHashMap()) { it.stevilka }
        for (x in (o["stevilke"] as? JsonArray).orEmpty()) {
            val v = razberiVnos(x, lokalno) ?: continue
            val prej = m[v.stevilka]
            // samodejna prepoznava ni odlocitev uporabnika: njegova blokada ali odblokada jo zamenja ne glede na cas
            if (v.cas <= najvecCas && (prej == null || prej.samodejno || v.cas >= prej.cas)) m[v.stevilka] = v
        }
        val t = tujina(o["tujina"])?.takeIf { it.cas <= najvecCas && it.cas >= tujina.cas } ?: tujina
        val z = (o["znane"] as? JsonArray)?.let(::znaneIz) ?: znane
        return copy(vnosi = omeji(m.values), tujina = t, znane = z)
    }

    /** Vsebina za racunalnik. [dejaven]: telefon klice res presoja pred zvonjenjem; samo takrat racunalnik tujega klica, ki ga ta telefon preusmeri, ne zavrne. */
    fun izmenjava(dejaven: Boolean): String = JsonObject(zaIzmenjavo() + ("dejaven" to JsonPrimitive(dejaven))).toString()

    /** Samo odlocitve uporabnika o celih stevilkah: samodejno prepoznane ostanejo na telefonu. */
    internal fun zaIzmenjavo(): JsonObject = polja(vnosi.filter { !it.samodejno && FilterKlicev.cela(it.stevilka) == it.stevilka })

    /** Nikoli nastavljeno stikalo se ne zapise, da ne prepise racunalnikovega. */
    private fun polja(vnosi: List<VnosSeznama>): JsonObject = buildJsonObject {
        put("stevilke", buildJsonArray {
            for (v in vnosi) add(buildJsonObject { put("s", v.stevilka); put("b", v.blokirana); put("cas", v.cas); if (v.samodejno) put("samodejno", true) })
        })
        if (tujina.cas > 0) put("tujina", buildJsonObject { put("vklop", tujina.vklop); put("izjeme", tujina.izjeme); put("cas", tujina.cas) })
    }

    fun zapis(): String = JsonObject(polja(vnosi) + ("znane" to JsonArray(znane.map(::JsonPrimitive)))).toString()

    companion object {
        /** Zapis telefona gre skozi isto preverbo kot podatek iz omrezja; pokvarjen zapis je prazen seznam (klic zvoni). */
        fun preberi(zapis: String?): NezeleniKlici = NezeleniKlici().let { prazen ->
            runCatching { prazen.sprejmi(Json.parseToJsonElement(zapis.orEmpty()), Long.MAX_VALUE - FilterKlicev.DAN_MS, lokalno = true) }.getOrDefault(prazen)
        }

        /** Samodejno prepoznane imajo svoj prostor (enak kot stari seznam): ne izrinejo uporabnikovih in se zaradi njih ne izgubijo. */
        private fun omeji(v: Collection<VnosSeznama>): List<VnosSeznama> {
            val (samodejne, uporabnikove) = v.sortedWith(compareByDescending<VnosSeznama> { it.cas }.thenBy { it.stevilka }).partition { it.samodejno }
            val (da, ne) = uporabnikove.partition { it.blokirana }
            return da.take(FilterKlicev.NAJVEC_BLOKIRANIH) + samodejne.take(FilterKlicev.NAJVEC_SAMODEJNIH) + ne.take(FilterKlicev.NAJVEC_BLOKIRANIH)
        }

        private fun cas(x: JsonElement?): Long? = (x as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.takeIf { it > 0 }
        private fun daNe(x: JsonElement?): Boolean? = (x as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull
        private fun niz(x: JsonElement?): String? = (x as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

        private fun razberiVnos(x: JsonElement, lokalno: Boolean): VnosSeznama? {
            val o = x as? JsonObject ?: return null
            val s = niz(o["s"])?.takeIf { if (lokalno) FilterKlicev.kljuc(it) == it else it.length <= 16 && FilterKlicev.cela(it) == it && FilterKlicev.jeBlokirljiva(it) } ?: return null
            return VnosSeznama(s, daNe(o["b"]) ?: return null, cas(o["cas"]) ?: return null, samodejno = lokalno && daNe(o["samodejno"]) == true)
        }

        private fun tujina(x: JsonElement?): Tujina? {
            val o = x as? JsonObject ?: return null
            val izjeme = niz(o["izjeme"])?.takeIf { it.length <= 4 * FilterKlicev.NAJVEC_IZJEM_ZNAKOV } ?: return null
            return Tujina(daNe(o["vklop"]) ?: return null, FilterKlicev.ocistiIzjeme(izjeme), cas(o["cas"]) ?: return null)
        }

        private fun znaneIz(a: JsonArray): List<String> = a.asSequence().take(FilterKlicev.NAJVEC_ZNANIH)
            .mapNotNull { x -> niz(x)?.takeIf { it.length <= 40 && FilterKlicev.jeBlokirljiva(it) }?.let(FilterKlicev::cela) }
            .filterNot { it.startsWith("+386") }.distinct().toList()
    }
}
