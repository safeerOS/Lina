package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.assertTimeoutPreemptively
import java.io.ByteArrayOutputStream
import java.io.File
import java.time.Duration
import java.util.Base64
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.Deflater
import java.util.zip.DeflaterOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Izbira bralnika, rok in prevod izida z laznim okoljem. Pravi vir preveri src/lib/lina/android-bralnik.test.ts, pravi WebView emulator. */
class IstiBralnikTest {
    private class Okolje(private val delo: (oddaj: (String?) -> Unit) -> Unit) : OkoljeBralnika {
        var zagonov = 0
        val ustavitve = ArrayList<Boolean>()
        override fun zacni(ime: String, bajti: ByteArray, oddaj: (String?) -> Unit) { zagonov++; delo(oddaj) }
        override fun ustavi(visi: Boolean) { ustavitve += visi }
    }
    private fun odda(izid: String?) = Okolje { it(izid) }
    private val dopis = javaClass.getResource("/dokumenti/navadni/1-dopis.docx")!!.readBytes()
    private fun pripravi(o: OkoljeBralnika?, b: ByteArray = dopis, rokMs: Long = 5_000) = pripraviPriponko("dopis.docx", b, Ponudnik.GROK, o?.let { IstiBralnik(it, rokMs) })
    private fun prebran(o: OkoljeBralnika?, b: ByteArray = dopis) = assertIs<PripravljenaPriponka.Besedilna>(pripravi(o, b))
    private fun jsonBesedilo(s: String, oznake: String = "") = """{"besedilo":${kotlinx.serialization.json.JsonPrimitive(s)}$oznake}"""
    private fun razlog(o: OkoljeBralnika?, b: ByteArray = dopis) = assertIs<PripravljenaPriponka.Napaka>(pripravi(o, b)).razlog?.name
    private fun zip(vararg vnosi: Pair<String, String>) = ByteArrayOutputStream().also { o ->
        ZipOutputStream(o).use { z -> for ((ime, b) in vnosi) { z.putNextEntry(ZipEntry(ime)); z.write(b.toByteArray()); z.closeEntry() } }
    }.toByteArray()
    private fun office(glavni: String, xml: String) = zip("[Content_Types].xml" to "<Types/>", "_rels/.rels" to "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
        "<Relationship Id=\"r\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"$glavni\"/></Relationships>", glavni to xml)
    /** Dokument, ki ga Kotlinov bralnik prebere brez oznak. */
    private fun cist(vararg vrstice: String) = office("word/document.xml", "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>" +
        vrstice.joinToString("") { "<w:p><w:r><w:t>$it</w:t></w:r></w:p>" } + "</w:body></w:document>")

    @Test fun `besedilo in oznake istega bralnika gredo naprej nespremenjeni`() {
        val o = odda(jsonBesedilo("Račun 12\t1.234,56 EUR\u200B"))
        val p = prebran(o)
        assertEquals("Račun 12\t1.234,56 EUR\u200B", p.besedilo, "o nevidnih znakih je odlocil ze bralnik")
        assertTrue(p.opozorila.isEmpty() && p.izvirnik == null)
        assertEquals(1 to listOf(false), o.zagonov to o.ustavitve, "po branju se okolje unici")
        val odt = javaClass.getResource("/dokumenti/navadni/1-dopis.odt")!!.readBytes()
        assertEquals("ODT", prebran(odda(jsonBesedilo("ODT")), odt).besedilo)
        val oznake = mapOf("skrito" to OpozoriloDokumenta.SKRITO, "nevidniZnaki" to OpozoriloDokumenta.SKRITO, "skritiListi" to OpozoriloDokumenta.SKRITO,
            "pregled" to OpozoriloDokumenta.NEPREVERJENO, "neprebrano" to OpozoriloDokumenta.NEPREBRANO)
        val oznaceni = oznake.keys.associateWith { prebran(odda(jsonBesedilo("Vidno", ""","izpusceno":["$it","$it"]"""))) }
        assertEquals(oznake, oznaceni.mapValues { it.value.opozorila.single() })
        for (b in oznaceni.values) {
            assertEquals("Vidno\n[${b.opozorila.single().zaModel}]", b.besedilo)
            assertContentEquals(b.besedilo.toByteArray(), b.izvirnik)
        }
        // »neprebrano« so na racunalniku tudi komentarji in sledene spremembe
        for (x in listOf("komentar", "sledene")) assertTrue(x in OpozoriloDokumenta.NEPREBRANO.zaModel, x)
    }

    @Test fun `zavrnitev bralnika je koncna in pove svoj razlog, prazno besedilo tudi`() {
        val razlogi = mapOf("sifriran" to "ZASCITEN_DOKUMENT", "velik" to "PREVELIK_DOKUMENT", "bomba" to "PREVELIK_DOKUMENT", "prazen" to "PRAZEN_DOKUMENT", "pdfSken" to "PRAZEN_DOKUMENT",
            "poskodovan" to "POSKODOVAN_DOKUMENT", "vrsta" to "POSKODOVAN_DOKUMENT", "kodiranje" to "NEBERLJIV_DOKUMENT")
        assertEquals(razlogi, razlogi.mapValues { (r, _) -> razlog(odda("""{"razlog":"$r"}""")) })
        assertEquals("PRAZEN_DOKUMENT", razlog(odda(jsonBesedilo(" \n"))))
    }

    /** Pravi dokumenti (LibreOffice): dokument -> izid jedra (da je pravi, potrdi android-bralnik.test.ts) -> razlog -> besedilo, ki ga vidi lastnik. */
    @Test fun `zavrnjen dokument pove svoj vzrok v vseh jezikih`() {
        val app = File("../app/src/main")
        val pogled = File(app, "kotlin/si/safeer/lina/asistent/LinaPogovorPogled.kt").readText()
        fun besedilo(jezik: String, niz: String) = Regex("""name="$niz">([^<]*)<""").find(File(app, "res/values$jezik/strings.xml").readText())?.groupValues?.get(1).orEmpty()
        fun dokument(ime: String) = javaClass.getResource("/zavrnjeni/$ime")!!.readBytes()
        val nizi = Json.parseToJsonElement(dokument("zavrnitve.json").decodeToString()).jsonArray.map { it.jsonObject }.map { z ->
            fun v(k: String) = z.getValue(k).jsonPrimitive.content
            val ime = v("datoteka")
            assertEquals(v("razlog") to v("rezerva"), razlog(odda(z.getValue("izid").toString()), dokument(ime)) to razlog(odda(null), dokument(ime)), ime)
            assertTrue("RazlogPriponke.${v("razlog")} -> R.string.${v("niz")}\n" in pogled && v("sl") in besedilo("-sl", v("niz")), ime)
            v("niz")
        }.toSet()
        assertEquals(4, nizi.size)
        for (n in nizi) {
            val prevodi = listOf("", "-sl", "-de", "-es", "-fr", "-it").map { besedilo(it, n) }
            assertTrue(prevodi.toSet().size == 6 && prevodi.all { "%1\$s" in it && (if (n == "chat_attach_protected") Regex("password|geslom|Passwort|contraseña|mot de passe") else Regex("PDF|DOCX.*ODT")).containsMatchIn(it) }, "$n $prevodi")
        }
        assertNull(zaznajVrstoPriponke(dokument("z-geslom.docx").copyOf(512), "pismo.doc"), "stari .doc nima gesla in ostane nepodprta vrsta")
    }

    /** Postavitve takrat ni pregledal nihce: brez oznake lastnik in model ne bi vedela, da dokumenta ni bral isti bralnik kot na racunalniku. */
    @Test fun `brez veljavnega izida dokument prebere Kotlinov bralnik, vedno z oznako`() {
        val ponudba = cist("Ponudba 1.234,56 EUR")
        assertEquals(emptySet(), prebran(null, ponudba).opozorila)
        val oznaka = "\n[${OpozoriloDokumenta.NEPREVERJENO.zaModel}]"
        val neveljavni = listOf(null, "", "null", "[]", "{", "{}", "true", """{"besedilo":5}""", """{"besedilo":null}""", """{"razlog":"cas"}""", """{"razlog":"novo"}""", """{"razlog":null}""",
            """{"besedilo":"x","izpusceno":["novo"]}""", """{"besedilo":"x","izpusceno":["skrito","novo"]}""", """{"besedilo":"x","izpusceno":"skrito"}""", """{"besedilo":"x","izpusceno":[["skrito"]]}""")
        val okolja = neveljavni.map { "$it" to odda(it) } + listOf("izjema" to Okolje { error("WebView manjka") }, "pomnilnik" to Okolje { throw OutOfMemoryError() })
        for ((ime, o) in okolja) {
            val p = prebran(o, ponudba)
            assertEquals("Ponudba 1.234,56 EUR$oznaka" to setOf(OpozoriloDokumenta.NEPREVERJENO), p.besedilo to p.opozorila, ime)
            assertContentEquals(p.besedilo.toByteArray(), p.izvirnik, "racunalnik izve isto")
            assertEquals(1, o.ustavitve.size, ime)
        }
        val drugic = Okolje { it(null); it(jsonBesedilo("prepozno")) }
        assertTrue("Ana Novak" in prebran(drugic).besedilo, "steje prva oddaja")
        // dolg dokument: ves izvlecek za racunalnik (drugi prehod) ima isto oznako
        val dolg = prebran(odda(null), cist(*Array(3_000) { "Postavka ${it + 1}: 1.234,56 EUR" }))
        assertEquals(setOf(OpozoriloDokumenta.NEPREVERJENO, OpozoriloDokumenta.DELNO), dolg.opozorila)
        assertTrue(dolg.izvirnik!!.decodeToString().endsWith("Postavka 3000: 1.234,56 EUR$oznaka"))
    }

    /** Preizkus na emulatorju (emulator/preveri.py) pravi WebView loci od rezerve samo po tej oznaki; brez nje bi bil zelen tudi ob rezervi. */
    @Test fun `rezerva dokumente za emulator oznaci drugace kot bralnik racunalnika`() {
        val ne = OpozoriloDokumenta.NEPREVERJENO
        for ((ime, oznake) in mapOf("lina-racun.docx" to setOf(ne), "lina-skrito.docx" to setOf(OpozoriloDokumenta.SKRITO, ne), "lina-dopis.odt" to setOf(ne))) {
            assertEquals(oznake, prebran(odda(null), javaClass.getResource("/dokumenti/emulator/$ime")!!.readBytes()).opozorila, ime)
        }
    }

    @Test fun `po roku se okolje ustavi in dokument prebere Kotlinov bralnik`() {
        assertTrue(ROK_BRALNIKA_MS in 1..10_000)
        val o = Okolje { oddaj -> thread(isDaemon = true) { Thread.sleep(1_500); oddaj(jsonBesedilo("prepozno")) } }
        val p = assertTimeoutPreemptively(Duration.ofSeconds(20)) { assertIs<PripravljenaPriponka.Besedilna>(pripravi(o, rokMs = 100)) }
        assertTrue("Ana Novak" in p.besedilo && OpozoriloDokumenta.NEPREVERJENO in p.opozorila)
        assertEquals(listOf(true), o.ustavitve, "izvajanje, ki visi, se prekine")
    }

    @Test fun `en dokument naenkrat v celi aplikaciji`() {
        val hkrati = AtomicInteger()
        val najvec = AtomicInteger()
        fun okolje() = object : OkoljeBralnika {
            override fun zacni(ime: String, bajti: ByteArray, oddaj: (String?) -> Unit) {
                najvec.accumulateAndGet(hkrati.incrementAndGet(), ::maxOf)
                thread { Thread.sleep(50); oddaj(jsonBesedilo("x")) }
            }
            override fun ustavi(visi: Boolean) { hkrati.decrementAndGet() }
        }
        val izidi = java.util.concurrent.ConcurrentLinkedQueue<String>()
        List(4) { thread { izidi += prebran(okolje()).besedilo } }.forEach { it.join() }
        assertEquals(List(4) { "x" } to 1, izidi.toList() to najvec.get())
    }

    @Test fun `model dobi besedilo do meje na celi vrstici, racunalnik vse`() {
        val vse = (1..3_000).joinToString("\n") { "Postavka $it\t1.234,56 EUR" }
        assertTrue(vse.length > NAJVEC_ZNAKOV_DATOTEKE)
        val p = prebran(odda(jsonBesedilo(vse, ""","izpusceno":["skrito"]""")))
        assertEquals(setOf(OpozoriloDokumenta.SKRITO, OpozoriloDokumenta.DELNO), p.opozorila)
        val zaModel = p.besedilo.substringBefore("\n[")
        assertTrue(zaModel.length in NAJVEC_ZNAKOV_DATOTEKE - 100..NAJVEC_ZNAKOV_DATOTEKE && vse.startsWith("$zaModel\n"), "rez na celi vrstici: ${zaModel.takeLast(40)}")
        assertTrue(p.besedilo.endsWith("\n[${OpozoriloDokumenta.SKRITO.zaModel}]\n[${OpozoriloDokumenta.DELNO.zaModel}]"))
        assertEquals("$vse\n[${OpozoriloDokumenta.SKRITO.zaModel}]", p.izvirnik!!.decodeToString())
        val rob = "a".repeat(NAJVEC_ZNAKOV_DATOTEKE)
        assertEquals(rob, prebran(odda(jsonBesedilo(rob))).besedilo)
        val cez = prebran(odda(jsonBesedilo("$rob\nb")))
        assertEquals(setOf(OpozoriloDokumenta.DELNO), cez.opozorila)
        assertEquals("$rob\nb", cez.izvirnik!!.decodeToString())
    }

    @Test fun `preglednica in arhiv do bralnika ne prideta`() {
        val o = odda(jsonBesedilo("x"))
        assertEquals("dopis.docx.xlsx.zip", assertIs<PripravljenaPriponka.Binarna>(pripravi(o, office("xl/workbook.xml", "<workbook/>"))).priponka.ime)
        assertIs<PripravljenaPriponka.Binarna>(pripravi(o, zip("src/main.kt" to "fun main() {}")))
        assertEquals(0, o.zagonov)
    }

    @Test fun `razpakiranje mostu ima mejo in loci bombo od poskodbe`() {
        fun stisni(b: ByteArray) = ByteArrayOutputStream().also { o -> DeflaterOutputStream(o, Deflater(9, true)).use { it.write(b) } }.toByteArray()
        fun b64(b: ByteArray) = Base64.getEncoder().encodeToString(b)
        val b = ByteArray(200_000) { (it * 31 / 7).toByte() }
        val tok = stisni(b)
        assertContentEquals(b, Base64.getDecoder().decode(napihniZaBralnik(b64(tok), b.size)))
        assertEquals("!", napihniZaBralnik(b64(tok), b.size - 1))
        assertEquals("!", napihniZaBralnik(b64(stisni(ByteArray(NAJVEC_BAJTOV_PRIPONK + 1))), Int.MAX_VALUE), "tudi stran ne more zahtevati vec")
        assertEquals("", napihniZaBralnik(b64(stisni(ByteArray(0))), 10))
        assertNull(napihniZaBralnik(b64(tok.copyOf(tok.size / 2)), b.size), "nepopoln tok")
        assertNull(napihniZaBralnik(b64(byteArrayOf(-1, -1, -1, -1)), 100), "poskodovan tok")
        assertNull(napihniZaBralnik("ni base64!", 100))
    }
}
