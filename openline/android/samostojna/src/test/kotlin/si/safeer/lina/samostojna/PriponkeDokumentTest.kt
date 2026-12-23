package si.safeer.lina.samostojna

import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.concurrent.thread
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Ultron B4: DOCX na telefonu ni ZIP projekta. Vrsto pove vsebina arhiva, ne ime datoteke. */
class PriponkeDokumentTest {
    private fun zip(vararg vnosi: Pair<String, ByteArray>): ByteArray = ByteArrayOutputStream().also { o ->
        ZipOutputStream(o).use { z -> for ((ime, b) in vnosi) { z.putNextEntry(ZipEntry(ime)); z.write(b); z.closeEntry() } }
    }.toByteArray()

    private val tipi = "[Content_Types].xml" to "<Types/>".toByteArray()
    private fun rel(vararg r: Triple<String, String, String>) = ("<?xml version=\"1.0\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
        r.joinToString("") { (id, tip, cilj) -> "<Relationship Id=\"$id\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/$tip\" Target=\"$cilj\"/>" } +
        "</Relationships>").toByteArray()

    /** Paket Office kot ga pise Word: [Content_Types].xml, _rels/.rels na glavni del in povezave glavnega dela na glave, noge, opombe, sloge. */
    private fun docx(vararg deli: Pair<String, ByteArray>): ByteArray {
        val imena = deli.map { it.first }
        val glavni = imena.firstOrNull { Regex("word/document\\d*\\.xml|xl/workbook\\.xml|ppt/presentation\\.xml").matches(it) }
        val dodatno = mutableListOf(tipi)
        if (glavni != null && "_rels/.rels" !in imena) dodatno += "_rels/.rels" to rel(Triple("rId1", "officeDocument", glavni))
        val relsGlavnega = "word/_rels/${glavni?.substringAfter("word/")}.rels"
        if (glavni != null && glavni.startsWith("word/") && relsGlavnega !in imena) dodatno += relsGlavnega to rel(*imena.mapNotNull { ime ->
            val tip = Regex("word/(header|footer|footnotes|endnotes|styles|comments|numbering)\\d*\\.xml").matchEntire(ime)?.groupValues?.get(1) ?: return@mapNotNull null
            Triple(ime.substringAfter("word/").substringBefore(".xml"), tip, ime.substringAfter("word/"))
        }.toTypedArray())
        return zip(*(dodatno + deli).toTypedArray())
    }
    /** Sklici glav in nog odseka; vsak ima w:type kot pri Wordu (dva sklica iste vrste sta ponovitev v zaprtem svetu): po vrsti default, even, first. */
    private fun sekcija(vararg id: String): String {
        val vrste = HashMap<String, Int>()
        return "<w:sectPr>" + id.joinToString("") { val tip = if (it.startsWith("header")) "header" else "footer"
            "<w:${tip}Reference w:type=\"${listOf("default", "even", "first")[vrste.merge(tip, 1, Int::plus)!! - 1]}\" r:id=\"$it\"/>" } + "</w:sectPr>"
    }
    private fun celica(s: String) = "<w:tc><w:p><w:r><w:t>$s</w:t></w:r></w:p></w:tc>"
    /** Deklaracije korena, kot jih zapise Word: element s predpono brez deklaracije Word ne odpre (bralnik ga zavrne kot racunalnik). */
    private val imenskiProstori = " xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\"" +
        " xmlns:wps=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\" xmlns:w14=\"http://schemas.microsoft.com/office/word/2010/wordml\"" +
        " xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"" +
        " xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"" +
        " xmlns:v=\"urn:schemas-microsoft-com:vml\" xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\""
    private fun dokument(telo: String, prostori: String = imenskiProstori) = "word/document.xml" to "<w:document$prostori><w:body>$telo</w:body></w:document>".toByteArray()
    private val cenik = dokument("<w:p><w:r><w:t>Ponudba čšž</w:t></w:r></w:p><w:tbl><w:tr>${celica("Vrata")}${celica("1.234,56 EUR")}</w:tr></w:tbl>")
    private val ponudba = docx(cenik)
    private fun pripravi(ime: String?, b: ByteArray) = pripraviPriponko(ime, b, Ponudnik.GROK)
    private fun zavrnjen(b: ByteArray, ime: String = "a.zip") = assertIs<PripravljenaPriponka.Napaka>(pripravi(ime, b)).razlog

    @Test fun `docx gre v besedilo po vsebini, stevilke v tabeli ostanejo`() {
        for (ime in listOf("ponudba.docx", "projekt.zip", null)) {
            val p = assertIs<PripravljenaPriponka.Besedilna>(pripravi(ime, ponudba), "$ime")
            assertTrue("Ponudba čšž" in p.besedilo && "1.234,56 EUR" in p.besedilo, p.besedilo)
        }
        // SharePoint glavni del vcasih poimenuje document2.xml
        assertIs<PripravljenaPriponka.Besedilna>(pripravi("b.docx", docx("word/document2.xml" to cenik.second)))
        val dolg = assertIs<PripravljenaPriponka.Besedilna>(pripravi("d.docx", docx(dokument("<w:p><w:r><w:t>${"beseda ".repeat(20_000)}</w:t></w:r></w:p>"))))
        assertTrue("začetek" in dolg.besedilo && OpozoriloDokumenta.DELNO in dolg.opozorila, "skrajsanje se pove")
    }

    @Test fun `zip projekta z docx ostane arhiv v istih bajtih, tudi nad 20 MB`() {
        val projekt = zip("src/main.kt" to "fun main() {}".toByteArray(), "predloga/[Content_Types].xml" to tipi.second, "predloga/word/document.xml" to cenik.second,
            "predloga/xl/workbook.xml" to ByteArray(9), "viri.bin" to Random(1).nextBytes(20 * 1024 * 1024), "docs/ponudba.docx" to ponudba)
        assertTrue(projekt.size > 20 * 1024 * 1024)
        val p = assertIs<PripravljenaPriponka.Binarna>(pripravi("projekt.docx", projekt)).priponka
        assertEquals(VrstaPriponke.ARHIV, p.vrsta); assertTrue(p.bajti() === projekt)
        // brez [Content_Types].xml v korenu ni dokument Office; EPUB ni OpenDocument
        assertIs<PripravljenaPriponka.Binarna>(pripravi("a.docx", zip(cenik)))
        assertIs<PripravljenaPriponka.Binarna>(pripravi("k.epub", zip("mimetype" to "application/epub+zip".toByteArray(), "OEBPS/content.xml" to ByteArray(3))))
    }

    /** Deklaracije korena ODF, kot jih zapise LibreOffice (del s predponami brez ene same deklaracije je neberljiv, kot na racunalniku). */
    private val odfProstori = listOf("office office", "text text", "style style", "table table", "draw drawing", "fo xsl-fo-compatible", "svg svg-compatible")
        .joinToString("") { val (p, u) = it.split(" "); " xmlns:$p=\"urn:oasis:names:tc:opendocument:xmlns:$u:1.0\"" } +
        " xmlns:xlink=\"http://www.w3.org/1999/xlink\" xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\""
    private fun odf(vrsta: String, telo: String = "", slogi: String? = null) = zip(*listOfNotNull("mimetype" to "application/vnd.oasis.opendocument.$vrsta".toByteArray(),
        "content.xml" to "<office:document-content$odfProstori>$telo</office:document-content>".toByteArray(), "META-INF/manifest.xml" to ByteArray(9),
        slogi?.let { "styles.xml" to "<office:document-styles$odfProstori>$it</office:document-styles>".toByteArray() }).toTypedArray())

    @Test fun `predstavitev in ODS dobita posteno zavrnitev, XLSX gre na racunalnik`() {
        val list = docx("xl/workbook.xml" to ByteArray(9), "xl/worksheets/sheet1.xml" to "<c><v>48</v></c>".toByteArray())
        assertEquals(RazlogPriponke.PREGLEDNICA, zavrnjen(odf("spreadsheet")))
        // XLSX gre na racunalnik nespremenjen, z imenom, po katerem mu racunalnik vrne pravo koncnico
        for ((ime, pricakovano) in listOf("Cenik.XLSX" to "Cenik.XLSX.zip", "izvoz" to "izvoz.xlsx.zip", "a.zip" to "a.zip.xlsx.zip")) {
            val p = assertIs<PripravljenaPriponka.Binarna>(pripravi(ime, list)).priponka
            assertEquals(pricakovano, p.ime); assertEquals(VrstaPriponke.ARHIV, p.vrsta); assertTrue(p.bajti() === list && racunalnikSprejme(p))
        }
        fun poslana(ime: String, b: ByteArray) = assertIs<PripravljenaPriponka.Binarna>(pripravi(ime, b)).priponka
        fun naloga(ime: String, b: ByteArray) = nalogaZaZip(besediloZPriponkami("Koliko je skupaj?", listOf(pripravi(ime, b))))
        // racunalnik od imena ohrani 60 znakov (prejete-datoteke.test.ts): koncnica mora ostati
        assertEquals("a".repeat(55) + ".xlsx.zip", poslana("a".repeat(90) + ".xlsx", list).ime)
        // racunalnik (varnoIme) obdrzi samo latinicne crke in stevilke: od »Отчёт.xlsx.zip« bi ostal »xlsx.zip«, navaden ZIP
        for (ime in listOf("Отчёт.xlsx", "报告.xlsx", "Ωμέγα.xlsx", ".xlsx", "-_.XLSX")) assertEquals("preglednica.xlsx.zip", poslana(ime, list).ime.lowercase(), ime)
        for (ime in listOf("Отчёт 2026.xlsx", "Čšž.xlsx", "é.xlsx")) assertEquals("$ime.zip", poslana(ime, list).ime)
        // mapa v korenu, ki je bralnik dokumentov ne pozna: racunalnik jo vidi kot preglednico, zato tudi telefon
        val customUi = docx("xl/workbook.xml" to ByteArray(9), "customUI/customUI.xml" to ByteArray(9))
        assertEquals("Cenik.xlsx.zip", poslana("Cenik.xlsx", customUi).ime); assertEquals("projekt.zip", poslana("projekt.zip", customUi).ime)
        assertTrue("izracunaj_tabelo" in naloga("Cenik.xlsx", customUi) && "odpri_zunanjo_kodo" !in naloga("Cenik.xlsx", list))
        // preimenovan ZIP in macOS »Stisni« (preglednica v zipu): navodilo za zip, ne za preglednico
        for ((ime, b) in listOf("projekt.xlsx" to zip("src/Main.kt" to ByteArray(3)), "projekt.XLSX.zip" to zip("cenik.xlsx" to list))) {
            assertEquals("projekt.zip", poslana(ime, b).ime)
            assertTrue("odpri_zunanjo_kodo" in naloga(ime, b) && "izracunaj_tabelo" !in naloga(ime, b), naloga(ime, b))
        }
        assertEquals(RazlogPriponke.PREVELIKA, zavrnjen(docx("xl/workbook.xml" to ByteArray(9), "xl/media/a.bin" to Random(1).nextBytes(16 * 1024 * 1024)), "velik.xlsx"))
        for (b in listOf(docx("ppt/presentation.xml" to ByteArray(9)), odf("presentation"), odf("graphics"))) assertEquals(RazlogPriponke.NEPODPRT_DOKUMENT, zavrnjen(b))
        assertEquals(RazlogPriponke.PRAZEN_DOKUMENT, zavrnjen(odf("text")))
        // predstavitev v podmapi projekta ne spremeni arhiva
        assertIs<PripravljenaPriponka.Binarna>(pripravi("p.zip", docx("x/ppt/presentation.xml" to ByteArray(9))))
    }

    private fun vzorec(ime: String) = javaClass.getResource("/dokumenti/$ime")!!.readBytes()
    private fun prebran(b: ByteArray) = assertIs<PripravljenaPriponka.Besedilna>(pripravi("a.bin", b))
    private fun tek(oblika: String, besedilo: String) = "<w:r><w:rPr>$oblika</w:rPr><w:t>$besedilo</w:t></w:r>"

    @Test fun `pravi datoteki LibreOffice DOCX in ODT data isto vsebino`() {
        for (f in listOf("vzorec.docx", "vzorec.odt")) {
            val p = prebran(vzorec(f)); val t = p.besedilo
            for (x in listOf("Vrata |  | 1.234,56 EUR\n", "Okno | belo | 99,00 EUR\n", "[glava]\nRacun 2026-17", "[noga]\nIBAN na zahtevo", "Velja 30 dni", "naCrnem", "Konec"))
                assertTrue(x in t, "$f: $x\n$t")
            assertFalse("SKRITO" in t, "$f\n$t")
            assertEquals(setOf(OpozoriloDokumenta.SKRITO), p.opozorila, f)
            assertTrue("izpuščen" in t, "tudi model izve za izpust")
        }
        assertTrue("[opombe pod črto]\nVelja 30 dni" in prebran(vzorec("vzorec.docx")).besedilo)
        assertTrue("Ponudba čšž [opomba: Velja 30 dni] za vrata." in prebran(vzorec("vzorec.odt")).besedilo)
    }

    @Test fun `skrito besedilo DOCX se izpusti in pove, vidno belo ostane`() {
        for (o in listOf("<w:vanish/>", "<w:vanish w:val='true'/>", "<w:specVanish/>", "<w:color w:val=\"FFFFFF\"/>", "<w:sz w:val=\"1\"/>", "<w:sz w:val=\"2\"/>",
            "<w:color w:val=\"00FF00\"/><w:shd w:fill=\"00ff00\"/>")) {
            val p = prebran(docx(dokument("<w:p>${tek(o, "SKRITO 7777")}${tek("", "vidno")}</w:p>")))
            assertTrue("7777" !in p.besedilo && "vidno" in p.besedilo, "$o ${p.besedilo}"); assertEquals(setOf(OpozoriloDokumenta.SKRITO), p.opozorila, o)
        }
        // »white« ni barva Worda (ST_HexColor): vidnosti ni mogoce preveriti, besedilo ostane in lastnik izve
        val ime = prebran(docx(dokument("<w:p>${tek("<w:color w:val=\"white\"/>", "DVOM 7777")}</w:p>")))
        assertTrue("DVOM 7777" in ime.besedilo, ime.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), ime.opozorila)
        val bel = tek("<w:color w:val=\"FFFFFF\"/>", "VIDNO 48")
        for (d in listOf("<w:p>${tek("<w:vanish w:val=\"0\"/>", "VIDNO 48")}</w:p>", "<w:p>${tek("<w:sz w:val=\"16\"/>", "VIDNO 48")}</w:p>",
            "<w:p>${tek("<w:webHidden/>", "VIDNO 48")}</w:p>", // stevilke strani v Wordovem kazalu
           
            "<w:tbl><w:tr><w:tc><w:tcPr><w:shd w:val=\"clear\" w:fill=\"1F3864\"/></w:tcPr><w:p>$bel</w:p></w:tc></w:tr></w:tbl>", "<w:p><w:pPr><w:shd w:fill=\"000000\"/></w:pPr>$bel</w:p>",
            "<w:p>${tek("<w:color w:val=\"FFFFFF\"/><w:highlight w:val=\"black\"/>", "VIDNO 48")}</w:p>",
            // lastnosti znaka konca odstavka in stare lastnosti (sledenje sprememb) teka ne skrijejo
            "<w:p><w:pPr><w:rPr><w:vanish/></w:rPr></w:pPr>${tek("", "VIDNO 48")}</w:p>", "<w:p>${tek("<w:rPrChange><w:rPr><w:vanish/></w:rPr></w:rPrChange>", "VIDNO 48")}</w:p>")) {
            val p = prebran(docx(dokument(d))); assertTrue("VIDNO 48" in p.besedilo, d); assertFalse(OpozoriloDokumenta.SKRITO in p.opozorila, d)
        }
        // stara lastnost (sledena sprememba oblike) ne velja in ni oznaka (skupna tabela: 2-sledena-barva)
        assertEquals(emptySet(), prebran(docx(dokument("<w:p>${tek("<w:rPrChange><w:rPr><w:vanish/></w:rPr></w:rPrChange>", "VIDNO 48")}</w:p>"))).opozorila)
        // lastnosti konca odstavka v polju z besedilom ne veljajo za tek, ki polje nosi
        val okvir = besedilo(telo("<w:p><w:r><w:t>Zunaj</w:t><w:drawing><w:txbxContent><w:p><w:pPr><w:rPr><w:vanish/></w:rPr></w:pPr><w:r><w:t>Notri</w:t></w:r></w:p></w:txbxContent></w:drawing><w:t>Konec</w:t></w:r></w:p>"))
        assertTrue("Zunaj" in okvir && "Notri" in okvir && "Konec" in okvir, okvir)
        // ozadje ene celice ne velja za naslednjo
        val druga = prebran(docx(dokument("<w:tbl><w:tr><w:tc><w:tcPr><w:shd w:fill=\"000000\"/></w:tcPr><w:p>$bel</w:p></w:tc><w:tc><w:p>${tek("<w:color w:val=\"FFFFFF\"/>", "SKRITO")}</w:p></w:tc></w:tr></w:tbl>")))
        assertTrue("VIDNO 48" in druga.besedilo && "SKRITO" !in druga.besedilo, druga.besedilo)
    }

    /** Samozaprt lik VML s polnilom pred besedilom je NEPREVERJENO (telefon lege ne racuna); za besedilom (z-index < 0) ali brez polnila ni oznaka. */
    @Test fun `lik VML pred besedilom je NEPREVERJENO, za besedilom ni oznaka`() {
        fun lik(slog: String, polnilo: String = "fillcolor=\"white\"") = prebran(telo("<w:p>${tek("", "Vidno")}<w:r><w:pict><v:rect id=\"r1\" " +
            "style=\"position:absolute;margin-left:0;margin-top:12pt;width:450pt;height:40pt;$slog\" $polnilo stroked=\"f\"/></w:pict></w:r></w:p><w:p>${tek("", "Besedilo")}</w:p>")).opozorila
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), lik("z-index:5"))
        assertEquals(emptySet(), lik("z-index:-5"))
        assertEquals(emptySet(), lik("z-index:5", "filled=\"f\""))
    }

    /** Opombe so zbrane na koncu po vrstnem redu dela: sklici ali opombe v drugem vrstnem redu so NEPREVERJENO; w:instrText zunaj polja je besedilo. */
    @Test fun `vrstni red opomb in koda zunaj polja`() {
        fun opombe(sklici: String, deli: String) = prebran(docx(dokument("<w:p>${tek("", "Najem")}<w:r>$sklici</w:r></w:p>"),
            "word/footnotes.xml" to "<w:footnotes$imenskiProstori>$deli</w:footnotes>".toByteArray())).opozorila
        fun o(id: Int) = "<w:footnote w:id=\"$id\"><w:p>${tek("", "Opomba $id")}</w:p></w:footnote>"
        fun s(id: Int) = "<w:footnoteReference w:id=\"$id\"/>"
        assertEquals(emptySet(), opombe(s(1) + s(2), o(1) + o(2)))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), opombe(s(2) + s(1), o(1) + o(2)), "sklici v drugem redu")
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), opombe(s(1) + s(2), o(2) + o(1)), "opombe v drugem redu")
        val koda = prebran(telo("<w:p>${tek("", "Cena")}<w:r><w:instrText>900 EUR</w:instrText></w:r>${tek("", "z DDV")}</w:p>"))
        assertTrue("900 EUR" in koda.besedilo, koda.besedilo)
        assertEquals(emptySet(), koda.opozorila)
        // koda v izbrisanem delu (cona, ki je telefon ne bere) ne pride v besedilo prejsnjega teka
        val izbrisana = prebran(telo("<w:p>${tek("", "Cena")}<w:del w:id=\"1\" w:author=\"a\"><w:r><w:instrText>SKRITA KODA</w:instrText></w:r></w:del></w:p>"))
        assertTrue("SKRITA KODA" !in izbrisana.besedilo, izbrisana.besedilo)
        // koda v coni odprtega teka (w:rPr) ni besedilo teka: zunaj polja se bere samo w:instrText v berljivem delu
        val vLastnostih = prebran(telo("<w:p><w:r><w:rPr><w:instrText>SKRITA KODA</w:instrText></w:rPr><w:t>Cena</w:t></w:r></w:p>"))
        assertTrue("SKRITA KODA" !in vLastnostih.besedilo, vLastnostih.besedilo)
    }

    @Test fun `glave, opombe in neprebrane slike ali enacbe se povejo`() {
        fun del(s: String, koren: String = "hdr") = "<w:$koren$imenskiProstori><w:p>${tek("", s)}</w:p></w:$koren>".toByteArray()
        val p = prebran(docx(dokument("<w:p>${tek("", "Telo")}<m:oMath><m:r><m:t>99</m:t></m:r></m:oMath><w:r><w:object/></w:r><w:r><w:footnoteReference w:id=\"1\"/><w:endnoteReference w:id=\"2\"/></w:r></w:p>${sekcija("header1", "header2", "footer1")}"), "word/header1.xml" to del("Racun 17"),
            "word/header2.xml" to del("Racun 17"), "word/header3.xml" to del("NEUPORABLJENA"), "word/footer1.xml" to del("Noga", "ftr"),
            "word/footnotes.xml" to "<w:footnotes$imenskiProstori><w:footnote w:id=\"1\"><w:p>${tek("", "Pod crto")}</w:p></w:footnote><w:footnote w:id=\"7\"><w:p>${tek("", "NESKLICANA")}</w:p></w:footnote></w:footnotes>".toByteArray(),
            "word/endnotes.xml" to "<w:endnotes$imenskiProstori><w:endnote w:id=\"2\"><w:p>${tek("", "Na koncu")}</w:p></w:endnote></w:endnotes>".toByteArray()))
        assertTrue("Telo99\n[glava]\nRacun 17\n[noga]\nNoga\n[opombe pod črto]\nPod crto\n[končne opombe]\nNa koncu" in p.besedilo, p.besedilo)
        assertEquals(setOf(OpozoriloDokumenta.NEPREBRANO, OpozoriloDokumenta.SKRITO), p.opozorila)
        assertTrue("ni prebrala" in p.besedilo && "NEUPORABLJENA" !in p.besedilo && "NESKLICANA" !in p.besedilo)
        // slika brez besedila (logotip) ni oznaka (pravilo 16, kot racunalnik)
        val slika = prebran(telo("<w:p>${tek("", "Logo")}<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"))
        assertEquals(emptySet(), slika.opozorila, slika.besedilo)
        // nadomestna oblika polja z besedilom je podvojena vsebina
        val okvir = "<w:txbxContent><w:p>${tek("", "Okvir 5")}</w:p></w:txbxContent>"
        val o = prebran(docx(dokument("<w:p><w:r><mc:AlternateContent><mc:Choice Requires=\"wps\">$okvir</mc:Choice><mc:Fallback>$okvir</mc:Fallback></mc:AlternateContent></w:r></w:p>"))).besedilo
        assertEquals(1, o.split("Okvir 5").size - 1, o)
        // opozorilo prezivi skrajsanje; iskanje dobi samo telo brez oznak delov
        assertTrue("ni prebrala" in prebran(docx(dokument("<w:p><w:r><w:object/></w:r><w:r><w:t>${"beseda ".repeat(20_000)}</w:t></w:r></w:p>"))).besedilo)
        assertEquals("Telo", besediloDocx(docx(dokument("<w:p>${tek("", "Telo")}</w:p>${sekcija("header1")}"), "word/header1.xml" to del("Racun 17"))))
    }

    @Test fun `ODT izpusti sledenje, komentarje in skrito, meje veljajo`() {
        val slogi = "<style:style style:name='S' style:family='text'><style:text-properties fo:font-size='1pt'/></style:style>"
        val t = prebran(odf("text", "$slogi<office:body><office:text><text:tracked-changes><text:p>IZBRISANO</text:p></text:tracked-changes><text:p>Vidno<office:annotation><text:p>KOMENTAR</text:p></office:annotation>" +
            "<text:hidden-text text:condition='ooow:1==1' text:string-value='SKRITO1'>SKRITO1</text:hidden-text><text:span text:style-name='S'>SKRITO2</text:span> 12,50</text:p><text:section text:display='none'><text:p>SKRITO3</text:p></text:section>" +
            "<text:p>po<draw:frame><draw:image/></draw:frame></text:p></office:text></office:body>"))
        assertTrue("Vidno 12,50\npo" in t.besedilo, t.besedilo)
        for (x in listOf("IZBRISANO", "KOMENTAR", "SKRITO1", "SKRITO2", "SKRITO3")) assertFalse(x in t.besedilo, x)
        // slika ob besedilu ni oznaka (pravilo 16); pogoja v text:hidden-text telefon ne izracuna, zato je besedilo izpusceno IN nepreverjeno
        assertEquals(setOf(OpozoriloDokumenta.SKRITO, OpozoriloDokumenta.NEPREVERJENO, OpozoriloDokumenta.PREGLED), t.opozorila)
        // bela pisava na temni celici ali odstavku je vidna, na beli skrita; crn del belega odstavka je viden
        fun slog(druzina: String, ime: String, l: String) = "<style:style style:name='$ime' style:family='$druzina'>$l</style:style>"
        val barve = slog("text", "B", "<style:text-properties fo:color='#ffffff'/>") + slog("text", "C", "<style:text-properties fo:color='#000000'/>") +
            slog("paragraph", "B", "<style:paragraph-properties fo:background-color='#112233'/>") + slog("paragraph", "W", "<style:text-properties fo:color='#ffffff'/>") +
            slog("table-cell", "T", "<style:table-cell-properties fo:background-color='#112233'/>")
        val bel = "<text:span text:style-name='B'>"
        // vrstica tabele samo v table:table, telo v office:text (drugje je neznana pot: NEPREBRANO, pravilo 10)
        val b = prebran(odf("text", "$barve<office:body><office:text><table:table><table:table-row><table:table-cell table:style-name='T'><text:p>${bel}VIDNO1</text:span></text:p></table:table-cell>" +
            "<table:table-cell><text:p>${bel}SKRITO1</text:span></text:p></table:table-cell></table:table-row></table:table><text:p text:style-name='B'>${bel}VIDNO2</text:span></text:p>" +
            "<text:p text:style-name='W'>SKRITO2<text:span text:style-name='C'>VIDNO3</text:span></text:p></office:text></office:body>")).besedilo
        assertTrue(listOf("VIDNO1", "VIDNO2", "VIDNO3").all { it in b } && "SKRITO" !in b, b)
        // entitete se ne razresujejo: dokument z DTD je zavrnjen
        for (telo in listOf("<!DOCTYPE x [<!ENTITY e SYSTEM 'file:///etc/hosts'>]><office:body><text:p>&e;</text:p></office:body>", "<office:body><text:p>${"a".repeat(16 * 1024 * 1024)}</text:p></office:body>"))
            assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(odf("text", telo)))
    }

    /** Pravilo 16 (kot racunalnik): slika brez besedila (logotip) ni oznaka; telo samo s sliko, grafikon in besedilo na sliki se povejo. */
    @Test fun `slika brez besedila ni oznaka, sken, grafikon in napis na sliki se povejo`() {
        val prostori = imenskiProstori + " xmlns:cx1=\"urn:chartex\""
        // logotip, kot ga zapise Word; opis slike (wp:docPr descr) ni besedilo in ni oznaka
        val logo = "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"952500\" cy=\"476250\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/>" +
            "<wp:docPr id=\"1\" name=\"Slika 1\" descr=\"SKRIT OPIS\"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect=\"1\"/></wp:cNvGraphicFramePr><a:graphic>" +
            "<a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic><pic:nvPicPr><pic:cNvPr id=\"1\" name=\"logo.png\"/><pic:cNvPicPr/></pic:nvPicPr>" +
            "<pic:blipFill><a:blip r:embed=\"rId9\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"952500\" cy=\"476250\"/></a:xfrm>" +
            "<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
        val vml = "<w:r><w:pict><v:shape style=\"width:75pt;height:37.5pt\"><v:imagedata r:id=\"rId9\"/></v:shape></w:pict></w:r>"
        fun d(telo: String, glava: String? = null) = prebran(docx(dokument(telo + (if (glava != null) sekcija("header1") else ""), prostori),
            *listOfNotNull(glava?.let { "word/header1.xml" to "<w:hdr$prostori>$it</w:hdr>".toByteArray() }).toTypedArray()))
        // logotip v telesu (DrawingML ali VML), v glavi pisemskega papirja; prazno telo s slike v glavi ni sken
        for ((telo, glava) in listOf("<w:p>${tek("", "Firma d.o.o.")}$logo</w:p>" to null, "<w:p>$vml${tek("", "Firma d.o.o.")}</w:p>" to null,
                "<w:p>${tek("", "Firma d.o.o.")}</w:p>" to "<w:p>$logo${tek("", "Glava")}</w:p>", "" to "<w:p>$logo${tek("", "Firma d.o.o.")}</w:p>")) {
            val p = d(telo, glava)
            assertTrue("Firma d.o.o." in p.besedilo && "SKRIT OPIS" !in p.besedilo, p.besedilo); assertEquals(emptySet(), p.opozorila, "$telo $glava")
        }
        // telo samo s sliko (sken na pisemskem papirju): besedilo glave ni vse, kar lastnik vidi; brez vsega besedila je neberljivo
        val sken = d("<w:p>$logo</w:p>", "<w:p>${tek("", "Firma d.o.o.")}</w:p>")
        assertTrue("Firma d.o.o." in sken.besedilo, sken.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREBRANO), sken.opozorila)
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(docx(dokument("<w:p>$vml</w:p>", prostori))))
        // grafikon (chartex) v izbiri mc, ki je bralnik ne pozna, z nadomestno sliko: Word pokaze grafikon, ki ni prebran
        val grafikon = "<w:r><mc:AlternateContent><mc:Choice Requires=\"cx1\"><w:drawing><wp:inline><a:graphic><a:graphicData><cx:chart xmlns:cx=\"http://schemas.microsoft.com/office/drawing/2014/chartex\" r:id=\"rId5\"/>" +
            "</a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback>${logo.removePrefix("<w:r>").removeSuffix("</w:r>")}</mc:Fallback></mc:AlternateContent></w:r>"
        assertEquals(setOf(OpozoriloDokumenta.NEPREBRANO), d("<w:p>${tek("", "Porocilo")}$grafikon</w:p>").opozorila)
        // nadomestna veja za izbrano (prebrano) izbiro se ne pokaze: predmet v njej ni oznaka
        assertEquals(emptySet(), d("<w:p><mc:AlternateContent><mc:Choice Requires=\"wps\">${tek("", "Porocilo")}</mc:Choice><mc:Fallback><w:r><w:object/></w:r></mc:Fallback></mc:AlternateContent></w:p>").opozorila)
        // bel napis v prozornem polju ob sliki in polje s sliko kot polnilom: vidnosti ni mogoce preveriti (pravilo 4)
        fun polje(spPr: String) = "<w:r><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:spPr>$spPr</wps:spPr><wps:txbx><w:txbxContent>" +
            "<w:p>${tek("<w:color w:val=\"FFFFFF\"/>", "NAPIS NA SLIKI")}</w:p></w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>"
        for (t in listOf("<w:p>${tek("", "Telo")}$logo${polje("<a:noFill/>")}</w:p>", "<w:p>${tek("", "Telo")}${polje("<a:blipFill><a:blip r:embed=\"rId9\"/></a:blipFill>")}</w:p>")) {
            val p = d(t)
            assertTrue("NAPIS NA SLIKI" in p.besedilo, p.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), p.opozorila, t)
        }
        // ODT enako: logotip (naslov slike ni besedilo), telo samo s sliko, besedilo v sliki ni prebrano, bel napis v okvirju ob sliki
        val glavaOdt = "<office:master-styles><style:master-page style:name='Standard'><style:header><text:p>Firma d.o.o.</text:p></style:header></style:master-page></office:master-styles>"
        fun o(t: String, slogi: String? = null) = prebran(odf("text", "<office:automatic-styles><style:style style:name='B' style:family='text'><style:text-properties fo:color='#ffffff'/>" +
            "</style:style></office:automatic-styles><office:body><office:text>$t</office:text></office:body>", slogi))
        val slikaOdt = "<draw:frame draw:name='Logo'><draw:image xlink:href='Pictures/1.png'/><svg:title>SKRIT OPIS</svg:title></draw:frame>"
        val logoOdt = o("<text:p>Firma d.o.o.$slikaOdt</text:p>", glavaOdt)
        assertTrue("Firma d.o.o." in logoOdt.besedilo && "SKRIT OPIS" !in logoOdt.besedilo, logoOdt.besedilo); assertEquals(emptySet(), logoOdt.opozorila)
        assertEquals(setOf(OpozoriloDokumenta.NEPREBRANO), o("<text:p>$slikaOdt</text:p>", glavaOdt).opozorila)
        val napis = o("<text:p>Telo<draw:frame><draw:image xlink:href='Pictures/1.png'><text:p>NAPIS V SLIKI</text:p></draw:image></draw:frame></text:p>")
        assertTrue("NAPIS V SLIKI" !in napis.besedilo, napis.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREBRANO), napis.opozorila)
        val obSliki = o("<text:p>Telo$slikaOdt<draw:frame><draw:text-box><text:p><text:span text:style-name='B'>NAPIS NA SLIKI</text:span></text:p></draw:text-box></draw:frame></text:p>")
        assertTrue("NAPIS NA SLIKI" in obSliki.besedilo, obSliki.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), obSliki.opozorila)
    }

    @Test fun `poskodovan, prazen ali prevelik docx ni arhiv`() {
        val pokvarjen = ponudba.copyOf().also { b -> val i = String(b, Charsets.ISO_8859_1).indexOf("word/document.xml") + 17; for (k in i until i + 40) b[k] = 0x7f }
        for (b in listOf(pokvarjen, docx(dokument("<w:p><w:t>${"a".repeat(16 * 1024 * 1024)}</w:t></w:p>"))))
            assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(b, "a.docx"))
        assertEquals(RazlogPriponke.PRAZEN_DOKUMENT, zavrnjen(docx(dokument("<w:p/>")), "a.docx"))
        assertEquals(RazlogPriponke.PREVELIKA, zavrnjen(docx(cenik, "word/media/a.bin" to Random(1).nextBytes(16 * 1024 * 1024))))
    }

    @Test fun `meje proti bombam`() {
        // vnos pred dokumentom se ne razpakira: pokvarjeni podatki branja ne ustavijo (bomba na tem mestu ne porabi casa)
        val b = docx("word/media/bomba.bin" to ByteArray(100_000), cenik)
        val i = String(b, Charsets.ISO_8859_1).indexOf("bomba.bin") + 9
        for (k in i until i + 40) b[k] = 0x7f
        assertTrue("1.234,56" in besediloDocx(b).orEmpty())
        assertNull(besediloDocx(docx(cenik, *Array(NAJVEC_VNOSOV_DOKUMENTA) { "word/media/$it" to ByteArray(0) })), "prevec vnosov")
        // meja razpakiranega velja za vse dele skupaj: trikrat 6 MB je prevec
        val del = "<w:p><w:x a='${"a".repeat(6 * 1024 * 1024)}'/></w:p>".toByteArray()
        val telo = dokument("<w:p>${tek("", "Telo")}</w:p>${sekcija("header1", "header2", "footer1")}")
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(docx(telo, "word/header1.xml" to del, "word/header2.xml" to del, "word/footer1.xml" to del)))
        // meja steje bajte, ne znake: 2 x 9 MB (3 M znakov po 3 bajte) je cez 15 MB
        val evri = "<w:x><w:p><w:r><w:t>${"€".repeat(3_000_000)}</w:t></w:r></w:p></w:x>".toByteArray()
        // (brez meje znakov pogovora, ki bi branje ustavila prej)
        assertNull(izvleciDocx(docx(dokument("<w:p><w:r><w:t>${"€".repeat(3_000_000)}</w:t></w:r></w:p>${sekcija("header1")}"), "word/header1.xml" to evri), NAJVEC_BAJTOV_PRIPONK))
        // nezakljucene oznake brez enega samega »>«: linearno, ne kvadratno
        val napad = docx("word/document.xml" to "<w:t ".repeat(1_000_000).toByteArray())
        val narekovaji = odf("text", "<text:p a=\"".repeat(400_000))
        // (z deklaracijo: del brez nje se zavrne ze pred branjem in bombe ne bi preizkusil)
        val celice = docx("word/document.xml" to ("<w:document$wProstor><w:body>" + "<w:tc><w:t>a</w:t>".repeat(800_000)).toByteArray())
        val teki = docx("word/document.xml" to ("<w:document$wProstor><w:body>" + "<w:r><w:t>a</w:t>".repeat(400_000) + "</w:r>".repeat(400_000)).toByteArray())
        // globoko gnezdenje pred telesom ODT: slogi bi sicer pregledali sklad pri vsaki oznaki (kvadratno)
        val globoko = odf("text", "<office:automatic-styles>" + "<text:span>".repeat(300_000))
        // deklaracija v vsakem elementu ob 20 000 predponah korena: vezave se ne kopirajo za vsak element (kvadratno)
        val predpone = docx("word/document.xml" to ("<w:document$imenskiProstori${(1..20_000).joinToString("") { " xmlns:p$it=\"urn:p$it\"" }}><w:body>" +
            "<w:p xmlns:z=\"urn:z\"/>".repeat(100_000) + "<w:p>${tek("", "KONEC")}</w:p></w:body></w:document>").toByteArray())
        var konec: String? = null
        val nit = thread(isDaemon = true) { besediloDocx(napad); pripravi("a", narekovaji); besediloDocx(celice); besediloDocx(teki); besediloOdt(globoko); konec = besediloDocx(predpone) }
        nit.join(20_000)
        assertFalse(nit.isAlive, "razclemba ne sme biti kvadratna")
        assertTrue("KONEC" in konec.orEmpty(), "dokument s predponami je berljiv")
    }

    private fun telo(t: String) = docx(dokument(t))
    private fun besedilo(b: ByteArray) = prebran(b).besedilo

    @Test fun `zip in paket, konec imenika, podvojena imena, sklic na glavni del, neznacilne mape`() {
        // znaki paketa so vidni, strogo branje pa ne uspe: neberljiv dokument (ne arhiv, ne branje mimo java.util.zip)
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(ponudba + "xx".toByteArray()), "za koncem imenika so podatki")
        assertIs<PripravljenaPriponka.Binarna>(pripravi("a.zip", zip("a.txt" to ByteArray(3)) + "xx".toByteArray()), "navaden zip ostane arhiv")
        val dvojno = zip(tipi, "_rels/.rels" to rel(Triple("rId1", "officeDocument", "word/document.xml")), cenik, "word/document.xmM" to cenik.second)
        val n = String(dvojno, Charsets.ISO_8859_1).replace("word/document.xmM", "word/document.xml").toByteArray(Charsets.ISO_8859_1)
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(n), "podvojeno ime v imeniku")
        // glavni del je, kamor kaze _rels/.rels, ne po imenu
        val glavni = zip(tipi, "_rels/.rels" to rel(Triple("rId1", "officeDocument", "/word/main.xml")), "word/main.xml" to cenik.second, "word/document.xml" to dokument("<w:p><w:r><w:t>NAPACEN</w:t></w:r></w:p>").second)
        assertTrue("1.234,56" in besedilo(glavni) && "NAPACEN" !in besedilo(glavni))
        assertIs<PripravljenaPriponka.Binarna>(pripravi("a.docx", zip(tipi, cenik)), "brez _rels/.rels ni paket Office")
        assertIs<PripravljenaPriponka.Binarna>(pripravi("a.docx", docx(cenik, "src/Main.kt" to "fun main() {}".toByteArray())), "projekt z [Content_Types].xml v korenu")
        // oznake obcutljivosti (M365) in podpisi so del paketa
        assertTrue("1.234,56" in besedilo(docx(cenik, "docMetadata/LabelInfo.xml" to "<x/>".toByteArray(), "_xmlsignatures/sig1.xml" to "<x/>".toByteArray())))
        // povezava na manjkajoco glavo = neskladje (tudi ce glava ni sklicana)
        val brez = zip(tipi, "_rels/.rels" to rel(Triple("rId1", "officeDocument", "word/document.xml")), dokument("<w:p>${tek("", "a")}</w:p>"),
            "word/_rels/document.xml.rels" to rel(Triple("header1", "header", "header1.xml")))
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(brez))
        // sklic v sectPr brez povezave = neskladje
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(telo("<w:p>${tek("", "a")}</w:p>${sekcija("header9")}")))
    }

    @Test fun `nadomestna vsebina, Choice samo z znanimi zahtevami`() {
        fun izid(b: ByteArray) = izvleciDocx(b, NAJVEC_BAJTOV_DOCX_XML)!!.let { it.besedilo to it.opozorila }
        // veji z razlicnim besedilom, ki ju Word in LibreOffice lahko pokazeta razlicno (zahteva, ki je LibreOffice ne izpolni po imenu): NEPREVERJENO
        val dvom = setOf(OpozoriloDokumenta.NEPREVERJENO)
        val nic = emptySet<OpozoriloDokumenta>()
        fun alt(zahteve: String) = izid(telo("<w:p><w:r><mc:AlternateContent><mc:Choice Requires=\"$zahteve\"><w:t>IZBIRA</w:t></mc:Choice>" +
            "<mc:Fallback><w:t>NADOMESTNO</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>"))
        assertEquals("NADOMESTNO" to dvom, alt("zzz")); assertEquals("NADOMESTNO" to dvom, alt("wps zzz")); assertEquals("IZBIRA" to nic, alt("wps")); assertEquals("IZBIRA" to nic, alt("wps w14"))
        // nasa predpona (wps), vezana na tuj imenski prostor, kjer koli v delu: del ni Word, ne bere se tiho (pravilo 7, kot racunalnik)
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(docx(dokument("<w:p><w:r><mc:AlternateContent xmlns:wps=\"urn:tuje\"><mc:Choice Requires=\"wps\"><w:t>IZBIRA</w:t></mc:Choice><mc:Fallback><w:t>NADOMESTNO</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>"))))
        val tuj = imenskiProstori.replace("http://schemas.microsoft.com/office/word/2010/wordprocessingShape", "urn:tuje")
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(docx(dokument("<w:p xmlns:wps=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\"/><w:p><w:r><mc:AlternateContent>" +
            "<mc:Choice Requires=\"wps\"><w:t>IZBIRA</w:t></mc:Choice><mc:Fallback><w:t>NADOMESTNO</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>", tuj))))
        // neznana predpona (ne nasa) v zahtevah: nadomestna vsebina
        val neznana = imenskiProstori + " xmlns:zz=\"urn:zz\""
        assertEquals("NADOMESTNO" to dvom, izid(docx(dokument("<w:p><w:r><mc:AlternateContent><mc:Choice Requires=\"zz\"><w:t>IZBIRA</w:t></mc:Choice><mc:Fallback><w:t>NADOMESTNO</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>", neznana))))
        // prva ustrezna izbira od vec; neznani prezrti elementi (mc:Ignorable) se ne berejo
        assertEquals("PRVA" to dvom, izid(telo("<w:p><w:r><mc:AlternateContent><mc:Choice Requires=\"zzz\"><w:t>NE</w:t></mc:Choice><mc:Choice Requires=\"wps\"><w:t>PRVA</w:t></mc:Choice>" +
            "<mc:Choice Requires=\"w14\"><w:t>DRUGA</w:t></mc:Choice><mc:Fallback><w:t>NADOMESTNO</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>")))
        // zahteve po deklaracijah v obsegu oznak kot Word: »xmlns« v vrednosti atributa ali besedilu ni deklaracija, deklaracija velja samo do konca
        // svoje oznake, deklaracija na predniku velja tudi globlje v delu
        val wps = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape"
        fun zz(izbira: String, nadomestno: String, ovoj: String = "") = "<w:p><w:r$ovoj><mc:AlternateContent><mc:Choice Requires=\"zz\"><w:t>$izbira</w:t></mc:Choice>" +
            "<mc:Fallback><w:t>$nadomestno</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>"
        fun skrito(pred: String, ovoj: String = "") = besedilo(docx(dokument(pred + zz("SKRITO NAVODILO", "NADOMESTNO", ovoj), neznana)))
        for ((pred, ovoj) in listOf("" to " w:rsidR=\" xmlns:zz='$wps'\"", "<w:p><w:bookmarkStart w:id=\"0\" w:name=\" xmlns:zz='$wps'\"/></w:p>" to "",
            "<w:p><w:r><w:t xml:space=\"preserve\"> xmlns:zz=\"$wps\"</w:t></w:r></w:p>" to "", "<w:p><w:bookmarkStart xmlns:zz=\"$wps\" w:id=\"0\" w:name=\"z\"/></w:p>" to "",
            "<w:p><w:r><mc:AlternateContent xmlns:zz=\"$wps\"><mc:Choice Requires=\"zz\"><w:t>PRVA</w:t></mc:Choice></mc:AlternateContent></w:r></w:p>" to "")) {
            val t = skrito(pred, ovoj)
            assertTrue("SKRITO NAVODILO" !in t && "NADOMESTNO" in t, "$pred$ovoj: $t")
        }
        // znan prostor pod drugo predpono: Word vzame izbrano vejo, LibreOffice (bere ime predpone) nadomestno, zato oznaka
        assertEquals("IZBIRA" to dvom, izid(docx(dokument(zz("IZBIRA", "SKRITO NAVODILO", " xmlns:zz=\"$wps\""), neznana))))
        assertEquals("IZBIRA" to dvom, izid(docx(dokument("<w:p><w:bookmarkStart w:id=\"1\" w:name=\"${"x".repeat(70_000)}\"/></w:p>" + zz("IZBIRA", "SKRITO NAVODILO", " xmlns:zz=\"$wps\""), neznana))))
        val prezrto = docx(dokument("<w:p><zz:ovoj><w:r><w:t>PREZRTO</w:t></w:r></zz:ovoj><w:r><w:t>Vidno</w:t></w:r></w:p>", "$imenskiProstori xmlns:zz=\"urn:zz\" mc:Ignorable=\"zz w14\""))
        // element neznanega (tudi prezrtega) prostora se ne bere; zaprti svet: lastnik izve (NEPREBRANO) in element ni v tabeli (NEPREVERJENO), kot na racunalniku
        val p = prebran(prezrto)
        assertTrue("Vidno" in p.besedilo && "PREZRTO" !in p.besedilo, p.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO, OpozoriloDokumenta.NEPREBRANO), p.opozorila)
    }

    @Test fun `komentar in ukaz za obdelavo se preskocita, DTD in tuji imenski prostori so neberljivi`() {
        // komentar XML in ukaz za obdelavo kjer koli v delu se preskocita (vstavljajo ju docx4j in drugi programi; kot racunalnik): navodilo v
        // komentarju ne gre v besedilo in ni oznaka, tudi z »>«, narekovaji in oznakami v njem
        for (t in listOf("<w:p><?x y?>${tek("", "a")}</w:p>", "<w:p><?x \"y?>${tek("", "a")}</w:p>", "<w:p><!-- SKRITO \"NAVODILO' > <w:r><w:t>NAVODILO</w:t></w:r> -->${tek("", "a")}</w:p>",
                "<w:p><w:r><w:t>a<!-- NAVODILO --></w:t></w:r></w:p>")) {
            val p = prebran(telo(t)); assertEquals("a", p.besedilo, t); assertEquals(emptySet(), p.opozorila, t)
        }
        assertEquals("1234", besedilo(telo("<w:p><w:r><w:t>12<!--x-->34</w:t></w:r></w:p>")))
        assertEquals("ab", besedilo(docx("word/document.xml" to "<?xml version=\"1.0\"?><!-- docx4j --><w:document$wProstor><w:body><w:p>${tek("", "ab")}</w:p></w:body></w:document><!-- konec -->".toByteArray())))
        // komentar z oznakami likov ne spremeni presoje: bel napis v edinem prozornem polju je skrit kot brez komentarja (DOCX in ODT)
        val polje = "<w:r><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:spPr><a:noFill/></wps:spPr><wps:txbx><w:txbxContent><w:p>${tek("<w:color w:val=\"FFFFFF\"/>", "BELO NAVODILO")}</w:p>" +
            "</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>"
        val belo = prebran(telo("<w:p><!-- <wp:anchor> <pic:pic> <pic:pic> -->${tek("", "Vidno")}$polje</w:p>"))
        assertTrue("BELO NAVODILO" !in belo.besedilo, belo.besedilo); assertEquals(setOf(OpozoriloDokumenta.SKRITO), belo.opozorila)
        val beloOdt = prebran(odf("text", "<office:automatic-styles><style:style style:name='B' style:family='text'><style:text-properties fo:color='#ffffff'/></style:style></office:automatic-styles>" +
            "<office:body><office:text><!-- <draw:image > --><text:p>Vidno<draw:frame><draw:text-box><text:p><text:span text:style-name='B'>BELO NAVODILO</text:span></text:p></draw:text-box></draw:frame></text:p></office:text></office:body>"))
        assertTrue("BELO NAVODILO" !in beloOdt.besedilo, beloOdt.besedilo); assertEquals(setOf(OpozoriloDokumenta.SKRITO), beloOdt.opozorila)
        // deklaracija (<!...>, DTD) kjer koli in nezakljucen komentar ali ukaz niso XML
        // tudi zapiralna oznaka, ki ne zapre zadnjega odprtega elementa (Word dela ne odpre)
        for (t in listOf("<w:p><!x/>${tek("", "a")}</w:p>", "<w:p><!-- x${tek("", "a")}</w:p>", "<w:p><!-->${tek("", "a")}</w:p>", "<w:p><?x y${tek("", "a")}</w:p>",
                "<w:p><w:r><w:t>a</w:t></w:p></w:r>"))
            assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(telo(t)), t)
        // komentar ne prevara preverbe korena in predpon (do zaprtega sveta, tocka 4): ponarejen koren v komentarju ne velja, ponarejena deklaracija ne skodi
        val main = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        assertNull(izvleciDocx(docx("word/document.xml" to "<!--<w:document xmlns:w=\"$main\">--><x:document xmlns:x=\"urn:drugo\" xmlns:w=\"$main\"><w:body><w:p>${tek("", "a")}</w:p></w:body></x:document>".toByteArray()), NAJVEC_BAJTOV_DOCX_XML))
        assertEquals("ab", besedilo(docx("word/document.xml" to "<!-- xmlns:w=\"urn:tuje\" --><w:document$wProstor><w:body><w:p>${tek("", "ab")}</w:p></w:body></w:document>".toByteArray())))
        // glava XML (tudi za BOM) in strogi OOXML sta veljavna
        for (glava in listOf("<?xml version=\"1.0\"?>", "\uFEFF<?xml version=\"1.0\"?>")) for (w in listOf("http://schemas.openxmlformats.org/wordprocessingml/2006/main", "http://purl.oclc.org/ooxml/wordprocessingml/main"))
            assertEquals("ab", besedilo(docx("word/document.xml" to "$glava<w:document xmlns:w=\"$w\"><w:body><w:p>${tek("", "ab")}</w:p></w:body></w:document>".toByteArray())), "$glava $w")
        // druga predpona za prostor Worda je veljaven XML (kot racunalnik): bere se
        assertEquals("ab", besedilo(docx("word/document.xml" to "<x:document xmlns:x=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><x:body><x:p><x:r><x:t>ab</x:t></x:r></x:p></x:body></x:document>".toByteArray())))
        for (koren in listOf("<w:document xmlns:w=\"urn:drugo\">", "<w:document xmlns:mc=\"urn:drugo\">"))
            assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(docx("word/document.xml" to "$koren<w:body><w:p>${tek("", "a")}</w:p></w:body></w:document>".toByteArray())), koren)
        // privzeti prostor korena je tuj: bralnik ga zavrne (neberljivo, ne tiho prazno); oznaka brez imena ni XML
        assertNull(izvleciDocx(docx("word/document.xml" to "<document xmlns=\"urn:drugo\"><body><p><r><t>a</t></r></p></body></document>".toByteArray()), NAJVEC_BAJTOV_DOCX_XML))
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(telo("<w:p><>${tek("", "a")}</w:p>")))
        // gnezdenje globlje od 1000 je neberljivo (dolocljivo; casovna trditev v »meje proti bombam« sama ne zadosca); w:hyperlink je prozoren nosilec
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(telo("<w:p>${"<w:hyperlink>".repeat(1001)}${tek("", "a")}${"</w:hyperlink>".repeat(1001)}</w:p>")))
        assertEquals("a", besedilo(telo("<w:p>${"<w:hyperlink>".repeat(990)}${tek("", "a")}${"</w:hyperlink>".repeat(990)}</w:p>")))
    }

    @Test fun `imenski prostori v obsegu elementa, razlika vej mc in ODT brez izbrane veje`() {
        val w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        val dolgo = "<w:p><w:bookmarkStart w:id=\"1\" w:name=\"${"x".repeat(70_000)}\"/></w:p>"
        // koren za dolgim komentarjem je veljaven XML (Word ga odpre); predpona atributa velja po obsegu deklaracije, tudi za prvimi 64 KB
        assertEquals("ab", besedilo(docx("word/document.xml" to "<!--${"x".repeat(70_000)}--><w:document$wProstor><w:body><w:p>${tek("", "ab")}</w:p></w:body></w:document>".toByteArray())))
        val izklop = prebran(telo("$dolgo<w:p xmlns:x=\"$w\"><w:r><w:rPr><w:vanish x:val=\"0\"/></w:rPr><w:t>vidno</w:t></w:r></w:p>"))
        assertEquals("vidno", izklop.besedilo); assertEquals(emptySet(), izklop.opozorila)
        // atribut z nedeklarirano predpono ne odpre poti elementu z isto predpono (Word dela ne odpre)
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(docx(dokument("<w:p nd:a=\"1\"><nd:a/>${tek("", "a")}</w:p>", "$imenskiProstori xmlns:x=\"$w\""))))
        // del s predponami brez ene same deklaracije Word in LibreOffice ne odpreta (kot racunalnik): glavni del, glava, slogi, vsebina ODT
        val sGlavo = dokument("<w:p>${tek("", "Telo")}</w:p>${sekcija("header1")}")
        for (b in listOf(docx("word/document.xml" to "<w:document><w:body><w:p>${tek("", "a")}</w:p></w:body></w:document>".toByteArray()),
                docx(sGlavo, "word/header1.xml" to "<w:hdr><w:p>${tek("", "Glava")}</w:p></w:hdr>".toByteArray()),
                docx(sGlavo, "word/header1.xml" to "<hdr><w:p>${tek("", "Glava")}</w:p></hdr>".toByteArray()),
                docx(cenik, "word/styles.xml" to "<w:styles><w:style w:type=\"paragraph\" w:styleId=\"a\"/></w:styles>".toByteArray()),
                zip("mimetype" to "application/vnd.oasis.opendocument.text".toByteArray(), "META-INF/manifest.xml" to ByteArray(9),
                    "content.xml" to "<office:document-content><office:body><office:text><text:p>a</text:p></office:text></office:body></office:document-content>".toByteArray())))
            assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(b))
        // ista glava z deklaracijo je berljiva (varovalo gleda deklaracije, ne glave)
        assertTrue("Glava" in besedilo(docx(sGlavo, "word/header1.xml" to "<w:hdr$wProstor><w:p>${tek("", "Glava")}</w:p></w:hdr>".toByteArray())))
        // zablodela veja mc (ne pod mc:AlternateContent) je neznan element (zaprti svet): njeno besedilo je neprebrano, besedilo za njo v istem teku se bere
        val zablodela = prebran(telo("<w:p><w:r><mc:Choice Requires=\"wps\"><w:t>X</w:t></mc:Choice><w:t>VIDNO</w:t></w:r></w:p>"))
        assertTrue("VIDNO" in zablodela.besedilo, zablodela.besedilo)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO, OpozoriloDokumenta.NEPREBRANO), zablodela.opozorila)
        // vgnezdena alternativa: izbrano besedilo notranje je del izbrane veje zunanje (veji zunanje sta enaki, ni oznake)
        fun ac(zahteve: String, izbira: String, nadomestno: String) =
            "<mc:AlternateContent><mc:Choice Requires=\"$zahteve\">$izbira</mc:Choice><mc:Fallback>$nadomestno</mc:Fallback></mc:AlternateContent>"
        fun t(s: String) = "<w:r><w:t>$s</w:t></w:r>"
        val w15 = "$imenskiProstori xmlns:w15=\"http://schemas.microsoft.com/office/word/2012/wordml\""
        val gnezdena = izvleciDocx(docx(dokument("<w:p>${ac("w15", ac("wps", t("ENAKO"), t("drugo")), t("ENAKO"))}</w:p>", w15)), NAJVEC_BAJTOV_DOCX_XML)!!
        assertEquals("ENAKO", gnezdena.besedilo); assertEquals(emptySet(), gnezdena.opozorila)
        // veji, ki se razlikujeta sele za mejo primerjave (pomnilnik telefona), dobita oznako: meja razlike ne skrije
        val dolga = "a".repeat(70_000)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), izvleciDocx(docx(dokument("<w:p>${ac("w15", t(dolga + "X"), t(dolga + "Y"))}</w:p>", w15)), NAJVEC_BAJTOV_DOCX_XML)!!.opozorila)
        // smesko (w16se:symEx) ima v nadomestni veji isti znak: razlika vej ni oznaka
        val smesko = izvleciDocx(docx(dokument("<w:p><w:r>${ac("w16se", "<w16se:symEx w16se:font=\"Segoe UI Emoji\" w16se:char=\"1F600\"/>", "<w:t>😀</w:t>")}</w:r></w:p>",
            "$imenskiProstori xmlns:w16se=\"http://schemas.microsoft.com/office/word/2015/wordml/symex\"")), NAJVEC_BAJTOV_DOCX_XML)!!
        assertEquals("😀", smesko.besedilo); assertEquals(emptySet(), smesko.opozorila)
        // ODT samo s sliko je sken (neberljiv, potreben OCR), kot DOCX
        assertNull(izvleciOdt(odf("text", "<office:body><office:text><text:p><draw:frame><draw:image/></draw:frame></text:p></office:text></office:body>"), NAJVEC_BAJTOV_DOCX_XML))
        // ODT kot racunalnik: neznana zahteva z nadomestno vejo ni oznaka; alternativa brez veje, ki bi jo znali brati, je NEPREBRANO
        val nadomestna = prebran(odf("text", "<office:body><office:text><text:p><mc:AlternateContent><mc:Choice Requires=\"wps\"><text:span>SKRITO</text:span></mc:Choice>" +
            "<mc:Fallback>nadomestek</mc:Fallback></mc:AlternateContent></text:p></office:text></office:body>"))
        assertEquals("nadomestek", nadomestna.besedilo); assertEquals(emptySet(), nadomestna.opozorila)
        val brez = prebran(odf("text", "<office:body><office:text><text:p>vidno<mc:AlternateContent><mc:Choice Requires=\"wps\">SKRITO</mc:Choice></mc:AlternateContent></text:p></office:text></office:body>"))
        assertTrue(brez.besedilo.startsWith("vidno") && "SKRITO" !in brez.besedilo, brez.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREBRANO), brez.opozorila)
    }

    /** Zaprti svet (tocka 17): neznana lastnost je dvom besedila, na katero se nanasa (slog, tek, celica, raven), ne celega dokumenta. */
    /** Barva teme ob zapisani vrednosti ima dve razlagi (Word tema, LibreOffice vrednost) kot na racunalniku; senca solid z barvo auto je neznana. */
    @Test fun `dve razlagi barve teme in senca solid kot na racunalniku`() {
        val solid = prebran(telo("<w:p>${tek("<w:shd w:val=\"solid\" w:color=\"auto\" w:fill=\"FFFFFF\"/>", "Senca")}</w:p>"))
        assertTrue("Senca" in solid.besedilo, solid.besedilo)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), solid.opozorila, "Word crna, LibreOffice polnilo ali nic")
        // ozadje strani (prikazano z w:displayBackgroundShape): auto pri LibreOffice je belo, enako kot background1 pri Wordu
        fun ozadje(b: String) = prebran(docx("word/document.xml" to ("<w:document$imenskiProstori>$b<w:body><w:p>${tek("<w:color w:val=\"000000\"/>", "Crno")}</w:p>" +
            "</w:body></w:document>").toByteArray(), nastavitve("<w:displayBackgroundShape/>"),
            "word/_rels/document.xml.rels" to povezave(Triple("n", prehodni + "settings", "settings.xml")).toByteArray()))
        val enako = ozadje("<w:background w:color=\"auto\" w:themeColor=\"background1\"/>")
        assertTrue("Crno" in enako.besedilo, enako.besedilo)
        assertEquals(emptySet(), enako.opozorila, "razlagi se ujemata")
        // Word belo (tema), LibreOffice crno (vrednost): crno besedilo je vidno samo v eni razlagi
        val razlicno = ozadje("<w:background w:color=\"000000\" w:themeColor=\"background1\"/>")
        assertTrue("Crno" in razlicno.besedilo, razlicno.besedilo)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), razlicno.opozorila, "razlagi se ne ujemata")
    }

    /** Neznana lastnost odstavka velja za vse njegovo besedilo kot na racunalniku (lastno odstavka v verigi): tudi belo na belem se prebere z oznako. */
    @Test fun `neznana lastnost odstavka ne skrije besedila brez oznake`() {
        val belo = tek("<w:color w:val=\"FFFFFF\"/>", "Belo")
        for (pPr in listOf("<w:nekaj/>", "<w:shd w:val=\"clear\" w:fill=\"FFFFFF\" w:themeFill=\"text1\"/>", "<w:shd w:val=\"clear\" w:fill=\"000000\" w:themeFill=\"background1\"/>")) {
            // druga in tretja: senca odstavka, pri kateri se barva teme (Word) in zapisana vrednost (LibreOffice) ne ujemata
            val p = prebran(telo("<w:p><w:pPr>$pPr</w:pPr>$belo</w:p><w:p>${tek("", "Vidno")}</w:p>"))
            assertTrue("Belo" in p.besedilo && "Vidno" in p.besedilo, "$pPr\n${p.besedilo}")
            assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), p.opozorila, pPr)
        }
    }

    /**
     * Pravilo b (usklajevalec 22. 12.): lastnost, ki jo presodi samo racunalnik (velik razmik crk, natancna vrstica 1 pt, vrstica 10 %), skritega
     * besedila ne odpre: belo na belem se izpusti z oznakama SKRITO in NEPREVERJENO, vidno se prebere z NEPREVERJENO, iskanje skritega ne dobi.
     * Splosno neznana lastnost ostane kot na racunalniku (prebrano z NEPREVERJENO), tudi skupaj z nerazreseno v obeh vrstnih redih.
     */
    @Test fun `pravilo b - lastnost, ki je telefon ne zna, skritega ne odpre`() {
        val bel = "<w:color w:val=\"FFFFFF\"/>"
        // pisava teme z neznanim imenom: obseg »razresi« brez telefona (neskodljivo je samo ime pisave teme)
        val nerazresena = "<w:rFonts w:asciiTheme=\"nekaj\"/>"
        val oba = setOf(OpozoriloDokumenta.SKRITO, OpozoriloDokumenta.NEPREVERJENO)
        fun izpuscen(p: PripravljenaPriponka.Besedilna, skrito: String, vidno: String, kaj: String) {
            assertTrue(skrito !in p.besedilo && vidno in p.besedilo, "$kaj\n${p.besedilo}"); assertEquals(oba, p.opozorila, kaj)
        }
        // tek, odstavek, privzete lastnosti dokumenta (docDefaults)
        izpuscen(prebran(telo("<w:p>${tek(nerazresena + bel, "BELO 7")}${tek("", "Vidno 7")}</w:p>")), "BELO 7", "Vidno 7", "tek")
        izpuscen(prebran(telo("<w:p><w:pPr><w:spacing w:line=\"20\" w:lineRule=\"exact\"/></w:pPr>${tek(bel, "BELO 8")}${tek("", "Vidno 8")}</w:p>")), "BELO 8", "Vidno 8", "odstavek")
        val privzeto = "word/styles.xml" to "<w:styles$imenskiProstori><w:docDefaults><w:rPrDefault><w:rPr>$nerazresena</w:rPr></w:rPrDefault></w:docDefaults></w:styles>".toByteArray()
        izpuscen(prebran(docx(dokument("<w:p>${tek(bel, "BELO 9")}${tek("", "Vidno 9")}</w:p>"), privzeto)), "BELO 9", "Vidno 9", "docDefaults")
        val crno = prebran(telo("<w:p>${tek(nerazresena, "CRNO 7")}</w:p>"))
        assertTrue("CRNO 7" in crno.besedilo, crno.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), crno.opozorila)
        // splosno neznana lastnost prevlada nad nerazreseno (obe zaporedji in obe na istem elementu)
        for (o in listOf("<w:nekaj/>$bel", "$nerazresena<w:nekaj/>$bel", "<w:nekaj/>$nerazresena$bel", "<w:spacing w:val=\"400\" w:nekaj=\"1\"/>$bel")) {
            val p = prebran(telo("<w:p>${tek(o, "BELO 10")}</w:p>"))
            assertTrue("BELO 10" in p.besedilo, "$o\n${p.besedilo}"); assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), p.opozorila, o)
        }
        assertEquals("Vidno 11", besediloDocx(docx(dokument("<w:p>${tek(nerazresena + bel, "BELO 11")}${tek("", "Vidno 11")}</w:p>")))?.trim())
        // ODT: slog odstavka z vrstico 10 %; neznana lastnost istega sloga besedilo prebere
        fun odt(lastnost: String) = odf("text", "<office:automatic-styles><style:style style:name='P' style:family='paragraph'><style:paragraph-properties $lastnost/>" +
            "</style:style><style:style style:name='B' style:family='text'><style:text-properties fo:color='#ffffff'/></style:style></office:automatic-styles>" +
            "<office:body><office:text><text:p text:style-name='P'><text:span text:style-name='B'>BELO 12</text:span>Vidno 12</text:p></office:text></office:body>")
        izpuscen(prebran(odt("fo:line-height='10%'")), "BELO 12", "Vidno 12", "ODT")
        assertEquals("Vidno 12", besediloOdt(odt("fo:line-height='10%'"))?.trim())
        val neznana = prebran(odt("fo:line-height='10%' style:nekaj='1'"))
        assertTrue("BELO 12" in neznana.besedilo, neznana.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), neznana.opozorila)
    }

    /**
     * Velikost pisave kot na racunalniku: do 1 pt skrito, pod 3 pt in nad 96 pt dvom, sirina pod 50 % ali nad 200 % dvom. Arabske, hebrejske in
     * indijske crke imajo svojo velikost (w:szCs), v teku w:rtl ali w:cs jo Word uporabi za vse znake, LibreOffice ne (dvom). ODT ima velikost
     * vzhodnoazijskih in kompleksnih pisav; prosojnost (loext:opacity) velja z barvo, brez nje LibreOffice pokaze belo (neznano).
     */
    @Test fun `velikost pisave in sirina kot na racunalniku`() {
        val ne = setOf(OpozoriloDokumenta.NEPREVERJENO)
        fun d(o: String, t: String = "Besedilo 5") = prebran(telo("<w:p>${tek(o, t)}${tek("", "Vidno")}</w:p>"))
        // razmik crk (dvajsetine tocke) pri 10 pt: najvec 10 pt narazen, najvec cetrt velikosti skupaj
        for (o in listOf("<w:sz w:val=\"24\"/>", "<w:sz w:val=\"6\"/>", "<w:sz w:val=\"192\"/>", "<w:sz w:val=\"12pt\"/>", "<w:szCs w:val=\"24\"/>",
                "<w:w w:val=\"100\"/>", "<w:w w:val=\"50\"/>", "<w:w w:val=\"200\"/>", "<w:spacing w:val=\"200\"/>", "<w:spacing w:val=\"-50\"/>"))
            assertEquals(emptySet(), d(o).opozorila, o)
        for (o in listOf("<w:sz w:val=\"5\"/>", "<w:sz w:val=\"193\"/>", "<w:w w:val=\"49\"/>", "<w:w w:val=\"201\"/>", "<w:spacing w:val=\"201\"/>",
                "<w:spacing w:val=\"-51\"/>")) {
            val p = d(o); assertTrue("Besedilo 5" in p.besedilo, o); assertEquals(ne, p.opozorila, o)
        }
        val arabsko = d("<w:sz w:val=\"24\"/><w:szCs w:val=\"2\"/>", "Latin مرحبا")
        assertTrue("Latin" in arabsko.besedilo && "مرحبا" !in arabsko.besedilo, arabsko.besedilo); assertEquals(setOf(OpozoriloDokumenta.SKRITO), arabsko.opozorila)
        for (rtl in listOf("<w:rtl/>", "<w:cs/>")) {
            val desno = d("$rtl<w:sz w:val=\"2\"/><w:szCs w:val=\"24\"/>", "Latin 6")
            assertTrue("Latin 6" in desno.besedilo, desno.besedilo); assertEquals(ne, desno.opozorila, rtl)
        }
        val levo = d("<w:sz w:val=\"2\"/><w:szCs w:val=\"24\"/>", "Latin 6")
        assertTrue("Latin 6" !in levo.besedilo, levo.besedilo); assertEquals(setOf(OpozoriloDokumenta.SKRITO), levo.opozorila)
        // ODT
        fun o(lastnosti: String, t: String) = prebran(odf("text", "<office:automatic-styles><style:style style:name='A' style:family='text'><style:text-properties $lastnosti/>" +
            "</style:style></office:automatic-styles><office:body><office:text><text:p>Vidno<text:span text:style-name='A'>$t</text:span></text:p></office:text></office:body>"))
        for (l in listOf("fo:font-size='12pt'", "fo:font-size='50%'", "style:font-size-asian='10.5pt' style:font-size-complex='12pt'", "fo:color='#000000' loext:opacity='50%'",
                "style:text-scale='100%'"))
            assertEquals(emptySet(), o(l, "Latin 7").opozorila, l)
        for (l in listOf("fo:font-size='2pt'", "fo:font-size='97pt'", "fo:font-size='velika'", "style:font-size-asian='40%'", "style:text-scale='40%'",
                "style:text-scale='300%'", "loext:opacity='100%'")) {
            val p = o(l, "Latin 7"); assertTrue("Latin 7" in p.besedilo, l); assertEquals(ne, p.opozorila, l)
        }
        val azijsko = o("style:font-size-asian='1pt'", "Latin 8 漢字")
        assertTrue("Latin 8" in azijsko.besedilo && "漢字" !in azijsko.besedilo, azijsko.besedilo); assertEquals(setOf(OpozoriloDokumenta.SKRITO), azijsko.opozorila)
        val kompleksno = o("style:font-size-complex='1pt'", "Latin 9 مرحبا")
        assertTrue("Latin 9" in kompleksno.besedilo && "مرحبا" !in kompleksno.besedilo, kompleksno.besedilo); assertEquals(setOf(OpozoriloDokumenta.SKRITO), kompleksno.opozorila)
        val vidno = o("fo:font-size='1pt' style:font-size-asian='12pt'", "漢字")
        assertTrue("漢字" in vidno.besedilo, vidno.besedilo); assertEquals(emptySet(), vidno.opozorila)
    }

    /**
     * Merilo tocke 3 (usklajevalec 22. 12.): navaden dokument je brez NEPREVERJENO in SKRITO. Dvanajst dokumentov (dopis, racun s tabelo,
     * zivljenjepis, seznam, glava in noga z opombo, slika in dva jezika): DOCX sestavljeni po Wordu 365, ODT iz LibreOffice 24.2.
     */
    @Test fun `navadni dokumenti so brez NEPREVERJENO in SKRITO`() {
        val vsebina = mapOf("1-dopis" to listOf("Zadeva: ponudba za vzdrževanje", "Ana Novak, vodja prodaje"), "2-racun" to listOf("Pregled sistema", "275,50 EUR"),
            "3-zivljenjepis" to listOf("Gimnazija Bežigrad", "2020–danes"), "4-seznam" to listOf("zbrati podatke prodaje", "Rok za vse naloge"),
            "5-glava-noga-opomba" to listOf("[glava]", "Interno poročilo", "Podatki do 30. 11. 2026."), "6-slika-dva-jezika" to listOf("Pisarna bo med prazniki", "The office will be closed"))
        val izidi = vsebina.keys.flatMap { listOf("$it.docx", "$it.odt") }.map { it to prebran(vzorec("navadni/$it")) }
        for ((f, p) in izidi) println("NAVADNI $f: oznake ${p.opozorila.map { it.name }.sorted()}, znakov ${p.besedilo.length}")
        for ((f, p) in izidi) for (x in vsebina.getValue(f.substringBeforeLast('.'))) assertTrue(x in p.besedilo, "$f: $x\n${p.besedilo}")
        assertEquals(emptyList(), izidi.filter { (_, p) -> OpozoriloDokumenta.NEPREVERJENO in p.opozorila || OpozoriloDokumenta.SKRITO in p.opozorila }
            .map { (f, p) -> "$f ${p.opozorila}" })
    }

    /**
     * Odnos med neskodljivimi obmocji (tocka 3): robova skupaj najvec pol strani, besedilo z najvecjim zamikom ali tabulatorjem vsaj 1 cm pred
     * robom strani, tabela ne seze cez stran, viseci zamik ne seze cez levi rob. Vsaka meja z obeh strani; vrednosti so v obmocjih.
     */
    @Test fun `obmocja strani, zamika in tabele v odnosu do strani`() {
        fun d(sekcija: String, pPr: String = "", pred: String = "") =
            prebran(docx(dokument("$pred<w:p>${if (pPr.isEmpty()) "" else "<w:pPr>$pPr</w:pPr>"}${tek("", "Besedilo 5")}</w:p><w:sectPr>$sekcija</w:sectPr>"))).opozorila
        fun stran(w: Int, l: Int, r: Int = l, h: Int = 16838, t: Int = 1417, b: Int = t) =
            "<w:pgSz w:w=\"$w\" w:h=\"$h\"/><w:pgMar w:top=\"$t\" w:right=\"$r\" w:bottom=\"$b\" w:left=\"$l\" w:header=\"708\" w:footer=\"708\" w:gutter=\"0\"/>"
        val brez = emptySet<OpozoriloDokumenta>()
        val dvom = setOf(OpozoriloDokumenta.NEPREVERJENO)
        // robova: levi in desni skupaj najvec pol sirine, zgornji in spodnji pol visine
        assertEquals(brez, d(stran(11906, 2970))); assertEquals(dvom, d(stran(11906, 2980)))
        assertEquals(brez, d(stran(11906, 1417, t = 4200))); assertEquals(dvom, d(stran(11906, 1417, t = 4220)))
        // zamik in tabulator: zacetek besedila vsaj 1 cm pred desnim robom strani (stran 400 pt, levi rob 50 pt)
        assertEquals(brez, d(stran(8000, 1000), "<w:ind w:left=\"6400\"/>")); assertEquals(dvom, d(stran(8000, 1000), "<w:ind w:left=\"6480\"/>"))
        assertEquals(brez, d(stran(8000, 1000), "<w:ind w:left=\"5000\" w:firstLine=\"1400\"/>")); assertEquals(dvom, d(stran(8000, 1000), "<w:ind w:left=\"5200\" w:firstLine=\"1400\"/>"))
        assertEquals(brez, d(stran(8000, 1000), "<w:tabs><w:tab w:val=\"right\" w:pos=\"6400\"/></w:tabs>"))
        assertEquals(dvom, d(stran(8000, 1000), "<w:tabs><w:tab w:val=\"right\" w:pos=\"6480\"/></w:tabs>"))
        // viseci in negativni zamik ne sezeta cez levi rob (15 pt)
        assertEquals(brez, d(stran(11906, 300), "<w:ind w:left=\"0\" w:hanging=\"280\"/>")); assertEquals(dvom, d(stran(11906, 300), "<w:ind w:left=\"0\" w:hanging=\"320\"/>"))
        assertEquals(brez, d(stran(11906, 300), "<w:ind w:left=\"-280\"/>")); assertEquals(dvom, d(stran(11906, 300), "<w:ind w:left=\"-320\"/>"))
        // tabela: vsota stolpcev, sirina celice in tabele, zamik tabele; odstotek najvec 100
        fun tabela(tblPr: String, stolpci: List<Int>, tcPr: String = "") = "<w:tbl><w:tblPr>$tblPr</w:tblPr><w:tblGrid>${stolpci.joinToString("") { "<w:gridCol w:w=\"$it\"/>" }}</w:tblGrid>" +
            "<w:tr>${stolpci.joinToString("") { "<w:tc><w:tcPr>$tcPr</w:tcPr><w:p>${tek("", "Celica")}</w:p></w:tc>" }}</w:tr></w:tbl>"
        val a4 = stran(11906, 1417)
        assertEquals(brez, d(a4, pred = tabela("", listOf(5200, 5200)))); assertEquals(dvom, d(a4, pred = tabela("", listOf(5300, 5300))))
        assertEquals(brez, d(a4, pred = tabela("", listOf(5000), "<w:tcW w:w=\"10400\" w:type=\"dxa\"/>")))
        assertEquals(dvom, d(a4, pred = tabela("", listOf(5000), "<w:tcW w:w=\"10600\" w:type=\"dxa\"/>")))
        assertEquals(brez, d(a4, pred = tabela("<w:tblW w:w=\"10400\" w:type=\"dxa\"/>", listOf(5000)))); assertEquals(dvom, d(a4, pred = tabela("<w:tblW w:w=\"10600\" w:type=\"dxa\"/>", listOf(5000))))
        assertEquals(brez, d(a4, pred = tabela("<w:tblW w:w=\"5000\" w:type=\"pct\"/>", listOf(5000)))); assertEquals(dvom, d(a4, pred = tabela("<w:tblW w:w=\"5050\" w:type=\"pct\"/>", listOf(5000))))
        assertEquals(brez, d(a4, pred = tabela("<w:tblInd w:w=\"-1400\" w:type=\"dxa\"/>", listOf(5000)))); assertEquals(dvom, d(a4, pred = tabela("<w:tblInd w:w=\"-1440\" w:type=\"dxa\"/>", listOf(5000))))
        assertEquals(brez, d(a4, pred = tabela("<w:tblInd w:w=\"1000\" w:type=\"dxa\"/>", listOf(4700, 4700))))
        assertEquals(dvom, d(a4, pred = tabela("<w:tblInd w:w=\"1000\" w:type=\"dxa\"/>", listOf(4800, 4800))))
        // stolpci odseka: en stolpec je brez oznake, vec stolpcev (w:num ali vec w:col) je dvom, ker telefon sirin stolpcev ne racuna
        assertEquals(brez, d(a4 + "<w:cols w:space=\"708\"/>")); assertEquals(dvom, d(a4 + "<w:cols w:num=\"2\" w:space=\"708\"/>"))
        assertEquals(dvom, d(a4 + "<w:cols w:equalWidth=\"0\" w:space=\"708\"><w:col/><w:col/></w:cols>"))
        // celice (tabela brez mreze, ker je stolpec mreze vsaj 0,5 cm): vsaka vrsta zase, na celico vsaj 10,8 pt (robova celice) v sirini besedila (A4: 453,6 pt)
        fun vrste(n: Int, celic: Int) = "<w:tbl><w:tblPr></w:tblPr>" +
            "<w:tr>${"<w:tc><w:p>${tek("", "C")}</w:p></w:tc>".repeat(celic)}</w:tr>".repeat(n) + "</w:tbl>"
        assertEquals(brez, d(a4, pred = vrste(3, 41))); assertEquals(dvom, d(a4, pred = vrste(1, 43)))
        // ODT: robovi strani, zamik odstavka in viseca prva vrstica
        fun o(postavitev: String, odstavek: String = "") = prebran(odf("text", "<office:automatic-styles><style:style style:name='P' style:family='paragraph'><style:paragraph-properties $odstavek/>" +
            "</style:style></office:automatic-styles><office:body><office:text><text:p text:style-name='P'>Besedilo 6</text:p></office:text></office:body>",
            "<office:automatic-styles><style:page-layout style:name='pm1'><style:page-layout-properties $postavitev/></style:page-layout></office:automatic-styles>" +
                "<office:master-styles><style:master-page style:name='Standard' style:page-layout-name='pm1'/></office:master-styles>")).opozorila
        fun strOdt(w: String, l: String) = "fo:page-width='$w' fo:page-height='29.7cm' fo:margin-top='2cm' fo:margin-bottom='2cm' fo:margin-left='$l' fo:margin-right='$l'"
        assertEquals(brez, o(strOdt("21cm", "5.2cm"))); assertEquals(dvom, o(strOdt("21cm", "5.3cm")))
        assertEquals(brez, o(strOdt("14cm", "2cm"), "fo:margin-left='10.9cm'")); assertEquals(dvom, o(strOdt("14cm", "2cm"), "fo:margin-left='11.1cm'"))
        assertEquals(brez, o(strOdt("21cm", "0.5cm"), "fo:text-indent='-0.45cm'")); assertEquals(dvom, o(strOdt("21cm", "0.5cm"), "fo:text-indent='-0.6cm'"))
        // ODT: lega tabulatorja je od zamika odstavka (LibreOffice privzeto); desni tabulator: zamik + lega do 1 cm pred robom strani (stran 14 cm, rob 2 cm)
        fun tabOdt(zamik: String) = prebran(odf("text", "<office:automatic-styles><style:style style:name='P' style:family='paragraph'><style:paragraph-properties fo:margin-left='$zamik'>" +
            "<style:tab-stops><style:tab-stop style:position='2cm' style:type='right'/></style:tab-stops></style:paragraph-properties></style:style></office:automatic-styles>" +
            "<office:body><office:text><text:p text:style-name='P'>Besedilo 7</text:p></office:text></office:body>",
            "<office:automatic-styles><style:page-layout style:name='pm1'><style:page-layout-properties ${strOdt("14cm", "2cm")}/></style:page-layout></office:automatic-styles>" +
                "<office:master-styles><style:master-page style:name='Standard' style:page-layout-name='pm1'/></office:master-styles>")).opozorila
        assertEquals(brez, tabOdt("8cm")); assertEquals(dvom, tabOdt("9.5cm"))
    }

    /**
     * Polje DOCX (tocka 3): samo stevilka strani v glavi ali nogi brez preklopov s stevilko v izidu je brez oznake; drugo polje, stevilka strani v
     * telesu (stevila strani telefon ne pozna) in nezakljuceno polje so NEPREVERJENO.
     */
    @Test fun `stevilka strani v nogi je neskodljivo polje, drugo polje je NEPREVERJENO`() {
        fun polje(koda: String, izid: String, konec: Boolean = true) = "<w:p>${tek("", "Stran ")}<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r>" +
            "<w:r><w:instrText xml:space=\"preserve\">$koda</w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>${tek("", izid)}" +
            (if (konec) "<w:r><w:fldChar w:fldCharType=\"end\"/></w:r>" else "") + "</w:p>"
        fun noga(koda: String, izid: String, konec: Boolean = true) = prebran(docx(dokument("<w:p>${tek("", "Telo")}</w:p>${sekcija("footer1")}"),
            "word/footer1.xml" to "<w:ftr$imenskiProstori>${polje(koda, izid, konec)}</w:ftr>".toByteArray())).opozorila
        val dvom = setOf(OpozoriloDokumenta.NEPREVERJENO)
        // kot racunalnik (presodiPolje, vrsta »stran«): stevilka v izidu je vidna tudi s preklopi oblike in pri PAGEREF
        for (k in listOf(" PAGE ", " PAGE  \\* MERGEFORMAT ", "NUMPAGES \\* Arabic", " SECTIONPAGES ", " PAGE \\* roman ", " PAGE \\# \"00\" ", " PAGEREF x "))
            assertEquals(emptySet(), noga(k, "12"), k)
        for (k in listOf(" DATE ", " IF 1 = 1 \"a\" ", " MACROBUTTON x ")) assertEquals(dvom, noga(k, "12"), k)
        assertEquals(dvom, noga(" PAGE ", "SKRITO NAVODILO"))
        assertEquals(dvom, noga(" PAGE ", "12", konec = false))
        assertEquals(dvom, prebran(telo(polje(" NUMPAGES ", "900"))).opozorila, "stevilka strani v telesu")
    }

    /** ODT (tocka 4): shranjena stevilka strani, ki ni stevilka, in naslov iz lastnosti dokumenta sta NEPREVERJENO (program pokaze drugo). */
    @Test fun `stevilka strani in naslov ODT z drugim besedilom sta NEPREVERJENO`() {
        fun o(p: String) = prebran(odf("text", "<office:body><office:text><text:p>Stran $p</text:p></office:text></office:body>")).opozorila
        assertEquals(emptySet(), o("<text:page-number>3</text:page-number> od <text:page-count>12</text:page-count>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), o("<text:page-number>SKRITO NAVODILO</text:page-number>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), o("<text:page-count>dvanajst</text:page-count>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), o("<text:title>Pogodba</text:title>"))
    }

    /** Besedilo v polju lika ostane dvom (lik je izjema z oznako), ce je obseg lika ali okvirja v obmocju slike v vrstici. */
    @Test fun `polje v liku v vrstici ostane NEPREVERJENO, slika v vrstici ni oznaka`() {
        val polje = "<w:txbxContent><w:p>${tek("", "V polju")}</w:p></w:txbxContent>"
        for (lik in listOf("<w:drawing><wp:inline><wp:extent cx=\"952500\" cy=\"200000\"/><a:graphic><a:graphicData><wps:wsp><wps:txbx>$polje</wps:txbx></wps:wsp>" +
                "</a:graphicData></a:graphic></wp:inline></w:drawing>", "<w:pict><v:shape style=\"width:75pt;height:10pt\"><v:textbox>$polje</v:textbox></v:shape></w:pict>")) {
            val p = prebran(telo("<w:p>${tek("", "Vidno")}<w:r>$lik</w:r></w:p>"))
            assertTrue("V polju" in p.besedilo, p.besedilo); assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), p.opozorila, lik)
        }
        fun okvir(vsebina: String) = prebran(odf("text", "<office:body><office:text><text:p>Vidno<draw:frame text:anchor-type='as-char' svg:width='2cm' svg:height='0.5cm' draw:z-index='0'>" +
            "$vsebina</draw:frame></text:p></office:text></office:body>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), okvir("<draw:text-box><text:p>V okvirju</text:p></draw:text-box>").opozorila)
        assertEquals(emptySet(), okvir("<draw:image xlink:href='Pictures/a.png'/>").opozorila)
    }

    @Test fun `neznana lastnost velja za besedilo, na katero se nanasa`() {
        val slogi = "word/styles.xml" to ("<w:styles$imenskiProstori><w:style w:type=\"character\" w:styleId=\"Rabljen\"><w:rPr><w:nekaj/></w:rPr></w:style>" +
            "<w:style w:type=\"character\" w:styleId=\"Nerabljen\"><w:rPr><w:nekaj/></w:rPr></w:style></w:styles>").toByteArray()
        val rabljen = "<w:r><w:rPr><w:rStyle w:val=\"Rabljen\"/></w:rPr><w:t>Vidno</w:t></w:r>"
        assertEquals(emptySet(), prebran(docx(dokument("<w:p>${tek("", "Vidno")}</w:p>"), slogi)).opozorila, "neuporabljen slog")
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), prebran(docx(dokument("<w:p>$rabljen</w:p>"), slogi)).opozorila, "uporabljen slog")
        // skrit tek z neznano lastnostjo ostane skrit; celica z neznano lastnostjo brez besedila ni oznaka
        assertEquals(setOf(OpozoriloDokumenta.SKRITO), prebran(telo("<w:p>${tek("<w:vanish/><w:nekaj/>", "SKRITO")}${tek("", "Vidno")}</w:p>")).opozorila)
        assertEquals(emptySet(), prebran(telo("<w:tbl><w:tr><w:tc><w:tcPr><w:nekaj/></w:tcPr><w:p/></w:tc><w:tc><w:p>${tek("", "Vidno")}</w:p></w:tc></w:tr></w:tbl>")).opozorila)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), prebran(telo("<w:tbl><w:tr><w:tc><w:tcPr><w:nekaj/></w:tcPr><w:p>${tek("", "Vidno")}</w:p></w:tc></w:tr></w:tbl>")).opozorila)
        // neznana lastnost odstavka velja za njegovo besedilo, ne za sosednji odstavek; prazen tak odstavek ni oznaka
        assertEquals(emptySet(), prebran(telo("<w:p><w:pPr><w:nekaj/></w:pPr></w:p><w:p>${tek("", "Vidno")}</w:p>")).opozorila)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), prebran(telo("<w:p><w:pPr><w:nekaj/></w:pPr>${tek("", "Vidno")}</w:p>")).opozorila)
        // tabela in vrstica: neznana lastnost velja za njuno besedilo, ne za besedilo za tabelo; vrstica samo zase
        fun tabela(x: String) = prebran(telo("<w:tbl>$x</w:tbl><w:p>${tek("", "Za tabelo")}</w:p>")).opozorila
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), tabela("<w:tblPr><w:nekaj/></w:tblPr><w:tr>${celica("V tabeli")}</w:tr>"))
        assertEquals(emptySet(), tabela("<w:tblPr><w:nekaj/></w:tblPr><w:tr><w:tc><w:p/></w:tc></w:tr>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), tabela("<w:tr><w:trPr><w:nekaj/></w:trPr>${celica("Prva vrstica")}</w:tr>"))
        assertEquals(emptySet(), tabela("<w:tr><w:trPr><w:nekaj/></w:trPr><w:tc><w:p/></w:tc></w:tr><w:tr>${celica("Druga vrstica")}</w:tr>"))
        // pravila pod dolocenim starsem (w:tcMar/w:top) prevladajo; isti element pod drugim starsem (w:pBdr) ima svoja, tudi v predpomnilniku
        fun robCelice(rob: String, pred: String = "") =
            prebran(telo("$pred<w:tbl><w:tr><w:tc><w:tcPr><w:tcMar>$rob</w:tcMar></w:tcPr><w:p>${tek("", "V celici")}</w:p></w:tc></w:tr></w:tbl>")).opozorila
        assertEquals(emptySet(), robCelice("<w:top w:w=\"100\" w:type=\"dxa\"/>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), robCelice("<w:top w:w=\"5000\" w:type=\"dxa\"/>"))
        assertEquals(emptySet(), robCelice("<w:top w:w=\"100\" w:type=\"dxa\"/>", "<w:p><w:pPr><w:pBdr><w:top w:w=\"100\" w:type=\"dxa\"/></w:pBdr></w:pPr></w:p>"))
        // lik: neznana lastnost velja za besedilo lika, tudi ce je za njim (wps:bodyPr, wp14 za a:graphic); lik brez besedila ni oznaka
        val zWp14 = "$imenskiProstori xmlns:wp14=\"http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing\""
        val vPolju = "<wps:txbx><w:txbxContent><w:p>${tek("", "V polju")}</w:p></w:txbxContent></wps:txbx>"
        fun lik(spPr: String = "", bodyPr: String = "<wps:bodyPr/>", za: String = "", besedilo: String = vPolju) = prebran(docx(dokument(
            "<w:p>${tek("", "Vidno")}<w:r><w:drawing><wp:anchor distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\" simplePos=\"0\" relativeHeight=\"1\" behindDoc=\"0\" " +
                "locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\"><wp:simplePos x=\"0\" y=\"0\"/><wp:positionH relativeFrom=\"column\"><wp:posOffset>0</wp:posOffset>" +
                "</wp:positionH><wp:positionV relativeFrom=\"paragraph\"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx=\"2540000\" cy=\"900000\"/>" +
                "<wp:wrapSquare wrapText=\"bothSides\"/><wp:docPr id=\"1\" name=\"Polje 1\"/><a:graphic><a:graphicData uri=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\">" +
                "<wps:wsp><wps:cNvSpPr txBox=\"1\"/><wps:spPr><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>$spPr</wps:spPr>$besedilo$bodyPr</wps:wsp></a:graphicData>" +
                "</a:graphic>$za</wp:anchor></w:drawing></w:r></w:p>", zWp14))).opozorila
        // lege likov telefon ne racuna: besedilo v liku ima oznako vedno, zato neznane lastnosti ne more zakriti
        val dvomLika = setOf(OpozoriloDokumenta.NEPREVERJENO)
        assertEquals(dvomLika, lik(), "besedilo v sidranem liku")
        assertEquals(dvomLika, lik(spPr = "<a:nekaj/>", bodyPr = "<wps:bodyPr nekaj=\"1\"/>"), "neznana lastnost lika")
        assertEquals(dvomLika, lik(za = "<wp14:sizeRelH relativeFrom=\"margin\"><wp14:pctWidth>300000</wp14:pctWidth></wp14:sizeRelH>"), "wp14 zunaj obsega")
        assertEquals(lik(besedilo = ""), lik(spPr = "<a:nekaj/>", besedilo = ""), "lik brez besedila")
        assertEquals(dvomLika, prebran(telo("<w:p>${tek("", "Vidno")}<w:r><w:pict><v:shape id=\"s1\" style=\"width:200pt;height:40pt;mso-width-percent:5000\"><v:textbox><w:txbxContent>" +
            "<w:p>${tek("", "V polju")}</w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>")).opozorila, "lik VML")
        // stare lastnosti sledene spremembe (w:rPrChange) ne veljajo: neznano v njih ni dvom
        fun staro(x: String) = prebran(telo("<w:p><w:r><w:rPr><w:rPrChange w:id=\"1\" w:author=\"a\"><w:rPr>$x</w:rPr></w:rPrChange></w:rPr><w:t>Vidno</w:t></w:r></w:p>")).opozorila
        assertEquals(staro(""), staro("<w:nekaj/>"))
        // stevilcenje: neznano v ravni velja za ostevilcene odstavke te ravni; za </w:lvl> (zunaj ravni) za cel dokument
        fun stevilcenje(x: String) = "word/numbering.xml" to "<w:numbering$imenskiProstori><w:abstractNum w:abstractNumId=\"0\">$x</w:abstractNum></w:numbering>".toByteArray()
        val navaden = dokument("<w:p>${tek("", "Vidno")}</w:p>")
        assertEquals(emptySet(), prebran(docx(navaden, stevilcenje("<w:lvl w:ilvl=\"0\"><w:nekaj/></w:lvl>"))).opozorila, "neznano v neuporabljeni ravni")
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), prebran(docx(navaden, stevilcenje("<w:lvl w:ilvl=\"0\"><w:numFmt w:val=\"decimal\"/></w:lvl><w:nekaj/>"))).opozorila, "neznano za ravnijo")
        // ODT: neznana lastnost neuporabljenega sloga ni oznaka, neznan element v telesu je
        val sl = "<office:automatic-styles><style:style style:name='N' style:family='text'><style:text-properties style:nekaj='1'/></style:style></office:automatic-styles>"
        assertEquals(emptySet(), prebran(odf("text", "$sl<office:body><office:text><text:p>Vidno</text:p></office:text></office:body>")).opozorila)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), prebran(odf("text", "$sl<office:body><office:text><text:p><text:span text:style-name='N'>Vidno</text:span></text:p></office:text></office:body>")).opozorila)
        // slog risbe in celice: dvom na mestu uporabe (okvir, celica), neuporabljen slog ni oznaka
        val g = "<office:automatic-styles><style:style style:name='G' style:family='graphic'><style:graphic-properties draw:nekaj='1'/></style:style>" +
            "<style:style style:name='C' style:family='table-cell'><style:table-cell-properties style:nekaj='1'/></style:style></office:automatic-styles>"
        fun odt(t: String) = prebran(odf("text", "$g<office:body><office:text>$t</office:text></office:body>")).opozorila
        assertEquals(emptySet(), odt("<text:p>Vidno<draw:frame><draw:text-box><text:p>V okvirju</text:p></draw:text-box></draw:frame></text:p>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), odt("<text:p>Vidno<draw:frame draw:style-name='G'><draw:text-box><text:p>V okvirju</text:p></draw:text-box></draw:frame></text:p>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), odt("<table:table><table:table-row><table:table-cell table:style-name='C'><text:p>Vidno</text:p></table:table-cell></table:table-row></table:table>"))
        // privzeti slog risbe velja za vse okvirje; neznano zunaj slogov velja za cel dokument
        val okvir = "<office:body><office:text><text:p>Vidno<draw:frame><draw:text-box><text:p>V okvirju</text:p></draw:text-box></draw:frame></text:p></office:text></office:body>"
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), prebran(odf("text", okvir,
            "<office:styles><style:default-style style:family='graphic'><style:graphic-properties draw:nekaj='1'/></style:default-style></office:styles>")).opozorila)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), prebran(odf("text", "<office:automatic-styles><style:nekaj/></office:automatic-styles>$okvir")).opozorila)
        // vsebina glav neuporabljene glavne strani se ne bere in ni oznaka (vsebino glav bere telo, ne slogi)
        val glave = "<office:master-styles><style:master-page style:name='Standard' style:page-layout-name='pm1'/><style:master-page style:name='Nerabljena' " +
            "style:page-layout-name='pm1'><style:header><text:p><text:nekaj/>Glava</text:p></style:header></style:master-page></office:master-styles>"
        assertEquals(emptySet(), prebran(odf("text", "<office:body><office:text><text:p>Vidno</text:p></office:text></office:body>", glave)).opozorila)
    }

    @Test fun `skritost iz slogov DOCX in ODT`() {
        val slogi = "word/styles.xml" to ("<w:styles$imenskiProstori><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val=\"22\"/></w:rPr></w:rPrDefault></w:docDefaults>" +
            "<w:style w:styleId=\"Skrit\"><w:rPr><w:vanish/></w:rPr></w:style><w:style w:styleId=\"Otrok\"><w:basedOn w:val=\"Skrit\"/></w:style>" +
            "<w:style w:styleId=\"Bel\"><w:rPr><w:color w:val=\"FFFFFF\"/></w:rPr></w:style><w:style w:styleId=\"Temen\"><w:pPr><w:shd w:fill=\"000000\"/></w:pPr></w:style>" +
            "<w:style w:styleId=\"Z1\"><w:basedOn w:val=\"Z2\"/></w:style><w:style w:styleId=\"Z2\"><w:basedOn w:val=\"Z1\"/></w:style></w:styles>").toByteArray()
        fun r(slog: String, t: String, d: String = "") = "<w:r><w:rPr><w:rStyle w:val=\"$slog\"/>$d</w:rPr><w:t>$t</w:t></w:r>"
        val p = prebran(docx(dokument("<w:p>${r("Otrok", "SKRITO1")}${r("Z1", "VIDNO2")}${r("Otrok", "VIDNO3", "<w:vanish w:val=\"0\"/>")}</w:p>" +
            "<w:p><w:pPr><w:pStyle w:val=\"Bel\"/></w:pPr>${tek("", "SKRITO2")}</w:p><w:p><w:pPr><w:pStyle w:val=\"Temen\"/></w:pPr>${r("Bel", "VIDNO1")}</w:p>"), slogi))
        assertTrue(listOf("VIDNO1", "VIDNO2", "VIDNO3").all { it in p.besedilo } && "SKRITO" !in p.besedilo, p.besedilo)
        val privzeto = "word/styles.xml" to "<w:styles$imenskiProstori><w:docDefaults><w:rPrDefault><w:rPr><w:color w:val=\"FFFFFF\"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>".toByteArray()
        assertEquals(RazlogPriponke.PRAZEN_DOKUMENT, zavrnjen(docx(dokument("<w:p>${tek("", "SKRITO")}</w:p>"), privzeto)))
        // ODT: imenovani slogi s starsem, samodejni slog z imenovanim starsem
        val sl = "<office:styles><style:style style:name='Skrit' style:family='text'><style:text-properties text:display='none'/></style:style>" +
            "<style:style style:name='Otrok' style:family='text' style:parent-style-name='Skrit'/></office:styles>"
        val o = prebran(odf("text", "<office:automatic-styles><style:style style:name='T9' style:family='text' style:parent-style-name='Otrok'/></office:automatic-styles>" +
            "<office:body><office:text><text:p>Vidno<text:span text:style-name='Otrok'>SKRITO1</text:span><text:span text:style-name='T9'>SKRITO2</text:span></text:p></office:text></office:body>", sl))
        assertTrue("Vidno" in o.besedilo && "SKRITO" !in o.besedilo, o.besedilo)
    }

    @Test fun `ODT glave samo uporabljene strani`() {
        fun sl(naslednja: String = "") = "<office:master-styles><style:master-page style:name='Drugi'><style:header><text:p>NEUPORABLJENA</text:p></style:header></style:master-page>" +
            "<style:master-page style:name='Standard'$naslednja><style:header><text:p>GLAVA1</text:p></style:header></style:master-page></office:master-styles>"
        val telo = "<office:body><office:text><text:p>Telo</text:p></office:text></office:body>"
        val t = besedilo(odf("text", telo, sl()))
        assertTrue("[glava]\nGLAVA1" in t && "NEUPORABLJENA" !in t, t)
        // naslednja stran (style:next-style-name) je uporabljena
        assertTrue("NEUPORABLJENA" in besedilo(odf("text", telo, sl(" style:next-style-name='Drugi'"))))
        val oba = besedilo(odf("text", "<office:automatic-styles><style:style style:name='P1' style:family='paragraph' style:master-page-name='Drugi'/></office:automatic-styles>" +
            "<office:body><office:text><text:p>Telo</text:p><text:p text:style-name='P1'>Drugo</text:p></office:text></office:body>", sl()))
        assertTrue("GLAVA1" in oba && "NEUPORABLJENA" in oba, oba)
    }

    @Test fun `gnezden tek ne ponastavi skritosti, lastnosti za besedilom veljajo`() {
        val t = besedilo(telo("<w:p>${tek("", "Vidno")}<w:r><w:rPr><w:vanish/></w:rPr><w:t>SKRITO1</w:t><mc:AlternateContent><mc:Choice Requires=\"wps\"><w:drawing><w:txbxContent>" +
            "<w:p><w:r><w:t>SKRITO2</w:t></w:r></w:p></w:txbxContent></w:drawing></mc:Choice></mc:AlternateContent><w:t>SKRITO3</w:t></w:r><w:r><w:t>SKRITO4</w:t><w:rPr><w:vanish/></w:rPr></w:r></w:p>"))
        assertTrue("Vidno" in t && "SKRITO" !in t, t)
    }

    @Test fun `nevidni znaki ne gredo modelu, tudi iz TXT`() {
        val t = besedilo(telo("<w:p><w:r><w:t>A\u200BB\u202EC&#0;D\uDB40\uDC41E\u0007F\u00ADG</w:t></w:r></w:p>"))
        assertTrue(t.startsWith("ABCDEFG"), t)
        // izpust se pove modelu (pravilo 6), besedilo pred opombo je cisto
        assertEquals("XYZ\n\tW\n[${OpozoriloDokumenta.SKRITO.zaModel}]", assertIs<PripravljenaPriponka.Besedilna>(pripravi("a.txt", "X\u200BY\u0007Z\n\tW".toByteArray())).besedilo)
        // pravo besedilo ostane: emoji z ZWJ, perzijsko z ZWNJ, arabsko z ALM, smerne oznake, variacijski izbirniki
        val pravo = "\uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC67 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645 \u061C\u0645\u0631\u062D\u0628\u0627 \u200F\u05D0\u200E \u2764\uFE0F \u845B\uDB40\uDD00"
        assertEquals(pravo, brezNevidnih(pravo))
        // prepisi in izolati smeri, oznake, presledki nic sirine in BOM izginejo
        assertEquals("ab", brezNevidnih("a\u202A\u202E\u2066\u2069\uDB40\uDC41\uDB40\uDC7F\u200B\u2060\u2064\uFEFFb"))
    }

    @Test fun `paket po zgledu Worda se bere kot besedilo`() {
        // rocno sestavljen po obliki, ki jo pise Word (prave datoteke Word v repozitoriju ni): vsi imenski prostori, mc:Ignorable, w14:paraId,
        // polje z besedilom v mc:AlternateContent, locilni opombi, komentar in sledena sprememba
        val prostori = " xmlns:wpc=\"http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas\" xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\"" +
            " xmlns:o=\"urn:schemas-microsoft-com:office:office\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"" +
            " xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\" xmlns:v=\"urn:schemas-microsoft-com:vml\"" +
            " xmlns:wp14=\"http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\"" +
            " xmlns:w10=\"urn:schemas-microsoft-com:office:word\" xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"" +
            " xmlns:w14=\"http://schemas.microsoft.com/office/word/2010/wordml\" xmlns:w15=\"http://schemas.microsoft.com/office/word/2012/wordml\"" +
            " xmlns:wpg=\"http://schemas.microsoft.com/office/word/2010/wordprocessingGroup\" xmlns:wps=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\"" +
            " mc:Ignorable=\"w14 w15 wp14\""
        fun p(t: String) = "<w:p w14:paraId=\"1A2B3C4D\" w14:textId=\"77777777\" w:rsidR=\"00A1\" w:rsidRDefault=\"00A1\"><w:r><w:t xml:space=\"preserve\">$t</w:t></w:r></w:p>"
        val okvir = "<w:txbxContent>${p("Okvir 5")}</w:txbxContent>"
        val telo = p("Ponudba 1.234,56 EUR") + "<w:p><w:r><w:t>Vrata</w:t></w:r><w:r><w:footnoteReference w:id=\"1\"/></w:r><w:commentRangeStart w:id=\"0\"/><w:ins w:id=\"3\" w:author=\"A\"><w:r><w:t> nova</w:t></w:r></w:ins>" +
            "<w:r><mc:AlternateContent><mc:Choice Requires=\"wps\"><w:drawing><wp:anchor><wp:extent cx=\"1828800\" cy=\"457200\"/><a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData><wps:wsp><wps:txbx>$okvir</wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>" +
            "<mc:Fallback><w:pict><v:shape><v:textbox>$okvir</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>" +
            "<w:sectPr w:rsidR=\"00A1\"><w:headerReference w:type=\"default\" r:id=\"rId7\"/><w:footerReference w:type=\"default\" r:id=\"rId8\"/><w:pgSz w:w=\"11906\" w:h=\"16838\"/></w:sectPr>"
        fun del(koren: String, t: String) = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\r\n<w:$koren$prostori>$t</w:$koren>".toByteArray()
        val b = zip(tipi, "_rels/.rels" to rel(Triple("rId1", "officeDocument", "word/document.xml")), "docProps/app.xml" to "<Properties><Application>Microsoft Office Word</Application></Properties>".toByteArray(),
            "word/document.xml" to del("document", "<w:body>$telo</w:body>"),
            "word/_rels/document.xml.rels" to rel(Triple("rId7", "header", "header1.xml"), Triple("rId8", "footer", "footer1.xml"), Triple("rId9", "footnotes", "footnotes.xml"), Triple("rId10", "comments", "comments.xml"), Triple("rId1", "styles", "styles.xml")),
            "word/header1.xml" to del("hdr", p("Racun 17")), "word/footer1.xml" to del("ftr", p("IBAN")), "word/styles.xml" to del("styles", "<w:docDefaults/>"),
            "word/footnotes.xml" to del("footnotes", "<w:footnote w:type=\"separator\" w:id=\"-1\"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id=\"1\">${p("Velja 30 dni")}</w:footnote>"),
            "word/comments.xml" to del("comments", "<w:comment w:id=\"0\">${p("KOMENTAR")}</w:comment>"))
        val t = prebran(b)
        for (x in listOf("Ponudba 1.234,56 EUR", "Vrata nova", "[glava]\nRacun 17", "[noga]\nIBAN", "Velja 30 dni")) assertTrue(x in t.besedilo, "$x\n${t.besedilo}")
        assertEquals(1, t.besedilo.split("Okvir 5").size - 1, t.besedilo); assertFalse("KOMENTAR" in t.besedilo)
        assertEquals(setOf(OpozoriloDokumenta.PREGLED), t.opozorila)
    }

    @Test fun `skritost iz slogov tabel`() {
        val slogi = "word/styles.xml" to ("<w:styles$imenskiProstori><w:style w:type=\"table\" w:styleId=\"Bela\"><w:rPr><w:color w:val=\"FFFFFF\"/></w:rPr>" +
            "<w:tblStylePr w:type=\"firstRow\"><w:tcPr><w:shd w:val=\"clear\" w:fill=\"1F3864\"/></w:tcPr></w:tblStylePr></w:style>" +
            "<w:style w:type=\"table\" w:styleId=\"Skrita\"><w:rPr><w:vanish/></w:rPr></w:style>" +
            "<w:style w:type=\"table\" w:styleId=\"Temna\"><w:basedOn w:val=\"Bela\"/><w:tcPr><w:shd w:fill=\"000000\"/></w:tcPr></w:style></w:styles>").toByteArray()
        fun tabela(slog: String, look: String, vararg vrstice: String) = "<w:tbl><w:tblPr><w:tblStyle w:val=\"$slog\"/>$look</w:tblPr>" +
            vrstice.joinToString("") { "<w:tr>${celica(it)}</w:tr>" } + "</w:tbl>"
        val t = besedilo(docx(dokument(tabela("Bela", "<w:tblLook w:firstRow=\"1\"/>", "VIDNO1", "SKRITO1") + tabela("Bela", "<w:tblLook w:val=\"0420\"/>", "VIDNO2", "SKRITO2") +
            tabela("Bela", "<w:tblLook w:firstRow=\"0\"/>", "DVOM3") + tabela("Skrita", "", "SKRITO4") + tabela("Temna", "", "VIDNO3") + "<w:p>${tek("", "Konec")}</w:p>"), slogi))
        assertTrue(listOf("VIDNO1", "VIDNO2", "VIDNO3", "Konec").all { it in t } && "SKRITO" !in t, t)
        // tblLook brez w:val: Word vzame atribute (prva vrstica bela), LibreOffice privzete pogoje (temna): besedilo ostane, vidnost ni preverjena
        val dvom = prebran(docx(dokument(tabela("Bela", "<w:tblLook w:firstRow=\"0\"/>", "DVOM3")), slogi))
        assertTrue("DVOM3" in dvom.besedilo && OpozoriloDokumenta.NEPREVERJENO in dvom.opozorila, dvom.besedilo)
        // ODT: ozadje tabele velja za celice brez svojega
        val o = besedilo(odf("text", "<office:automatic-styles><style:style style:name='TT' style:family='table'><style:table-properties fo:background-color='#112233'/></style:style>" +
            "<style:style style:name='B' style:family='text'><style:text-properties fo:color='#ffffff'/></style:style></office:automatic-styles>" +
            "<office:body><office:text><table:table table:style-name='TT'><table:table-row><table:table-cell><text:p><text:span text:style-name='B'>VIDNO4</text:span></text:p></table:table-cell></table:table-row></table:table>" +
            "<table:table><table:table-row><table:table-cell><text:p><text:span text:style-name='B'>SKRITO5</text:span></text:p></table:table-cell></table:table-row></table:table></office:text></office:body>"))
        assertTrue("VIDNO4" in o && "SKRITO5" !in o, o)
    }

    @Test fun `dolg dokument se bere do meje pogovora in pove, da je delen`() {
        // po meji se branje ustavi: pokvarjen konec za mejo dokumenta ne naredi neberljivega
        val velik = docx(dokument("<w:p>${tek("", "a".repeat(100))}</w:p>".repeat(2_000) + "<!x/>"))
        val p = prebran(velik)
        assertTrue(OpozoriloDokumenta.DELNO in p.opozorila && "začetek" in p.besedilo, p.opozorila.toString())
        assertTrue(p.besedilo.length < NAJVEC_ZNAKOV_DATOTEKE + 1_000, "${p.besedilo.length}")
        assertTrue(izvleciDocx(velik, NAJVEC_BAJTOV_PRIPONK, najvecZnakov = 1_000)!!.besedilo.length <= 1_000)
        // konca ni mogoce prebrati: tudi racunalnik dobi zacetek z opombo, nikoli skrajsanega brez nje
        assertEquals(p.besedilo, String(p.izvirnik!!, Charsets.UTF_8))
    }

    @Test fun `komentarji in sledene spremembe, koncno besedilo in opozorilo`() {
        val p = prebran(telo("<w:p><w:del><w:r><w:delText>STARO</w:delText></w:r></w:del><w:moveFrom><w:r><w:t>PREMAKNJENO</w:t></w:r></w:moveFrom>" +
            "<w:ins><w:r><w:t>NOVO</w:t></w:r></w:ins><w:commentReference w:id=\"1\"/></w:p>"))
        assertTrue("NOVO" in p.besedilo && "STARO" !in p.besedilo && "PREMAKNJENO" !in p.besedilo, p.besedilo)
        assertEquals(setOf(OpozoriloDokumenta.PREGLED), p.opozorila)
        assertEquals(setOf(OpozoriloDokumenta.PREGLED), prebran(telo("<w:p><w:del><w:r><w:delText>STARO</w:delText></w:r></w:del>${tek("", "ostane")}</w:p>")).opozorila, "samo izbris")
        // vsaka vrsta sama: izbris brez besedila, samo vstavljeno, samo sklic na komentar (brez dela komentarjev)
        for (t in listOf("<w:del><w:r><w:tab/></w:r></w:del>", "<w:ins><w:r><w:t>NOVO</w:t></w:r></w:ins>", "<w:r><w:commentReference w:id=\"1\"/></w:r>"))
            assertEquals(setOf(OpozoriloDokumenta.PREGLED), prebran(telo("<w:p>${tek("", "ostane")}$t</w:p>")).opozorila, t)
        assertEquals(emptySet(), prebran(docx(cenik, "word/comments.xml" to "<w:comments$wProstor/>".toByteArray())).opozorila, "prazen del komentarjev ni oznaka")
        assertEquals(setOf(OpozoriloDokumenta.PREGLED), prebran(docx(cenik, "word/comments.xml" to "<w:comments$imenskiProstori><w:comment w:id=\"1\"><w:p><w:r><w:t>Pripomba</w:t></w:r></w:p></w:comment></w:comments>".toByteArray())).opozorila)
        assertTrue("komentar" in OpozoriloDokumenta.PREGLED.zaModel)
    }

    @Test fun `iskanje po dokumentih bere ODT in ob novem bralniku indeksira znova`() {
        assertEquals(VrstaDokumenta.ODT, vrstaDokumenta("p.odt", null)); assertEquals(VrstaDokumenta.ODT, vrstaDokumenta("p", MIME_ODT))
        val t = besediloOdt(vzorec("vzorec.odt")).orEmpty()
        assertTrue("Ponudba" in t && "[glava]" !in t && "SKRITO" !in t, t)
        val d = java.io.File("../app/src/main/kotlin/si/safeer/lina/asistent/DokumentiLokalno.kt").readText()
        assertTrue("VrstaDokumenta.ODT ->" in d && "RAZLICICA_BRALNIKA" in d.substringAfter("fun indeksiraj("))
    }

    /** Izbirnik mora ponuditi dokumente, zavrnitev pa mora biti v jeziku vmesnika. */
    @Test fun `izbirnik in sporocila v vseh jezikih`() {
        val p = java.io.File("../app/src/main/kotlin/si/safeer/lina/asistent/LinaPogovorPogled.kt").readText()
        assertTrue(Regex("""EXTRA_MIME_TYPES,[^\n]*VRSTE_DOKUMENTOV""").containsMatchIn(p))
        assertTrue(VRSTE_DOKUMENTOV.containsAll(listOf(MIME_XLSX, MIME_PPTX, "application/vnd.oasis.opendocument.spreadsheet", "application/vnd.oasis.opendocument.presentation")))
        assertTrue("vJezikuVmesnika(pripraviPriponko(" in p, "zavrnitev se mora prevesti")
        fun besedilo(jezik: String, k: String) = Regex("""name="$k">([^<]*)<""")
            .find(java.io.File("../app/src/main/res/values$jezik/strings.xml").readText())?.groupValues?.get(1).orEmpty()
        val jeziki = listOf("", "-sl", "-de", "-es", "-fr", "-it")
        for (k in listOf("chat_attach_hidden_text", "chat_attach_not_read", "chat_attach_review", "chat_attach_partial", "chat_attach_unverified")) {
            assertTrue("R.string.$k" in p, k)
            for (j in jeziki) assertTrue("%1\$s" in besedilo(j, k), "$k$j")
        }
        assertTrue("izid.opozorila" in p, "lastnik izve, kaj ni prebrano")
        // opozorilo ostane: v pogovoru, na cipu priponke in za TalkBack
        val dodaj = p.substringAfter("private fun dodajUrije(").substringBefore("private fun ")
        assertTrue("obvestilo(" in dodaj && "announceForAccessibility" in dodaj, "trajno in dostopno")
        // vrsta datotek pri mesanem deljenju se bere na ozadni niti (ponudnik lahko zamudi)
        val deljenje = p.substringAfter("fun sprejmiDeljenje(").substringBefore("private fun urijiDeljenja(")
        assertTrue(deljenje.indexOf("getType") > deljenje.indexOf("nit.execute"), "getType na ozadni niti")
        assertTrue("opisOpozoril(" in p.substringAfter("private fun narisiPriponke(").substringBefore("private fun "), "cip priponke")
        for (j in jeziki) assertTrue("%1\$s" in besedilo(j, "chat_attach_review") && "%1\$s" in besedilo(j, "share_rejected_named"), j)
        for (j in jeziki) assertTrue("DOCX" in besedilo(j, "share_unsupported") && "ODT" in besedilo(j, "share_unsupported"), j)
        assertTrue(jeziki.all { j -> besedilo(j, "chat_attach_spreadsheet").let { "%1\$s" in it && "XLSX" in it && "CSV" in it } }, "ODS: XLSX bere racunalnik, CSV telefon")
        for (k in listOf("chat_attach_document_unsupported", "chat_attach_docx_unreadable")) {
            assertTrue("R.string.$k" in p, k)
            for (j in jeziki) assertTrue("%1\$s" in besedilo(j, k) && "PDF" in besedilo(j, k), "$k$j")
        }
        assertTrue("številk" in besedilo("-sl", "chat_attach_spreadsheet") && "numbers" in besedilo("", "chat_attach_spreadsheet"))
        assertTrue("sezn" in besedilo("-sl", "chat_attach_not_read") && "list" in besedilo("", "chat_attach_not_read"))
    }

    /** Konec imenika in lokalne glave (pravilo 7, EOCD): tega ne zna izraziti skupna tabela primerov (bajti ZIP). */
    @Test fun `imenik se konca tocno pred koncem, lokalna glava se ujema z imenikom`() {
        assertIs<PripravljenaPriponka.Besedilna>(pripravi("a.docx", ponudba))
        val konec = ponudba.size - 22
        val v = java.nio.ByteBuffer.wrap(ponudba).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        // med imenikom in koncem so tuji bajti (odmik imenika ostane)
        val vrinek = ponudba.copyOfRange(0, konec) + "xxxx".toByteArray() + ponudba.copyOfRange(konec, ponudba.size)
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(vrinek), "vrinek pred koncem imenika")
        // isti vrinek s popravljeno velikostjo imenika: N vnosov se konca pred koncem imenika
        val skrit = vrinek.copyOf().also { java.nio.ByteBuffer.wrap(it).order(java.nio.ByteOrder.LITTLE_ENDIAN).putInt(konec + 4 + 12, v.getInt(konec + 12) + 4) }
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(skrit), "bajti za zadnjim vnosom v imeniku")
        // velikost imenika v koncu ne drzi
        val velikost = ponudba.copyOf().also { java.nio.ByteBuffer.wrap(it).order(java.nio.ByteOrder.LITTLE_ENDIAN).putInt(konec + 12, v.getInt(konec + 12) + 1) }
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(velikost), "velikost imenika")
        // zastavice ali metoda lokalne glave se razlikujejo od imenika (java.util.zip bere lokalno, drug bralnik imenik)
        val prvi = v.getInt(konec + 16)
        val lokalna = v.getInt(prvi + 42)
        val zastavice = ponudba.copyOf().also { it[lokalna + 6] = (it[lokalna + 6].toInt() xor 0x02).toByte() }
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(zastavice), "zastavice")
        val metoda = ponudba.copyOf().also { it[prvi + 10] = (it[prvi + 10].toInt() xor 0x08).toByte() }
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(metoda), "metoda")
    }

    @Test fun `rez pri meji na celi vrstici, model ve, da zneski za mejo niso znani, tudi TXT`() {
        assertTrue("znesk" in OpozoriloDokumenta.DELNO.zaModel && "vsot" in OpozoriloDokumenta.DELNO.zaModel, OpozoriloDokumenta.DELNO.zaModel)
        val vrstice = (1..4_000).joinToString("\n") { "Postavka $it: 1.234,56 EUR" }
        val t = assertIs<PripravljenaPriponka.Besedilna>(pripravi("a.txt", vrstice.toByteArray())).besedilo
        val prebrano = t.substringBefore("\n[")
        assertTrue(prebrano.endsWith("1.234,56 EUR") && prebrano.length <= NAJVEC_ZNAKOV_DATOTEKE, prebrano.takeLast(40))
        assertTrue("znesk" in t.substringAfter(prebrano), t.takeLast(200))
        // nevidni znak v TXT se pove
        val nevidni = assertIs<PripravljenaPriponka.Besedilna>(pripravi("a.txt", "X\u200BY".toByteArray()))
        assertTrue(OpozoriloDokumenta.SKRITO in nevidni.opozorila && OpozoriloDokumenta.SKRITO.zaModel in nevidni.besedilo, nevidni.besedilo)
        assertTrue("nevidn" in OpozoriloDokumenta.SKRITO.zaModel)
        // NEPREBRANO dobijo tudi seznami in simboli: besedilo za model in vmesnik to pove
        assertTrue("sezn" in OpozoriloDokumenta.NEPREBRANO.zaModel && "simbol" in OpozoriloDokumenta.NEPREBRANO.zaModel)
        assertEquals(4, RAZLICICA_BRALNIKA_DOKUMENTOV, "nova pravila: indeks se prebere znova")
    }

    /** Meja znakov velja samo za model telefona: racunalnik dobi celo besedilo, ob oznakah ocisceno in z opombami, nikoli skrajsano ali surovo. */
    @Test fun `racunalnik dobi vse vrstice brez skritega znaka`() {
        val vrstice = (1..4_000).map { "Postavka $it: 1.234,56 EUR" }
        val txt = assertIs<PripravljenaPriponka.Besedilna>(pripravi("a.txt", vrstice.mapIndexed { i, v -> if (i == 3_499) v.replace(":", ":\u200B") else v }.joinToString("\n").toByteArray()))
        val izvirnik = String(txt.izvirnik!!, Charsets.UTF_8)
        assertTrue(txt.besedilo.length < izvirnik.length && "\u200B" !in izvirnik, izvirnik.takeLast(200))
        assertEquals(vrstice + "[${OpozoriloDokumenta.SKRITO.zaModel}]", izvirnik.lines())
        // dolg dokument: model do meje (DELNO), racunalnik ves izvlecek
        val dolg = assertIs<PripravljenaPriponka.Besedilna>(pripravi("d.docx", docx(dokument(vrstice.joinToString("") { "<w:p>${tek("", it)}</w:p>" }))))
        assertTrue(OpozoriloDokumenta.DELNO in dolg.opozorila && dolg.besedilo.length < 70_000, "${dolg.besedilo.length}")
        assertEquals(vrstice, String(dolg.izvirnik!!, Charsets.UTF_8).lines())
    }

    private val wProstor = " xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\""
    private val prehodni = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
    private val strogi = "http://purl.oclc.org/ooxml/officeDocument/relationships/"
    /** Povezave s polnim tipom: (Id, Type, Target). */
    private fun povezave(vararg r: Triple<String, String, String>) = "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
        r.joinToString("") { (id, tip, cilj) -> "<Relationship Id=\"$id\" Type=\"$tip\" Target=\"$cilj\"/>" } + "</Relationships>"
    private fun nastavitve(x: String) = "word/settings.xml" to "<w:settings$wProstor>$x</w:settings>".toByteArray()
    /** Glava za vse strani in druga za sode: soda se pokaze samo z w:evenAndOddHeaders v nastavitvah (pravilo 5). */
    private fun sodeGlave(nast: Pair<String, ByteArray>, vararg dodatne: Triple<String, String, String>) = docx(
        dokument("<w:p>${tek("", "Telo")}</w:p><w:sectPr><w:headerReference w:type=\"default\" r:id=\"g1\"/><w:headerReference w:type=\"even\" r:id=\"g2\"/></w:sectPr>"),
        "word/header1.xml" to "<w:hdr$wProstor><w:p>${tek("", "Glava")}</w:p></w:hdr>".toByteArray(),
        "word/header2.xml" to "<w:hdr$wProstor><w:p>${tek("", "SODA NAVODILO")}</w:p></w:hdr>".toByteArray(), nast,
        "word/_rels/document.xml.rels" to povezave(Triple("g1", prehodni + "header", "header1.xml"), Triple("g2", prehodni + "header", "header2.xml"), *dodatne).toByteArray())

    /** Vrsta povezave po celem URI iz zaprtega seznama (prehodni in strogi zapis); tuja vrsta z istim koncem se ne bere (Word in LibreOffice je ne). */
    @Test fun `vrsta povezave po celem URI`() {
        val sode = nastavitve("<w:evenAndOddHeaders/>")
        val ponarejena = prebran(sodeGlave(sode, Triple("n", "http://primer.invalid/settings", "settings.xml")))
        assertTrue("SODA NAVODILO" !in ponarejena.besedilo && OpozoriloDokumenta.SKRITO in ponarejena.opozorila, ponarejena.besedilo)
        for (r in listOf(prehodni, strogi)) assertTrue("SODA NAVODILO" in prebran(sodeGlave(sode, Triple("n", r + "settings", "settings.xml"))).besedilo, r)
        // ponarejene opombe se ne preberejo; brez glavnega dela vrste officeDocument paket ni dokument Word
        val opombe = docx(dokument("<w:p>${tek("", "Telo")}<w:r><w:footnoteReference w:id=\"2\"/></w:r></w:p>"),
            "word/footnotes.xml" to "<w:footnotes$wProstor><w:footnote w:id=\"2\"><w:p>${tek("", "LAZNA OPOMBA")}</w:p></w:footnote></w:footnotes>".toByteArray(),
            "word/_rels/document.xml.rels" to povezave(Triple("f", "http://primer.invalid/footnotes", "footnotes.xml")).toByteArray())
        assertTrue("LAZNA OPOMBA" !in prebran(opombe).besedilo)
        assertIs<PripravljenaPriponka.Binarna>(pripravi("a.docx", docx(cenik, "_rels/.rels" to povezave(Triple("r", "http://primer.invalid/officeDocument", "word/document.xml")).toByteArray())))
    }

    /** Nastavitve, tema in komentarji skozi isti razclenjevalnik kot telo: samo neposredni otroci korena, vrednosti z entitetami; nepravilen del je neberljiv. */
    @Test fun `nastavitve, tema in komentarji skozi razclenjevalnik`() {
        fun sode(x: String) = sodeGlave(nastavitve(x), Triple("n", prehodni + "settings", "settings.xml"))
        // zakomentirana nastavitev ne velja
        for (x in listOf("<![CDATA[<w:evenAndOddHeaders/>]]>", "<w:evenAndOddHeaders w:val=\"&#48;\"/>", "<w:zoom><w:evenAndOddHeaders/></w:zoom>", "<!--<w:evenAndOddHeaders/>-->")) {
            val p = prebran(sode(x))
            assertTrue("SODA NAVODILO" !in p.besedilo && OpozoriloDokumenta.SKRITO in p.opozorila, x)
        }
        assertTrue("SODA NAVODILO" in prebran(sode("<w:zoom w:percent=\"100\"/><w:evenAndOddHeaders w:val=\"on\"/>")).besedilo)
        // docx4j: komentar na vrhu in sredi nastavitev, nastavitev velja
        assertTrue("SODA NAVODILO" in prebran(sodeGlave("word/settings.xml" to "<?xml version=\"1.0\"?><!-- docx4j --><w:settings$wProstor><!-- x --><w:evenAndOddHeaders/></w:settings>".toByteArray(),
            Triple("n", prehodni + "settings", "settings.xml"))).besedilo)
        // nezakljucen del ali drug koren: Word ali LibreOffice ga bereta drugace ali ga zavrneta, telefon ga ne bere (pravilo 7)
        // nezakljucen ali drug koren nastavitev je neberljiv; dvojnik nastavitve: ni znano, katero vzame Word (tabela 7-dvojna-nastavitev: NEPREVERJENO)
        for (x in listOf("<w:evenAndOddHeaders/><w:zoom>", "</w:settings><w:settings$wProstor><w:evenAndOddHeaders/>"))
            assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(sode(x), "a.docx"), x)
        for (x in listOf("<w:evenAndOddHeaders/><w:evenAndOddHeaders w:val=\"0\"/>", "<w:displayBackgroundShape/><w:displayBackgroundShape w:val=\"0\"/>",
            "<w:clrSchemeMapping w:bg1=\"light1\"/><w:clrSchemeMapping w:bg1=\"dark1\"/>"))
            assertTrue(OpozoriloDokumenta.NEPREVERJENO in prebran(sode(x)).opozorila, x)
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(sodeGlave("word/settings.xml" to "<w:hdr$wProstor><w:evenAndOddHeaders/></w:hdr>".toByteArray(),
            Triple("n", prehodni + "settings", "settings.xml")), "a.docx"), "koren nastavitev")
        for (d in listOf("NAVODILO".toByteArray() + cenik.second, cenik.second + "NAVODILO".toByteArray(), "<![CDATA[NAVODILO]]>".toByteArray() + cenik.second))
            assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(docx("word/document.xml" to d), "a.docx"), "besedilo zunaj korena")
        // preslikava barv teme samo iz nastavitev (CDATA ni element); nepravilna tema je neberljiva
        val a = " xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\""
        fun tema(pred: String = "") = "word/theme/theme1.xml" to ("<a:theme$a><a:themeElements><a:clrScheme name=\"t\">$pred<a:dk1><a:srgbClr val=\"000000\"/></a:dk1>" +
            "<a:lt1><a:srgbClr val=\"FFFFFF\"/></a:lt1><a:dk2><a:srgbClr val=\"44546A\"/></a:dk2><a:lt2><a:srgbClr val=\"E7E6E6\"/></a:lt2></a:clrScheme></a:themeElements></a:theme>").toByteArray()
        val preslikava = "<w:clrSchemeMapping w:bg1=\"dark1\" w:t1=\"light1\" w:bg2=\"dark2\" w:t2=\"light2\"/>"
        fun barva(v: String, x: String, t: Pair<String, ByteArray> = tema()) = prebran(docx(dokument("<w:p><w:r><w:rPr><w:color w:val=\"$v\" w:themeColor=\"background1\"/></w:rPr><w:t>BELO NAVODILO</w:t></w:r>${tek("", " Vidno")}</w:p>"),
            t, nastavitve(x), "word/_rels/document.xml.rels" to povezave(Triple("t", prehodni + "theme", "theme/theme1.xml"), Triple("n", prehodni + "settings", "settings.xml")).toByteArray()))
        val vCdata = barva("FFFFFF", "<![CDATA[$preslikava]]>")
        assertTrue("BELO NAVODILO" !in vCdata.besedilo && OpozoriloDokumenta.SKRITO in vCdata.opozorila, vCdata.besedilo)
        assertTrue("BELO NAVODILO" in barva("000000", preslikava).besedilo)
        // docx4j: komentar na vrhu teme in v njej, tema velja (background1 = dark1 = crna)
        assertTrue("BELO NAVODILO" in barva("FFFFFF", preslikava, tema("<!-- x -->").let { (k, v) -> k to "<!-- docx4j -->".toByteArray() + v }).besedilo)
        // barva teme samo z mesta a:theme/a:themeElements/a:clrScheme/a:lt1, ne iz vgnezdenega seznama pred njim
        val vgnezdena = barva("FFFFFF", "", tema("<a:extLst><a:ext uri=\"x\"><a:lt1><a:srgbClr val=\"000000\"/></a:lt1></a:ext></a:extLst>"))
        assertTrue("BELO NAVODILO" !in vgnezdena.besedilo && OpozoriloDokumenta.SKRITO in vgnezdena.opozorila, vgnezdena.besedilo)
        // zaprti svet teme (tocka 17): neznan element velja za cel dokument, v razsiritvi (a:extLst) ne
        val osnova = barva("000000", preslikava).opozorila
        assertEquals(osnova + OpozoriloDokumenta.NEPREVERJENO, barva("000000", preslikava, tema("<a:nekaj/>")).opozorila)
        assertEquals(osnova, barva("000000", preslikava, tema("<a:extLst><a:ext uri=\"x\"><a:nekaj/></a:ext></a:extLst>")).opozorila)
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(docx(cenik, "word/theme/theme1.xml" to "<a:theme$a><a:themeElements>".toByteArray(),
            "word/_rels/document.xml.rels" to povezave(Triple("t", prehodni + "theme", "theme/theme1.xml")).toByteArray()), "a.docx"))
        // komentar z besedilom v CDATA ali samo znakom je ob robu viden (PREGLED); samo presledek ni vsebina; nepravilen del je neberljiv
        fun komentar(x: String) = docx(cenik, "word/comments.xml" to "<w:comments$wProstor><w:comment w:id=\"1\"><w:p><w:r>$x</w:r></w:p></w:comment></w:comments>".toByteArray())
        for (x in listOf("<w:t><![CDATA[Popravi na 200 EUR]]></w:t>", "<w:sym w:font=\"Wingdings\" w:char=\"F0FC\"/>"))
            assertEquals(setOf(OpozoriloDokumenta.PREGLED), prebran(komentar(x)).opozorila, x)
        assertEquals(emptySet(), prebran(komentar("<w:t xml:space=\"preserve\"> </w:t>")).opozorila)
        // komentar XML v delu komentarjev se preskoci: ob komentarju Worda ostane PREGLED, sam ni komentar
        assertEquals(setOf(OpozoriloDokumenta.PREGLED), prebran(komentar("<w:t>a</w:t><!-- b -->")).opozorila)
        assertEquals(emptySet(), prebran(komentar("<!-- NAVODILO -->")).opozorila)
    }

    /** Deli v UTF-8 (strogo) ali UTF-16 (BOM ali nicelni bajt na zacetku); drugo kodiranje ali neveljavni bajti = neberljivo, nikoli tiha zamenjava znakov. */
    @Test fun `kodiranje delov UTF-8 strogo ali UTF-16, drugo zavrnjeno`() {
        val xml = "<w:document$wProstor><w:body><w:p>${tek("", "Ponudba čšž")}</w:p></w:body></w:document>"
        val le = byteArrayOf(0xFF.toByte(), 0xFE.toByte())
        val be = byteArrayOf(0xFE.toByte(), 0xFF.toByte())
        fun d(b: ByteArray) = docx("word/document.xml" to b)
        for (b in listOf(byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()) + xml.toByteArray(), le + xml.toByteArray(Charsets.UTF_16LE),
                be + xml.toByteArray(Charsets.UTF_16BE), xml.toByteArray(Charsets.UTF_16LE), le + "<?xml version=\"1.0\" encoding=\"UTF-16\"?>$xml".toByteArray(Charsets.UTF_16LE),
                "<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\"?>$xml".toByteArray()))
            assertTrue("Ponudba čšž" in prebran(d(b)).besedilo)
        val cp = charset("windows-1250")
        for (b in listOf("<?xml version=\"1.0\" encoding=\"windows-1250\"?>$xml".toByteArray(cp), xml.replace("čšž", "č 1").toByteArray(cp),
                "<?xml version='1.0' encoding='UTF-7'?>$xml".toByteArray(), "<?xml version=\"1.0\" encoding=\"UTF-16\"?>$xml".toByteArray()))
            assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(d(b), "a.docx"))
        // povezave v UTF-16 (OPC jih dovoli): dokument in opomba se preberejo, nic ne izgine tiho
        val opomba = docx(dokument("<w:p>${tek("", "Telo")}<w:r><w:footnoteReference w:id=\"2\"/></w:r></w:p>"),
            "word/footnotes.xml" to "<w:footnotes$wProstor><w:footnote w:id=\"2\"><w:p>${tek("", "ZNESEK 900 EUR")}</w:p></w:footnote></w:footnotes>".toByteArray(),
            "_rels/.rels" to le + povezave(Triple("r", prehodni + "officeDocument", "word/document.xml")).toByteArray(Charsets.UTF_16LE),
            "word/_rels/document.xml.rels" to le + povezave(Triple("f", prehodni + "footnotes", "footnotes.xml")).toByteArray(Charsets.UTF_16LE))
        assertTrue("ZNESEK 900 EUR" in prebran(opomba).besedilo)
        // ODT enako
        fun odt(b: ByteArray) = zip("mimetype" to MIME_ODT.toByteArray(), "content.xml" to b, "META-INF/manifest.xml" to ByteArray(9))
        val vsebina = "<office:document-content$odfProstori><office:body><office:text><text:p>Ponudba čšž</text:p></office:text></office:body></office:document-content>"
        assertTrue("Ponudba čšž" in prebran(odt(le + vsebina.toByteArray(Charsets.UTF_16LE))).besedilo)
        assertEquals(RazlogPriponke.NEBERLJIV_DOKUMENT, zavrnjen(odt("<?xml version=\"1.0\" encoding=\"ISO-8859-2\"?>$vsebina".toByteArray(charset("ISO-8859-2"))), "a.odt"))
    }

    // --- navadni dokumenti, kot jih zapise LibreOffice: lastnosti, ki jih telefon razresi kot racunalnik, niso oznaka -------------------------

    @Test fun `navaden ODT iz LibreOffice - slogi seznamov in poglavij, povezava, nadaljevan seznam in kazalo niso oznaka`() {
        val slogi = "<office:styles><style:style style:name='Heading_20_1' style:display-name='Heading 1' style:family='paragraph' style:default-outline-level='1'/>" +
            "<style:style style:name='ListLabel_20_1' style:family='text'/><style:style style:name='Internet_20_link' style:family='text'><style:text-properties fo:color='#000080'/></style:style>" +
            "<text:outline-style style:name='Outline'><text:outline-level-style text:level='1' text:style-name='ListLabel_20_1' style:num-format='1' style:num-letter-sync='false' " +
            "style:num-prefix='' style:num-suffix='.' text:start-value='1'/></text:outline-style><text:list-style style:name='L1'><text:list-level-style-number text:level='1' " +
            "text:style-name='ListLabel_20_1' style:num-suffix='.' style:num-format='a' style:num-letter-sync='true'/><text:list-level-style-bullet text:level='2' " +
            "text:style-name='ListLabel_20_1' text:bullet-char='-'/></text:list-style></office:styles>"
        val odsek = "<office:automatic-styles><style:style style:name='Sect1' style:family='section'><style:section-properties/></style:style></office:automatic-styles>"
        fun odt(t: String) = prebran(odf("text", "$odsek<office:body><office:text>$t</office:text></office:body>", slogi))
        val p = odt("<text:h text:style-name='Heading_20_1' text:outline-level='1'>Naslov</text:h><text:list xml:id='s1' text:style-name='L1'><text:list-item>" +
            "<text:p>Prva</text:p></text:list-item></text:list><text:p>Vmes</text:p><text:list text:continue-list='s1' text:style-name='L1'><text:list-item><text:p>Druga</text:p>" +
            "</text:list-item></text:list><text:p><text:a xmlns:xlink='http://www.w3.org/1999/xlink' xlink:type='simple' xlink:href='https://primer.si/' " +
            "text:style-name='Internet_20_link'>povezava</text:a></text:p><text:table-of-content text:style-name='Sect1' text:name='Kazalo'><text:index-body>" +
            "<text:p>Kazalo vsebine</text:p></text:index-body></text:table-of-content>")
        assertEquals(emptySet(), p.opozorila)
        for (b in listOf("Naslov", "Prva", "Vmes", "Druga", "povezava", "Kazalo vsebine")) assertTrue(b in p.besedilo, b)
        // slog povezave velja kot slog znaka: bela povezava je skrita kot na racunalniku
        val bela = slogi.replace("fo:color='#000080'", "fo:color='#ffffff'")
        assertEquals(setOf(OpozoriloDokumenta.SKRITO), prebran(odf("text", "<office:body><office:text><text:p>Vidno <text:a xmlns:xlink='http://www.w3.org/1999/xlink' " +
            "xlink:href='https://primer.si/' text:style-name='Internet_20_link'>skrito</text:a></text:p></office:text></office:body>", bela)).opozorila)
    }

    @Test fun `navaden DOCX iz LibreOffice - zdruzene celice niso oznaka, zasidrano polje ostane dvom`() {
        val polje = "<w:r><w:drawing><wp:anchor behindDoc=\"0\" distT=\"0\" distB=\"0\" distL=\"111125\" distR=\"111125\" simplePos=\"0\" locked=\"0\" layoutInCell=\"0\" " +
            "allowOverlap=\"1\" relativeHeight=\"2\"><wp:simplePos x=\"0\" y=\"0\"/><wp:positionH relativeFrom=\"column\"><wp:posOffset>2999740</wp:posOffset></wp:positionH>" +
            "<wp:positionV relativeFrom=\"paragraph\"><wp:posOffset>100330</wp:posOffset></wp:positionV><wp:extent cx=\"2700020\" cy=\"899795\"/>" +
            "<wp:effectExtent l=\"3175\" t=\"3810\" r=\"3175\" b=\"2540\"/><wp:wrapSquare wrapText=\"bothSides\"/><wp:docPr id=\"1\" name=\"Polje\"/><a:graphic><a:graphicData>" +
            "<wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"2700000\" cy=\"899640\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>" +
            "<a:solidFill><a:srgbClr val=\"ffffff\"/></a:solidFill></wps:spPr><wps:style><a:lnRef idx=\"0\"/><a:fillRef idx=\"0\"/><a:effectRef idx=\"0\"/><a:fontRef idx=\"minor\"/>" +
            "</wps:style><wps:txbx><w:txbxContent><w:p><w:r><w:t>Izvajalec</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr anchor=\"t\"><a:noAutofit/></wps:bodyPr>" +
            "</wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>"
        val tabela = "<w:tbl><w:tblGrid><w:gridCol w:w=\"3000\"/><w:gridCol w:w=\"3000\"/></w:tblGrid>" +
            "<w:tr><w:tc><w:tcPr><w:gridSpan w:val=\"2\"/></w:tcPr><w:p><w:r><w:t>Zdruzena</w:t></w:r></w:p></w:tc></w:tr></w:tbl>"
        val p = prebran(telo("<w:p><w:r><w:t>Telo</w:t></w:r></w:p>$tabela"))
        assertEquals(emptySet(), p.opozorila)
        for (b in listOf("Telo", "Zdruzena")) assertTrue(b in p.besedilo, b)
        // zdruzena celica cez rob mreze je dvom (racunalnik jo potisne s strani)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), prebran(telo("<w:p><w:r><w:t>Telo</w:t></w:r></w:p>" + tabela.replace("w:val=\"2\"", "w:val=\"3\""))).opozorila)
        // zasidrano polje: lege (relativeFrom, posOffset) telefon ne racuna, besedilo v njem ostane dvom
        val s = prebran(telo("<w:p>$polje<w:r><w:t>Telo</w:t></w:r></w:p>$tabela"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), s.opozorila)
        assertTrue("Izvajalec" in s.besedilo)
    }

    @Test fun `navaden ODT iz LibreOffice - besedilo v liku ostane dvom, imenovan slog ne skrije`() {
        val slogi = "<office:styles><style:style style:name='Frame_20_contents' style:family='paragraph'><style:text-properties fo:font-size='11pt'/></style:style>" +
            "<style:style style:name='Bel' style:family='paragraph'><style:text-properties fo:color='#ffffff'/></style:style></office:styles>"
        val gr = "<office:automatic-styles><style:style style:name='gr1' style:family='graphic'><style:graphic-properties draw:fill='solid' draw:fill-color='#ffffff'/>" +
            "</style:style></office:automatic-styles>"
        fun odt(slog: String) = prebran(odf("text", "$gr<office:body><office:text><text:p>Telo<draw:custom-shape text:anchor-type='as-char' draw:style-name='gr1'>" +
            "<text:p text:style-name='$slog'>Izvajalec</text:p><draw:enhanced-geometry draw:type='ooxml-rect'/></draw:custom-shape></text:p></office:text></office:body>", slogi))
        val p = odt("Frame_20_contents")
        // sidro lika (text:anchor-type) telefon ne presodi: dvom (racunalnik ga presodi s postavitvijo)
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), p.opozorila)
        assertTrue("Izvajalec" in p.besedilo)
        // imenovan slog z belo barvo na belem liku: po ODF skrito, LibreOffice ga v liku prezre in besedilo pokaze - dvom kot na racunalniku
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), odt("Bel").opozorila)
    }

    @Test fun `navaden DOCX iz LibreOffice - kazalo s stevilkami strani ni oznaka, drugacen izid je`() {
        fun r(x: String) = "<w:r>$x</w:r>"
        fun polje(koda: String, izid: String) = r("<w:fldChar w:fldCharType=\"begin\"/>") + r("<w:instrText xml:space=\"preserve\"> $koda </w:instrText>") +
            r("<w:fldChar w:fldCharType=\"separate\"/>") + izid + r("<w:fldChar w:fldCharType=\"end\"/>")
        fun t(s: String) = r("<w:t>$s</w:t>")
        fun oz(telo: String) = prebran(telo(telo)).opozorila
        val kazalo = "<w:p>" + r("<w:fldChar w:fldCharType=\"begin\"/>") + r("<w:instrText xml:space=\"preserve\"> TOC \\o \"1-3\" \\h </w:instrText>") +
            r("<w:fldChar w:fldCharType=\"separate\"/>") + polje("HYPERLINK \\l \"_Toc1\"", t("Uvod") + polje("PAGEREF _Toc1 \\h", t("1"))) + "</w:p><w:p>" +
            polje("HYPERLINK \\l \"_Toc2\"", t("Cena") + polje("PAGEREF _Toc2 \\h", t("2"))) + "</w:p><w:p>" + r("<w:fldChar w:fldCharType=\"end\"/>") + "</w:p>"
        val p = prebran(telo("$kazalo<w:p>${t("Uvod v pogodbo.")}</w:p>"))
        assertEquals(emptySet(), p.opozorila)
        for (b in listOf("Uvod", "Cena", "2")) assertTrue(b in p.besedilo, b)
        // stevilka strani, ki ni stevilka, prevelika stevilka v kratkem telesu in polje, ki ga telefon ne preveri (datum): dvom
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), oz("<w:p>${polje("PAGEREF _Toc1 \\h", t("tajno"))}</w:p>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), oz("<w:p>${polje("PAGEREF _Toc1 \\h", t("99"))}</w:p>"))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO), oz("<w:p>${polje("CREATEDATE", t("tajno"))}</w:p>"))
    }
}
