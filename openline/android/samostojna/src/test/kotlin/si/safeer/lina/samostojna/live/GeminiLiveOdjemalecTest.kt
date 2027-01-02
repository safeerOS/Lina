package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import java.io.InputStream
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject

class LazniWs(val port: Int) {
    var running = AtomicBoolean(true)
    var serverSocket: ServerSocket? = null
    var zadnjeSporocilo: String? = null
    var prejetih = AtomicInteger(0)
    var clientSocket: Socket? = null

    fun start() {
        serverSocket = ServerSocket(port)
        thread {
            try {
                while (running.get()) {
                    val client = serverSocket!!.accept()
                    clientSocket = client
                    thread { handleClient(client) }
                }
            } catch (e: Exception) {}
        }
    }

    private fun handleClient(client: Socket) {
        val input = client.getInputStream()
        val output = client.getOutputStream()
        var key = ""
        while (true) {
            val l = readLine(input)
            if (l == "\r\n" || l.isEmpty()) break
            if (l.startsWith("Sec-WebSocket-Key: ", ignoreCase = true)) {
                key = l.substring(19).trim()
            }
        }
        val magic = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        val acceptStr = key + magic
        val sha1 = MessageDigest.getInstance("SHA-1").digest(acceptStr.toByteArray())
        val acceptKey = Base64.getEncoder().encodeToString(sha1)

        val resp = "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Accept: $acceptKey\r\n\r\n"
        output.write(resp.toByteArray())
        output.flush()

        while (running.get()) {
            val b0 = input.read()
            if (b0 == -1) break
            val b1 = input.read()
            var len = b1 and 0x7F
            if (len == 126) len = (input.read() shl 8) or input.read()
            else if (len == 127) { for(i in 0..7) input.read() }
            
            val mask = ByteArray(4)
            input.read(mask)
            val payload = ByteArray(len)
            var read = 0
            while(read < len) {
                val r = input.read(payload, read, len - read)
                if (r == -1) break
                read += r
            }
            for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
            
            zadnjeSporocilo = String(payload)
            prejetih.incrementAndGet()
        }
    }

    fun poslji(text: String) {
        clientSocket?.getOutputStream()?.let { out ->
            val payload = text.toByteArray()
            out.write(0x81)
            if (payload.size < 126) {
                out.write(payload.size)
            } else {
                out.write(126)
                out.write((payload.size shr 8) and 0xFF)
                out.write(payload.size and 0xFF)
            }
            out.write(payload)
            out.flush()
        }
    }

    private fun readLine(input: InputStream): String {
        val sb = StringBuilder()
        while (true) {
            val b = input.read()
            if (b == -1) break
            sb.append(b.toChar())
            if (sb.endsWith("\r\n")) return sb.toString()
        }
        return sb.toString()
    }

    fun stop() {
        running.set(false)
        serverSocket?.close()
        clientSocket?.close()
    }
}

class GeminiLiveOdjemalecTest {
    private lateinit var strezhnik: LazniWs
    private lateinit var odjemalec: GeminiLiveOdjemalec
    private val dnevnik = DnevnikKlicev(si.safeer.lina.samostojna.PomnilniskaShramba())

    @BeforeEach
    fun setup() {
        val s = ServerSocket(0)
        val port = s.localPort
        s.close()
        strezhnik = LazniWs(port)
        strezhnik.start()

        val shramba = object : ShranjevalnikKljuca {
            override fun shrani(kljuc: KljucGemini) {}
            override fun preberi(): KljucGemini = KljucGemini("AIzaTestKljucNeKazi0000000000000000000000")
            override fun izbrisi() {}
        }
        val zeton = GoogleZeton { "test-zeton" }
        odjemalec = GeminiLiveOdjemalec(
            osnovniUrlApi = "ws://127.0.0.1:$port",
            osnovniUrlVertex = "ws://127.0.0.1:$port",
            apiKljuc = shramba,
            googleZeton = zeton,
            projekt = { "test-projekt" },
            dnevnik = dnevnik,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.API_KLJUC }),
            wsFabrika = JavaNetWsFabrika()
        )
    }

    @AfterEach
    fun teardown() {
        strezhnik.stop()
        odjemalec.konecKlica()
    }

    @Test
    fun `uspesna povezava setup in zvok`() {
        var receiveCount = 0
        odjemalec.nastaviIzhod { 
            receiveCount++
        }
        
        // vKlic vzpostavi povezavo in poslje prvi chunk
        odjemalec.vKlic(ByteArray(640))
        Thread.sleep(500)
        
        // strezhnik vrne setupComplete
        strezhnik.poslji("""{"setupComplete":{}}""")
        Thread.sleep(200)

        // Lastnik 22. 11. 2026 (klic ob 10.39, dva pozdrava): po setupComplete gre modelu SAMO uvod; zvok klicatelja sele po pozdravu.
        val uvod = strezhnik.zadnjeSporocilo!!
        assertTrue(uvod.contains("realtimeInput"))
        assertTrue(uvod.contains("Lina se predstavi."))
        odjemalec.vKlic(ByteArray(640))
        Thread.sleep(100)
        assertTrue(strezhnik.zadnjeSporocilo!!.contains("Lina se predstavi."), "med pozdravom zvok klicatelja ne gre modelu")
        strezhnik.poslji("""{"serverContent":{"turnComplete":true}}""")
        Thread.sleep(200)
        odjemalec.vKlic(ByteArray(640))
        Thread.sleep(200)
        val zadnje = strezhnik.zadnjeSporocilo!!
        assertTrue(zadnje.contains("realtimeInput"))
        assertTrue(zadnje.contains("audio/pcm"))

        // test izhod: strezhnik poslje base64 audio
        val audioBytes = ByteArray(1200) // 24kHz = 1200, resampled to 16kHz = 800
        val b64 = Base64.getEncoder().encodeToString(audioBytes)
        strezhnik.poslji("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"data":"$b64"}}]}}}""")
        Thread.sleep(200)
        
        assertTrue(receiveCount > 0)
        assertTrue(dnevnik.seznam().none { it.povzetek.contains("AIzaTestKljucNeKazi0000000000000000000000") })
    }

    @Test
    fun `prekinitev ob interrupted`() {
        var interrupted = false
        odjemalec.naPrekinitev = { interrupted = true }
        odjemalec.vKlic(ByteArray(640))
        Thread.sleep(200)
        
        strezhnik.poslji("""{"serverContent":{"interrupted":true}}""")
        Thread.sleep(200)
        
        assertTrue(interrupted)
    }

    @Test
    fun `pocisti ne poslje sporocila modelu`() {
        odjemalec.vKlic(ByteArray(640))
        Thread.sleep(200)
        val initialPrejetih = strezhnik.prejetih.get()
        
        odjemalec.pocisti()
        Thread.sleep(200)
        
        assertEquals(initialPrejetih, strezhnik.prejetih.get())
    }

    @Test
    fun `pravilna sestava url glav in setup sporocila`() {
        var prejetUrl = ""
        val prejeteGlave = mutableMapOf<String, String>()
        var poslanoBesedilo = ""
        
        val fabrika = object : WsFabrika {
            override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
                prejetUrl = url
                prejeteGlave.putAll(glave)
                val pov = object : WsPovezava {
                    override fun posiljiBesedilo(besedilo: String) { 
                        if (besedilo.contains("\"setup\":") || besedilo.contains("\"config\":")) {
                            poslanoBesedilo = besedilo 
                        }
                    }
                    override fun zapri(koda: Int, razlog: String) {
                        poslusalec.onClose(koda, razlog)
                    }
                }
                poslusalec.onOpen(pov)
                // test onClose call pred izjemo, ki brez nadomestne poti zakljuci klic (isClosed = true)
                poslusalec.onClose(1000, "Normal closure key=skrivni-kljuc-zaprto")
                // sprozi izjemo, da preverimo skrivanje v dnevniku
                poslusalec.onError(RuntimeException("Connection failed: wss://test?key=skrivni-kljuc&other=1"))
                
                return pov
            }
        }
        
        val shramba = object : ShranjevalnikKljuca {
            override fun shrani(kljuc: KljucGemini) {}
            override fun preberi(): KljucGemini = KljucGemini("AIzaSkrivniKljucApi0000000000000000000000")
            override fun izbrisi() {}
        }
        val dnevnik = DnevnikKlicev(si.safeer.lina.samostojna.PomnilniskaShramba())
        val odj = GeminiLiveOdjemalec(
            apiKljuc = shramba,
            googleZeton = GoogleZeton { "skrivni-zeton-vertex" },
            projekt = { "moj-projekt" },
            dnevnik = dnevnik,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.VERTEX }), // Testiramo vertex
            wsFabrika = fabrika
        )
        
        odj.vKlic(ByteArray(0))
        
        // 1. Preverimo Vertex URL in glave
        assertTrue(prejetUrl.contains("us-central1-aiplatform.googleapis.com"))
        assertEquals("Bearer skrivni-zeton-vertex", prejeteGlave["Authorization"])
        
        // 2. Preverimo Setup
        assertTrue(poslanoBesedilo.contains("\"setup\":"))
        assertTrue(poslanoBesedilo.contains("publishers/google/models/gemini-3.8-live"))
        assertTrue(poslanoBesedilo.contains("projects/moj-projekt/locations/us-central1/publishers/google/models/gemini-3.8-live"))
        
        // 3. Noben niz nima \$ (dobesedni znak $ v izhodnem JSON/URL)
        assertTrue(!prejetUrl.contains("$") && !prejetUrl.contains("\\$"), prejetUrl)
        assertTrue(!poslanoBesedilo.contains("$") && !poslanoBesedilo.contains("\\$"), poslanoBesedilo)
        
        // 4. Preverimo skrivanje v dnevniku
        val vnosi = dnevnik.seznam()
        val zadnji = vnosi.lastOrNull()?.povzetek ?: "prazno"
        assertTrue(vnosi.any { it.povzetek.contains("SKRITO") }, "Ne vsebuje SKRITO, zadnji povzetek: $zadnji")
        assertTrue(vnosi.none { it.povzetek.contains("skrivni-zeton") || it.povzetek.contains("skrivni-kljuc") })
        
        // 5. Preverimo da je onClose zapisal kodo in razlog in maskiral
        assertTrue(vnosi.any { it.povzetek.contains("Zaprto (koda 1000)") && it.povzetek.contains("SKRITO") })
    }

    @Test
    fun `pravilna sestava url za api kljuc`() {
        var prejetUrl = ""
        var prejeteGlave: Map<String, String> = emptyMap()
        val fabrika = object : WsFabrika {
            override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
                prejetUrl = url
                prejeteGlave = glave
                return object : WsPovezava {
                    override fun posiljiBesedilo(besedilo: String) {}
                    override fun zapri(koda: Int, razlog: String) {}
                }
            }
        }
        val shramba = object : ShranjevalnikKljuca {
            override fun shrani(kljuc: KljucGemini) {}
            override fun preberi(): KljucGemini = KljucGemini("AIzaMojKljuc000000000000000000000000000")
            override fun izbrisi() {}
        }
        val odj = GeminiLiveOdjemalec(
            osnovniUrlApi = "wss://generativelanguage.googleapis.com",
            apiKljuc = shramba,
            googleZeton = GoogleZeton { "z" },
            projekt = { "p" },
            dnevnik = dnevnik,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.API_KLJUC }),
            wsFabrika = fabrika
        )
        odj.vKlic(ByteArray(0))
        // pregled 867517b9, 7: kljuc v glavi x-goog-api-key, nikoli v naslovu
        assertEquals("wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent", prejetUrl)
        assertEquals("AIzaMojKljuc000000000000000000000000000", prejeteGlave["x-goog-api-key"])
    }

    @Test
    fun `obdelaj vec avdio delov v enem sporocilu`() {
        var receiveCount = 0
        odjemalec.nastaviIzhod { 
            receiveCount++
        }
        odjemalec.vKlic(ByteArray(640))
        Thread.sleep(200)
        strezhnik.poslji("""{"setupComplete":{}}""")
        Thread.sleep(200)

        // Dva avdio dela
        val audioBytes = ByteArray(1200) // 24kHz = 1200, resampled to 16kHz = 800 (1 okvir 640, 1 padded)
        val b64 = Base64.getEncoder().encodeToString(audioBytes)
        strezhnik.poslji("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"data":"$b64"}}, {"inlineData":{"data":"$b64"}}]}}}""")
        Thread.sleep(200)
        
        // 2 dela po 800 B (16 kHz) = 1600 B -> 2 polna okvira, 320 B ostane v medpomnilniku do turnComplete
        assertEquals(2, receiveCount)
    }

    @Test
    fun `zdruzitev nepopolnih okvirjev`() {
        val rezultati = mutableListOf<ByteArray>()
        odjemalec.nastaviIzhod { chunk ->
            rezultati.add(chunk)
        }
        odjemalec.vKlic(ByteArray(640))
        Thread.sleep(200)
        strezhnik.poslji("""{"setupComplete":{}}""")
        Thread.sleep(200)
        
        // 480 B (24 kHz) -> 320 B (16 kHz).
        // 2 taksna okvirja dasta skupaj 640 B, kar pomeni en celoten okvir 16 kHz brez paddinga.
        val audioBytes = ByteArray(480) 
        val b64 = Base64.getEncoder().encodeToString(audioBytes)
        
        strezhnik.poslji("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"data":"$b64"}}]}}}""")
        Thread.sleep(100)
        assertEquals(0, rezultati.size, "Prvi del ne sme sproziti izhoda, ker je premajhen (320 B)")
        
        strezhnik.poslji("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"data":"$b64"}}]}}}""")
        Thread.sleep(100)
        assertEquals(1, rezultati.size, "Po drugem delu moramo dobiti tocno en poln okvir")
        assertEquals(640, rezultati[0].size)
    }

    /** Lazna povezava: belezi poslano, test sam sprozi sporocila streznika. */
    // Besedilo »Lina se predstavi.« je tudi v sistemskem navodilu (setup), zato stejemo samo sporocilo realtimeInput.
    private class LaznaFabrika : WsFabrika {
        val poslano = java.util.concurrent.CopyOnWriteArrayList<String>()
        @Volatile var poslusalec: WsPoslusalec? = null
        var odprtij = 0
        @Volatile var zaprtij = 0
        override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
            odprtij++
            val pov = object : WsPovezava {
                override fun posiljiBesedilo(besedilo: String) { poslano.add(besedilo) }
                override fun zapri(koda: Int, razlog: String) { zaprtij++ }
            }
            this.poslusalec = poslusalec
            poslusalec.onOpen(pov)
            return pov
        }
    }

    private fun odjemalecZ(fabrika: WsFabrika, pozdrav: si.safeer.lina.samostojna.PozdravPredpomnilnik? = null) = GeminiLiveOdjemalec(
        apiKljuc = object : ShranjevalnikKljuca {
            override fun shrani(k: KljucGemini) {}
            override fun preberi() = KljucGemini("AIzaK00000000000000000000000000000000")
            override fun izbrisi() {}
        },
        googleZeton = GoogleZeton { "z" },
        projekt = { "p" },
        dnevnik = dnevnik,
        izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.VERTEX }),
        wsFabrika = fabrika,
        lokalniPozdrav = pozdrav,
    )

    // Lastnik 22. 11. 2026: »ko se telefon oglasi, se mora Lina takoj oglasiti«.
    @Test
    fun `predpriprava ob dvigu - seja nared pred zvokom, uvod sele z zvocno potjo in samo enkrat`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        odj.pripraviKlic()
        Thread.sleep(300)
        assertEquals(1, f.odprtij)
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        assertEquals(1, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") }, "uvod gre takoj ob setupComplete, ne caka zvocne poti")
        odj.nastaviIzhod { }
        assertEquals(1, f.odprtij, "nastaviIzhod ohrani predpripravljeno sejo")
        assertEquals(1, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") })
        // Med pozdravom zvok klicatelja ne gre modelu; po turnComplete gre.
        repeat(5) { odj.vKlic(ByteArray(640)) }
        assertEquals(0, f.poslano.count { it.contains("audio/pcm") })
        f.poslusalec!!.onText("""{"serverContent":{"turnComplete":true}}""")
        odj.vKlic(ByteArray(640))
        assertEquals(1, f.poslano.count { it.contains("audio/pcm") })
        // Ponovni setupComplete ali nov okvir ne sprozi drugega pozdrava.
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        assertEquals(1, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") })
        odj.konecKlica()
    }

    // Lastnik 13. 12. 2026: »1 sekundo predenj Lina prevzame klic, da se lahko pripravi«.
    @Test
    fun `predgretje med zvonjenjem - ob dvigu se seja ne odpre znova, uvod gre ob setupComplete`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        odj.predgrej("+38640111222")
        Thread.sleep(300)
        assertEquals(1, f.odprtij)
        odj.pripraviKlic() // dvig po predgretju
        Thread.sleep(150)
        assertEquals(1, f.odprtij, "dvig ne sme odpreti druge seje")
        assertEquals(0, f.zaprtij, "predgreta seja se ne sme zapreti")
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        assertEquals(1, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") })
        odj.konecKlica()
    }

    @Test
    fun `predgretje preklicano - seja se zapre, zapisa klica ni, naslednji dvig odpre novo sejo`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        val prej = dnevnik.seznam().size
        odj.predgrej("+38640111222")
        Thread.sleep(300)
        assertEquals(1, f.odprtij)
        odj.preklicPredgretja()
        assertTrue(f.zaprtij >= 1, "seja ni bila zaprta")
        assertEquals(prej, dnevnik.seznam().size, "preklicano predgretje ne sme pustiti zapisa klica")
        odj.preklicPredgretja() // ponovni preklic ne dela nic
        odj.pripraviKlic()
        Thread.sleep(300)
        assertEquals(2, f.odprtij, "brez predgretja dvig odpre novo sejo")
        odj.konecKlica()
    }

    @Test
    fun `preklic po dvigu ne zapre seje (klic je bil prevzet)`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        odj.predgrej("+38640111222")
        Thread.sleep(300)
        odj.pripraviKlic()
        odj.preklicPredgretja()
        assertEquals(0, f.zaprtij, "po dvigu preklic nima ucinka")
        odj.konecKlica()
    }

    // T3 (pregled): predgreta seja za klicatelja A se ne sme poslati B-ju (B bi slišal A-ov pozdrav z imenom).
    @Test
    fun `predgretje za A se ne prevzame za B-ja - nova seja, ne tuj pozdrav`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        odj.predgrej("+38640111222")   // A pokliče: seja predgreta za A
        Thread.sleep(300)
        assertEquals(1, f.odprtij)
        // A odloži brez prevzema; pokliče B — usmerilnik nastavi B-ovo številko (kot nastavi pred pripraviKlic)
        odj.stevilkaNaslednjegaKlica = "+38655566677"
        odj.pripraviKlic()             // dvig za B
        Thread.sleep(300)
        assertEquals(2, f.odprtij, "B mora dobiti NOVO sejo (A-ino predgretje se mu ne posluži)")
        odj.konecKlica()
    }

    @Test
    fun `predgretje, ki je ob dvigu prestaro, se ne uporabi`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        odj.predgretjeVeljaMs = 50
        odj.predgrej("+38640111222")
        Thread.sleep(400)
        assertTrue(f.zaprtij >= 1, "nihce ne prevzame: predgreta seja se zapre sama")
        odj.pripraviKlic()
        Thread.sleep(300)
        assertEquals(2, f.odprtij, "zastarela predgreta seja se ne sme uporabiti")
        odj.konecKlica()
    }

    private fun sintetizatorZ(b: Int?) = si.safeer.lina.samostojna.PozdravPredpomnilnik(
        object : si.safeer.lina.samostojna.SintetizatorPozdrava {
            override fun sintetiziraj(besedilo: String): ByteArray? = b?.let { ByteArray(it) { 1 } }
        },
        zazeni = { it.run() },
    )

    // Lastnik 13. 12. 2026: »lokalni pozdrav in lokalna priprava med zvonjenjem, ZAHTEVAM«.
    @Test
    fun `lokalni pozdrav - klicatelj slisi pozdrav takoj, model ne dobi uvoda in je gluh do konca pozdrava`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f, sintetizatorZ(3200)) // 100 ms = 5 okvirjev
        odj.pripraviLokalniPozdrav("+38640111222") // med zvonjenjem
        odj.pripraviKlic()
        pocakaj { f.poslano.isNotEmpty() }
        val okvirji = java.util.concurrent.CopyOnWriteArrayList<ByteArray>()
        odj.nastaviIzhod { okvirji.add(it) }
        pocakaj { okvirji.size >= 5 }
        assertEquals(5, okvirji.size)
        assertTrue(okvirji.all { it.size == 640 })
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        assertEquals(0, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") }, "model ne dobi uvoda")
        assertTrue(f.poslano.any { it.contains("predvajan je bil na telefonu") }, "navodilo pove, da je pozdrav ze izgovorjen")
        odj.vKlic(ByteArray(640))
        assertEquals(0, f.poslano.count { it.contains("audio/pcm") }, "med pozdravom model klicatelja ne slisi")
        Thread.sleep(700)
        odj.vKlic(ByteArray(640))
        assertEquals(1, f.poslano.count { it.contains("audio/pcm") }, "po pozdravu model slisi klicatelja")
        odj.konecKlica()
    }

    @Test
    fun `lokalni pozdrav s predgreto sejo - seja nared PRED dvigom ne poslje uvoda, pozdrav tece ob dvigu`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f, sintetizatorZ(3200))
        odj.pripraviLokalniPozdrav("+38640111222")
        odj.predgrej("+38640111222")
        pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        assertEquals(0, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") }, "uvod ne gre ob setupComplete pred dvigom")
        odj.pripraviKlic()
        val okvirji = java.util.concurrent.CopyOnWriteArrayList<ByteArray>()
        odj.nastaviIzhod { okvirji.add(it) }
        pocakaj { okvirji.size >= 5 }
        assertEquals(5, okvirji.size)
        assertEquals(1, f.odprtij)
        odj.konecKlica()
    }

    @Test
    fun `zvonjenje drugega klica ne poseze v zivi Linin klic (predgretje, preklic, lokalna priprava)`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f, sintetizatorZ(3200))
        odj.pripraviKlic()
        pocakaj { f.poslano.isNotEmpty() }
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        val okvirji = java.util.concurrent.CopyOnWriteArrayList<ByteArray>()
        odj.nastaviIzhod { okvirji.add(it) }
        val prej = dnevnik.seznam().size
        odj.predgrej("+38641999888")           // B zvoni, A je ziv
        odj.preklicPredgretja()
        odj.pripraviLokalniPozdrav("+38641999888")
        Thread.sleep(200)
        assertEquals(1, f.odprtij, "B ne odpre ali zapre seje klica A")
        assertEquals(0, f.zaprtij, "seja klica A ostane odprta")
        assertEquals(prej, dnevnik.seznam().size, "zapis klica A se ne zapise predcasno")
        f.poslusalec!!.onText("""{"serverContent":{"turnComplete":true}}""") // pozdrav A je koncan
        odj.vKlic(ByteArray(640))
        assertEquals(1, f.poslano.count { it.contains("audio/pcm") }, "zvok klica A se se vedno posilja modelu")
        odj.konecKlica()
    }

    @Test
    fun `lokalni pozdrav tece - zvok modela v tem casu ne gre klicatelju`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f, sintetizatorZ(32000)) // 1 s = 50 okvirjev
        odj.pripraviLokalniPozdrav("+38640111222")
        odj.pripraviKlic()
        pocakaj { f.poslano.isNotEmpty() }
        val okvirji = java.util.concurrent.CopyOnWriteArrayList<ByteArray>()
        odj.nastaviIzhod { okvirji.add(it) }
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        val b64 = java.util.Base64.getEncoder().encodeToString(ByteArray(4800))
        f.poslusalec!!.onText("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"mimeType":"audio/pcm;rate=24000","data":"$b64"}}]}}}""")
        Thread.sleep(1500)
        assertEquals(50, okvirji.size, "samo lokalni pozdrav, brez modelovega zvoka vmes")
        odj.konecKlica()
    }

    @Test
    fun `stikalo lokalni pozdrav izklopljeno - pozdravi model`() {
        val f = LaznaFabrika()
        val odj = GeminiLiveOdjemalec(
            apiKljuc = object : ShranjevalnikKljuca {
                override fun shrani(k: KljucGemini) {}
                override fun preberi() = KljucGemini("AIzaK00000000000000000000000000000000")
                override fun izbrisi() {}
            },
            googleZeton = GoogleZeton { "z" }, projekt = { "p" }, dnevnik = dnevnik,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.VERTEX }), wsFabrika = f,
            lokalniPozdrav = sintetizatorZ(3200), lokalniPozdravVklopljen = { false },
        )
        odj.pripraviLokalniPozdrav("+38640111222")
        odj.pripraviKlic()
        pocakaj { f.poslano.isNotEmpty() }
        val okvirji = java.util.concurrent.CopyOnWriteArrayList<ByteArray>()
        odj.nastaviIzhod { okvirji.add(it) }
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        assertEquals(1, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") })
        assertEquals(0, okvirji.size)
        odj.konecKlica()
    }

    @Test
    fun `lokalni pozdrav ni na voljo - pozdravi model kot prej`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f, sintetizatorZ(null))
        odj.pripraviLokalniPozdrav("+38640111222")
        odj.pripraviKlic()
        pocakaj { f.poslano.isNotEmpty() }
        val okvirji = java.util.concurrent.CopyOnWriteArrayList<ByteArray>()
        odj.nastaviIzhod { okvirji.add(it) }
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        assertEquals(1, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") })
        assertEquals(0, f.poslano.count { it.contains("predvajan je bil na telefonu") })
        assertEquals(0, okvirji.size)
        odj.konecKlica()
    }

    @Test
    fun `T2 klic brez poti se prekine, klicatelj ne ostane na zvezi v tisini`() {
        val odj = GeminiLiveOdjemalec(
            apiKljuc = object : ShranjevalnikKljuca {
                override fun shrani(k: KljucGemini) {}
                override fun preberi(): KljucGemini? = null
                override fun izbrisi() {}
            },
            googleZeton = GoogleZeton { "z" },
            projekt = { "p" },
            dnevnik = dnevnik,
            izbiraPoti = IzbiraPotiLive(naVoljo = { false }),
            wsFabrika = LaznaFabrika()
        )
        val konci = java.util.concurrent.atomic.AtomicInteger(0)
        val napake = java.util.Collections.synchronizedList(mutableListOf<String>())
        odj.naKonecPogovora = { konci.incrementAndGet() }
        odj.naNapako = { napake.add(it) }
        odj.pripraviKlic()
        val rok = System.currentTimeMillis() + 3000
        while (konci.get() == 0 && System.currentTimeMillis() < rok) Thread.sleep(20)
        assertEquals(listOf("Ni na voljo nobena pot"), napake.toList())
        assertEquals(1, konci.get(), "klic se prekine (HANGUP), ne samo seja z modelom")
    }

    private fun odjemalecBrezPoti(naVoljo: (PotLive) -> Boolean, dn: DnevnikKlicev = dnevnik) = GeminiLiveOdjemalec(
        apiKljuc = object : ShranjevalnikKljuca {
            override fun shrani(k: KljucGemini) {}
            override fun preberi(): KljucGemini? = null
            override fun izbrisi() {}
        },
        googleZeton = GoogleZeton { "z" },
        projekt = { "p" },
        dnevnik = dn,
        izbiraPoti = IzbiraPotiLive(naVoljo = naVoljo),
        wsFabrika = LaznaFabrika()
    )

    private fun pocakaj(pogoj: () -> Boolean) {
        val rok = System.currentTimeMillis() + 3000
        while (!pogoj() && System.currentTimeMillis() < rok) Thread.sleep(20)
    }

    @Test
    fun `T2d imaPotLive - po napaki obeh poti premor, po premoru pot spet na voljo`() {
        var zdaj = 1000L
        val izbira = IzbiraPotiLive(naVoljo = { true }, ura = { zdaj })
        val odj = GeminiLiveOdjemalec(
            apiKljuc = object : ShranjevalnikKljuca {
                override fun shrani(k: KljucGemini) {}
                override fun preberi(): KljucGemini? = null
                override fun izbrisi() {}
            },
            googleZeton = GoogleZeton { "z" }, projekt = { "p" }, dnevnik = dnevnik, izbiraPoti = izbira, wsFabrika = LaznaFabrika()
        )
        assertTrue(odj.imaPotLive())
        izbira.neuspeh(PotLive.VERTEX)
        assertTrue(odj.imaPotLive(), "druga pot je se na voljo")
        izbira.neuspeh(PotLive.API_KLJUC)
        assertEquals(false, odj.imaPotLive(), "obe poti v premoru: Lina klica ne dvigne")
        zdaj += IzbiraPotiLive.ZACETNI_PREMOR_S
        assertTrue(odj.imaPotLive())
    }

    @Test
    fun `T2a nadzornik 5 s klic tudi prekine, ne zapre samo seje z modelom`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        val konci = AtomicInteger(0)
        val napake = java.util.Collections.synchronizedList(mutableListOf<String>())
        odj.naKonecPogovora = { konci.incrementAndGet() }
        odj.naNapako = { napake.add(it) }
        odj.nastaviIzhod { }
        odj.vKlic(ByteArray(640)) // odpre sejo, setupComplete ne pride
        assertEquals(1, f.odprtij)
        Thread.sleep(5200)
        repeat(3) { odj.vKlic(ByteArray(640)) }
        assertEquals(listOf("Model se ni odzval v 5 s"), napake.toList())
        assertEquals(1, konci.get(), "klicatelj ne ostane na zvezi v tisini")
    }

    @Test
    fun `T2b prekinitev brez poti velja samo klicu te seje, ne naslednjemu`() {
        val vIzbiri = java.util.concurrent.CountDownLatch(1)
        val spusti = java.util.concurrent.CountDownLatch(1)
        val odj = odjemalecBrezPoti({ vIzbiri.countDown(); spusti.await(3, java.util.concurrent.TimeUnit.SECONDS); false })
        val konciA = AtomicInteger(0)
        val konciB = AtomicInteger(0)
        odj.naKonecPogovora = { konciA.incrementAndGet() }
        odj.pripraviKlic()
        assertTrue(vIzbiri.await(3, java.util.concurrent.TimeUnit.SECONDS))
        // LokalniKrmilnik.emitCallAdded naslednjega klica prepise polje pred dvigom, med tem je klic A se v izbiri poti
        odj.naKonecPogovora = { konciB.incrementAndGet() }
        spusti.countDown()
        pocakaj { konciA.get() + konciB.get() > 0 }
        Thread.sleep(100)
        assertEquals(1, konciA.get(), "prekine se klic A")
        assertEquals(0, konciB.get(), "HANGUP ne sme dobiti naslednji klic")
    }

    @Test
    fun `T2c klic brez poti se sprozi enkrat na sejo, tudi ko zvocna pot pride po prekinitvi`() {
        val dn = DnevnikKlicev(si.safeer.lina.samostojna.PomnilniskaShramba())
        val odj = odjemalecBrezPoti({ false }, dn)
        val konci = AtomicInteger(0)
        val napake = java.util.Collections.synchronizedList(mutableListOf<String>())
        odj.naKonecPogovora = { konci.incrementAndGet() }
        odj.naNapako = { napake.add(it) }
        odj.stevilkaNaslednjegaKlica = "040123456"
        odj.pripraviKlic()
        pocakaj { konci.get() > 0 }
        // klic je ze prekinjen, Android pa medijsko povezavo vseeno vzpostavi (zvocna pot in prvi okvirji)
        odj.nastaviIzhod { }
        repeat(3) { odj.vKlic(ByteArray(640)) }
        Thread.sleep(200)
        odj.konecKlica()
        assertEquals(1, konci.get(), "en HANGUP na klic")
        assertEquals(listOf("Ni na voljo nobena pot"), napake.toList())
        // seja z modelom se ni zacela: en sistemski zapis, brez visece seje, ki bi se zapisala sele ob naslednjem klicu
        assertEquals(listOf("Ni na voljo nobena pot za povezavo."), dn.seznamPoDatumu().map { it.povzetek })
        odj.nastaviIzhod { }
        assertEquals(1, dn.seznamPoDatumu().size, "naslednji klic ne zapise visece seje prejsnjega")
    }

    @Test
    fun `koncaj_klic prekine klic te seje, tudi ce aplikacija vmes nastavi prekinitev za naslednji klic`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        val konciA = AtomicInteger(0)
        val konciB = AtomicInteger(0)
        odj.naKonecPogovora = { konciA.incrementAndGet() }
        // poslusalec je nastavljen pred onOpen; setup je poslan na koncu onOpen
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        assertNotNull(f.poslusalec, "priprava ni odprla povezave")
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        odj.nastaviIzhod { }
        f.poslusalec!!.onText("""{"toolCall":{"functionCalls":[{"id":"k1","name":"koncaj_klic","args":{}}]}}""")
        // cakajoci klic B zvoni: LokalniKrmilnik.emitCallAdded prepise polje, preden se varnostni rok izteče
        odj.naKonecPogovora = { konciB.incrementAndGet() }
        Thread.sleep(GeminiLiveOdjemalec.KONEC_VARNOSTNI_ROK_MS + 600)
        assertEquals(1, konciA.get(), "prekine se klic, ki je poklical koncaj_klic")
        assertEquals(0, konciB.get(), "HANGUP ne sme dobiti drugi klic")
        odj.konecKlica()
    }

    @Test
    fun `rok klica prekine klic enkrat, ne zapre samo seje z modelom`() {
        val f = LaznaFabrika()
        val odj = GeminiLiveOdjemalec(
            apiKljuc = object : ShranjevalnikKljuca {
                override fun shrani(k: KljucGemini) {}
                override fun preberi(): KljucGemini? = null
                override fun izbrisi() {}
            },
            googleZeton = GoogleZeton { "z" }, projekt = { "p" }, dnevnik = dnevnik,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.VERTEX }), wsFabrika = f, najdaljsiKlicMs = 300L
        )
        val konci = AtomicInteger(0)
        odj.naKonecPogovora = { konci.incrementAndGet() }
        odj.pripraviKlic(); pocakaj { f.poslano.isNotEmpty() }
        assertNotNull(f.poslusalec, "priprava ni odprla povezave")
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        odj.nastaviIzhod { }
        Thread.sleep(400)
        repeat(3) { odj.vKlic(ByteArray(640)) }
        assertEquals(1, konci.get(), "po roku se klic prekine, klicatelj ne ostane v tisini")
        odj.konecKlica()
    }

    @Test
    fun `T2c naslednji klic brez predpriprave po prekinjenem klicu ni zaprt`() {
        val dostopna = AtomicBoolean(false)
        val f = LaznaFabrika()
        val odj = GeminiLiveOdjemalec(
            apiKljuc = object : ShranjevalnikKljuca {
                override fun shrani(k: KljucGemini) {}
                override fun preberi(): KljucGemini? = null
                override fun izbrisi() {}
            },
            googleZeton = GoogleZeton { "z" }, projekt = { "p" }, dnevnik = dnevnik,
            izbiraPoti = IzbiraPotiLive(naVoljo = { dostopna.get() && it == PotLive.VERTEX }), wsFabrika = f
        )
        val konci = AtomicInteger(0)
        odj.naKonecPogovora = { konci.incrementAndGet() }
        odj.pripraviKlic()
        pocakaj { konci.get() > 0 }
        odj.konecKlica() // klic A odstranjen (emitCallRemoved), se v 30 s predpriprave
        dostopna.set(true)
        odj.nastaviIzhod { } // klic B samo prek zvocne poti
        odj.vKlic(ByteArray(640))
        assertEquals(1, f.odprtij, "klic B odpre sejo z modelom, ne ostane tiho zaprt")
        odj.konecKlica()
    }

    // Lastnik 22. 11. 2026: »ko se Lina poslovi, naj tudi prekine pogovor«.
    @Test
    fun `orodje koncaj_klic prekine klic po koncu obrata, brez orodja klica ne prekine`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        val konci = java.util.concurrent.atomic.AtomicInteger(0)
        odj.naKonecPogovora = { konci.incrementAndGet() }
        val prejetoPoSlovesu = java.util.Collections.synchronizedList(mutableListOf<ByteArray>())
        odj.pripraviKlic()
        Thread.sleep(300)
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        odj.nastaviIzhod { prejetoPoSlovesu.add(it) }
        // Brez orodja turnComplete klica ne prekine.
        f.poslusalec!!.onText("""{"serverContent":{"turnComplete":true}}""")
        Thread.sleep(2000)
        assertEquals(0, konci.get())
        // Orodje + konec obrata: klic se prekine enkrat. Modelu se NE odgovori (sicer bi po slovesu govoril naprej, lastnik 22. 11. 2026),
        // zvok, ki pride po slovesu, se zavrze.
        f.poslusalec!!.onText("""{"toolCall":{"functionCalls":[{"id":"k1","name":"koncaj_klic","args":{}}]}}""")
        assertTrue(f.poslano.none { it.contains("toolResponse") && it.contains("koncaj_klic") })
        val b64s = java.util.Base64.getEncoder().encodeToString(ByteArray(1920))
        f.poslusalec!!.onText("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"data":"$b64s"}}]}}}""")
        assertEquals(0, prejetoPoSlovesu.size, "po koncaj_klic Lina ne govori vec")
        f.poslusalec!!.onText("""{"serverContent":{"turnComplete":true}}""")
        Thread.sleep(2500)
        assertEquals(1, konci.get())
        // Varnostni rok: orodje brez poznejsega konca obrata klic vseeno prekine (najvec 4 s).
        val f2 = LaznaFabrika(); val odj2 = odjemalecZ(f2)
        val konci2 = java.util.concurrent.atomic.AtomicInteger(0)
        odj2.naKonecPogovora = { konci2.incrementAndGet() }
        odj2.pripraviKlic(); Thread.sleep(300)
        f2.poslusalec!!.onText("""{"setupComplete":{}}""")
        odj2.nastaviIzhod { }
        f2.poslusalec!!.onText("""{"toolCall":{"functionCalls":[{"id":"k2","name":"koncaj_klic","args":{}}]}}""")
        Thread.sleep(4600)
        assertEquals(1, konci2.get())
        odj.konecKlica(); odj2.konecKlica()
    }

    @Test
    fun `zgodnji pozdrav - zvok Line se do zvocne poti shrani in ob njej preda po vrsti`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        odj.pripraviKlic()
        Thread.sleep(300)
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        val b64 = java.util.Base64.getEncoder().encodeToString(ByteArray(1920)) // 1920 B @24k -> 1280 B @16k = 2 okvirja
        f.poslusalec!!.onText("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"data":"$b64"}}]}}}""")
        val prejeti = java.util.Collections.synchronizedList(mutableListOf<ByteArray>())
        odj.nastaviIzhod { prejeti.add(it) }
        assertEquals(2, prejeti.size, "predpomnjeni okvirji gredo ob zvocni poti takoj")
        assertEquals(1, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") })
        f.poslusalec!!.onText("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"data":"$b64"}}]}}}""")
        assertEquals(4, prejeti.size, "po vzpostavitvi zvocne poti gre zvok neposredno")
        odj.konecKlica()
    }

    @Test
    fun `orodje klicatelj_ne_slisi sprozi zapis tezave (mikrofon se ne vklaplja), odgovor orodja je poslan`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        val klicano = java.util.concurrent.atomic.AtomicInteger(0)
        odj.naTezavoSlisnosti = { klicano.incrementAndGet() }
        odj.pripraviKlic()
        Thread.sleep(300)
        assertTrue(f.poslano.any { it.contains("\"klicatelj_ne_slisi\"") }, "orodje je v setup sporocilu")
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        odj.nastaviIzhod { }
        f.poslusalec!!.onText("""{"toolCall":{"functionCalls":[{"id":"s1","name":"klicatelj_ne_slisi","args":{}}]}}""")
        assertEquals(1, klicano.get())
        assertTrue(f.poslano.any { it.contains("toolResponse") && it.contains("klicatelj_ne_slisi") })
        odj.konecKlica()
    }

    @Test
    fun `brez predpriprave - nastaviIzhod zacne znova in uvod pride ob setupComplete`() {
        val f = LaznaFabrika()
        val odj = odjemalecZ(f)
        odj.nastaviIzhod { }
        odj.vKlic(ByteArray(640))
        assertEquals(1, f.odprtij)
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        assertEquals(1, f.poslano.count { it.contains("\"text\":\"Lina se predstavi.\"") })
        // Nov klic brez predpriprave: stara seja se ne uporabi.
        odj.nastaviIzhod { }
        odj.vKlic(ByteArray(640))
        assertEquals(2, f.odprtij)
        odj.konecKlica()
    }

    @Test
    fun `vrsta okvirjev pred setupComplete in max velikost`() {
        val ujetaSporocila = mutableListOf<String>()
        val fabrika = object : WsFabrika {
            override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
                val pov = object : WsPovezava {
                    override fun posiljiBesedilo(besedilo: String) { 
                        ujetaSporocila.add(besedilo)
                    }
                    override fun zapri(koda: Int, razlog: String) {}
                }
                poslusalec.onOpen(pov)
                // simuliramo, da je model prejel okvirje po tem, ko poslusalec vrne pov
                thread {
                    Thread.sleep(500)
                    poslusalec.onText("""{"setupComplete":{}}""")
                }
                return pov
            }
        }
        val odj = GeminiLiveOdjemalec(
            apiKljuc = object : ShranjevalnikKljuca {
                override fun shrani(k: KljucGemini) {}
                override fun preberi() = KljucGemini("AIzaK00000000000000000000000000000000")
                override fun izbrisi() {}
            },
            googleZeton = GoogleZeton { "z" },
            projekt = { "p" },
            dnevnik = dnevnik,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.VERTEX }),
            wsFabrika = fabrika
        )
        
        for (i in 1..150) {
            odj.vKlic(ByteArray(640))
        }
        
        // pred setupComplete ni bilo poslano se nobeno avdio sporocilo
        assertTrue(ujetaSporocila.none { it.contains("audio/pcm") || it.contains("clientContent") })
        
        Thread.sleep(1000) // cakamo da nit klice setupComplete
        
        // Lastnik 22. 11. 2026: okvirji, zbrani pred pripravljeno sejo (sum pred pozdravom), se zavrzejo (prej: poslanih do 100).
        val poslanihAudio = ujetaSporocila.count { it.contains("audio/pcm") }
        assertEquals(0, poslanihAudio)
        
        // prav tako ne sme biti clientContent
        assertTrue(ujetaSporocila.none { it.contains("clientContent") })
    }

    /** Navodilo (setup), ki ga odjemalec poslje modelu za klic s stevilke [stevilka]. */
    private fun navodiloZaKlic(stevilka: String, imenik: (String) -> String?, zaupan: (String) -> Boolean = { false }, samoZnanim: Boolean = true, ime: Pair<String, String> = "Tomaž" to "Tomaža"): String {
        var setup = ""
        val fabrika = object : WsFabrika {
            override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
                val pov = object : WsPovezava {
                    override fun posiljiBesedilo(besedilo: String) { if (besedilo.contains("\"setup\":")) setup = besedilo }
                    override fun zapri(koda: Int, razlog: String) {}
                }
                poslusalec.onOpen(pov)
                return pov
            }
        }
        val odj = GeminiLiveOdjemalec(
            apiKljuc = object : ShranjevalnikKljuca {
                override fun shrani(k: KljucGemini) {}
                override fun preberi() = KljucGemini("AIzaK00000000000000000000000000000000")
                override fun izbrisi() {}
            },
            googleZeton = GoogleZeton { "z" },
            projekt = { "p" },
            dnevnik = DnevnikKlicev(si.safeer.lina.samostojna.PomnilniskaShramba()),
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.VERTEX }),
            wsFabrika = fabrika,
            imeUporabnika = { ime },
            imeIzImenika = imenik,
            zaupanKlicatelj = zaupan,
            imeSamoZnanim = { samoZnanim },
        )
        odj.stevilkaNaslednjegaKlica = stevilka
        odj.vKlic(ByteArray(0))
        odj.konecKlica()
        assertTrue(setup.isNotEmpty(), "setup ni bil poslan")
        return setup
    }

    // AGENTS.md »Pozdrav: ime lastnika samo znanim klicateljem« (lastnik 23. 11. 2026, po klicu prevaranta). Stevilke izmisljene.
    @Test
    fun `ime lastnika je v navodilu samo za znanega klicatelja`() {
        val neznan = navodiloZaKlic("+99955501001", imenik = { null })
        assertTrue(!neznan.contains("Tomaž"), "neznan klicatelj ne sme dobiti imena lastnika nikjer v navodilu")
        assertTrue(neznan.contains("Dosegli ste glasovno tajnico."))
        assertTrue(!navodiloZaKlic("+99955501001", imenik = { null }, ime = "" to "Tomaža").contains("Tomaž"), "samo rocni tozilnik brez imena je tudi ime")
        assertTrue(!navodiloZaKlic("", imenik = { "Ana" }).contains("Tomaž"), "skrita stevilka je neznan klicatelj")
        assertTrue(!navodiloZaKlic("+99955501001", imenik = { throw SecurityException("brez dovoljenja") }).contains("Tomaž"))
        assertTrue(navodiloZaKlic("+99955501001", imenik = { if (it == "+99955501001") "Ana Novak" else null }).contains("Poklicali ste Tomaža."))
        assertTrue(navodiloZaKlic("+99955501001", imenik = { null }, zaupan = { true }).contains("Poklicali ste Tomaža."))
        assertTrue(navodiloZaKlic("+99955501001", imenik = { null }, samoZnanim = false).contains("Poklicali ste Tomaža."))
    }

    @Test
    fun `zapis klica dobi ime iz imenika telefona`() {
        val dn = DnevnikKlicev(si.safeer.lina.samostojna.PomnilniskaShramba())
        val odj = GeminiLiveOdjemalec(
            apiKljuc = object : ShranjevalnikKljuca {
                override fun shrani(k: KljucGemini) {}
                override fun preberi() = KljucGemini("AIzaK00000000000000000000000000000000")
                override fun izbrisi() {}
            },
            googleZeton = GoogleZeton { "z" },
            projekt = { "p" },
            dnevnik = dn,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.VERTEX }),
            wsFabrika = object : WsFabrika {
                override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava = object : WsPovezava {
                    override fun posiljiBesedilo(besedilo: String) {}
                    override fun zapri(koda: Int, razlog: String) {}
                }
            },
            imeIzImenika = { if (it == "+99955501002") "Ana Novak" else null },
        )
        odj.stevilkaNaslednjegaKlica = "+99955501002"
        odj.nastaviIzhod { }
        odj.konecKlica()
        val zapis = dn.seznam().single { it.stevilka == "+99955501002" }
        assertEquals("Ana Novak", zapis.imeImenik)
    }

    // Dostava paketa (lastnik 23. in 24. 11. 2026): koda zazna dostavljalca in modelu poslje dobesedni stavek, najvec enkrat na klic.
    private val stavekPaketa = "Paket pričakujemo. Prosim, pustite ga pred hišo."

    private fun klicPaketa(f: LaznaFabrika, stavek: String = stavekPaketa, dn: DnevnikKlicev = dnevnik): GeminiLiveOdjemalec {
        val odj = GeminiLiveOdjemalec(
            apiKljuc = object : ShranjevalnikKljuca {
                override fun shrani(k: KljucGemini) {}
                override fun preberi() = KljucGemini("AIzaK00000000000000000000000000000000")
                override fun izbrisi() {}
            },
            googleZeton = GoogleZeton { "z" },
            projekt = { "p" },
            dnevnik = dn,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.VERTEX }),
            wsFabrika = f,
            imeUporabnika = { "Tomaž" to "Tomaža" },
            imeSamoZnanim = { false },
            odgovorPaketa = { stavek },
        )
        odj.stevilkaNaslednjegaKlica = "+99955501003"
        odj.pripraviKlic()
        Thread.sleep(300)
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        odj.nastaviIzhod { }
        f.poslusalec!!.onText("""{"serverContent":{"turnComplete":true}}""") // konec pozdrava
        return odj
    }

    private fun LaznaFabrika.izrek(besedilo: String, konec: Boolean = true) {
        poslusalec!!.onText(buildJsonObject { putJsonObject("serverContent") { putJsonObject("inputTranscription") { put("text", besedilo) } } }.toString())
        if (konec) poslusalec!!.onText("""{"serverContent":{"turnComplete":true}}""")
    }

    private fun LaznaFabrika.stavkiPaketa() = poslano.filter { it.contains("realtimeInput") && it.contains("Paket pričakujemo") }

    @Test
    fun `dostavljalec - modelu gre dobesedni stavek enkrat na klic, brez imena lastnika, nikoli v setup`() {
        val f = LaznaFabrika()
        val odj = klicPaketa(f)
        assertTrue(f.poslano.first { it.contains("\"setup\":") }.let { !it.contains("pričakujemo") && !it.contains("pred hišo") }, "stavek ni v sistemskem navodilu")
        f.izrek("Dober dan, tukaj DPD, imam paket za vas.")
        assertEquals(1, f.stavkiPaketa().size)
        val sporocilo = Json.parseToJsonElement(f.stavkiPaketa().single()).jsonObject["realtimeInput"]!!.jsonObject["text"].toString()
        assertTrue(sporocilo.contains("»$stavekPaketa«"), sporocilo)
        assertTrue(!sporocilo.contains("Tomaž"), "kdorkoli rece »tukaj DPD«, ne izve imena lastnika")
        f.izrek("Tukaj DPD, kje naj pustim?")
        assertEquals(1, f.stavkiPaketa().size, "najvec enkrat na klic")
        odj.konecKlica()
    }

    @Test
    fun `nedostavni izreki, odlomki in izklop - stavka ni`() {
        val f = LaznaFabrika()
        val odj = klicPaketa(f)
        for (s in listOf("Kje naj pustim?", "Poslal sem vam paket ponudb po pošti.", "Kličem glede paketa, ki sem ga naročil.")) f.izrek(s)
        // Odlomki enega izreka: »Dostava« sama bi bila dostava, nadaljevanje jo spremeni v sporocilo.
        f.izrek("Dostava", konec = false)
        f.izrek(" paketa zamuja, prosim pokličite me.")
        assertEquals(0, f.stavkiPaketa().size)
        odj.konecKlica()

        val g = LaznaFabrika()
        val izklop = klicPaketa(g, stavek = "")
        g.izrek("Dober dan, tukaj DPD, imam paket za vas.")
        assertEquals(0, g.poslano.count { it.contains("realtimeInput") && it.contains("dostavljalec paketa") }, "izklopljeno: obicajen potek")
        izklop.konecKlica()
    }

    @Test
    fun `»Dostava!« kot cel izrek - stavek sele ob koncu obrata`() {
        val f = LaznaFabrika()
        val odj = klicPaketa(f)
        f.izrek("Dostava!", konec = false)
        assertEquals(0, f.stavkiPaketa().size, "med izrekom se caka")
        f.poslusalec!!.onText("""{"serverContent":{"turnComplete":true}}""")
        assertEquals(1, f.stavkiPaketa().size)
        odj.konecKlica()
    }

    @Test
    fun `prekrivanje govora - zvok ali prepis modela sredi izreka klicatelja ni konec izreka`() {
        // Klicatelj skoci Lini v besedo: odlomek, kos zvoka in prepisa modela, nadaljevanje izreka (oba izreka sta na seznamu NE).
        val b64 = java.util.Base64.getEncoder().encodeToString(ByteArray(960))
        for ((zacetek, nadaljevanje) in listOf("Dostava" to " paketa zamuja, prosim pokličite me.", "DPD" to " paket je izgubljen, kaj naj naredim?")) {
            val f = LaznaFabrika()
            val odj = klicPaketa(f)
            f.izrek(zacetek, konec = false)
            f.poslusalec!!.onText("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"data":"$b64"}}]}}}""")
            f.poslusalec!!.onText("""{"serverContent":{"outputTranscription":{"text":"Oprostite"}}}""")
            f.izrek(nadaljevanje)
            assertEquals(0, f.stavkiPaketa().size, zacetek + nadaljevanje)
            odj.konecKlica()
        }
    }

    @Test
    fun `naloga 17 - zapis klica ima prepis po vrsti z govorcem iz toka prepisov Gemini Live`() {
        val dn = DnevnikKlicev(si.safeer.lina.samostojna.PomnilniskaShramba())
        val f = LaznaFabrika()
        val odj = klicPaketa(f, dn = dn)
        f.poslusalec!!.onText("""{"serverContent":{"outputTranscription":{"text":"Kdo kliče?"}}}""")
        f.poslusalec!!.onText("""{"serverContent":{"turnComplete":true}}""")
        f.izrek("Tukaj Ana", konec = false)
        f.izrek(" Novak.")
        f.poslusalec!!.onText("""{"serverContent":{"outputTranscription":{"text":"Hvala, Ana."}}}""")
        odj.konecKlica()
        val zapis = dn.seznam().single { it.stevilka == "+99955501003" }
        assertEquals(listOf("lina" to "Kdo kliče?", "klicatelj" to "Tukaj Ana Novak.", "lina" to "Hvala, Ana."), zapis.prepisPogovora.map { it.govorec to it.besedilo })
        assertTrue(zapis.prepisPogovora.zipWithNext().all { (a, b) -> a.cas <= b.cas })
        assertEquals(zapis.prepisPogovora, dn.cakajociZaSinhronizacijo().single { it.id == zapis.id }.prepisPogovora)
    }

    @Test
    fun `po koncaj_klic ni stavka, zapis klica pove, da je klicala dostava`() {
        val f = LaznaFabrika()
        val odj = klicPaketa(f)
        f.poslusalec!!.onText("""{"toolCall":{"functionCalls":[{"id":"k1","name":"koncaj_klic","args":{}}]}}""")
        f.izrek("Tukaj DPD.")
        assertEquals(0, f.stavkiPaketa().size)
        odj.konecKlica()

        val dn = DnevnikKlicev(si.safeer.lina.samostojna.PomnilniskaShramba())
        val g = LaznaFabrika()
        val drugi = klicPaketa(g, dn = dn)
        g.izrek("Kličem iz Pošte Slovenije.")
        drugi.konecKlica()
        val zapis = dn.seznam().single { it.stevilka == "+99955501003" }
        assertTrue(zapis.povzetek.contains("dostava paketa"), zapis.povzetek)
        assertTrue(zapis.sporociloDobesedno.contains("Pošte Slovenije"))
    }
}
