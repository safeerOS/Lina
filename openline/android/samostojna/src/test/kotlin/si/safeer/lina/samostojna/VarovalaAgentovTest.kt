package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.File
import java.security.MessageDigest

/**
 * Naloga 41: skupni vektorji s racunalnikom (src/lib/lina/varovala-agentov-vektorji.json = skupni-vektorji/varovala-agentov-v1.json;
 * isti sha256 zaklene tudi naloga-41-varovala.test.ts na racunalniku).
 */
class VarovalaAgentovTest {
    private val datoteka = File("../skupni-vektorji/varovala-agentov-v1.json")
    private val koren = Json.parseToJsonElement(datoteka.readText(Charsets.UTF_8)).jsonObject

    @Test
    fun `vektorji so enaki kot na racunalniku`() {
        val sha = MessageDigest.getInstance("SHA-256").digest(datoteka.readBytes()).joinToString("") { "%02x".format(it) }
        assertEquals(SHA_VEKTORJEV, sha)
    }

    @Test
    fun `razvrstitev po besedilu, strozja od oznake`() {
        val v = koren.getValue("razvrstitev").jsonArray
        assertTrue(v.size >= 20)
        for (x in v) {
            val o = x.jsonObject
            val b = o.getValue("besedilo").jsonPrimitive.content
            val oznaka = o["oznaka"]?.jsonPrimitive?.contentOrNull
            assertEquals(o.getValue("razred").jsonPrimitive.content, VarovalaAgentov.razvrstiSporociloAgenta(b, oznaka).name.lowercase(), "$b / $oznaka")
        }
    }

    @Test
    fun `iskalnik skrivnosti`() {
        for (x in koren.getValue("skrivnosti").jsonArray) {
            val o = x.jsonObject
            val b = o.getValue("besedilo").jsonPrimitive.content
            val pricakovano = o.getValue("zadetki").jsonArray.map { it.jsonPrimitive.content }
            val z = VarovalaAgentov.pregledOdhodnega(b)
            if (pricakovano.isEmpty()) assertEquals(emptyList<String>(), z, b)
            for (p in pricakovano) assertTrue(p in z, "$b: $z")
        }
    }

    @Test
    fun `dolg niz s pikami ali vezaji pred naslovom z geslom ne zastane`() {
        for (z in listOf("a.", "a-", "a+")) {
            val zacetek = System.nanoTime()
            assertTrue("geslo-v-naslovu" in VarovalaAgentov.pregledOdhodnega(z.repeat(100_000) + " http://u:Zelena7@h"), z)
            assertTrue(System.nanoTime() - zacetek < 3_000_000_000, "$z: ${(System.nanoTime() - zacetek) / 1_000_000} ms")
        }
    }

    @Test
    fun `zelo dolga pot ne podre iskalnika in ne zastane`() {
        val zacetek = System.nanoTime()
        for (n in listOf(100_000, 10_000, 1_000))
            assertEquals(listOf("nakljucni-niz"), VarovalaAgentov.pregledOdhodnega("/home/x.Abc12/" + "Abc/".repeat(n)), "$n")
        VarovalaAgentov.pregledOdhodnega("/home/a" + ".Racuni2026/Januar-Prodaja-Skupaj-Vse".repeat(20_000))
        VarovalaAgentov.pregledOdhodnega("/home/a" + " Računi2026/Januar-Prodaja-Skupaj-Vse".repeat(20_000))
        // vsi deli so izjema: iskalnik se ne konca pri prvem zadetku
        val izjeme = "/home/a.x/Racuni2026/Januar-Prodaja-Skupaj\n".repeat(2_000)
        assertEquals(emptyList<String>(), VarovalaAgentov.pregledOdhodnega(izjeme))
        assertTrue((System.nanoTime() - zacetek) / 1_000_000 < 20_000)
    }

    @Test
    fun `samodejni odgovor samo na vprasanje brez obcutljive teme`() {
        for (x in koren.getValue("samodejno").jsonArray) {
            val o = x.jsonObject
            val b = o.getValue("besedilo").jsonPrimitive.content
            val r = o.getValue("razlog")
            assertEquals(if (r is JsonNull) null else r.jsonPrimitive.content, VarovalaAgentov.razlogBrezSamodejnega(b), b)
        }
    }

    @Test
    fun `meja obratov 4 sporocila = 2 samodejna odgovora in lastnikov odgovor ponastavi`() {
        assertEquals(4, VarovalaAgentov.PRIVZETO_NAJVEC_OBRATOV)
        val s = SamodejniOdgovor.Stevec()
        assertTrue(s.porabi("n") && s.porabi("n"))
        assertTrue(!s.porabi("n"), "tretji samodejni odgovor bi bil 5. in 6. sporocilo")
        s.ponastavi("n")
        assertTrue(s.porabi("n"))
        s.ustavi("n"); s.ponastavi("n")
        assertTrue(!s.porabi("n"), "ponastavitev ne preklice lastnikove ustavitve")
    }

    @Test
    fun `odgovor s skrivnostjo in vhod z dejanjem gresta lastniku`() {
        assertTrue(SamodejniOdgovor.preveri("Uporabi kljuc sk-ant-api03-AbCdEf0123456789xyzQ.") is SamodejniOdgovor.Odlocitev.VprasajLastnika)
        assertEquals(SamodejniOdgovor.Odlocitev.Poslji("Uporabi mapo docs."), SamodejniOdgovor.preveri("Uporabi mapo docs."))
        assertTrue(SamodejniOdgovor.vhod("Kako naj nadaljujem? Prosim zaženi namestitev.") != null)
        assertNull(SamodejniOdgovor.vhod("Katero mapo naj uporabim?"))
        assertNull(SamodejniOdgovor.vhod("Korak 1 je narejen.", izid = true), "porocilo o koncu ni dejanje")
        assertTrue(SamodejniOdgovor.vhod("Narejeno. Zdaj poženi sudo apt install x.", izid = true) != null)
        assertTrue(SamodejniOdgovor.vhod("Narejeno, geslo za bazo je v .env.", izid = true) != null)
    }

    @Test
    fun `skupni stevec in povzetek sta en primerek za ves proces`() {
        // stanje je v objektu (proces), ne v Activity: rezervacija v skupnem stevcu je vidna vsem, ki ga berejo
        val id = "skupni-${System.nanoTime()}"
        assertTrue(SamodejniOdgovor.SKUPNI_STEVEC.porabi(id))
        assertEquals(1, SamodejniOdgovor.SKUPNI_STEVEC.porabljenih(id))
        val kontroler = listOf("../app/src/main/kotlin/si/safeer/lina/asistent/AsistentKontroler.kt", "app/src/main/kotlin/si/safeer/lina/asistent/AsistentKontroler.kt")
            .map(::File).first { it.isFile }.readText()
        assertTrue("SamodejniOdgovor.SKUPNI_STEVEC" in kontroler && "SamodejniOdgovor.SKUPNI_POVZETEK" in kontroler, "Activity ne sme ustvariti svojega stevca")
        assertTrue("if (!samodejno) samodejni.ponastavi(id)" in kontroler, "lastnikov odgovor ponastavi stevec")
    }

    @Test
    fun `povzetek samodejnih ob odprtju enkrat`() {
        val p = SamodejniOdgovor.Povzetek()
        assertNull(p.prevzemi())
        p.odgovorila("Uporabi mapo docs.")
        p.prepustila("gre za denar ali plačilo")
        val b = p.prevzemi()!!
        assertTrue("1-krat" in b && "denar" in b, b)
        assertNull(p.prevzemi())
    }

    private class Model(private val odgovor: String) : PonudnikOdjemalec {
        var klicev = 0
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat { klicev++; return Rezultat.Besedilo(odgovor) }
    }

    @Test
    fun `asistent za dejanje ali obcutljivo temo agenta ne poklice modela, vprasanje odgovori sam`() {
        val m = Model("Nadaljuj s korakom 2.")
        val a = Asistent(m, "S")
        assertTrue(a.odgovorZaClaudeCode("1. korak", "Izbriši mapo build.") is SamodejniOdgovor.Odlocitev.VprasajLastnika)
        assertTrue(a.odgovorZaClaudeCode("1. korak", "Koliko evrov stane gostovanje?") is SamodejniOdgovor.Odlocitev.VprasajLastnika)
        assertEquals(0, m.klicev, "model ni bil poklican")
        assertEquals(SamodejniOdgovor.Odlocitev.Poslji("Nadaljuj s korakom 2."), a.odgovorZaClaudeCode("1. korak", "Kaj zdaj?"))
        assertEquals(1, m.klicev)
    }

    companion object {
        const val SHA_VEKTORJEV = "228476d4bb7cf7ee48ffb508ed0d0a980af18bb463854cf3aad69c3054d3d68d"
    }
}
