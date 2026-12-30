package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import java.io.File
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class KonecIzrekaTest {
    @Test
    fun `seznama besed sta enaka kot na racunalniku`() {
        val vir = File("../../../src/lib/lina/tisina.ts").readText()
        fun blok(ime: String) = vir.substringAfter("const $ime = ").substringBefore("]);").lines().filterNot { it.trim().startsWith("//") }.joinToString("\n")
        assertEquals(Regex("\"([a-z]+)\"").findAll(blok("NEDOKONCANO")).map { it.groupValues[1] }.toSet(), NEDOKONCANO)
        assertEquals(Regex("\\[\"([a-z]+)\", (\\d)]").findAll(blok("NEDOKONCAN_GLAGOL")).associate { it.groupValues[1] to it.groupValues[2].toInt() }, NEDOKONCAN_GLAGOL)
    }

    @Test
    fun `nedokoncan izrek`() {
        for (b in listOf("Povejte, da", "Pridem jutri, če", "Povejte,", "jaz bi rada", "ali lahko", "Povejte, da pridem čez", "040 123", "številka je 040123")) assertTrue(jeNedokoncan(b), b)
        for (b in listOf("", "Da.", "Ne bo.", "Rada bi.", "Tako je.", "Pridem jutri.", "ob 8", "040 123 456", "številka je nič štiri nič")) assertFalse(jeNedokoncan(b), b)
    }

    @Test
    fun `besede istega govora so enake ne glede na locila, velike crke in stresice`() {
        assertEquals(listOf("cez", "8", "dni", "pridem"), besede(" Čez 8 dni: pridem! "))
    }

    @Test
    fun `govor je glasnejsi od ozadja, stalen sum po casu ni govor`() {
        fun okvir(raven: Int) = ByteArray(640) { if (it % 2 == 0) (raven and 0xFF).toByte() else (raven shr 8).toByte() }
        val z = ZaznavaGovora()
        assertFalse(z.govor(ByteArray(0)))
        assertFalse(z.govor(okvir(0)))
        assertFalse(z.govor(okvir(100)), "tiha linija")
        assertTrue(z.govor(okvir(-2_000)))
        assertFalse(z.govor(okvir(100)))
        assertTrue((1..200).all { z.govor(okvir(2_000)) }, "4 s govora")
        repeat(3_000) { z.govor(okvir(2_000)) }
        assertFalse(z.govor(okvir(2_000)), "sum po minuti")
    }

    @Test
    fun `besedila med aplikacijo in lupino`() {
        assertEquals(listOf(true, false), listOf(true, false).map { GovorLupine.preberiUkaz(GovorLupine.ukaz(it)) })
        val s = GovorLupine.preberi(GovorLupine.sporocilo(GovorLupine.Stanje.BESEDILO, "Rekla je: \"čaj\"\n", koncno = true))!!
        assertEquals(listOf(GovorLupine.Stanje.BESEDILO, "Rekla je: \"čaj\"\n", true), listOf(s.stanje, s.besedilo, s.koncno))
        for (tuje in listOf("", "x", "[]", "{}", """{"type":"clear"}""", """{"type":"govor","stanje":"NEKAJ"}""", """{"type":{},"stanje":"BESEDILO"}""")) {
            assertNull(GovorLupine.preberi(tuje), tuje)
            assertNull(GovorLupine.preberiUkaz(tuje), tuje)
        }
        assertNull(GovorLupine.preberiUkaz(GovorLupine.sporocilo(GovorLupine.Stanje.PRIPRAVLJENA)), "sporocilo lupine ni ukaz")
    }

    @Test
    fun `zapoznel konec prejsnjega klica razpoznave naslednjega ne ustavi`() {
        class P : PrepisKlica.Poslusalec {
            var pripravljen = 0
            override fun pripravljen() { pripravljen++ }
            override fun besedilo(besedilo: String, koncno: Boolean) {}
            override fun prekinjen() {}
            override fun odpoved(razlog: String) {}
        }
        val ukazi = mutableListOf<Boolean?>()
        val l = PrepisLupine()
        val prvi = P(); val drugi = P()
        l.zacni(prvi)
        l.odprto { ukazi += GovorLupine.preberiUkaz(it) }
        l.zacni(drugi)
        l.koncaj(prvi)
        l.sporocilo(GovorLupine.sporocilo(GovorLupine.Stanje.PRIPRAVLJENA))
        assertEquals(listOf<Boolean?>(true, true), ukazi)
        assertEquals(0 to 1, prvi.pripravljen to drugi.pripravljen)
        l.koncaj(drugi)
        assertEquals(false, ukazi.last())
    }
}
