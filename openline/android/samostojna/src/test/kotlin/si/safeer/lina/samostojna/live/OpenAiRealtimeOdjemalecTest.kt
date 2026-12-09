package si.safeer.lina.samostojna.live

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** Rezervna pot OpenAI Realtime na lazni vticnici (s pravim streznikom NEPREVERJENO). */
class OpenAiRealtimeOdjemalecTest {
    private val testniKljuc = "sk-test-NeKaziNikamor0123456789"

    private class Fabrika : WsFabrika {
        val odprte = CopyOnWriteArrayList<Pair<String, Map<String, String>>>()
        val poslano = CopyOnWriteArrayList<String>()
        @Volatile var poslusalec: WsPoslusalec? = null
        override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
            odprte += url to glave
            this.poslusalec = poslusalec
            val pov = object : WsPovezava {
                override fun posiljiBesedilo(besedilo: String) { poslano += besedilo }
                override fun zapri(koda: Int, razlog: String) {}
            }
            poslusalec.onOpen(pov)
            return pov
        }
    }

    private fun shramba(k: String?) = object : ShranjevalnikKljuca {
        override fun shrani(kljuc: KljucGemini) {}
        override fun preberi(): KljucGemini? = k?.let { KljucGemini(it) }
        override fun izbrisi() {}
    }

    private fun pocakaj(pogoj: () -> Boolean) {
        val rok = System.currentTimeMillis() + 3000
        while (!pogoj() && System.currentTimeMillis() < rok) Thread.sleep(20)
    }

    private fun odjemalec(f: Fabrika, dn: DnevnikKlicev = DnevnikKlicev(PomnilniskaShramba()), kljuc: String? = testniKljuc, rokOdzivaMs: Long = 5000L,
                          imenik: (String) -> String? = { null }) =
        OpenAiRealtimeOdjemalec(kljuc = shramba(kljuc), dnevnik = dn, wsFabrika = f, imeUporabnika = { "Zofija" to "Zofijo" },
            imeIzImenika = imenik, rokOdzivaMs = rokOdzivaMs)

    private fun pcm24(vzorcev: Int) = Base64.getEncoder().encodeToString(ByteArray(vzorcev * 2))

    @Test
    fun `povezava - model v naslovu, kljuc samo v glavi, seja 24 kHz z orodji, pozdrav po session_updated`() {
        val f = Fabrika()
        val odj = odjemalec(f)
        odj.pripraviKlic()
        pocakaj { f.odprte.isNotEmpty() && f.poslano.isNotEmpty() }
        val (url, glave) = f.odprte.single()
        assertEquals("wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1", url)
        assertEquals("Bearer $testniKljuc", glave["Authorization"])
        val seja = Json.parseToJsonElement(f.poslano.first()).jsonObject
        assertEquals("session.update", seja["type"]!!.jsonPrimitive.content)
        val s = seja["session"]!!.jsonObject
        assertEquals("realtime", s["type"]!!.jsonPrimitive.content)
        assertEquals(24000, s["audio"]!!.jsonObject["input"]!!.jsonObject["format"]!!.jsonObject["rate"]!!.jsonPrimitive.content.toInt())
        assertEquals(setOf("koncaj_klic", "shrani_sporocilo", "klicatelj_ne_slisi"), s["tools"]!!.jsonArray.map { it.jsonObject["name"]!!.jsonPrimitive.content }.toSet())
        // navodilo seje omenja »Lina se predstavi.«; pozdrav je sporocilo conversation.item.create s tem besedilom
        fun pozdravi() = f.poslano.count { it.contains("conversation.item.create") && it.contains("Lina se predstavi") }
        assertEquals(0, pozdravi(), "pozdrav sele, ko streznik sprejme sejo")
        f.poslusalec!!.onText("""{"type":"session.updated"}""")
        assertEquals(1, pozdravi())
        f.poslusalec!!.onText("""{"type":"session.updated"}""")
        assertEquals(1, pozdravi(), "pozdrav samo enkrat")
        assertEquals(1, f.poslano.count { it.contains("response.create") })
        odj.konecKlica()
    }

    @Test
    fun `ime lastnika samo znanemu klicatelju`() {
        val f1 = Fabrika()
        val neznan = odjemalec(f1)
        neznan.stevilkaNaslednjegaKlica = "040111222"
        neznan.pripraviKlic(); pocakaj { f1.poslano.isNotEmpty() }
        assertFalse(f1.poslano.first().contains("Zofij"), "neznan klicatelj ne slisi imena lastnika")
        neznan.konecKlica()
        val f2 = Fabrika()
        val znan = odjemalec(f2, imenik = { "Brat" })
        znan.stevilkaNaslednjegaKlica = "040111222"
        znan.pripraviKlic(); pocakaj { f2.poslano.isNotEmpty() }
        assertTrue(f2.poslano.first().contains("Zofij"), "znan klicatelj ga slisi")
        znan.konecKlica()
    }

    @Test
    fun `zvok - Linin zvok 24 kHz gre klicatelju v okvirjih 16 kHz, klicatelj gre modelu sele po pozdravu, 24 kHz`() {
        val f = Fabrika()
        val odj = odjemalec(f)
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onText("""{"type":"session.updated"}""")
        f.poslusalec!!.onText("""{"type":"response.output_audio.delta","delta":"${pcm24(960)}"}""") // 40 ms pred zvocno potjo
        val okvirji = CopyOnWriteArrayList<ByteArray>()
        odj.nastaviIzhod { okvirji += it }
        assertTrue(okvirji.size >= 1 && okvirji.all { it.size == 640 }, "predpomnjen pozdrav se preda ob zvocni poti")
        odj.vKlic(ByteArray(640))
        assertTrue(f.poslano.none { it.contains("input_audio_buffer.append") }, "med pozdravom klicatelj ne gre modelu")
        f.poslusalec!!.onText("""{"type":"response.done"}""")
        odj.vKlic(ByteArray(640))
        val dodaj = f.poslano.single { it.contains("input_audio_buffer.append") }
        val zvok = Base64.getDecoder().decode(Json.parseToJsonElement(dodaj).jsonObject["audio"]!!.jsonPrimitive.content)
        assertTrue(zvok.size / 2 in 478..480, "320 vzorcev 16 kHz = ~480 vzorcev 24 kHz, dobljeno ${zvok.size / 2}")
        odj.konecKlica()
    }

    @Test
    fun `ostanek Lininega zvoka pod 20 ms gre klicatelju ob koncu obrata, ne na zacetek naslednjega odgovora`() {
        // CodeRabbit (razsodba 9): kot Gemini izprazniOstanek ob turnComplete
        val f = Fabrika()
        val odj = odjemalec(f)
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onText("""{"type":"session.updated"}""")
        val okvirji = CopyOnWriteArrayList<ByteArray>()
        odj.nastaviIzhod { okvirji += it }
        // 720 vzorcev 24 kHz = 480 vzorcev 16 kHz = en okvir (320 vzorcev) in ostanek 160 vzorcev
        f.poslusalec!!.onText("""{"type":"response.output_audio.delta","delta":"${pcm24(720)}"}""")
        val pred = okvirji.size
        f.poslusalec!!.onText("""{"type":"response.done"}""")
        assertEquals(pred + 1, okvirji.size, "zadnji, dopolnjen okvir odgovora gre klicatelju ob koncu obrata")
        assertEquals(640, okvirji.last().size)
        odj.konecKlica()
    }

    @Test
    fun `koncaj_klic prekine klic enkrat po koncu obrata, zapis klica ima prepis in sporocilo`() {
        val f = Fabrika()
        val dn = DnevnikKlicev(PomnilniskaShramba())
        val odj = odjemalec(f, dn)
        val konci = AtomicInteger(0)
        odj.naKonecPogovora = { konci.incrementAndGet() }
        odj.stevilkaNaslednjegaKlica = "040123456"
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onText("""{"type":"session.updated"}""")
        odj.nastaviIzhod { }
        f.poslusalec!!.onText("""{"type":"conversation.item.input_audio_transcription.completed","transcript":"Tukaj Peter, prosim za klic nazaj."}""")
        f.poslusalec!!.onText("""{"type":"response.output_audio_transcript.done","transcript":"Bom sporocila. Lep dan."}""")
        f.poslusalec!!.onText("""{"type":"response.function_call_arguments.done","name":"shrani_sporocilo","call_id":"c1","arguments":"{\"ime\":\"Peter\",\"sporocilo\":\"klic nazaj\"}"}""")
        assertEquals(1, f.poslano.count { it.contains("function_call_output") && it.contains("c1") })
        f.poslusalec!!.onText("""{"type":"response.function_call_arguments.done","name":"koncaj_klic","call_id":"c2","arguments":"{}"}""")
        assertTrue(f.poslano.none { it.contains("c2") }, "na koncaj_klic modelu ne odgovorimo")
        f.poslusalec!!.onText("""{"type":"response.done"}""")
        Thread.sleep(GeminiLiveOdjemalec.KONEC_VARNOSTNI_ROK_MS + 600)
        assertEquals(1, konci.get())
        val zapis = dn.seznamPoDatumu().single()
        assertEquals("040123456", zapis.stevilka)
        assertTrue(zapis.sporociloDobesedno.contains("Tukaj Peter"), zapis.sporociloDobesedno)
        assertTrue(zapis.linaDobesedno.contains("Lep dan"), zapis.linaDobesedno)
        assertEquals("klic nazaj", zapis.sporocilo)
        odj.konecKlica()
        assertEquals(1, dn.seznamPoDatumu().size, "konec klica po prekinitvi ne podvoji zapisa")
    }

    @Test
    fun `po izidu orodja nov odgovor sele po response done (en odgovor naenkrat)`() {
        val f = Fabrika()
        val odj = odjemalec(f)
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onText("""{"type":"session.updated"}""")
        odj.nastaviIzhod { }
        f.poslusalec!!.onText("""{"type":"response.done"}""")
        fun odgovori() = f.poslano.count { it.contains("\"response.create\"") }
        val pred = odgovori()
        f.poslusalec!!.onText("""{"type":"response.function_call_arguments.done","name":"shrani_sporocilo","call_id":"c1","arguments":"{\"sporocilo\":\"klic nazaj\"}"}""")
        assertEquals(1, f.poslano.count { it.contains("function_call_output") && it.contains("c1") })
        assertEquals(pred, odgovori(), "med tekocim odgovorom OpenAI zavrne drugi response.create")
        f.poslusalec!!.onText("""{"type":"response.done"}""")
        assertEquals(pred + 1, odgovori(), "po koncu obrata model odgovori na izid orodja")
        f.poslusalec!!.onText("""{"type":"response.done"}""")
        assertEquals(pred + 1, odgovori(), "samo en nov odgovor na izid")
        odj.konecKlica()
    }

    @Test
    fun `po preklicanem obratu ni dodatnega response create in napaka aktivnega odgovora ne gre v dnevnik`() {
        // slepi pregled delte c0f435e9, najdba 3: klicatelj spregovori, strezniski VAD sam zacne odgovor
        val f = Fabrika()
        val dn = DnevnikKlicev(PomnilniskaShramba())
        val odj = odjemalec(f, dn)
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onText("""{"type":"session.updated"}""")
        odj.nastaviIzhod { }
        f.poslusalec!!.onText("""{"type":"response.output_audio.delta","delta":"${pcm24(480)}"}""")
        f.poslusalec!!.onText("""{"type":"response.done"}""")
        fun odgovori() = f.poslano.count { it.contains("\"response.create\"") }
        val pred = odgovori()
        f.poslusalec!!.onText("""{"type":"response.function_call_arguments.done","name":"shrani_sporocilo","call_id":"c1","arguments":"{}"}""")
        f.poslusalec!!.onText("""{"type":"response.done","response":{"status":"cancelled"}}""")
        assertEquals(pred, odgovori(), "preklican obrat: odgovor zacne strezniski VAD, ne mi")
        f.poslusalec!!.onText("""{"type":"error","error":{"code":"conversation_already_has_active_response","message":"active response"}}""")
        assertTrue(dn.seznamPoDatumu().none { it.povzetek.contains("OpenAI Realtime") }, "odvecni response.create ni napaka klica")
        odj.konecKlica()
    }

    @Test
    fun `T2a in T2c - brez odziva modela v roku se klic prekine enkrat, zvocna pot po prekinitvi ga ne obudi`() {
        val f = Fabrika()
        val dn = DnevnikKlicev(PomnilniskaShramba())
        val odj = odjemalec(f, dn, rokOdzivaMs = 200)
        val konci = AtomicInteger(0)
        val napake = CopyOnWriteArrayList<String>()
        odj.naKonecPogovora = { konci.incrementAndGet() }
        odj.naNapako = { napake += it }
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        Thread.sleep(300)
        odj.nastaviIzhod { }
        repeat(3) { odj.vKlic(ByteArray(640)) }
        assertEquals(1, konci.get())
        assertEquals(listOf("Model se ni odzval v 5 s"), napake.toList())
        assertEquals(1, f.odprte.size, "prekinjen klic ne odpre nove povezave")
        odj.konecKlica()
        // naslednji klic prek zvocne poti zacne znova
        odj.nastaviIzhod { }
        pocakaj { f.odprte.size == 2 }
        assertEquals(2, f.odprte.size)
        odj.konecKlica()
    }

    @Test
    fun `po neuspehu pred zvokom Line je pot v premoru (klici zvonijo uporabniku), po premoru spet na voljo`() {
        var zdaj = 1_000_000L
        val f = Fabrika()
        val odj = OpenAiRealtimeOdjemalec(kljuc = shramba(testniKljuc), dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f, ura = { zdaj })
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onError(RuntimeException("Expected HTTP 101 response but was '401 Unauthorized'"))
        assertFalse(odj.imaPot(), "zavrnjena seja: naslednji klic se ne sme dvigniti in takoj prekiniti")
        zdaj += 300_000L
        assertTrue(odj.imaPot())
        // uspeh (Lina je spregovorila) premor pocisti; poznejsi izpad ni zavrnitev poti
        odj.pripraviKlic(); pocakaj { f.odprte.size == 2 && f.poslano.size >= 2 }
        f.poslusalec!!.onText("""{"type":"session.updated"}""")
        f.poslusalec!!.onText("""{"type":"response.output_audio.delta","delta":"${pcm24(960)}"}""")
        f.poslusalec!!.onError(RuntimeException("izpad med klicem"))
        assertTrue(odj.imaPot())
    }

    @Test
    fun `seja sprejeta, Lina ne spregovori - po roku pozdrava se klic prekine enkrat`() {
        val f = Fabrika()
        val odj = OpenAiRealtimeOdjemalec(kljuc = shramba(testniKljuc), dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f, rokPozdravaMs = 300L)
        val konci = AtomicInteger(0)
        odj.naKonecPogovora = { konci.incrementAndGet() }
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onText("""{"type":"session.updated"}""")
        odj.nastaviIzhod { }
        Thread.sleep(400)
        repeat(3) { odj.vKlic(ByteArray(640)) }
        assertEquals(1, konci.get(), "klicatelj ne ostane v tisini")
    }

    @Test
    fun `T2b prekinitev velja klicu, ki jo je zahteval, ne naslednjemu`() {
        val f = Fabrika()
        val odj = odjemalec(f)
        val a = AtomicInteger(0)
        val b = AtomicInteger(0)
        odj.naKonecPogovora = { a.incrementAndGet() }
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        odj.naKonecPogovora = { b.incrementAndGet() } // LokalniKrmilnik za naslednji klic
        f.poslusalec!!.onError(RuntimeException("izpad"))
        assertEquals(1, a.get())
        assertEquals(0, b.get())
    }

    @Test
    fun `brez kljuca ni poti in klic se prekine, kljuc nikoli v dnevniku`() {
        val brez = odjemalec(Fabrika(), kljuc = null)
        assertFalse(brez.imaPot())
        val konci = AtomicInteger(0)
        brez.naKonecPogovora = { konci.incrementAndGet() }
        brez.pripraviKlic(); pocakaj { konci.get() > 0 }
        assertEquals(1, konci.get())

        val f = Fabrika()
        val dn = DnevnikKlicev(PomnilniskaShramba())
        val odj = odjemalec(f, dn)
        assertTrue(odj.imaPot())
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onError(RuntimeException("401 za Bearer $testniKljuc"))
        val zapisi = dn.seznamPoDatumu()
        assertNotNull(zapisi.firstOrNull { it.povzetek.contains("OpenAI") })
        assertTrue(zapisi.none { it.povzetek.contains(testniKljuc) || it.prepis.contains(testniKljuc) }, "kljuc ne sme v zapis")
    }
}
