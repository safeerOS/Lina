/*
 * Lina: upravljanje aplikacij na telefonu (NALOGA-114a).
 * Zamisel (drevo zaslona z oštevilčenimi elementi, ki jih model naslavlja s številko) po projektu Mika,
 * Copyright 2026 wangzan101, Apache-2.0 (https://github.com/wangzan101/mika). Koda je napisana na novo; glej NOTICE v tej mapi.
 */
package si.safeer.lina.samostojna.mika

import java.io.StringReader
import java.text.Normalizer
import javax.xml.parsers.DocumentBuilderFactory
import org.w3c.dom.Element as XmlElement
import org.xml.sax.InputSource

/**
 * En element zaslona iz `uiautomator dump`. [ref] je zaporedna številka v TEM branju (model naslavlja samo njo, nikoli koordinat).
 * Besedilo, opis in id so NEZAUPANI podatki (napiše jih aplikacija ali spletna stran na zaslonu).
 */
data class ElementZaslona(
    val ref: Int,
    val besedilo: String,
    val opis: String,
    val id: String,
    val razred: String,
    val paket: String,
    val klikljiv: Boolean,
    val urejljiv: Boolean,
    val preklopljiv: Boolean,
    val vklopljen: Boolean,
    val geslo: Boolean,
    val drsljiv: Boolean,
    /** [levo, zgoraj, desno, spodaj] v slikovnih točkah zaslona. */
    val meje: List<Int>,
    /** Ali je element znotraj spletnega pogleda (WebView): vsebino napiše spletna stran. */
    val vSpletnemPogledu: Boolean,
) {
    /** Sredina v Long (meje poroča aplikacija; seštevek Int bi se prelil; ponovni pregled 114a, 6). */
    val sredina: Pair<Int, Int> get() = ((meje[0].toLong() + meje[2]) / 2).toInt() to ((meje[1].toLong() + meje[3]) / 2).toInt()
    /** Viden napis (besedilo in opis brez id): prazen = koda ne ve, kaj element je (slepi pregled 114a, 1). */
    val vidniNapis: String get() = listOf(besedilo, opis).filter { it.isNotBlank() }.joinToString(" ")
    /** Napis za odločitev o tveganju (besedilo, opis, id), male črke. */
    val napis: String get() = listOf(besedilo, opis, id.substringAfterLast('/')).filter { it.isNotBlank() }.joinToString(" ").lowercase()
    fun vsebuje(x: Int, y: Int) = x >= meje[0] && x <= meje[2] && y >= meje[1] && y <= meje[3]
    /** Drsnik (glasnost, svetlost): tap ali vlek spremeni vrednost nastavitve (CodeRabbit 114a, 8). */
    val drsnik: Boolean get() = DRSNIK.containsMatchIn(razred)
    private companion object { val DRSNIK = Regex("(?i)SeekBar|Slider|RatingBar") }
}

/** Eno branje zaslona. [paket] = aplikacija v ospredju (paket korenskega vozlišča), [sirina]/[visina] iz korena. */
data class Zaslon(
    val paket: String,
    val elementi: List<ElementZaslona>,
    val sirina: Int,
    val visina: Int,
    /** Paketi vseh vozlišč izpisa (tudi brez napisa): zaščiteno okno se zazna ne glede na mejo elementov (CodeRabbit 114a, 10). */
    val vsiPaketi: Set<String> = emptySet(),
) {
    fun element(ref: Int): ElementZaslona? = elementi.firstOrNull { it.ref == ref }
    /** Vsi paketi na zaslonu (okna drugih aplikacij, npr. vrstica obvestil čez aplikacijo). */
    val paketi: Set<String> get() = (elementi.map { it.paket } + vsiPaketi).filter { it.isNotEmpty() }.toSet() + paket
    /** Elementi, ki gredo modelu (prvih [DrevoZaslona.NAJVEC_ELEMENTOV]); vrata ocenijo vse (stikalo vrstice za mejo ostane). */
    val zaModel: List<ElementZaslona> get() = elementi.filter { it.ref <= DrevoZaslona.NAJVEC_ELEMENTOV }
    /** Vse besedilo zaslona v malih črkah (za kontekst: znesek, CAPTCHA). */
    val vseBesedilo: String get() = elementi.joinToString("\n") { it.napis }
}

/** Razčlenitev izpisa `uiautomator dump` (XML `<hierarchy><node .../></hierarchy>`). */
object DrevoZaslona {
    /** Največ elementov, ki gredo modelu (dolgi seznami se odrežejo; model lahko podrsa). */
    const val NAJVEC_ELEMENTOV = 120
    /** Največ elementov za vrata dejanj (varnostni kontekst; modelu gre samo prvih [NAJVEC_ELEMENTOV]). */
    const val NAJVEC_VSEH = 3000
    /** Največ znakov napisa enega elementa v branju (vrata dejanj ocenijo cel napis; modelu gre krajši, ZankaUpravljanja). */
    const val NAJVEC_ZNAKOV = 300
    /** Največja globina drevesa (globlje veje se izpustijo: brez prelivanja sklada). */
    const val NAJVEC_GLOBINE = 150
    /** Največja velikost izpisa, ki ga razčlenimo. */
    const val NAJVEC_BAJTOV = 2_000_000

    private val MEJE = Regex("^\\[(-?\\d+),(-?\\d+)]\\[(-?\\d+),(-?\\d+)]$")

    /** Vrne null, če izpis ni veljavno drevo (prazen, prevelik, z DOCTYPE, brez vozlišč). */
    fun razclenji(xml: String): Zaslon? {
        if (xml.length > NAJVEC_BAJTOV || xml.contains("<!DOCTYPE", ignoreCase = true) || xml.contains("<!ENTITY", ignoreCase = true)) return null
        val zacetek = xml.indexOf("<?xml").takeIf { it >= 0 } ?: xml.indexOf("<hierarchy").takeIf { it >= 0 } ?: return null
        val konec = xml.lastIndexOf("</hierarchy>").takeIf { it >= 0 } ?: return null
        val cisto = xml.substring(zacetek, konec + "</hierarchy>".length)
        val dok = try {
            val f = DocumentBuilderFactory.newInstance()
            runCatching { f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true) }
            runCatching { f.setFeature("http://xml.org/sax/features/external-general-entities", false) }
            runCatching { f.setFeature("http://xml.org/sax/features/external-parameter-entities", false) }
            f.isExpandEntityReferences = false
            f.isNamespaceAware = false
            f.newDocumentBuilder().parse(InputSource(StringReader(cisto)))
        } catch (e: Exception) {
            return null
        }
        val koren = dok.documentElement ?: return null
        if (koren.tagName != "hierarchy") return null
        val elementi = mutableListOf<ElementZaslona>()
        val vsiPaketi = mutableSetOf<String>()
        var paket = ""
        var sirina = 0
        var visina = 0
        fun obisci(e: XmlElement, vSplet: Boolean, globina: Int) {
            if (e.tagName != "node" || globina > NAJVEC_GLOBINE) return
            val m = MEJE.find(e.getAttribute("bounds"))?.groupValues?.drop(1)?.map { it.toIntOrNull() }?.takeIf { l -> l.all { it != null } }?.map { it!! }
            val razred = cistoIme(e.getAttribute("class"))
            val splet = vSplet || razred.endsWith("WebView")
            if (vsiPaketi.size < 64) vsiPaketi += cistoIme(e.getAttribute("package"))
            if (m != null && paket.isEmpty()) {
                paket = cistoIme(e.getAttribute("package"))
                sirina = m[2]; visina = m[3]
            }
            if (m != null && m[2] > m[0] && m[3] > m[1]) {
                // Grok 0.2.45: vrednost polja za geslo nikoli v napis, cilj potrditve ali obvestilo (zamisel Freefall privacy.rs, MIT)
                val bes = if (e.getAttribute("password") == "true") "" else enaVrstica(e.getAttribute("text"))
                val opis = enaVrstica(e.getAttribute("content-desc"))
                val klik = e.getAttribute("clickable") == "true" || e.getAttribute("long-clickable") == "true"
                val ured = razred.contains("EditText") || razred.endsWith("AutoCompleteTextView")
                val prek = e.getAttribute("checkable") == "true"
                val drs = e.getAttribute("scrollable") == "true"
                val drsnikRazred = razred.contains("SeekBar", true) || razred.contains("Slider", true) || razred.contains("RatingBar", true) // NALOGA-114c: drsnik brez napisa ostane za preverbo vrstice
                if ((bes.isNotEmpty() || opis.isNotEmpty() || klik || ured || prek || drs || drsnikRazred) && elementi.size < NAJVEC_VSEH) {
                    elementi += ElementZaslona(
                        ref = elementi.size + 1, besedilo = bes, opis = opis, id = enaVrstica(e.getAttribute("resource-id")),
                        razred = razred.substringAfterLast('.'), paket = cistoIme(e.getAttribute("package")), klikljiv = klik, urejljiv = ured,
                        preklopljiv = prek, vklopljen = e.getAttribute("checked") == "true", geslo = e.getAttribute("password") == "true",
                        drsljiv = drs, meje = m, vSpletnemPogledu = splet,
                    )
                }
            }
            val otroci = e.childNodes
            for (i in 0 until otroci.length) (otroci.item(i) as? XmlElement)?.let { obisci(it, splet, globina + 1) }
        }
        val otroci = koren.childNodes
        for (i in 0 until otroci.length) (otroci.item(i) as? XmlElement)?.let { obisci(it, false, 0) }
        if (paket.isEmpty()) return null
        return Zaslon(paket, elementi, sirina, visina, vsiPaketi)
    }

    /**
     * Ena vrstica, brez nadzornih znakov, skrajšano: besedilo zaslona ne more ponarediti vrstice drugega elementa. NFKC in odstranjeni
     * nevidni znaki oblike (U+200B, mehki vezaj ...): »Pla\u200Bčaj« je za vrata dejanj »Plačaj« (slepi pregled 114a, 1).
     */
    fun enaVrstica(s: String, najvec: Int = NAJVEC_ZNAKOV): String =
        Normalizer.normalize(s, Normalizer.Form.NFKC).replace(Regex("\\p{Cf}+"), "")
            .replace(Regex("[\\p{Cc}\\u2028\\u2029]+"), " ").replace(Regex("\\s+"), " ").trim().take(najvec)

    /** Ime razreda ali paketa: samo znaki imena Jave (gre v vrstico za model in v primerjave; slepi pregled 114a, 5). */
    fun cistoIme(s: String): String = s.replace(Regex("[^A-Za-z0-9_.$]"), "").take(150)
}
