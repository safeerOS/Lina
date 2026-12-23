package si.safeer.lina.samostojna

import java.io.ByteArrayInputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.nio.ByteOrder
import java.util.zip.ZipInputStream

/**
 * Branje DOCX in ODT na telefonu (Ultron B4), pravila kot na racunalniku (PRAVILA-VIDNOSTI-DOKUMENTOV.md, skupna tabela primerov
 * vidnost-primeri.json): vrsta po vsebini arhiva, skrito besedilo se izpusti (in to se pove), vrstica tabele ostane ena vrstica. Ta datoteka je
 * paket (ZIP, OPC, povezave) in sestava izvlecka; XML bere XmlDokumenta.kt (brez DTD in entitet, brez omrezja), vidnost VidnostDokumentov.kt,
 * besedilo DocxBralnik.kt in OdtBralnik.kt.
 */
const val MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
const val MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
const val MIME_PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
const val MIME_ODT = "application/vnd.oasis.opendocument.text"
const val MIME_ODS = "application/vnd.oasis.opendocument.spreadsheet"
private const val MIME_ODP = "application/vnd.oasis.opendocument.presentation"
/** Dokumenti, ki jih telefon zna prebrati (tudi Deli -> Lina). */
val VRSTE_BRANIH_DOKUMENTOV = listOf(MIME_DOCX, MIME_ODT)
/** Izbirnik ponudi tudi neberljive, da lastnik izve razlog (siva datoteka ga ne pove). */
val VRSTE_DOKUMENTOV = VRSTE_BRANIH_DOKUMENTOV + listOf(MIME_XLSX, MIME_PPTX, MIME_ODS, MIME_ODP)

/** Meja razpakiranih bajtov vseh prebranih delov skupaj (varovalo pred zip bombo). */
const val NAJVEC_BAJTOV_DOCX_XML = 40 * 1024 * 1024
/** Najvec vnosov v dokumentu (varovalo pred zip bombo; enako kot racunalnik). */
const val NAJVEC_VNOSOV_DOKUMENTA = 5000
/** Ob spremembi bralnika (kaj se bere ali izpusti) lokalni indeks DOCX in ODT prebere znova. */
const val RAZLICICA_BRALNIKA_DOKUMENTOV = 4

/** [razlog]: isti bralnik kot na racunalniku je dokument zavrnil (IstiBralnik.kt). */
class IzvlecekDokumenta(val besedilo: String, val opozorila: Set<OpozoriloDokumenta>, val razlog: RazlogPriponke? = null)

/** Vnos imenika: ime v arhivu (za branje) in odmik lokalne glave. */
private class Vnos(val ime: String, val odmik: Int)

/**
 * [vnosi] po imenu dela ([imeDela]). [veljaven]: imenik se konca tocno pred koncem, ki je konec datoteke, lokalne glave povejo isto kot imenik
 * in imena so enkratna; sicer se vrsta vidi, branja pa ni.
 */
private class Imenik(val vnosi: Map<String, Vnos>, val veljaven: Boolean)

private val HEKS2 = Regex("[0-9a-fA-F]{2}")

/** Odstotni zapis enega dela poti v UTF-8; null = napacen zapis. */
private fun odstotno(k: String): String? {
    if ('%' !in k) return k
    val b = java.io.ByteArrayOutputStream()
    var i = 0
    while (i < k.length) {
        if (k[i] == '%') {
            b.write((k.substring(i + 1, minOf(i + 3, k.length)).takeIf { HEKS2.matches(it) } ?: return null).toInt(16)); i += 3
        } else { val c = k.codePointAt(i); b.write(String(Character.toChars(c)).toByteArray(Charsets.UTF_8)); i += Character.charCount(c) }
    }
    return b.toString(Charsets.UTF_8.name())
}

/** Pravilo 7: ime dela za primerjavo, odstotni zapis razresen po delih poti in brez razlike velikih crk (kot OPC); null = zakodirana posevnica. */
private fun imeDela(ime: String): String? =
    ime.split('/').map { k -> odstotno(k)?.takeIf { '/' !in it && '\\' !in it } ?: return null }.joinToString("/").lowercase()

/** Imena in odmiki vnosov iz osrednjega imenika ZIP, brez razpakiranja; null, ce imenik ni berljiv (tudi ZIP64). */
private fun imenikZip(b: ByteArray): Imenik? {
    val v = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN)
    fun u16(i: Int) = v.getShort(i).toInt() and 0xffff
    val kandidati = (b.size - 22 downTo maxOf(0, b.size - 22 - 0xffff)).filter { v.getInt(it) == 0x06054b50 }
    val konec = kandidati.firstOrNull { it + 22 + u16(it + 20) == b.size } ?: kandidati.firstOrNull() ?: return null
    var veljaven = konec + 22 + u16(konec + 20) == b.size
    val vnosi = HashMap<String, Vnos>()
    val zacetek = v.getInt(konec + 16)
    var p = zacetek
    repeat(u16(konec + 10)) {
        if (p < 0 || p > b.size - 46 || v.getInt(p) != 0x02014b50) return null
        val dolzina = u16(p + 28)
        if (p + 46 + dolzina > b.size) return null
        val ime = String(b, p + 46, dolzina, Charsets.UTF_8)
        val lokalna = v.getInt(p + 42)
        // java.util.zip bere lokalno glavo, drug bralnik imenik: zastavice in metoda morata biti isti
        if (lokalna < 0 || lokalna > b.size - 30 || v.getInt(lokalna) != 0x04034b50 || u16(lokalna + 6) != u16(p + 8) || u16(lokalna + 8) != u16(p + 10)) veljaven = false
        val kljuc = imeDela(ime)
        if (kljuc == null || vnosi.putIfAbsent(kljuc, Vnos(ime, lokalna)) != null) veljaven = false
        p += 46 + dolzina + u16(p + 30) + u16(p + 32)
    }
    // N vnosov se konca na koncu imenika, ta pa tocno na zacetku konca (odmik + velikost)
    if (p != konec || zacetek.toLong() + (v.getInt(konec + 12).toLong() and 0xffffffffL) != konec.toLong()) veljaven = false
    return Imenik(vnosi, veljaven)
}

/** Mape v korenu paketa Office (M365 doda docMetadata, podpisan dokument _xmlsignatures); karkoli drugega je projekt, ne dokument. */
private val MAPE_PAKETA = setOf("_rels", "docprops", "word", "xl", "ppt", "customxml", "docmetadata", "_xmlsignatures")

/** Mime dokumenta po delih v korenu arhiva (dokument v podmapi projekta ne steje); null = navaden ZIP. */
fun mimeDokumentaVZipu(b: ByteArray): String? {
    val imenik = imenikZip(b) ?: return null
    val imena = imenik.vnosi.keys
    if ("[content_types].xml" in imena) {
        if (imena.any { it != "[content_types].xml" && it.substringBefore('/', "") !in MAPE_PAKETA }) return null
        val glavni = glavniDel(DeliDokumenta(b, imenik.vnosi, 1024 * 1024)) ?: return null
        return when (glavni.substringBefore('/')) { "word" -> MIME_DOCX; "xl" -> MIME_XLSX; "ppt" -> MIME_PPTX; else -> null }
    }
    if (!imena.containsAll(listOf("mimetype", "content.xml", "meta-inf/manifest.xml"))) return null
    return when (val m = runCatching { imenik.vnosi.getValue("mimetype").let { preberiVnos(b, it.odmik, it.ime, 200) } }.getOrNull()?.first?.trim()) {
        null -> "application/vnd.oasis.opendocument"
        else -> m
    }
}

/** Paket Office po pravilu racunalnika (prejete-datoteke.server.ts), tudi z mapo v korenu, ki je [mimeDokumentaVZipu] ne pozna (customUI). */
fun jePaketOffice(b: ByteArray): Boolean = imenikZip(b)?.vnosi?.containsKey("[content_types].xml") == true

private class Prevec : Exception()

private val KODIRANJA_UTF16 = setOf("UTF-16", "UTF-16LE", "UTF-16BE")

/**
 * Branje od odmika: ZipInputStream od zacetka bi razpakiral vse vnose pred iskanim (bomba). Bajti se stejejo ob razpakiranju in
 * besedilo se dekodira sproti (brez vmesnega polja bajtov). Vrne besedilo in stevilo razpakiranih bajtov. Kodiranje kot OPC: UTF-16 (BOM ali
 * nicelni bajt na zacetku) ali UTF-8, oboje strogo; neveljavni bajti ali drugo deklarirano kodiranje (windows-1250, UTF-7) = null, nikoli tiha
 * zamenjava znakov.
 */
private fun preberiVnos(b: ByteArray, odmik: Int, ime: String, najvec: Int): Pair<String, Int>? = ZipInputStream(ByteArrayInputStream(b, odmik, b.size - odmik)).use { zip ->
    if (zip.nextEntry?.name != ime) return null
    var bajtov = 0
    val stevec = object : java.io.FilterInputStream(zip) {
        override fun read(): Int = super.read().also { if (it >= 0 && ++bajtov > najvec) throw Prevec() }
        override fun read(m: ByteArray, od: Int, n: Int): Int = super.read(m, od, n).also { if (it > 0) { bajtov += it; if (bajtov > najvec) throw Prevec() } }
    }
    val vhod = java.io.BufferedInputStream(stevec)
    vhod.mark(2)
    val b0 = vhod.read()
    val b1 = vhod.read()
    vhod.reset()
    val utf16 = when {
        (b0 == 0xFE && b1 == 0xFF) || (b0 == 0 && b1 > 0) -> Charsets.UTF_16BE
        (b0 == 0xFF && b1 == 0xFE) || (b0 > 0 && b1 == 0) -> Charsets.UTF_16LE
        else -> null
    }
    val dekoder = (utf16 ?: Charsets.UTF_8).newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
    val sb = StringBuilder()
    val bralnik = java.io.InputStreamReader(vhod, dekoder)
    val med = CharArray(64 * 1024)
    while (true) { val n = bralnik.read(med); if (n < 0) break; sb.append(med, 0, n) }
    val x = sb.toString()
    val z = if (x.startsWith('\uFEFF')) 1 else 0
    if (x.startsWith("<?xml", z)) {
        val konec = x.indexOf("?>", z)
        if (konec < 0) return null
        val kodiranje = atribut(x.substring(z + 5, konec), "encoding")?.uppercase()
        if (kodiranje != null && kodiranje !in (if (utf16 != null) KODIRANJA_UTF16 else setOf("UTF-8"))) return null
    }
    x to bajtov
}

/** Deli enega dokumenta s skupno mejo razpakiranih bajtov; imena so imena delov ([imeDela]). */
private class DeliDokumenta(private val b: ByteArray, private val imenik: Map<String, Vnos>, private var ostane: Int) {
    fun ima(ime: String) = ime in imenik

    /** null: manjka, poskodovan, prevelik ali ima predpone brez ene same deklaracije (kot racunalnik). */
    fun xml(ime: String): String? {
        val vnos = imenik[ime] ?: return null
        val (x, n) = runCatching { preberiVnos(b, vnos.odmik, vnos.ime, ostane) }.getOrNull() ?: return null
        ostane -= n
        return x.takeUnless { predponaBrezDeklaracije(it) }
    }

    /** Povezave dela [del] (id -> zadnji del tipa, ciljni del); prazno, ce jih ni; null, ce so neberljive. */
    fun povezave(del: String): Map<String, Pair<String, String>>? {
        val mapa = del.substringBeforeLast('/', "").let { if (it.isEmpty()) "" else "$it/" }
        val ime = "${mapa}_rels/${del.substringAfterLast('/')}.rels"
        if (!ima(ime)) return emptyMap()
        val xml = xml(ime) ?: return null
        val izid = LinkedHashMap<String, Pair<String, String>>()
        var napaka = false
        val ok = try {
            prehodiXml(xml, { o, _ ->
                if ((o.ime != "Relationship" && o.ime != "rel:Relationship") || o.zapira || o.a("TargetMode") == "External") return@prehodiXml
                val cilj = razresiPot(mapa, o.a("Target") ?: "")
                val id = o.a("Id")
                // vrsta po celem URI: »http://drugo/settings« Word in LibreOffice ne bereta
                if (cilj == null || id == null || izid.put(id, VRSTE_POVEZAV[o.a("Type")].orEmpty() to cilj) != null) napaka = true
            }, { _, _ -> })
        } catch (_: Poskodovan) {
            false
        }
        return izid.takeIf { ok && !napaka }
    }
}

/** Ime dela iz cilja povezave (relativno na mapo vira ali absolutno od korena paketa, [imeDela]); null, ce gre nad koren. */
private fun razresiPot(mapa: String, cilj: String): String? {
    val deli = ArrayList<String>()
    for (k0 in (if (cilj.startsWith("/")) cilj.drop(1) else mapa + cilj).split('/')) when (val k = odstotno(k0)?.takeIf { '/' !in it && '\\' !in it } ?: return null) {
        "", "." -> Unit
        ".." -> if (deli.isEmpty()) return null else deli.removeAt(deli.lastIndex)
        else -> deli += k
    }
    return deli.joinToString("/").lowercase().ifEmpty { null }
}

/** Glavni del iz _rels/.rels (officeDocument): natanko en, ki obstaja; ime datoteke ni dokaz (Word ga ne isce po imenu). */
private fun glavniDel(deli: DeliDokumenta): String? {
    val glavni = deli.povezave("")?.values?.filter { it.first == "officeDocument" }?.map { it.second } ?: return null
    return glavni.singleOrNull()?.takeIf { deli.ima(it) }
}

private fun deli(b: ByteArray, najvec: Int) = imenikZip(b)?.takeIf { it.veljaven && it.vnosi.size <= NAJVEC_VNOSOV_DOKUMENTA }?.let { DeliDokumenta(b, it.vnosi, najvec) }

/** Telo DOCX brez glav, nog in opomb (lokalno iskanje); null, ce datoteka ni DOCX ali je razpakirana vsebina prevelika. */
fun besediloDocx(b: ByteArray, najvec: Int = NAJVEC_BAJTOV_DOCX_XML): String? = izvleciDocx(b, najvec, samoTelo = true)?.besedilo

/** Telo ODT brez glav in nog (lokalno iskanje). */
fun besediloOdt(b: ByteArray, najvec: Int = NAJVEC_BAJTOV_DOCX_XML): String? = izvleciOdt(b, najvec, samoTelo = true)?.besedilo

/** Deli, ki jih glavni del bere po povezavah; povezava na manjkajoc del je neskladje. */
private val BRANI_DELI_DOCX = setOf("header", "footer", "footnotes", "endnotes", "styles", "comments", "settings", "theme", "numbering", "fontTable")

/** Zaprt seznam vrst povezav, ki jih bralnik bere: cel URI (prehodni in strogi zapis) -> vrsta; druge povezave nimajo vrste in se ne berejo. */
private val VRSTE_POVEZAV = (BRANI_DELI_DOCX + "officeDocument").flatMap { v ->
    listOf("http://schemas.openxmlformats.org/officeDocument/2006/relationships/$v", "http://purl.oclc.org/ooxml/officeDocument/relationships/$v").map { it to v }
}.toMap()

/** Nastavitve, ki jih bralnik bere. */
private val BRANE_NASTAVITVE = setOf("w:displayBackgroundShape", "w:evenAndOddHeaders", "w:clrSchemeMapping")

/** Nastavitve in ali ima del element zunaj zaprtega sveta (tudi dvojnik: Word ne pove, katerega vzame; tocka 17). */
private class NastavitveDocx(val brane: Map<String, Oznaka>, val neznano: Boolean)

/**
 * [BRANE_NASTAVITVE] kot neposredni otroci korena w:settings (komentar, CDATA ali globlji element ne steje; velja zadnja kot na racunalniku);
 * null = del ni pravilen XML ali koren ni w:settings.
 */
private fun nastavitveDocx(xml: String?, svet: Svet): NastavitveDocx? {
    val izid = HashMap<String, Oznaka>()
    if (xml.isNullOrEmpty()) return NastavitveDocx(izid, false)
    var koren: String? = null
    var neznano = false
    val neznan = svet.presojevalec()
    val celo = prehodiXml(xml, { o, sklad ->
        if (o.zapira) return@prehodiXml
        if (neznan(o, sklad) != Presoja.ZNANA) neznano = true
        if (sklad.isEmpty()) koren = o.ime else if (sklad.size == 1 && o.ime in BRANE_NASTAVITVE) izid[o.ime] = o
    }, { _, _ -> })
    return NastavitveDocx(izid, neznano).takeIf { celo && koren == "w:settings" }
}

/** word/fontTable.xml: vdelana pisava ima lahko zamenjane znake, nadomestna pisava simbolov pokaze simbole namesto crk (kot racunalnik). */
private fun pisaveDocx(xml: String, svet: Svet): Boolean {
    var neznano = false
    var ime = ""
    val neznan = svet.presojevalec()
    prehodiXml(xml, { o, sklad ->
        if (o.zapira) return@prehodiXml
        if (o.ime == "w:font") ime = (o.a("w:name") ?: "").lowercase()
        if (neznan(o, sklad) != Presoja.ZNANA || (o.ime == "w:altName" && (o.a("w:val") ?: "").split(',').any { jeSimbolna(it.trim().lowercase()) && !jeSimbolna(ime) })) neznano = true
    }, { _, _ -> })
    return neznano
}

/** Komentar z vsebino (neprazno besedilo, tudi v CDATA, ali znak w:sym) kjer koli v delu komentarjev; prazen del ni oznaka; null = ni pravilen XML. */
private fun imaKomentar(xml: String): Boolean? {
    var ima = false
    val celo = prehodiXml(xml, { o, _ -> if (o.ime == "w:sym") ima = true }, { s, _ -> if (odkodirajXml(s).isNotBlank()) ima = true })
    return ima.takeIf { celo }
}

/** Oznake iz sledi bralnika (pravilo 13: NEPREVERJENO za pravilo 4, PREGLED za komentarje in sledene spremembe). */
private fun oznake(skrito: Boolean, pregled: Boolean, neprebrano: Boolean, sledene: Boolean) = buildSet {
    if (skrito) add(OpozoriloDokumenta.SKRITO)
    if (pregled) add(OpozoriloDokumenta.NEPREVERJENO)
    if (neprebrano) add(OpozoriloDokumenta.NEPREBRANO)
    if (sledene) add(OpozoriloDokumenta.PREGLED)
}

/**
 * DOCX kot ga pokaze Word (DocxBralnik.kt): telo, za lastnikov dokument ([samoTelo] = false) se glave in noge, ki jih odseki uporabljajo, in
 * opombe. null = ni DOCX, neberljiv (pravilo 7) ali prevelik.
 */
fun izvleciDocx(b: ByteArray, najvec: Int, samoTelo: Boolean = false, najvecZnakov: Int = Int.MAX_VALUE): IzvlecekDokumenta? = try {
    docx(b, najvec, samoTelo, najvecZnakov)
} catch (_: Poskodovan) {
    null
}

private fun docx(b: ByteArray, najvec: Int, samoTelo: Boolean, najvecZnakov: Int): IzvlecekDokumenta? {
    val deli = deli(b, najvec) ?: return null
    val glavni = glavniDel(deli)?.takeIf { it.startsWith("word/") } ?: return null
    val povezave = deli.povezave(glavni) ?: return null
    if (povezave.values.any { (tip, cilj) -> tip in BRANI_DELI_DOCX && !deli.ima(cilj) }) return null
    fun del(tip: String) = povezave.values.filter { it.first == tip }.map { it.second }.distinct()
    // dva sloga, nastavitvi, temi ali stevilcenji: Word ne pove, katerega vzame (pravilo 7)
    if (listOf("styles", "settings", "theme", "numbering").any { del(it).size > 1 }) return null
    val xml = deli.xml(glavni) ?: return null
    // koren glavnega dela mora biti w:document v prostoru Word (pravilo 7): tuj prostor = neberljivo, ne tiho prazno; koren v komentarju ne velja
    if (korenXml(xml) != "w:document") return null
    // zaprti svet (tocka 17): en na dokument, presojevalec en na prehod
    val svet = Svet("docx")
    val nast = nastavitveDocx(del("settings").singleOrNull()?.let { deli.xml(it) ?: return null }, svet) ?: return null
    val nastavitve = nast.brane
    fun vklop(ime: String) = nastavitve[ime]?.let { vklopljeno(it.notr) } == true
    val sled = SledDocx().apply { prikaziOzadje = vklop("w:displayBackgroundShape"); sodeStrani = vklop("w:evenAndOddHeaders") }
    // barve teme pred slogi: slogi in teki jih razresijo ob branju (pravilo 2)
    val tema = preberiTemo(del("theme").singleOrNull()?.let { deli.xml(it) ?: return null }, nastavitve["w:clrSchemeMapping"], svet.presojevalec()) ?: return null
    val lastnosti = LastnostiDocx(tema, svet)
    val slogi = lastnosti.slogiDocx(del("styles").singleOrNull()?.let { deli.xml(it) ?: return null } ?: "", sled)
    val stevilcenje = del("numbering").singleOrNull()?.let { lastnosti.stevilcenjeDocx(deli.xml(it) ?: return null, sled) }
    val pisave = del("fontTable").singleOrNull()?.let { deli.xml(it) ?: return null }
    // element zunaj tabele dovoljenega, ki velja za cel dokument (tocka 17)
    val neznano = nast.neznano || "neznano" in tema || slogi.neznano || stevilcenje?.neznano == true || (pisave != null && pisaveDocx(pisave, svet))
    var poln = false
    fun beri(vsebina: String, znakov: Int, sl: SledDocx = sled): String {
        val t = TeloDocx(vsebina, znakov, slogi, lastnosti, stevilcenje, sl)
        return t.beri().also { if (t.poln && sl === sled) poln = true }
    }
    // telo brez praznih vrstic na koncu, oznake delov sledijo v novi vrstici
    val sb = StringBuilder(beri(xml, najvecZnakov).trim())
    val samoSlika = sb.isBlank() && sled.slika
    if (!samoTelo && !poln) {
        // lastnikov dokument: glave in noge, ki jih odseki uporabljajo (stevilka racuna je pogosto v glavi), in opombe z vidnim sklicem
        val glave = LinkedHashMap<String, String>()
        val neuporabljene = LinkedHashSet<String>()
        for ((id, g) in sled.glave) {
            val p = povezave[id]
            if (p == null || p.first != g.tip || !deli.ima(p.second)) return null
            // glava »first« samo z w:titlePg v odseku, »even« samo z w:evenAndOddHeaders v settings (pravilo 5)
            if (g.vidna) glave[p.second] = if (g.tip == "header") "glava" else "noga" else neuporabljene += p.second
        }
        val prikazane = HashSet<String>()
        val deliZOznako = listOf("glava" to glave.filterValues { it == "glava" }.keys.toList(), "noga" to glave.filterValues { it == "noga" }.keys.toList(),
            "opombe pod črto" to del("footnotes"), "končne opombe" to del("endnotes"))
        for ((oznaka, imena) in deliZOznako) {
            if (oznaka == "opombe pod črto") sled.vOpombah = true
            // enaka glava prve, sode in lihe strani se zapise enkrat
            val besedila = LinkedHashSet<String>()
            for (ime in imena) {
                if (poln) break
                val t = beri(deli.xml(ime) ?: return null, maxOf(0, najvecZnakov - sb.length - besedila.sumOf { it.length + oznaka.length + 4 })).trim()
                prikazane += t
                if (t.isNotEmpty()) besedila += t
            }
            for (t in besedila) sb.append("\n[$oznaka]\n").append(t)
        }
        // neuporabljena glava se ne izrise: z drugim besedilom je oznacena kot skrito (LibreOffice in Word shranita tudi enake kopije za sode strani)
        for (ime in neuporabljene) {
            if (ime in glave || poln) continue
            val poskus = sled.poskus()
            val glava = beri(deli.xml(ime) ?: return null, najvecZnakov, poskus).trim()
            if (if (glava.isNotEmpty()) glava !in prikazane else poskus.skrito || poskus.neprebrano) sled.skrito = true
        }
        // komentarji so v Wordu vidni ob robu, bralnik jih ne bere (pravilo 10: nikoli tiho)
        for (ime in del("comments")) if (imaKomentar(deli.xml(ime) ?: return null) ?: return null) sled.sledene = true
    }
    // del, ki ni pravilen XML, Word zavrne: preostanka ne izpusti tiho
    if (sled.necelo) return null
    // telo samo s sliko (kot samoSlika racunalnika): brez vsega besedila je sken (neberljiv, potreben OCR); z besedilom glave ni vse, kar lastnik vidi
    if (samoSlika && !sled.skrito && !sled.neprebrano) { if (sb.isBlank()) return null; sled.neprebrano = true }
    // strani, zamiki in tabele zunaj odnosa neskodljivih obmocij (tocka 3): telefon postavitve ne pozna
    if ((neznano || svet.geometrija.vDvomu()) && sb.isNotBlank()) sled.pregled = true
    return izvlecek(sb, najvecZnakov, poln, oznake(sled.skrito, sled.pregled, sled.neprebrano, sled.sledene))
}

/**
 * Koncno besedilo najvec [najvecZnakov] znakov (tudi z oznakami delov) brez nevidnih znakov (pravilo 6), odrezano na celi vrstici (pravilo 9);
 * daljse se pove (DELNO). Ali je odrezano, pove zbiralnik ([poln]) ali dolzina, ne izid ciscenja.
 */
private fun izvlecek(sb: StringBuilder, najvecZnakov: Int, poln: Boolean, oznake: Set<OpozoriloDokumenta>): IzvlecekDokumenta {
    val opozorila = oznake.toMutableSet()
    var s = brezNevidnih(sb.toString(), opozorila)
    if (poln || sb.length > najvecZnakov || s.length > najvecZnakov) {
        opozorila += OpozoriloDokumenta.DELNO
        s = s.substring(0, rezNaVrstici(s, minOf(najvecZnakov, s.length)))
    }
    return IzvlecekDokumenta(s.trim(), opozorila)
}

/**
 * ODT kot ga pokaze LibreOffice (OdtBralnik.kt): telo, za lastnikov dokument se glave in noge glavnih strani, ki jih dokument uporablja,
 * z naslednicami. null = neberljiv ali prevelik.
 */
fun izvleciOdt(b: ByteArray, najvec: Int, samoTelo: Boolean = false, najvecZnakov: Int = Int.MAX_VALUE): IzvlecekDokumenta? = try {
    odt(b, najvec, samoTelo, najvecZnakov)
} catch (_: Poskodovan) {
    null
}

private fun odt(b: ByteArray, najvec: Int, samoTelo: Boolean, najvecZnakov: Int): IzvlecekDokumenta? {
    val deli = deli(b, najvec) ?: return null
    val slogXml = if (deli.ima("styles.xml")) deli.xml("styles.xml") ?: return null else ""
    val vsebina = deli.xml("content.xml") ?: return null
    val sled = SledOdt()
    val slogi = slogiOdt(slogXml, vsebina, sled)
    if (slogi.neznano) sled.pregled = true // element zunaj tabele dovoljenega, ki velja za cel dokument (tocka 17)
    val telo = TeloOdt(vsebina, najvecZnakov, slogi, sled)
    val sb = StringBuilder(telo.beri().trim())
    val samoSlika = sb.isBlank() && sled.slika
    var poln = telo.poln
    if (!samoTelo && !poln && slogXml.isNotEmpty()) {
        // naslednice glavnih strani: na katero stran pade besedilo, ni znano
        val vrsta = ArrayDeque(sled.uporabljene)
        while (vrsta.isNotEmpty()) slogi.strani[vrsta.removeFirst()]?.naslednja?.let { if (sled.uporabljene.add(it)) vrsta.addLast(it) }
        for ((oznaka, vrstaDela) in listOf("glava" to "header", "noga" to "footer")) {
            if (poln) break
            val t = TeloOdt(slogXml, maxOf(0, najvecZnakov - sb.length), slogi, sled, sled.uporabljene.toSet(), vrstaDela)
            val dodatek = t.beri().trim()
            if (t.poln) poln = true
            if (dodatek.isNotEmpty()) sb.append("\n[$oznaka]\n").append(dodatek)
        }
    }
    if (sled.necelo) return null
    if (samoSlika && !sled.skrito && !sled.neprebrano) { if (sb.isBlank()) return null; sled.neprebrano = true }
    if (slogi.svet.geometrija.vDvomu() && sb.isNotBlank()) sled.pregled = true
    return izvlecek(sb, najvecZnakov, poln, oznake(sled.skrito, sled.pregled, sled.neprebrano, sled.sledene))
}
