package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.math.abs
import kotlin.math.max

/**
 * Zaprti svet vrednosti (skupna pravila vidnosti, tocka 17): dokument-dovoljeno.json pove, kateri element, atribut in obseg vrednosti je
 * dokazano neskodljiv za vidnost. Vse drugo je neznano: besedilo se prebere in dobi oznako NEPREVERJENO. Isto tabelo bere racunalnik
 * (dokument-svet.ts), zato obsegi in izjeme sodijo vanjo, ne v to kodo; VidnostPrimeriTest preveri, da je enaka racunalnikovi.
 */
internal object Dovoljeno {
    val tabela: JsonObject by lazy {
        val b = Dovoljeno::class.java.getResourceAsStream("/dokumenti/dokument-dovoljeno.json")!!.use { it.readBytes() }
        Json.parseToJsonElement(b.toString(Charsets.UTF_8)).jsonObject
    }
}

/** Presledek kot \s v JavaScriptu (jsPresledek) za regularne izraze. */
private const val JS_S = "[\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]"
private fun jsTrim(s: String) = s.trim { jsPresledek(it.code) }

/** Number() iz JavaScripta za niz iz stevk, pik in predznaka: neveljavno = NaN (primerjava z NaN je vedno false). */
private fun jsStevilo(s: String): Double = s.toDoubleOrNull() ?: Double.NaN

/** V tockah; dolzina brez enote je dovoljena samo kot 0. */
private val ENOTE = mapOf("pt" to 1.0, "cm" to 28.3465, "mm" to 2.83465, "in" to 72.0, "pc" to 12.0, "pi" to 12.0, "px" to 0.75)
private val DOLZINA = Regex("^$JS_S*([-+]?\\d*\\.?\\d+)(pt|cm|mm|in|pc|pi|px)?$JS_S*$")
private val ROB = Regex("^rob\\.\\.([\\d.]+)pt$")
private val OBSEG = Regex("^(-?[\\d.]*)\\.\\.(-?[\\d.]*)(pt|%)?$")
private val STEVILO = Regex("^$JS_S*([-+]?\\d*\\.?\\d+)(%?)$JS_S*$")
private val PRESLEDKI_JS = Regex("$JS_S+")

private val STEVILO_MERE = Regex("^$JS_S*[-+]?\\d+(?:\\.\\d+)?$JS_S*$")

/** DOCX mera v tockah (racunalnik: mera): stevilo [enot] (w:sz polovice tocke, drugo dvajsetine) ali dolzina z enoto (»1pt«); neveljavna = null. */
internal fun mera(v: String?, enot: Double = 20.0): Double? =
    if (v != null && STEVILO_MERE.matches(v)) jsStevilo(jsTrim(v)) / enot else dolzina(v).takeUnless { it.isNaN() }

/** Dolzina z enoto v tockah; brez enote (razen 0) ali neveljavna = NaN. */
internal fun dolzina(v: String?): Double {
    val m = DOLZINA.find(v ?: "") ?: return Double.NaN
    val n = jsStevilo(m.groupValues[1])
    val enota = m.groupValues[2]
    return if (enota.isNotEmpty() || n == 0.0) n * (ENOTE[enota] ?: 0.0) else Double.NaN
}

/**
 * Ali je vrednost [v] v obsegu [obseg] (»*«, »razresi«, natancna vrednost, »a..b«, »a..bpt«, »a..b%«, »rob..Npt«, alternative z »|«).
 * »razresi« velja samo, ce jo bralnik presodi sam ([razresi]); sicer je vrednost neznana (tocka 17: kdor je ne zna, jo steje za neznano).
 */
internal fun vObsegu(obseg: String, v: String, razresi: Boolean = true): Boolean = obseg.split('|').any { z ->
    if (z == "*" || (z == "razresi" && razresi) || z == v) return@any true
    // »0.5pt solid #000000«, »0.1cm 0.1cm 0.1cm«: vsaka dolzina najvec toliko, imena in barve so neskodljiva
    val rob = ROB.find(z)
    if (rob != null) {
        val meja = jsStevilo(rob.groupValues[1])
        return@any jsTrim(v).split(PRESLEDKI_JS).all { d -> !(d.isNotEmpty() && (d[0] == '-' || d[0] == '+' || d[0] == '.' || d[0] in '0'..'9')) || abs(dolzina(d)) <= meja }
    }
    val o = OBSEG.find(z) ?: return@any false
    val m = STEVILO.find(v)
    val n: Double = if (o.groupValues[3] == "pt") dolzina(v)
    else if (m != null && (m.groupValues[2] == "%") == (o.groupValues[3] == "%")) jsStevilo(m.groupValues[1]) else Double.NaN
    !n.isNaN() && (o.groupValues[1].isEmpty() || n >= jsStevilo(o.groupValues[1])) && (o.groupValues[2].isEmpty() || n <= jsStevilo(o.groupValues[2]))
}

/**
 * Vrednosti z obsegom »razresi«, ki jih telefon presodi sam, kot racunalnik: »element@atribut«, pod dolocenim starsem »stars/element@atribut«
 * (slog VML »element@atribut{lastnost}«, besedilo »element@#«). Vse druge so za telefon neznane: besedilo se prebere, oznaka NEPREVERJENO
 * (usklajevalec 22. 12.: kar telefon ne podpira, ne sme tiho manjkati). Tu ni obsegov, samo seznam zmoznosti bralnika: kljuc je tu, ce je
 * istovetnost ali sklic ali ce ga telefon presodi enako kot racunalnik (ali ga oba ne uporabljata). Ni jih tu: pisave teme, polja, glave po
 * straneh, geometrija strani, tabel in likov (za te so neskodljiva obmocja v [OBMOCJA]).
 */
internal val RAZRESI_TELEFON: Set<String> = setOf(
    // DOCX identitete in sklici
    "w:pStyle@w:val", "w:rStyle@w:val", "w:tblStyle@w:val", "w:basedOn@w:val", "w:style@w:styleId", "w:style@w:type", "w:style@w:default",
    "w:numId@w:val", "w:ilvl@w:val", "w:num@w:numId", "w:abstractNumId@w:val", "w:abstractNum@w:abstractNumId", "w:lvl@w:ilvl", "w:lvlOverride@w:ilvl",
    // opombe (sklic po w:id) in povezave slogov seznamov
    "w:footnote@w:id", "w:endnote@w:id", "w:footnoteReference@w:id", "w:endnoteReference@w:id", "w:numStyleLink@w:val", "w:styleLink@w:val",
    // DOCX stevilcenje
    "w:numFmt@w:val", "w:numFmt@w:format", "w:lvlText@w:val", "w:lvl/w:start@w:val", "w:startOverride@w:val", "w:isLgl@w:val", "w:lvlRestart@w:val", "w:lvlPicBulletId@w:val",
    // DOCX barve brez teme
    "w:color@w:val", "w:shd@w:val", "w:shd@w:color", "w:shd@w:fill", "w:highlight@w:val", "w:background@w:color",
    "a:srgbClr@val", "a:schemeClr@val", "a:prstClr@val", "a:sysClr@val", "a:sysClr@lastClr", "a:lumMod@val", "a:lumOff@val", "a:tint@val", "a:shade@val", "a:alpha@val",
    "w14:srgbClr@w14:val", "w14:schemeClr@w14:val", "w14:lumMod@w14:val", "w14:lumOff@w14:val", "w14:tint@w14:val", "w14:shade@w14:val", "w14:alpha@w14:val",
    // DOCX tek
    "w:vanish@w:val", "w:specVanish@w:val", "w:vertAlign@w:val",
    // velikost, sirina in razmik crk z mejami racunalnika (pod 3 pt, nad 96 pt, pod 50 % dvom), w:szCs za arabske in indijske crke (w:rtl, w:cs)
    "w:sz@w:val", "w:szCs@w:val", "w:w@w:val", "w:spacing@w:val", "w:rtl@w:val", "w:cs@w:val",
    "w:rFonts@w:ascii", "w:rFonts@w:hAnsi", "w:rFonts@w:eastAsia", "w:rFonts@w:cs", "w:rFonts@w:hint", "w:rFonts@w:cstheme", "w:rFonts@w:eastAsiaTheme", "w:sym@w:char", "w:sym@w:font",
    // DOCX slog tabele, nastavitve, obrazci, liki
    "w:tblLook@w:val", "w:tblLook@w:firstRow", "w:tblLook@w:lastRow", "w:tblLook@w:firstColumn", "w:tblLook@w:lastColumn", "w:tblLook@w:noHBand", "w:tblLook@w:noVBand",
    "w:tblStylePr@w:type", "w:tblStyleRowBandSize@w:val", "w:tblStyleColBandSize@w:val",
    "w:displayBackgroundShape@w:val", "w:clrSchemeMapping@w:bg1", "w:clrSchemeMapping@w:t1", "w:clrSchemeMapping@w:bg2", "w:clrSchemeMapping@w:t2", "w:altName@w:val",
    // barve teme: dve razlagi (Word tema, LibreOffice vrednost) kot na racunalniku (obeRazlagi)
    "w:color@w:themeColor", "w:color@w:themeTint", "w:color@w:themeShade", "w:background@w:themeColor", "w:background@w:themeTint", "w:background@w:themeShade",
    "w:shd@w:themeFill", "w:shd@w:themeFillTint", "w:shd@w:themeFillShade", "w:shd@w:themeColor", "w:shd@w:themeTint", "w:shd@w:themeShade",
    // preslikava naglasnih barv in povezav: telefon in racunalnik je ne uporabljata (barve accent in hlink sta iz teme)
    "w:clrSchemeMapping@w:accent1", "w:clrSchemeMapping@w:accent2", "w:clrSchemeMapping@w:accent3", "w:clrSchemeMapping@w:accent4",
    "w:clrSchemeMapping@w:accent5", "w:clrSchemeMapping@w:accent6", "w:clrSchemeMapping@w:hyperlink", "w:clrSchemeMapping@w:followedHyperlink",
    "w:checked@w:val", "w:default@w:val", "w:listEntry@w:val", "w:result@w:val",
    "v:fill@on", "v:fill@type", "v:fill@opacity", "v:fill@color", "wp:docPr@hidden", "wps:cNvPr@hidden", "a:fontRef@idx", "v:textpath@string",
    // ODT identitete
    "style:style@style:name", "style:style@style:family", "style:style@style:parent-style-name", "text:span@text:style-name", "text:p@text:style-name", "text:h@text:style-name",
    "text:list@text:style-name", "text:list-style@style:name", "table:table-cell@table:style-name", "table:table@table:style-name", "table:table-row@table:style-name", "table:table-column@table:style-name",
    "draw:frame@draw:style-name", "draw:custom-shape@draw:style-name", "text:section@text:style-name", "style:default-style@style:family", "text:outline-style@style:name", "draw:line@draw:style-name", "draw:g@draw:style-name",
    // ODT stevilcenje
    "text:list-level-style-number@text:level", "text:list-level-style-number@style:num-format", "text:list-level-style-number@style:num-suffix", "text:list-level-style-number@style:num-prefix",
    "text:list-level-style-number@text:display-levels", "text:list-level-style-number@text:start-value", "text:list-level-style-bullet@text:level",
    "text:outline-level-style@text:level", "text:outline-level-style@style:num-format", "text:outline-level-style@style:num-suffix", "text:outline-level-style@text:display-levels",
    "text:list@text:continue-numbering", "text:list-item@text:start-value", "text:h@text:outline-level",
    // ODT barve in prikaz
    "style:text-properties@fo:color", "style:text-properties@style:use-window-font-color",
    // ODT velikost (tudi vzhodnoazijska in kompleksna), prosojnost, sirina, dvig; pisava po style:font-face
    "style:text-properties@fo:font-size", "style:text-properties@style:font-size-asian", "style:text-properties@style:font-size-complex",
    "style:text-properties@loext:opacity", "style:text-properties@style:text-scale", "style:text-properties@style:text-position",
    "style:text-properties@style:font-name", "style:text-properties@fo:font-family", "style:font-face@style:name", "style:font-face@svg:font-family",
    "style:text-properties@fo:background-color", "style:paragraph-properties@fo:background-color",
    "style:table-cell-properties@fo:background-color", "style:section-properties@fo:background-color", "style:graphic-properties@draw:fill", "style:graphic-properties@draw:fill-color",
    "style:graphic-properties@fo:background-color", "style:header-footer-properties@fo:background-color", "style:text-properties@text:display", "text:section@text:display",
    // glave in noge: sklic po r:id (vrsto presodi bralnik, glej OBMOCJA in konecOdseka)
    "w:headerReference@r:id", "w:footerReference@r:id",
    // polje: kodo in izid presodi bralnik (POLJE_STRANI, drugo NEPREVERJENO); w:webHidden kot racunalnik (zunaj kazala dvom)
    "w:fldChar@w:fldCharType", "w:webHidden@w:val",
    // ODT strani: glavna stran, postavitev in slog risbe; zapis stevilke seznama (loext) kot racunalnik; slog seznama v slogu odstavka oba
    // ne uporabljata (stevilko da text:list)
    "style:master-page@style:name", "style:master-page@style:page-layout-name", "style:master-page@draw:style-name", "style:page-layout@style:name",
    "style:style@style:list-style-name", "text:list-level-style-number@loext:num-list-format", "text:outline-level-style@loext:num-list-format",
    // ODT kot racunalnik (OdtBralnik): raven poglavja sloga, slog in zapis oznake seznama, nadaljevanje seznama, slog povezave, kazala kot odsek
    "style:style@style:default-outline-level", "text:list-level-style-number@text:style-name", "text:list-level-style-bullet@text:style-name",
    "text:list-level-style-image@text:style-name", "text:list-level-style-image@text:level", "text:outline-level-style@text:style-name",
    "text:list-level-style-number@style:num-letter-sync", "text:outline-level-style@style:num-letter-sync", "text:outline-level-style@style:num-prefix",
    "text:outline-level-style@text:start-value", "text:list@text:continue-list", "text:a@text:style-name",
    "text:table-of-content@text:style-name", "text:alphabetical-index@text:style-name", "text:bibliography@text:style-name", "text:illustration-index@text:style-name",
    "text:table-index@text:style-name", "text:object-index@text:style-name", "text:user-index@text:style-name", "text:index-title@text:style-name",
)

/**
 * Lastnosti z obsegom »razresi«, ki jih telefon ne zna, a lahko besedilo, ki je po barvi skrito, pokazejo (okras crk, okvir odstavka na
 * drugem mestu): pravilo b zanje ne velja, ostanejo dvom kot neznana lastnost (racunalnik: okras ob skritem je dvom).
 */
private val RAZKRIVAJO: Set<String> = setOf(
    "w:emboss@w:val", "w:imprint@w:val", "w:outline@w:val", "w:shadow@w:val",
    "w:framePr@w:h", "w:framePr@w:hAnchor", "w:framePr@w:hRule", "w:framePr@w:vAnchor", "w:framePr@w:x", "w:framePr@w:y",
    "style:text-properties@fo:text-shadow", "style:text-properties@style:font-relief", "style:text-properties@style:text-outline",
)

/**
 * Neskodljivo obmocje vrednosti z obsegom »razresi«, ki jo racunalnik presodi s postavitvijo (strani, tabele, slike), telefon pa postavitve
 * nima (tocka 3, usklajevalec 22. 12.): v obmocju ni dvoma, zunaj njega in ob neznani vrednosti je vrednost nerazresena (NEPREVERJENO,
 * pravilo b). Zaprt seznam telefona z razlogom (racunalnik vrednosti razresi sam, zato niso v skupni tabeli); [drzi] dobi vrednost in celo
 * oznako. Odnos med obmocji (robova in stran, zamik in stran, sirina tabele) preveri [Geometrija].
 */
internal class Obmocje(val razlog: String, val drzi: (String, Oznaka) -> Boolean)

private val RELATIVNA_SIRINA = Regex("^(\\d{1,6})\\*$")
private val PRESLEDKI = Regex("\\s+")
private fun vVrstici(o: Oznaka) = o.a("text:anchor-type") == "as-char"

/** Kljuc: »element@atribut«, pod dolocenim starsem »stars/element@atribut«, lastnost sloga VML »element@atribut{lastnost}«. */
internal val OBMOCJA: Map<String, Obmocje> = HashMap<String, Obmocje>().apply {
    fun obseg(obseg: String, razlog: String, vararg kljuci: String) { for (k in kljuci) put(k, Obmocje(razlog) { v, _ -> vObsegu(obseg, v, false) }) }
    fun pogoj(razlog: String, vararg kljuci: String, drzi: (String, Oznaka) -> Boolean) { for (k in kljuci) put(k, Obmocje(razlog, drzi)) }
    // DOCX stran in odsek
    obseg("5670..31680", "stran od 100 mm do 22 palcev (najvec v Wordu)", "w:pgSz@w:w", "w:pgSz@w:h")
    obseg("0..15840", "rob ni negativen (negativni zgornji rob pusti besedilo cez glavo)", "w:pgMar@w:top", "w:pgMar@w:bottom", "w:pgMar@w:left", "w:pgMar@w:right")
    obseg("default|first|even", "glavo prve in sode strani bralnik pokaze po w:titlePg in w:evenAndOddHeaders; kadar je odvisna od stevila strani, " +
        "je NEPREVERJENO (konecOdseka)", "w:headerReference@w:type", "w:footerReference@w:type")
    obseg("separator|continuationSeparator|normal", "vrsta opombe: nesklicano bralnik izpusti (SKRITO), locilo s sklicem je dvom (program pokaze " +
        "crto); obvestilo o nadaljevanju je odvisno od strani", "w:footnote@w:type", "w:endnote@w:type")
    obseg("0..2880", "razmik med stolpci; vec stolpcev je dvom v [Geometrija]", "w:cols@w:space")
    obseg("nextPage", "odsek z nove strani: glava in noga veljata od prve strani odseka; zvezni in drugi prelomi so odvisni od strani", "w:type@w:val")
    // DOCX tabela
    obseg("284..31680", "stolpec vsaj 0,5 cm", "w:gridCol@w:w")
    obseg("auto|dxa|pct", "zapisana vrsta sirine (nil: brez sirine)", "w:tblW@w:type", "w:tcW@w:type")
    obseg("0..31680|0..100%", "sirina tabele ali celice (pct: petdesetine odstotka)", "w:tblW@w:w", "w:tcW@w:w")
    obseg("-1440..5670", "zamik tabele", "w:tblInd@w:w")
    obseg("fixed|autofit", "postavitev stolpcev", "w:tblLayout@w:type")
    obseg("0..567", "notranji rob celice do 1 cm", "w:tblCellMar/w:left@w:w", "w:tblCellMar/w:right@w:w", "w:tblCellMar/w:start@w:w", "w:tblCellMar/w:end@w:w")
    // DOCX odstavek
    obseg("-1440..6480", "zamik do devete ravni Wordovega seznama (9 x 720)", "w:ind@w:left", "w:ind@w:start")
    obseg("0..6480", "desni zamik do devete ravni seznama", "w:ind@w:right", "w:ind@w:end")
    obseg("0..1440", "prva vrstica ali viseci zamik do 1 palca", "w:ind@w:hanging", "w:ind@w:firstLine")
    obseg("0..1440", "razmik pred in za odstavkom do 72 pt", "w:spacing@w:before", "w:spacing@w:after")
    obseg("240..1440", "vrstice se ne prekrivajo (vsaj enojni razmik)", "w:spacing@w:line")
    obseg("auto|atLeast", "natancna visina vrstice (exact) odreze crke", "w:spacing@w:lineRule")
    obseg("0..15840", "tabulator", "w:tab@w:pos")
    obseg("left|start|center|right|end", "poravnava stevilke seznama", "w:lvlJc@w:val")
    // DOCX pisava teme: ime mesta; pisavo preveri a:latin v temi
    obseg("majorAscii|majorHAnsi|majorEastAsia|majorBidi|minorAscii|minorHAnsi|minorEastAsia|minorBidi", "ime mesta pisave teme; pisava simbolov v temi " +
        "je dvom (a:latin)", "w:rFonts@w:asciiTheme", "w:rFonts@w:hAnsiTheme")
    pogoj("pisava teme skrije besedilo samo kot pisava simbolov", "a:majorFont/a:latin@typeface", "a:minorFont/a:latin@typeface") { v, _ -> !jeSimbolna(jsTrim(v).lowercase()) }
    obseg("0..1999", "privzeti slog novih likov v temi (a:objectDefaults) ne velja za obstojece besedilo", "a:style/a:fillRef@idx")
    // DOCX slika v vrstici besedila ne prekrije; besedilo v liku v vrstici ostane dvom (DocxBralnik: polje lika)
    obseg("0..20116800", "slika do 22 palcev; visino do strani preveri [Geometrija]", "a:ext@cx", "a:ext@cy")
    obseg("0", "slika brez odmika v svojem okviru", "a:off@x", "a:off@y")
    obseg("rect", "pravokotna slika", "pic:spPr/a:prstGeom@prst")
    pogoj("lik VML v vrstici (brez position:absolute) besedila ne prekrije", "v:shape@style{width}", "v:shape@style{height}") { v, o ->
        "position:absolute" !in (o.a("style") ?: "").replace(PRESLEDKI, "").lowercase().split(';') && vObsegu("0..1584pt", v, false)
    }
    // ODT stran
    obseg("283.46..1584pt", "stran od 100 mm do 22 palcev", "style:page-layout-properties@fo:page-width", "style:page-layout-properties@fo:page-height")
    obseg("0..1584pt", "lega tabulatorja; odnos do roba strani preveri [Geometrija]", "style:tab-stop@style:position")
    obseg("left|center|right|char", "vrsta tabulatorja", "style:tab-stop@style:type")
    // ODT odstavek in seznam
    obseg("100..300%|normal", "sorazmerni razmik vrstic od enojnega do trojnega (manjsi odreze crke, dolzina je natancna visina)", "style:paragraph-properties@fo:line-height")
    obseg("-28.35..324pt", "zamik do 11,43 cm (kot deveta raven Wordovega seznama)", "style:paragraph-properties@fo:margin-left", "style:list-level-label-alignment@fo:margin-left")
    obseg("0..324pt", "desni zamik", "style:paragraph-properties@fo:margin-right")
    obseg("-56.7..56.7pt", "prva vrstica do 2 cm v obe smeri", "style:paragraph-properties@fo:text-indent", "style:list-level-label-alignment@fo:text-indent")
    obseg("true|false", "brez razmika med odstavki istega sloga", "style:paragraph-properties@style:contextual-spacing")
    // ODT tabela
    pogoj("delez stolpca vsaj 1000/65535 sirine tabele (LibreOffice zapise delez do 65535)", "style:table-column-properties@style:rel-column-width") { v, _ ->
        RELATIVNA_SIRINA.matchEntire(jsTrim(v))?.groupValues?.get(1)?.toIntOrNull()?.let { it in 1000..65535 } == true
    }
    obseg("margins|left|center|right", "poravnava tabele; zapisana sirina (style:width) ostane dvom", "style:table-properties@table:align")
    // odsek v enem stolpcu (kazalo LibreOffice); vec stolpcev ostane dvom kot w:cols v DOCX, razmik velja samo med stolpci
    obseg("0..1", "en stolpec odseka", "style:columns@fo:column-count")
    obseg("0..144pt", "razmik med stolpci (kot w:cols@w:space)", "style:columns@fo:column-gap")
    obseg("string", "celica z besedilom: LibreOffice pokaze zapisano besedilo (stevilko ali formulo izracuna sam)", "table:table-cell@office:value-type")
    obseg("1..1024", "ponovljeni stolpci; celice zunaj stolpcev preveri bralnik (OdtBralnik)", "table:table-column@table:number-columns-repeated")
    // ODT okvir v vrstici besedila ne prekrije; plavajoci okvir ostane dvom, besedilo v okvirju v vrstici tudi (OdtBralnik)
    obseg("as-char", "okvir v vrstici", "draw:frame@text:anchor-type")
    // DOCX (DocxBralnik): razpon celice c.razpon, plast lika (behindDoc), polna vrsta lika (votla in neznana ostaneta dvom), lik brez polnila iz sloga;
    // lega zasidranega lika (relativeFrom, relativeHeight) ostane dvom: racunalnik jo presodi z geometrijo, telefon je nima
    obseg("1..63", "razpon celice", "w:gridSpan@w:val")
    // racunalnik: lik prekrije besedilo telesa samo, ce ga besedilo ne obide (style:wrap run-through) in ni za njim; drugo ni oznaka
    pogoj("besedilo obide okvir (ni run-through)", "style:graphic-properties@style:wrap") { v, _ -> v != "run-through" }
    pogoj("plast velja samo za okvir brez obliva", "style:graphic-properties@style:run-through") { _, o -> o.a("style:wrap").let { it != null && it != "run-through" } }
    obseg("lr-tb", "vodoravna pisava", "style:table-cell-properties@style:writing-mode")
    obseg("14.17..1584pt", "stolpec vsaj 0,5 cm (kot w:gridCol); sirina tabele ostane dvom", "style:table-column-properties@style:column-width")
    // ODT: polno polnilo iz loext:graphic-properties bere OdtBralnik kot style:graphic-properties (brez polnila ostane dvom); polna vrsta lika
    obseg("solid", "polno polnilo", "loext:graphic-properties@draw:fill")
    pogoj("barva polnila", "loext:graphic-properties@draw:fill-color") { v, _ -> v.matches(Regex("#[0-9a-fA-F]{6}")) }
    pogoj("velikost okvirja v vrstici do 22 palcev", "draw:frame@svg:width", "draw:frame@svg:height") { v, o -> vVrstici(o) && vObsegu("0..1584pt", v, false) }
    pogoj("vrstni red risanja okvirja v vrstici", "draw:frame@draw:z-index") { v, o -> vVrstici(o) && vObsegu("0..65535", v, false) }
}

/**
 * Odnos med neskodljivimi obmocji (tocka 3): telefon postavitve ne prenasa, preveri pa, da robova skupaj zasedeta najvec pol strani, da se
 * besedilo z najvecjim zamikom ali tabulatorjem zacne vsaj 1 cm pred desnim robom strani, da najsirsa tabela ne seze cez stran in da viseci
 * ali negativni zamik ne seze cez levi rob. Od 18.00 (skupna tabela): levi tabulator ostane pred desnim robom besedila, slika v vrstici z ucinkom ni
 * visja od besedila strani, celice v vrsti so sirse od svojih robov (10,8 pt); vec stolpcev odseka in tabela v celici sta dvom (telefon geometrije
 * ne racuna, primer je izjema z razlogom). Najvecje vrednosti so iz vseh delov in slogov dokumenta (tudi neuporabljenih): dvom je lahko
 * odvec, tih ni nikoli. Mere v tockah; brez strani A4 po sirini in Letter po visini, brez levega roba 2,54 cm (Word) za zacetek besedila in
 * 2 cm (LibreOffice) za viseci zamik.
 */
internal class Geometrija {
    private class Odsek { var w = 595.3; var h = 792.0; var l: Double? = null; var r = 0.0; var t = 0.0; var b = 0.0 }
    private val odseki = ArrayList<Odsek>()
    private var zamik = 0.0
    private var prva = 0.0
    private var visi = 0.0
    private var levo = 0.0
    private var tab = 0.0
    private var tabela = 0.0
    private var tabelaZamik = 0.0
    private var vrsta = 0.0
    private var odstotek = false
    /** levi (ne desni) tabulator: besedilo za njim tece v desno, zato mora biti pred desnim robom besedila; ODT od zamika odstavka */
    private var levi = 0.0
    private var leviOdt = 0.0
    private var zamikOdstavka = 0.0
    /** telefon geometrije ne racuna: vec stolpcev odseka in tabela v celici sta dvom */
    private var postavitev = false
    /** najvec celic v vrsti: brez mreze (ali z vec celicami od nje) program stolpce razdeli enako, ozji od robov celice ne sprejmejo besedila */
    private var celic = 0
    private var najvecCelic = 0
    private var stolpcev = 0
    /** najvisja slika z ucinkom (wp:extent, wp:effectExtent), v tockah */
    private var slika = 0.0
    private var zadnjaSlika = 0.0

    private fun odsek() = odseki.lastOrNull() ?: Odsek().also { odseki += it }
    private fun zamik(x: Double?) { if (x == null || x.isNaN()) return; if (x >= 0) zamik = max(zamik, x) else levo = max(levo, -x) }
    private fun prvaVrstica(x: Double?) { if (x == null || x.isNaN()) return; if (x >= 0) prva = max(prva, x) else visi = max(visi, -x) }

    fun zapomni(o: Oznaka, sklad: List<String>) {
        fun m(ime: String) = mera(o.a(ime))
        fun d(ime: String) = o.a(ime)?.let(::dolzina)?.takeUnless { it.isNaN() }
        fun emu(ime: String) = jsNumber(o.a(ime)).takeUnless { it.isNaN() }?.div(EMU)
        fun celo(ime: String) = jsNumber(o.a(ime)).takeUnless { it.isNaN() }?.toInt() ?: 1
        when (o.ime) {
            "w:sectPr" -> odseki += Odsek()
            "w:pgSz" -> odsek().run { m("w:w")?.let { w = it }; m("w:h")?.let { h = it } }
            "w:pgMar" -> odsek().run { l = (m("w:left") ?: 0.0) + (m("w:gutter") ?: 0.0); r = m("w:right") ?: 0.0; t = abs(m("w:top") ?: 0.0); b = abs(m("w:bottom") ?: 0.0) }
            "w:ind" -> { zamik(m("w:left")); zamik(m("w:start")); prvaVrstica(m("w:firstLine")); prvaVrstica(m("w:hanging")?.let { -it }) }
            "w:tab" -> m("w:pos")?.let { tab = max(tab, it); if (o.a("w:val") !in DESNI) levi = max(levi, it) }
            "w:cols" -> { stolpcev = 0; if (celo("w:num") > 1) postavitev = true }
            "w:col" -> if (++stolpcev > 1) postavitev = true
            "w:tbl" -> if ("w:tc" in sklad) postavitev = true
            "w:tr" -> celic = 0
            "w:tc" -> najvecCelic = max(najvecCelic, ++celic)
            // slika v vrstici, visja od besedila strani, potisne besedilo iste vrstice pod stran
            "wp:extent" -> if (sklad.lastOrNull() == "wp:inline") emu("cy")?.let { zadnjaSlika = it; slika = max(slika, it) }
            "wp:effectExtent" -> if (sklad.lastOrNull() == "wp:inline") slika = max(slika, zadnjaSlika + max(0.0, emu("t") ?: 0.0) + max(0.0, emu("b") ?: 0.0))
            "w:tblInd" -> m("w:w")?.let { if (it >= 0) tabelaZamik = max(tabelaZamik, it) else levo = max(levo, -it) }
            "w:tblGrid" -> vrsta = 0.0
            "w:gridCol" -> m("w:w")?.let { vrsta += it; tabela = max(tabela, vrsta) }
            "w:tblW", "w:tcW" -> when (o.a("w:type") ?: "dxa") {
                "dxa" -> m("w:w")?.let { tabela = max(tabela, it) }
                // petdesetine odstotka ali »50%«
                "pct" -> o.a("w:w")?.let { s -> val p = if (s.trimEnd().endsWith("%")) jsFloat(s) else jsFloat(s) / 50; if (!(p <= 100.0)) odstotek = true }
            }
            "style:page-layout-properties" -> odseki += Odsek().apply {
                val rob = d("fo:margin")
                d("fo:page-width")?.let { w = it }; d("fo:page-height")?.let { h = it }
                l = d("fo:margin-left") ?: rob; r = d("fo:margin-right") ?: rob ?: 0.0; t = d("fo:margin-top") ?: rob ?: 0.0; b = d("fo:margin-bottom") ?: rob ?: 0.0
            }
            "style:paragraph-properties", "style:list-level-label-alignment" -> {
                zamik(d("fo:margin-left") ?: d("fo:margin")); prvaVrstica(d("fo:text-indent"))
                if (o.ime == "style:paragraph-properties") zamikOdstavka = max(0.0, d("fo:margin-left") ?: d("fo:margin") ?: 0.0)
            }
            // ODT: lega je od zamika odstavka (LibreOffice privzeto)
            "style:tab-stop" -> d("style:position")?.let { tab = max(tab, zamikOdstavka + it); if (o.a("style:type") != "right") leviOdt = max(leviOdt, it) }
        }
    }

    fun vDvomu(): Boolean = odstotek || postavitev || odseki.ifEmpty { listOf(Odsek()) }.any { s ->
        val l = s.l
        (l ?: 0.0) + s.r > s.w / 2 || s.t + s.b > s.h / 2 || visi + levo > (l ?: ROB_LO) ||
            (l ?: ROB_WORD) + max(zamik + prva, tab) > s.w - CM || (l ?: ROB_WORD) + tabelaZamik + tabela > s.w ||
            (l ?: ROB_WORD) + max(levi, if (leviOdt > 0) zamik + leviOdt else 0.0) > s.w - s.r ||
            slika > s.h - (if (l == null) 2 * ROB_WORD else s.t + s.b) || najvecCelic * ROBOVA_CELICE > s.w - (l ?: ROB_WORD) - (if (l == null) ROB_WORD else s.r)
    }

    private companion object {
        const val CM = 28.3465; const val ROB_WORD = 72.0; const val ROB_LO = 56.693; const val EMU = 12700.0; const val ROBOVA_CELICE = 10.8
        val DESNI = setOf("right", "end", "clear")
    }
}

/**
 * Izid presoje oznake v zaprtem svetu. [NERAZRESENA]: edini razlog je vrednost »razresi«, ki jo presodi racunalnik, telefon pa ne; po pravilu b
 * (usklajevalec 22. 12.) skritega besedila ne odpre (glej [presodi]). [NEZNANA]: zunaj tabele (tudi racunalnik je ne pozna) ali ponovitev.
 */
internal enum class Presoja { ZNANA, NERAZRESENA, NEZNANA }

/** Elementi, ki imajo v [RAZRESI_TELEFON] ali [OBMOCJA] vnos pod dolocenim starsem: izid preverbe je odvisen od starsa (predpomnilnik po starsu). */
private val RAZRESI_V_KONTEKSTU: Set<String> = (RAZRESI_TELEFON + OBMOCJA.keys).map { it.substringBefore('@') }.filter { '/' in it }.map { it.substringAfter('/') }.toSet()

/** »a b c«: v -> a: v, b: v, c: v. */
private fun poImenih(m: JsonObject): Map<String, JsonElement> {
    val izid = HashMap<String, JsonElement>()
    for ((imena, v) in m) for (ime in imena.split(' ')) izid[ime] = v
    return izid
}

/** JSON null (in manjkajoce) kot null, kot »??« v JavaScriptu. */
private fun JsonElement?.obstaja(): JsonElement? = this?.takeUnless { it is kotlinx.serialization.json.JsonNull }

private fun JsonElement?.niz(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

private val OBLIKE by lazy { Dovoljeno.tabela.getValue("oblike").jsonObject }
/** Vrste polj DOCX iz tabele (polja.docx: vrsta -> kode); racunalnik: vrstaPolja. */
private val POLJA_DOCX: Map<String, String> by lazy {
    HashMap<String, String>().apply {
        for ((vrsta, kode) in Dovoljeno.tabela.getValue("polja").jsonObject.getValue("docx").jsonObject) for (k in kode.jsonPrimitive.content.split(' ')) put(k, vrsta)
    }
}

/** Vrsta polja po prvi besedi kode (»=« je racun); neznano polje je »neznano« (racunalnik: vrstaPolja). */
internal fun vrstaPoljaDocx(koda: String): String =
    POLJA_DOCX[(Regex("""^\s*(=|[^\s"\\]+)""").find(koda)?.groupValues?.get(1) ?: "").uppercase()] ?: "neznano"
private val POLNE by lazy { (OBLIKE.getValue("docx").jsonPrimitive.content + " " + OBLIKE.getValue("odt").jsonPrimitive.content).split(' ').toSet() }
private val VOTLE by lazy { OBLIKE.getValue("votle").jsonPrimitive.content.split(' ').toSet() }
private val MSO_SPT = Regex("^mso-spt\\d+$")

/** Pravila elementa: null = element ni dovoljen, ZVEZDA = poljubni atributi, sicer atributi z obsegi. */
private val ZVEZDA: Map<String, JsonElement> = emptyMap()

/**
 * Zaprti svet ene vrste dokumenta (»docx« ali »odt«). Ena ustvaritev na dokument: predpomnilnika nista deljena med nitmi.
 * [presojevalec] je en na prehod cez del (spomni si ponovitev v vsebnikih).
 */
internal class Svet(vrsta: String) {
    private val elementi = poImenih(Dovoljeno.tabela.getValue(vrsta).jsonObject)
    /** imena, ki imajo pod dolocenim starsem svoja pravila */
    private val vKontekstu = elementi.keys.filter { '/' in it }.map { it.substring(it.indexOf('/') + 1) }.toSet()
    private val pravila = HashMap<String, Map<String, JsonElement>?>()
    private val splosna = prevedi(elementi["*"]) ?: emptyMap()
    private val kes = HashMap<String, Presoja>()
    private val enkrat = Dovoljeno.tabela.getValue("enkrat").jsonObject.getValue(vrsta).jsonObject
    private val vsebniki = enkrat.getValue("vsebniki").jsonPrimitive.content.split(' ').toSet()
    private val kljuci = poImenih(enkrat.getValue("kljuci").jsonObject).mapValues { it.value.jsonPrimitive.content }
    /** strani, zamiki in tabele vseh delov dokumenta (tocka 3) */
    val geometrija = Geometrija()

    private fun prevedi(p: JsonElement?): Map<String, JsonElement>? = when {
        p.obstaja() == null -> null
        p is JsonPrimitive -> ZVEZDA
        else -> poImenih(p as JsonObject)
    }

    private fun najdi(ime: String, stars: String): Map<String, JsonElement>? {
        val k = if (ime in vKontekstu && "$stars/$ime" in elementi) "$stars/$ime" else ime
        if (k in pravila) return pravila[k]
        return prevedi(elementi[k]).also { pravila[k] = it }
    }

    /** Slog VML: »margin-left:-9000pt;width:10pt«; [zna]: ali telefon lastnost z obsegom »razresi« presodi sam (»{lastnost}«). */
    private fun seznam(v: String, p: Map<String, JsonElement>, zna: (String, String) -> Boolean): Boolean = v.split(';').all { del ->
        val i = del.indexOf(':')
        if (i < 0) return@all jsTrim(del).isEmpty()
        val lastnost = jsTrim(del.substring(0, i)).lowercase()
        val o = p[lastnost].niz()
        val vrednost = jsTrim(del.substring(i + 1))
        o != null && vObsegu(o, vrednost, zna("{$lastnost}", vrednost))
    }

    /**
     * Ali telefon vrednost »razresi« [v] za [kljuc] (»element@atribut«) presodi sam: pod starsem [stars] ali povsod ([RAZRESI_TELEFON]) ali
     * je v neskodljivem obmocju ([OBMOCJA]).
     */
    private fun zna(stars: String, kljuc: String, v: String, o: Oznaka) =
        "$stars/$kljuc" in RAZRESI_TELEFON || kljuc in RAZRESI_TELEFON || (OBMOCJA["$stars/$kljuc"] ?: OBMOCJA[kljuc])?.drzi?.invoke(v, o) == true

    /** Vsi atributi: neznan (tudi z »razresi« za vse) prevlada nad nerazresenim, ne glede na vrstni red. */
    private fun preveri(o: Oznaka, stars: String): Presoja {
        val p = najdi(o.ime, stars) ?: return Presoja.NEZNANA
        if (p === ZVEZDA) return Presoja.ZNANA
        var izid = Presoja.ZNANA
        for ((ime, surovo) in vsiAtributi(o.notr)) {
            if (ime == "xmlns" || ime.startsWith("xmlns:")) continue
            val obseg = p[ime].obstaja() ?: splosna[ime].obstaja()
            val v = odkodirajXml(surovo)
            val kljuc = "${o.ime}@$ime"
            fun drzi(zna: (String, String) -> Boolean) =
                obseg.niz()?.let { vObsegu(it, v, zna(kljuc, v)) } ?: (obseg is JsonObject && seznam(v, poImenih(obseg)) { k, w -> zna(kljuc + k, w) })
            if (drzi { k, w -> zna(stars, k, w, o) }) continue
            if (kljuc in RAZKRIVAJO || !drzi { _, _ -> true }) return Presoja.NEZNANA
            izid = Presoja.NERAZRESENA
        }
        return izid
    }

    /** Izid oznake (oznake se ponavljajo: izid se hrani po celi oznaki). */
    fun presoja(o: Oznaka, stars: String): Presoja {
        val k = if (o.ime in vKontekstu || o.ime in RAZRESI_V_KONTEKSTU) "$stars/${o.notr}" else o.notr
        kes[k]?.let { return it }
        return preveri(o, stars).also { if (kes.size < 4000) kes[k] = it }
    }

    /** Element, njegov atribut ali vrednost, ki je v tabeli ni ali je telefon ne zna presoditi. */
    fun neznan(o: Oznaka, stars: String): Boolean = presoja(o, stars) != Presoja.ZNANA

    /**
     * Oblika lika (ime DrawingML ali ODF, tudi »ooxml-« + ime): »polna« = polnilo zanesljivo pokrije obmocje besedila, »votla«, sicer »neznana«
     * (LibreOffice je ne narise ali jo narise po svoje). Seznami so v tabeli (oblike), ne v kodi.
     */
    fun oblika(ime: String): String {
        val k = ime.removePrefix("ooxml-")
        return if (k in POLNE) "polna" else if (k in VOTLE || MSO_SPT.matches(k)) "votla" else "neznana"
    }

    /** Besedilo elementa, ki nosi vrednost (wp14:pctWidth): zunaj obsega. */
    fun neznanoBesedilo(s: String, ime: String): Boolean {
        val p = najdi(ime, "")
        val obseg = if (p != null && p !== ZVEZDA) p["#"].niz() else null
        return obseg != null && !vObsegu(obseg, jsTrim(s), "$ime@#" in RAZRESI_TELEFON)
    }

    /**
     * Presoja enega prehoda cez del: izid oznake (glej [presoja]); ponovitev v vsebniku lastnosti je neznana: ista lastnost z drugo vrednostjo,
     * drug vsebnik iste vrste ali drug element z istim kljucem.
     */
    fun presojevalec(): (Oznaka, List<String>) -> Presoja {
        val otroci = ArrayList<HashMap<String, String>?>() // ze videni otroci odprtih elementov po globini
        fun nastavi(i: Int, m: HashMap<String, String>?) { while (otroci.size <= i) otroci += null; otroci[i] = m }
        return { o, sklad ->
            val n = sklad.size
            val stars = if (n > 0) sklad[n - 1] else ""
            if (!o.zapira) geometrija.zapomni(o, sklad)
            if (!o.prazna) nastavi(n + 1, null)
            val k = kljuci[o.ime]
            var ponovljen = false
            val vsebnik = o.ime in vsebniki
            if (k != "*" && (k != null || vsebnik || stars in vsebniki)) {
                val kljuc = if (!k.isNullOrEmpty()) (listOf(o.ime) + k.split(' ').map { atribut(o.notr, it) ?: "" }).joinToString("|") else o.ime
                val videni = otroci.getOrNull(n) ?: HashMap<String, String>().also { nastavi(n, it) }
                val vrednost = if (o.prazna) o.notr.dropLast(1).trimEnd { jsPresledek(it.code) } else o.notr
                val prej = videni[kljuc]
                if (prej == null) videni[kljuc] = vrednost
                else ponovljen = vsebnik || k != null || prej != vrednost
            }
            presoja(o, stars).let { if (ponovljen) Presoja.NEZNANA else it }
        }
    }
}
