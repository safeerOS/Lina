package si.safeer.lina.samostojna

import java.io.File
import java.io.IOException
import kotlin.io.path.createTempDirectory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ZasebnaShrambaTest {
    private val mapa: File = createTempDirectory("zasebna").toFile()
    private val datoteka = File(mapa, "pogovor.json")
    private val kopije = mutableListOf<String>()
    private fun sifra(b: Int = 7) = SifraZapisov { ByteArray(32) { b.toByte() } }
    private fun shramba(s: SifraZapisov?) = SifriranaShramba(DatotecnaShramba(datoteka), s) { kopije += it }

    @Test fun `na disku ni besedila, branje ga vrne`() {
        shramba(sifra()).shrani("skrivni načrt č š ž")
        assertFalse(datoteka.readText().contains("načrt"))
        assertEquals("skrivni načrt č š ž", shramba(sifra()).preberi())
    }

    @Test fun `isto besedilo da vsakic drug tajnopis`() = assertNotEquals(sifra().zakleni("a"), sifra().zakleni("a"))

    @Test fun `star zapis se ob branju zaklene in ostane enak`() {
        datoteka.writeText("""[{"staro":1}]""")
        assertEquals("""[{"staro":1}]""", shramba(sifra()).preberi())
        assertTrue(SifraZapisov.jeSifrirano(datoteka.readText()))
        assertEquals("""[{"staro":1}]""", shramba(sifra()).preberi())
    }

    @Test fun `zacasno nedosegljiv kljuc ne prepise pogovora`() {
        PogovorShramba(shramba(sifra())).dodaj("lastnik", "pomembno")
        val prej = datoteka.readText()
        var dela = false
        val s = SifraZapisov { if (dela) ByteArray(32) { 7 } else throw IOException("keystore") }
        PogovorShramba(shramba(s)).dodaj("lastnik", "novo")
        assertEquals(prej, datoteka.readText())
        assertTrue(kopije.isEmpty())
        dela = true
        assertEquals(listOf("pomembno"), PogovorShramba(shramba(s)).vsa().map { it.besedilo })
    }

    @Test fun `po neuspelem branju in vrnitvi kljuca pisanje ostane zaprto do novega branja`() {
        shramba(sifra()).shrani("staro")
        var dela = false
        val sh = shramba(SifraZapisov { if (dela) ByteArray(32) { 7 } else throw IOException("keystore") })
        assertFailsWith<IOException> { sh.preberi() }
        dela = true
        assertFailsWith<IOException> { sh.shrani("prazno") }
        assertEquals("staro", sh.preberi())
        sh.shrani("novo")
        assertEquals("novo", shramba(sifra()).preberi())
    }

    @Test fun `trajno neberljiv zapis gre najprej v kopijo`() {
        shramba(sifra(1)).shrani("staro")
        val surovo = datoteka.readText()
        val sh = shramba(sifra(2))
        assertNull(sh.preberi())
        assertEquals(listOf(surovo), kopije)
        sh.shrani("novo")
        assertEquals("novo", sh.preberi())
    }

    @Test fun `neuspela kopija pusti pisanje zaprto`() {
        shramba(sifra(1)).shrani("staro")
        val surovo = datoteka.readText()
        val sh = SifriranaShramba(DatotecnaShramba(datoteka), sifra(2)) { throw IOException("poln disk") }
        assertFailsWith<IOException> { sh.preberi() }
        assertFailsWith<IOException> { sh.shrani("novo") }
        assertEquals(surovo, datoteka.readText())
    }

    @Test fun `brez Keystore ostane kot prej, sifriranega pa ne prepise`() {
        shramba(null).shrani("navadno")
        assertEquals("navadno", datoteka.readText())
        shramba(sifra()).preberi()
        val sh = shramba(null)
        assertFailsWith<IOException> { sh.preberi() }
        assertFailsWith<IOException> { sh.shrani("x") }
    }

    @Test fun `spremenjen tajnopis se ne odklene`() {
        val z = sifra().zakleni("abc")
        val i = z.length - 6
        assertFailsWith<NeberljivZapis> { sifra().odkleni(z.substring(0, i) + (if (z[i] == 'A') 'B' else 'A') + z.substring(i + 1)) }
        assertFailsWith<NeberljivZapis> { sifra().odkleni("LINA1:***") }
        assertFailsWith<NeberljivZapis> { sifra().odkleni("LINA1:AAAA") }
    }

    @Test fun `star zapis, ki se po odklepanju ne ujema, ostane nedotaknjen`() {
        // osamljen nadomestni znak se v UTF-8 izgubi
        val zapisano = mutableListOf<String>()
        val notranja = object : Shramba {
            override fun preberi() = "a\uD800b"
            override fun shrani(vsebina: String) { zapisano += vsebina }
        }
        assertEquals("a\uD800b", SifriranaShramba(notranja, sifra()) {}.preberi())
        assertTrue(zapisano.isEmpty())
    }

    @Test fun `mesana datoteka spomina, ze zaklenjene vrstice se ne zaklenejo dvakrat`() {
        SpominPogovorov(mapa, sifra = sifra()).zapisi("ena", "dva")
        spominDatoteka().appendText("5\tlina\ttri\n")
        assertEquals(listOf("ena", "dva", "tri"), SpominPogovorov(mapa, sifra = sifra()).vsi().map { it.besedilo })
        assertFalse(spominDatoteka().readText().contains("tri"))
    }

    /** Kljuc ob zagonu ni na voljo, nato se vrne. */
    private var dela = false
    private fun zamudnik() = shramba(SifraZapisov { if (dela) ByteArray(32) { 7 } else throw IOException("keystore") })

    @Test fun `dnevnik klicev po vrnitvi kljuca spet zapisuje`() {
        fun klic(id: String) = ZapisKlica(id = id, stevilka = "+38640111222", casZacetka = 1L, trajanjeS = 1, povzetek = "Povzetek $id")
        assertTrue(DnevnikKlicev(shramba(sifra())).dodaj(klic("a")))
        val d = DnevnikKlicev(zamudnik())
        assertFalse(d.dodaj(klic("b")))
        dela = true
        assertTrue(d.dodaj(klic("c")))
        assertEquals(setOf("a", "c"), DnevnikKlicev(shramba(sifra())).seznam().map { it.id }.toSet())
    }

    @Test fun `pogovor po vrnitvi kljuca zdruzi staro in vmesno`() {
        PogovorShramba(shramba(sifra())).dodaj("lastnik", "staro", java.time.Instant.ofEpochSecond(1))
        val p = PogovorShramba(zamudnik())
        p.dodaj("lastnik", "vmes", java.time.Instant.ofEpochSecond(2))
        dela = true
        p.dodaj("lina", "novo", java.time.Instant.ofEpochSecond(3))
        assertEquals(listOf("staro", "vmes", "novo"), PogovorShramba(shramba(sifra())).vsa().map { it.besedilo })
    }

    @Test fun `zgodovina seje po vrnitvi kljuca zdruzi staro in vmesno v tekoci seji`() {
        ZgodovinaSeje(shramba(sifra())).apply { dodaj("a", "b", 1); novaSeja(2); dodaj("c", "d", 3) }
        val z = ZgodovinaSeje(zamudnik())
        z.dodaj("e", "f", 4)
        dela = true
        z.dodaj("g", "h", 5)
        val po = ZgodovinaSeje(shramba(sifra())).vsi()
        assertEquals("abcdefgh", po.joinToString("") { it.besedilo })
        assertEquals(listOf(0, 0, 1, 1, 1, 1, 1, 1), po.map { it.seja })
    }

    @Test fun `izbris brez kljuca res izbrise ali pove, da ni`() {
        ZgodovinaSeje(shramba(sifra())).dodaj("a", "b", 1)
        val z = ZgodovinaSeje(zamudnik())
        assertFalse(z.izbrisi())
        File(mapa, "pogovor.json.neberljivo.1").writeText("x")
        File(mapa, "drugo.json").writeText("x")
        assertTrue(izbrisiZapis(mapa, "pogovor.json"))
        assertEquals(listOf("drugo.json"), mapa.list()!!.toList())
        File(mapa, "poln.json").apply { mkdirs() }.resolve("ostane").writeText("x")
        assertFalse(izbrisiZapis(mapa, "poln.json"))
        dela = true
        assertTrue(z.vsi().isEmpty())
    }

    @Test fun `pisanje brez prejsnjega branja neberljiv zapis najprej shrani v kopijo`() {
        shramba(sifra(1)).shrani("staro")
        val surovo = datoteka.readText()
        shramba(sifra(2)).shrani("novo")
        assertEquals(listOf(surovo), kopije)
    }

    @Test fun `neuspela selitev spomina ne ustavi branja in ne izgubi vrstic`() {
        SpominPogovorov(mapa).zapisi("ena", "dva")
        // mapa z imenom zacasne datoteke prepreci zamenjavo
        File(mapa, SpominPogovorov.DATOTEKA + ".tmp").apply { mkdirs() }.resolve("x").writeText("x")
        val s = SpominPogovorov(mapa, sifra = sifra())
        assertEquals(listOf("ena", "dva"), s.vsi().map { it.besedilo })
        assertEquals(2, s.zapisi("tri", "stiri"))
        assertEquals(listOf("ena", "dva", "tri", "stiri"), s.vsi().map { it.besedilo })
    }

    private fun spominDatoteka() = File(mapa, SpominPogovorov.DATOTEKA)

    @Test fun `spomin pogovorov je zaklenjen po vrsticah, stari se prenese`() {
        SpominPogovorov(mapa).zapisi("stara banka", "stari odgovor")
        val s = SpominPogovorov(mapa, sifra = sifra())
        s.zapisi("nova zobozdravnica", "novi odgovor")
        assertFalse(Regex("banka|zobozdravnica|odgovor").containsMatchIn(spominDatoteka().readText()))
        assertEquals(listOf("stara banka", "stari odgovor", "nova zobozdravnica", "novi odgovor"), s.vsi().map { it.besedilo })
        assertTrue(s.prikliči("banka").contains("stara banka"))
    }

    @Test fun `spomin ob nedosegljivem kljucu nicesar ne zapise in ne pokvari`() {
        SpominPogovorov(mapa, sifra = sifra()).zapisi("ena", "dva")
        val prej = spominDatoteka().readText()
        val s = SpominPogovorov(mapa, sifra = SifraZapisov { throw IOException("keystore") })
        assertEquals(0, s.zapisi("tri", "stiri"))
        assertEquals(0, s.zapisiUvozene(listOf(SpominPogovorov.Obrat(1, "lina", "pet"))))
        assertEquals(emptyList(), s.vsi())
        assertEquals(prej, spominDatoteka().readText())
    }

    @Test fun `prenos starega spomina ne skrajsa zgodovine`() {
        val stari = SpominPogovorov(mapa, mejaB = 20_000)
        repeat(90) { stari.zapisi("vprasanje stevilka $it z nekaj dodatnega besedila", "odgovor stevilka $it z nekaj dodatnega besedila") }
        val n = stari.vsi().size
        assertEquals(180, n)
        assertEquals(n, SpominPogovorov(mapa, mejaB = 20_000, sifra = sifra()).vsi().size)
        SpominPogovorov(mapa, mejaB = 20_000, sifra = sifra()).zapisi("se eno", "se en")
        assertEquals(n + 2, SpominPogovorov(mapa, mejaB = 20_000, sifra = sifra()).vsi().size)
    }

    @Test
    fun `ob zagonu se stari spomin zaklene brez branja pogovora`() {
        SpominPogovorov(mapa).zapisi("stara banka", "stari odgovor")
        SpominPogovorov(mapa, sifra = sifra()).zakleniStare()
        val vrstice = File(mapa, "spomin-pogovorov.tsv").readLines()
        assertEquals(2, vrstice.size)
        assertTrue(vrstice.all { SifraZapisov.jeSifrirano(it) })
        assertEquals(listOf("stara banka", "stari odgovor"), SpominPogovorov(mapa, sifra = sifra()).vsi().map { it.besedilo })
    }

    @Test
    fun `ista neberljiva vsebina dobi eno kopijo, druga svojo`() {
        mapa.mkdirs()
        val f = File(mapa, "graf.json").apply { writeText("LINA1:prva") }
        repeat(3) { kopirajNeberljivo(f) }
        f.writeText("LINA1:druga")
        kopirajNeberljivo(f)
        assertEquals(setOf("LINA1:prva", "LINA1:druga"), mapa.listFiles { x -> x.name.startsWith("graf.json.neberljivo.") }!!.map { it.readText() }.toSet())
        assertEquals(3, mapa.listFiles()!!.size)
        val bajti = "LINA1:".toByteArray() + byteArrayOf(-1, -2, 0)
        f.writeBytes(bajti)
        kopirajNeberljivo(f)
        assertTrue(mapa.listFiles { x -> x.name.startsWith("graf.json.neberljivo.") }!!.any { it.readBytes().contentEquals(bajti) })
        assertTrue(izbrisiZapis(mapa, "graf.json"))
    }
}
