package si.safeer.lina.samostojna

import kotlin.math.max
import kotlin.math.min
import kotlin.math.sign

/**
 * Bralnik ODT (isto vedenje kot jedroOdt racunalnika, dokument-odt.ts): zaprti svet (pravilo 10), ena veriga slogov (pravilo 11), stevilke
 * seznamov in poglavij, kot jih presteje LibreOffice (pravilo 12). Telefon dodatno pove komentarje in sledene spremembe (PREGLED). Slika brez
 * besedila (logotip) ni oznaka (pravilo 16), telo samo s sliko je (BralnikDokumentov.kt), besedilo v sliki ni prebrano (NEPREBRANO).
 */

private fun mnozicaOdt(s: String): Set<String> = s.split(' ').toSet()

// --- zaprti svet (pravilo 10) ----------------------------------------------------------------------------------------------------------------

private val BLOK_ODT = mnozicaOdt(
    "office:text text:section text:list-item text:list-header text:numbered-paragraph table:table-cell draw:text-box draw:custom-shape draw:rect draw:ellipse draw:circle draw:line draw:polyline draw:polygon draw:regular-polygon draw:path " +
        "draw:connector draw:caption draw:measure text:note-body text:index-body text:index-title style:header style:footer style:header-left style:footer-left style:header-first style:footer-first",
)

/** Polja z izpisanim izidom (datum, stran, sklic, spremenljivka ...): besedilo v njih je vidno. */
private val POLJE_ODT = Regex(
    "^text:(?:date|time|page-(?:number|continuation|count|variable-get)|sender-[a-z-]+|author-(?:name|initials)|chapter|file-name|template-name|sheet-name|variable-(?:set|get|input)|user-field-(?:get|input)|user-defined|sequence|expression|text-input|initial-creator|creation-(?:date|time)|description|print-(?:time|date)|printed-by|title|subject|keywords|editing-(?:cycles|duration)|modification-(?:time|date)|creator|(?:paragraph|word|character|table|image|object)-count|placeholder|note-ref|bibliography-mark|(?:sequence|reference|bookmark|footnote|endnote)-ref|measure|database-(?:display|name|row-number)|dde-connection|execute-macro|drop-down|table-formula|meta|meta-field)$",
)
private val VRSTICNI_ODT = mnozicaOdt("text:p text:h text:span text:a text:ruby-base text:ruby-text loext:content-control")
private val LIK_ODT = Regex("^draw:(?:custom-shape|rect|ellipse|circle|line|polyline|polygon|regular-polygon|path|connector|caption|measure)$")
private val OSTALI_NOSILCI_ODT = mnozicaOdt(
    "text:ruby text:note text:table-of-content text:illustration-index text:table-index text:object-index text:user-index text:alphabetical-index text:bibliography table:table-header-rows table:table-rows table:table-row-group draw:frame draw:g draw:a",
)
private val STARSI_ODT = mapOf(
    "table:table-row" to mnozicaOdt("table:table table:table-rows table:table-header-rows table:table-row-group"),
    "table:table-cell" to mnozicaOdt("table:table-row"),
    "text:list-item" to mnozicaOdt("text:list"),
    "text:list-header" to mnozicaOdt("text:list"),
    "draw:text-box" to mnozicaOdt("draw:frame"),
    "text:note-body" to mnozicaOdt("text:note"),
    "text:ruby-base" to mnozicaOdt("text:ruby"),
    "text:ruby-text" to mnozicaOdt("text:ruby"),
)
private val BLOK_IME_ODT = Regex("^(?:text:(?:p|h|list|section|index-body|index-title|numbered-paragraph)|table:table)$")

/** Alternativno besedilo slik in tabel ni vsebina dokumenta (ima ga vsak dopis z logotipom): ne prebere se in nima oznake. */
private val OPIS_ODT = mnozicaOdt("svg:title svg:desc table:title table:desc")

/** Znana nevidna vsebina: skripte, celice pod zdruzeno celico, skrita polja (SKRITO). */
private val NEVIDNO_ODT = mnozicaOdt("text:script table:covered-table-cell text:hidden-paragraph text:hidden-text")

/** Vidna vsebina, ki je drugje (vdelan predmet): NEPREBRANO. */
private val DRUGJE_ODT = mnozicaOdt("draw:object draw:object-ole draw:control draw:applet draw:plugin draw:floating-frame")

/** Komentarji in sledene spremembe: ne berejo se, lastnik izve (PREGLED). */
private val SLEDENO_ODT = mnozicaOdt("office:annotation text:tracked-changes")

/** Besedilo teh elementov ni besedilo dokumenta (sklic opombe, predloga kazala, slika v base64, avtor komentarja): brez oznake. */
private val BREZ_BESEDILA_ODT = Regex("^(?:dc|meta|config):|^(?:text:(?:note-citation|number|index-title-template|index-entry-span)|office:binary-data)$")

private val POGOJNA_ODT = mnozicaOdt("text:conditional-text text:hidden-text")

// --- slogi -----------------------------------------------------------------------------------------------------------------------------------

private val OBLIKE_ODT = mapOf("" to "none", "1" to "decimal", "a" to "lowerAlpha", "A" to "upperAlpha", "i" to "lowerRoman", "I" to "upperRoman")
private val ODSTOTEK_ODT = Regex("^[\\d.]+%$")
private val LEGA_ODT = Regex("^\\s*(super|sub|-?[\\d.]+%)(?:\\s+([\\d.]+)%)?")
private val RAVEN_SLOGA = Regex("^text:(?:list-level-style-(?:number|bullet|image)|outline-level-style)$")
private val LASTNOSTI_PODLAGE = Regex("^(?:style|loext):(?:paragraph|graphic|table-cell|table-row|table|section|drawing-page)-properties$")

private fun barvaOdt(v: String?): String? = if (v == null) null else if (v == "transparent") BREZ else hex(v) ?: NEZNANA

/** Slog ODT; [kritje]: kritje polnila v odstotkih, ce je manjse od 100. */
internal class SlogOdt(
    var stars: String? = null, var videz: Videz = Videz(), var ozadje: String? = null, var polnilo: String? = null, var barvaPolnila: String? = null,
    var kritje: Double? = null, var stran: String? = null, var poglavje: Double? = null,
) {
    fun kopija(v: Videz = videz) = SlogOdt(stars, v, ozadje, polnilo, barvaPolnila, kritje, stran, poglavje)
}

internal class NivoOdt(val oblika: String, val alineja: Boolean, val pred: String, val za: String, val prikaz: Int, val zacetek: Double, val zapis: String?, val slog: String?)
internal class StranOdt(val naslednja: String?, var ozadje: List<String>) { var glava: String? = null; var noga: String? = null }
private class Postavitev { var ozadje: String? = null; var glava: String? = null; var noga: String? = null }

/** uporabljene: glavne strani, ki jih dokument uporablja (za glave in noge); [sledene]: komentarji in sledene spremembe (telefon: PREGLED); [slika]: draw:image. */
internal class SledOdt {
    var slika = false
    var skrito = false
    var pregled = false
    var neprebrano = false
    var necelo = false
    var sledene = false
    val uporabljene = LinkedHashSet<String>()
}

/** Del, iz katerega se bere: samodejni slogi z istim imenom so v content.xml (vsebina) in styles.xml (slogi) razlicni; "" = samo imenovani. */
internal class SlogiOdt(
    private val slogi: Map<String, SlogOdt>, private val privzeti: Map<String, SlogOdt>, private val seznami: Map<String, Map<Double, NivoOdt>>,
    private val poglavja: Map<Double, NivoOdt>, val strani: Map<String, StranOdt>,
    /** element zunaj zaprtega sveta zunaj sloga (tocka 17): velja za cel dokument */
    val neznano: Boolean = false,
    /** zaprti svet dokumenta (en na dokument) za prehode cez telo in glave */
    val svet: Svet = Svet("odt"),
) {
    private val razreseni = HashMap<String, HashMap<String?, SlogOdt>>()
    val prvaStran: String = if (strani.containsKey("Standard") || strani.isEmpty()) "Standard" else strani.keys.first()

    private fun najdi(del: String, druzina: String, ime: String) = slogi["$del|$druzina|$ime"] ?: slogi["|$druzina|$ime"]

    /** Videz samodejnega sloga brez starsev (imenovan slog: prazen), kot ga LibreOffice uporabi v liku risbe. */
    fun samodejni(del: String, druzina: String, ime: String?): Videz = slogi["$del|$druzina|$ime"]?.videz ?: Videz()

    /** Slog [ime] je imenovan (office:styles), ne samodejen. */
    fun imenovan(del: String, druzina: String, ime: String?) = ime != null && !slogi.containsKey("$del|$druzina|$ime") && slogi.containsKey("|$druzina|$ime")

    /** Slog z verigo starsev in privzetim slogom druzine; odstavek brez (znanega) sloga ali stars samodejnega sloga ima slog Standard. */
    fun slog(del: String, druzina: String, ime: String?): SlogOdt {
        val kes = razreseni.getOrPut("$del|$druzina") { HashMap() }
        kes[ime]?.let { return it }
        var s = if (ime == null) null else najdi(del, druzina, ime)
        if (s == null && druzina == "paragraph") s = najdi("", druzina, "Standard")
        val r = SlogOdt()
        fun dodaj(y: SlogOdt) {
            val v = r.videz
            // odstotek velikosti velja od velikosti starsa
            val ypt = y.videz.pt
            val pt = v.pt ?: (if (ypt != null && v.rel != null) ypt * v.rel!! else ypt)
            val yrel = y.videz.rel
            val rel = if (v.pt != null || pt != null) null else if (v.rel != null && yrel != null) v.rel!! * yrel else v.rel ?: yrel
            r.videz = v.cez(y.videz)
            r.videz.rel = null
            if (pt != null) r.videz.pt = pt else if (rel != null) r.videz.rel = rel
            if (r.ozadje == null) r.ozadje = y.ozadje
            if (r.polnilo == null) { r.polnilo = y.polnilo; if (r.kritje == null) r.kritje = y.kritje }
            if (r.barvaPolnila == null) r.barvaPolnila = y.barvaPolnila
            if (r.stran == null) r.stran = y.stran
            if (r.poglavje == null) r.poglavje = y.poglavje
        }
        val videni = ArrayList<SlogOdt>()
        fun skupni(n: String?) = if (n == null) null else slogi["|$druzina|$n"]
        val samodejen = druzina == "paragraph" && s != null && s !== skupni(ime)
        var y = s
        while (y != null && videni.none { it === y } && videni.size < 32) {
            videni += y
            dodaj(y)
            // stars med samodejnimi slogi ni veljaven (LibreOffice ga prezre): ce kaj doloca, vidnosti ni mogoce preveriti
            val zs = y.stars
            val samodejni = if (zs != null && !slogi.containsKey("|$druzina|$zs")) slogi["$del|$druzina|$zs"] else null
            if (samodejni != null && (samodejni.videz.imaKaj() || samodejni.ozadje != null || samodejni.stars != null)) r.videz.dvom = true
            y = skupni(y.stars) ?: if (samodejen && y === s) skupni("Standard") else null
        }
        // neznana lastnost privzetega sloga druzine (tocka 17) velja za vse njene sloge
        if (druzina != "paragraph") privzeti[druzina]?.videz?.let { if (it.dvom == true) r.videz.dvom = true; if (it.nerazreseno == true) r.videz.nerazreseno = true }
        val p = if (druzina == "paragraph") privzeti[druzina] else null
        if (p != null) {
            // skritost in ozadje besedila v privzetem slogu LibreOffice prezre
            val videz = p.videz.kopija().apply { skrit = null }
            val nejasno = (p.videz.skrit == true && r.videz.skrit == null) || (r.videz.senca == null && (videz.senca ?: BREZ) != BREZ)
            dodaj(p.kopija(if (nejasno) videz.apply { dvom = true } else videz))
        }
        kes[ime] = r
        return r
    }

    /** draw:frame je okvir Writerja, razen s samodejnim slogom brez starsa: tak je lik risbe. */
    fun jeOkvir(del: String, ime: String?): Boolean {
        val samodejen = slogi["$del|graphic|$ime"]
        return samodejen == null || samodejen.stars != null
    }

    /** Polnilo okvirja ali lika risbe; [BREZ] = prozorno, [NEZNANA] = preliv, slika ali prosojno. */
    fun polnilo(del: String, ime: String?, lik: Boolean): List<String> {
        val s = if (ime == null) null else najdi(del, "graphic", ime)
        val r = if (s != null) slog(del, "graphic", ime) else SlogOdt()
        val privzeta = privzeti["graphic"]?.barvaPolnila ?: "729fcf"
        if (r.polnilo == "none" || r.kritje == 0.0 || (r.polnilo == null && r.ozadje == BREZ)) return listOf(BREZ)
        if (r.kritje != null || (r.polnilo != null && r.polnilo != "solid")) return listOf(NEZNANA)
        if (r.polnilo == "solid") return listOf(r.barvaPolnila ?: privzeta)
        // brez podatka o polnilu: okvir Writerja je prozoren, lik risbe ima privzeto barvo
        return listOf(r.ozadje ?: if (lik) r.barvaPolnila ?: privzeta else BREZ)
    }

    fun seznam(del: String, ime: String?, raven: Int): NivoOdt? = if (ime == null) null else (seznami["$del|$ime"] ?: seznami["|$ime"])?.get(raven.toDouble())
    fun poglavje(raven: Double): NivoOdt? = poglavja[raven]
}

/** Barva podlage: draw:fill (ce je) odloca pred fo:background-color; slika ali preliv je neznan. */
private fun podlagaIz(o: Oznaka): String? {
    val fill = o.a("draw:fill")
    if (fill == "solid") return barvaOdt(o.a("draw:fill-color")) ?: NEZNANA
    if (fill != null && fill != "none") return NEZNANA
    return if (fill == "none") BREZ else barvaOdt(o.a("fo:background-color"))
}

/** [pisave]: style:font-face, ime v dokumentu -> prava pisava (malo, brez narekovajev). */
private fun lastnostiOdt(s: SlogOdt, druzina: String, o: Oznaka, pisave: Map<String, String>) {
    fun a(ime: String) = o.a(ime)
    if (o.ime == "style:text-properties") {
        val v = s.videz
        val prikaz = a("text:display")
        if (prikaz != null) { if (prikaz == "condition") v.dvom = true else v.skrit = prikaz == "none" || prikaz == "false" }
        // Samodejna barva se prilagodi ozadju in preglasi fo:color istega elementa. Vsaka barva doloci tudi kritje (0 % = polna barva);
        // kritje brez svoje barve ali ob samodejni LibreOffice prikaze z belo.
        val kritje = jsFloat(a("loext:opacity") ?: "0") / 100
        val samodejna = a("style:use-window-font-color") == "true"
        if (samodejna || a("fo:color") != null) { v.barva = if (samodejna) AUTO else hex(a("fo:color")) ?: NEZNANA; v.kritje = 1.0 }
        if (kritje != 0.0 && !kritje.isNaN() && (samodejna || v.barva == null)) v.barva = NEZNANA
        else if (kritje > 0 && kritje <= 1) v.kritje = kritje
        val velikost = a("fo:font-size")
        if (velikost != null && ODSTOTEK_ODT.matches(velikost)) v.rel = jsFloat(velikost) / 100
        else if (velikost != null) dolzina(velikost).let { if (it.isNaN()) { v.pt = null; v.dvom = true } else v.pt = it }
        // odstotek velikosti drugih pisav je od velikosti starsa, ki je tu ni: majhen je neznan
        for ((ime, azijska) in listOf("style:font-size-asian" to true, "style:font-size-complex" to false)) {
            val w = a(ime) ?: continue
            if (ODSTOTEK_ODT.matches(w)) { if (jsFloat(w) < 50) v.dvom = true; continue }
            val d = dolzina(w).takeUnless { it.isNaN() }
            if (azijska) v.ptA = d else v.ptC = d
            if (d == null) v.dvom = true
        }
        LEGA_ODT.find(a("style:text-position") ?: "")?.let { m ->
            val g = m.groupValues[1]
            v.lega = if (g == "super") 1 else if (g == "sub") -1 else sign(jsFloat(g)).let { if (it.isNaN()) 0 else it.toInt() }
            v.visina = jsNumber(m.groups[2]?.value ?: "100")
        }
        val sirina = jsFloat(a("style:text-scale") ?: "")
        if (sirina > 0 && sirina <= 200) v.sirina = sirina else if (a("style:text-scale") != null) v.dvom = true
        dolzina(a("fo:letter-spacing")).let { if (!it.isNaN()) v.razmik = it }
        barvaOdt(a("fo:background-color"))?.let { v.senca = it }
        (a("style:font-name") ?: a("fo:font-family"))?.let { p -> v.pisava = (pisave[p]?.takeIf { it.isNotEmpty() } ?: p).replace("'", "").replace("\"", "").lowercase() }
    } else if (druzina == "graphic" && o.ime.endsWith(":graphic-properties")) {
        s.polnilo = a("draw:fill")
        s.barvaPolnila = barvaOdt(a("draw:fill-color"))
        s.ozadje = barvaOdt(a("fo:background-color"))
        val prosojnost = jsFloat(a("style:background-transparency") ?: "0").let { if (it.isNaN()) 0.0 else it }
        val kritje = min(jsFloat(a("draw:opacity") ?: "100"), 100 - prosojnost)
        if (kritje < 100) s.kritje = kritje
    } else if (LASTNOSTI_PODLAGE.matches(o.ime)) {
        // polnilo odstavka (preliv, slika) je v loext:graphic-properties, fo:background-color je takrat »transparent«
        val b = podlagaIz(o)
        if (b != null && (s.ozadje == null || s.ozadje == BREZ)) s.ozadje = b
    }
}

/**
 * Slogi iz styles.xml in content.xml: kljuc je del + druzina + ime (samodejni) ali druzina + ime (imenovani, office:styles); starsi so samo
 * imenovani slogi. Seznami in poglavja (oblika stevilk po ravneh) in glavne strani z ozadjem. Nepravilen XML nastavi [SledOdt.necelo].
 */
private val GLAVA_SLOGA = Regex("^style:(?:header|footer)(?:-left|-first)?$")

internal fun slogiOdt(slogXml: String, vsebina: String, sled: SledOdt?): SlogiOdt {
    val svet = Svet("odt")
    var neznano = false
    val slogi = HashMap<String, SlogOdt>()
    val prikazni = ArrayList<Pair<String, SlogOdt>>() // imenovani slogi po prikaznem imenu
    val privzeti = HashMap<String, SlogOdt>()
    val seznami = HashMap<String, Map<Double, NivoOdt>>()
    val poglavja = HashMap<Double, NivoOdt>()
    val strani = LinkedHashMap<String, StranOdt>()
    val postavitve = HashMap<String, Postavitev>()
    val stranskiSlogi = ArrayList<Triple<String, String, String?>>() // glavna stran, postavitev, slog risbe
    for ((xml, del) in listOf(slogXml to "slogi", vsebina to "vsebina")) {
        if (xml.isEmpty()) continue
        var tren: SlogOdt? = null
        var druzina = ""
        var nivoji: HashMap<Double, NivoOdt>? = null
        var postavitev: Postavitev? = null
        val pisave = HashMap<String, String>()
        // zaprti svet (tocka 17), presojevalec en na del: neznana lastnost sloga je dvom besedila, ki ga uporablja, drugo velja za cel dokument
        val neznan = svet.presojevalec()
        try {
            val celo = prehodiXml(xml, { o, sklad ->
                if (o.zapira) {
                    if (o.ime == "style:style" || o.ime == "style:default-style") tren = null
                    return@prehodiXml
                }
                if (o.ime == "office:body") throw Dovolj()
                // vsebino glav in nog bere TeloOdt
                val novo = if (sklad.any { GLAVA_SLOGA.matches(it) }) Presoja.ZNANA else neznan(o, sklad)
                val stars = sklad.lastOrNull()
                val dedek = sklad.getOrNull(sklad.size - 2)
                val kje = if ("office:styles" in sklad) "" else del
                fun a(ime: String) = o.a(ime)
                val t = tren
                val pv = postavitev
                val nv = nivoji
                if (o.ime == "style:style" || o.ime == "style:default-style") {
                    druzina = a("style:family") ?: ""
                    val slog = SlogOdt(stars = a("style:parent-style-name"), stran = a("style:master-page-name")?.takeIf { it.isNotEmpty() },
                        poglavje = jsNumber(a("style:default-outline-level")).takeIf { !it.isNaN() && it != 0.0 })
                    if (o.ime == "style:style") slogi["$kje|$druzina|${a("style:name")}"] = slog else privzeti[druzina] = slog
                    // LibreOffice najde stars tudi po prikaznem imenu imenovanega sloga
                    if (o.ime == "style:style" && kje.isEmpty()) a("style:display-name")?.let { prikazni += "|$druzina|$it" to slog }
                    tren = if (o.prazna) null else slog
                } else if ((stars == "style:style" || stars == "style:default-style") && t != null) lastnostiOdt(t, druzina, o, pisave)
                // slika ozadja: <style:background-image/> brez naslova pomeni »brez slike«
                else if (o.ime == "style:background-image" && a("xlink:href") != null) {
                    if (dedek == "style:style" && t != null) t.ozadje = NEZNANA
                    else if (stars == "style:page-layout-properties" && pv != null) pv.ozadje = NEZNANA
                    else if (stars == "style:header-footer-properties" && pv != null) { if (dedek == "style:header-style") pv.glava = NEZNANA else pv.noga = NEZNANA }
                } else if (o.ime == "text:list-style") HashMap<Double, NivoOdt>().also { seznami["$kje|${a("style:name")}"] = it; nivoji = it }
                else if (o.ime == "text:outline-style") nivoji = poglavja
                else if (RAVEN_SLOGA.matches(o.ime) && nv != null && (stars == "text:list-style" || stars == "text:outline-style")) {
                    val oblika = a("style:num-format") ?: "1"
                    val usklajene = a("style:num-letter-sync") == "true"
                    nv[jsNumber(a("text:level"))] = NivoOdt(
                        oblika = (if (usklajene) OBLIKE_ODT[oblika]?.replace("Alpha", "Letter") else OBLIKE_ODT[oblika]) ?: "?",
                        alineja = o.ime.endsWith("bullet") || o.ime.endsWith("image"),
                        pred = a("style:num-prefix") ?: "",
                        za = a("style:num-suffix") ?: "",
                        // shortcut: necela stevila ravni (display-levels) se zaokrozijo navzdol; LibreOffice jih ne pise
                        prikaz = jsNumber(a("text:display-levels")).let { if (it.isNaN() || it == 0.0) 1 else it.toInt() },
                        zacetek = jsNumber(a("text:start-value") ?: "1"),
                        zapis = a("loext:num-list-format"),
                        slog = a("text:style-name"),
                    )
                } else if (o.ime == "style:font-face") {
                    // predloge LibreOffice isto ime zapisejo veckrat (drugi narekovaji, drug opis): prevlada pisava simbolov
                    val ime = a("style:name") ?: ""
                    if (!jeSimbolna(pisave[ime] ?: "")) pisave[ime] = (a("svg:font-family") ?: "").replace("'", "").replace("\"", "").lowercase()
                } else if (o.ime == "style:page-layout") Postavitev().also { postavitve[a("style:name") ?: ""] = it; postavitev = it }
                else if (o.ime == "style:page-layout-properties" && pv != null) pv.ozadje = podlagaIz(o)
                else if (o.ime == "style:header-footer-properties" && pv != null) { if (stars == "style:header-style") pv.glava = podlagaIz(o) else pv.noga = podlagaIz(o) }
                else if (o.ime == "style:master-page") {
                    val ime = a("style:name") ?: ""
                    strani[ime] = StranOdt(a("style:next-style-name"), listOf(BELA))
                    stranskiSlogi += Triple(ime, a("style:page-layout-name") ?: "", a("draw:style-name"))
                }
                // po odprtju: neznana lastnost sloga (tudi na samem slogu) je dvom besedila, ki ga uporablja; nerazresena ostane v verigi (pravilo b)
                if (novo != Presoja.ZNANA) {
                    val s = tren
                    if (s != null && (o.ime == "style:style" || o.ime == "style:default-style" || "style:style" in sklad || "style:default-style" in sklad)) {
                        if (novo == Presoja.NERAZRESENA) s.videz.nerazreseno = true else s.videz.dvom = true
                    } else neznano = true
                }
            }, { _, _ -> })
            if (!celo && sled != null) sled.necelo = true
        } catch (_: Dovolj) {
            // slogi so pred telesom; telo bere (in preveri) TeloOdt
        }
    }
    for ((k, s) in prikazni) if (!slogi.containsKey(k)) slogi[k] = s
    val izid = SlogiOdt(slogi, privzeti, seznami, poglavja, strani, neznano, svet)
    for ((ime, postavitev, risba) in stranskiSlogi) {
        val p = postavitve[postavitev]
        val izRisbe = if (risba == null) null else izid.slog("slogi", "drawing-page", risba).ozadje
        val barve = listOfNotNull(p?.ozadje, izRisbe).filter { it != BREZ }
        val stran = strani.getValue(ime)
        if (barve.isNotEmpty()) stran.ozadje = barve.distinct()
        p?.glava?.takeIf { it != BREZ }?.let { stran.glava = it }
        p?.noga?.takeIf { it != BREZ }?.let { stran.noga = it }
    }
    return izid
}

// --- besedilo ------------------------------------------------------------------------------------------------------------------------------

/** [pravilo]: izid je skrito po pravilu b (pisi doda NEPREVERJENO). */
/** vLiku: videz brez imenovanih slogov, ki jih LibreOffice v liku risbe ne pozna (racunalnik: Raven.vLiku) */
private class RavenOdt(val videz: Videz, val vLiku: Videz? = null) { var izid: Vidnost? = null; var pravilo = false }

private class OdstavekOdt(val ozadje: List<String>, val videz: Videz) {
    val deli = StringBuilder()
    var dolzina = 0
    val polja = ArrayList<String>()
    var stevilka: Pair<String, String?> = "" to null
    var prvi: Videz? = null
    var skrito = false
    var prikrit: Vidnost? = null
    var zadnji = '\u0000'
    var lega = 0
}

/**
 * Odstavek v drevesu seznama. steje = false: brez stevilke (glava seznama, drugi odstavek postavke). navidezen: raven brez svojega odstavka.
 * prazen: prvi v ravni in (se) brez ostevilcenega podseznama, zato ima eno manj. podPrej: zadnja stevilka podseznama pred tem odstavkom.
 */
private class Vozel(var n: Double, val slog: String?, var steje: Boolean, val navidezen: Boolean, var prazen: Boolean, val podPrej: Double?)

/** pot: zadnji odstavek vsake ravni; koren: slog, po katerem se zacne vrhnja raven brez svojega odstavka. */
private class StevciOdt(val slog: String?, var koren: String?, val zgodba: ZgodbaOdt?) { val pot = ArrayList<Vozel>() }

/** prvi: naslednji odstavek je prvi v postavki; podseznamov: v tej postavki; znova: prvi odstavek zacne steti znova. */
private class OdprtSeznam(val s: StevciOdt, val slog: String?, var prvi: Boolean, var zacetek: Double?, val negotov: Boolean, var znova: Boolean = false) {
    var podseznamov: Int? = null
}

/** Telo, okvir, lik ali opomba: svoji odstavki, seznami in ozadje; znakovne lastnosti sidra se ne podedujejo, skritost pa. */
private class ZgodbaOdt(val vrsta: String, val deli: StringBuilder?, spodaj: List<String>, var skrita: Vidnost) {
    val osnova = Videz()
    val podlage = arrayListOf(spodaj)
    val ravni = ArrayList<RavenOdt>()
    val odstavki = ArrayList<OdstavekOdt>()
    var seznami = ArrayList<OdprtSeznam>()
    val poglavja = StevciOdt(null, null, null)
    /** prozoren lik, pod katerim je lahko drug lik ali slika */
    var negotova = false
}

private class CelicaOdt(val ponovljena: Boolean) { var besedilo = false }
/** [vVrstici]: okvir v vrstici (as-char), velikost v neskodljivem obmocju (tocka 3) */
private class Okvir(val slog: String?, val skrit: Vidnost, val vVrstici: Boolean)

/** Shranjena stevilka strani (text:page-number, text:page-count): drugo besedilo program ne pokaze (tocka 4: NEPREVERJENO). */
private val STEVILKA_STRANI_ODT = Regex("^\\s*\\d{1,5}\\s*$")
/** Polja z vrednostjo iz lastnosti dokumenta: LibreOffice pokaze vrednost iz meta.xml, ne shranjene (tocka 4: NEPREVERJENO). */
private val POLJA_LASTNOSTI_ODT = setOf("text:title", "text:subject")

private val POGOJ_ODT = Regex("^(?:[a-z]+:)?=?\\s*(-?[\\d.]+|true|false)\\s*(?:(==|=|EQ|!=|<>|NEQ|<=|LEQ|>=|GEQ|<|L|>|G)\\s*(-?[\\d.]+))?\\s*$", RegexOption.IGNORE_CASE)

/** Pogoj polja ali odseka: samo stevilo ali primerjava dveh stevil; drugo je odvisno od spremenljivk (null). */
internal fun pogojOdt(v: String?): Boolean? {
    val m = POGOJ_ODT.find(v ?: "") ?: return null
    val g = m.groupValues[1]
    val op = m.groups[2]?.value ?: return g.equals("true", true) || (jsNumber(g) != 0.0 && !g.equals("false", true))
    val a = jsNumber(g)
    val b = jsNumber(m.groupValues[3])
    return when (op.uppercase()) {
        "==", "=", "EQ" -> a == b
        "!=", "<>", "NEQ" -> a != b
        "<", "L" -> a < b
        ">", "G" -> a > b
        "<=", "LEQ" -> a <= b
        else -> a >= b
    }
}

private val GLAVA_ODT = Regex("^style:(header|footer)(?:-left|-first)?$")
private val LIKI_ODT = mnozicaOdt("draw:image draw:custom-shape draw:rect draw:ellipse draw:circle draw:polygon draw:path")
private val PRESLEDKI_ODT = Regex("[\\t\\r\\n]| {2}")
private val VSI_PRESLEDKI_ODT = Regex("[ \\t\\r\\n]+")
private val PRELOMI_ODT = Regex("\\s*\\n\\s*")
private val CRKA_ALI_STEVKA_ODT = Regex("[\\p{L}\\p{N}]")
private fun stevka(c: Char) = c in '0'..'9'
private fun huje(a: Vidnost, b: Vidnost) = if (a == Vidnost.SKRITO || b == Vidnost.SKRITO) Vidnost.SKRITO else if (a == Vidnost.NEZNANO || b == Vidnost.NEZNANO) Vidnost.NEZNANO else Vidnost.VIDNO

/**
 * ODT: besedilo telesa ([glave] = null) ali glav ali nog ([samo] = header ali footer) teh glavnih strani. Lastnosti znaka se razresijo ob
 * odprtju elementa (span nad odstavkom), o besedilu odloca [presodi]. Vrstica tabele je ena vrstica izida s celicami » | «.
 */
internal class TeloOdt(
    private val xml: String,
    private val znakov: Int,
    private val slogi: SlogiOdt,
    private val sled: SledOdt,
    private val glave: Set<String>? = null,
    private val samo: String? = null,
) {
    private val tabele = true
    private val del = if (glave != null) "slogi" else "vsebina"
    /** zaprti svet (tocka 17): en presojevalec na prehod */
    private val neznan = slogi.svet.presojevalec()
    private val ven = Zbiralnik(znakov)
    private var aktivno = 0 // globina telesa ali glave (+1)
    private var glavna = ""
    private var stran = slogi.prvaStran
    private var prviOdstavek = true
    private var zona = 0
    private var vrstaZone = ""
    private var celic = 0
    private val zgodbe = arrayListOf(ZgodbaOdt("telo", null, listOf(BELA), Vidnost.VIDNO))
    private var z = zgodbe[0]
    private val poId = HashMap<String, StevciOdt>()
    private var zadnjiSeznam: StevciOdt? = null
    private val slogiSeznamov = HashSet<String?>()
    private val okvirji = ArrayList<Okvir>()
    private val odseki = ArrayList<Vidnost>()
    private val celice = ArrayList<CelicaOdt>()
    private var skupin = 0
    private val pogojnaBesedila = ArrayList<Int>() // globine polj s pogojem, katerih vsebina se bere
    private var likov: Int? = null
    private val vrste = HashMap<String, Int>() // ime elementa -> vrsta nosilca (1 blok, 2 vrsticni, 3 drug, 0 ni)

    val poln get() = ven.poln

    private fun vrstaNosilca(ime: String): Int = vrste.getOrPut(ime) {
        if (BLOK_IME_ODT.matches(ime)) 1 else if (jeVrsticni(ime)) 2 else if (ime in OSTALI_NOSILCI_ODT || LIK_ODT.matches(ime) || ime in BLOK_ODT) 3 else 0
    }
    private fun jePolje(ime: String) = POLJE_ODT.matches(ime)
    private fun jeVrsticni(ime: String) = ime in VRSTICNI_ODT || jePolje(ime)
    private fun jeNosilec(ime: String, stars: String): Boolean {
        STARSI_ODT[ime]?.let { return stars in it }
        return when (vrstaNosilca(ime)) { 1 -> !jeVrsticni(stars); 2 -> jeVrsticni(stars); 3 -> true; else -> false }
    }

    /** Liki in slike v delu; steje razclenjevalnik, zato lik v komentarju ali CDATA ne steje (racunalnik: regularni izraz). */
    private fun drugihLikov(): Int = likov ?: run { var n = 0; prehodiXml(xml, { o, _ -> if (!o.zapira && o.ime in LIKI_ODT) n++ }, { _, _ -> }); n }.also { likov = it }
    private fun prelom() = if (celic > 0) " " else "\n"

    private fun izhod(s: String) {
        val d = z.deli
        if (d != null) d.append(s) else ven.dodaj(s)
    }
    private fun konca(s: String) = z.deli?.endsWith(s) ?: ven.konca(s)
    private fun odrezi(n: Int) { val d = z.deli; if (d != null) d.setLength(d.length - n) else ven.odrezi(n) }

    /** Konec celice: celice vrstice so locene z » | « (brez presledka pred locilom). */
    private fun konecCelice() {
        if (konca(" ") && !konca(" | ")) odrezi(1)
        izhod(" | ")
    }
    private fun konecVrstice() {
        if (konca(" | ")) odrezi(3)
        izhod(prelom())
    }

    /** Mozna ozadja strani: trenutna glavna stran in njene naslednice (na katero stran pade odstavek, ni znano). */
    private fun ozadjeStrani(ime: String): List<String> {
        val barve = LinkedHashSet<String>()
        val videne = HashSet<String>()
        var i: String? = ime
        while (i != null && videne.add(i)) {
            for (b in slogi.strani[i]?.ozadje ?: listOf(BELA)) barve += b
            i = slogi.strani[i]?.naslednja
        }
        return barve.toList()
    }

    // Zadnji izid po slogu: odstavki istega sloga in deli besedila v njih dobijo isti predmet.
    private val zadnjiCez = java.util.IdentityHashMap<Videz, Pair<Videz, Videz>>()
    private fun cez(zgornji: Videz, spodnji: Videz): Videz {
        zadnjiCez[zgornji]?.let { if (it.first === spodnji) return it.second }
        val izid = zgornji.cez(spodnji).apply { rel = spodnji.rel }
        val rel = zgornji.rel
        if (rel != null && zgornji.pt == null) izid.pt = (spodnji.pt ?: 12.0) * rel
        zadnjiCez[zgornji] = spodnji to izid
        return izid
    }
    private fun vrh(): Videz = z.ravni.lastOrNull()?.videz ?: z.osnova
    private fun podlaga() = z.podlage.last()
    private fun naPodlago(b: String?) { z.podlage += if (b == null || b == BREZ) podlaga() else listOf(b) }

    // --- stevilke seznamov in poglavij ---

    /**
     * Nov odstavek na ravni r, kot ga v drevo seznama doda LibreOffice (SwNumberTreeNode). zac(slog, l) je zacetna vrednost ravni; raven brez
     * svojega odstavka se zacne po slogu odstavka nad njo (podseznam ima lahko drug slog), vrhnja po korenu seznama.
     */
    private fun dodajVozel(pot: ArrayList<Vozel>, koren: String?, r: Int, zac: (String?, Int) -> Double, slog: String?, steje: Boolean, znova: Boolean = false, zacetek: Double? = null, navidezen: Boolean = false) {
        for (l in 0 until r) if (pot.getOrNull(l) == null) dodajVozel(pot, koren, l, zac, if (l > 0) pot[l - 1].slog else koren, false, false, null, true)
        val prej = pot.getOrNull(r)
        val pod = pot.getOrNull(r + 1)
        val stars = if (r > 0) pot.getOrNull(r - 1) else null
        // pod odstavkom brez stevilke se nadaljuje podseznam pred njim
        val nadaljuj = if (prej != null || znova || stars == null || stars.steje) null else stars.podPrej
        val od = if (prej != null && !(znova && steje)) prej.n else nadaljuj ?: (zac(slog, r) - 1)
        if (steje) for (l in 0 until r) {
            val v = pot[l]
            if (v.prazen) { v.n++; v.prazen = false }
            if (v.navidezen) v.steje = true
        }
        while (pot.size > r) pot.removeAt(pot.lastIndex)
        pot += Vozel(if (steje) zacetek ?: (od + 1) else od, slog, steje, navidezen, !steje && prej == null && nadaljuj == null,
            if (prej == null) null else if (pod != null) pod.n else if (prej.steje) null else prej.podPrej)
    }

    private fun oznakaSeznama(s: StevciOdt, r: Int, nivo: (Int) -> NivoOdt?, negotov: Boolean): String {
        val c = s.pot.map { it.n }
        val v = nivo(r) ?: run { sled.neprebrano = true; return "" }
        if (v.alineja) return "•"
        var znano = true
        fun zapis(l: Int): String {
            val u = nivo(l)
            if (l > r || u == null) { znano = false; return "?" }
            val t = if (u.alineja) null else stevilkaSeznama(c.getOrElse(l) { Double.NaN }, u.oblika)
            if (t == null) znano = false
            return t ?: "?"
        }
        fun sestavi(pisi: (Int) -> String): String {
            fun brez(l: Int) = nivo(l)?.oblika == "none"
            // raven brez stevilke pokaze samo predpono in pripono (tudi brez stevilk visjih ravni); visja raven brez stevilke odpade z locilom vred
            if (brez(r)) return v.zapis?.replace(Regex("%[\\s\\S]*%"), "") ?: (v.pred + v.za)
            if (v.zapis != null) return Regex("%(\\d+)%([^%]*)").replace(v.zapis) { m ->
                val k = m.groupValues[1].toIntOrNull() ?: Int.MAX_VALUE
                if (brez(k - 1)) "" else pisi(k - 1) + m.groupValues[2]
            }
            val deli = ArrayList<String>()
            for (l in max(0L, r - v.prikaz.toLong() + 1).toInt()..r) deli += pisi(l)
            return v.pred + deli.filter { it.isNotEmpty() }.joinToString(".") + v.za
        }
        val besedilo = sestavi(::zapis)
        if ((znano && !negotov) || v.oblika == "none") return besedilo
        sled.neprebrano = true
        return if (negotov) sestavi { l -> if (nivo(l)?.oblika == "none") "" else "?" } else besedilo
    }

    private fun nivoSeznama(s: OdprtSeznam): (Int) -> NivoOdt? = { l -> slogi.seznam(del, s.slog, l + 1) }

    /** Stevilka prvega odstavka postavke ali naslova poglavja; steje tudi ob skritem odstavku (kot LibreOffice). */
    private fun ostevilci(o: Oznaka, slog: SlogOdt): Pair<String, String?> {
        val s = z.seznami.lastOrNull()
        if (s != null) {
            val r = z.seznami.size - 1
            val prvi = s.prvi
            if (s.s.koren == null) s.s.koren = s.slog
            dodajVozel(s.s.pot, s.s.koren, r, { sl, l -> slogi.seznam(del, sl, l + 1)?.zacetek ?: 1.0 }, s.slog, prvi, s.znova, s.zacetek)
            s.prvi = false
            s.znova = false
            if (!prvi) return "" to null
            // seznama v liku risbe in v opombi LibreOffice ne ostevilci kot v telesu
            val besedilo = oznakaSeznama(s.s, r, nivoSeznama(s), s.negotov || z.vrsta == "lik" || z.vrsta == "opomba")
            return besedilo to slogi.seznam(del, s.slog, r + 1)?.slog
        }
        val raven = if (o.ime == "text:h") jsNumber(o.a("text:outline-level") ?: "1") else slog.poglavje
        if (raven == null || raven.isNaN() || raven == 0.0 || slogi.poglavje(raven) == null || o.a("text:is-list-header") == "true") return "" to null
        // shortcut: necela ali negativna raven poglavja nima stevilke; LibreOffice je ne zapise
        if (raven < 1 || raven != Math.floor(raven)) return "" to null
        val zacetek = o.a("text:start-value")
        val znova = o.a("text:restart-numbering") == "true"
        val r = raven.toInt() - 1
        dodajVozel(z.poglavja.pot, z.poglavja.koren, r, { _, l -> slogi.poglavje(l + 1.0)?.zacetek ?: 1.0 }, null, true, znova, if (znova && zacetek != null) jsNumber(zacetek) else null)
        return oznakaSeznama(z.poglavja, r, { l -> slogi.poglavje(l + 1.0) }, z.vrsta == "lik") to slogi.poglavje(raven)!!.slog
    }

    // --- odstavki in besedilo ---

    private fun zacniOdstavek(o: Oznaka) {
        val slog = slogi.slog(del, "paragraph", o.a("text:style-name"))
        if (z.vrsta == "telo" && glave == null) naStran(slog.stran)
        // v liku risbe LibreOffice ozadja odstavka ne narise
        val oz = slog.ozadje
        val ozadje = if (oz != null && oz != BREZ) listOf(oz) + (if (z.vrsta == "lik") podlaga() else emptyList()) else podlaga()
        // v liku LibreOffice imenovanega sloga odstavka ne uposteva, po ODF velja: vidno mora biti po obeh (racunalnik: vLiku, tocka 5)
        val videz = cez(slog.videz, z.osnova)
        val odst = OdstavekOdt(ozadje, videz)
        z.ravni += RavenOdt(videz, if (z.vrsta == "lik") cez(slogi.samodejni(del, "paragraph", o.a("text:style-name")), z.osnova) else null)
        z.odstavki += odst
        odst.stevilka = ostevilci(o, slog)
    }

    /** Stevilka pred odstavkom ima oblikovanje odstavka; LibreOffice ji da barvo besedila, ce ta velja za ves odstavek (razlicno = dvom). */
    private fun zapisStevilke(o: OdstavekOdt): String {
        val besedilo = o.stevilka.first.trim()
        if (besedilo.isEmpty()) return ""
        val slog = slogi.slog("", "text", o.stevilka.second).videz
        var pravilo = false
        fun vidnost(v: Videz) = presodiOdt(if (v.skrit == true) v.kopija().apply { skrit = false } else v, o.ozadje) { pravilo = true }
        val a = vidnost(cez(slog, o.videz))
        val p = o.prvi
        val b = if (p == null || p === o.videz) a else vidnost(cez(slog, p))
        val stevilka = CRKA_ALI_STEVKA_ODT.containsMatchIn(besedilo)
        if (a == Vidnost.SKRITO && b == Vidnost.SKRITO) { if (stevilka) { sled.skrito = true; if (pravilo) sled.pregled = true }; return "" }
        if (stevilka && zdruzi(a, b) == Vidnost.NEZNANO) sled.pregled = true
        return "$besedilo "
    }

    /** Besedilo brez dolocene barve LibreOffice narise crno, Word pa samodejno (na temnem belo). */
    private fun presodiOdt(v: Videz, ozadja: List<String>, velikost: Velikost = Velikost.PT, obPravilu: (() -> Unit)? = null): Vidnost =
        if (v.barva != null) presodi(listOf(v), ozadja, velikost, obPravilu)
        else zdruzi(presodi(listOf(v), ozadja, velikost, obPravilu), presodi(listOf(Videz(barva = "000000"), v), ozadja, velikost, obPravilu))

    private fun naStran(ime: String?) {
        if (ime == null && !prviOdstavek) return
        prviOdstavek = false
        stran = ime ?: stran
        sled.uporabljene += stran
        // prozorne plasti nad stranjo kazejo isto ozadje (isti seznam barv)
        val prej = z.podlage[0]
        val zdaj = ozadjeStrani(stran)
        for (i in z.podlage.indices) if (z.podlage[i] === prej) z.podlage[i] = zdaj
    }

    private fun koncajOdstavek() {
        val o = z.odstavki.removeLastOrNull()
        z.ravni.removeLastOrNull()
        if (o == null) return
        val okolje = huje(z.skrita, o.prikrit ?: Vidnost.VIDNO)
        val besedilo = o.deli.toString()
        if (okolje == Vidnost.SKRITO) {
            if (besedilo.isNotBlank() || o.polja.isNotEmpty() || o.skrito) sled.skrito = true
            return
        }
        if (okolje == Vidnost.NEZNANO && (besedilo.isNotBlank() || o.polja.isNotEmpty())) sled.pregled = true
        // odstavek s samim skritim besedilom se ne pokaze (tudi stevilka ne), prazen odstavek se
        if (besedilo.isNotEmpty() || !o.skrito) izhod(zapisStevilke(o) + besedilo + prelom())
        for (p in o.polja) izhod(if (celic > 0) "${p.replace(PRELOMI_ODT, " ")} " else "$p\n")
        if (celice.isNotEmpty() && besedilo.isNotBlank()) celice.last().besedilo = true
    }

    /** Vidnost trenutnega mesta za pisavo, ki ima svojo velikost (vzhodnoazijska, z desne na levo); izid za osnovno pisavo ostane na ravni. */
    private fun vidnostTu(velikost: Velikost = Velikost.PT): Vidnost = vidnostInPravilo(velikost).first

    /** Vidnost in ali je skrito po pravilu b (pisi doda NEPREVERJENO). */
    private fun vidnostInPravilo(velikost: Velikost): Pair<Vidnost, Boolean> {
        val r = z.ravni.lastOrNull() ?: return Vidnost.VIDNO to false
        val o = z.odstavki.lastOrNull() ?: return Vidnost.VIDNO to false
        if (velikost == Velikost.PT) r.izid?.let { return it to r.pravilo }
        var pravilo = false
        val obPravilu = { pravilo = true }
        var izid = presodiOdt(r.videz, o.ozadje, velikost, obPravilu)
        // skritosti (text:display) v liku risbe LibreOffice ne pozna in besedilo pokaze
        if (r.videz.skrit == true && z.vrsta == "lik") izid = zdruzi(Vidnost.SKRITO, presodiOdt(r.videz.kopija().apply { skrit = false }, o.ozadje, velikost, obPravilu))
        r.vLiku?.let { izid = zdruzi(izid, presodi(listOf(it.kopija().apply { skrit = r.videz.skrit }), o.ozadje, velikost)) }
        if (izid == Vidnost.SKRITO && z.negotova && o.ozadje === z.podlage[0]) izid = presodi(listOf(r.videz), listOf(NEZNANA), velikost, obPravilu)
        val b = pravilo && izid == Vidnost.SKRITO
        if (velikost == Velikost.PT) { r.izid = izid; r.pravilo = b }
        return izid to b
    }

    /** Besedilo po pisavah: vsak kos ima vidnost svoje velikosti; locilo in podana vidnost veljata za vse. */
    private fun pisi(s0: String, locilo: Boolean = false, v0: Vidnost? = null) {
        if (s0.isEmpty()) return
        if (locilo || v0 != null) return pisiKos(s0, locilo, v0 ?: vidnostTu(), z.ravni.lastOrNull()?.pravilo == true)
        for ((kos, velikost) in poPisavi(s0)) vidnostInPravilo(velikost).let { (v, pravilo) -> pisiKos(kos, false, v, pravilo) }
    }

    private fun pisiKos(s0: String, locilo: Boolean, v: Vidnost, pravilo: Boolean) {
        val o = z.odstavki.lastOrNull() ?: return
        if (s0.isEmpty()) return
        var s = s0
        if (!locilo && s.isNotBlank() && o.prvi == null) o.prvi = vrh()
        if (v == Vidnost.SKRITO) {
            if (s.isNotBlank()) { o.skrito = true; sled.skrito = true; if (pravilo) sled.pregled = true }
            return
        }
        if (!locilo) {
            val (b, neprebrano) = izSimbolov(s, vrh().pisava ?: "")
            s = b
            if (neprebrano) sled.neprebrano = true
            if (v == Vidnost.NEZNANO && s.isNotBlank() && z.skrita != Vidnost.SKRITO) sled.pregled = true
            // dvignjena stevka ob stevki je potenca ali opomba, ne nadaljevanje stevila
            val lega = vrh().lega ?: 0
            if (s.isNotEmpty() && stevka(s[0]) && stevka(o.zadnji) && lega != o.lega) s = (if (lega > 0) "^" else if (lega < 0) "_" else " ") + s
            if (s.isNotEmpty()) o.lega = lega
        }
        if (s.isEmpty()) return
        o.zadnji = s[s.length - 1]
        o.deli.append(s)
        // predolg odstavek ne caka konca: meja znakov velja sproti
        o.dolzina += s.length
        if (o.dolzina <= znakov || z.deli != null) return
        if (huje(z.skrita, o.prikrit ?: Vidnost.VIDNO) != Vidnost.SKRITO) izhod(zapisStevilke(o) + o.deli)
        o.deli.setLength(0)
        o.dolzina = 0
        o.skrito = true
    }

    private fun odpriZgodbo(vrsta: String, barve: List<String>, skrita: Vidnost) {
        val spodaj = z.odstavki.lastOrNull()?.ozadje ?: podlaga()
        val nova = ZgodbaOdt(vrsta, StringBuilder(), LinkedHashSet(barve.flatMap { if (it == BREZ) spodaj else listOf(it) }).toList(),
            huje(huje(z.skrita, if (vrh().skrit == true) Vidnost.SKRITO else Vidnost.VIDNO), skrita))
        nova.negotova = BREZ in barve && vrsta != "opomba" && (skupin > 0 || drugihLikov() > (if (vrsta == "lik") 1 else 0))
        zgodbe += nova
        z = nova
    }

    private fun zapriZgodbo() {
        if (zgodbe.size < 2) return
        val zg = zgodbe.removeAt(zgodbe.lastIndex)
        z = zgodbe.last()
        val besedilo = zg.deli.toString().trim()
        if (besedilo.isEmpty()) return
        val o = z.odstavki.lastOrNull()
        if (zg.vrsta == "opomba" && o != null) pisi(" [opomba: ${besedilo.replace(PRELOMI_ODT, " ")}]", true, Vidnost.VIDNO)
        else if (o != null) o.polja += besedilo
        else izhod("$besedilo${prelom()}")
    }

    // --- dogodki ---

    private fun zacniZono(o: Oznaka, vrsta: String, globina: Int) {
        if (!o.prazna) { zona = globina + 1; vrstaZone = vrsta }
    }

    /** Polja s pogojem in skrita polja: true = element je obdelan. */
    private fun pogojna(o: Oznaka, globina: Int): Boolean {
        if (o.ime == "text:hidden-paragraph") {
            val p = pogojOdt(o.a("text:condition"))
            val odst = z.odstavki.lastOrNull()
            if (odst != null && p != false) odst.prikrit = if (p == true) Vidnost.SKRITO else Vidnost.NEZNANO
            zacniZono(o, "skrito", globina)
            return true
        }
        if (o.ime in POGOJNA_ODT) {
            val p = pogojOdt(o.a("text:condition"))
            // LibreOffice pokaze vrednost iz atributa po izidu pogoja, shranjena vsebina polja je lahko zastarela
            val vrednost = if (o.ime == "text:hidden-text") o.a("text:string-value") else if (p == null) null else o.a("text:string-value-if-$p")
            if (o.ime == "text:hidden-text" && p == true) {
                if (!vrednost.isNullOrBlank()) sled.skrito = true
                zacniZono(o, "skrito", globina)
                return true
            }
            if (vrednost != null) {
                pisi(vrednost, false, if (p == null) huje(vidnostTu(), Vidnost.NEZNANO) else vidnostTu())
                zacniZono(o, "", globina)
                return true
            }
            if (o.prazna) { sled.neprebrano = true; return true }
            z.ravni += RavenOdt(if (p == null) vrh().kopija().apply { dvom = true } else vrh())
            pogojnaBesedila += globina + 1
            return true
        }
        if (jePolje(o.ime) && o.a("text:display") == "none") { zacniZono(o, "skrito", globina); return true }
        return false
    }

    private fun samostojni(o: Oznaka) {
        when {
            o.ime == "text:s" -> {
                val c = jsNumber(o.a("text:c") ?: "1").let { if (it.isNaN() || it == 0.0) 1.0 else it }
                pisi(" ".repeat(min(200.0, max(1.0, c)).toInt()), true)
            }
            o.ime == "text:tab" -> pisi("\t", true)
            o.ime == "text:line-break" -> pisi(prelom(), true)
            o.ime in DRUGJE_ODT -> sled.neprebrano = true
            o.ime == "draw:image" -> sled.slika = true
            // oblika lika, ki je tabela oblik ne pozna (tocka 17), z besedilom: polnilo se morda ne narise
            o.ime == "draw:enhanced-geometry" && z.vrsta == "lik" ->
                if (slogi.svet.oblika(o.a("draw:type") ?: "non-primitive") == "neznana" && z.deli?.isNotBlank() == true) sled.pregled = true
        }
    }

    private fun odpriSeznam(o: Oznaka) {
        val zunanji = z.seznami.lastOrNull()
        val slog = o.a("text:style-name") ?: zunanji?.slog
        var s = zunanji?.s
        var negotov = zunanji?.negotov ?: false
        val nadaljuj = o.a("text:continue-numbering")
        var znova = false
        if (s != null && zunanji != null) {
            // drugi podseznam iste postavke steje znova, prvi nadaljuje (seznam se lahko nadaljuje za odstavkom), razen ce atribut pove drugace
            val podseznamov = (zunanji.podseznamov ?: 0) + 1
            zunanji.podseznamov = podseznamov
            znova = if (nadaljuj != null) nadaljuj != "true" else podseznamov > 1 || zunanji.znova
            zunanji.prvi = false // odstavek za podseznamom ni vec prvi v postavki
            zunanji.znova = false
        } else {
            val id = o.a("text:continue-list")
            val zadnji = zadnjiSeznam
            val prej = if (id != null) poId[id] else if (nadaljuj == "true" && zadnji != null && zadnji.slog == slog) zadnji else null
            // nadaljevanje seznama iz druge zgodbe (okvir vmes) ali neznanega seznama: stevilke niso zanesljive
            negotov = if (prej != null) prej.zgodba !== z else id != null
            // koren je slog seznama samo pri prvem seznamu tega sloga, pri naslednjih slog prvega odstavka (LibreOffice)
            s = if (prej != null && !negotov) prej else StevciOdt(slog, if (slog in slogiSeznamov) null else slog, z)
            slogiSeznamov += slog
            zadnjiSeznam = s
        }
        for (ime in listOf("xml:id", "text:id")) o.a(ime)?.let { poId[it] = s }
        z.seznami += OdprtSeznam(s, slog, false, null, negotov, znova)
    }

    /** Slog tabele, vrstice, celice, odseka ali risbe na mestu uporabe: lastnost zunaj zaprtega sveta je dvom (tocka 17). */
    /** [vVrstici]: slog okvirja v vrstici (lega, oblivanje, obrez slike) besedila ne skrije; besedilo v takem okvirju je NEPREVERJENO (draw:text-box). */
    private fun uporabi(druzina: String, ime: String?, vVrstici: Boolean = false) =
        slogi.slog(del, druzina, ime).also { if (it.videz.dvom == true || (it.videz.nerazreseno == true && !vVrstici)) sled.pregled = true }
    private fun slogPodlage(o: Oznaka, druzina: String) = uporabi(druzina, o.a("table:style-name")).ozadje
    private fun prikaz(o: Oznaka) = o.a("draw:display").let { if (it == null || it == "always") Vidnost.VIDNO else Vidnost.NEZNANO }
    private fun ponovitev(o: Oznaka, ime: String) = jsNumber(o.a(ime) ?: "1")

    private fun odpri(o: Oznaka) {
        when (o.ime) {
            "text:p", "text:h" -> { zacniOdstavek(o); if (o.prazna) koncajOdstavek(); return }
            "text:list" -> { if (!o.prazna) odpriSeznam(o); return }
            "text:numbered-paragraph" -> {
                if (o.prazna) return
                val id = "np:${o.a("text:list-id") ?: ""}"
                val s = poId[id] ?: StevciOdt(o.a("text:style-name"), null, z)
                poId[id] = s
                // raven je v atributu, ne v gnezdenju; shortcut: najvec 10 ravni (ODF), vec je napaden dokument
                val raven = jsNumber(o.a("text:level")).let { if (it.isNaN() || it == 0.0) 1.0 else min(it, 10.0) }
                var l = 1.0
                while (l < raven) { z.seznami += OdprtSeznam(s, o.a("text:style-name"), false, null, false); l++ }
                z.seznami += OdprtSeznam(s, o.a("text:style-name"), true, o.a("text:start-value")?.let { jsNumber(it) }, s.zgodba !== z)
                return
            }
            "text:list-item", "text:list-header" -> {
                z.seznami.lastOrNull()?.let { s -> s.prvi = o.ime == "text:list-item"; s.podseznamov = 0; s.zacetek = o.a("text:start-value")?.let { jsNumber(it) } }
                return
            }
            // kazala in seznami so odseki s svojim slogom (racunalnik: ODSEK)
            "text:section", "text:table-of-content", "text:illustration-index", "text:table-index", "text:object-index", "text:user-index",
            "text:alphabetical-index", "text:bibliography", "text:index-title" -> {
                if (o.prazna) return
                val prikaz = o.a("text:display")
                val pogoj = pogojOdt(o.a("text:condition"))
                val skrita = if (prikaz == "none") Vidnost.SKRITO else if (prikaz != "condition") Vidnost.VIDNO
                    else if (o.a("text:condition") == null || pogoj == true) Vidnost.SKRITO else if (pogoj == false) Vidnost.VIDNO else Vidnost.NEZNANO
                odseki += z.skrita
                z.skrita = huje(z.skrita, skrita)
                naPodlago(uporabi("section", o.a("text:style-name")).ozadje)
                return
            }
            "table:table" -> {
                if (o.prazna) return
                if (z.vrsta == "telo" && glave == null) naStran(slogi.slog(del, "table", o.a("table:style-name")).stran)
                naPodlago(slogPodlage(o, "table"))
                return
            }
            "table:table-row" -> {
                if (o.prazna) return
                celice += CelicaOdt(ponovitev(o, "table:number-rows-repeated") > 1)
                naPodlago(slogPodlage(o, "table-row"))
                return
            }
            "table:table-cell" -> {
                val n = ponovitev(o, "table:number-columns-repeated")
                celice += CelicaOdt(n > 1)
                if (tabele) celic++
                naPodlago(slogPodlage(o, "table-cell"))
                // shortcut: necelo ali negativno stevilo ponovitev steje kot ena celica (racunalnik bi celico pustil odprto)
                if (o.prazna) for (i in min(100.0, if (n.isNaN() || n == 0.0) 1.0 else n).toInt().coerceAtLeast(1) downTo 1) if (i == 1) zapri(o) else if (tabele) konecCelice()
                return
            }
            "draw:frame" -> {
                val vVrstici = o.a("text:anchor-type") == "as-char"
                uporabi("graphic", o.a("draw:style-name"), vVrstici)
                if (!o.prazna) okvirji += Okvir(o.a("draw:style-name"), prikaz(o), vVrstici)
                return
            }
            "draw:text-box" -> {
                val f = okvirji.lastOrNull()
                val vrsta = if (slogi.jeOkvir(del, f?.slog)) "okvir" else "lik"
                // besedilo v okvirju v vrstici (velikost v neskodljivem obmocju): ali ga okvir odreze, telefon ne presodi (tocka 3)
                if (!o.prazna) { if (f?.vVrstici == true) sled.pregled = true; odpriZgodbo(vrsta, slogi.polnilo(del, f?.slog, vrsta == "lik"), f?.skrit ?: Vidnost.VIDNO) }
                return
            }
            "text:note-body" -> { if (!o.prazna) odpriZgodbo("opomba", zgodbe[0].podlage[0], Vidnost.VIDNO); return }
        }
        if (LIK_ODT.matches(o.ime)) { uporabi("graphic", o.a("draw:style-name")); if (!o.prazna) odpriZgodbo("lik", slogi.polnilo(del, o.a("draw:style-name"), true), prikaz(o)); return }
        if (o.ime == "draw:g") { if (!o.prazna) skupin++ }
        // slog povezave je imenovan slog znaka, samodejnega LibreOffice prezre
        else if (jeVrsticni(o.ime) && !o.prazna) {
            val vLiku = z.ravni.lastOrNull()?.vLiku
            z.ravni += RavenOdt(if (o.ime == "text:span" || o.ime == "text:a") cez(slogi.slog(if (o.ime == "text:a") "" else del, "text", o.a("text:style-name")).videz, vrh()) else vrh(),
                if (vLiku != null && o.ime == "text:span") cez(slogi.samodejni(del, "text", o.a("text:style-name")), vLiku) else vLiku)
        }
    }

    /** napovedani stolpci in celice trenutne vrstice odprtih tabel */
    private val stolpci = ArrayList<IntArray>()

    /** Celica zunaj napovedanih stolpcev (table:table-column) se ne pokaze (tocka 4): telefon tega ne presodi, oznaka NEPREVERJENO. */
    private fun stolpciTabele(o: Oznaka) {
        val t = stolpci.lastOrNull()
        fun n() = ponovitev(o, "table:number-columns-repeated").let { if (it.isNaN() || it < 1) 1 else min(it, 1024.0).toInt() }
        when (o.ime) {
            "table:table" -> if (!o.prazna) stolpci += intArrayOf(0, 0)
            // slog stolpca kot na racunalniku (uporabi table-column): neznana ali nerazresena sirina je dvom
            "table:table-column" -> { uporabi("table-column", o.a("table:style-name")); if (t != null) t[0] += n() }
            "table:table-row" -> if (t != null) t[1] = 0
            "table:table-cell", "table:covered-table-cell" -> if (t != null) { t[1] += n(); if (t[0] > 0 && t[1] > t[0]) sled.pregled = true }
        }
    }

    private fun zapri(o: Oznaka) {
        when (o.ime) {
            "text:p", "text:h" -> koncajOdstavek()
            "text:list" -> z.seznami.removeLastOrNull()
            "text:numbered-paragraph" -> z.seznami = ArrayList()
            "text:list-item", "text:list-header" -> z.seznami.lastOrNull()?.prvi = false
            "text:section", "text:table-of-content", "text:illustration-index", "text:table-index", "text:object-index", "text:user-index",
            "text:alphabetical-index", "text:bibliography", "text:index-title" -> { z.podlage.removeLastOrNull(); z.skrita = odseki.removeLastOrNull() ?: Vidnost.VIDNO }
            "table:table" -> { z.podlage.removeLastOrNull(); stolpci.removeLastOrNull() }
            "table:table-row", "table:table-cell" -> {
                z.podlage.removeLastOrNull()
                val c = celice.removeLastOrNull()
                // ponovljena celica ali vrstica z vsebino: LibreOffice jo pokaze veckrat
                if (c != null && c.besedilo && c.ponovljena) sled.neprebrano = true
                if (c != null && c.besedilo && celice.isNotEmpty()) celice.last().besedilo = true
                if (!tabele) return
                if (o.ime == "table:table-cell") { celic = max(0, celic - 1); konecCelice() } else konecVrstice()
            }
            "draw:frame" -> okvirji.removeLastOrNull()
            "draw:text-box", "text:note-body" -> zapriZgodbo()
            else -> if (LIK_ODT.matches(o.ime)) zapriZgodbo() else if (o.ime == "draw:g") skupin-- else if (jeVrsticni(o.ime)) z.ravni.removeLastOrNull()
        }
    }

    private fun oznaka(o: Oznaka, sklad: List<String>) {
        val n = sklad.size
        if (aktivno == 0) {
            if (o.zapira || o.prazna) return
            if (o.ime == "style:master-page") glavna = o.a("style:name") ?: ""
            if (glave == null) {
                if (o.ime == "office:text" || o.ime == "office:body") aktivno = n + 1
                return
            }
            val m = GLAVA_ODT.matchEntire(o.ime) ?: return
            if (glavna !in glave || (samo != null && m.groupValues[1] != samo)) return
            // glava leve ali prve strani: katera glava je na kateri strani, je odvisno od stevila strani, ki ga telefon ne pozna (tocka 3)
            if ('-' in o.ime && o.a("style:display") != "false") sled.pregled = true
            aktivno = n + 1
            val s = slogi.strani[glavna]
            val g = s?.glava
            val no = s?.noga
            // glava ali noga s style:display="false" se ne izrise (pravilo 5)
            z = ZgodbaOdt("telo", null, if (m.groupValues[1] == "header" && g != null) listOf(g) else if (m.groupValues[1] == "footer" && no != null) listOf(no) else s?.ozadje ?: listOf(BELA),
                if (o.a("style:display") == "false") Vidnost.SKRITO else Vidnost.VIDNO)
            zgodbe[0] = z
            return
        }
        if (o.zapira) {
            if (aktivno == n + 1) { aktivno = 0; zona = 0; return }
            if (zona > 0) { if (zona == n + 1) zona = 0; return }
            if (pogojnaBesedila.lastOrNull() == n + 1) { pogojnaBesedila.removeAt(pogojnaBesedila.lastIndex); z.ravni.removeLastOrNull(); return }
            return zapri(o)
        }
        if (zona > 0) return
        val stars = sklad.getOrNull(n - 1) ?: ""
        if (neznan(o, sklad) != Presoja.ZNANA) sled.pregled = true // element, atribut ali vrednost zunaj tabele dovoljenega (tocka 17)
        if (o.ime in POLJA_LASTNOSTI_ODT) sled.pregled = true
        stolpciTabele(o)
        if (pogojna(o, n)) return
        if (jeNosilec(o.ime, stars)) return odpri(o)
        // telefon: komentar in sledene spremembe se ne berejo, lastnik izve
        if (o.ime in SLEDENO_ODT) { if (!o.prazna) sled.sledene = true; return zacniZono(o, "", n) }
        samostojni(o)
        if (o.ime == "table:covered-table-cell" && tabele && stars == "table:table-row") {
            val k = ponovitev(o, "table:number-columns-repeated")
            repeat(min(100.0, if (k.isNaN() || k == 0.0) 1.0 else k).toInt().coerceAtLeast(1)) { konecCelice() }
        }
        zacniZono(o, if (o.ime in OPIS_ODT) "" else if (o.ime in NEVIDNO_ODT) "skrito" else "neprebrano", n)
    }

    private fun besedilo(s: String, stars: String) {
        if (aktivno == 0) return
        if ((stars == "text:page-number" || stars == "text:page-count") && !STEVILKA_STRANI_ODT.matches(s)) sled.pregled = true
        if (zona == 0 && (jeVrsticni(stars) || stars in POGOJNA_ODT)) {
            var t = odkodirajXml(s)
            if (PRESLEDKI_ODT.containsMatchIn(t)) t = t.replace(VSI_PRESLEDKI_ODT, " ")
            val zacetek = (z.odstavki.lastOrNull()?.dolzina ?: 0) > 0
            return pisi(if (zacetek) t else t.trimStart())
        }
        if (s.isBlank() || BREZ_BESEDILA_ODT.containsMatchIn(stars)) return
        if (zona > 0 && vrstaZone != "neprebrano") { if (vrstaZone == "skrito") sled.skrito = true }
        else sled.neprebrano = true
    }

    fun beri(): String = ven.zakljuci {
        val celo = prehodiXml(xml, ::oznaka, ::besedilo, neizbrano = { if (aktivno > 0) sled.neprebrano = true })
        if (!celo) sled.necelo = true
    }
}
