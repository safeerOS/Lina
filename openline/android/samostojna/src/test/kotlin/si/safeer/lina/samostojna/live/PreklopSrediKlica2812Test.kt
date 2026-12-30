package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.PozdravPredpomnilnik
import si.safeer.lina.samostojna.RazlogBrezSporocila
import si.safeer.lina.samostojna.SejaKlica
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.UsmerjanjeObrata
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Lastnik 28. 12. 2026: »Ampak ce je drugi ponudnik mozganov deloval, bi se morala Lina oglasiti.« Klic, ki ga je Lina ze dvignila, prevzame
 * naslednja glasovna pot, ko prva odpove; prekine se sele, ko nima glasu nobena. Oba odjemalca sta prava, laznivi sta samo vticnici.
 */
class PreklopSrediKlica2812Test {
    private class Fabrika : WsFabrika {
        val poslano = CopyOnWriteArrayList<String>()
        val odprtij = AtomicInteger()
        val naslovi = CopyOnWriteArrayList<String>()
        @Volatile var poslusalec: WsPoslusalec? = null
        override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
            val pov = object : WsPovezava {
                override fun posiljiBesedilo(besedilo: String) { poslano += besedilo }
                override fun zapri(koda: Int, razlog: String) { poslusalec.onClose(koda, razlog) }
            }
            naslovi += url
            this.poslusalec = poslusalec
            odprtij.incrementAndGet()
            poslusalec.onOpen(pov)
            return pov
        }
    }

    private fun shramba(k: String?, casMs: Long = 0L) = object : ShranjevalnikKljuca {
        override fun shrani(kljuc: KljucGemini) {}
        override fun preberi(): KljucGemini? = k?.let { if (casMs > 0) Thread.sleep(casMs); KljucGemini(it) }
        override fun izbrisi() {}
    }

    private fun pocakaj(kaj: String, pogoj: () -> Boolean) {
        val rok = System.currentTimeMillis() + 3000
        while (!pogoj() && System.currentTimeMillis() < rok) Thread.sleep(10)
        assertTrue(pogoj(), kaj)
    }

    /** Klic, kot ga vodi LokalniKrmilnik: prijava Google ([zeton]) in po izbiri kljuc OpenAI. */
    private inner class Klic(
        zeton: GoogleZeton = GoogleZeton { null },
        kljucOpenAi: String? = "sk-test-izmisljen-0123456789",
        /** Obe poti sta v aplikaciji vedno »na voljo«; brez kljuca Gemini pot s kljucem odpove takoj. */
        kljucGemini: String? = null,
        pozdrav: PozdravPredpomnilnik? = null,
        val dnevnik: DnevnikKlicev = DnevnikKlicev(PomnilniskaShramba()),
        rokOdzivaMs: Long = 5_000L,
        /** Branje kljuca iz AndroidKeyStore ni takojsnje. */
        branjeKljucaMs: Long = 0L,
        /** Za OpenAI je se ponudnik brez govora ([tretja]). */
        besedilo: Boolean = false,
    ) {
        val google = Fabrika()
        val open = Fabrika()
        val tretja = Fabrika()
        /** Odtis prijave Google; nova prijava premora stare ne podeduje. */
        @Volatile var prijava = "prijava"
        /** Kolikokrat je Gemini iskal pot. */
        val iskanj = AtomicInteger()
        val izbira = IzbiraPotiLive(naVoljo = { iskanj.incrementAndGet(); true }, dostop = { if (it == PotLive.VERTEX) prijava else kljucGemini?.let(UsmerjanjeObrata::odtis) })
        val gemini = GeminiLiveOdjemalec(
            apiKljuc = shramba(kljucGemini, branjeKljucaMs), googleZeton = zeton, projekt = { "p" }, dnevnik = dnevnik,
            izbiraPoti = izbira, wsFabrika = google, lokalniPozdrav = pozdrav, rokOdzivaMs = rokOdzivaMs,
        )
        val openai = OpenAiRealtimeOdjemalec(kljuc = shramba(kljucOpenAi), dnevnik = dnevnik, wsFabrika = open)
        private val brezGovora = OpenAiRealtimeOdjemalec(kljuc = shramba("besedilo"), dnevnik = dnevnik, wsFabrika = tretja, ime = "Besedilo")
        val most = PreklopniMost(gemini)
        val koncev = AtomicInteger()
        val okvirji = CopyOnWriteArrayList<ByteArray>()
        /** Kar se zgodi natanko med odpovedjo prve poti in izbiro druge. */
        var medIskanjem: () -> Unit = {}
        private val vodenje = VodenjeGlasu(
            most, { when (it) { GlasovnaPot.GEMINI -> gemini; GlasovnaPot.OPENAI -> openai; GlasovnaPot.BESEDILO -> brezGovora } },
            { po -> medIskanjem(); naslednjaGlasovnaPot(po, openAi = openai.imaPot(), besedilo = besedilo) },
        )

        fun dvigni(pot: GlasovnaPot = GlasovnaPot.GEMINI) =
            vodenje.zacni(pot, VodenjeGlasu.Klic("040123456", { koncev.incrementAndGet() }, {}))!!()
        fun zvok() = most.nastaviIzhod { okvirji += it }
        fun openSpregovori() {
            open.poslusalec!!.onText("""{"type":"session.updated"}""")
            open.poslusalec!!.onText("""{"type":"response.output_audio.delta","delta":"${Base64.getEncoder().encodeToString(ByteArray(4800))}"}""")
        }
        fun geminiSpregovori() {
            google.poslusalec!!.onText("""{"setupComplete":{}}""")
            google.poslusalec!!.onText("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"mimeType":"audio/pcm;rate=24000","data":"${Base64.getEncoder().encodeToString(ByteArray(4800))}"}}]}}}""")
        }
        /** Klicatelj je na zvezi: okvir vsakih 20 ms, dokler [pogoj] ne drzi. */
        fun zvokDokler(kaj: String, pogoj: () -> Boolean) {
            val rok = System.currentTimeMillis() + 6_000
            while (!pogoj() && System.currentTimeMillis() < rok) { most.vKlic(ByteArray(640)); Thread.sleep(20) }
            assertTrue(pogoj(), kaj)
        }
        fun klici() = dnevnik.seznamPoDatumu().filter { it.stevilka != "Sistem" }
        /** Zapisi, iz katerih uporabnik izve, da je Lina med klicem ostala brez glasu. */
        fun brezGlasu() = klici().count { it.brezSporocilaRazlog == RazlogBrezSporocila.BREZ_GLASU }
        /** Kar aplikacija naroci modelu OpenAI (sporocila uporabnika, brez navodila seje). */
        fun narocila() = open.poslano.filter { "conversation.item.create" in it }
        fun cakajOpen() = pocakaj("OpenAI dobi sejo") { open.poslano.any { "session.update" in it } }
    }

    @Test fun `prijava Google ne da zetona - isti klic prevzame OpenAI in klicatelj slisi Lino`() {
        val k = Klic()
        k.dvigni()
        k.cakajOpen()
        k.zvok()
        k.openSpregovori()
        assertTrue(k.okvirji.isNotEmpty(), "zvok Line pride do klicatelja")
        k.open.poslusalec!!.onText("""{"type":"response.done","response":{"status":"completed"}}""")
        k.most.vKlic(ByteArray(640))
        assertTrue(k.open.poslano.any { "input_audio_buffer.append" in it }, "zvok klicatelja gre novi poti")
        assertTrue("Lina se predstavi." in k.narocila().single(), "klicatelj Line se ni slisal: pozdrav")
        assertEquals(0, k.koncev.get(), "klic se ne prekine")
        assertEquals(0, k.brezGlasu())
        k.most.konecKlica()
        assertEquals(listOf("040123456"), k.klici().map { it.stevilka }, "en klic = en zapis")
    }

    @Test fun `zvocna pot je bila odprta ze pred odpovedjo - nova pot jo dobi`() {
        val vZetonu = CountDownLatch(1); val spusti = CountDownLatch(1)
        val k = Klic(zeton = GoogleZeton { vZetonu.countDown(); spusti.await(3, TimeUnit.SECONDS); null })
        k.dvigni()
        assertTrue(vZetonu.await(3, TimeUnit.SECONDS))
        k.zvok()
        spusti.countDown()
        k.cakajOpen()
        k.openSpregovori()
        assertTrue(k.okvirji.isNotEmpty())
        assertEquals(0, k.koncev.get())
        k.most.konecKlica()
        assertEquals(1, k.klici().size, "prazen zapis odpovedane poti ne ostane")
    }

    @Test fun `brez druge poti se klic prekine enkrat in uporabnik izve enkrat`() {
        val k = Klic(kljucOpenAi = null)
        k.dvigni()
        pocakaj("klic se prekine") { k.koncev.get() == 1 }
        k.zvok(); repeat(3) { k.most.vKlic(ByteArray(640)) }
        Thread.sleep(150)
        assertEquals(1, k.koncev.get()); assertEquals(1, k.brezGlasu())
        assertEquals(listOf("040123456"), k.klici().map { it.stevilka }, "klic, ki je padel pred odprto zvocno potjo, ne izgine")
        assertEquals(0, k.open.odprtij.get())
    }

    @Test fun `odpove tudi OpenAI - klic se prekine enkrat, poti se ne izmenjujeta`() {
        val k = Klic()
        k.dvigni()
        k.cakajOpen()
        k.zvok()
        k.open.poslusalec!!.onText("""{"type":"error","error":{"message":"insufficient_quota"}}""")
        pocakaj("klic se prekine") { k.koncev.get() == 1 }
        Thread.sleep(150)
        assertEquals(1, k.koncev.get()); assertEquals(1, k.brezGlasu())
        assertEquals(1, k.open.odprtij.get())
    }

    @Test fun `med zvonjenjem se klic ne preklopi - povratni klic prejsnjega klica ne velja`() {
        val k = Klic()
        k.dvigni()
        pocakaj("prvi klic") { k.open.odprtij.get() == 1 }
        k.most.konecKlica()
        // naslednji klic zvoni: predgretje seje Gemini odpove, uporabnik pa se klica lahko oglasi sam
        k.gemini.predgrej("040999888")
        Thread.sleep(300)
        assertEquals(1, k.open.odprtij.get(), "OpenAI med zvonjenjem ne dobi seje")
        assertEquals(0, k.brezGlasu())
        assertEquals(listOf("040123456"), k.klici().map { it.stevilka }, "klic, ki se zvoni uporabniku, nima Lininega zapisa")
    }

    @Test fun `predgretje odpove tik pred dvigom - dvignjen klic prevzame OpenAI`() {
        val k = Klic()
        k.gemini.predgrej("040123456")
        Thread.sleep(200)
        k.dvigni()
        k.cakajOpen()
        assertEquals(0, k.koncev.get())
        k.most.konecKlica()
    }

    @Test fun `konec klica med odpovedjo ne odpre nove poti in ne javi napake`() = listOf(null, "z").forEach { zeton ->
        val vZetonu = CountDownLatch(1); val spusti = CountDownLatch(1)
        val k = Klic(zeton = GoogleZeton { vZetonu.countDown(); spusti.await(3, TimeUnit.SECONDS); zeton })
        k.dvigni()
        assertTrue(vZetonu.await(3, TimeUnit.SECONDS))
        k.most.konecKlica()
        spusti.countDown()
        Thread.sleep(300)
        assertEquals(0, k.open.odprtij.get()); assertEquals(0, k.brezGlasu())
        assertEquals(0, k.google.odprtij.get(), "po koncu klica ne gre Googlu nic vec")
        // tudi ce odpoved prehiti konec: most po koncu klica novega cilja ne sprejme
        var pripravljen = false
        assertFalse(k.most.preklopi(1L, k.openai) { pripravljen = true })
        assertFalse(pripravljen)
    }

    /** Nit, ki isce pot, in nit zvocne poti tekmujeta: zvok se odpre natanko med odpovedjo in predajo. */
    @Test fun `zvocna pot se odpre med odpovedjo in predajo - klicatelj ne obtici v tisini`() {
        val k = Klic()
        k.gemini.naNapako = { k.zvok() }
        k.dvigni()
        k.cakajOpen()
        k.openSpregovori()
        assertTrue(k.okvirji.isNotEmpty(), "klicatelj slisi Lino")
        assertTrue("Lina se predstavi." in k.narocila().single())
        k.most.konecKlica()
        assertEquals(0, k.koncev.get()); assertEquals(1, k.klici().size); assertEquals(0, k.brezGlasu())

        val brez = Klic(kljucOpenAi = null)
        brez.gemini.naNapako = { brez.zvok() }
        brez.dvigni()
        pocakaj("brez druge poti se klic prekine") { brez.koncev.get() == 1 }
        repeat(3) { brez.most.vKlic(ByteArray(640)) }
        Thread.sleep(100)
        assertEquals(1, brez.koncev.get()); assertEquals(1, brez.brezGlasu()); assertEquals(1, brez.klici().size)
    }

    @Test fun `klicatelj odlozi, medtem ko se isce druga pot - zapis je en in ne pravi, da je Lina ostala brez glasu`() {
        for (zvokOdprt in listOf(false, true)) {
            val vZetonu = CountDownLatch(1); val spusti = CountDownLatch(1); val iskanje = CountDownLatch(1)
            val k = Klic(zeton = GoogleZeton { vZetonu.countDown(); spusti.await(3, TimeUnit.SECONDS); null })
            k.medIskanjem = { k.most.konecKlica(); iskanje.countDown() }
            k.dvigni()
            assertTrue(vZetonu.await(3, TimeUnit.SECONDS))
            if (zvokOdprt) k.zvok()
            spusti.countDown()
            assertTrue(iskanje.await(3, TimeUnit.SECONDS))
            Thread.sleep(150)
            // naslednji klic zapise tudi sejo, ki bi obvisela
            k.most.nastaviIzhod { }; k.most.konecKlica()
            assertEquals(0, k.open.odprtij.get()); assertEquals(0, k.brezGlasu(), "zvok odprt: $zvokOdprt")
            assertEquals(if (zvokOdprt) 2 else 1, k.klici().size, "zvok odprt: $zvokOdprt")
            assertEquals(0, k.koncev.get(), "koncanega klica ni treba prekiniti")
        }
    }

    /** Klicatelj odlozi in takoj poklice znova, medtem ko nit prvega klica se isce drugo pot. */
    @Test fun `odpoved prejsnjega klica ne zapre naslednjega`() {
        val zetonov = AtomicInteger()
        val k = Klic(zeton = GoogleZeton { if (zetonov.incrementAndGet() == 1) null else "z" }, kljucOpenAi = null)
        var naslednji = false
        k.medIskanjem = { if (!naslednji) { naslednji = true; k.most.konecKlica(); k.prijava = "nova prijava"; k.dvigni(); k.zvok() } }
        k.dvigni()
        pocakaj("seja naslednjega klica") { k.google.odprtij.get() == 1 }
        Thread.sleep(150)
        k.geminiSpregovori()
        assertTrue(k.okvirji.isNotEmpty(), "naslednji klicatelj slisi Lino")
        assertEquals(0, k.koncev.get()); assertEquals(0, k.brezGlasu())
        k.most.konecKlica()
    }

    /** Drug klic zazvoni natanko med odpovedjo Googla in predajo. */
    @Test fun `klic, zadrzan med predajo, caka tudi na novi poti`() {
        for (sejaPade in listOf(false, true)) {
            val vZetonu = CountDownLatch(1); val spusti = CountDownLatch(1)
            val k = Klic(zeton = GoogleZeton { vZetonu.countDown(); spusti.await(3, TimeUnit.SECONDS); null })
            k.medIskanjem = { k.most.zadrzi() }
            k.dvigni()
            assertTrue(vZetonu.await(3, TimeUnit.SECONDS))
            k.zvok(); spusti.countDown()
            k.cakajOpen()
            if (sejaPade) {
                k.open.poslusalec!!.onClose(1006, "izpad")
                Thread.sleep(100)
                assertEquals(0, k.koncev.get(), "klicatelj caka: Lina ga ne odlozi")
            } else k.openSpregovori()
            assertEquals(0, k.okvirji.size, "v zaprto zvocno pot ne gre nic")
            assertTrue(k.most.nadaljuj { k.okvirji += it }, "pogovor se nadaljuje na novi poti")
            if (sejaPade) { pocakaj("nova seja") { k.open.odprtij.get() == 2 }; k.openSpregovori() }
            assertTrue(k.okvirji.isNotEmpty(), "kar je Lina rekla vmes, klicatelj slisi")
            k.most.konecKlica()
            assertEquals(1, k.klici().size); assertEquals(0, k.koncev.get()); assertEquals(0, k.brezGlasu())
        }
    }

    /** Od 28. 12. 2026 ima tudi OpenAI naslednjo pot: ponudnika brez govora. */
    @Test fun `izpad OpenAI sredi pogovora - klic prevzame ponudnik brez govora, zapis je en`() {
        val k = Klic(besedilo = true)
        k.dvigni(GlasovnaPot.OPENAI); k.cakajOpen(); k.zvok(); k.openSpregovori()
        k.open.poslusalec!!.onText("""{"type":"conversation.item.input_audio_transcription.completed","transcript":"Tukaj Ana."}""")
        k.open.poslusalec!!.onClose(1006, "izpad")
        pocakaj("tretja pot") { k.tretja.poslano.isNotEmpty() }
        k.tretja.poslusalec!!.onText("""{"type":"session.updated"}""")
        assertTrue(k.tretja.poslano.any { OPRAVICILO_PREKINITVE in it && "Tukaj Ana." in it }, "nova pot ve, kaj je bilo povedano")
        k.most.konecKlica()
        assertEquals(1, k.klici().size, "en klic = en zapis"); assertEquals(0, k.koncev.get()); assertEquals(0, k.brezGlasu())
    }

    @Test fun `OpenAI izgubi sejo, medtem ko klicatelj caka - druga pot klica ne prevzame`() {
        val k = Klic(besedilo = true)
        k.dvigni(GlasovnaPot.OPENAI); k.cakajOpen(); k.zvok(); k.openSpregovori()
        k.most.zadrzi()
        k.open.poslusalec!!.onClose(1006, "izpad")
        Thread.sleep(150)
        assertEquals(0, k.tretja.odprtij.get()); assertEquals(0, k.koncev.get())
        assertTrue(k.most.nadaljuj { k.okvirji += it })
        pocakaj("nova seja OpenAI") { k.open.odprtij.get() == 2 }
        k.most.konecKlica()
        assertEquals(1, k.klici().size)
    }

    @Test fun `predgreta seja pade sele po dvigu - klic prevzame OpenAI`() {
        val k = Klic(zeton = GoogleZeton { "z" })
        k.gemini.predgrej("040123456")
        pocakaj("predgreta seja") { k.google.odprtij.get() == 1 }
        k.dvigni(); k.zvok()
        assertEquals(1, k.google.odprtij.get(), "dvig uporabi predgreto sejo")
        k.google.poslusalec!!.onText("""{"setupComplete":{}}""")
        k.google.poslusalec!!.onClose(1011, "izpad")
        k.cakajOpen()
        assertEquals(0, k.koncev.get())
        k.most.konecKlica()
        assertEquals(1, k.klici().size)
    }

    /** Lina se je poslovila, vticnica pa pade, preden se klic konca. */
    @Test fun `izpad po slovesu ne odpre nove poti - klic konca slovo in zapis ni brez glasu`() {
        val g = Klic(zeton = GoogleZeton { "z" })
        g.dvigni(); g.zvok()
        pocakaj("seja Gemini") { g.google.odprtij.get() == 1 }
        with(g.google.poslusalec!!) {
            onText("""{"setupComplete":{}}""")
            onText("""{"serverContent":{"outputTranscription":{"text":"Nasvidenje."}}}""")
            onText("""{"toolCall":{"functionCalls":[{"id":"1","name":"koncaj_klic"}]}}""")
            onClose(1006, "izpad")
        }
        val o = Klic()
        o.dvigni(GlasovnaPot.OPENAI); o.cakajOpen(); o.zvok(); o.openSpregovori()
        with(o.open.poslusalec!!) {
            onText("""{"type":"response.output_audio_transcript.done","transcript":"Nasvidenje."}""")
            onText("""{"type":"response.function_call_arguments.done","name":"koncaj_klic","call_id":"1","arguments":"{}"}""")
            onClose(1006, "izpad")
        }
        g.most.vKlic(ByteArray(640)); o.most.vKlic(ByteArray(640)) // okvir po izpadu ne odpre nove seje
        assertEquals(0, g.koncev.get() + o.koncev.get(), "slovo se izrece do konca")
        Thread.sleep(GeminiLiveOdjemalec.KONEC_VARNOSTNI_ROK_MS + 600)
        assertEquals(1 to 0, g.google.odprtij.get() to g.open.odprtij.get())
        assertEquals(1, o.open.odprtij.get())
        assertTrue(g.gemini.imaPotLive(), "pot je klic izpeljala: brez premora")
        for (k in listOf(g, o)) {
            assertEquals(1, k.koncev.get(), "klic se konca enkrat")
            k.most.konecKlica()
            assertEquals(1, k.klici().size); assertEquals(0, k.brezGlasu())
        }
    }

    @Test fun `po klicu s slovesom naslednji klicatelj slisi pozdrav od zacetka`() {
        val k = Klic(zeton = GoogleZeton { "z" })
        fun seja(n: Int): WsPoslusalec { pocakaj("seja $n") { k.google.odprtij.get() == n }; return k.google.poslusalec!!.apply { onText("""{"setupComplete":{}}""") } }
        k.dvigni()
        val prva = seja(1)
        k.zvok()
        prva.onText("""{"toolCall":{"functionCalls":[{"id":"1","name":"koncaj_klic"}]}}""")
        k.most.konecKlica()
        k.dvigni()
        // model pozdravi, preden Android odpre zvocno pot (~2 s po dvigu)
        val zvok = Base64.getEncoder().encodeToString(ByteArray(4800))
        seja(2).onText("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"mimeType":"audio/pcm;rate=24000","data":"$zvok"}}]}}}""")
        k.okvirji.clear(); k.zvok()
        assertTrue(k.okvirji.isNotEmpty(), "zacetek pozdrava pove, da govori umetna inteligenca")
        k.most.konecKlica()
    }

    @Test fun `zvonjenje drugega klica ne prekine klica, ki ga je prevzel OpenAI`() {
        val k = Klic()
        k.dvigni(); k.cakajOpen(); k.zvok(); k.openSpregovori()
        k.gemini.predgrej("040999888")
        Thread.sleep(300)
        assertEquals(0, k.koncev.get())
        k.okvirji.clear(); k.openSpregovori()
        assertTrue(k.okvirji.isNotEmpty(), "pogovor tece naprej")
        k.most.konecKlica()
        assertEquals(1, k.klici().size)
    }

    @Test fun `Google z zetonom odlasa - 5 s po dvigu klic prevzame OpenAI`() {
        val spusti = CountDownLatch(1)
        val k = Klic(zeton = GoogleZeton { spusti.await(20, TimeUnit.SECONDS); "z" })
        k.dvigni(); k.zvok()
        Thread.sleep(5200)
        k.most.vKlic(ByteArray(640))
        k.cakajOpen()
        spusti.countDown()
        Thread.sleep(200)
        k.openSpregovori()
        assertTrue(k.okvirji.isNotEmpty(), "zapoznel zeton klica ne vzame nazaj")
        assertEquals(0, k.koncev.get())
        k.most.konecKlica()
        assertEquals(1, k.klici().size)
    }

    private val kljucGemini = "AIza" + "a".repeat(35)

    /** Prijavni streznik Google, ki odgovori sele, ko preizkus rece ([spusti]); prvi klic je caka, naslednji dobijo isti odgovor. */
    private inner class PocasenGoogle(private val odgovor: String? = "z") : GoogleZeton {
        private val spusceno = CountDownLatch(1)
        val vprasan = AtomicInteger()
        override fun zeton(): String? { vprasan.incrementAndGet(); spusceno.await(10, TimeUnit.SECONDS); return odgovor }
        fun spusti() = spusceno.countDown()
    }

    /** Drugi pregled preklopa (D6): rok 5 s je klic, ki bi po 6,5 s uspel, odlozil. */
    @Test fun `Google z zetonom odlasa, druge poti ni - klic ga pocaka`() {
        val g = PocasenGoogle()
        val k = Klic(zeton = g, kljucOpenAi = null, rokOdzivaMs = 300L)
        val napake = CopyOnWriteArrayList<String>(); k.gemini.naNapako = { napake += it }
        k.dvigni(); k.zvok()
        val od = System.currentTimeMillis()
        k.zvokDokler("dvakratni rok") { System.currentTimeMillis() - od > 700 }
        assertEquals(0, k.koncev.get(), "klicatelj caka, Lina ga ne odlozi")
        assertEquals(1, k.dnevnik.seznam().count { "ni bila vzpostavljena" in it.povzetek }, "zamuda se zapise enkrat, ne ob vsakem okvirju zvoka")
        g.spusti()
        k.zvokDokler("seja Gemini") { k.google.odprtij.get() == 1 }
        k.geminiSpregovori()
        assertTrue(k.okvirji.isNotEmpty(), "klicatelj slisi Lino")
        k.google.poslusalec!!.onText("""{"serverContent":{"turnComplete":true}}""") // med pozdravom zvok klicatelja ne gre modelu
        k.zvokDokler("zvok klicatelja gre modelu") { k.google.poslano.any { "audio/pcm;rate=16000" in it } }
        assertEquals(emptyList(), napake)
        k.most.konecKlica()
        assertEquals(0, k.koncev.get()); assertEquals(1, k.klici().size); assertEquals(0, k.brezGlasu()); assertEquals(1, k.google.odprtij.get())
    }

    @Test fun `Google po odlasanju zetona ne da ali pa model po njem molci - klic brez druge poti se prekine enkrat`() {
        for (odgovor in listOf(null, "z")) {
            val g = PocasenGoogle(odgovor)
            val k = Klic(zeton = g, kljucOpenAi = null, rokOdzivaMs = 300L)
            val napake = CopyOnWriteArrayList<String>(); k.gemini.naNapako = { napake += it }
            k.dvigni(); k.zvok()
            val od = System.currentTimeMillis()
            k.zvokDokler("dvakratni rok") { System.currentTimeMillis() - od > 700 }
            assertEquals(0, k.koncev.get())
            g.spusti()
            k.zvokDokler("klic se prekine") { k.koncev.get() == 1 }
            repeat(3) { k.most.vKlic(ByteArray(640)) }
            Thread.sleep(100)
            assertEquals(1, k.koncev.get()); assertEquals(1, k.brezGlasu()); assertEquals(1, k.klici().size)
            assertEquals(listOf(if (odgovor == null) "Ni na voljo nobena pot" else "Model se ni odzval v 5 s"), napake.toList())
        }
    }

    @Test fun `Google odlasa ali molci, kljuc Gemini pa dela - klic gre po roku na kljuc`() {
        for (odlasa in listOf(true, false)) {
            val g = PocasenGoogle().also { if (!odlasa) it.spusti() }
            val k = Klic(zeton = g, kljucGemini = kljucGemini, rokOdzivaMs = 300L, branjeKljucaMs = 150L)
            k.dvigni(); k.zvok()
            if (!odlasa) pocakaj("seja Vertex, ki molci") { k.google.odprtij.get() == 1 }
            k.zvokDokler("pot s kljucem") { "generativelanguage" in k.google.naslovi.lastOrNull().orEmpty() }
            k.geminiSpregovori()
            assertTrue(k.okvirji.isNotEmpty(), "odlasa $odlasa")
            val odprtih = k.google.odprtij.get()
            g.spusti(); Thread.sleep(150)
            assertEquals(odprtih, k.google.odprtij.get(), "zapoznel zeton klica ne vzame nazaj")
            val sistem = k.dnevnik.seznam().map { it.povzetek }
            assertEquals(1, sistem.count { "ni bila vzpostavljena" in it }, "druga pot dobi svoj rok: okvirji zvoka je ne zacenjajo znova")
            assertEquals(0, sistem.count { it.startsWith("Zaprto") }, "povezava, ki jo zapre Lina, ni izpad")
            assertEquals(0, k.open.odprtij.get(), "OpenAI je na vrsti za potmi Gemini")
            // pocasen Google ni odpoved poti; model, ki po povezavi molci, je
            assertEquals(if (odlasa) PotLive.VERTEX else PotLive.API_KLJUC, k.izbira.izberi())
            k.most.konecKlica()
            assertEquals(0, k.koncev.get()); assertEquals(1, k.klici().size); assertEquals(0, k.brezGlasu())
        }
    }

    /** Kar se zgodi natanko med iskanjem druge poti, ki je ni (tretji pregled preklopa). */
    @Test fun `model se odzove ali zazvoni drug klic med iskanjem druge poti - Lina klica ne odlozi`() {
        for (zadrzan in listOf(false, true)) {
            val k = Klic(zeton = GoogleZeton { "z" }, kljucOpenAi = null, rokOdzivaMs = 200L)
            var iskanj = 0
            k.medIskanjem = { iskanj++; if (zadrzan) k.most.zadrzi() else k.google.poslusalec!!.onText("""{"setupComplete":{}}""") }
            k.dvigni(); k.zvok()
            pocakaj("seja Gemini") { k.google.odprtij.get() == 1 }
            Thread.sleep(300)
            k.most.vKlic(ByteArray(640))
            assertEquals(1, iskanj)
            assertEquals(0, k.koncev.get(), "zadrzan: $zadrzan")
            if (zadrzan) {
                assertTrue(k.most.nadaljuj { k.okvirji += it }, "klic po cakanju tece naprej")
                k.most.vKlic(ByteArray(640))
                pocakaj("nova seja") { k.google.odprtij.get() == 2 }
            }
            k.geminiSpregovori()
            assertTrue(k.okvirji.isNotEmpty(), "klicatelj slisi Lino, zadrzan: $zadrzan")
            k.most.konecKlica()
            assertEquals(0, k.koncev.get()); assertEquals(1, k.klici().size); assertEquals(0, k.brezGlasu())
        }
    }

    @Test fun `povezava, ki se odpre med cakanjem klicatelja, ima po nadaljevanju navaden rok`() {
        val g = PocasenGoogle()
        val k = Klic(zeton = g, rokOdzivaMs = 500L)
        k.dvigni(); k.zvok()
        k.most.zadrzi()
        Thread.sleep(1_500)
        g.spusti()
        pocakaj("seja med cakanjem") { k.google.odprtij.get() == 1 }
        Thread.sleep(700)
        assertTrue(k.most.nadaljuj { k.okvirji += it })
        val od = System.currentTimeMillis()
        k.most.vKlic(ByteArray(640))
        assertEquals(0, k.open.odprtij.get(), "cakanje klicatelja ne steje v rok modela")
        k.zvokDokler("OpenAI") { k.open.odprtij.get() == 1 }
        assertTrue(System.currentTimeMillis() - od < 1_400, "klicatelj ne caka dlje od roka: ${System.currentTimeMillis() - od} ms")
        k.most.konecKlica()
    }

    /** Seja pade, medtem ko klicatelj caka; ob nadaljevanju jo odpre prvi okvir zvoka, prijavni streznik Google pa odlasa. */
    @Test fun `prvi okvir po cakanju ne obtici za pocasnim Googlom - po roku klic prevzame OpenAI`() {
        val spusti = CountDownLatch(1); val zahtev = AtomicInteger()
        val k = Klic(zeton = GoogleZeton { if (zahtev.incrementAndGet() > 1) spusti.await(10, TimeUnit.SECONDS); "z" }, rokOdzivaMs = 300L)
        k.dvigni(); k.zvok()
        pocakaj("seja Gemini") { k.google.odprtij.get() == 1 }
        k.geminiSpregovori()
        k.most.zadrzi()
        k.google.poslusalec!!.onClose(1011, "izpad")
        assertTrue(k.most.nadaljuj { k.okvirji += it })
        val od = System.currentTimeMillis()
        k.zvokDokler("OpenAI") { k.open.odprtij.get() == 1 }
        assertTrue(System.currentTimeMillis() - od < 4_000, "zvocna nit ne caka na Google: ${System.currentTimeMillis() - od} ms")
        spusti.countDown()
        k.most.konecKlica()
        assertEquals(0, k.koncev.get()); assertEquals(1, k.klici().size)
    }

    @Test fun `obe poti Gemini molcita - brez izmenjevanja, klic prevzame OpenAI`() {
        val k = Klic(zeton = GoogleZeton { "z" }, kljucGemini = kljucGemini, rokOdzivaMs = 300L)
        k.dvigni(); k.zvok()
        k.zvokDokler("OpenAI") { k.open.odprtij.get() == 1 }
        assertEquals(listOf(true, false), k.google.naslovi.map { "aiplatform" in it }, "vsaka pot enkrat")
        k.most.konecKlica()
        assertEquals(0, k.koncev.get()); assertEquals(1, k.klici().size)
    }

    /** Kljuc Gemini je zavrnjen, Google pa je medtem odgovoril: klic, ki bi uspel, se ne sme prekiniti. */
    @Test fun `Google odlasa, kljuc Gemini je zavrnjen - klic resi zeton, ki pride pozneje`() {
        val g = PocasenGoogle()
        val k = Klic(zeton = g, kljucOpenAi = null, kljucGemini = kljucGemini, rokOdzivaMs = 300L)
        k.dvigni(); k.zvok()
        k.zvokDokler("pot s kljucem") { k.google.odprtij.get() == 1 }
        val kljuc = k.google.poslusalec!!
        Thread({ kljuc.onClose(1008, "API key not valid") }, "okhttp").start()
        pocakaj("znova prijava Google") { g.vprasan.get() == 2 }
        val od = System.currentTimeMillis()
        k.zvokDokler("dvakratni rok") { System.currentTimeMillis() - od > 700 }
        assertEquals(0, k.koncev.get())
        g.spusti()
        k.zvokDokler("seja Vertex") { "aiplatform" in k.google.naslovi.last() }
        k.geminiSpregovori()
        assertTrue(k.okvirji.isNotEmpty())
        k.most.konecKlica()
        assertEquals(0, k.koncev.get()); assertEquals(1, k.klici().size)
    }

    @Test fun `rok klica se ob novi povezavi ali drugi poti ne zacne znova`() {
        val f = Fabrika()
        val koncev = AtomicInteger()
        val g = GeminiLiveOdjemalec(
            apiKljuc = shramba("AIza" + "a".repeat(35)), googleZeton = GoogleZeton { "z" }, projekt = { "p" }, dnevnik = DnevnikKlicev(PomnilniskaShramba()),
            wsFabrika = f, najdaljsiKlicMs = 900L,
        )
        g.naKonecPogovora = { koncev.incrementAndGet() }
        g.pripraviKlic(); pocakaj("prva povezava") { f.odprtij.get() == 1 }
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        val zacetek = System.currentTimeMillis()
        g.nastaviIzhod { }
        Thread.sleep(600)
        f.poslusalec!!.onClose(1011, "izpad")
        assertEquals(2, f.odprtij.get(), "druga pot Gemini")
        f.poslusalec!!.onText("""{"setupComplete":{}}""")
        g.vKlic(ByteArray(640)); assertEquals(0, koncev.get())
        Thread.sleep(400); g.vKlic(ByteArray(640))
        assertEquals(1, koncev.get(), "rok tece od zacetka pogovora")

        // predaja nosi isti zacetek, OpenAI ga uposteva
        var predaja: PredajaKlica? = null
        val brez = GeminiLiveOdjemalec(
            apiKljuc = shramba(null), googleZeton = GoogleZeton { Thread.sleep(300); null }, projekt = { "p" }, dnevnik = DnevnikKlicev(PomnilniskaShramba()),
            izbiraPoti = IzbiraPotiLive(naVoljo = { true }), wsFabrika = Fabrika(),
        )
        brez.naBrezModela = { predaja = it; true }
        brez.pripraviKlic(); brez.nastaviIzhod { }
        val odprt = System.currentTimeMillis()
        pocakaj("predaja") { predaja != null }
        assertTrue(predaja!!.klicOd in zacetek..odprt, "${predaja!!.klicOd}")
        val open = Fabrika(); val prekinjen = AtomicInteger()
        val o = OpenAiRealtimeOdjemalec(kljuc = shramba("sk-test-izmisljen-0123456789"), dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = open)
        o.naKonecPogovora = { prekinjen.incrementAndGet() }
        o.pripraviKlic(PredajaKlica(SejaKlica(1L, "040123456"), samoPozdrav = false, klicOd = System.currentTimeMillis() - 600_001L))
        pocakaj("seja") { open.poslano.isNotEmpty() }
        o.vKlic(ByteArray(640))
        assertEquals(1, prekinjen.get())
    }

    @Test fun `OpenAI predaja po neuspehu nosi sejo svojega klica, tudi ce se medtem zacne nov`() {
        val f = Fabrika()
        val predaje = CopyOnWriteArrayList<PredajaKlica>()
        val o = OpenAiRealtimeOdjemalec(kljuc = shramba("sk-test-izmisljen-0123456789"), dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = f)
        o.naBrezModela = { predaje += it!!; false }
        val nov = AtomicInteger()
        o.naNapako = { if (nov.getAndIncrement() == 0) { o.stevilkaNaslednjegaKlica = "040222222"; o.pripraviKlic() } }
        o.stevilkaNaslednjegaKlica = "040111111"; o.pripraviKlic()
        pocakaj("povezava") { f.poslusalec != null }
        f.poslusalec!!.onClose(1011, "izpad")
        assertEquals("040111111", predaje.first().seja!!.stevilka)
        o.konecKlica()
    }

    @Test fun `OpenAI klic, ki je ostal odprt, zapise, preden zacne novega`() {
        val dnevnik = DnevnikKlicev(PomnilniskaShramba())
        val o = OpenAiRealtimeOdjemalec(kljuc = shramba("sk-test-izmisljen-0123456789"), dnevnik = dnevnik, wsFabrika = Fabrika())
        for (st in listOf("040111111", "040222222")) { o.stevilkaNaslednjegaKlica = st; o.pripraviKlic() }
        o.konecKlica()
        assertEquals(setOf("040111111", "040222222"), dnevnik.seznamPoDatumu().map { it.stevilka }.toSet())
    }

    /** Pozdrav s telefona (1 s = 50 okvirjev), ki tece, ko prijava Google odpove. */
    private inner class MedPozdravom(
        kljucOpenAi: String? = "sk-test-izmisljen-0123456789", zetonPoCakanju: String? = null, prekini: Boolean = false, zadrzi: Boolean = false,
        rokOdzivaMs: Long = 5_000L, spustiZeton: Boolean = true,
    ) {
        private val vZetonu = CountDownLatch(1); private val spusti = CountDownLatch(1)
        val k = Klic(
            zeton = GoogleZeton { vZetonu.countDown(); spusti.await(3, TimeUnit.SECONDS); zetonPoCakanju }, kljucOpenAi = kljucOpenAi,
            pozdrav = PozdravPredpomnilnik(object : si.safeer.lina.samostojna.SintetizatorPozdrava {
                override fun sintetiziraj(besedilo: String): ByteArray? = ByteArray(32_000) { 1 }
            }, zazeni = { it.run() }), rokOdzivaMs = rokOdzivaMs,
        )
        init {
            k.gemini.pripraviLokalniPozdrav("040123456")
            k.dvigni()
            assertTrue(vZetonu.await(3, TimeUnit.SECONDS))
            k.zvok()
            pocakaj("pozdrav tece") { k.okvirji.isNotEmpty() }
            if (prekini) k.most.konecKlica()
            if (zadrzi) k.most.zadrzi()
            if (spustiZeton) spusti.countDown()
        }
        fun googleOdgovori() = spusti.countDown()
        fun okvirjevPozdrava() = k.okvirji.count { o -> o.all { it == 1.toByte() } }
    }

    @Test fun `prijava odpove med pozdravom - klicatelj slisi cel pozdrav, OpenAI nato poslusa`() {
        val m = MedPozdravom(); val k = m.k
        k.cakajOpen()
        assertEquals(50, m.okvirjevPozdrava(), "razkritje umetne inteligence je izreceno do konca")
        assertTrue("ze slisal pozdrav" in k.open.poslano.first { "session.update" in it }, "navodilo novemu modelu")
        // klicatelj odgovarja, seja pa se ni sprejeta: prve besede (ime) se ne izgubijo
        repeat(3) { k.most.vKlic(ByteArray(640) { 5 }) }
        assertEquals(0, k.open.poslano.count { "input_audio_buffer.append" in it })
        k.open.poslusalec!!.onText("""{"type":"session.updated"}""")
        k.most.vKlic(ByteArray(640) { 5 })
        assertEquals(4, k.open.poslano.count { "input_audio_buffer.append" in it })
        assertEquals(emptyList(), k.narocila(), "na vrsti je klicatelj: Lina mu ne skoci v besedo")
        assertEquals(0, k.open.poslano.count { "response.create" in it })
        k.open.poslusalec!!.onText("""{"type":"conversation.item.input_audio_transcription.completed","transcript":"Tukaj Ana."}""")
        k.most.konecKlica()
        val zapis = k.klici().single()
        assertTrue("umetna inteligenca" in zapis.linaDobesedno && zapis.sporociloDobesedno == "Tukaj Ana.", "$zapis")
        assertEquals(0, k.koncev.get())
    }

    @Test fun `izpad po pozdravu s telefona, ko je klicatelj ze govoril - nova pot nadaljuje pogovor`() {
        val m = MedPozdravom(zetonPoCakanju = "z"); val k = m.k
        pocakaj("seja Gemini") { k.google.odprtij.get() == 1 }
        with(k.google.poslusalec!!) {
            onText("""{"setupComplete":{}}""")
            Thread.sleep(1_100) // cel pozdrav
            onText("""{"serverContent":{"inputTranscription":{"text":"Tukaj Ana."}}}""")
            onClose(1011, "izpad")
        }
        k.cakajOpen()
        k.open.poslusalec!!.onText("""{"type":"session.updated"}""")
        assertTrue(OPRAVICILO_PREKINITVE in k.narocila().single(), "klicatelj caka na odgovor, zato Lina ne molci")
        k.most.konecKlica()
        assertEquals(1, k.klici().size)
    }

    @Test fun `med cakanjem na konec pozdrava zvok klicatelja ne isce nove poti`() {
        val m = MedPozdravom(); val k = m.k
        Thread.sleep(200)
        val prej = k.iskanj.get()
        repeat(5) { k.most.vKlic(ByteArray(640)) }
        Thread.sleep(100)
        assertEquals(0, k.open.odprtij.get(), "pozdrav se tece")
        assertEquals(prej, k.iskanj.get())
        k.cakajOpen()
        k.most.konecKlica()
    }

    @Test fun `pozdrav koncanega klica ne tece v naslednjega`() {
        val m = MedPozdravom(zetonPoCakanju = "z"); val k = m.k
        k.most.konecKlica(); k.dvigni(); k.okvirji.clear(); k.zvok()
        Thread.sleep(1_300)
        assertEquals(50, m.okvirjevPozdrava(), "naslednji klicatelj slisi en pozdrav")
        k.most.konecKlica()
    }

    @Test fun `klicatelj odlozi med pozdravom, ko model molci - ni opozorila, da Lina nima glasu`() {
        val m = MedPozdravom(kljucOpenAi = null, rokOdzivaMs = 300L, spustiZeton = false); val k = m.k
        val napake = CopyOnWriteArrayList<String>()
        k.gemini.naNapako = { napake += it }
        Thread.sleep(400)
        k.most.vKlic(ByteArray(640)) // rok modela je potekel, pozdrav se tece
        k.most.konecKlica(); m.googleOdgovori()
        Thread.sleep(1_400)
        assertEquals(emptyList(), napake.toList())
        assertEquals(0, k.koncev.get()); assertEquals(1, k.klici().size)
    }

    /** Med pozdravom zazvoni drug klic: klicatelj, ki caka, ne sme ostati brez razkritja, da govori z umetno inteligenco. */
    @Test fun `klic, zadrzan med pozdravom, po odpovedi prijave ob nadaljevanju dobi cel pozdrav pri OpenAI`() {
        for (prejZadrzan in listOf(true, false)) {
            val m = MedPozdravom(zadrzi = prejZadrzan); val k = m.k
            if (!prejZadrzan) { Thread.sleep(200); k.most.zadrzi() }
            Thread.sleep(1_800)
            assertEquals(0, k.open.odprtij.get(), "klicatelj caka: nova pot se se ne odpre")
            assertEquals(0, k.koncev.get(), "klicatelj caka: Lina ga ne odlozi")
            // drugi klic, zaradi katerega prvi caka, zvoni do Lininega prevzema
            k.gemini.predgrej("040999888")
            k.okvirji.clear()
            if (!k.most.nadaljuj { k.okvirji += it }) k.zvok() // kot LokalniPrehod
            assertEquals(0, m.okvirjevPozdrava(), "ostanek odrezanega pozdrava ne gre pred novega")
            k.most.vKlic(ByteArray(640))
            k.cakajOpen()
            k.openSpregovori()
            assertTrue(k.okvirji.isNotEmpty())
            assertTrue("Lina se predstavi." in k.narocila().single(), "zadrzan pred odpovedjo: $prejZadrzan")
            k.most.konecKlica()
            assertEquals(0, k.koncev.get()); assertEquals(0, k.brezGlasu())
            assertEquals(listOf("040123456"), k.klici().map { it.stevilka }, "en klic = en zapis")
        }
    }

    @Test fun `seja pade sredi pozdrava, medtem ko klicatelj caka - ostanek starega pozdrava ne gre pred novega`() {
        val m = MedPozdravom(zetonPoCakanju = "z"); val k = m.k
        pocakaj("seja Gemini") { k.google.odprtij.get() == 1 }
        k.most.zadrzi()
        k.google.poslusalec!!.onClose(1011, "izpad")
        k.okvirji.clear()
        assertTrue(k.most.nadaljuj { k.okvirji += it })
        Thread.sleep(1_100)
        assertEquals(0, m.okvirjevPozdrava(), "klicatelj bi slisal konec pozdrava in nato cel pozdrav")
        k.most.konecKlica()
        assertEquals(1, k.klici().size)
    }

    @Test fun `zadrzan klic brez druge poti se ob nadaljevanju prekine enkrat in ima en zapis`() {
        val m = MedPozdravom(kljucOpenAi = null, zadrzi = true); val k = m.k
        Thread.sleep(1_300)
        assertEquals(0, k.koncev.get())
        assertTrue(k.most.nadaljuj { k.okvirji += it })
        k.zvokDokler("klic se prekine") { k.koncev.get() == 1 }
        repeat(3) { k.most.vKlic(ByteArray(640)) }
        assertEquals(1, k.koncev.get()); assertEquals(1, k.klici().size); assertEquals(1, k.brezGlasu())
    }

    /** Rok modela potece med pozdravom, Google pa odgovori, se preden je pozdrav izrecen: klic ostane pri Gemini. */
    @Test fun `model se odzove med pozdravom, cetudi po roku - klic ostane pri njem`() {
        for (vPovezavi in listOf(false, true)) {
            val m = MedPozdravom(zetonPoCakanju = "z", rokOdzivaMs = 300L, spustiZeton = false); val k = m.k
            Thread.sleep(400)
            k.most.vKlic(ByteArray(640)) // rok je potekel
            Thread.sleep(if (vPovezavi) 450 else 200)
            m.googleOdgovori()
            pocakaj("seja Gemini") { k.google.odprtij.get() == 1 }
            if (!vPovezavi) k.google.poslusalec!!.onText("""{"setupComplete":{}}""")
            Thread.sleep(if (vPovezavi) 500 else 900)
            assertEquals(0, k.open.odprtij.get(), "v povezavi: $vPovezavi")
            if (vPovezavi) continue
            k.zvokDokler("klicatelj govori Gemini") { k.google.poslano.any { "audio/pcm;rate=16000" in it } }
            k.most.konecKlica()
            assertEquals(0, k.koncev.get()); assertEquals(1, k.klici().size)
        }
    }

    @Test fun `brez druge poti se klic prekine tudi, ko prijava odpove med pozdravom`() {
        val m = MedPozdravom(kljucOpenAi = null)
        pocakaj("klic se prekine") { m.k.koncev.get() == 1 }
        repeat(3) { m.k.most.vKlic(ByteArray(640)) }
        Thread.sleep(100)
        assertEquals(1, m.k.koncev.get()); assertEquals(1, m.k.brezGlasu()); assertEquals(1, m.k.klici().size)
    }

    @Test fun `klicatelj odlozi med pozdravom - ni nove poti, ni opozorila, je en zapis`() {
        val m = MedPozdravom(prekini = true)
        Thread.sleep(1_800)
        assertEquals(0, m.k.open.odprtij.get()); assertEquals(0, m.k.brezGlasu()); assertEquals(0, m.k.koncev.get())
        assertEquals(1, m.k.klici().size)
    }

    @Test fun `prijava uspe sele med pozdravom - pozdrava ne odreze`() {
        val m = MedPozdravom(zetonPoCakanju = "z")
        pocakaj("seja Gemini odprta") { m.k.google.odprtij.get() == 1 }
        Thread.sleep(1_500)
        assertEquals(50, m.okvirjevPozdrava())
        m.k.most.konecKlica()
    }

    @Test fun `po prevzetem pozdravu Lina klicatelja caka, na njegov stavek pa mora odgovoriti`() {
        val open = Fabrika()
        val o = OpenAiRealtimeOdjemalec(kljuc = shramba("sk-test-izmisljen-0123456789"), dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = open, rokPozdravaMs = 200L)
        val koncev = AtomicInteger()
        o.naKonecPogovora = { koncev.incrementAndGet() }
        val seja = SejaKlica(System.currentTimeMillis(), "040123456").apply { dodajIzhod("Pozdravljeni, tukaj Lina.") }
        o.pripraviKlic(PredajaKlica(seja, samoPozdrav = true, klicOd = System.currentTimeMillis()))
        pocakaj("seja") { open.poslano.isNotEmpty() }
        o.nastaviIzhod { }
        open.poslusalec!!.onText("""{"type":"session.updated"}""")
        Thread.sleep(300); o.vKlic(ByteArray(640))
        assertEquals(0, koncev.get(), "klicatelj molci: Lina caka")
        open.poslusalec!!.onText("""{"type":"conversation.item.input_audio_transcription.completed","transcript":"Halo?"}""")
        o.vKlic(ByteArray(640))
        assertEquals(0, koncev.get())
        Thread.sleep(300); o.vKlic(ByteArray(640))
        assertEquals(1, koncev.get(), "model na stavek ne odgovori: klicatelj ne ostane v tisini")
    }

    @Test fun `klicateljevih besed pred sprejeto sejo je najvec za 5 s`() {
        val open = Fabrika()
        val o = OpenAiRealtimeOdjemalec(kljuc = shramba("sk-test-izmisljen-0123456789"), dnevnik = DnevnikKlicev(PomnilniskaShramba()), wsFabrika = open)
        val seja = SejaKlica(System.currentTimeMillis(), "040123456").apply { dodajIzhod("Pozdravljeni, tukaj Lina.") }
        o.pripraviKlic(PredajaKlica(seja, samoPozdrav = true, klicOd = System.currentTimeMillis()))
        pocakaj("seja") { open.poslano.isNotEmpty() }
        o.nastaviIzhod { }
        repeat(300) { o.vKlic(ByteArray(640)) }
        open.poslusalec!!.onText("""{"type":"session.updated"}""")
        assertEquals(250, open.poslano.count { "input_audio_buffer.append" in it })
        o.konecKlica()
    }

    @Test fun `ce model po dvigu molci 5 s, klic prevzame OpenAI`() {
        val k = Klic(zeton = GoogleZeton { "z" })
        k.dvigni()
        k.zvok()
        pocakaj("seja Gemini odprta") { k.google.odprtij.get() == 1 }
        Thread.sleep(5200) // setupComplete ne pride
        repeat(3) { k.most.vKlic(ByteArray(640)) }
        k.cakajOpen()
        assertEquals(0, k.koncev.get())
        k.most.konecKlica()
        assertEquals(1, k.klici().size)
    }

    @Test fun `izpad sredi pogovora - nova pot ve, kaj je bilo povedano, klic ima en zapis`() {
        val k = Klic(zeton = GoogleZeton { "z" })
        k.dvigni()
        k.zvok()
        pocakaj("seja Gemini odprta") { k.google.odprtij.get() == 1 }
        val p = k.google.poslusalec!!
        p.onText("""{"setupComplete":{}}""")
        p.onText("""{"serverContent":{"outputTranscription":{"text":"Pozdravljeni, tukaj Lina."},"turnComplete":true}}""")
        p.onText("""{"serverContent":{"inputTranscription":{"text":"Poklicite me glede \"nove\" strehe."}}}""")
        p.onClose(1011, "izpad")
        k.cakajOpen()
        k.open.poslusalec!!.onText("""{"type":"session.updated"}""")
        val narocilo = kotlinx.serialization.json.Json.parseToJsonElement(k.narocila().single()).toString()
        for (del in listOf("Pozdravljeni, tukaj Lina.", "Poklicite me glede", "umetna inteligenca", "ne sprasuj")) assertTrue(del in narocilo, "$del: $narocilo")
        assertFalse("Lina se predstavi." in narocilo)
        k.open.poslusalec!!.onText("""{"type":"conversation.item.input_audio_transcription.completed","transcript":"Hvala, to je vse."}""")
        k.most.konecKlica()
        val zapis = k.klici().single()
        assertTrue("nove" in zapis.sporociloDobesedno && "to je vse" in zapis.sporociloDobesedno, "$zapis")
        assertEquals(0, k.koncev.get())
    }

    @Test fun `izpad sredi pogovora brez druge poti - zapis pove, da je Lina ostala brez glasu, in ohrani klicateljeve besede`() {
        val k = Klic(zeton = GoogleZeton { "z" }, kljucOpenAi = null)
        k.dvigni()
        k.zvok()
        pocakaj("seja Gemini odprta") { k.google.odprtij.get() == 1 }
        val p = k.google.poslusalec!!
        p.onText("""{"setupComplete":{}}""")
        p.onText("""{"serverContent":{"inputTranscription":{"text":"Pokličite me."}}}""")
        p.onClose(1011, "izpad")
        pocakaj("klic se prekine") { k.koncev.get() == 1 }
        val zapis = k.klici().single()
        assertEquals(RazlogBrezSporocila.BREZ_GLASU, zapis.brezSporocilaRazlog)
        assertEquals("Pokličite me.", zapis.sporociloDobesedno)
    }

    @Test fun `rok klica ni izguba glasu`() {
        val dnevnik = DnevnikKlicev(PomnilniskaShramba())
        val open = Fabrika()
        val o = OpenAiRealtimeOdjemalec(kljuc = shramba("sk-test-izmisljen-0123456789"), dnevnik = dnevnik, wsFabrika = open, najdaljsiKlicMs = 50L)
        val koncev = AtomicInteger()
        o.naKonecPogovora = { koncev.incrementAndGet() }
        o.naBrezModela = { false }
        o.stevilkaNaslednjegaKlica = "040123456"
        o.pripraviKlic()
        pocakaj("seja") { open.poslano.isNotEmpty() }
        o.nastaviIzhod { }
        open.poslusalec!!.onText("""{"type":"session.updated"}""")
        Thread.sleep(80); o.vKlic(ByteArray(640))
        assertEquals(1, koncev.get())
        assertEquals(listOf(RazlogBrezSporocila.BREZ_ZVOKA), dnevnik.seznamPoDatumu().filter { it.stevilka != "Sistem" }.map { it.brezSporocilaRazlog })
    }

    @Test fun `poln disk ne ustavi predaje klica in ne podre niti vticnice`() {
        val poln = DnevnikKlicev(object : si.safeer.lina.samostojna.Shramba {
            override fun preberi(): String? = null
            override fun shrani(vsebina: String) = throw java.io.IOException("poln disk")
        })
        val k = Klic(zeton = GoogleZeton { "z" }, dnevnik = poln)
        k.dvigni()
        k.zvok()
        pocakaj("seja Gemini odprta") { k.google.odprtij.get() == 1 }
        k.google.poslusalec!!.onError(java.io.IOException("izpad"))
        k.cakajOpen()
        k.openSpregovori()
        assertTrue(k.okvirji.isNotEmpty())
        k.most.konecKlica()
        assertEquals(0, k.koncev.get())
    }

    @Test fun `klic prek OpenAI ima v zapisu ime iz imenika, enkratna napaka shrambe ga ne izgubi`() {
        var napak = 1
        val shramba = object : si.safeer.lina.samostojna.Shramba {
            private val prava = PomnilniskaShramba()
            override fun preberi(): String? = prava.preberi()
            override fun shrani(vsebina: String) { if (napak-- > 0) throw java.io.IOException("enkrat"); prava.shrani(vsebina) }
        }
        val dnevnik = DnevnikKlicev(shramba)
        val o = OpenAiRealtimeOdjemalec(kljuc = shramba(null), dnevnik = dnevnik, wsFabrika = Fabrika(), imeIzImenika = { "Ana Novak" })
        o.pripraviKlic(PredajaKlica(SejaKlica(1L, "040123456"), samoPozdrav = false, klicOd = 1L))
        o.konecKlica()
        pocakaj("zapis") { dnevnik.seznamPoDatumu().any { it.stevilka == "040123456" } }
        assertEquals("Ana Novak", dnevnik.seznamPoDatumu().single { it.stevilka == "040123456" }.imeImenik)
    }
}
