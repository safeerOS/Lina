package si.safeer.lina.samostojna

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Zaprti svet (tocka 17): obsegi iz dokument-dovoljeno.json, kot dokument-svet.ts na racunalniku; neveljavna stevila niso v nobenem obsegu. */
class SvetDokumentaTest {
    @Test fun `dolzina z enoto v tockah, brez enote samo 0, neveljavno NaN`() {
        assertEquals(12.0, dolzina("12pt")); assertEquals(72.0, dolzina(" 1in ")); assertEquals(0.0, dolzina("0")); assertEquals(0.5, dolzina(".5pt"))
        assertEquals(-4.252, dolzina("-1.5mm"), 0.001); assertEquals(56.693, dolzina("2cm"), 0.001)
        for (v in listOf("5", "abc", "1e3pt", "", null, "5.pt", "NaN", "Infinity", "--1pt", "1 pt", "0x10pt")) assertTrue(dolzina(v).isNaN(), "$v")
    }

    @Test fun `obsegi, alternative, odstotki, tocke in robovi`() {
        for (v in listOf("", "x", "-5")) { assertTrue(vObsegu("*", v)); assertTrue(vObsegu("razresi", v)) }
        // »razresi«, ki ga bralnik ne zna, je neznan; druga moznost istega obsega se velja
        for (v in listOf("", "x", "-5")) assertFalse(vObsegu("razresi", v, razresi = false))
        assertTrue(vObsegu("razresi|auto", "auto", razresi = false)); assertFalse(vObsegu("razresi|auto", "dxa", razresi = false))
        assertTrue(vObsegu("dxa|auto", "auto")); assertFalse(vObsegu("dxa|auto", "pct")); assertFalse(vObsegu("dxa|auto", "Auto"))
        assertTrue(vObsegu("0..10", "5")); assertTrue(vObsegu("0..10", " 10 ")); assertFalse(vObsegu("0..10", "11")); assertFalse(vObsegu("0..10", "-1"))
        assertFalse(vObsegu("0..10", "5%")); assertTrue(vObsegu("..10", "-99")); assertTrue(vObsegu("-40..40", "-40")); assertTrue(vObsegu("1..", "1"))
        assertTrue(vObsegu("5..400%", "50%")); assertFalse(vObsegu("5..400%", "50")); assertFalse(vObsegu("5..400%", "1%"))
        assertTrue(vObsegu("0..20pt", "10pt")); assertTrue(vObsegu("0..20pt", "0.5cm")); assertFalse(vObsegu("0..20pt", "1cm")); assertFalse(vObsegu("0..20pt", "10"))
        assertTrue(vObsegu("0..20pt", "0")); assertTrue(vObsegu("4294926000..4294967295", "4294967295"))
        assertTrue(vObsegu("rob..6pt", "0.5pt solid #000000")); assertTrue(vObsegu("rob..6pt", "solid")); assertTrue(vObsegu("rob..6pt", ""))
        assertFalse(vObsegu("rob..6pt", "10pt solid")); assertFalse(vObsegu("rob..6pt", "0.1cm 7pt")); assertFalse(vObsegu("rob..6pt", "5 solid"))
        // smeti niso v nobenem obsegu (NaN se primerja kot false), tudi ne v obsegu brez meje
        for (v in listOf("NaN", "Infinity", "-Infinity", "1e5", "--1", "0x10", "1,5", "5.", "+-1", "١٢")) {
            assertFalse(vObsegu("-1000000..1000000", v), v); assertFalse(vObsegu("..", v), v); assertFalse(vObsegu("0..100pt", v), v)
        }
        assertFalse(vObsegu("1.2.3..5", "4")); assertFalse(vObsegu("-..5", "4")); assertFalse(vObsegu("nekaj", "4"))
    }

    @Test fun `neznan element, xmlns ni atribut, ponovitev v vsebniku`() {
        val svet = Svet("docx")
        fun oz(notr: String, prazna: Boolean = true) = Oznaka(notr.substringBefore(' ').removeSuffix("/"), false, prazna, notr)
        assertTrue(svet.neznan(oz("w:nekaj/"), "w:p"))
        // predpogoj: w:b je v tabeli brez atributov (sicer je spremenjena tabela, ne ta preizkus)
        assertFalse(svet.neznan(oz("w:b/"), "w:rPr"))
        assertFalse(svet.neznan(oz("w:b xmlns:x=\"urn:x\"/"), "w:rPr"))
        assertTrue(svet.neznan(oz("w:b w:nekaj=\"1\"/"), "w:rPr"))
        val presoja = svet.presojevalec()
        fun p(o: Oznaka, sklad: List<String>) = presoja(o, sklad) != Presoja.ZNANA
        val sklad = listOf("w:document", "w:body", "w:p", "w:r", "w:rPr")
        assertFalse(p(oz("w:rPr", false), sklad.dropLast(1)))
        assertFalse(p(oz("w:b/"), sklad)); assertFalse(p(oz("w:b /"), sklad), "ista vrednost ni ponovitev")
        assertTrue(p(oz("w:b w:val=\"0\"/"), sklad), "ista lastnost z drugo vrednostjo")
        // drug vsebnik iste vrste v istem starsu je ponovitev; nov tek zacne znova
        assertTrue(p(oz("w:rPr", false), sklad.dropLast(1)))
        assertFalse(p(oz("w:r", false), sklad.take(3))); assertFalse(p(oz("w:rPr", false), sklad.dropLast(1)))
        assertEquals(svet.neznan(oz("w:b w:val=\"0\"/"), "w:rPr"), p(oz("w:b w:val=\"0\"/"), sklad))
    }

    private fun oz(notr: String) = Oznaka(notr.substringBefore(' ').removeSuffix("/"), false, true, notr)

    /** »razresi« velja samo za vrednosti s seznama telefona; drugo je neznano (usklajevalec 22. 12.), tudi slog VML in besedilo elementa. */
    @Test fun `razresi samo s seznama telefona, tudi pod starsem`() {
        val svet = Svet("docx")
        assertFalse(svet.neznan(oz("w:pStyle w:val=\"Naslov1\"/"), "w:pPr"))
        assertFalse(svet.neznan(oz("w:color w:val=\"FF0000\"/"), "w:rPr"))
        assertFalse(svet.neznan(oz("w:color w:val=\"FF0000\" w:themeColor=\"accent1\"/"), "w:rPr"), "barva teme: dve razlagi kot na racunalniku")
        assertFalse(svet.neznan(oz("w:sz w:val=\"24\"/"), "w:rPr"), "velikost z mejami racunalnika (3 in 96 pt)")
        assertTrue(svet.neznan(oz("w:pgSz w:w=\"5000\" w:h=\"16838\"/"), "w:sectPr"), "stran ozja od 100 mm")
        // ista oznaka pod drugim starsem: zacetek stevilcenja je znan, w:start roba odstavka ne (predpomnilnik po starsu)
        assertFalse(svet.neznan(oz("w:start w:val=\"1\"/"), "w:lvl"))
        assertTrue(svet.neznan(oz("w:start w:val=\"1\"/"), "w:pBdr"))
        assertFalse(svet.neznan(oz("w:start w:val=\"1\"/"), "w:lvl"))
        // slog VML: lastnost z obsegom razresi (lega) je neznana, lastnost z obsegom ne
        assertFalse(svet.neznan(oz("v:rect style=\"mso-wrap-style:square\"/"), "w:pict"))
        assertTrue(svet.neznan(oz("v:rect style=\"left:10pt\"/"), "w:pict"))
        // besedilo elementa z obsegom razresi (wp:posOffset): telefon geometrije nima
        assertTrue(svet.neznanoBesedilo("100", "wp:posOffset"))
        val odt = Svet("odt")
        assertFalse(odt.neznan(oz("style:text-properties fo:color=\"#ff0000\"/"), "style:style"))
        assertFalse(odt.neznan(oz("style:text-properties fo:font-size=\"12pt\"/"), "style:style"))
        assertTrue(odt.neznan(oz("style:paragraph-properties fo:line-height=\"10%\"/"), "style:style"))
    }

    /**
     * Pravilo b: nerazresena je oznaka, ki jo zadrzi samo »razresi« brez telefona; neznan atribut (v katerem koli vrstnem redu), neznan element,
     * okras crk in ponovitev so neznani (dvom kot na racunalniku).
     */
    @Test fun `presoja loci nerazreseno od neznanega`() {
        val svet = Svet("docx")
        assertEquals(Presoja.NERAZRESENA, svet.presoja(oz("w:rFonts w:asciiTheme=\"nekaj\"/"), "w:rPr"))
        assertEquals(Presoja.NEZNANA, svet.presoja(oz("w:rFonts w:asciiTheme=\"nekaj\" w:nekaj=\"1\"/"), "w:rPr"))
        assertEquals(Presoja.NEZNANA, svet.presoja(oz("w:rFonts w:nekaj=\"1\" w:asciiTheme=\"nekaj\"/"), "w:rPr"))
        assertEquals(Presoja.NEZNANA, svet.presoja(oz("w:nekaj/"), "w:rPr"))
        for (okras in listOf("w:emboss", "w:imprint", "w:outline", "w:shadow")) assertEquals(Presoja.NEZNANA, svet.presoja(oz("$okras w:val=\"1\"/"), "w:rPr"), okras)
        assertEquals(Presoja.NEZNANA, svet.presoja(oz("w:framePr w:x=\"100\"/"), "w:pPr"))
        assertEquals(Presoja.ZNANA, svet.presoja(oz("w:b/"), "w:rPr"))
        val p = svet.presojevalec()
        val sklad = listOf("w:document", "w:body", "w:p", "w:r", "w:rPr")
        assertEquals(Presoja.NERAZRESENA, p(oz("w:rFonts w:asciiTheme=\"nekaj\"/"), sklad))
        assertEquals(Presoja.NEZNANA, p(oz("w:rFonts w:asciiTheme=\"drugo\"/"), sklad), "ponovljena lastnost je neznana")
        assertEquals(Presoja.NEZNANA, Svet("odt").presoja(oz("style:text-properties style:font-relief=\"embossed\"/"), "style:style"))
    }

    /**
     * Vsak vnos seznama telefona in neskodljivih obmocij je v tabeli dovoljenega res »razresi«: ko racunalnik obseg spremeni, zastarel vnos pade
     * glasno. Kljuc ni hkrati na obeh seznamih (obmocje bi bilo brez ucinka).
     */
    @Test fun `seznam razresi telefona je v tabeli dovoljenega`() {
        fun imena(m: JsonObject) = m.entries.flatMap { (k, v) -> k.split(' ').map { it to v } }.toMap()
        assertEquals(emptySet(), RAZRESI_TELEFON intersect OBMOCJA.keys)
        val zastareli = (RAZRESI_TELEFON + OBMOCJA.keys).filterNot { vnos ->
            val pot = vnos.substringBefore('@')
            val atribut = vnos.substringAfter('@')
            val lastnost = Regex("\\{(.+)}$").find(atribut)?.groupValues?.get(1)
            listOf("docx", "odt").any { vrsta ->
                val elementi = imena(Dovoljeno.tabela.getValue(vrsta).jsonObject)
                val pravila = (elementi[pot] ?: elementi[pot.substringAfter('/')]) as? JsonObject ?: return@any false
                val a = atribut.substringBefore('{')
                var obseg: JsonElement? = imena(pravila)[a] ?: (elementi["*"] as? JsonObject)?.let(::imena)?.get(a)
                if (lastnost != null) obseg = (obseg as? JsonObject)?.let(::imena)?.get(lastnost)
                ((obseg as? JsonPrimitive)?.contentOrNull ?: "").split('|').contains("razresi")
            }
        }
        assertTrue(RAZRESI_TELEFON.size > 100)
        assertEquals(emptyList(), zastareli)
    }

    /**
     * Neskodljiva obmocja (tocka 3, usklajevalec 22. 12.): vsako ima primer na obeh straneh meje; v obmocju je oznaka znana, zunaj nerazresena
     * (pravilo b: NEPREVERJENO). Kljuc »stars/element@atribut« velja samo pod tem starsem.
     */
    @Test fun `neskodljiva obmocja na obeh straneh meje`() {
        // kljuc, stars, oznaka z @ namesto vrednosti (prazno: »element atribut="@"«), vrednosti v obmocju, zunaj njega
        class Meja(val kljuc: String, val stars: String, val notri: List<String>, val zunaj: List<String>, oznaka: String = "") {
            val vzorec = oznaka.ifEmpty { "${kljuc.substringAfterLast('/').substringBefore('@')} ${kljuc.substringAfter('@')}=\"@\"" } + "/"
        }
        fun m(k: String, stars: String, notri: String, zunaj: String, oznaka: String = "") = Meja(k, stars, notri.split(' '), zunaj.split(' '), oznaka)
        fun vec(kljuci: String, stars: String, notri: String, zunaj: String) = kljuci.split(' ').map { m(it, stars, notri, zunaj) }
        val docx = listOf(
            vec("w:pgSz@w:w w:pgSz@w:h", "w:sectPr", "5670 11906 31680", "5669 31681 A4"),
            listOf(m("w:gridSpan@w:val", "w:tcPr", "1 2 63", "0 64")),
            vec("w:pgMar@w:top w:pgMar@w:bottom w:pgMar@w:left w:pgMar@w:right", "w:sectPr", "0 1417 15840", "-1 15841"),
            vec("w:headerReference@w:type w:footerReference@w:type", "w:sectPr", "default first even", "odd"),
            listOf(m("w:footnote@w:type", "w:footnotes", "separator continuationSeparator normal", "continuationNotice"),
                m("w:endnote@w:type", "w:endnotes", "separator continuationSeparator normal", "continuationNotice"),
                m("w:cols@w:space", "w:sectPr", "0 708 2880", "-1 2881"),
                m("w:type@w:val", "w:sectPr", "nextPage", "continuous evenPage oddPage nextColumn"),
                m("w:gridCol@w:w", "w:tblGrid", "284 31680", "283 31681")),
            vec("w:tblW@w:type", "w:tblPr", "auto dxa pct", "nil"), vec("w:tcW@w:type", "w:tcPr", "auto dxa pct", "nil"),
            vec("w:tblW@w:w", "w:tblPr", "0 31680 100%", "-1 31681 101%"), vec("w:tcW@w:w", "w:tcPr", "0 31680 100%", "-1 31681 101%"),
            listOf(m("w:tblInd@w:w", "w:tblPr", "-1440 0 5670", "-1441 5671"), m("w:tblLayout@w:type", "w:tblPr", "fixed autofit", "auto")),
            vec("w:tblCellMar/w:left@w:w w:tblCellMar/w:right@w:w w:tblCellMar/w:start@w:w w:tblCellMar/w:end@w:w", "w:tblCellMar", "0 108 567", "-1 568"),
            vec("w:ind@w:left w:ind@w:start", "w:pPr", "-1440 0 6480", "-1441 6481"),
            vec("w:ind@w:right w:ind@w:end", "w:pPr", "0 6480", "-1 6481"),
            vec("w:ind@w:hanging w:ind@w:firstLine", "w:pPr", "0 360 1440", "-1 1441"),
            vec("w:spacing@w:before w:spacing@w:after", "w:pPr", "0 160 1440", "-1 1441"),
            listOf(m("w:spacing@w:line", "w:pPr", "240 278 1440", "239 1441"), m("w:spacing@w:lineRule", "w:pPr", "auto atLeast", "exact"),
                m("w:tab@w:pos", "w:tabs", "0 9072 15840", "-1 15841", "w:tab w:val=\"right\" w:pos=\"@\""),
                m("w:lvlJc@w:val", "w:lvl", "left start center right end", "both")),
            vec("w:rFonts@w:asciiTheme w:rFonts@w:hAnsiTheme", "w:rPr", "minorHAnsi majorAscii minorBidi majorEastAsia", "nekaj minor"),
            listOf(m("a:majorFont/a:latin@typeface", "a:majorFont", "Calibri Aptos", "Wingdings Symbol"),
                m("a:minorFont/a:latin@typeface", "a:minorFont", "Calibri Aptos", "Wingdings Symbol"),
                m("a:style/a:fillRef@idx", "a:style", "0 3 1999", "-1 2000")),
            vec("a:ext@cx a:ext@cy", "a:xfrm", "0 952500 20116800", "-1 20116801"), vec("a:off@x a:off@y", "a:xfrm", "0", "1 -1"),
            listOf(m("pic:spPr/a:prstGeom@prst", "pic:spPr", "rect", "ellipse"),
                m("v:shape@style{width}", "w:pict", "0pt 75pt 1584pt", "1585pt -1pt 10", "v:shape style=\"width:@\""),
                m("v:shape@style{height}", "w:pict", "0pt 37.5pt 1584pt", "1585pt -1pt 10", "v:shape style=\"height:@\"")),
        ).flatten()
        val odt = listOf(
            vec("style:page-layout-properties@fo:page-width style:page-layout-properties@fo:page-height", "style:page-layout", "100mm 21.001cm 1584pt", "99mm 1585pt 10%"),
            listOf(m("style:tab-stop@style:position", "style:tab-stops", "0cm 17cm 1584pt", "-1mm 1585pt 5%"),
                m("style:tab-stop@style:type", "style:tab-stops", "left center right char", "nekaj")),
            listOf(m("style:paragraph-properties@fo:line-height", "style:style", "100% 115% 300% normal", "99% 301% 0.5cm"),
                m("style:paragraph-properties@fo:margin-left", "style:style", "-1cm 0cm 11.4cm", "-1.1cm 11.44cm 5%"),
                m("style:paragraph-properties@fo:margin-right", "style:style", "0cm 11.4cm", "-1mm 11.44cm"),
                m("style:paragraph-properties@fo:text-indent", "style:style", "-2cm 1.25cm 2cm", "-2.1cm 2.1cm"),
                m("style:paragraph-properties@style:contextual-spacing", "style:style", "true false", "da"),
                m("style:list-level-label-alignment@fo:margin-left", "style:list-level-properties", "-1cm 0cm 6.985cm 11.4cm", "-1.1cm 11.44cm"),
                m("style:list-level-label-alignment@fo:text-indent", "style:list-level-properties", "-2cm -0.635cm 2cm", "-2.1cm 2.1cm"),
                m("style:table-column-properties@style:rel-column-width", "style:style", "1000* 16383* 65535*", "999* 65536* 5cm"),
                m("style:table-properties@table:align", "style:style", "margins left center right", "nekaj"),
                m("table:table-cell@office:value-type", "table:table-row", "string", "float"),
                m("table:table-column@table:number-columns-repeated", "table:table", "1 3 1024", "0 1025"),
                m("draw:frame@text:anchor-type", "text:p", "as-char", "char paragraph page"),
                m("draw:frame@svg:width", "text:p", "0cm 2cm 1584pt", "1585pt -1cm", "draw:frame text:anchor-type=\"as-char\" svg:width=\"@\""),
                m("draw:frame@svg:height", "text:p", "0cm 1cm 1584pt", "1585pt -1cm", "draw:frame text:anchor-type=\"as-char\" svg:height=\"@\""),
                m("draw:frame@draw:z-index", "text:p", "0 65535", "-1 65536", "draw:frame text:anchor-type=\"as-char\" draw:z-index=\"@\""),
                m("style:columns@fo:column-count", "style:section-properties", "0 1", "2 10"),
                m("style:columns@fo:column-gap", "style:section-properties", "0cm 1cm 144pt", "145pt -1pt"),
                m("style:graphic-properties@style:wrap", "style:style", "none parallel dynamic", "run-through"),
                m("style:graphic-properties@style:run-through", "style:style", "none parallel", "run-through",
                    "style:graphic-properties style:wrap=\"@\" style:run-through=\"foreground\""),
                m("style:table-cell-properties@style:writing-mode", "style:style", "lr-tb", "tb-rl rl-tb"),
                m("loext:graphic-properties@draw:fill", "style:style", "solid", "gradient hatch"),
                m("loext:graphic-properties@draw:fill-color", "style:style", "#ffffff #729fcf", "red #fff"),
                m("style:table-column-properties@style:column-width", "style:style", "0.5cm 2cm 1584pt", "0.49cm 1585pt")),
        ).flatten()
        assertEquals(OBMOCJA.keys, (docx + odt).map { it.kljuc }.toSet(), "vsako obmocje ima preizkus meje")
        val napake = ArrayList<String>()
        for ((vrsta, meje) in listOf("docx" to docx, "odt" to odt)) for (mj in meje) {
            for ((vrednosti, izid) in listOf(mj.notri to Presoja.ZNANA, mj.zunaj to Presoja.NERAZRESENA)) for (v in vrednosti) {
                val o = mj.vzorec.replace("@", v)
                val p = Svet(vrsta).presoja(oz(o), mj.stars)
                if (p != izid) napake += "${mj.kljuc}: <$o> pod ${mj.stars} je $p, pricakovano $izid"
            }
        }
        // obmocje velja samo v svojem okviru: plavajoci okvir, lik VML s polozajem, oblika lika, stran brez pisave (wp:extent ima od 18.00 obseg v tabeli)
        for ((vrsta, o, stars) in listOf(Triple("odt", "draw:frame text:anchor-type=\"char\" svg:width=\"2cm\"/", "text:p"),
                Triple("odt", "draw:frame svg:width=\"2cm\"/", "text:p"), Triple("docx", "v:shape style=\"position:absolute;width:75pt\"/", "w:pict"),
                Triple("docx", "a:prstGeom prst=\"rect\"/", "wps:spPr"),
                Triple("docx", "a:latin typeface=\"Calibri\"/", "a:rPr")))
            if (Svet(vrsta).presoja(oz(o), stars) == Presoja.ZNANA) napake += "<$o> pod $stars ne sme biti znan"
        assertEquals(emptyList(), napake, napake.joinToString("\n"))
    }
}
