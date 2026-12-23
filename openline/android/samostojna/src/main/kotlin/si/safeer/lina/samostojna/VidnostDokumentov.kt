package si.safeer.lina.samostojna

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToLong

/**
 * Ena presoja vidnosti za DOCX in ODT (skupna pravila telefona in racunalnika, PRAVILA-VIDNOSTI-DOKUMENTOV.md; isto vedenje kot
 * dokument-vidnost.ts): bralnik svoj vir prevede v verigo ravni ([Videz]) in mozna ozadja, o vidnosti odloca samo [presodi]. Kar ni
 * enoumno (Word in LibreOffice pokazeta drugace, neznana barva, slika), je NEZNANO: besedilo se prebere in oznaci, nikoli tiho.
 * Primeri za oba bralnika: samostojna/src/test/resources/dokumenti/vidnost-primeri.json.
 */
internal enum class Vidnost { VIDNO, SKRITO, NEZNANO }

/** Katera velikost velja za znake: osnovna, vzhodnoazijska ali kompleksna (racunalnik: "pt" | "ptA" | "ptC"); druge ne nadomesca osnovna. */
internal enum class Velikost(val od: (Videz) -> Double?) { PT({ it.pt }), PTA({ it.ptA }), PTC({ it.ptC }) }

/** Barva: "rrggbb"; [AUTO] = prilagodi se ozadju; [BREZ] = izrecno brez barve (ustavi verigo); [NEZNANA] = dolocena, a nerazresljiva. */
internal const val AUTO = "auto"
internal const val BREZ = "brez"
internal const val NEZNANA = "?"
internal const val BELA = "ffffff"

/**
 * Lastnosti ene ravni verige (tek, slog znaka, slog odstavka, slog tabele, privzeto); null = raven je ne doloca. [barva14]: w14:textFill
 * (Word jo pokaze namesto w:color, LibreOffice je ne pozna); [rel]: velikost kot delez zunanje (ODT fo:font-size v odstotkih);
 * [nerazreseno]: lastnost, ki jo presodi racunalnik, telefon pa ne (pravilo b, glej [presodi]). [ptA], [ptC]: velikost vzhodnoazijskih in
 * kompleksnih pisav (z desne na levo, indijske); [desno]: tek z w:rtl ali w:cs (Word mu da velikost w:szCs); [razmik]: razmik crk v tockah.
 */
internal class Videz(
    var skrit: Boolean? = null, var barva: String? = null, var pt: Double? = null, var sirina: Double? = null, var visina: Double? = null,
    var poudarek: String? = null, var senca: String? = null, var kritje: Double? = null, var pisava: String? = null, var lega: Int? = null,
    var dvom: Boolean? = null, var barva14: String? = null, var rel: Double? = null, var nerazreseno: Boolean? = null,
    var ptA: Double? = null, var ptC: Double? = null, var desno: Boolean? = null, var razmik: Double? = null,
    /** w:webHidden */
    var spletno: Boolean? = null,
) {
    fun kopija() = Videz(skrit, barva, pt, sirina, visina, poudarek, senca, kritje, pisava, lega, dvom, barva14, rel, nerazreseno, ptA, ptC, desno, razmik, spletno)

    /** Ta raven cez [spodaj]: dolocene lastnosti te ravni, ostale od spodaj. */
    fun cez(spodaj: Videz?) = if (spodaj == null) kopija() else Videz(skrit ?: spodaj.skrit, barva ?: spodaj.barva, pt ?: spodaj.pt, sirina ?: spodaj.sirina,
        visina ?: spodaj.visina, poudarek ?: spodaj.poudarek, senca ?: spodaj.senca, kritje ?: spodaj.kritje, pisava ?: spodaj.pisava, lega ?: spodaj.lega,
        dvom ?: spodaj.dvom, barva14 ?: spodaj.barva14, rel ?: spodaj.rel, nerazreseno ?: spodaj.nerazreseno, ptA ?: spodaj.ptA, ptC ?: spodaj.ptC,
        desno ?: spodaj.desno, razmik ?: spodaj.razmik, spletno ?: spodaj.spletno)

    /** Doloca kaj razen pisave in lege (LibreOffice privzeti slog znaka z vidnim oblikovanjem). */
    fun imaVidez() = skrit != null || barva != null || pt != null || sirina != null || visina != null || poudarek != null || senca != null ||
        kritje != null || dvom != null || barva14 != null || rel != null || nerazreseno != null || ptA != null || ptC != null || razmik != null ||
        spletno != null

    fun imaKaj() = imaVidez() || pisava != null || lega != null
}

/** Pravilo 1: razmerje svetlosti (WCAG) do vkljucno 1,2 je skrito: FEFEFE in F0F0F0 na belem da, E6E6E6 ne. */
private const val PRAG_KONTRASTA = 1.2

internal val POUDARKI = mapOf(
    "white" to "ffffff", "black" to "000000", "yellow" to "ffff00", "green" to "00ff00", "cyan" to "00ffff", "magenta" to "ff00ff", "blue" to "0000ff", "red" to "ff0000",
    "darkblue" to "000080", "darkcyan" to "008080", "darkgreen" to "008000", "darkmagenta" to "800080", "darkred" to "800000", "darkyellow" to "808000",
    "darkgray" to "808080", "lightgray" to "c0c0c0",
)

private val HEKS6 = Regex("[0-9a-f]{6}")

/** Veljavna barva RRGGBB (z # ali brez) z malimi crkami ali null. */
internal fun hex(v: String?): String? = (v ?: "").trim().removePrefix("#").lowercase().takeIf { HEKS6.matches(it) }

private fun kanali(h: String) = intArrayOf(h.substring(0, 2).toInt(16), h.substring(2, 4).toInt(16), h.substring(4, 6).toInt(16))

/** Math.round iz JavaScripta (polovica navzgor). */
private fun jsRound(x: Double): Long = floor(x + 0.5).toLong()

private fun vHex(k: DoubleArray) = k.joinToString("") { jsRound(min(255.0, max(0.0, it))).toString(16).padStart(2, '0') }

/** Delez [p] barve [a] na barvi [b]. */
internal fun mesaj(a: String, b: String, p: Double): String {
    val kb = kanali(b)
    val ka = kanali(a)
    return vHex(DoubleArray(3) { ka[it] * p + kb[it] * (1 - p) })
}

private val svetlosti = HashMap<String, Double>()
private fun svetlost(h: String): Double = synchronized(svetlosti) { svetlosti[h] } ?: run {
    val k = kanali(h).map { c -> (c / 255.0).let { if (it <= 0.04045) it / 12.92 else ((it + 0.055) / 1.055).pow(2.4) } }
    val s = 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2]
    synchronized(svetlosti) { if (svetlosti.size < 5000) svetlosti[h] = s }
    s
}

/** Ozadje, na katerem LibreOffice samodejno barvo spremeni v belo. */
internal fun temna(h: String): Boolean { val k = kanali(h); return (k[0] * 76 + k[1] * 151 + k[2] * 29) / 256.0 <= 156 }

/** Svetlost HSL po lumMod in lumOff (Office): novi L = L * mod + odmik. */
internal fun osvetli(h: String, mod: Double, odmik: Double): String {
    val k = kanali(h)
    val r = k[0] / 255.0; val g = k[1] / 255.0; val b = k[2] / 255.0
    val mx = max(r, max(g, b)); val mn = min(r, min(g, b))
    val l0 = (mx + mn) / 2; val d = mx - mn
    val l = min(1.0, max(0.0, l0 * mod + odmik))
    if (d == 0.0) return vHex(doubleArrayOf(l * 255, l * 255, l * 255))
    val s = d / (1 - abs(2 * l0 - 1))
    val ton = if (mx == r) ((g - b) / d + 6) % 6 else if (mx == g) (b - r) / d + 2 else (r - g) / d + 4
    val c = (1 - abs(2 * l - 1)) * s
    val y = c * (1 - abs(ton % 2 - 1)); val m = l - c / 2
    val v = when (floor(ton).toInt() % 6) { 0 -> doubleArrayOf(c, y, 0.0); 1 -> doubleArrayOf(y, c, 0.0); 2 -> doubleArrayOf(0.0, c, y); 3 -> doubleArrayOf(0.0, y, c); 4 -> doubleArrayOf(y, 0.0, c); else -> doubleArrayOf(c, 0.0, y) }
    return vHex(DoubleArray(3) { (v[it] + m) * 255 })
}

internal fun proti(barva: String, ozadje: String, kritje: Double): Vidnost {
    if (ozadje == NEZNANA || barva == NEZNANA) return Vidnost.NEZNANO
    if (barva == AUTO && kritje >= 1) return Vidnost.VIDNO
    // »brez« ozadje ali barva tu ne nastopata (presodi ju razresi); zaradi varnosti sta neznani
    if (hex(ozadje) == null || (barva != AUTO && hex(barva) == null)) return Vidnost.NEZNANO
    val polna = if (barva == AUTO) (if (svetlost(ozadje) < 0.18) "ffffff" else "000000") else barva
    val a = svetlost(if (kritje >= 1) polna else mesaj(polna, ozadje, kritje))
    val b = svetlost(ozadje)
    return if ((max(a, b) + 0.05) / (min(a, b) + 0.05) <= PRAG_KONTRASTA) Vidnost.SKRITO else Vidnost.VIDNO
}

/** Dve razlagi istega besedila: ce se ne ujemata, je vidnost neznana. */
internal fun zdruzi(a: Vidnost?, b: Vidnost): Vidnost = if (a == null || a == b) b else Vidnost.NEZNANO

/** Razlagi iste barve (Word: barva teme, LibreOffice: zapisana vrednost), locen z »/«; presodi obe. */
private fun razlage(b: String): List<String> = b.split('/')

/**
 * Vidnost besedila po verigi od najmocnejse ravni navzdol (pravilo 11: »brez« in »auto« verigo ustavita). [ozadja]: mozne barve pod besedilom
 * brez poudarka in sence teka; vec moznosti z razlicnim izidom = NEZNANO (pravilo 4). Poudarek je nad senco. [obPravilu]: klice se, ko je
 * besedilo skrito po pravilu b (nerazresena lastnost ga ni odprla); klicatelj doda NEPREVERJENO.
 */
internal fun presodi(veriga: List<Videz?>, ozadja: List<String>, velikost: Velikost = Velikost.PT, obPravilu: (() -> Unit)? = null): Vidnost {
    var skrit: Boolean? = null; var pt: Double? = null; var visina: Double? = null; var sirina: Double? = null; var poudarek: String? = null
    var senca: String? = null; var barva: String? = null; var kritje: Double? = null; var dvom: Boolean? = null; var nerazreseno: Boolean? = null
    var razmik: Double? = null
    for (v in veriga) {
        if (v == null) continue
        skrit = skrit ?: v.skrit; pt = pt ?: velikost.od(v); visina = visina ?: v.visina; sirina = sirina ?: v.sirina; poudarek = poudarek ?: v.poudarek
        senca = senca ?: v.senca; barva = barva ?: v.barva; kritje = kritje ?: v.kritje; dvom = dvom ?: v.dvom; nerazreseno = nerazreseno ?: v.nerazreseno
        razmik = razmik ?: v.razmik
    }
    if (skrit == true) return Vidnost.SKRITO
    val tock = (pt ?: 10.0) * (visina ?: 100.0) / 100
    if (tock <= 1 || tock * (sirina ?: 100.0) / 100 <= 1) return Vidnost.SKRITO
    // do 3 pt in na manj kot pol sirine so na zaslonu samo crtice; velikih crk (nad 96 pt) v vrstico ali na stran ne gre dovolj
    if (tock < 3 || tock > 96 || (sirina ?: 100.0) < 50) dvom = true
    // narazen razstavljene ali druga cez drugo potisnjene crke
    val narazen = razmik ?: 0.0
    if (narazen != 0.0 && (narazen > max(10.0, tock) || narazen < -0.25 * tock)) dvom = true
    val p = poudarek ?: BREZ
    val s = senca ?: BREZ
    val b = barva ?: AUTO
    val k = kritje ?: 1.0
    val lastno = if (p != BREZ) p else if (s != BREZ) s else null
    var izid: Vidnost? = null
    val barve = razlage(b)
    for (o in if (lastno == null) ozadja else listOf(lastno)) for (r in razlage(o)) for (x in barve) izid = zdruzi(izid, proti(x, r, k))
    // samodejna barva se v LibreOffice ravna po podlagi, ne po poudarku: s crnim poudarkom »zakrito« besedilo ostane crno
    if (AUTO in barve && p != BREZ) for (o in if (s != BREZ) listOf(s) else ozadja) for (r in razlage(o))
        izid = zdruzi(izid, if (r == NEZNANA || hex(r) == null) Vidnost.NEZNANO else proti(if (temna(r)) "ffffff" else "000000", p, k))
    // pravilo b (usklajevalec 22. 12.): lastnost, ki jo zna samo racunalnik, ne odpre besedila, ki je po razresenih lastnostih skrito
    if (dvom == true || (nerazreseno == true && izid != Vidnost.SKRITO)) return Vidnost.NEZNANO
    if (nerazreseno == true) obPravilu?.invoke()
    return izid ?: Vidnost.VIDNO
}

// --- tema ------------------------------------------------------------------------------------------------------------------------------

private val MESTA_TEME = Regex("^a:(?:(?:dk|lt)[12]|accent[1-6]|hlink|folHlink)$")
private val POT_TEME = listOf("a:theme", "a:themeElements", "a:clrScheme")
private val DODATKI_TEME = Regex("^a:(?:objectDefaults|extLst|ext)$")

/**
 * Barve teme (theme1.xml, prva a:clrScheme) pod vsemi imeni, ki jih uporabljajo w:themeColor in a:schemeClr; [preslikava] je w:clrSchemeMapping,
 * neposredni otrok korena settings.xml. Brez teme: ozadje bela, besedilo crna, ostalo neznano (pravilo 2). null = tema ni pravilen XML (pravilo 7).
 */
internal fun preberiTemo(xml: String?, preslikava: Oznaka?, neznan: ((Oznaka, List<String>) -> Presoja)? = null): Map<String, String>? {
    val t = HashMap<String, String>()
    if (xml.isNullOrEmpty()) {
        for (n in listOf("background1", "background2", "bg1", "bg2")) t[n] = "ffffff"
        for (n in listOf("text1", "text2", "tx1", "tx2")) t[n] = "000000"
        return t
    }
    val celo = prehodiXml(xml, { o, sklad ->
        val mesto = sklad.lastOrNull() ?: ""
        // element zunaj zaprtega sveta (tocka 17), razen v dodatkih in privzetih likih, ki besedila ne obarvajo (kot racunalnik)
        if (!o.zapira && (neznan?.invoke(o, sklad) ?: Presoja.ZNANA) != Presoja.ZNANA && sklad.none { DODATKI_TEME.matches(it) }) t["neznano"] = "da"
        // samo barve prve a:clrScheme na pravem mestu (a:theme/a:themeElements/a:clrScheme/a:dk1 ...), ne iz drugih seznamov barv
        if (o.zapira || sklad.size != 4 || sklad.subList(0, 3) != POT_TEME || !MESTA_TEME.matches(mesto) || t.containsKey(mesto.substring(2))) return@prehodiXml
        val b = when (o.ime) { "a:srgbClr" -> hex(o.a("val")); "a:sysClr" -> hex(o.a("lastClr")); else -> null }
        if (b != null) t[mesto.substring(2)] = b
    }, { _, _ -> })
    if (!celo) return null
    val vir = listOf("bg1", "t1", "bg2", "t2").mapNotNull { k -> preslikava?.a("w:$k")?.let { k to it } }.toMap()
    fun kratko(n: String) = n.replace(Regex("^dark"), "dk").replace(Regex("^light"), "lt").replace(Regex("^hyperlink$"), "hlink").replace(Regex("^followedHyperlink$"), "folHlink")
    fun dodaj(ime: String, iz: String) { t[kratko(iz)]?.let { t[ime] = it } }
    for (n in listOf("dark1", "light1", "dark2", "light2", "hyperlink", "followedHyperlink")) dodaj(n, n)
    for ((k, privzeto, imena) in listOf(Triple("bg1", "light1", listOf("background1", "bg1")), Triple("t1", "dark1", listOf("text1", "tx1")),
        Triple("bg2", "light2", listOf("background2", "bg2")), Triple("t2", "dark2", listOf("text2", "tx2"))))
        for (n in imena) dodaj(n, vir[k] ?: privzeto)
    return t
}

private val HEKS2 = Regex("[0-9a-fA-F]{2}")

/** Barva teme z odtenkom (themeTint) ali senco (themeShade), hex 00-FF; [NEZNANA] = barve teme ni mogoce razresiti. */
internal fun barvaTeme(tema: Map<String, String>, ime: String, odtenek: String?, senca: String?): String {
    val b = tema[ime] ?: return NEZNANA
    fun delez(v: String?) = if (v != null && HEKS2.matches(v)) v.toInt(16) / 255.0 else 1.0
    return mesaj(mesaj(b, "000000", delez(senca)), "ffffff", delez(odtenek))
}

/** Barva iz elementa DrawingML ali w14 (srgbClr, schemeClr, sysClr ...); predpona atributa pri w14 je w14. */
internal fun barvaElementa(o: Oznaka, tema: Map<String, String>): String {
    val vrsta = o.ime.substringAfter(':')
    val v = o.a("val") ?: o.a("w14:val") ?: ""
    return when (vrsta) {
        "srgbClr" -> hex(v) ?: NEZNANA
        "schemeClr" -> tema[v] ?: NEZNANA
        "sysClr" -> hex(o.a("lastClr")) ?: NEZNANA
        "prstClr" -> POUDARKI[v.lowercase()] ?: NEZNANA
        else -> NEZNANA
    }
}

/** Sprememba barve (otrok barvnega elementa): lumMod, lumOff, tint, shade; polna prosojnost = brez barve, druga sprememba = neznano. */
internal fun spremenjena(b: String, o: Oznaka): String {
    if (hex(b) == null) return b
    val vrsta = o.ime.substringAfter(':')
    val v = jsNumber(o.a("val") ?: o.a("w14:val")) / 100_000
    if (!v.isFinite()) return NEZNANA
    return when {
        vrsta == "lumMod" -> osvetli(b, v, 0.0)
        vrsta == "lumOff" -> osvetli(b, 1.0, v)
        vrsta == "tint" -> mesaj(b, "ffffff", v)
        vrsta == "shade" -> mesaj(b, "000000", v)
        vrsta == "alpha" && o.ime.startsWith("a:") -> if (v >= 1) b else if (v <= 0) BREZ else NEZNANA
        else -> NEZNANA
    }
}

// --- pisave simbolov --------------------------------------------------------------------------------------------------------------------

/** Pisava simbolov (Wingdings, Symbol ...), po imenu z malimi crkami. */
internal fun jeSimbolna(pisava: String) = PISAVE_SIMBOLOV.matches(pisava)

/** Znaki z lastno velikostjo pisave (racunalnik: KOMPLEKSNE, AZIJSKE); kode znakov, ne enote UTF-16. */
private fun kompleksen(z: Int) = z in 0x0590..0x08ff || z in 0x0900..0x109f || z in 0x1780..0x17ff || z in 0xfb1d..0xfdff || z in 0xfe70..0xfeff
private fun azijski(z: Int) = z in 0x1100..0x11ff || z in 0x2e80..0x9fff || z in 0xa960..0xa97f || z in 0xac00..0xd7ff || z in 0xf900..0xfaff ||
    z in 0xff00..0xffef || z in 0x20000..0x3ffff
private fun crkaAliStevka(z: Int) = Character.isLetter(z) ||
    Character.getType(z).let { it == Character.DECIMAL_DIGIT_NUMBER.toInt() || it == Character.LETTER_NUMBER.toInt() || it == Character.OTHER_NUMBER.toInt() }

/** Besedilo, razrezano po pisavi, kadar je v njem vec kot latinica; locila in presledki ostanejo pri prejsnjem kosu (racunalnik: poPisavi). */
internal fun poPisavi(s: String): List<Pair<String, Velikost>> {
    // hitri preizkus po enotah UTF-16 kot v JavaScriptu (nadomestni par je v obsegu \u2e80-\uffef)
    if (s.none { it in '\u0590'..'\u109f' || it in '\u1100'..'\u11ff' || it in '\u1780'..'\u17ff' || it in '\u2e80'..'\uffef' }) return listOf(s to Velikost.PT)
    val kosi = ArrayList<Pair<StringBuilder, Velikost>>()
    var i = 0
    while (i < s.length) {
        val z = s.codePointAt(i)
        val v = if (kompleksen(z)) Velikost.PTC else if (azijski(z)) Velikost.PTA else if (crkaAliStevka(z)) Velikost.PT else kosi.lastOrNull()?.second ?: Velikost.PT
        val zadnji = kosi.lastOrNull()
        if (zadnji != null && zadnji.second == v) zadnji.first.appendCodePoint(z) else kosi += StringBuilder().appendCodePoint(z) to v
        i += Character.charCount(z)
    }
    return kosi.map { it.first.toString() to it.second }
}
private val PISAVE_SIMBOLOV = Regex("^(?:symbol|wingdings(?: ?[23])?|webdings|(?:itc ?)?zapf ?dingbats|marlett|mt extra|ms outlook|bookshelf symbol 7)$")
private const val LOCILA_SYMBOL = "0123456789 \t\n\r\u000B\u000C.,;:()[]{}+-=/%<>|!?&#_"

/** Presledek kot \s v JavaScriptu (tudi nedeljivi in drugi presledki Unicode). */
internal fun jsPresledek(k: Int) = k in 9..13 || k == 32 || k == 0xA0 || k == 0x1680 || k in 0x2000..0x200A || k == 0x2028 || k == 0x2029 ||
    k == 0x202F || k == 0x205F || k == 0x3000 || k == 0xFEFF

/**
 * Besedilo v pisavi simbolov (Wingdings, Symbol) in zasebni znaki E000-F8FF: na zaslonu so drugi znaki. Obicajna alineja postane »•«, v
 * pisavi Symbol ostanejo stevke in locila (so iste), drugo se izpusti in oznaci (NEPREBRANO; pravilo 8). Vrne besedilo in ali je kaj izpusceno.
 */
internal fun izSimbolov(s: String, pisava: String = ""): Pair<String, Boolean> {
    val simbolna = PISAVE_SIMBOLOV.matches(pisava)
    if (!simbolna && s.none { it in '\uE000'..'\uF8FF' }) return s to false
    var neprebrano = false
    val sb = StringBuilder()
    var i = 0
    while (i < s.length) {
        val k = s.codePointAt(i)
        i += Character.charCount(k)
        val zasebni = k in 0xE000..0xF8FF
        if (!zasebni && (!simbolna || jsPresledek(k))) { sb.appendCodePoint(k); continue }
        val mesto = if (k in 0xF000..0xF0FF) k - 0xF000 else k
        if ((mesto == 0xB7 && (pisava == "symbol" || !simbolna)) || (mesto == 0xA7 && pisava != "symbol")) { sb.append('•'); continue }
        if (pisava == "symbol" && mesto < 0x80 && mesto.toChar() in LOCILA_SYMBOL) { sb.append(mesto.toChar()); continue }
        neprebrano = true
    }
    return sb.toString() to neprebrano
}

// --- stevilke seznamov -------------------------------------------------------------------------------------------------------------------

private val RIMSKE = listOf(1000 to "m", 900 to "cm", 500 to "d", 400 to "cd", 100 to "c", 90 to "xc", 50 to "l", 40 to "xl", 10 to "x", 9 to "ix", 5 to "v", 4 to "iv", 1 to "i")
private val ZAPIS_VODILNIH = Regex("^(0*)1, (0*)2, (0*)3, \\.\\.\\.$")

/** Stevilka seznama v obliki numFmt (lowerLetter: aa, bb; lowerAlpha: aa, ab ... v ODT); null = oblike ne znamo (nikoli ne ugibaj, pravilo 12). */
internal fun stevilkaSeznama(n: Double, oblika: String, zapis: String? = ""): String? {
    if (oblika == "none") return ""
    if (n.isNaN() || n.isInfinite() || n != floor(n) || abs(n) > 9007199254740991.0 || n < 0) return null
    val c = n.toLong()
    if (oblika == "decimal") return c.toString()
    if (oblika == "decimalZero") return c.toString().padStart(2, '0')
    if (oblika == "custom") {
        val m = ZAPIS_VODILNIH.find(zapis ?: "") ?: return null
        return if (m.groupValues[1] == m.groupValues[2] && m.groupValues[1] == m.groupValues[3]) c.toString().padStart(m.groupValues[1].length + 1, '0') else null
    }
    val velika = oblika.startsWith("upper")
    if (c < 1 || c > 3999) return null
    val s = StringBuilder()
    when {
        oblika == "lowerLetter" || oblika == "upperLetter" -> repeat(ceil(c / 26.0).toInt()) { s.append('a' + ((c - 1) % 26).toInt()) }
        oblika == "lowerAlpha" || oblika == "upperAlpha" -> { var i = c; while (i > 0) { s.insert(0, 'a' + ((i - 1) % 26).toInt()); i = (i - 1) / 26 } }
        oblika == "lowerRoman" || oblika == "upperRoman" -> { var i = c; for ((v, z) in RIMSKE) while (i >= v) { s.append(z); i -= v } }
        else -> return null
    }
    return if (velika) s.toString().uppercase() else s.toString()
}

// --- pravilo 6: nevidni znaki ---------------------------------------------------------------------------------------------------

private fun posebni(c: Int) = c == 0x200C || c == 0x200D || c == 0x200E || c == 0x200F || c == 0x061C || c in 0xFE00..0xFE0F || c in 0xE0100..0xE01EF
private fun han(c: Int) = c >= 0 && Character.UnicodeScript.of(c) == Character.UnicodeScript.HAN
private val INDIJSKE = setOf(Character.UnicodeScript.DEVANAGARI, Character.UnicodeScript.BENGALI, Character.UnicodeScript.GURMUKHI, Character.UnicodeScript.GUJARATI,
    Character.UnicodeScript.ORIYA, Character.UnicodeScript.TAMIL, Character.UnicodeScript.TELUGU, Character.UnicodeScript.KANNADA, Character.UnicodeScript.MALAYALAM,
    Character.UnicodeScript.SINHALA)
private fun indijska(c: Int) = c >= 0 && Character.UnicodeScript.of(c) in INDIJSKE

/** shortcut: osnova emojija po blokih (Character.isEmoji je sele v Javi 21); ob novejsem JDK zamenjaj. */
private fun emoji(c: Int) = c in 0x1F000..0x1FAFF || c in 0x2600..0x27BF || c in 0x2300..0x23FF || c in 0x2B00..0x2BFF || c in 0x2190..0x21FF ||
    c in 0x25A0..0x25FF || c in 0x2900..0x297F || c == 0x3030 || c == 0x303D || c == 0x3297 || c == 0x3299 || c == 0xA9 || c == 0xAE ||
    c == 0x203C || c == 0x2049 || c == 0x2122 || c == 0x2139 || c == 0x24C2

private fun nelatinicna(c: Int): Boolean {
    if (c < 0) return false
    val t = Character.getType(c)
    val crkaAliZnamenje = Character.isLetter(c) || t == Character.NON_SPACING_MARK.toInt() || t == Character.COMBINING_SPACING_MARK.toInt()
    return crkaAliZnamenje && Character.UnicodeScript.of(c) !in setOf(Character.UnicodeScript.LATIN, Character.UnicodeScript.COMMON, Character.UnicodeScript.INHERITED)
}

private fun rtl(c: Int) = c >= 0 && Character.getDirectionality(c).let { it == Character.DIRECTIONALITY_RIGHT_TO_LEFT || it == Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC }

/**
 * Pravilo 6. Posebni znaki ostanejo samo v svojem kontekstu: izbirniki U+E0100–E01EF in FE00–FE0D za znakom Han, FE0E/FE0F en za
 * emojijem ali #*0-9, ZWJ med emojijema ali v indijski pisavi, ZWNJ med nelatinicnima crkama, LRM/RLM/ALM ob crki RTL; dva ali vec
 * posebnih zapored proc (izjema: FE0F+ZWJ znotraj zaporedja emojijev, npr. ❤️‍🔥). Drugi Cf, kontrolni (razen \t \n \r) in osamljeni
 * nadomestni znaki proc. Vsak izpust (razen BOM na zacetku in mehkega deljaja) doda [opozorila] SKRITO.
 */
fun brezNevidnih(s: String, opozorila: MutableSet<OpozoriloDokumenta>? = null): String {
    val z = s.codePoints().toArray()
    fun cp(i: Int) = if (i in z.indices) z[i] else -1
    fun emojiPred(i: Int) = emoji(cp(i)) || (cp(i) == 0xFE0F && emoji(cp(i - 1)))
    // FE0F+ZWJ med emojijema je del zaporedja emojijev, ne skrivanje
    fun parEmojija(i: Int) = (cp(i) == 0xFE0F && cp(i + 1) == 0x200D && emoji(cp(i - 1)) && emoji(cp(i + 2))) ||
        (cp(i) == 0x200D && cp(i - 1) == 0xFE0F && emoji(cp(i - 2)) && emoji(cp(i + 1)))
    val sb = StringBuilder(s.length)
    var izpust = false
    for (i in z.indices) {
        val c = z[i]
        val t = Character.getType(c)
        val ohrani = when {
            c == 9 || c == 10 || c == 13 -> true
            (c == 0xFEFF && i == 0) || c == 0xAD -> { false.also { } }
            posebni(c) -> {
                val zaporedje = (posebni(cp(i - 1)) || posebni(cp(i + 1))) && !parEmojija(i)
                !zaporedje && when (c) {
                    in 0xE0100..0xE01EF, in 0xFE00..0xFE0D -> han(cp(i - 1))
                    0xFE0E, 0xFE0F -> emoji(cp(i - 1)) || cp(i - 1) in setOf('#'.code, '*'.code) || cp(i - 1) in '0'.code..'9'.code
                    0x200D -> (emojiPred(i - 1) && emoji(cp(i + 1))) || (indijska(cp(i - 1)) && indijska(cp(i + 1)))
                    0x200C -> nelatinicna(cp(i - 1)) && nelatinicna(cp(i + 1))
                    else -> rtl(cp(i - 1)) || rtl(cp(i + 1)) // LRM, RLM, ALM
                }
            }
            t == Character.FORMAT.toInt() || t == Character.CONTROL.toInt() || t == Character.SURROGATE.toInt() -> false
            else -> true
        }
        if (ohrani) sb.appendCodePoint(c) else if (!((c == 0xFEFF && i == 0) || c == 0xAD)) izpust = true
    }
    if (izpust) opozorila?.add(OpozoriloDokumenta.SKRITO)
    return sb.toString()
}

/**
 * Pravilo 9 (mestoReza racunalnika): mesto reza besedila [s] pri [meja] znakov. Konec zadnje cele vrstice, sicer tabulator ali presledek,
 * ki ne loci tisocic (1 234,56), a najvec 2000 znakov nazaj (dolga vrstica za kratkim naslovom ne odnese vsega). Brez takega mesta tik pred
 * stevilom: nikoli sredi zneska.
 */
internal fun rezNaVrstici(s: CharSequence, meja0: Int): Int {
    val meja = minOf(meja0, s.length)
    val okno = 2000
    val vrstica = s.lastIndexOf('\n', meja)
    if (vrstica > 0 && meja - vrstica <= okno) return vrstica
    // za koncem prejetega besedila je lahko stevka
    fun stevka(i: Int) = s.getOrNull(i)?.let { it in '0'..'9' } ?: true
    var i = meja
    while (i > 0 && meja - i <= okno) {
        val c = s.getOrNull(i)
        if (c == '\t' || (c == ' ' && !(stevka(i - 1) && stevka(i + 1)))) return i
        i--
    }
    fun delZneska(c: Char) = c in '0'..'9' || c == '.' || c == ',' || c.isWhitespace()
    i = meja
    if (delZneska(s.getOrNull(meja) ?: '0')) while (i > 0 && delZneska(s[i - 1])) i--
    return i
}
