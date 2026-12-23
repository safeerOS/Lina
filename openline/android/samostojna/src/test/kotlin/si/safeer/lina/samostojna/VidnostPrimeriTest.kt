package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Skupna pravila vidnosti kot tabela primerov (dokumenti/vidnost-primeri.json); isto datoteko bere tudi preizkus namiznega bralnika. */
class VidnostPrimeriTest {
    private val tabela = javaClass.getResource("/dokumenti/vidnost-primeri.json")!!.readBytes()
    private val koren = Json.parseToJsonElement(String(tabela, Charsets.UTF_8)).jsonObject
    private val prostori = koren.getValue("prostori").jsonObject.entries.joinToString("") { (k, v) -> " xmlns:$k=\"${v.jsonPrimitive.content}\"" }

    private fun zip(vnosi: List<Pair<String, ByteArray>>): ByteArray = ByteArrayOutputStream().also { o ->
        ZipOutputStream(o).use { z -> for ((ime, x) in vnosi) { z.putNextEntry(ZipEntry(ime)); z.write(x); z.closeEntry() } }
    }.toByteArray()

    /** Del, ki se zacne z glavo XML ali BOM, je zapisan v celoti; drug del brez svojega korena se ovije (NS = vse predpone iz »prostori«). */
    private fun ovij(ime: String, x: String): String {
        if (x.startsWith("<?xml") || x.startsWith('﻿')) return x
        fun koren(k: String, notri: String) = if (x.startsWith("<$k")) x else "<$k$prostori>$notri</$k>"
        return when {
            ime == "word/document.xml" -> koren("w:document", if (x.startsWith("<w:body") || x.startsWith("<w:background")) x else "<w:body>$x</w:body>")
            ime.matches(Regex("word/styles\\d*\\.xml")) -> koren("w:styles", x)
            ime == "word/settings.xml" -> koren("w:settings", x)
            ime.matches(Regex("word/header\\d*\\.xml", RegexOption.IGNORE_CASE)) -> koren("w:hdr", x)
            ime.matches(Regex("word/footer\\d*\\.xml")) -> koren("w:ftr", x)
            ime == "word/footnotes.xml" -> koren("w:footnotes", x)
            ime.startsWith("word/theme/") -> koren("a:theme", "<a:themeElements><a:clrScheme name=\"t\">$x</a:clrScheme></a:themeElements>")
            ime == "content.xml" -> koren("office:document-content", x)
            ime == "styles.xml" -> koren("office:document-styles", x)
            else -> x
        }
    }

    /** Vrsta povezave z »://« je cel Type, sicer prehodni zapis. */
    private fun rels(r: List<List<String>>) = "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
        r.joinToString("") { (id, tip, cilj) ->
            "<Relationship Id=\"$id\" Type=\"${if ("://" in tip) tip else "http://schemas.openxmlformats.org/officeDocument/2006/relationships/$tip"}\" Target=\"$cilj\"/>"
        } + "</Relationships>"

    /** Del v kodiranju primera (latin1: znak je bajt; BOM je zapisan v delu), sicer UTF-8. */
    private fun bajti(p: JsonObject, ime: String, x: String): ByteArray = when (val k = p["kodiranje"]?.jsonObject?.get(ime)?.jsonPrimitive?.content) {
        null -> x.toByteArray()
        "utf-16le" -> x.toByteArray(Charsets.UTF_16LE)
        "utf-16be" -> x.toByteArray(Charsets.UTF_16BE)
        "latin1" -> ByteArray(x.length) { i -> x[i].code.also { require(it < 256) { "$ime: znak nad 255" } }.toByte() }
        else -> error("neznano kodiranje $k")
    }

    /** Privzeti deli paketa se dodajo samo, ce jih primer nima ([Content_Types].xml, _rels/.rels, povezave glavnega dela, mimetype, manifest). */
    private fun paket(p: JsonObject): ByteArray {
        val deli = p.getValue("deli").jsonObject.entries.map { (ime, x) -> ime to bajti(p, ime, ovij(ime, x.jsonPrimitive.content)) }
        val imena = deli.map { it.first }.toSet()
        fun privzeti(vararg d: Pair<String, String>) = d.filter { it.first !in imena }.map { (i, x) -> i to x.toByteArray() }
        if (p.getValue("vrsta").jsonPrimitive.content == "odt") return zip(privzeti("mimetype" to MIME_ODT, "META-INF/manifest.xml" to "<manifest/>") + deli)
        val povezave = p["povezave"]?.jsonArray?.map { it.jsonArray.map { e -> e.jsonPrimitive.content } } ?: deli.mapNotNull { (ime, _) ->
            if (ime.startsWith("word/theme/")) return@mapNotNull listOf("theme", "theme", ime.removePrefix("word/"))
            val vrsta = Regex("word/(header|footer|footnotes|endnotes|styles|settings|comments)\\d*\\.xml").matchEntire(ime)?.groupValues?.get(1) ?: return@mapNotNull null
            listOf(ime.removePrefix("word/").removeSuffix(".xml"), vrsta, ime.removePrefix("word/"))
        }
        return zip(privzeti("[Content_Types].xml" to "<Types/>", "_rels/.rels" to rels(listOf(listOf("rId1", "officeDocument", "word/document.xml"))),
            "word/_rels/document.xml.rels" to rels(povezave)) + deli)
    }

    /**
     * Poimenovane razlike telefona od skupne tabele (nikoli tihe): id -> razlog. Samo v varno smer (usklajevalec 22. 12.): besedilo je isto
     * kot v tabeli, telefon da vse oznake tabele in se NEPREVERJENO, ki ga tabela nima (vrednost, ki jo racunalnik razresi, telefon pa ne:
     * RAZRESI_TELEFON). Preizkus pade, ce primera v tabeli ni vec, ce tabela ze ima NEPREVERJENO ali ce telefon da natanko oznake tabele.
     */
    private val izjeme: Map<String, String> = listOf(
        "lega, velikost ali oblika lika (telefon nima postavitve likov)" to
            "10-odt-nadomestno-besedilo 17-lik-senca 17-lik-temen 17-lik-votel-crno 17-odt-lik-samodejni-slog 17-odt-lik-senca " +
            "17-odt-lik-temen 17-odt-lik-votel-crno 17-odt-lik-za-besedilom 17-odt-okvir-raste 17-polje-na-strani 17-polje-raste " +
            "17-vml-na-strani 17-vml-temen 3-odt-lik 3-odt-lik-privzeto-polnilo 3-odt-okvir-polnilo 3-odt-okvir-prosojnost-100 " +
            "3-odt-okvir-prozoren 3-odt-okvir-v-belem 4-odt-polje 17-odt-lik-stalen-kratko 17-slika-visoka-sama " +
            "17-odt-sidro-vrstica 17-odt-sidro-stran 17-odt-sidro-odstavek 17-odt-sidro-vrstica-nad-crto " +
            "17-odt-sidro-okvir-v-vrstici 17-odt-okvira-zapored",
        "besedilo v liku v vrstici ali v skupini: ali pade v okvir lika, telefon ne racuna (racunalnik: postavitev)" to
            "17-lik-v-skupini 17-lik-na-platnu 17-vml-v-skupini 17-vml-visina-0-raste 17-vml-napis 3-polje-vidno 3-polje-crta " +
            "3-polje-crta-lika 3-polje-v-belem-naslovu 3-polji-v-vrstici",
        "telefon oznaci, vzrok se ni razclenjen (varna smer)" to
            "17-odt-slog-dvakrat-enak",
        "polja in vsebina ODT, ki jo racunalnik izracuna (telefon je ne)" to
            "10-odt-skrita-spremenljivka 10-ovoji 17-odt-napis-slike 17-odt-naslov-stalen 17-odt-sklic-smer " +
            "17-odt-spremenljivka-enaka 17-odt-spustni-seznam 17-odt-uporabnisko-polje-enako 17-polje-naslov " +
            "17-polje-sklic 17-polje-sklic-smer 17-polje-stevec 5-odt-pogojno-vidno 5-odt-skrito-polje 8-polje-brez-izida",
        "glave in noge po straneh (telefon nima modela strani)" to
            "5-naslovna-dolgo-besedilo 5-naslovna-ista-glava 5-odt-glava-display 5-odt-stran-podedovana",
        "tabela: sirine, robovi, visine (telefon nima pogona tabel)" to
            "10-odt-pokrita-celica 17-odt-celica-vrednost 17-odt-privzeta-celica-lastna 17-odt-stolpec-navaden " +
            "17-odt-vrsta-navadna 17-odt-zdruzena 17-vrsta-natancna 5-navpicna-zdruzitev 5-navpicna-zdruzitev-prazna",
        "postavitev odstavka: zamik, razmik, tabulatorji (telefon nima postavitve)" to
            "17-vrstica-navadna",
        "prelom strani; glave in noge po straneh (telefon nima modela strani)" to
            "5-prva-s-titlepg 5-soda-z-nastavitvijo 7-nastavitev-v-cdata 7-nastavitev-v-entiteti 7-nastavitev-v-komentarju " +
            "7-ponarejene-nastavitve 17-odt-prelom-pred",
        "glave in noge po straneh (telefon nima modela strani); stran ali odsek: velikost, robovi, stolpci (telefon nima modela strani)" to
            "3-odt-ozadje-polnilo 3-odt-ozadje-strani",
        "vezava na podatke (w:dataBinding): telefon vezanega dela ne bere" to
            "17-vezava-brez-cilja 17-vezava-enaka 17-vezava-naslov",
        "stran ali odsek: velikost, robovi, stolpci (telefon nima modela strani)" to
            "17-odt-stolpci-odseka-navadna 17-stolpci-odseka-navadna",
        "glave in noge po straneh (telefon nima modela strani); postavitev odstavka: zamik, razmik, tabulatorji (telefon nima postavitve)" to
            "5-odt-naslednja-stran",
        "tabela: sirine, robovi, visine (telefon nima pogona tabel); stran ali odsek: velikost, robovi, stolpci (telefon nima modela strani)" to
            "17-celica-navpicna-visina",
        "polja ODT iz lastnosti dokumenta (text:title, text:subject): telefon meta.xml ne bere" to
            "17-odt-naslov",
        "lega tabel, tabulatorjev in stolpcev: telefon geometrije ne racuna" to
            "17-tabulator-nedosezen 17-odt-tabulator-preglasen 17-tabulator-tabela-siroka 17-tabulator-izbrisan " +
            "17-odt-tabulator-desni-cez 17-odt-tabulator-prazen-seznam 17-vrstica-preskok-konec-navaden 17-tabela-delez-ozka-stran " +
            "17-tabela-v-celici 17-tabela-v-polju 17-tabela-gnezdena 17-odt-tabela-v-celici 17-tabela-v-celici-brez-sirine " +
            "17-tabela-v-celici-samodejna-navadna 17-stolpci-enaki-dva 3-gnezdena-tabela 17-tabela-razpon " +
            "17-tabela-brez-mreze-zdruzena 17-tabela-brez-mreze-delez-navadna 17-tabela-brez-mreze-delez-stalna " +
            "17-tabela-brez-mreze-delez-naslov",
    ).flatMap { (razlog, primeri) -> primeri.split(' ').map { it to razlog } }.toMap()

    /** Kot [izjeme] za primeriVrednosti: »id« (vse ciste vrednosti predloge) ali »id=vrednost« -> razlog (telefon da NEPREVERJENO namesto cistega izida). */
    private val izjemeVrednosti: Map<String, String> = listOf(
        "lega, velikost ali oblika lika (telefon nima postavitve likov)" to
            "vr-a-bevelt-w vr-a-blur-rad vr-a-camera-a-rot-lat vr-a-camera-zoom vr-a-glow-rad vr-a-innershdw-blurrad " +
            "vr-a-innershdw-dist vr-a-ln-w vr-a-normautofit-fontscale vr-a-outershdw-blurrad vr-a-outershdw-dist vr-a-outershdw-sx " +
            "vr-a-prstshdw-dist vr-a-reflection-blurrad vr-a-reflection-dist vr-a-reflection-sy vr-a-softedge-rad " +
            "vr-a-sp3d-contourw vr-a-sp3d-extrusionh vr-odt-draw-enhanced-geometry-draw-extrusion " +
            "vr-odt-draw-enhanced-geometry-draw-text-path vr-odt-draw-enhanced-geometry-draw-text-rotate-angle " +
            "vr-odt-draw-line-svg-x2 vr-odt-draw-text-box-fo-max-height vr-odt-draw-text-box-fo-max-width " +
            "vr-odt-style-graphic-properties-draw-shadow-offset-x vr-odt-style-graphic-properties-fo-border " +
            "vr-odt-style-graphic-properties-fo-padding-top vr-odt-style-graphic-properties-loext-glow-radius " +
            "vr-odt-style-graphic-properties-loext-softedge-radius vr-odt-style-graphic-properties-style-print-content " +
            "vr-odt-style-graphic-properties-style-rel-width vr-odt-style-graphic-properties-style-shadow " +
            "vr-odt-style-graphic-properties-svg-stroke-width vr-odt-style-graphic-properties-text-animation vr-v-path-textpathok " +
            "vr-v-rect-strokeweight vr-v-rect-style vr-v-rect-style-mso-width-percent vr-v-shape-strokeweight vr-v-shape-style " +
            "vr-v-shape-style-mso-width-percent vr-v-shapetype-strokeweight vr-v-textbox-style vr-wp-anchor-simplepos " +
            "vr-wp14-pctposhoffset vr-wp14-pctwidth vr-odt-style-graphic-properties-text-anchor-type vr-wp-extent-cy=20116800 " +
            "vr-wp-effectextent-t=10058400 vr-wp-effectextent-b=10058400",
        "tabela: sirine, robovi, visine (telefon nima pogona tabel)" to
            "vr-w-start-w-space vr-w-start-w-sz vr-w-wbefore-w-w vr-w-wafter-w-w",
        "postavitev odstavka: zamik, razmik, tabulatorji (telefon nima postavitve)" to
            "vr-w-framepr-w-hspace vr-w-framepr-w-lines vr-w-framepr-w-w vr-w-framepr-w-wrap",
        "stran ali odsek: velikost, robovi, stolpci (telefon nima modela strani)" to
            "vr-odt-style-column-fo-space-before vr-w-cols-w-num",
        "polja in vsebina ODT, ki jo racunalnik izracuna (telefon je ne)" to
            "vr-w-fldsimple-w-dirty",
        "telefon ne razresi style:list-level-properties@text:min-label-width" to
            "vr-odt-style-list-level-properties-text-min-label-distance",
    ).flatMap { (razlog, primeri) -> primeri.split(' ').map { it to razlog } }.toMap()

    /**
     * Primeri, ki jih telefon se ne zna in niso v varno smer (prenos z racunalnika po delih; odloci usklajevalec). Vsak mora se pasti: ko
     * zacne drzati, ga preizkus zahteva odstraniti s seznama. Seznam se krajsa do praznega.
     */
    private val cakajo = setOf(
        // polja DOCX: koda polja in shranjeni izid, ki ga program ne pokaze (racunalnik ju presodi s pogonom polj)
        "17-polje-stran-navodilo", "17-polje-datum-navodilo", "17-polje-preprosto",
        "17-koda-gnezdena",
        // besedilo v drugem vrstnem redu ali zapisu: zdruzene in odmaknjene celice, opomba na mestu sklica, oznaka samodejnega datuma
        "8-zdruzeni-stolpci", "8-odmaknjena-vrstica", "8-opomba-na-mestu", "10-odt-znana-polja", "17-polje-datum", "17-polje-cas",
        // vezava na podatke: program pokaze vezano vrednost, ne shranjene
        "17-vezava-drugacna", "17-vezava-naslov-drugacen",
        // pisava teme
        "8-tema-pisava-simbolov",
        // ODT: polja, pogoj, privzeti slog celice, okvir z dvema vsebinama
        "17-odt-stran-navodilo", "17-odt-pogoj-brez-predpone", "17-odt-privzeta-celica", "17-odt-okvir-dve-vsebini",
    )

    private fun sha256(b: ByteArray) = java.security.MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }

    /** Tabela primerov in tabela dovoljenega sta isti datoteki kot na racunalniku (pravilo 15, tocka 17): druga razlicica pade glasno, ne tiho. */
    @Test fun `tabeli sta isti kot na racunalniku`() {
        assertEquals(TABELA_SHA256, sha256(tabela), "vidnost-primeri.json")
        assertEquals(DOVOLJENO_SHA256, sha256(javaClass.getResource("/dokumenti/dokument-dovoljeno.json")!!.readBytes()), "dokument-dovoljeno.json")
    }

    @Test fun `vsi primeri pravil vidnosti`() {
        val primeri = koren.getValue("primeri").jsonArray
        val napake = LinkedHashMap<String, MutableList<String>>()
        val tihi = HashSet<String>()
        for (e in primeri) {
            val p = e.jsonObject
            val id = p.getValue("id").jsonPrimitive.content
            assertTrue(napake.put(id, ArrayList()) == null, "podvojen primer $id")
            val n = napake.getValue(id)
            val b = paket(p)
            val meja = p["najvecZnakov"]?.jsonPrimitive?.int ?: Int.MAX_VALUE
            val izid = runCatching {
                if (p.getValue("vrsta").jsonPrimitive.content == "odt") izvleciOdt(b, NAJVEC_BAJTOV_DOCX_XML, najvecZnakov = meja)
                else izvleciDocx(b, NAJVEC_BAJTOV_DOCX_XML, najvecZnakov = meja)
            }.getOrElse { n += "izjema $it"; continue }
            val neberljiv = izid == null
            if (p["neberljiv"]?.jsonPrimitive?.boolean == true) { if (!neberljiv) n += "pricakovan neberljiv, prebrano »${izid!!.besedilo}«"; continue }
            if (neberljiv) { n += "neberljiv"; continue }
            fun seznam(k: String) = (p[k] as? JsonArray)?.map { it.jsonPrimitive.content }.orEmpty()
            val oznake = izid!!.opozorila.map { it.name }.toSortedSet()
            if (oznake.isEmpty()) tihi += id
            val tabela = seznam("oznake").toSortedSet()
            val izjema = if (id in izjeme) tabela + "NEPREVERJENO" else null
            if (izjema != null && "NEPREVERJENO" in tabela) n += "izjema ni v varno smer: tabela ze ima NEPREVERJENO"
            seznam("vsebuje").filter { it !in izid.besedilo }.forEach { n += "manjka »$it« v »${izid.besedilo}«" }
            seznam("neVsebuje").filter { it in izid.besedilo }.forEach { n += "ne bi smelo biti »$it« v »${izid.besedilo}«" }
            val pricakovano = izjema?.toSortedSet() ?: tabela
            if (oznake != pricakovano) n += "oznake $oznake, pricakovano $pricakovano${if (izjema != null) " (izjema telefona)" else ""}"
            // meritev: vsak primer, ki ne drzi (tudi na seznamu cakajo), z oznakami telefona in tabele
            if (n.isNotEmpty()) println("PRIMER $id: telefon $oznake tabela $tabela besedilo »${izid.besedilo.take(80).replace('\n', '|')}« ${n.joinToString("; ").take(160)}")
        }
        val vse = ArrayList<String>()
        for (id in (izjeme.keys + cakajo) - napake.keys) vse += "$id: na seznamu za primer, ki ga v tabeli ni"
        for ((id, n) in napake) if (id !in cakajo) n.forEach { vse += "$id: $it" } else if (n.isEmpty()) vse += "$id: zdaj drzi, odstrani ga s seznama cakajo"
        // zamrznjen obseg (usklajevalec 22. 12.): primer, ki caka, nosi vsaj eno oznako telefona (nikoli tiho)
        for (id in cakajo) if (id in tihi) vse += "$id: caka brez oznake telefona"
        val padli = vse.map { it.substringBefore(':') }.distinct()
        println("VIDNOST-PRIMERI: zelenih ${napake.count { it.value.isEmpty() }} od ${primeri.size}, caka ${cakajo.size}, izjem ${izjeme.size}")
        assertEquals("", vse.joinToString("\n"), "${padli.size} od ${primeri.size} primerov ne drzi: $padli")
    }

    /** Preglednic (primeriTabel, xlsx) telefon ne bere: prepozna jih in nespremenjene poslje racunalniku (PriponkeDokumentTest), nicesar ne izpusti tiho. */
    @Test fun `primeri preglednic so prepoznani`() {
        val xlsx = koren.getValue("primeriTabel").jsonArray.map { it.jsonObject }.filter { it.getValue("vrsta").jsonPrimitive.content == "xlsx" }
        assertTrue(xlsx.isNotEmpty())
        val napake = xlsx.mapNotNull { p ->
            val deli = p.getValue("deli").jsonObject.entries.map { (ime, x) -> ime to bajti(p, ime, x.jsonPrimitive.content) }
            val b = zip(listOf("[Content_Types].xml" to "<Types/>".toByteArray(), "_rels/.rels" to rels(listOf(listOf("rId1", "officeDocument", "xl/workbook.xml"))).toByteArray()) + deli)
            p.getValue("id").jsonPrimitive.content.takeIf { mimeDokumentaVZipu(b) != MIME_XLSX }
        }
        assertEquals(emptyList(), napake, "ni prepoznano kot preglednica")
    }

    /**
     * Meje zaprtega sveta (tocka 17, primeriVrednosti): vsaka vrednost iz »cisto« in »pregled« je svoj dokument (zamenja @@ v delih); »Vidno«
     * je vedno prebrano, pri »cisto« ni oznake, pri »pregled« je natanko NEPREVERJENO.
     */
    @Test fun `meje vrednosti zaprtega sveta`() {
        val napake = ArrayList<String>()
        var dokumentov = 0
        val videne = HashSet<String>()
        for (e in koren.getValue("primeriVrednosti").jsonArray) {
            val p = e.jsonObject
            val id = p.getValue("id").jsonPrimitive.content
            for ((vrsta, tabela) in listOf("cisto" to emptySet(), "pregled" to setOf("NEPREVERJENO"))) for (v in p.getValue(vrsta).jsonArray.map { it.jsonPrimitive.content }) {
                dokumentov++
                val kljuc = "$id=$v"
                videne += kljuc
                videne += id
                val deli = JsonObject(p.getValue("deli").jsonObject.mapValues { JsonPrimitive(it.value.jsonPrimitive.content.replace("@@", v)) })
                val b = paket(JsonObject(p + ("deli" to deli)))
                val izid = runCatching {
                    if (p.getValue("vrsta").jsonPrimitive.content == "odt") izvleciOdt(b, NAJVEC_BAJTOV_DOCX_XML) else izvleciDocx(b, NAJVEC_BAJTOV_DOCX_XML)
                }.getOrElse { napake += "$kljuc ($vrsta): izjema $it"; continue }
                if (izid == null) { napake += "$kljuc ($vrsta): neberljiv"; continue }
                val izjema = izjemeVrednosti[kljuc] ?: izjemeVrednosti[id].takeIf { vrsta == "cisto" }
                if (izjema != null && vrsta != "cisto") napake += "$kljuc: izjema je samo za cisto vrednost"
                val pricakovano = if (izjema != null) setOf("NEPREVERJENO") else tabela
                val oznake = izid.opozorila.map { it.name }.toSet()
                if ("Vidno" !in izid.besedilo || oznake != pricakovano) napake += "$kljuc ($vrsta): oznake $oznake, pricakovano $pricakovano, besedilo »${izid.besedilo.take(60)}«"
            }
        }
        for (k in izjemeVrednosti.keys - videne) napake += "$k: izjema za vrednost, ki je v tabeli ni"
        println("VIDNOST-VREDNOSTI: dokumentov $dokumentov, napak ${napake.size}, izjem ${izjemeVrednosti.size}")
        assertEquals("", napake.joinToString("\n"), "${napake.size} od $dokumentov vrednosti ne drzi")
    }
}

/** Zgostitvi tabel na racunalniku (lina-0264-rb, 22. 12. 2026, poslal usklajevalec; koncni sporoci usklajevalec). */
private const val TABELA_SHA256 = "3166e01563ae637f74bda7716e5901c6c24e84ba87a2828c03c38d74727dad1e"
private const val DOVOLJENO_SHA256 = "ef02999953df636143173a441c35beca425adaaad51d2cd7d53abd6f3acc5bb1"
