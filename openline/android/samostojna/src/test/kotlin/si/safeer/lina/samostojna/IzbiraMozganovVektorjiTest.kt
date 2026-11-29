package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.File
import java.security.MessageDigest

/**
 * Naloga 52: skupni vektorji izbire mozganov s racunalnikom (skupni-vektorji/izbira-mozganov-v1.json; racunalnik oceniModel in
 * razvrstiZahtevnost v izbira-mozganov.ts na lina-0215 da isti izid). sha256 zaklene datoteko, da se strani ne razideta tiho.
 */
class IzbiraMozganovVektorjiTest {
    private val datoteka = File("../skupni-vektorji/izbira-mozganov-v1.json")
    private val koren = Json.parseToJsonElement(datoteka.readText(Charsets.UTF_8)).jsonObject

    @Test
    fun `vektorji so zaklenjeni`() {
        val sha = MessageDigest.getInstance("SHA-256").digest(datoteka.readBytes()).joinToString("") { "%02x".format(it) }
        assertEquals("7f072cadc04f0e7e57767523255980c794d4620e34cc7623386c6abcea33abab", sha)
    }

    @Test
    fun `ocena moci enako kot racunalnik`() {
        val v = koren.getValue("ocena").jsonArray
        assertTrue(v.size >= 20, "datoteka vektorjev je prazna ali okrnjena")
        for (e in v) {
            val o = e.jsonObject
            val model = o.getValue("model").jsonPrimitive.content
            val pricakovano = Ocena(o.getValue("moc").jsonPrimitive.int, o.getValue("cena").jsonPrimitive.int)
            assertEquals(pricakovano, IzbiraMozganov.oceni(o.getValue("ponudnik").jsonPrimitive.content, model), model)
        }
    }

    @Test
    fun `razvrstitev enako kot racunalnik`() {
        val v = koren.getValue("razvrstitev").jsonArray
        assertTrue(v.size >= 8)
        for (e in v) {
            val o = e.jsonObject
            val besedilo = o.getValue("besedilo").jsonPrimitive.content
            assertEquals(o.getValue("stopnja").jsonPrimitive.content, IzbiraMozganov.razvrsti(besedilo, o.getValue("orodja").jsonPrimitive.boolean).stopnja.id, besedilo)
        }
    }

    @Test
    fun `velik odprt model ni izbran kot najcenejsi za preprosto`() {
        val k = listOf(KandidatMozganov("openrouter", "qwen/qwen3-235b-a22b"), KandidatMozganov("gemini", "gemini-3.5-flash-lite"))
        assertEquals("gemini-3.5-flash-lite", IzbiraMozganov.vrstniRed(Stopnja.PREPROSTO, k)[0].model)
        // zahtevno: 235b (moc 2) je nadomestek za flash-lite (moc 1), ne obratno
        assertEquals("qwen/qwen3-235b-a22b", IzbiraMozganov.vrstniRed(Stopnja.ZAHTEVNO, k)[0].model)
    }
}
