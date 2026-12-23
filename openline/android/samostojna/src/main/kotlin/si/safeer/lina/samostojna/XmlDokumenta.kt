package si.safeer.lina.samostojna

/**
 * Osnova bralnika DOCX in ODT (isto vedenje kot jedroXml racunalnika, dokument-xml.ts): en linearen prehod, atributi z entitetami,
 * imenski prostori po URI v obsegu deklaracije (kot Word), mc:AlternateContent po zahtevah. Komentar XML in ukaz za obdelavo se preskocita
 * kjer koli (vstavljajo ju docx4j in drugi programi); DTD je neberljiv (entitet ne razresuje). CDATA je besedilo (Word in Writer ga pokazeta).
 */

/** [ime]: obicajna predpona in ime; [notr]: vsebina oznake z atributi (predpone atributov so ze obicajne). */
internal class Oznaka(val ime: String, val zapira: Boolean, val prazna: Boolean, val notr: String) {
    fun a(ime: String): String? = atribut(notr, ime)
}

/** Del ni Word ali ODF (nasa predpona v tujem prostoru): neberljiv, ne tiho prazen (pravilo 7). */
internal class Poskodovan : RuntimeException() { override fun fillInStackTrace(): Throwable = this }

/** Izhod je dosegel mejo znakov: branje se ustavi (ni napaka, izvlecek je skrajsan). */
internal class Dovolj : RuntimeException() { override fun fillInStackTrace(): Throwable = this }

private fun presledek(c: Char) = c == ' ' || c in '\t'..'\r'

private val ENTITETA = Regex("&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|lt|gt|amp|quot|apos);", RegexOption.IGNORE_CASE)

internal fun odkodirajXml(s: String): String {
    if ('&' !in s) return s
    return ENTITETA.replace(s) { m ->
        val e = m.groupValues[1]
        if (e[0] != '#') when (e.lowercase()) { "lt" -> "<"; "gt" -> ">"; "amp" -> "&"; "quot" -> "\""; else -> "'" }
        else {
            val n = if (e[1] == 'x' || e[1] == 'X') e.substring(2).toInt(16) else e.substring(1).toInt()
            if (n in 1..0x10FFFF && n !in 0xD800..0xDFFF) String(Character.toChars(n)) else ""
        }
    }
}

/**
 * Vrednost atributa (dvojni ali enojni narekovaji, presledki okoli =) z razresenimi entitetami: »FFFFF&#70;« je bela. Atributi se berejo
 * po vrsti, zato zapis atributa v VREDNOSTI drugega atributa ne steje.
 */
internal fun atribut(notr: String, ime: String): String? {
    if (!notr.contains(ime)) return null
    var izid: String? = null
    atributi(notr) { a, b, v0, v1 -> (b - a == ime.length && notr.startsWith(ime, a)).also { if (it) izid = odkodirajXml(notr.substring(v0, v1)) } }
    return izid
}

/** Atributi oznake po vrsti: [f] dobi meje imena (a, b) in vrednosti brez narekovajev (v0, v1); true ustavi prehod. Kar je v narekovajih, ni ime. */
private inline fun atributi(notr: String, f: (a: Int, b: Int, v0: Int, v1: Int) -> Boolean) {
    val n = notr.length
    var i = 0
    while (i < n) {
        if (!presledek(notr[i])) { i++; continue }
        while (i < n && presledek(notr[i])) i++
        val a = i
        while (i < n) { val c = notr[i]; if (presledek(c) || c == '=' || c == '/' || c == '>' || c == '"' || c == '\'') break; i++ }
        val b = i
        while (i < n && presledek(notr[i])) i++
        if (i >= n || notr[i] != '=') continue
        i++
        while (i < n && presledek(notr[i])) i++
        if (i >= n) return
        val q = notr[i]
        if (q != '"' && q != '\'') continue
        val konec = notr.indexOf(q, i + 1)
        if (konec < 0 || f(a, b, i + 1, konec)) return
        i = konec + 1
    }
}

/** Atributi oznake po vrsti: ime in vrednost, kot je zapisana (zaprti svet jih presoja vse). */
internal fun vsiAtributi(notr: String): List<Pair<String, String>> {
    val izid = ArrayList<Pair<String, String>>()
    atributi(notr) { a, b, v0, v1 -> izid += notr.substring(a, b) to notr.substring(v0, v1); false }
    return izid
}

private val IZKLOPLJENO = setOf("0", "false", "off")

/** w:val="0|false|off" pomeni lastnost izklopljeno; brez atributa je vklopljena. */
internal fun vklopljeno(notr: String, ime: String = "w:val") = atribut(notr, ime)?.lowercase() !in IZKLOPLJENO

/**
 * Imenski prostori po URI -> obicajna predpona, ki jo uporabljata bralnika in dokument-dovoljeno.json (isti seznam kot PROSTORI racunalnika,
 * dokument-xml.ts): veljaven dokument sme uporabiti drugo predpono ali privzeti prostor. "" je SpreadsheetML.
 */
internal val PROSTORI: Map<String, String> = listOf(
    "http://schemas.openxmlformats.org/" to "w wordprocessingml/2006/main|_ spreadsheetml/2006/main|mc markup-compatibility/2006|r officeDocument/2006/relationships|" +
        "a drawingml/2006/main|m officeDocument/2006/math|wp drawingml/2006/wordprocessingDrawing|pic drawingml/2006/picture|" +
        "c drawingml/2006/chart|dgm drawingml/2006/diagram|xdr drawingml/2006/spreadsheetDrawing|rel package/2006/relationships|" +
        "ds officeDocument/2006/customXml|cp package/2006/metadata/core-properties|ep officeDocument/2006/extended-properties|" +
        "cup officeDocument/2006/custom-properties|vt officeDocument/2006/docPropsVTypes|sl schemaLibrary/2006/main",
    // Strict Open XML: isti elementi v drugem imenskem prostoru
    "http://purl.oclc.org/ooxml/" to "w wordprocessingml/main|_ spreadsheetml/main|r officeDocument/relationships|a drawingml/main|m officeDocument/math|" +
        "wp drawingml/wordprocessingDrawing|pic drawingml/picture|c drawingml/chart|dgm drawingml/diagram|" +
        "xdr drawingml/spreadsheetDrawing|ds officeDocument/customXml|ep officeDocument/extendedProperties|" +
        "vt officeDocument/docPropsVTypes",
    "http://schemas.microsoft.com/office/" to "w14 word/2010/wordml|w15 word/2012/wordml|w16 word/2018/wordml|w16cex word/2018/wordml/cex|w16cid word/2016/wordml/cid|" +
        "w16se word/2015/wordml/symex|w16sdtdh word/2020/wordml/sdtdatahash|w16sdtfl word/2024/wordml/sdtformatlock|" +
        "w16du word/2023/wordml/word16du|wne word/2006/wordml|wps word/2010/wordprocessingShape|" +
        "wpg word/2010/wordprocessingGroup|wpc word/2010/wordprocessingCanvas|wpi word/2010/wordprocessingInk|" +
        "wp14 word/2010/wordprocessingDrawing|a14 drawing/2010/main|a16 drawing/2014/main|asvg drawing/2016/SVG/main|" +
        "adec drawing/2017/decorative|aink drawing/2016/ink|am3d drawing/2017/model3d|cx drawing/2014/chartex|oel 2019/extlst|" +
        "x14 spreadsheetml/2009/9/main|x15 spreadsheetml/2010/11/main|xm excel/2006/main",
    "urn:schemas-microsoft-com:" to "v vml|o office:office|w10 office:word|x office:excel",
    "urn:oasis:names:tc:opendocument:xmlns:" to "office office:1.0|text text:1.0|style style:1.0|fo xsl-fo-compatible:1.0|table table:1.0|draw drawing:1.0|" +
        "svg svg-compatible:1.0|number datastyle:1.0|presentation presentation:1.0|dr3d dr3d:1.0|chart chart:1.0|form form:1.0|" +
        "script script:1.0|config config:1.0|meta meta:1.0|manifest manifest:1.0|db database:1.0",
    "urn:org:documentfoundation:names:experimental:" to "loext office:xmlns:loext:1.0|calcext calc:xmlns:calcext:1.0",
    "urn:openoffice:names:experimental:" to "field ooo-ms-interop:xmlns:field:1.0|formx ooxml-odf-interop:xmlns:form:1.0",
    // fo in svg: zgodnji ODF (OpenOffice.org 2.0, tudi predloge LibreOffice)
    "http://www.w3.org/" to "fo 1999/XSL/Format|svg 2000/svg|xlink 1999/xlink|math 1998/Math/MathML|xhtml 1999/xhtml|grddl 2003/g/data-view#|" +
        "css3t TR/css3-text/|xsi 2001/XMLSchema-instance|xsd 2001/XMLSchema|xforms 2002/xforms|dom 2001/xml-events",
    "http://openoffice.org/" to "ooo 2004/office|ooow 2004/writer|oooc 2004/calc|rpt 2005/report|tableooo 2009/table|drawooo 2010/draw|" +
        "officeooo 2009/office",
    "http://purl.org/dc/" to "dc elements/1.1/|dcterms terms/|dcmitype dcmitype/",
).flatMap { (zacetek, ostali) -> ostali.split('|').map { zacetek + it.substringAfter(' ') to it.substringBefore(' ').replace("_", "") } }.toMap()

private val KANONICNE = PROSTORI.values.toSet()

/** Predpone, ki jih bralnik bere: vezane na tuj URI niso nase (pravilo 7: ponarejen »w:t« v tujem prostoru Word ne pokaze). */
private val NASE_PREDPONE = setOf("w", "office", "text", "mc", "r", "style", "fo", "table", "draw", "a", "wps", "v", "m")

/** mc:Choice se bere samo, ce Word pozna vse zahtevane imenske prostore (Requires); sicer mc:Fallback. Nikoli oboje. */
private val MC_PODPRTO = setOf("wps", "wpg", "wpc", "w14", "wpi", "wp14", "w15", "a14", "x14", "x15")

/** Te zahteve izpolni tudi LibreOffice; pri drugih lahko pokaze drugo vejo kot Word. */
private val MC_ENOTNO = setOf("wps", "wpg", "wpc", "w14", "x14", "x15")

private val PRESLEDKI = Regex("\\s+")

/** Razveljavitev ene deklaracije ob koncu elementa na [globina]: prejsnji URI in prejsnje ime predpone (null = ni ga bilo). */
private class Razveljavitev(val globina: Int, val p: String, val uri: String?, val ime: String?)

/**
 * Vezave predpon v obsegu deklaracije (kot Word): ena tabela s seznamom razveljavitev, zato je delo linearno tudi, ce ima vsak element svojo
 * deklaracijo (kopija tabel za vsak tak element bi bila kvadratna, telefon nima casovne meje racunalnika). [imena]: samo predpone, ki se od
 * obicajnih razlikujejo; [prevedena]: ze prevedena imena pri teh vezavah.
 */
private class Vezave {
    val uri = HashMap<String, String>()
    val imena = HashMap<String, String>()
    var prevedena = HashMap<String, String>()
    private val nazaj = ArrayList<Razveljavitev>()

    /**
     * Deklaracije xmlns iz atributov oznake na [globina] (»xmlns« v vrednosti atributa ali v besedilu ni deklaracija). Nasa predpona, vezana na
     * tuj prostor: del ni Word ali ODF, ne bere se tiho (pravilo 7), razen v veji mc, ki se ne bere.
     */
    fun dodaj(notr: String, globina: Int, preskoceno: Boolean) {
        val prej = nazaj.size
        atributi(notr) { a, b, v0, v1 ->
            if (notr.startsWith("xmlns", a) && (b - a == 5 || notr[a + 5] == ':')) {
                val p = notr.substring(minOf(a + 6, b), b)
                val u = odkodirajXml(notr.substring(v0, v1))
                if (uri[p] != u) {
                    val kanon = PROSTORI[u]
                    if (kanon == null && p in NASE_PREDPONE && !preskoceno) throw Poskodovan()
                    nazaj += Razveljavitev(globina, p, uri[p], imena[p])
                    uri[p] = u
                    // predpona, ki jo bralnik pozna, a je vezana drugam, dobi ime, ki ga ne pozna nihce
                    val nova = kanon ?: if (p.isNotEmpty() && p in KANONICNE) "tuj-$p" else p
                    if (nova == p) imena.remove(p) else imena[p] = nova
                }
            }
            false
        }
        if (nazaj.size != prej) prevedena = HashMap()
    }

    /** Konec elementa na [globina]: njegove deklaracije ne veljajo vec. */
    fun vrni(globina: Int) {
        if (nazaj.lastOrNull()?.globina != globina) return
        while (nazaj.lastOrNull()?.globina == globina) {
            val r = nazaj.removeAt(nazaj.lastIndex)
            if (r.uri == null) uri.remove(r.p) else uri[r.p] = r.uri
            if (r.ime == null) imena.remove(r.p) else imena[r.p] = r.ime
        }
        prevedena = HashMap()
    }
}

/**
 * Ime z obicajno predpono. Predpona elementa velja samo v obsegu svoje deklaracije; elementa brez nje Word ne odpre. Ime atributa ima svoj
 * kljuc, da atribut z nedeklarirano predpono ne odpre poti elementu z isto (racunalnik ima en kljuc za oboje).
 */
private fun kanonicno(v: Vezave, ime: String, element: Boolean): String {
    val kljuc = if (element) ime else "@$ime"
    v.prevedena[kljuc]?.let { return it }
    val i = ime.indexOf(':')
    if (element && i >= 0 && ime.substring(0, i) !in v.uri) throw Poskodovan()
    val p = v.imena[if (i < 0) "" else ime.substring(0, i)]
    val k = if (p == null) ime else (if (p.isEmpty()) "" else "$p:") + ime.substring(i + 1)
    if (v.prevedena.size < 5000) v.prevedena[kljuc] = k
    return k
}

/** Oznaka z obicajnimi predponami atributov (privzeti prostor za atribute ne velja); vrednosti v dvojnih narekovajih. */
private fun zNasimiPredponami(v: Vezave, ime: String, notr: String, prazna: Boolean): String {
    val sb = StringBuilder(ime)
    atributi(notr) { a, b, v0, v1 ->
        val at = notr.substring(a, b)
        sb.append(' ').append(if (':' in at && !at.startsWith("xmlns:")) kanonicno(v, at, false) else at)
            .append("=\"").append(notr.substring(v0, v1).replace("\"", "&quot;")).append('"')
        false
    }
    if (prazna) sb.append('/')
    return sb.toString()
}

/** Najvecja globina elementov v delu dokumenta; globlje je neberljivo (namesto casovne meje racunalnika). */
private const val NAJGLOBLJE = 1000

/** Najvec znakov besedila ene veje mc za primerjavo (pomnilnik telefona); daljsi veji veljata za razlicni. */
private const val NAJVEC_BESEDILA_VEJE = 1 shl 16

/**
 * Odprt mc:AlternateContent. [besedila]: besedilo w:t, a:t in m:t izbrane in preskocenih vej brez presledkov, za primerjavo, ko Word in
 * LibreOffice lahko pokazeta drugo vejo ([negotova]).
 */
private class Alternativa {
    var izbrana = false
    var preskocena = false
    var negotova = false
    val besedila = arrayOf(StringBuilder(), StringBuilder())
    val predolgo = BooleanArray(2)

    fun dodaj(veja: Int, s: CharSequence) {
        val sb = besedila[veja]
        for (c in s) {
            if (jsPresledek(c.code)) continue
            if (sb.length >= NAJVEC_BESEDILA_VEJE) { predolgo[veja] = true; return }
            sb.append(c)
        }
    }

    /** Izbrana veja vgnezdene alternative je del izbrane veje te (kot da bi se besedilo pisalo v vse odprte, brez dela za vsako). */
    fun prevzemi(a: Alternativa) {
        dodaj(0, a.besedila[0])
        if (a.predolgo[0]) predolgo[0] = true
    }

    val razlicni get() = predolgo[0] || predolgo[1] || !besedila[0].contentEquals(besedila[1])
}

/**
 * EDINI prehod cez XML za vse dele (kot prehodiXml racunalnika). [oznaka] dobi se sklad odprtih elementov nad njo (zadnji je stars, brez
 * elementov mc), [besedilo] ime elementa, v katerem je. Imena imajo obicajne predpone po imenskem prostoru v obsegu deklaracije. Komentar in
 * ukaz za obdelavo se preskocita kjer koli, CDATA je besedilo (Word in Writer ga pokazeta).
 * [neizbrano]: mc:AlternateContent brez veje, ki bi jo znali brati; [razlika]: Word in LibreOffice lahko pokazeta veji z razlicnim besedilom;
 * [preskoceno]: ime elementa v veji mc z zahtevo, ki je ne poznamo (Word jo morda pokaze; veja za ze izbrano se ne pokaze).
 * Vrne false, ce XML ni pravilno gnezden ali zakljucen (tudi komentar ali ukaz), ima DTD ali drugo »<!«, vec korenov ali besedilo zunaj
 * korena (Word tak del zavrne); [Poskodovan], ce je element s predpono brez deklaracije ali nasa predpona vezana na tuj prostor. Besedilo
 * povsem brez xmlns je odlomek z nasimi predponami.
 */
internal fun prehodiXml(
    xml: String, oznaka: (Oznaka, List<String>) -> Unit, besedilo: (String, String) -> Unit, neizbrano: (() -> Unit)? = null,
    razlika: (() -> Unit)? = null, preskoceno: ((String) -> Unit)? = null,
): Boolean {
    val vezave = Vezave()
    val odprti = ArrayList<String>() // imena, kot so zapisana
    val vsi = ArrayList<String>() // ista z obicajno predpono
    val sklad = ArrayList<String>() // brez elementov mc
    val alternative = ArrayList<Alternativa>()
    var preskok = 0 // globina, na kateri se je zacela preskocena veja mc
    var neznana = false // preskocena veja ima neznano zahtevo (ni preskocena zaradi ze izbrane)
    var koren = false
    var prostor = xml.indexOf("xmlns")
    val odlomek = prostor < 0
    fun beseda(s: String): Boolean {
        val stars = vsi.lastOrNull() ?: return s.isBlank()
        if (stars == "w:t" || stars == "a:t" || stars == "m:t") alternative.lastOrNull()?.dodaj(if (preskok > 0) 1 else 0, s)
        if (preskok == 0) besedilo(s, sklad.lastOrNull() ?: "")
        return true
    }
    var i = if (xml.startsWith('﻿')) 1 else 0
    while (i < xml.length) {
        val lt = xml.indexOf('<', i)
        if (lt < 0) { if (!beseda(xml.substring(i))) return false; break }
        if (lt > i && !beseda(xml.substring(i, lt))) return false
        val prvi = xml.getOrElse(lt + 1) { ' ' }
        if (prvi == '!' || prvi == '?') {
            // komentar in ukaz za obdelavo kjer koli se preskocita (docx4j in drugi ju vstavljajo); drug »<!« (DTD) ni del dokumenta
            val (zacetek, konec) = when {
                prvi == '?' -> "<?" to "?>"
                xml.startsWith("<!--", lt) -> "<!--" to "-->"
                xml.startsWith("<![CDATA[", lt) -> "<![CDATA[" to "]]>"
                else -> return false
            }
            val k = xml.indexOf(konec, lt + zacetek.length)
            if (k < 0) return false
            if (konec == "]]>" && !beseda(xml.substring(lt + 9, k).replace("&", "&amp;"))) return false
            i = k + konec.length
            continue
        }
        // znak »>« je dovoljen v narekovajih vrednosti atributa: oznaka se konca sele zunaj njih
        var gt = -1
        var j = lt + 1
        while (j < xml.length) {
            val c = xml[j]
            if (c == '>') { gt = j; break }
            if (c == '"' || c == '\'') { j = xml.indexOf(c, j + 1); if (j < 0) break }
            j++
        }
        if (gt < 0) return false
        i = gt + 1
        if (prvi == '/') {
            val ime = vsi.removeLastOrNull() ?: return false
            if (odprti.removeAt(odprti.lastIndex) != xml.substring(lt + 2, gt).trimEnd()) return false
            val stars = vsi.lastOrNull()
            if (preskok > 0) { if (odprti.size < preskok) preskok = 0 }
            else if (ime == "mc:AlternateContent") {
                val a = alternative.removeAt(alternative.lastIndex)
                if (!a.izbrana && a.preskocena) neizbrano?.invoke()
                else if (a.negotova && a.razlicni) razlika?.invoke()
                alternative.lastOrNull()?.prevzemi(a)
            } else if ((ime != "mc:Choice" && ime != "mc:Fallback") || stars != "mc:AlternateContent") {
                sklad.removeAt(sklad.lastIndex)
                oznaka(Oznaka(ime, true, false, "/$ime"), sklad)
            }
            vezave.vrni(odprti.size)
            continue
        }
        var k = lt + 1
        while (k < gt && !presledek(xml[k]) && xml[k] != '/') k++
        val surovo = xml.substring(lt + 1, k)
        if (surovo.isEmpty()) return false
        val prazna = xml[gt - 1] == '/'
        var notr = xml.substring(lt + 1, gt)
        if (prostor in 0 until lt) prostor = xml.indexOf("xmlns", lt)
        if (prostor in 0 until gt) vezave.dodaj(notr, odprti.size, preskok > 0)
        val ime = if (odlomek) surovo else kanonicno(vezave, surovo, true)
        if (odprti.isEmpty()) { if (koren) return false; koren = true }
        if (vezave.imena.isNotEmpty() && preskok == 0 && (vezave.imena.size > 1 || "" !in vezave.imena)) notr = zNasimiPredponami(vezave, ime, notr, prazna)
        if (!prazna) {
            odprti += surovo
            // shortcut: globlje gnezdenje Word in LibreOffice ne piseta; napaden dokument bi seznamom dal kvadratno delo
            if (odprti.size > NAJGLOBLJE) return false
        }
        val stars = vsi.lastOrNull()
        if (!prazna) vsi += ime
        val a = alternative.lastOrNull()
        when {
            preskok > 0 -> {
                // slika smeska (w16se:symEx) ima v nadomestni veji isti znak
                if (ime == "w16se:symEx" && a != null) a.negotova = false
                if (neznana) preskoceno?.invoke(ime)
            }
            ime == "mc:AlternateContent" -> if (!prazna) alternative += Alternativa()
            (ime == "mc:Choice" || ime == "mc:Fallback") && stars == "mc:AlternateContent" && a != null -> {
                val zahteve = (atribut(notr, "Requires") ?: "").split(PRESLEDKI).filter { it.isNotEmpty() }
                    .map { p -> p to (vezave.uri[p]?.let { PROSTORI[it] } ?: "") }
                // LibreOffice ne gleda prostora, temvec ime predpone
                if (ime == "mc:Choice" && !zahteve.all { (p, k) -> p == k && k in MC_ENOTNO }) a.negotova = true
                if (!a.izbrana && (ime == "mc:Fallback" || zahteve.all { it.second in MC_PODPRTO })) a.izbrana = true
                else if (!prazna) { a.preskocena = true; preskok = odprti.size; neznana = !a.izbrana }
            }
            else -> {
                oznaka(Oznaka(ime, false, prazna, notr), sklad)
                if (!prazna) sklad += ime
            }
        }
        if (prazna) vezave.vrni(odprti.size)
    }
    return odprti.isEmpty()
}

/** Del s predponami brez ene same deklaracije xmlns: Word in LibreOffice ga ne odpreta (racunalnik: dokument je poskodovan). */
internal fun predponaBrezDeklaracije(xml: String): Boolean {
    if ("xmlns" in xml) return false
    var ima = false
    try { prehodiXml(xml, { o, _ -> if (':' in o.ime) { ima = true; throw Dovolj() } }, { _, _ -> }) } catch (_: Dovolj) { }
    return ima
}

/** Ime korenskega elementa z obicajno predpono (»w:document«); "" = del nima elementa ali ni XML. */
internal fun korenXml(xml: String): String {
    var ime = ""
    try { prehodiXml(xml, { o, _ -> ime = o.ime; throw Dovolj() }, { _, _ -> }) } catch (_: Dovolj) { }
    return ime
}

/**
 * Izhod z mejo znakov SPROTI: ko je meja presezena, se razclemba ustavi ([Dovolj]); zbrano besedilo je takrat za en znak daljse od meje
 * (oznaka prereza). Kdor bere naprej, vidi [poln].
 */
internal class Zbiralnik(private val znakov: Int) {
    private val sb = StringBuilder()
    var poln = false
        private set
    val dolzina get() = sb.length

    fun konca(s: String) = sb.endsWith(s)
    fun odrezi(n: Int) = sb.setLength(maxOf(0, sb.length - n))

    fun dodaj(s: String) {
        if (s.isEmpty()) return
        val ostane = znakov.toLong() + 1 - sb.length
        if (s.length >= ostane) {
            sb.append(s, 0, ostane.toInt().coerceAtLeast(0))
            poln = true
            throw Dovolj()
        }
        sb.append(s)
    }

    /** Izvede [delo]; ustavitev ob meji ni napaka. */
    fun zakljuci(delo: () -> Unit): String {
        try { delo() } catch (_: Dovolj) { }
        return sb.toString()
    }
}

/** parseFloat iz JavaScripta: stevilo na zacetku niza (»150%« = 150), sicer NaN. */
private val ZACETNO_STEVILO = Regex("^\\s*[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?")
internal fun jsFloat(s: String?): Double = s?.let { ZACETNO_STEVILO.find(it)?.value?.trim()?.toDoubleOrNull() } ?: Double.NaN

/** Number() iz JavaScripta za celo stevilo ali decimalni zapis; prazen niz = 0, neveljavno = NaN. */
internal fun jsNumber(s: String?): Double {
    if (s == null) return Double.NaN
    val t = s.trim()
    if (t.isEmpty()) return 0.0
    if (t.startsWith("0x") || t.startsWith("0X")) return t.substring(2).toLongOrNull(16)?.toDouble() ?: Double.NaN
    return t.toDoubleOrNull()?.takeIf { !t.endsWith('f') && !t.endsWith('d') && !t.endsWith('F') && !t.endsWith('D') } ?: Double.NaN
}
