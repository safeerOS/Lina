package si.safeer.lina.samostojna

/**
 * Bralnik DOCX (isto vedenje kot jedroDocx racunalnika, dokument-docx.ts): zaprti svet (pravilo 10), ena veriga slogov (pravilo 11),
 * stevilke seznamov po razlagah LibreOffice in Word (pravilo 12). Telefon dodatno pove komentarje in sledene spremembe (PREGLED). Slika brez
 * besedila (logotip) ni oznaka (pravilo 16), telo samo s sliko je (BralnikDokumentov.kt).
 */

private fun mnozica(s: String): Set<String> = s.split(' ').toSet()

// --- zaprti svet (pravilo 10): besedilo je navadno samo na znani poti -----------------------------------------------------------------------

/** Elementi, skozi katere je besedilo vidno. Vse drugo je neznano: besedilo v njem se ne izpise in dobi oznako NEPREBRANO. */
private val NOSILCI = mnozica(
    "w:document w:body w:hdr w:ftr w:footnotes w:endnotes w:footnote w:endnote w:sdt w:sdtContent w:customXml w:smartTag w:hyperlink w:fldSimple w:ins w:moveTo w:dir w:bdo w:ruby w:rt w:rubyBase " +
        "w:drawing w:pict wp:inline wp:anchor a:graphic a:graphicData wpc:wpc wpg:wgp wpg:grpSp wps:wsp wps:txbx w:txbxContent v:group v:shape v:rect v:roundrect v:oval v:line v:polyline v:arc v:curve v:image v:textbox " +
        "m:oMathPara m:oMath m:e m:num m:den m:sup m:sub m:deg m:fName m:lim m:f m:sSup m:sSub m:sSubSup m:sPre m:rad m:nary m:d m:m m:mr m:eqArr m:limLow m:limUpp m:acc m:bar m:groupChr m:func m:box m:borderBox",
)
private val BLOK = mnozica(" w:body w:tc w:txbxContent w:hdr w:ftr w:footnote w:endnote w:sdtContent w:customXml w:ins w:moveTo")

/** Nosilci, ki smejo stati samo tu: odstavka v odstavku, teka v teku ali besedila brez teka Word in LibreOffice ne pokazeta. */
private val STARSI = mapOf(
    "w:t" to mnozica("w:r"),
    "m:t" to mnozica("m:r"),
    "w:r" to mnozica("w:p w:hyperlink w:fldSimple w:ins w:moveTo w:dir w:bdo w:smartTag w:customXml w:sdtContent w:rt w:rubyBase"),
    "m:r" to mnozica("m:oMath m:e m:num m:den m:sup m:sub m:deg m:fName m:lim"),
    "w:p" to BLOK,
    "w:tbl" to BLOK,
    "w:tr" to mnozica("w:tbl w:sdtContent w:customXml w:ins w:moveTo"),
    "w:tc" to mnozica("w:tr w:sdtContent w:customXml"),
)

private fun jeNosilec(ime: String, stars: String) = STARSI[ime]?.contains(stars) ?: (ime in NOSILCI)

/** Znani elementi, katerih besedilo ni besedilo dokumenta (kode polj, odmiki, priloge); brez oznake. */
private val BREZ_BESEDILA = mnozica("w:instrText w:delInstrText w:fldData w:binData wp:posOffset wp:align wp14:pctWidth wp14:pctHeight wp14:pctPosHOffset wp14:pctPosVOffset o:LinkType o:LockedField o:FieldCodes")

/**
 * Vidna vsebina, ki je zapisana drugje ali kot slika (grafikon, SmartArt, vdelan dokument, danasnji datum): NEPREBRANO, tudi v neizbrani veji mc
 * (grafikon chartex z nadomestno sliko).
 */
private val DRUGJE = mnozica("w:object w:altChunk w:subDoc w:control c:chart cx:chart dgm:relIds w:dayShort w:dayLong w:monthShort w:monthLong w:yearShort w:yearLong")

/** Sledene spremembe, katerih vsebina ni koncno besedilo (izbrisano, premaknjeno od tu): ne bere se, lastnik izve (PREGLED). */
private val SLEDENO_BREZ_BRANJA = setOf("w:del", "w:moveFrom")

/** Komentarji v telesu: bralnik jih ne bere, lastnik izve (PREGLED). */
private val KOMENTARJI = setOf("w:commentReference", "w:commentRangeStart")

/** Polja brez shranjenega izida, ki nic ne pokazejo ali pokazejo samo stevilko strani. */
private val POLJA_BREZ_VSEBINE = Regex("^\\s*(?:PAGE|NUMPAGES|SECTIONPAGES|SECTION|XE|TC|TA|RD|SET|ASK|PRIVATE|NEXT|NEXTIF|SKIPIF|TOC|INDEX|HYPERLINK|FORMTEXT|FORMCHECKBOX|FORMDROPDOWN|INCLUDEPICTURE|ADVANCE)\\b", RegexOption.IGNORE_CASE)

/** Elementi z lastnostmi, ki jih beremo; vsi drugi neznani elementi so samo preskoceni. */
private val LASTNOSTI = mnozica("w:rPr w:pPr w:tblPr w:tblPrEx w:trPr w:tcPr w:sectPr w:fldChar wps:spPr wps:style m:dPr w:tblGrid")


private val ZACETNI_HEX = Regex("^\\s*[0-9a-fA-F]+")

/** parseInt(v, 16) iz JavaScripta: sestnajstisko stevilo na zacetku niza ali null (NaN). */
private fun hexNaZacetku(v: String?): Int? = v?.let { ZACETNI_HEX.find(it)?.value?.trim()?.takeIf { s -> s.length <= 7 }?.toInt(16) }

/** Pogoj sloga tabele ali slog: znak, senca odstavka, senca celice. */
internal class Pogoj(var znak: Videz = Videz(), var odstavek: String? = null, var celica: String? = null)

internal class SlogD(val znak: Videz = Videz()) {
    var odstavek: String? = null
    var celica: String? = null
    var osnova: String? = null
    var tabela: String? = null
    var numId: String? = null
    var ilvl: String? = null
    val pogoji = LinkedHashMap<String, Pogoj>()
    var pasV: Int? = null
    var pasS: Int? = null
}

/** Slog z vsemi predniki; [numSlog] je prednik, ki doloca seznam, [lastni] so pogoji brez podedovanih. */
internal class RazresenSlog(val lastni: Map<String, Pogoj>) {
    var znak = Videz()
    var odstavek: String? = null
    var celica: String? = null
    var tabela: String? = null
    var numId: String? = null
    var ilvl: String? = null
    val pogoji = LinkedHashMap<String, Pogoj>()
    var pasV: Int? = null
    var pasS: Int? = null
    var numSlog: String? = null
}

/** Razlicica oblikovanja celice po slogu tabele. */
private class Razlicica(val znak: Videz, val odstavek: String?, val celica: String?, val tabela: String?)

internal class SlogiDocx(
    val privzeto: Videz,
    /** privzeto z razlago LibreOffice (brez poudarka in sence teka iz docDefaults), ce sta dolocena */
    val razlage: List<Videz>,
    val privzetaSenca: String?,
    val privzetiZnak: Videz?,
    val privzetaTabela: String?,
    private val slogi: Map<String, SlogD>,
    private val privzetOdstavek: String?,
) {
    /** element zunaj zaprtega sveta zunaj slogov (tocka 17): velja za cel dokument */
    var neznano = false
    private val razreseni = HashMap<String, RazresenSlog>()

    /** Slog z verigo basedOn (zanka in meja globine): blizja raven ima prednost, pogoji tabele se zdruzijo po vrsti. */
    fun razresi(id: String): RazresenSlog = razreseni.getOrPut(id) {
        val r = RazresenSlog(slogi[id]?.pogoji ?: emptyMap())
        val videni = HashSet<String>()
        var i: String? = id
        while (i != null && slogi.containsKey(i) && !videni.contains(i) && videni.size < 32) {
            videni += i
            val s = slogi.getValue(i)
            r.znak = r.znak.cez(s.znak)
            r.odstavek = r.odstavek ?: s.odstavek
            r.celica = r.celica ?: s.celica
            r.tabela = r.tabela ?: s.tabela
            r.ilvl = r.ilvl ?: s.ilvl
            r.pasV = r.pasV ?: s.pasV
            r.pasS = r.pasS ?: s.pasS
            if (r.numId == null && s.numId != null) { r.numId = s.numId; r.numSlog = i }
            for ((k, p) in s.pogoji) {
                val n = r.pogoji[k]
                r.pogoji[k] = if (n != null) Pogoj(n.znak.cez(p.znak), n.odstavek ?: p.odstavek, n.celica ?: p.celica) else p
            }
            i = s.osnova
        }
        r
    }

    private val prazen = RazresenSlog(emptyMap())

    fun odstavek(id: String?): RazresenSlog = if (id != null && slogi.containsKey(id)) razresi(id) else privzetOdstavek?.let { razresi(it) } ?: prazen
    /** Odstavek ima slog, ki ga dokument ne doloca. */
    fun brezOpisa(id: String?) = id != null && !slogi.containsKey(id)
    fun znak(id: String?): Videz? = if (id != null && slogi.containsKey(id)) razresi(id).znak else null
    fun tabela(id: String?): RazresenSlog? = if (id != null && slogi.containsKey(id)) razresi(id) else null
    /** numId sloga seznama (w:numStyleLink). */
    fun seznam(id: String): String? = if (slogi.containsKey(id)) razresi(id).numId else null
}

/** Raven seznama; [kljuci]: lastnosti, ki jih prepis ravni (w:lvlOverride/w:lvl) res doloca. */
internal class Raven {
    var start = 0.0
    var oblika = "decimal"
    var zapis: String? = null
    var besedilo = ""
    var pravno = false
    var znova: Double? = null
    var slog: String? = null
    var videz = Videz()
    val kljuci = HashSet<String>()
}

internal class AbstraktD { val ravni = HashMap<Double, Raven>(); var povezava: String? = null; var slog: String? = null }
internal class NumD { var abs = ""; val zacetki = HashMap<Double, Double>(); val ravni = HashMap<Double, Raven>() }

internal class StevilcenjeDocx {
    /** element zunaj zaprtega sveta zunaj ravni (tocka 17): velja za cel dokument */
    var neznano = false
    val abstrakt = LinkedHashMap<String, AbstraktD>()
    val num = HashMap<String, NumD>()
}

/** Glava ali noga iz w:sectPr: vrsta dela in ali se pokaze. */
internal class GlavaDocx(val tip: String, var vidna: Boolean)

/**
 * Sled cez dele enega dokumenta: oznake (SKRITO, NEPREVERJENO = pregled, NEPREBRANO), ozadje strani, glave in noge po odsekih (r:id) in
 * opombe z vidnim sklicem. [sledene]: komentarji in sledene spremembe (telefon: PREGLED); [slika]: v delu je slika (pic:pic, v:imagedata).
 */
internal class SledDocx {
    var slika = false
    var skrito = false
    var pregled = false
    var neprebrano = false
    var necelo = false
    var sledene = false
    var ozadje: List<String> = listOf(BELA)
    var prikaziOzadje = false
    var sodeStrani = false
    var vOpombah = false
    var glave = LinkedHashMap<String, GlavaDocx>()
    var opombe = HashMap<String, Vidnost>()
    /** Zadnji w:id sklica (po vrsti v telesu) in sklicane opombe (po vrsti v delu): opombe so zbrane na koncu po vrstnem redu dela. */
    private val zadnjiId = HashMap<String, Double>()
    fun narasca(kljuc: String, id: String?): Boolean { val n = jsNumber(id); val prej = zadnjiId.put(kljuc, n); return prej == null || n > prej }

    /** Plitka kopija za poskusno branje (neuporabljena glava). */
    fun poskus() = SledDocx().also { s ->
        s.ozadje = ozadje; s.prikaziOzadje = prikaziOzadje; s.sodeStrani = sodeStrani; s.vOpombah = vOpombah; s.glave = glave; s.sledene = sledene
    }
}

/** Branje lastnosti DOCX z barvami teme (pravilo 2); [polnilo14] je w14:textFill, katerega otroci se berejo. */
internal class LastnostiDocx(val tema: Map<String, String>, val svet: Svet = Svet("docx")) {
    private var polnilo14: Videz? = null

    /**
     * Barva iz atributov (pravilo 2): Word vzame barvo teme, LibreOffice zapisano vrednost, zato sta pri neujemanju dve razlagi. Neveljavna
     * vrednost je neznana. [razlaga] 0 = Word, 1 = LibreOffice.
     */
    private fun barvaIz(o: Oznaka, vrednost: String, ime: String, odtenek: String, senca: String, razlaga: Int): String {
        val t = o.a(ime)
        val v = o.a(vrednost)
        if (!t.isNullOrEmpty() && t != "none" && (razlaga == 0 || v == null)) return barvaTeme(tema, t, o.a(odtenek), o.a(senca))
        return if (v == null || v == "auto") AUTO else hex(v) ?: NEZNANA
    }

    /** Razlagi, ki se ne ujemata, sta zapisani kot »word/libreoffice« (presodi ju locen); »brez« ob drugi barvi je neznano. */
    private fun obeRazlagi(f: (Int) -> String): String {
        val a = f(0)
        val b = f(1)
        return if (a == b || a == NEZNANA) a else if (a == BREZ || b == BREZ) NEZNANA else "$a/$b"
    }

    fun barvaZnaka(o: Oznaka, vrednost: String) = obeRazlagi { barvaIz(o, vrednost, "w:themeColor", "w:themeTint", "w:themeShade", it) }

    /**
     * Ozadje iz w:shd: clear = polnilo, solid = barva vzorca, redek vzorec (do pct45) = mesanica; gost ali crtast vzorec in »nil« s polnilom
     * sta neznana (Word in LibreOffice ju narisata razlicno). Polnilo auto je izrecno »brez sence«.
     */
    fun senca(o: Oznaka): String = obeRazlagi { r ->
        val polnilo = barvaIz(o, "w:fill", "w:themeFill", "w:themeFillTint", "w:themeFillShade", r)
        val crta = barvaIz(o, "w:color", "w:themeColor", "w:themeTint", "w:themeShade", r)
        val vzorec = o.a("w:val") ?: "clear"
        if (vzorec == "clear" || vzorec == "nil") return@obeRazlagi if (polnilo == AUTO) BREZ else if (vzorec == "nil") NEZNANA else polnilo
        if (vzorec == "solid" && crta == AUTO) return@obeRazlagi NEZNANA // Word crna, LibreOffice polnilo ali nic
        val c = if (crta == AUTO) "000000" else crta
        val p = if (polnilo == AUTO) "ffffff" else polnilo
        if (vzorec == "solid" || c == p) return@obeRazlagi c
        val delez = Regex("^pct(\\d\\d?)$").find(vzorec)?.groupValues?.get(1)?.toDouble() ?: 100.0
        if (delez < 50 && c != NEZNANA && p != NEZNANA) mesaj(c, p, delez / 100) else NEZNANA
    }

    /** Otrok w:rPr. */
    fun lastnostTeka(l: Videz, o: Oznaka) {
        val v = o.a("w:val")
        when (o.ime) {
            "w:vanish" -> l.skrit = vklopljeno(o.notr)
            "w:specVanish" -> if (vklopljeno(o.notr)) l.skrit = true
            "w:webHidden" -> l.spletno = vklopljeno(o.notr)
            "w:color" -> l.barva = barvaZnaka(o, "w:val")
            "w:sz" -> mera(v, 2.0)?.let { l.pt = it }
            "w:szCs" -> mera(v, 2.0)?.let { l.ptC = it }
            // nad 200 % (najvec v Wordovem oknu) so besede razlomljene
            "w:w" -> { val p = jsFloat(v ?: ""); if (p > 200) l.dvom = true else if (p > 0) l.sirina = p }
            "w:spacing" -> l.razmik = mera(v)
            "w:rtl", "w:cs" -> if (vklopljeno(o.notr)) l.desno = true
            "w:highlight" -> l.poudarek = if (v == "none") BREZ else POUDARKI[(v ?: "").lowercase()] ?: NEZNANA
            "w:shd" -> l.senca = senca(o)
            "w:vertAlign" -> l.lega = when (v) { "superscript" -> 1; "subscript" -> -1; else -> 0 }
            "w:rFonts" -> {
                val tema = o.a("w:asciiTheme") ?: o.a("w:hAnsiTheme")
                val p = if (!tema.isNullOrEmpty()) "" else o.a("w:ascii") ?: o.a("w:hAnsi")
                if (p != null) l.pisava = p.lowercase()
            }
            "w14:textFill" -> { l.barva14 = NEZNANA; polnilo14 = l }
            // neznano lastnost oznaci zaprti svet (Svet) v prehodu, ki jo bere: dvom dobi tek, slog ali raven, na katero se nanasa
            else -> {}
        }
    }

    /** Polnilo besedila w14 (globlje v w:rPr): noFill, enobarvno (z odtenki); preliv ostane neznan. */
    fun lastnost14(o: Oznaka, sklad: List<String>) {
        val p = polnilo14 ?: return
        if (o.zapira) return
        val n = sklad.size
        val stars = sklad.getOrNull(n - 1)
        val dedek = sklad.getOrNull(n - 2)
        if (stars == "w14:textFill" && o.ime == "w14:noFill") p.barva14 = BREZ
        else if (stars == "w14:solidFill" && dedek == "w14:textFill") p.barva14 = barvaElementa(o, tema)
        else if (dedek == "w14:solidFill" && sklad.getOrNull(n - 3) == "w14:textFill") p.barva14 = spremenjena(p.barva14 ?: NEZNANA, o)
    }

    /** word/styles.xml: slogi znakov, odstavkov in tabel (s pogoji), privzeti slogi in docDefaults; nepravilen XML nastavi [SledDocx.necelo]. */
    fun slogiDocx(xml: String, sled: SledDocx? = null): SlogiDocx {
        val slogi = HashMap<String, SlogD>()
        val privzeti = HashMap<String, String>()
        val osnova = SlogD()
        var tren: SlogD? = null
        var pogoj: Pogoj? = null
        var neznano = false
        val neznan = svet.presojevalec()
        // element zunaj zaprtega sveta (tocka 17): dvom (ali nerazreseno, pravilo b) dobi slog ali pogoj, v katerem je; zunaj slogov cel dokument
        fun oznaciNeznano(sklad: List<String>, p: Presoja) {
            if (p == Presoja.ZNANA || jeStara(sklad)) return
            val c = pogoj?.znak ?: tren?.znak ?: if ("w:docDefaults" in sklad) osnova.znak else null
            if (c == null) neznano = true else if (p == Presoja.NERAZRESENA) c.nerazreseno = true else c.dvom = true
        }
        val celo = prehodiXml(xml, { o, sklad ->
            if (o.ime == "w:style") {
                tren = null
                if (o.zapira || o.prazna) return@prehodiXml
                val id = o.a("w:styleId") ?: ""
                val s = SlogD()
                slogi[id] = s
                tren = s
                if (o.a("w:default") != null && vklopljeno(o.notr, "w:default")) privzeti[o.a("w:type") ?: ""] = id
                oznaciNeznano(sklad, neznan(o, sklad))
                return@prehodiXml
            }
            if (o.ime == "w:tblStylePr") {
                pogoj = null
                val t = tren
                if (t != null && !o.zapira && !o.prazna) {
                    Pogoj().also { t.pogoji[o.a("w:type") ?: ""] = it; pogoj = it }
                    oznaciNeznano(sklad, neznan(o, sklad))
                }
                return@prehodiXml
            }
            if (o.zapira) return@prehodiXml
            oznaciNeznano(sklad, neznan(o, sklad))
            val n = sklad.size
            val stars = sklad.getOrNull(n - 1)
            val dedek = sklad.getOrNull(n - 2)
            val pra = sklad.getOrNull(n - 3)
            val t = tren
            // lastnosti znaka v privzetem odstavku shema ne pozna, LibreOffice pa jih da vsemu besedilu
            if (o.ime == "w:rPr" && !o.prazna && stars == "w:pPr" && dedek == "w:pPrDefault") oznaciNeznano(sklad, Presoja.NEZNANA)
            if (stars == "w:style" && o.ime == "w:basedOn" && t != null) t.osnova = o.a("w:val")
            else if (stars == "w:numPr" && dedek == "w:pPr" && pra == "w:style" && t != null) {
                if (o.ime == "w:numId") t.numId = o.a("w:val") else if (o.ime == "w:ilvl") t.ilvl = o.a("w:val")
            } else if (o.ime.startsWith("w14:") && stars != "w:rPr") lastnost14(o, sklad)
            else {
                // stare lastnosti (w:rPrChange ...) imajo drugega dedka in ne veljajo
                val znak: Videz
                val nastavi: (String, String) -> Unit
                when {
                    dedek == "w:style" && t != null -> { znak = t.znak; nastavi = { k, b -> if (k == "p") t.odstavek = b else t.celica = b } }
                    dedek == "w:tblStylePr" && pogoj != null -> { val p = pogoj!!; znak = p.znak; nastavi = { k, b -> if (k == "p") p.odstavek = b else p.celica = b } }
                    dedek == "w:rPrDefault" || dedek == "w:pPrDefault" -> { znak = osnova.znak; nastavi = { k, b -> if (k == "p") osnova.odstavek = b else osnova.celica = b } }
                    else -> return@prehodiXml
                }
                if (stars == "w:rPr") lastnostTeka(znak, o)
                else if (o.ime == "w:shd") {
                    if (stars == "w:pPr") nastavi("p", senca(o))
                    else if (stars == "w:tcPr") nastavi("c", senca(o))
                    else if (stars == "w:tblPr" && t != null) t.tabela = senca(o)
                } else if (stars == "w:tblPr" && t != null && (o.ime == "w:tblStyleRowBandSize" || o.ime == "w:tblStyleColBandSize")) {
                    val pas = jsNumber(o.a("w:val")).let { if (it.isNaN() || it == 0.0) 1 else it.toInt() }
                    if (o.ime == "w:tblStyleRowBandSize") t.pasV = pas else t.pasS = pas
                }
            }
        }, { _, _ -> })
        if (!celo && sled != null && xml.isNotEmpty()) sled.necelo = true
        val privzetiZnak = privzeti["character"]
        val slogiDocx = SlogiDocx(osnova.znak,
            listOf(osnova.znak) + if (osnova.znak.poudarek != null || osnova.znak.senca != null) listOf(osnova.znak.kopija().apply { poudarek = null; senca = null }) else emptyList(),
            osnova.odstavek, null, privzeti["table"], slogi, privzeti["paragraph"])
        // privzeti slog znaka: LibreOffice njegovega oblikovanja ne uposteva
        val znak = privzetiZnak?.takeIf { slogi.containsKey(it) }?.let { slogiDocx.razresi(it).znak }?.takeIf { it.imaVidez() }
        return (if (znak == null) slogiDocx else SlogiDocx(osnova.znak, slogiDocx.razlage, osnova.odstavek, znak, privzeti["table"], slogi, privzeti["paragraph"]))
            .also { it.neznano = neznano }
    }

    /** word/numbering.xml: abstraktni seznami (ravni, povezave s slogi seznamov) in seznami (prepisi ravni in zacetkov). */
    fun stevilcenjeDocx(xml: String, sled: SledDocx? = null): StevilcenjeDocx {
        val st = StevilcenjeDocx()
        var abs: AbstraktD? = null
        var num: NumD? = null
        var raven: Raven? = null
        var prepis = 0.0
        fun kljuc(x: Double) = if (x == 0.0) 0.0 else x
        val neznan = svet.presojevalec()
        val celo = prehodiXml(xml, { o, sklad ->
            if (o.zapira) { if (o.ime == "w:lvl") raven = null; return@prehodiXml }
            val n = sklad.size
            val stars = sklad.getOrNull(n - 1)
            val dedek = sklad.getOrNull(n - 2)
            // element zunaj zaprtega sveta (tocka 17): dvom (ali nerazreseno, pravilo b) dobi raven, v kateri je; zunaj ravni cel dokument
            val p = neznan(o, sklad)
            if (p != Presoja.ZNANA && !jeStara(sklad)) raven.let { if (it == null) st.neznano = true else if (p == Presoja.NERAZRESENA) it.videz.nerazreseno = true else it.videz.dvom = true }
            val v = o.a("w:val")
            val r = raven
            when {
                o.ime == "w:abstractNum" -> AbstraktD().also { st.abstrakt[o.a("w:abstractNumId") ?: ""] = it; abs = it }
                o.ime == "w:num" -> NumD().also { st.num[o.a("w:numId") ?: ""] = it; num = it }
                stars == "w:abstractNum" && abs != null && o.ime == "w:numStyleLink" -> abs!!.povezava = v
                stars == "w:abstractNum" && abs != null && o.ime == "w:styleLink" -> abs!!.slog = v
                stars == "w:num" && num != null && o.ime == "w:abstractNumId" -> num!!.abs = v ?: ""
                stars == "w:num" && o.ime == "w:lvlOverride" -> prepis = jsNumber(o.a("w:ilvl") ?: "0")
                stars == "w:lvlOverride" && num != null && o.ime == "w:startOverride" -> num!!.zacetki[kljuc(prepis)] = jsNumber(v ?: "0")
                o.ime == "w:lvl" -> {
                    val l = kljuc(o.a("w:ilvl")?.let { jsNumber(it) } ?: prepis)
                    raven = if (stars == "w:abstractNum") Raven().also { abs?.ravni?.set(l, it) }
                    else if (stars == "w:lvlOverride" && dedek == "w:num") Raven().also { num?.ravni?.set(l, it) }
                    else null
                }
                stars == "w:lvl" && r != null -> when (o.ime) {
                    "w:start" -> { r.start = jsNumber(v ?: "0"); r.kljuci += "start" }
                    "w:numFmt" -> { r.oblika = v ?: "decimal"; r.zapis = o.a("w:format"); r.kljuci += "oblika"; r.kljuci += "zapis" }
                    "w:lvlText" -> { r.besedilo = v ?: ""; r.kljuci += "besedilo" }
                    "w:isLgl" -> { r.pravno = vklopljeno(o.notr); r.kljuci += "pravno" }
                    "w:lvlRestart" -> { r.znova = jsNumber(v ?: "0"); r.kljuci += "znova" }
                    "w:pStyle" -> { r.slog = v; r.kljuci += "slog" }
                    "w:lvlPicBulletId" -> { r.oblika = "bullet"; r.kljuci += "oblika" }
                }
                stars == "w:rPr" && dedek == "w:lvl" && r != null -> lastnostTeka(r.videz, o)
                o.ime.startsWith("w14:") -> lastnost14(o, sklad)
            }
        }, { _, _ -> })
        if (!celo && sled != null) sled.necelo = true
        return st
    }
}

// --- besedilo ------------------------------------------------------------------------------------------------------------------------------

/** Od kod je stevilka odstavka: slog ali neposredno w:numPr; [zapis]: ze presteta stevilka skritega odstavka po razlagi LibreOffice. */
private open class Vir(var slog: String? = null, var numId: String? = null, var ilvl: String? = null) {
    open val zapis: List<String?>? get() = null
}

private class SkritVir(slog: String?, numId: String?, ilvl: String?, override val zapis: List<String?>) : Vir(slog, numId, ilvl)

private class Odstavek(var skritPred: SkritVir?, var izpisano: Boolean, var polja: MutableList<String>, var nadaljevanje: String?) : Vir() {
    var senca: String? = null
    var konec = Videz()
    var brisan = false
    var ostevilcen = false
    var imaSkrito = false
    /** lastnost odstavka zunaj zaprtega sveta (tocka 17): vidnosti njegovega besedila ni mogoce preveriti */
    var dvom = false
    /** lastnost odstavka, ki jo zna samo racunalnik (pravilo b) */
    var nerazreseno = false

    fun kopija() = Odstavek(skritPred, izpisano, polja, nadaljevanje).also { k ->
        k.slog = slog; k.numId = numId; k.ilvl = ilvl; k.senca = senca; k.konec = konec; k.brisan = brisan; k.ostevilcen = ostevilcen; k.imaSkrito = imaSkrito; k.dvom = dvom
        k.nerazreseno = nerazreseno
    }
}

private class Oznake(var skrito: Boolean = false, var pregled: Boolean = false, var neprebrano: Boolean = false)
/** Koncano besedilno polje caka na konec sidrnega teka: skrito sidro zavrze tudi njegove opombe in oznake. */
private class Polje(val besedilo: String, val oznake: Oznake, val opombe: Map<String, Vidnost>) { var pripeto = false }
private class Tek {
    val l = Videz()
    var slog: String? = null
    val deli = StringBuilder()
    val polja = ArrayList<Polje>()
    val opombe = ArrayList<String>()
    var neprebrano = false
}

private class Celica {
    var senca: String? = null
    var skrita: Vidnost? = null
    /** za odstavkom s slogom brez opisa LibreOffice opusti pisavo iz sloga tabele */
    var brezSloga = false
    var razpon = 1
    var zdruzena: String? = null
    var razlicice: List<Razlicica>? = null
}

private class TabelaD(var spodaj: List<String>) {
    /** stolpci mreze (w:tblGrid/w:gridCol): zdruzena celica brez mreze ali cez njen rob je dvom (racunalnik: stolpce potisne s strani) */
    var mrezaStolpcev = 0
    var slog: String? = null
    var senca: String? = null
    var videzi = listOf(0x4a0, 0)
    var vrstica = -1
    var stolpec = -1
    var mreza = 0
    var vrsticaSenca: String? = null
    var nizka = false
    var celica: Celica? = null
    val zdruzeni = HashSet<Int>()
    /** ob slogu brez opisa LibreOffice od tam naprej opusti sence celic */
    var brezSenc = false
    /** lastnost tabele ali vrstice zunaj zaprtega sveta (tocka 17) */
    var dvom = false
    var vrsticaDvom = false
}

private class Koda(var ukaz: String = "", var izid: Boolean = false, var izidBesedilo: String = "")
private class OblikaD(var skrita: Vidnost? = null) {
    var polnilo: String? = null; var slogovno: String? = null; var pisava: String? = null; var idx: Double? = null
    /** lik VML z velikostjo v slogu (width ali height) */
    var velikost = false
    /** lik VML pred besedilom brez obliva (w10:wrap) */
    var prekriva = false
    /** WordArt: lik ima slog in vrsto napisa (o:spt iz v:shapetype) */
    var napis = false
    /** koncana besedilna polja lika (lastnosti za njimi, npr. wps:bodyPr, se nanje se nanasajo) */
    val polja = ArrayList<Polje>()
}

/**
 * Zgodba je telo dela ali vsebina enega besedilnega polja; polje ima svoje teke, odstavke in tabele, od sidra podeduje samo skritost.
 * [prozorna]: polje brez polnila; [negotova]: prozorno polje, pod katerim je lahko drug lik ali slika (beli napis na sliki je viden).
 */
private class Zgodba(val oznake: Oznake, val opombe: MutableMap<String, Vidnost>, val deli: StringBuilder?, var spodaj: List<String>) {
    val teki = ArrayList<Tek>()
    val odstavki = ArrayList<Odstavek>()
    val tabele = ArrayList<TabelaD>()
    val kode = ArrayList<Koda>()
    var skrita: Vidnost? = null
    var osnova: Videz? = null
    var prozorna = false
    var negotova = false
    var skritPred: SkritVir? = null
    var nadaljuj: Odstavek? = null
    var zadnji = ' '
    var lega = 0
}

private class Stevec { val c = arrayOfNulls<Double>(9); val zaceti = HashSet<String>() }
private class Stevci(val zgodba: Zgodba, var zmeda: Boolean) { val razlagi = arrayOf(Stevec(), Stevec()) }
private class SeznamD(val kljuc: String, val ravni: Array<List<Raven?>>, val prepisi: Map<Double, Double>)
private class MestoSeznama(val numId: String, val s: SeznamD?, val r: Int, val raven: Raven?)
private class OznakaSeznama(val besedilo: String, val neznano: Boolean, val raven: Raven?)

private val NESKRIT = Videz(skrit = false)
private val DVOM = Videz(dvom = true)
private val NERAZRESENO = Videz(nerazreseno = true)

/** Vidnost teka, prva dolocena pisava in lega; [pravilo]: skrito po pravilu b (klicatelj doda NEPREVERJENO). */
private data class IzidVerige(val v: Vidnost, val pisava: String?, val lega: Int?, val pravilo: Boolean)
private val BREZ_TABELE = listOf(Razlicica(Videz(), null, null, null))
private val ZAPIS_RAVNI = Regex("%([1-9])")
private val CRKA_ALI_STEVKA = Regex("[\\p{L}\\p{N}]")
private val PRELOMI_V_POLJU = Regex("\\s*\\n\\s*")
private val VML_SKRIT = Regex("visibility:hidden|display:none")
private val VML_ZADAJ = Regex("(?:^|;)z-index:-")
private val VML_IZKLOP = Regex("^(f|false)$", RegexOption.IGNORE_CASE)
private val VML_KRATKA = Regex("^#([0-9a-f])([0-9a-f])([0-9a-f])$")
private val VML_PROSOJNOST = Regex("^(?:1|1\\.0|100%|65536f)?$")
/** Stare lastnosti sledene spremembe (w:rPrChange ...) ne veljajo: neznan element v njih ni dvom. */
private val STARA = Regex("^w:\\w+Change$")
private fun jeStara(sklad: List<String>) = sklad.any { STARA.matches(it) }

private val LIKI = mnozica("pic:pic wps:wsp v:shape v:rect v:roundrect v:oval")
private val ENACBA_PREHODNA = Regex("^m:(oMath|oMathPara|e|r|t|d)$")
private val ENACBA_DEL = Regex("^m:(num|den|sup|sub|deg|lim|fName)$")
private val VML_LIK = Regex("^v:(?!group|textbox|image)")
/** Pot do lika, kot jo pisejo programi (racunalnik: POT_LIKA); lika drugje LibreOffice ne narise. */
private val POT_LIKA = Regex("""(?:^| )w:r (?:w:drawing wp:(?:inline|anchor) a:graphic a:graphicData(?: wp[cg]:\w+)* wps:wsp|w:pict(?: v:\w+)+)$""")
/** Vrste likov WordArt (o:spt v:shapetype, racunalnik: VRSTA_NAPISA): napisa v liku druge ali nezapisane vrste LibreOffice ne narise. */
private val VRSTA_NAPISA = Regex("^(?:2[4-9]|3[01]|13[6-9]|1[4-6]\\d|17[0-5])$")
private val VML_VELIKOST = Regex("(?:^|;)(?:width|height):")
/**
 * Neskodljivo polje (tocka 3): stevilka strani ali strani skupaj v glavi ali nogi, brez preklopov oblike, s stevilko v shranjenem izidu.
 * Drugo polje (tudi stevilka strani v telesu ali z besedilom v izidu, ki ga program ne pokaze) je NEPREVERJENO: polja DOCX so izjema z oznako.
 */
private val STEVILKA_POLJA = Regex("""^\s*\d{1,5}\s*$""")
private val KAZALO = Regex("""^\s*(?:TOC|INDEX|TOA)\b""", RegexOption.IGNORE_CASE)
private val PRESLEDKI_VML = Regex("\\s")

/**
 * DOCX: besedilo dela (telo, glava, noga, opombe), kot ga pokaze Word. O teku se odloci ob njegovem koncu po verigi tek, slog znaka,
 * slog odstavka, slog tabele, docDefaults; ozadje: poudarek, senca teka, odstavek, celica, tabela, besedilno polje, stran. Kjer Word in
 * LibreOffice pokazeta drugace, je izid NEZNANO (NEPREVERJENO), pri stevilkah seznamov »?« (NEPREBRANO). Vrstica tabele je ena vrstica s
 * celicami » | «. Neberljiv del (nepravilen XML) nastavi [SledDocx.necelo]; tuj imenski prostor vrze [Poskodovan].
 */
internal class TeloDocx(
    private val xml: String,
    znakov: Int,
    private val slogi: SlogiDocx,
    private val lastnosti: LastnostiDocx,
    private val stevilcenje: StevilcenjeDocx?,
    private val sled: SledDocx,
) {
    private val tema = lastnosti.tema
    private val svet = lastnosti.svet
    /** zaprti svet (tocka 17): en presojevalec na prehod cez del (ne za drugiLiki ali poskus) */
    private val neznan = svet.presojevalec()
    private val ven = Zbiralnik(znakov)
    val poln get() = ven.poln
    private val zgodbe = arrayListOf(Zgodba(Oznake(), sled.opombe, null, sled.ozadje))
    private var z = zgodbe[0]
    private var celic = 0
    private var zona = 0
    private var zonaSledena = false
    /** Cono je odprl w:instrText v berljivem delu (zunaj polja je navadno besedilo). */
    private var zonaKoda = false
    private var beriLastnosti = false
    private var skupin = 0
    private val oblike = ArrayList<OblikaD>()
    private var risba: Vidnost? = null
    /** risba (wp:inline, wp:anchor) z berljivo velikostjo wp:extent */
    private var meraRisbe = false
    /** vrste likov VML po id (v:shapetype o:spt) */
    private val vrsteVml = HashMap<String, String>()
    /** risba v vrstici z velikostjo (wp:inline/wp:extent): besedilo v njenem polju je dvom (tocka 3) */
    private var obsegVrstice = false
    /** odprta polja (begin brez end): na koncu dela so NEPREVERJENO */
    private var odprtaPolja = 0
    /** del je glava ali noga (stevilka strani je neskodljiva samo tam) */
    private var vGlavi = false
    /** zadnja plavajoca risba je za besedilom (wp:anchor behindDoc) */
    private var zaBesedilom = false
    /** koncana besedilna polja risbe (w:drawing, w:pict): wp14 za a:graphic se nanje nanasa; shortcut: vgnezdena risba v polju izprazni seznam zunanje */
    private val risbaPolja = ArrayList<Polje>()
    private var seznamPolja: Triple<ArrayList<String>, Array<Double?>, Unit>? = null
    private var potrditev: Array<Boolean?>? = null
    private val odsek = ArrayList<Triple<String, String, String>>()
    private var prvaStran = false
    private val velja = LinkedHashMap<String, String>()
    private var vecLikov: Boolean? = null
    private val oklepaji = ArrayList<Array<Any>>() // m:d: zacetni, koncni, locilo, stevilo delov

    /** Oznake zgodbe telesa so oznake sledi. */
    private val sledOznake get() = zgodbe[0].oznake

    fun beri(): String = ven.zakljuci {
        val celo = prehodiXml(xml, ::oznaka, ::besedilo, neizbrano = { z.oznake.neprebrano = true }, razlika = { z.oznake.pregled = true }, preskoceno = { if (it in DRUGJE) oznaciNeprebrano() })
        koncajNadaljevanje()
        if (!celo) sled.necelo = true
    }.also {
        val o = sledOznake
        if (o.skrito) sled.skrito = true
        if (o.pregled || odprtaPolja > 0) sled.pregled = true
        if (o.neprebrano) sled.neprebrano = true
    }

    /**
     * Lik v vrstici (wp:inline) drugega ne prekrije: za prekrivanje je vsaj eden zasidran. Steje razclenjevalnik kot na racunalniku: komentar,
     * CDATA in neizbrana veja mc (isti lik se enkrat) niso liki.
     */
    private fun drugiLiki(): Boolean = vecLikov ?: run {
        var likov = 0
        var zasidran = false
        prehodiXml(xml, { o, _ ->
            if (!o.zapira) {
                if (o.ime in LIKI) likov++
                if (o.ime == "wp:anchor" || (o.ime.startsWith("v:") && "position:absolute" in (o.a("style") ?: "").replace(PRESLEDKI_VML, "").lowercase().split(';'))) zasidran = true
            }
        }, { _, _ -> })
        (zasidran && likov > 1).also { vecLikov = it }
    }

    /**
     * Shranjeni izid polja kot na racunalniku (presodiPolje): vrsta »*« pokaze shranjeno besedilo, stevilka strani je stevilka (v telesu najvec
     * 3 + znakov/300 do polja); polje brez izida je znano le, ce nic ne pokaze (POLJA_BREZ_VSEBINE). Druge vrste (datum, sklic, lastnost, koda)
     * ostanejo dvom: telefon jih ne preveri.
     */
    private fun poljeZnano(k: Koda): Boolean = if (!k.izid) POLJA_BREZ_VSEBINE.containsMatchIn(k.ukaz) else when (vrstaPoljaDocx(k.ukaz)) {
        "*" -> true
        "stran" -> STEVILKA_POLJA.matches(k.izidBesedilo) && (vGlavi || jsNumber(k.izidBesedilo.trim()) <= 3 + ven.dolzina / 300)
        else -> false
    }

    private fun prelom() = if (celic > 0) " " else "\n"

    private fun izhod(s: String) {
        if (s.isEmpty()) return
        z.zadnji = s[s.length - 1]
        val d = z.deli
        if (d != null) d.append(s) else ven.dodaj(s)
    }

    private fun konca(s: String) = z.deli?.endsWith(s) ?: ven.konca(s)
    private fun odrezi(n: Int) { val d = z.deli; if (d != null) d.setLength(d.length - n) else ven.odrezi(n) }

    // --- vidnost ---

    /** Word slogom izmenicno sesteva skritost (ISO 29500 17.7.3), LibreOffice le znaku in odstavku in prezre privzeto; neujemanje = dvom. */
    private fun skritost(tek: Boolean?, znak: Boolean?, odst: Boolean?, tab: Boolean?): Vidnost {
        if (tek != null) return if (tek) Vidnost.SKRITO else Vidnost.VIDNO
        val lo = if (znak == true && odst == true) false else znak ?: odst ?: tab ?: false
        val word = slogi.privzeto.skrit == true || ((znak == true) != ((odst == true) != (tab == true)))
        return if (lo != word) Vidnost.NEZNANO else if (lo) Vidnost.SKRITO else Vidnost.VIDNO
    }

    private val razliciceSloga = HashMap<RazresenSlog, HashMap<String, List<Razlicica>>>()

    /** Oblikovanje celice po slogu tabele: osnovna razlicica in vsaka negotova (zadnja vrstica in stolpec, kot, sirina pasov, podedovani pogoji). */
    private fun razlicice(t: TabelaD?): List<Razlicica> {
        if (t == null) return BREZ_TABELE
        val s = slogi.tabela(t.slog ?: slogi.privzetaTabela)
        val celica = t.celica
        if (s == null || celica == null) return BREZ_TABELE
        celica.razlicice?.let { return it }
        val pasV = s.pasV ?: 1
        val pasS = s.pasS ?: 1
        // celice z isto lego v pasovih (perioda dveh pasov, prva posebej) imajo isto oblikovanje
        fun lega(n: Int, pas: Int) = if (n > 0) 1 + n % (2 * pas) else 0
        val kljuc = listOf(t.slog == null, celica.brezSloga, t.videzi.joinToString(","), lega(t.vrstica, pasV), lega(t.stolpec, pasS),
            if (t.mreza == t.stolpec) "" else lega(t.mreza, pasS)).joinToString("|")
        val kes = razliciceSloga.getOrPut(s) { HashMap() }
        kes[kljuc]?.let { celica.razlicice = it; return it }
        fun iz(pogoji: List<String>, mapa: Map<String, Pogoj> = s.pogoji): Razlicica {
            var r = Razlicica(s.znak, s.odstavek, s.celica, s.tabela)
            for (k in pogoji) {
                val p = mapa[k] ?: continue
                r = Razlicica(p.znak.cez(r.znak), p.odstavek ?: r.odstavek, p.celica ?: r.celica, r.tabela)
            }
            return r
        }
        fun pogoji(videz: Int, stolpec: Int, pasV: Int, pasS: Int): List<String> {
            val prvaV = videz and 0x20 != 0
            val prviS = videz and 0x80 != 0
            val v = t.vrstica - (if (prvaV) 1 else 0)
            val c = stolpec - (if (prviS) 1 else 0)
            val p = arrayListOf("wholeTable")
            if (videz and 0x400 == 0 && c >= 0) p += "band${Math.floorMod(Math.floorDiv(c, pasS), 2) + 1}Vert"
            if (videz and 0x200 == 0 && v >= 0) p += "band${Math.floorMod(Math.floorDiv(v, pasV), 2) + 1}Horz"
            if (prviS && t.stolpec == 0) p += "firstCol"
            if (prvaV && t.vrstica == 0) p += "firstRow"
            if (prvaV && prviS && t.vrstica == 0 && t.stolpec == 0) p += "nwCell"
            return p
        }
        val izid = ArrayList<Razlicica>()
        if (s.pogoji.isEmpty()) izid += iz(emptyList())
        else for (videz in t.videzi) {
            val osnovni = pogoji(videz, t.stolpec, pasV, pasS)
            izid += iz(osnovni)
            // zadnja vrstica in stolpec med branjem nista znana; ce sta oznacena (w:tblLook), nimata oblikovanja pasu
            for ((k, da, pas) in listOf(
                Triple("lastRow", videz and 0x40 != 0, "Horz"), Triple("lastCol", videz and 0x100 != 0, "Vert"),
                Triple("seCell", videz and 0x40 != 0 && videz and 0x100 != 0, "-"), Triple("neCell", videz and 0x20 != 0 && videz and 0x100 != 0 && t.vrstica == 0, "-"),
                Triple("swCell", videz and 0x40 != 0 && videz and 0x80 != 0 && t.stolpec == 0, "-"),
            )) if (da && (s.pogoji.containsKey(k) || osnovni.any { it.endsWith(pas) && s.pogoji.containsKey(it) })) izid += iz(osnovni.filter { !it.endsWith(pas) } + k)
            // kot prve vrstice in prvega stolpca: Word da prednost stolpcu, LibreOffice vrstici
            if ("firstCol" in osnovni && "firstRow" in osnovni) izid += iz(osnovni.filter { it != "firstCol" && it != "nwCell" } + listOf("firstCol", "nwCell"))
            if (pasV != 1 || pasS != 1) izid += iz(pogoji(videz, t.stolpec, 1, 1))
            if (t.mreza != t.stolpec) izid += iz(pogoji(videz, t.mreza, pasV, pasS))
            // podedovane pogoje (basedOn) uposteva samo Word
            if (s.lastni.size != s.pogoji.size || s.pogoji.any { (k, p) -> s.lastni[k] !== p }) izid += iz(osnovni, s.lastni)
        }
        if (t.slog == null || celica.brezSloga) izid += BREZ_TABELE[0] // privzeti slog tabele uposteva samo Word
        kes[kljuc] = izid
        celica.razlicice = izid
        return izid
    }

    /** Mozna ozadja v celici (pravilo 3). Senco cele tabele (tblPr, tblPrEx) Word in LibreOffice pri celicah prezreta: obe moznosti. */
    private fun ozadjeCelice(t: TabelaD, r: Razlicica): List<String> = if (t.brezSenc) sencaCelice(t, r) + t.spodaj else sencaCelice(t, r)

    private fun sencaCelice(t: TabelaD, r: Razlicica): List<String> {
        val lastna = t.celica?.senca
        if (lastna != null && lastna != BREZ) return listOf(lastna)
        val slogovna = r.celica?.takeIf { it != BREZ }
        // izrecno »brez sence« v celici: Word pokaze prozorno celico, LibreOffice senco sloga
        if (lastna == BREZ) return if (slogovna != null) t.spodaj + slogovna else t.spodaj
        if (slogovna != null) return listOf(slogovna)
        val cela = listOf(t.vrsticaSenca, t.senca, r.tabela).firstOrNull { it != null && it != BREZ }
        return if (cela != null) listOf(cela) + t.spodaj else t.spodaj
    }

    /** Vse barve, ki so lahko pod trenutnim mestom (za gnezdeno tabelo ali polje). */
    private fun podlaga(): List<String> {
        val t = z.tabele.lastOrNull() ?: return z.spodaj
        return LinkedHashSet(razlicice(t).flatMap { ozadjeCelice(t, it) }).toList()
    }

    /** Skritost okolice: skrito polje, celica za navpicno zdruzitvijo, vrstica nicelne visine. */
    private fun okolica(): Vidnost {
        var v = z.skrita ?: Vidnost.VIDNO
        for (t in z.tabele) {
            val c = t.celica?.skrita ?: if (t.nizka) Vidnost.NEZNANO else Vidnost.VIDNO
            if (c == Vidnost.SKRITO || v == Vidnost.SKRITO) return Vidnost.SKRITO
            if (c == Vidnost.NEZNANO || t.dvom || t.vrsticaDvom) v = Vidnost.NEZNANO
        }
        if (z.odstavki.lastOrNull()?.dvom == true) v = Vidnost.NEZNANO
        return v
    }

    /** Vidnost teka in njegova pisava in lega (prva dolocena v verigi). */
    private fun vidnostVerige(l: Videz, slog: String?, dodatno: Videz? = null, velikost: Velikost = Velikost.PT): IzidVerige {
        val o = z.odstavki.lastOrNull()
        val odst = slogi.odstavek(o?.slog)
        val t = z.tabele.lastOrNull()
        val razl = razlicice(t)
        val znaki = ArrayList<Videz?>()
        if (slog == null && slogi.privzetiZnak != null) { znaki += null; znaki += slogi.privzetiZnak } else znaki += slogi.znak(slog)
        // poudarka iz sloga znaka LibreOffice ne narise
        znaki[0]?.let { if (it.poudarek != null && l.poudarek == null) znaki += it.kopija().apply { poudarek = null } }
        val lastnaSenca = o?.senca ?: odst.odstavek
        var izid: Vidnost? = null
        var pravilo = false
        val obPravilu = { pravilo = true }
        for (r in razl) for (znak in znaki) for (privzeto in slogi.razlage) {
            val s = skritost(l.skrit ?: dodatno?.skrit, znak?.skrit, odst.znak.skrit, r.znak.skrit)
            var v = Vidnost.SKRITO
            if (s != Vidnost.SKRITO) {
                // neznana lastnost odstavka velja za vse njegove znake kot lastnost v verigi (dvom prevlada nad kontrastom)
                val veriga = listOf(NESKRIT, l, dodatno, znak, if (o?.dvom == true) DVOM else if (o?.nerazreseno == true) NERAZRESENO else null, odst.znak, r.znak, privzeto, z.osnova)
                val senca = lastnaSenca ?: r.odstavek ?: slogi.privzetaSenca ?: BREZ
                val pod = if (t != null) ozadjeCelice(t, r) else z.spodaj
                // odstavek s slogom, ki ga dokument ne doloca: Word njegovo senco pokaze, LibreOffice je ne
                val ozadja = if (senca == BREZ) pod else if (slogi.brezOpisa(o?.slog)) listOf(senca) + pod else listOf(senca)
                v = presodi(veriga, ozadja, velikost, obPravilu)
                val barva = veriga.firstNotNullOfOrNull { it?.barva }
                val senca0 = veriga.firstNotNullOfOrNull { it?.senca }
                if (v == Vidnost.VIDNO && z.prozorna && senca == BREZ && (barva ?: AUTO) == AUTO && (senca0 ?: BREZ) == BREZ)
                    v = zdruzi(v, presodi(listOf(NESKRIT, Videz(barva = "000000")) + veriga, ozadja, velikost, obPravilu))
                // w:webHidden: LibreOffice besedilo pokaze samo v kazalu, Word v natisu vedno
                if (v == Vidnost.VIDNO && z.kode.none { KAZALO.containsMatchIn(it.ukaz) } && veriga.firstOrNull { it?.spletno != null }?.spletno == true) v = Vidnost.NEZNANO
                val b14 = veriga.firstNotNullOfOrNull { it?.barva14 }
                if (b14 != null) v = zdruzi(v, if (b14 == BREZ) Vidnost.SKRITO else presodi(listOf(NESKRIT, Videz(barva = b14)) + veriga, ozadja, velikost, obPravilu))
                // prozorno polje nad drugim likom: skrito je samo, kar skrije pisava sama
                if (v == Vidnost.SKRITO && z.negotova && senca == BREZ) v = presodi(veriga, listOf(NEZNANA), velikost, obPravilu)
                if (s == Vidnost.NEZNANO && v == Vidnost.VIDNO) v = Vidnost.NEZNANO
            }
            izid = zdruzi(izid, v)
        }
        val ok = okolica()
        val v = if (ok == Vidnost.SKRITO) ok else if (ok == Vidnost.NEZNANO && izid == Vidnost.VIDNO) ok else izid ?: Vidnost.VIDNO
        val prva = listOf(l, dodatno, znaki[0], odst.znak, razl[0].znak, slogi.privzeto)
        return IzidVerige(v, prva.firstNotNullOfOrNull { it?.pisava }, prva.firstNotNullOfOrNull { it?.lega }, pravilo && v == Vidnost.SKRITO && ok != Vidnost.SKRITO)
    }

    // --- stevilke seznamov (pravilo 12) ---

    private val seznami = HashMap<String, SeznamD?>()

    private fun seznam(numId: String): SeznamD? {
        if (!seznami.containsKey(numId)) {
            val st = stevilcenje
            val n = st?.num?.get(numId)
            var kljuc = n?.abs ?: ""
            val videni = HashSet<String>()
            // w:numStyleLink: ravni so v abstraktnem seznamu s tem slogom (w:styleLink) oziroma v seznamu sloga
            var a = st?.abstrakt?.get(kljuc)
            while (st != null && a?.povezava != null && kljuc !in videni) {
                videni += kljuc
                val cilj = a.povezava!!
                kljuc = st.abstrakt.entries.firstOrNull { it.value.slog == cilj }?.key ?: st.num[slogi.seznam(cilj) ?: ""]?.abs ?: ""
                a = st.abstrakt[kljuc]
            }
            val ab = st?.abstrakt?.get(kljuc)
            fun ravni(m: Int): List<Raven?> = (0..8).map { l ->
                val osnova = ab?.ravni?.get(l.toDouble())
                val prepis = n?.ravni?.get(l.toDouble())
                if (prepis == null || (m == 0 && osnova == null)) (if (m == 0 && prepis != null) null else osnova)
                else if (m == 0) Raven().also { r ->
                    val o = osnova!!
                    fun <T> iz(k: String, p: T, b: T) = if (k in prepis.kljuci) p else b
                    r.start = iz("start", prepis.start, o.start); r.oblika = iz("oblika", prepis.oblika, o.oblika); r.zapis = iz("zapis", prepis.zapis, o.zapis)
                    r.besedilo = iz("besedilo", prepis.besedilo, o.besedilo); r.znova = iz("znova", prepis.znova, o.znova); r.slog = iz("slog", prepis.slog, o.slog)
                    r.pravno = o.pravno || prepis.pravno
                    r.videz = prepis.videz
                } else prepis
            }
            seznami[numId] = if (n != null && ab != null) SeznamD(kljuc, arrayOf(ravni(0), ravni(1)), n.zacetki) else null
        }
        return seznami[numId]
    }

    /** Seznam (null = ni ga v dokumentu) in raven odstavka po razlagi [m]: 0 LibreOffice, 1 Word. null = brez stevilke. */
    private fun mestoSeznama(o: Vir, m: Int): MestoSeznama? {
        val odst = slogi.odstavek(o.slog)
        val numId = o.numId ?: odst.numId
        if (numId == null || numId == "0") return null
        val s = seznam(numId)
        // raven iz sloga odstavka: Word vzame raven, ki kaze na slog (w:pStyle), LibreOffice zapisano w:ilvl
        val povezana = if (m == 1 && o.numId == null && o.ilvl == null) (0..8).firstOrNull { l -> odst.numSlog != null && s?.ravni?.get(1)?.get(l)?.slog == odst.numSlog } else null
        val ilvl = jsNumber(o.ilvl ?: (if (m == 0 || o.numId == null) odst.ilvl else null) ?: "0")
        val r = povezana ?: (if (ilvl.isNaN() || ilvl == 0.0) 0.0 else ilvl).coerceIn(0.0, 8.0).toInt()
        return MestoSeznama(numId, s, r, s?.ravni?.get(m)?.get(r))
    }

    /**
     * Stevci po abstraktnem seznamu (vec w:num istega seznama steje skupaj) po obeh razlagah. Razlikujeta se pri w:lvlRestart, podravni brez
     * zacete visje ravni, zacetku po ponovnem stetju, izbrisanih in skritih odstavkih. zmeda: isti seznam v telesu in polju.
     */
    private val stevci = HashMap<String, Stevci>()

    private fun stevciSeznama(kljuc: String): Stevci {
        val st = stevci.getOrPut(kljuc) { Stevci(z, sled.vOpombah) }
        if (st.zgodba !== z) st.zmeda = true
        return st
    }

    /** Presteje odstavek po razlagi [m]; vrne zapise ravni 1 do 9 (null = stevilka ni znana). */
    private fun stej(m: Int, mesto: MestoSeznama?): List<String?> {
        val s = mesto?.s ?: return emptyList()
        val r = mesto.r
        val st = stevciSeznama(s.kljuc).razlagi[m]
        val c = st.c
        val ravni = s.ravni[m]
        fun zacetek(l: Int) = (if (m == 1) s.prepisi[l.toDouble()] else null) ?: ravni[l]?.start ?: 0.0
        val kljuc = "${mesto.numId}:$r"
        val prepis = s.prepisi[r.toDouble()]
        c[r] = if (prepis != null && kljuc !in st.zaceti) prepis else c[r]?.plus(1) ?: zacetek(r)
        st.zaceti += kljuc
        if (m == 0) for (l in 0 until r) if (c[l] == null) c[l] = ravni[l]?.start ?: 0.0
        for (l in r + 1 until 9) {
            val znova = ravni[l]?.znova
            if (m == 0 || znova == null || znova > l || r < znova) c[l] = null
        }
        return ravni.subList(0, r + 1).mapIndexed { l, u ->
            val n = c[l]
            if (u == null || n == null || u.oblika == "bullet") return@mapIndexed null
            // vodilno niclo LibreOffice obdrzi tudi pri pravnem stetju (w:isLgl), stevilu 0 pa je ne doda
            val nicla = m == 0 && u.oblika == "decimalZero"
            val oblika = if (nicla) (if (n != 0.0 && !n.isNaN()) u.oblika else "decimal") else if (ravni[r]?.pravno == true && u.oblika != "none") "decimal" else u.oblika
            stevilkaSeznama(n, oblika, u.zapis)
        }
    }

    /** Odstavek, ki ga LibreOffice zdruzi s prejsnjim, svoje stevilke nima, zacetek stetja iz w:startOverride pa je porabljen. */
    private fun porabiZacetek(o: Vir) {
        val y = mestoSeznama(o, 0) ?: return
        val s = y.s ?: return
        stevciSeznama(s.kljuc).razlagi[0].zaceti += "${y.numId}:${y.r}"
    }

    private fun oznakaSeznama(o: Odstavek): OznakaSeznama? {
        // odstavek za v celoti skritim: LibreOffice ju zdruzi in pokaze stevilko skritega, Word stevilko vidnega
        val a = mestoSeznama(o.skritPred ?: o, 0)
        val b = mestoSeznama(o, 1)
        if (a == null && b == null) return null
        val zapisA = o.skritPred?.zapis ?: stej(0, a)
        val zapisB = stej(1, b)
        if (o.skritPred != null) porabiZacetek(o)
        val manjka = (a != null && a.raven == null) || (b != null && b.raven == null)
        val raven = b?.raven ?: a?.raven
        if (!manjka && listOf(a, b).all { y -> y == null || y.raven?.oblika == "bullet" }) {
            if (b == null) return null
            val znak = raven!!.besedilo.trim()
            return OznakaSeznama(if (znak.isNotEmpty() || raven.besedilo.isEmpty()) "•" else "", znak.codePointCount(0, znak.length) > 1, raven)
        }
        val razlicna = a?.raven?.besedilo != b?.raven?.besedilo
        var neznano = manjka || (razlicna && listOf(a, b).any { y -> ZAPIS_RAVNI.containsMatchIn(y?.raven?.besedilo ?: "") })
        val zmeda = listOf(a, b).any { y -> y?.s != null && stevciSeznama(y.s.kljuc).zmeda }
        // del stevilke, v katerem se razlagi razlikujeta, je »?« (»2.?.«)
        val besedilo = ZAPIS_RAVNI.replace(raven?.besedilo ?: "") { m ->
            val k = m.groupValues[1].toInt() - 1
            val x = zapisA.getOrNull(k)
            val y = zapisB.getOrNull(k)
            // na ravni brez stevilke (numFmt none) LibreOffice opusti tudi stevilke visjih ravni, Word jih pokaze
            val brezLastne = raven?.oblika == "none" && k != (b ?: a)!!.r
            if (x != null && x == y && !razlicna && !zmeda && !brezLastne) x
            else { neznano = true; "?" }
        }
        return OznakaSeznama(besedilo, neznano, raven)
    }

    /** Stevilka ali alineja pred prvim vidnim besedilom odstavka (ali praznim odstavkom). */
    private fun ostevilci(o: Odstavek) {
        if (o.ostevilcen) return
        o.ostevilcen = true
        o.nadaljevanje?.let { nad ->
            // zdruzen odstavek ima stevilko prvega; drugacnega seznama Word in LibreOffice ne pokazeta enako
            if ((o.numId ?: slogi.odstavek(o.slog).numId ?: "") !in listOf(nad, "", "0")) z.oznake.neprebrano = true
            return porabiZacetek(o)
        }
        val n = oznakaSeznama(o) ?: return
        if (n.neznano) z.oznake.neprebrano = true
        if (n.besedilo.isEmpty()) return
        val izid = vidnostVerige((n.raven?.videz?.kopija() ?: Videz()).apply { skrit = false }, null, o.konec.kopija().apply { skrit = false })
        val v = izid.v
        val stevilka = CRKA_ALI_STEVKA.containsMatchIn(n.besedilo)
        if (v == Vidnost.SKRITO) { if (stevilka) { z.oznake.skrito = true; if (izid.pravilo) z.oznake.pregled = true }; return }
        // skrito stevilko ravni (w:lvl/w:rPr/w:vanish) LibreOffice vseeno pokaze
        if (stevilka && (v == Vidnost.NEZNANO || n.raven?.videz?.skrit == true)) z.oznake.pregled = true
        izhod("${n.besedilo} ")
    }

    private fun izpisi(s: String) {
        if (s.isEmpty()) return
        z.odstavki.lastOrNull()?.let { ostevilci(it); it.izpisano = true }
        izhod(s)
    }

    // --- odstavki in teki ---

    /** Konec zadnjega odprtega odstavka (do konca je na skladu: stevilka se presoja z njegovim slogom). */
    private fun konecOdstavka() {
        val o = z.odstavki.lastOrNull() ?: return
        val prazen = !o.izpisano
        val t = z.tabele.lastOrNull()
        val skritKonec = skritost(o.konec.skrit, null, slogi.odstavek(o.slog).znak.skrit, razlicice(t)[0].znak.skrit) == Vidnost.SKRITO
        if (o.brisan && prazen) {
            // izbrisan odstavek: v koncnem besedilu ga ni, LibreOffice ga se steje
            if (o.nadaljevanje != null || o.skritPred != null) porabiZacetek(o) else stej(0, mestoSeznama(o, 0))
        } else if (skritKonec) {
            // skrit znak konca: vidno besedilo se nadaljuje v naslednjem odstavku, prazen odstavek se ne pokaze in ne steje
            if (!prazen) { z.nadaljuj = z.odstavki.removeAt(z.odstavki.lastIndex); return }
            val sp = o.skritPred
            if (sp != null) { z.skritPred = sp; porabiZacetek(o) }
            else if (o.imaSkrito) z.skritPred = SkritVir(o.slog, o.numId, o.ilvl, stej(0, mestoSeznama(o, 0)))
        } else {
            ostevilci(o)
            izhod(prelom())
        }
        z.odstavki.removeAt(z.odstavki.lastIndex)
        for (p in o.polja) izhod(if (celic > 0) "${p.replace(PRELOMI_V_POLJU, " ")} " else "$p\n")
    }

    private fun koncajNadaljevanje() {
        z.skritPred = null // za skritim odstavkom ni odstavka za zdruzitev (tabela, konec celice)
        val n = z.nadaljuj ?: return
        z.odstavki += n.kopija().apply { konec = Videz(skrit = false); brisan = false }
        z.nadaljuj = null
        konecOdstavka()
    }

    private fun konecTeka(t: Tek) {
        if (t.deli.isEmpty() && t.polja.isEmpty() && t.opombe.isEmpty() && !t.neprebrano) return
        val izid = vidnostVerige(t.l, t.slog)
        val v = izid.v
        val besedilo = t.deli.toString()
        // arabske, hebrejske in indijske crke imajo svojo velikost (w:szCs); v teku w:rtl ali w:cs jo Word uporabi za vse znake, LibreOffice ne
        val kosi = poPisavi(besedilo)
        if (kosi.size == 1 && kosi[0].second != Velikost.PTC && t.l.desno != true) konecKosa(t, besedilo, izid)
        else {
            val c = vidnostVerige(t.l, t.slog, velikost = Velikost.PTC)
            val oba = zdruzi(v, c.v).let { w -> izid.copy(v = w, pravilo = w == Vidnost.SKRITO && (izid.pravilo || c.pravilo)) }
            for ((s, p) in kosi) konecKosa(t, s, if (p == Velikost.PTC) c else if (t.l.desno == true) oba else izid)
            if (besedilo.isEmpty()) konecKosa(t, besedilo, izid)
        }
        // polje in opomba: barva in velikost sidra ne veljata, skrit (vanish) sidrni tek ju skrije
        if (t.polja.isEmpty() && t.opombe.isEmpty()) return
        val odst = slogi.odstavek(z.odstavki.lastOrNull()?.slog).znak.skrit
        val moznosti = razlicice(z.tabele.lastOrNull()).map { r -> skritost(t.l.skrit, slogi.znak(t.slog)?.skrit, odst, r.znak.skrit) }
        val sidro = if (okolica() == Vidnost.SKRITO) Vidnost.SKRITO else moznosti.reduce { a, b -> zdruzi(a, b) }
        if (sidro == Vidnost.SKRITO) {
            if (t.polja.any { it.besedilo.isNotEmpty() || it.oznake.skrito || it.oznake.neprebrano }) z.oznake.skrito = true
            return
        }
        fun opomba(id: String, w: Vidnost) { if (z.opombe[id] != Vidnost.VIDNO) z.opombe[id] = if (sidro == Vidnost.VIDNO && w == Vidnost.VIDNO) Vidnost.VIDNO else Vidnost.NEZNANO }
        for (p in t.polja) { pripniPolje(p, sidro); p.opombe.forEach { (id, w) -> opomba(id, w) } }
        for (id in t.opombe) opomba(id, if (v == Vidnost.SKRITO) Vidnost.NEZNANO else Vidnost.VIDNO)
    }

    /** En kos teka z eno velikostjo pisave (racunalnik: konecKosa). */
    private fun konecKosa(t: Tek, besedilo0: String, izid: IzidVerige) {
        val (v, pisava, lega0, pravilo) = izid
        var besedilo = besedilo0
        if (v == Vidnost.SKRITO) {
            if (besedilo.isNotBlank() || t.neprebrano) { z.oznake.skrito = true; if (pravilo) z.oznake.pregled = true }
            val o = z.odstavki.lastOrNull()
            if (o != null && besedilo.isNotEmpty()) o.imaSkrito = true
        } else {
            val (b, neprebrano) = izSimbolov(besedilo, pisava ?: "")
            besedilo = b
            if (neprebrano || t.neprebrano) z.oznake.neprebrano = true
            if (v == Vidnost.NEZNANO && (besedilo.isNotBlank() || t.neprebrano)) z.oznake.pregled = true
            // dvignjena stevka ob stevki je potenca ali opomba, ne nadaljevanje stevila (»10« in dvignjen »6« ni 106)
            val lega = lega0 ?: 0
            if (besedilo.isNotEmpty() && besedilo[0] in '0'..'9' && z.zadnji in '0'..'9' && lega != z.lega) besedilo = (if (lega > 0) "^" else if (lega < 0) "_" else " ") + besedilo
            if (besedilo.isNotEmpty()) z.lega = lega
            val zunanji = z.teki.lastOrNull()
            if (zunanji != null) zunanji.deli.append(besedilo) else izpisi(besedilo)
        }
    }

    private fun pripniPolje(p: Polje, sidro: Vidnost) {
        p.pripeto = true
        if (p.oznake.skrito) z.oznake.skrito = true
        if (p.oznake.neprebrano) z.oznake.neprebrano = true
        if (p.oznake.pregled || (sidro == Vidnost.NEZNANO && p.besedilo.isNotEmpty())) z.oznake.pregled = true
        if (p.besedilo.isEmpty()) return
        val o = z.odstavki.lastOrNull()
        if (o != null) o.polja += p.besedilo else izhod(p.besedilo + prelom())
    }

    private fun oznaciNeprebrano() {
        val t = z.teki.lastOrNull()
        if (t != null) t.neprebrano = true else z.oznake.neprebrano = true
    }

    private fun konecOdseka() {
        for ((tip, vrsta, id) in odsek) velja["$tip:$vrsta"] = id
        for ((tip, _, id) in odsek) if (!sled.glave.containsKey(id)) sled.glave[id] = GlavaDocx(tip, false)
        for ((k, id) in velja) if (k.endsWith(":default") || (k.endsWith(":first") && prvaStran) || (k.endsWith(":even") && sled.sodeStrani)) sled.glave[id]?.vidna = true
        // glava ostalih strani ob naslovni in glava sode strani: ali druga stran obstaja, je odvisno od dolzine, ki je telefon ne pozna (tocka 3)
        if ((prvaStran && velja.keys.any { it.endsWith(":default") }) || (sled.sodeStrani && velja.keys.any { it.endsWith(":even") })) sled.pregled = true
        odsek.clear()
        prvaStran = false
    }

    // --- dogodki ---

    /** Element brez besedila (samozakljucen ali z lastnostmi): locila, sklici, znaki, kode polj, lastnosti likov. */
    private fun samostojni(o: Oznaka, stars: String) {
        val tek = z.teki.lastOrNull()
        if (o.ime == "wp:extent" && stars == "wp:inline") obsegVrstice = true
        if (o.ime in DRUGJE) return oznaciNeprebrano()
        if (o.ime == "pic:pic" || o.ime == "v:imagedata") sled.slika = true
        if (o.ime in KOMENTARJI) { sled.sledene = true; return }
        if (stars == "w:r" && tek != null) {
            when (o.ime) {
                "w:tab", "w:ptab" -> tek.deli.append('\t')
                "w:br", "w:cr" -> tek.deli.append(prelom())
                // nedeljivi vezaj (stevilke nalogov, telefonov) je vezaj
                "w:noBreakHyphen" -> tek.deli.append('-')
                "w:sym" -> {
                    val k = hexNaZacetku(o.a("w:char"))
                    val (b, neprebrano) = if (k != null && k > 0x1f && k <= 0x10FFFF && k !in 0xD800..0xDFFF) izSimbolov(String(Character.toChars(k)), (o.a("w:font") ?: "").lowercase()) else "" to true
                    tek.deli.append(b)
                    if (neprebrano) tek.neprebrano = true
                }
                "w:footnoteReference", "w:endnoteReference" -> {
                    tek.opombe += "${o.ime.dropLast(9)}:${o.a("w:id")}"
                    // sklic v drugem vrstnem redu od opomb: ni jasno, kateremu mestu besedilo opombe pripada (dvom)
                    if (!sled.narasca(o.ime, o.a("w:id"))) sled.pregled = true
                }
                "w:fldChar" -> when (o.a("w:fldCharType")) {
                    "begin" -> { z.kode += Koda(); odprtaPolja++ }
                    "separate" -> z.kode.lastOrNull()?.izid = true
                    "end" -> {
                        // polje brez shranjenega izida (DATE, AUTONUM, EQ): Word ga izracuna ob prikazu
                        val k = z.kode.removeLastOrNull()
                        if (k != null) odprtaPolja--
                        if (k != null && !k.izid && !POLJA_BREZ_VSEBINE.containsMatchIn(k.ukaz)) tek.neprebrano = true
                        if (k == null || !poljeZnano(k)) z.oznake.pregled = true
                    }
                }
            }
        } else if (o.ime == "w:fldSimple") { if (!POLJA_BREZ_VSEBINE.containsMatchIn(o.a("w:instr") ?: "")) oznaciNeprebrano() }
        else if (o.ime == "w:background" && sled.prikaziOzadje) {
            // Word ozadje strani pokaze samo z w:displayBackgroundShape v settings; slika ali preliv (otrok v:background) je neznan
            val b = if (o.prazna) lastnosti.barvaZnaka(o, "w:color") else NEZNANA
            sled.ozadje = listOf(b.replace(AUTO, BELA))
            zgodbe[0].spodaj = sled.ozadje
        }
        // lik brez prikaza (hidden) Word skrije, LibreOffice pokaze; polje brez velikosti se ne vidi
        else if ((o.ime == "wp:docPr" || o.ime == "wps:cNvPr") && (o.a("hidden") == "1" || o.a("hidden") == "true")) risba = Vidnost.NEZNANO
        else if (o.ime == "wp:extent") {
            // velikost risbe: neberljiva ali manjsa od 20000 EMU je dvom; brez nje se lik ne narise (racunalnik)
            val mere = listOf(o.a("cx"), o.a("cy")).map { jsNumber(it ?: "") }
            if (mere.any { it.isNaN() || it < 20_000 }) risba = Vidnost.NEZNANO else meraRisbe = true
        }
        // plavajoca risba brez obliva lahko prekrije besedilo dela (tocka 4): telefon lege ne racuna
        else if (o.ime == "wp:wrapNone" && stars == "wp:anchor" && !zaBesedilom) z.oznake.pregled = true
        else if (o.ime == "w10:wrap" && oblike.isNotEmpty()) oblike.last().let { it.prekriva = it.prekriva && (o.a("type") ?: "none") == "none" }
        else if (o.ime == "v:fill" && oblike.isNotEmpty()) {
            val ob = oblike.last()
            if (!vklopljeno(o.notr, "on")) ob.polnilo = BREZ
            else if ((o.a("type") ?: "solid") != "solid" || !VML_PROSOJNOST.matches(o.a("opacity") ?: "")) ob.polnilo = NEZNANA
            else o.a("color")?.let { ob.polnilo = barvaVml(it) }
        } else if (o.ime == "v:textpath" && !o.a("string").isNullOrEmpty() && tek != null) {
            // WordArt: besedilo je v atributu, barva je polnilo lika; neznana lastnost lika (pred napisom ali za njim) ali skrit lik je dvom kot pri polju
            val ob = oblike.lastOrNull()
            val v = presodi(listOf(Videz(barva = ob?.polnilo ?: NEZNANA)), podlaga())
            // napis brez sloga ali v liku, ki ni vrste WordArt, se ne narise (racunalnik: VRSTA_NAPISA): dvom
            val polje = Polje(if (v == Vidnost.SKRITO) "" else o.a("string")!!, Oznake(skrito = v == Vidnost.SKRITO, pregled = v == Vidnost.NEZNANO || ob?.skrita != null || ob?.napis != true), emptyMap())
            tek.polja += polje
            ob?.polja?.add(polje)
            risbaPolja += polje
        }
    }

    private fun barvaVml(v: String): String {
        val b = v.trim().split(PRESLEDKI_VML)[0].lowercase()
        val kratka = VML_KRATKA.find(b)
        return if (kratka != null) (1..3).joinToString("") { kratka.groupValues[it].repeat(2) }
        else hex(b) ?: POUDARKI[b] ?: when (b) { "silver" -> "c0c0c0"; "window" -> "ffffff"; else -> NEZNANA }
    }

    /** Otrok elementa z lastnostmi. Stare lastnosti sledenih sprememb (w:rPrChange ...) imajo drugega prednika in ne veljajo. */
    private fun lastnostiElementa(o: Oznaka, sklad: List<String>) {
        val n = sklad.size
        val stars = sklad.getOrNull(n - 1)
        val dedek = sklad.getOrNull(n - 2)
        val pra = sklad.getOrNull(n - 3)
        val tek = z.teki.lastOrNull()
        val odst = z.odstavki.lastOrNull()
        val t = z.tabele.lastOrNull()
        fun v() = o.a("w:val")
        if (o.zapira) {
            if (o.ime == "w:sectPr" && dedek == "w:p") konecOdseka()
            else if (o.ime == "w:ddList") seznamPolja?.let { sp ->
                val i = sp.second[0] ?: sp.second[1] ?: 0.0
                val izbran = if (i.isNaN() || i < 0 || i != Math.floor(i) || i >= sp.first.size) null else sp.first[i.toInt()]
                if (izbran == null) oznaciNeprebrano() else tek?.deli?.append(izbran)
                seznamPolja = null
            } else if (o.ime == "w:checkBox") potrditev?.let { p ->
                tek?.deli?.append(if (p[0] ?: p[1] == true) "☒" else "☐")
                potrditev = null
            }
            return
        }
        when (stars) {
            "w:rPr" -> if ((dedek == "w:r" || dedek == "m:r") && tek != null) { if (o.ime == "w:rStyle") tek.slog = v() else lastnosti.lastnostTeka(tek.l, o) }
                else if (dedek == "w:pPr" && pra == "w:p" && odst != null) { if (o.ime == "w:del" || o.ime == "w:moveFrom") odst.brisan = true else lastnosti.lastnostTeka(odst.konec, o) }
            "w:pPr" -> if (dedek == "w:p" && odst != null) {
                if (o.ime == "w:pStyle") {
                    odst.slog = v()
                    if (slogi.brezOpisa(odst.slog)) for (y in z.tabele) {
                        if (!y.brezSenc) { y.brezSenc = true; y.spodaj = y.spodaj + z.spodaj }
                        y.celica?.let { c -> if (!c.brezSloga) { c.brezSloga = true; c.razlicice = null } }
                    }
                } else if (o.ime == "w:shd") odst.senca = lastnosti.senca(o)
            }
            "w:numPr" -> if (dedek == "w:pPr" && pra == "w:p" && odst != null) { if (o.ime == "w:numId") odst.numId = v() else if (o.ime == "w:ilvl") odst.ilvl = v() }
            "w:tblPr" -> if (dedek == "w:tbl" && t != null) when (o.ime) {
                "w:tblStyle" -> t.slog = v()
                "w:shd" -> t.senca = lastnosti.senca(o)
                "w:tblLook" -> {
                    val osnovni = hexNaZacetku(v())
                    var izAtributov = osnovni ?: 0
                    for ((ime, bit) in listOf("w:firstRow" to 0x20, "w:lastRow" to 0x40, "w:firstColumn" to 0x80, "w:lastColumn" to 0x100, "w:noHBand" to 0x200, "w:noVBand" to 0x400))
                        if (o.a(ime) != null) izAtributov = if (vklopljeno(o.notr, ime)) izAtributov or bit else izAtributov and bit.inv()
                    // atributi in w:val si lahko nasprotujejo, brez w:val pa LibreOffice vzame privzete pogoje: obe moznosti
                    val drugi = osnovni ?: 0x4a0
                    t.videzi = if (drugi == izAtributov) listOf(drugi) else listOf(izAtributov, drugi)
                }
            }
            "w:tblPrEx" -> if (dedek == "w:tr" && t != null && o.ime == "w:shd") t.vrsticaSenca = lastnosti.senca(o)
            "w:tblGrid" -> if (dedek == "w:tbl" && t != null && o.ime == "w:gridCol") t.mrezaStolpcev++
            "w:trPr" -> if (dedek == "w:tr" && t != null) {
                if (o.ime == "w:gridBefore") t.mreza = jsNumber(v()).let { if (it.isNaN()) 0 else it.toInt() }
                // natancna visina do 2 pt: Word vsebino odreze, LibreOffice jo pokaze
                else if (o.ime == "w:trHeight") t.nizka = o.a("w:hRule") == "exact" && jsNumber(v()) <= 40
            }
            "w:tcPr" -> { val c = t?.celica; if (dedek == "w:tc" && c != null) when (o.ime) {
                "w:shd" -> c.senca = lastnosti.senca(o)
                "w:gridSpan" -> {
                    c.razpon = maxOf(1, jsNumber(v()).let { if (it.isNaN()) 1 else it.toInt() })
                    if (c.razpon > 1 && t.mreza + c.razpon > t.mrezaStolpcev) z.oznake.pregled = true
                }
                "w:vMerge" -> {
                    c.zdruzena = if (v() == "restart") "zacetek" else "nadaljevanje"
                    // vsebina nadaljevanja se ne pokaze; brez zacetka nad njo jo LibreOffice pokaze
                    if (c.zdruzena == "nadaljevanje") c.skrita = if (t.mreza in t.zdruzeni) Vidnost.SKRITO else Vidnost.NEZNANO
                }
                "w:hMerge" -> if (v() != "restart") c.skrita = Vidnost.NEZNANO
            } }
            "w:sectPr" -> if (dedek == "w:body" || (dedek == "w:pPr" && pra == "w:p") || dedek == "w:sdtContent") {
                if (o.ime == "w:titlePg") prvaStran = vklopljeno(o.notr)
                else if (o.ime == "w:headerReference" || o.ime == "w:footerReference")
                    odsek += Triple(if (o.ime == "w:headerReference") "header" else "footer", o.a("w:type") ?: "default", o.a("r:id") ?: "")
            }
            "w:ffData" -> if (o.ime == "w:ddList" && !o.prazna) seznamPolja = Triple(ArrayList(), arrayOfNulls(2), Unit)
                else if (o.ime == "w:checkBox" && !o.prazna) potrditev = arrayOfNulls(2)
            "w:ddList" -> seznamPolja?.let { sp ->
                if (o.ime == "w:listEntry") sp.first += v() ?: ""
                else if (o.ime == "w:result") sp.second[0] = jsNumber(v()) else if (o.ime == "w:default") sp.second[1] = jsNumber(v())
            }
            "w:checkBox" -> potrditev?.let { p -> if (o.ime == "w:checked") p[0] = vklopljeno(o.notr) else if (o.ime == "w:default") p[1] = vklopljeno(o.notr) }
            "m:dPr" -> oklepaji.lastOrNull()?.let { d ->
                val i = when (o.ime) { "m:begChr" -> 0; "m:endChr" -> 1; "m:sepChr" -> 2; else -> -1 }
                if (i >= 0) d[i] = o.a("m:val") ?: ""
            }
            else -> if (o.ime.startsWith("w14:")) lastnosti.lastnost14(o, sklad) else polniloLika(o, stars ?: "", dedek ?: "", pra ?: "")
        }
    }

    /** Polnilo lika DrawingML: neposredni otrok spPr (crta a:ln ima svojo barvo) ali slog lika; fontRef je privzeta barva besedila v njem. */
    private fun polniloLika(o: Oznaka, stars: String, dedek: String, pra: String) {
        val ob = oblike.lastOrNull() ?: return
        if (stars == "wps:spPr") {
            if (o.ime == "a:noFill") ob.polnilo = BREZ
            else if (o.ime in setOf("a:solidFill", "a:gradFill", "a:pattFill", "a:blipFill", "a:grpFill")) ob.polnilo = NEZNANA
            // oblika, ki je tabela oblik ne pozna (tocka 17): polnilo se morda ne narise, besedilo v njej je dvom
            else if (o.ime == "a:prstGeom" && svet.oblika(o.a("prst") ?: "") == "neznana") neznanLik()
        } else if (stars == "a:solidFill" && dedek == "wps:spPr") ob.polnilo = barvaElementa(o, tema)
        else if (dedek == "a:solidFill" && pra == "wps:spPr") ob.polnilo = spremenjena(ob.polnilo ?: NEZNANA, o)
        else if (stars == "wps:style" && o.ime == "a:fillRef") { val i = jsNumber(o.a("idx") ?: "0"); ob.idx = i; ob.slogovno = if (i == 0.0) BREZ else NEZNANA }
        // prvo polnilo teme (idx 1) je enobarvno, naslednja so prelivi
        else if (stars == "a:fillRef" && ob.idx == 1.0) ob.slogovno = barvaElementa(o, tema)
        else if (dedek == "a:fillRef" && ob.idx == 1.0) ob.slogovno = spremenjena(ob.slogovno ?: NEZNANA, o)
        else if (stars == "a:fontRef") ob.pisava = barvaElementa(o, tema)
        else if (dedek == "a:fontRef") ob.pisava = spremenjena(ob.pisava ?: NEZNANA, o)
    }

    private fun odpri(o: Oznaka, stars: String) {
        when (o.ime) {
            "w:p" -> {
                val prej = z.nadaljuj
                if (o.prazna) return koncajNadaljevanje()
                z.nadaljuj = null
                z.odstavki += Odstavek(z.skritPred, prej != null, prej?.polja ?: ArrayList(), prej?.let { it.nadaljevanje ?: it.numId ?: slogi.odstavek(it.slog).numId ?: "" })
                z.skritPred = null
                if (prej == null) { z.zadnji = ' '; z.lega = 0 }
                return
            }
            "w:r", "m:r" -> { if (!o.prazna) z.teki += Tek(); return }
            "w:tbl" -> { koncajNadaljevanje(); if (!o.prazna) z.tabele += TabelaD(podlaga()); return }
            "w:tr" -> { val t = z.tabele.lastOrNull(); if (t != null && !o.prazna) { t.vrstica++; t.stolpec = -1; t.mreza = 0; t.nizka = false; t.vrsticaSenca = null; t.vrsticaDvom = false }; return }
            "w:tc" -> {
                val t = z.tabele.lastOrNull()
                if (t != null) { t.stolpec++; t.celica = Celica() }
                celic++
                if (o.prazna) konecCelice()
                return
            }
            "w:footnote", "w:endnote" -> {
                // opomba brez vidnega sklica se ne pokaze (pravilo 5); locilo s sklicem: program pokaze crto, ne besedila (dvom)
                val v = sled.opombe["${o.ime}:${o.a("w:id")}"] ?: Vidnost.SKRITO
                if (sled.opombe.containsKey("${o.ime}:${o.a("w:id")}") && !sled.narasca(o.ime, o.a("w:id"))) sled.pregled = true
                zgodbe[0].skrita = if (v != Vidnost.SKRITO && o.a("w:type").let { it == "separator" || it == "continuationSeparator" }) Vidnost.NEZNANO else v
                return
            }
            "w:drawing", "w:pict" -> { risba = null; risbaPolja.clear(); obsegVrstice = false; return }
            "wpg:wgp", "wpg:grpSp", "wpc:wpc", "v:group" -> { if (!o.prazna) skupin++; return }
            "wps:wsp" -> { if (!o.prazna) { oblike += OblikaD(risba); risba = null }; return }
            "w:txbxContent" -> { if (!o.prazna) odpriPolje(); return }
            "w:fldSimple" -> { if (o.prazna) samostojni(o, stars); return }
            "m:d" -> { if (!o.prazna) oklepaji += arrayOf<Any>("(", ")", "|", 0); return }
            // telefon: vstavljeno in premaknjeno sem se bere, lastnik izve za sledene spremembe
            "w:ins", "w:moveTo" -> { if (!o.prazna) sled.sledene = true; return }
        }
        if (VML_LIK.containsMatchIn(o.ime)) {
            // VML: privzeto polnilo je belo; »filled=f« = prozorno; barva lahko ima dodatek (»#4f81bd [3204]«)
            val barva = o.a("fillcolor")
            val slog = (o.a("style") ?: "").replace(PRESLEDKI_VML, "").lowercase()
            val polnilo = if (VML_IZKLOP.matches(o.a("filled") ?: "")) BREZ else if (barva == null) BELA else barvaVml(barva)
            // plavajoc lik pred besedilom brez obliva lahko prekrije besedilo (tocka 4, kot wp:wrapNone): telefon lege ne racuna
            val spredaj = "position:absolute" in slog && !VML_ZADAJ.containsMatchIn(slog)
            if (o.prazna) { if (spredaj && polnilo != BREZ) z.oznake.pregled = true }
            else oblike += OblikaD(if (VML_SKRIT.containsMatchIn(slog)) Vidnost.NEZNANO else null).also {
                val vrsta = o.a("type")?.removePrefix("#")?.let { vrsteVml[it] }
                it.napis = o.a("style") != null && vrsta != null && VRSTA_NAPISA.matches(vrsta)
                it.polnilo = polnilo
                it.velikost = VML_VELIKOST.containsMatchIn(slog)
                it.prekriva = spredaj
            }
        } else if (o.ime.startsWith("m:") && !o.prazna) enacba(o, stars)
    }

    /** Zgradba enacbe: ulomek, potenca in koren se ne smejo zliti v eno stevilo; razen oklepajev je zapis samo priblizek (neprebrano). */
    private fun enacba(o: Oznaka, stars: String) {
        val d = oklepaji.lastOrNull()
        if (stars == "m:d" && o.ime == "m:e" && d != null) {
            if (!o.zapira) { val i = d[3] as Int; d[3] = i + 1; izpisi((if (i > 0) d[2] else d[0]) as String) }
            return
        }
        if (ENACBA_PREHODNA.matches(o.ime)) return
        if (ENACBA_DEL.matches(o.ime)) return izpisi(if (o.zapira) ")" else when (o.ime) { "m:den" -> "/("; "m:sup" -> "^("; "m:sub" -> "_("; else -> "(" })
        if (o.zapira) izpisi(" ") else oznaciNeprebrano()
    }

    /** Vsebina besedilnega polja je svoja zgodba in gre v izid za odstavek, v katerem je polje zasidrano (ne razreze zneska v vrstici). */
    private fun odpriPolje() {
        val ob = oblike.lastOrNull()
        val polnilo = if (ob != null) ob.polnilo ?: ob.slogovno ?: BREZ else NEZNANA
        val o = z.odstavki.lastOrNull()
        val sidro = o?.senca ?: slogi.odstavek(o?.slog).odstavek ?: BREZ
        val nova = Zgodba(Oznake(), HashMap(), StringBuilder(), if (polnilo != BREZ) listOf(polnilo) else if (sidro != BREZ) listOf(sidro) + podlaga() else podlaga())
        val ok = okolica()
        nova.skrita = if (ok == Vidnost.SKRITO) ok else ob?.skrita ?: risba ?: (if (ok == Vidnost.NEZNANO) ok else null)
        nova.prozorna = polnilo == BREZ
        nova.negotova = nova.prozorna && (skupin > 0 || drugiLiki())
        nova.osnova = ob?.pisava?.let { Videz(barva = it) }
        zgodbe += nova
        z = nova
    }

    private fun zapriPolje() {
        koncajNadaljevanje()
        val zg = zgodbe.removeAt(zgodbe.lastIndex)
        z = zgodbe.last()
        val polje = Polje((zg.deli ?: StringBuilder()).toString().trim(), zg.oznake, zg.opombe)
        oblike.lastOrNull()?.polja?.add(polje)
        risbaPolja += polje
        val tek = z.teki.lastOrNull()
        if (tek != null) tek.polja += polje
        else { pripniPolje(polje, Vidnost.VIDNO); zg.opombe.forEach { (id, w) -> z.opombe[id] = w } }
    }

    /** Konec celice: celice vrstice so locene z » | « (telefon: brez presledka pred locilom). */
    private fun konecCelice() {
        val t = z.tabele.lastOrNull()
        koncajNadaljevanje()
        val c = t?.celica
        if (t != null && c != null) {
            if (c.zdruzena == "zacetek") t.zdruzeni += t.mreza else if (c.zdruzena == null) t.zdruzeni -= t.mreza
            t.mreza += c.razpon
            t.celica = null
        }
        celic = maxOf(0, celic - 1)
        if (konca(" ") && !konca(" | ")) odrezi(1)
        izhod(" | ")
    }

    private fun zapri(o: Oznaka, stars: String) {
        when (o.ime) {
            "w:p" -> return konecOdstavka()
            "w:r", "m:r" -> { z.teki.removeLastOrNull()?.let { konecTeka(it) }; return }
            "w:tc" -> return konecCelice()
            "w:tr" -> { if (konca(" | ")) odrezi(3); return izhod(prelom()) }
            "w:tbl" -> { z.tabele.removeLastOrNull(); return }
            "w:txbxContent" -> { if (zgodbe.size > 1) zapriPolje(); return }
            "wpg:wgp", "wpg:grpSp", "wpc:wpc", "v:group" -> { skupin--; return }
            "m:d" -> { oklepaji.removeLastOrNull()?.let { izpisi(it[1] as String) }; return }
        }
        if (o.ime == "wps:wsp" || VML_LIK.containsMatchIn(o.ime)) oblike.removeLastOrNull()?.let { if (it.prekriva && it.polnilo != BREZ) z.oznake.pregled = true }
        else if (o.ime.startsWith("m:")) enacba(o, stars)
    }

    /** Element, atribut ali vrednost, ki je tabela dovoljenega ne pozna (tocka 17): dvom dobi besedilo, na katero se nanasa, sicer cel del. */
    private fun oznaciNeznano(o: Oznaka, sklad: List<String>, p: Presoja) {
        if (p == Presoja.ZNANA || jeStara(sklad)) return
        val b = p == Presoja.NERAZRESENA
        val koren = if (zona > 0) sklad[zona - 1] else o.ime
        val stars = sklad.getOrNull((if (zona > 0) zona else sklad.size + 1) - 2)
        val tek = z.teki.lastOrNull()
        val odst = z.odstavki.lastOrNull()
        val t = z.tabele.lastOrNull()
        if (koren in DRUGJE || koren == "w:del" || koren == "w:moveFrom") return // ze javljeno kot neprebrano
        when {
            // pravilo b: lastnost, ki jo zna samo racunalnik, ostane v verigi lastnost teka ali odstavka (skritega ne odpre)
            koren == "w:rPr" && (stars == "w:r" || stars == "m:r") && tek != null -> if (b) tek.l.nerazreseno = true else tek.l.dvom = true
            koren == "w:pPr" && odst != null && "w:sectPr" !in sklad -> if ("w:rPr" in sklad) { if (b) odst.konec.nerazreseno = true else odst.konec.dvom = true }
                else if (b) odst.nerazreseno = true else odst.dvom = true
            (koren == "w:tblPr" || koren == "w:tblGrid") && t != null -> t.dvom = true
            (koren == "w:trPr" || koren == "w:tblPrEx") && t != null -> t.vrsticaDvom = true
            koren == "w:tcPr" && t?.celica != null -> t.celica!!.let { if (it.skrita == null) it.skrita = Vidnost.NEZNANO }
            // mera slike zunaj obsega premakne besedilo ob njej (tocka 17): dvom dobi cel del
            koren == "wp:extent" || koren == "wp:effectExtent" -> z.oznake.pregled = true
            oblike.isNotEmpty() || "w:drawing" in sklad || "w:pict" in sklad -> neznanLik()
            else -> z.oznake.pregled = true
        }
    }

    /** Lik z neznano lastnostjo: njegovo besedilo (polje) je dvom, tudi ze prebrano (Word pise wps:bodyPr in wp14 za besedilom). */
    private fun neznanLik() {
        val ob = oblike.lastOrNull()
        if (ob != null) { if (ob.skrita == null) ob.skrita = Vidnost.NEZNANO } else risba = Vidnost.NEZNANO
        for (p in ob?.polja ?: risbaPolja) if (p.besedilo.isNotEmpty()) { if (p.pripeto) z.oznake.pregled = true else p.oznake.pregled = true }
    }

    private fun oznaka(o: Oznaka, sklad: List<String>) {
        val n = sklad.size
        val stars = if (n > 0) sklad[n - 1] else ""
        if (n == 0 && !o.zapira) vGlavi = o.ime == "w:hdr" || o.ime == "w:ftr"
        if (o.ime == "wp:anchor" && !o.zapira) zaBesedilom = o.a("behindDoc").let { it == "1" || it == "true" || it == "on" }
        if (!o.zapira) oznaciNeznano(o, sklad, neznan(o, sklad))
        // vrsta lika VML (o:spt) za napis WordArt
        if (!o.zapira && o.ime == "v:shapetype") o.a("id")?.let { vrsteVml[it] = o.a("o:spt") ?: "" }
        if (zona > 0) {
            if (beriLastnosti) lastnostiElementa(o, sklad)
            if (o.zapira && zona == n + 1) {
                zona = 0
                if (o.ime == "w:sectPr") konecOdseka()
            }
        } else if (o.zapira) zapri(o, stars)
        else if (jeNosilec(o.ime, stars)) {
            if (o.ime == "wp:inline" || o.ime == "wp:anchor") meraRisbe = false
            // pot do lika kot na racunalniku (POT_LIKA): lika drugje LibreOffice ne narise
            if ((o.ime == "wps:wsp" || o.ime.startsWith("v:")) && !POT_LIKA.containsMatchIn((sklad.takeLast(40) + o.ime).joinToString(" "))) z.oznake.pregled = true
            // polje v liku z velikostjo v neskodljivem obmocju (risba v vrstici, lik VML): ali ga lik odreze, telefon ne presodi (lik je izjema z oznako)
            if (o.ime == "w:txbxContent" && (obsegVrstice || oblike.lastOrNull()?.velikost == true)) neznanLik()
            odpri(o, stars)
            // risba brez berljive velikosti (wp:extent) se ne narise (racunalnik): besedilo lika je dvom
            if (o.ime == "wps:wsp" && !o.prazna && !meraRisbe) oblike.lastOrNull()?.let { if (it.skrita == null) it.skrita = Vidnost.NEZNANO }
        }
        else {
            samostojni(o, stars)
            if (o.ime in SLEDENO_BREZ_BRANJA) sled.sledene = true
            if (o.prazna) return
            zona = n + 1
            zonaSledena = o.ime in SLEDENO_BREZ_BRANJA
            zonaKoda = o.ime == "w:instrText"
            beriLastnosti = o.ime in LASTNOSTI
        }
    }

    private fun besedilo(s: String, stars: String) {
        // besedilo elementa, ki nosi vrednost (wp14:pctWidth), zunaj obsega zaprtega sveta
        if (stars.startsWith("wp14:") && svet.neznanoBesedilo(s, stars)) neznanLik()
        if (zona == 0 && (stars == "w:t" || stars == "m:t")) {
            val t = odkodirajXml(s).replace('\r', ' ').replace('\n', ' ').replace('\t', ' ')
            // besedilo v kodi polja (pred separate) Word in LibreOffice ne pokazeta (racunalnik: skrito)
            if (z.kode.lastOrNull()?.izid == false) { if (t.isNotBlank()) z.oznake.skrito = true; return }
            z.teki.lastOrNull()?.deli?.append(t)
            z.kode.lastOrNull()?.let { if (it.izid && it.izidBesedilo.length < 50) it.izidBesedilo += t }
        }
        else if (stars == "w:instrText") {
            val k = z.kode.lastOrNull()
            // zunaj kode polja (brez polja ali v izidu) je w:instrText navadno besedilo (ISO 29500 17.16.23), kot na racunalniku
            if (k == null || k.izid) { if (zonaKoda) z.teki.lastOrNull()?.deli?.append(odkodirajXml(s).replace('\r', ' ').replace('\n', ' ').replace('\t', ' ')) }
            else if (k.ukaz.length < 200) k.ukaz += odkodirajXml(s)
        }
        else if (s.isNotBlank() && stars !in BREZ_BESEDILA) { if (zona > 0 && zonaSledena) sled.sledene = true else z.oznake.neprebrano = true }
    }
}
