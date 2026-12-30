package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.ZapisKlica
import si.safeer.lina.samostojna.jeKlicZapis
import si.safeer.lina.samostojna.prehod.ZvocniMost
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Zvoni drug klic: telefon zapre zvocno pot Lininega klica, klic pa tece. Pogovor z modelom pocaka in se nadaljuje brez novega pozdrava in
 * brez drugega zapisa. Ista zgodba za obe glasovni poti; vticnice so lazne.
 */
class ZadrzanKlicTest {
    private class Vticnica(val poslusalec: WsPoslusalec) : WsPovezava {
        val poslano = CopyOnWriteArrayList<String>()
        @Volatile var zaprta = false
        override fun posiljiBesedilo(besedilo: String) { poslano += besedilo }
        override fun zapri(koda: Int, razlog: String) { zaprta = true }
    }

    private class Fabrika : WsFabrika {
        val odprte = CopyOnWriteArrayList<Vticnica>()
        override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava = Vticnica(poslusalec).also { odprte += it }
        fun cakaj(n: Int): Vticnica {
            val rok = System.currentTimeMillis() + 5000
            while (odprte.size < n && System.currentTimeMillis() < rok) Thread.sleep(5)
            return odprte[n - 1]
        }
    }

    private fun kljuc(k: String) = object : ShranjevalnikKljuca {
        override fun shrani(kljuc: KljucGemini) {}
        override fun preberi() = KljucGemini(k)
        override fun izbrisi() {}
    }

    private abstract inner class Pot(val ime: String) {
        val f = Fabrika()
        val dnevnik = DnevnikKlicev(PomnilniskaShramba())
        val prekinitev = AtomicInteger()
        abstract val most: ZvocniMost
        abstract fun pripravi()
        abstract fun sejaSprejeta(v: Vticnica)
        abstract fun lina(v: Vticnica, besedilo: String)
        abstract fun klicatelj(v: Vticnica, besedilo: String)
        abstract fun pozdravov(v: Vticnica): Int
        abstract fun potDeluje(): Boolean
        /** Zapisi klicev, brez sistemskih (»Zaprto (koda 1001)«). */
        fun klici() = dnevnik.seznam().filter(::jeKlicZapis)
        fun zvokovKlicatelja(v: Vticnica) = v.poslano.count { "audio/pcm;rate=16000" in it || "input_audio_buffer.append" in it }

        /** Klic A do konca pozdrava, z odprto zvocno potjo [izhod]. */
        fun zacni(izhod: (ByteArray) -> Unit = {}): Vticnica {
            pripravi()
            val v = f.cakaj(1)
            v.poslusalec.onOpen(v); sejaSprejeta(v)
            most.nastaviIzhod(izhod)
            lina(v, "Pozdravljeni, tukaj Lina.")
            klicatelj(v, "Tukaj Ana.")
            return v
        }
    }

    private fun prepis(z: ZapisKlica) = z.prepisPogovora.joinToString(" ") { it.besedilo }

    /** 40 ms zvoka modela (24 kHz) = vsaj en cel okvir za klicatelja. */
    private val pcm = Base64.getEncoder().encodeToString(ByteArray(1920) { 7 })

    private fun gemini(najdaljsiKlicMs: Long = 600_000L) = object : Pot("Gemini") {
        private val izbira = IzbiraPotiLive(naVoljo = { it == PotLive.API_KLJUC })
        override val most = GeminiLiveOdjemalec(
            apiKljuc = kljuc("AIzaTestKljucZadrzan000000000000000000000"), googleZeton = GoogleZeton { null }, projekt = { null }, dnevnik = dnevnik,
            izbiraPoti = izbira, wsFabrika = f, najdaljsiKlicMs = najdaljsiKlicMs,
        ).apply { naKonecPogovora = { prekinitev.incrementAndGet() } }
        override fun pripravi() = most.pripraviKlic()
        override fun sejaSprejeta(v: Vticnica) = v.poslusalec.onText("""{"setupComplete":{}}""")
        override fun lina(v: Vticnica, besedilo: String) {
            v.poslusalec.onText("""{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"mimeType":"audio/pcm;rate=24000","data":"$pcm"}}]},"outputTranscription":{"text":"$besedilo"}}}""")
            v.poslusalec.onText("""{"serverContent":{"turnComplete":true}}""")
        }
        override fun klicatelj(v: Vticnica, besedilo: String) = v.poslusalec.onText("""{"serverContent":{"inputTranscription":{"text":"$besedilo"}}}""")
        override fun pozdravov(v: Vticnica) = v.poslano.count { it == """{"realtimeInput":{"text":"Lina se predstavi."}}""" }
        override fun potDeluje() = izbira.izberi() == PotLive.API_KLJUC
    }

    private fun openAi(najdaljsiKlicMs: Long = 600_000L) = object : Pot("OpenAI") {
        override val most = OpenAiRealtimeOdjemalec(kljuc = kljuc("sk-test-NeKaziNikamor0123456789"), dnevnik = dnevnik, wsFabrika = f, najdaljsiKlicMs = najdaljsiKlicMs)
            .apply { naKonecPogovora = { prekinitev.incrementAndGet() } }
        override fun pripravi() = most.pripraviKlic()
        override fun sejaSprejeta(v: Vticnica) = v.poslusalec.onText("""{"type":"session.updated"}""")
        override fun lina(v: Vticnica, besedilo: String) {
            v.poslusalec.onText("""{"type":"response.output_audio.delta","delta":"$pcm"}""")
            v.poslusalec.onText("""{"type":"response.output_audio_transcript.done","transcript":"$besedilo"}""")
            v.poslusalec.onText("""{"type":"response.done"}""")
        }
        override fun klicatelj(v: Vticnica, besedilo: String) = v.poslusalec.onText("""{"type":"conversation.item.input_audio_transcription.completed","transcript":"$besedilo"}""")
        override fun pozdravov(v: Vticnica) = v.poslano.count { "conversation.item.create" in it && "Lina se predstavi." in it }
        override fun potDeluje() = most.imaPot()
    }

    private fun obePoti(najdaljsiKlicMs: Long = 600_000L, preizkus: Pot.() -> Unit) = listOf(gemini(najdaljsiKlicMs), openAi(najdaljsiKlicMs)).forEach(preizkus)

    @Test fun `pogovor pocaka in se nadaljuje z istim modelom, enim pozdravom in enim zapisom`() = obePoti {
        val prej = CopyOnWriteArrayList<ByteArray>()
        val potem = CopyOnWriteArrayList<ByteArray>()
        val v = zacni { prej += it }
        most.zadrzi()
        assertFalse(v.zaprta, "$ime: seja z modelom ostane odprta")
        assertTrue(dnevnik.seznam().isEmpty(), "$ime: klic se ni koncan, zapisa ni")
        val slisal = prej.size
        lina(v, "Kaj naj sporočim?")
        assertEquals(slisal, prej.size, "$ime: v zaprto zvocno pot ne gre nic")

        assertTrue(most.nadaljuj { potem += it }, ime)
        assertTrue(potem.isNotEmpty() && potem.all { it.size == 640 }, "$ime: kar je Lina rekla vmes, klicatelj slisi po nadaljevanju")
        val zvok = zvokovKlicatelja(v)
        most.vKlic(ByteArray(640) { 3 })
        assertEquals(zvok + 1, zvokovKlicatelja(v), "$ime: klicatelj govori istemu modelu")
        klicatelj(v, "Naj me pokliče.")
        assertEquals(1, f.odprte.size, "$ime: brez nove seje")
        assertEquals(1, pozdravov(v), "$ime: brez drugega pozdrava")

        most.konecKlica()
        val prepis = prepis(dnevnik.seznam().single())
        for (del in listOf("Tukaj Ana.", "Kaj naj sporočim?", "Naj me pokliče.")) assertTrue(del in prepis, "$ime: $del v $prepis")
        assertTrue(v.zaprta && prekinitev.get() == 0, ime)
    }

    @Test fun `zadrzan klic, ki se konca ali ga zamenja nov, se ne nadaljuje`() = obePoti {
        val v = zacni()
        most.zadrzi(); most.konecKlica()
        assertTrue(v.zaprta && dnevnik.seznam().size == 1, "$ime: konec med cakanjem zapre sejo in zapise klic")
        assertFalse(most.nadaljuj { }, ime)
        most.zadrzi()
        assertFalse(most.nadaljuj { }, "$ime: koncanega klica ni mogoce zadrzati")
        pripravi(); f.cakaj(2)
        most.zadrzi()
        pripravi(); f.cakaj(3)
        assertFalse(most.nadaljuj { }, "$ime: nov klic ne dobi pogovora prejsnjega")
        most.konecKlica()
    }

    @Test fun `ce se povezava z modelom med cakanjem prekine, klica ne prekine, pot ostane, zapis je en`() = obePoti {
        val v = zacni()
        most.zadrzi()
        v.poslusalec.onClose(1001, "seja je potekla")
        Thread.sleep(50)
        assertEquals(1, f.odprte.size, "$ime: med cakanjem brez nove povezave")
        assertEquals(0, prekinitev.get(), "$ime: klicatelj caka, Lina ga ne odlozi")
        assertTrue(potDeluje(), "$ime: poti ne kaznujemo")
        assertTrue(most.nadaljuj { }, ime)
        most.vKlic(ByteArray(640))
        val nova = f.cakaj(2)
        nova.poslusalec.onOpen(nova); sejaSprejeta(nova)
        // Gemini zacne znova s pozdravom, OpenAI ve, kaj je bilo povedano, in se znova predstavi
        assertEquals(1, pozdravov(nova) + nova.poslano.count { "Tukaj spet Lina, umetna inteligenca." in it && "Tukaj Ana." in it }, ime)
        klicatelj(nova, "Halo?")
        most.konecKlica()
        val prepis = prepis(klici().single())
        for (del in listOf("Tukaj Ana.", "Halo?")) assertTrue(del in prepis, "$ime: $del v $prepis")
        assertEquals(0, prekinitev.get(), ime)
    }

    @Test fun `seja, izgubljena med cakanjem klica, ki se nato konca, ne velja naslednjemu`() = obePoti {
        val prva = zacni()
        most.zadrzi(); prva.poslusalec.onClose(1001, "seja je potekla"); most.konecKlica()
        pripravi()
        val druga = f.cakaj(2)
        druga.poslusalec.onOpen(druga); sejaSprejeta(druga); most.nastaviIzhod { }
        lina(druga, "Pozdravljeni, tukaj Lina."); klicatelj(druga, "Tukaj Berta.")
        most.zadrzi()
        assertTrue(most.nadaljuj { }, ime)
        most.vKlic(ByteArray(640))
        Thread.sleep(50)
        assertEquals(2, f.odprte.size, "$ime: pogovor tece naprej v isti seji")
        most.konecKlica()
        assertEquals(listOf(true, true), klici().map { z -> listOf("Ana", "Berta").count { it in prepis(z) } == 1 }, ime)
    }

    @Test fun `rok klica se po izgubljeni seji ne zacne znova`() = obePoti(najdaljsiKlicMs = 1_500L) {
        val v = zacni()
        Thread.sleep(1_000)
        most.zadrzi(); v.poslusalec.onClose(1001, "seja je potekla"); Thread.sleep(50)
        assertTrue(most.nadaljuj { }, ime)
        most.vKlic(ByteArray(640))
        val nova = f.cakaj(2)
        nova.poslusalec.onOpen(nova); sejaSprejeta(nova)
        assertEquals(0, prekinitev.get(), ime)
        Thread.sleep(700)
        most.vKlic(ByteArray(640))
        assertEquals(1, prekinitev.get(), "$ime: pogovor traja 1,7 s, rok je 1,5 s")
    }

    /** Zvoni drug klic, 1 s pred prevzemom se predgreje njegova seja: klic, ki caka brez modela, je se vedno Linin. */
    @Test fun `predgretje drugega klica ne prevzame klica, ki caka brez modela`() {
        val p = gemini()
        with(p) {
            val v = zacni()
            most.stevilkaNaslednjegaKlica = "040111111"
            most.zadrzi()
            v.poslusalec.onClose(1001, "seja je potekla")
            most.predgrej("040222222")
            assertEquals("040111111", most.stevilkaNaslednjegaKlica)
            assertTrue(most.nadaljuj { })
            most.konecKlica()
            assertEquals(1, klici().size)
        }
    }

    /** Lupina zapre povezavo pred rokovanjem: klic je ze pripravljen, pogovor pa se ne. */
    @Test fun `zvocna pot, ki pade pred zacetkom pogovora, klica ne pokvari`() = obePoti {
        pripravi()
        val v = f.cakaj(1)
        most.zadrzi()
        if (!most.nadaljuj { }) most.nastaviIzhod { } // kot LokalniPrehod
        v.poslusalec.onOpen(v); sejaSprejeta(v)
        klicatelj(v, "Halo?")
        most.konecKlica()
        assertEquals(1, pozdravov(v), ime)
        assertEquals(listOf(true), dnevnik.seznam().map { "Halo?" in prepis(it) }, "$ime: klic je zapisan")
    }

    @Test fun `cakanje ne steje v rok klica`() = obePoti(najdaljsiKlicMs = 2_000L) {
        val v = zacni()
        most.zadrzi()
        Thread.sleep(2_200)
        assertTrue(most.nadaljuj { }, ime)
        most.vKlic(ByteArray(640))
        assertFalse(v.zaprta, "$ime: rok klica je potekel med cakanjem")
        assertEquals(0, prekinitev.get(), ime)
        most.konecKlica()
    }
}
