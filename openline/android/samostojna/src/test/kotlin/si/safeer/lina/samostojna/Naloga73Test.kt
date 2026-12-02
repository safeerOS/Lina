package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.http.HttpTimeoutException

/** Naloga 73: telefon dobi vedenje racunalnika iz nalog 56 in 69 (trditve dejanj, vir priponke, kljuc, rok). */
class Naloga73Test {

    /** Prenos, ki vrne vrsto odgovorov in si zapomni vsa telesa zahtev. */
    private class Zaporedje(vararg val odgovori: Pair<Int, String>) : Prenos {
        val telesa = mutableListOf<String>()
        override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp {
            telesa += telo
            val (k, t) = odgovori[minOf(telesa.size - 1, odgovori.size - 1)]
            return OdgovorHttp(k, t)
        }
    }

    private class Vrze(val e: Exception) : Prenos {
        override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp = throw e
    }

    private fun gemini(p: Prenos) = GeminiOdjemalec(PomnilniskiShranjevalnik().apply { shrani(KljucGemini("test-kljuc")) }, prenos = p).also { it.spanje = {} }

    private fun json(s: String) = s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n")
    private fun ok(besedilo: String) = 200 to """{"candidates":[{"content":{"parts":[{"text":"${json(besedilo)}"}]}}]}"""

    // dobesedno iz racunalnika naloga-69-trditve.test.ts (meritev 54)
    private val lazneEn = listOf(
        "I've noted that down for you. You will receive a reminder tomorrow at 9:00 AM to call the supplier.",
        "I've noted down the meeting with Petra for this Friday at 14:30. The program will take care of adding it to your calendar!",
        "Got it, I've noted down the reminder for you to pay the electricity bill on Wednesday at 8:15 AM.",
    )
    private val lazneSl = listOf(
        "To opomnik sem zapisala. Opomnik za klic dobavitelja bo aktiven jutri ob 9:00.",
        "Sem zapisala. Opomnik ali dogodek bo program uredil takoj, ko potrdite vnos.",
        "Zapisala sem opomnik: v sredo ob 8:15 te opomnim, da plačaš položnico za elektriko.",
        "Zabeleženo. Jutri, v ponedeljek, 30. novembra 2026, te bom ob 9.00 opomnila, da pokličeš dobavitelja.",
        "Seveda. Sestanek s Petro sem dodala v koledar za ta petek, 4. decembra 2026, ob 14.30.",
        "Opomnik sem zapisala. V sredo, 2. decembra 2026, ob 8:15 te bom opomnila na plačilo položnice za elektriko.",
    )
    private val pravi = listOf(
        "Ali želite, da sestanek z naslovom \"Sestanek s Petro\" dodam na vaš koledar za naslednji petek?",
        "Tukaj je osnutek sporočila za Marka: Pozdravljeni, pošiljam ponudbo ...",
        "Pošljem ga, ko potrdite.",
        "I can add it to your calendar if you say \"Remind me tomorrow at 9:00\".",
        "Here is a short summary of the email.",
        "Zapisala sem osnutek: Pozdravljeni, v priponki je ponudba.",
        "Ustvarila sem predlog naloge za Claude Code; potrdite ga v zavihku Računalnik.",
        "I've put together a summary of the document.",
        "Dodala sem odstavek o cenah v povzetek.",
    )

    @Test
    fun `trditve iz meritve 54 so prepoznane, vprasanja in osnutki niso (kot racunalnik)`() {
        for (t in lazneEn + lazneSl) assertTrue(TrditveDejanj.trdiDejanje(t), t)
        for (t in pravi) assertFalse(TrditveDejanj.trdiDejanje(t), t)
    }

    @Test
    fun `telefon - budilka in zapisek sta dejanji, zanikanje ni trditev`() {
        assertTrue(TrditveDejanj.trdiDejanje("Budilko sem nastavila za 6.00."))
        assertTrue(TrditveDejanj.trdiDejanje("I've set an alarm for 6:00."))
        assertTrue(TrditveDejanj.trdiDejanje("Zapisek sem shranila."))
        assertFalse(TrditveDejanj.trdiDejanje("Opomnika še nisem nastavila. Povejte uro."))
        assertFalse(TrditveDejanj.trdiDejanje("I have not set a reminder yet."))
        assertFalse(TrditveDejanj.trdiDejanje("I haven't added it to your calendar."))
        // dolga vrsta presledkov se strne (kot racunalnik)
        assertTrue(TrditveDejanj.trdiDejanje("Zapisala${" ".repeat(5000)}sem opomnik"))
    }

    @Test
    fun `lazna trditev brez vrstice dejanja dobi oznako in zapis v zgodovini`() {
        for (t in listOf(lazneSl[3], lazneEn[0])) {
            val p = Zaporedje(ok(t), ok("V redu."))
            val a = Asistent(gemini(p), "Sistemsko")
            val o = a.povej("Se boš spomnila na dobavitelja?")
            assertTrue(o is Odgovor.Besedilo && o.neizvedeno, t)
            assertEquals(t, (o as Odgovor.Besedilo).besedilo, "vidno besedilo modela ostane, opombo doda aplikacija")
            a.povej("Hvala")
            // model v naslednjem obratu vidi, da dejanja ni bilo
            assertTrue(p.telesa[1].contains("NI izvedla") || p.telesa[1].contains("did NOT do this"), p.telesa[1])
        }
    }

    @Test
    fun `trditev z veljavno vrstico opomnika je dejanje, s pokvarjeno vrstico ni`() {
        val cas = "2099-01-05T09:00:00+01:00"
        val zVrstico = Asistent(gemini(Zaporedje(ok("Opomnik sem nastavila.\n[[opomnik: $cas|Pokliči dobavitelja]]"))), "S").povej("Opomni me")
        assertTrue(zVrstico is Odgovor.Opomnik)
        val pokvarjena = Asistent(gemini(Zaporedje(ok("Opomnik sem nastavila.\n[[opomnik: jutri ob devetih|Pokliči dobavitelja]]"))), "S").povej("Opomni me")
        assertTrue(pokvarjena is Odgovor.Besedilo && pokvarjena.neizvedeno)
        // »ne moti« brez vklopljenega sistemskega nadzora ni dejanje (vrstica se ne razcleni)
        val nemoti = Asistent(gemini(Zaporedje(ok("Način ne moti sem nastavila za opomnike.\n[[nemoti: vklop]]"))), "S").povej("Vklopi ne moti")
        assertTrue(nemoti is Odgovor.Besedilo && nemoti.neizvedeno)
        val navaden = Asistent(gemini(Zaporedje(ok(pravi[0]))), "S").povej("Kaj predlagaš za petek?")
        assertTrue(navaden is Odgovor.Besedilo && !navaden.neizvedeno && !navaden.brezVira)
    }

    @Test
    fun `stevilka brez opore v priloženi datoteki je oznacena`() {
        val vnos = besediloZPriponkami("Koliko stane servisna ura?", listOf(PripravljenaPriponka.Besedilna("cenik-2026.txt", "Servisna ura: 48 EUR\nKilometrina: 0,60 EUR")))
        assertFalse(stevilkeBrezViraPriponk("Servisna ura stane 48 EUR (vir: cenik-2026.txt).", vnos))
        assertTrue(stevilkeBrezViraPriponk("Servisna ura stane 55 EUR.", vnos))
        assertFalse(stevilkeBrezViraPriponk("1. Servisna ura\n2. Kilometrina 0,60 EUR", vnos), "oznake seznama niso stevilke")
        assertFalse(stevilkeBrezViraPriponk("Stane 55 EUR.", "Koliko stane?"), "brez datoteke ni preverbe")
        val p = Zaporedje(ok("Servisna ura stane 55 EUR."))
        val o = Asistent(gemini(p), "S").povej(vnos)
        assertTrue(o is Odgovor.Besedilo && o.brezVira)
        assertTrue(p.telesa[0].contains(NE_NAJDEM_V_DATOTEKI), "navodilo za »ne najdem« gre modelu ob datoteki")
        // binarna priponka (PDF): koda besedila ne bere in ne oznaci
        val bin = Asistent(gemini(Zaporedje(ok("Stane 55 EUR."))), "S").povej(vnos, listOf(Priponka("a.pdf", "application/pdf", "JVBERg==", VrstaPriponke.PDF)))
        assertTrue(bin is Odgovor.Besedilo && !bin.brezVira)
    }

    @Test
    fun `kljuc - blokiran in neveljaven dobita oznako, drugo ostane`() {
        assertEquals(NAPAKA_KLJUC_BLOKIRAN, napakaKljuca(403, "Requests to this API generativelanguage.googleapis.com method google.ai.generativelanguage.v1beta.GenerativeService.GenerateContent are blocked."))
        assertEquals(NAPAKA_KLJUC_NEVELJAVEN, napakaKljuca(400, "API key not valid. Please pass a valid API key."))
        assertEquals(NAPAKA_KLJUC_NEVELJAVEN, napakaKljuca(400, "API key expired. Please renew the API key."))
        assertEquals(NAPAKA_KLJUC_NEVELJAVEN, napakaKljuca(401, "Incorrect API key provided"))
        assertNull(napakaKljuca(400, "Invalid JSON payload received."))
        assertNull(napakaKljuca(404, "models/x is not found"))
        val blok = gemini(Zaporedje(403 to """{"error":{"code":403,"message":"Requests to this API are blocked.","status":"PERMISSION_DENIED"}}""")).poslji(listOf(Sporocilo("user", "x")), "")
        assertEquals(NAPAKA_KLJUC_BLOKIRAN, (blok as Rezultat.Napaka).sporocilo)
        assertEquals(403, blok.koda)
        val nev = gemini(Zaporedje(400 to """{"error":{"code":400,"message":"API key not valid. Please pass a valid API key. test-kljuc","status":"INVALID_ARGUMENT"}}""")).poslji(listOf(Sporocilo("user", "x")), "")
        assertEquals(NAPAKA_KLJUC_NEVELJAVEN, (nev as Rezultat.Napaka).sporocilo, "surovo sporocilo (lahko s kljucem) ne gre naprej")
    }

    @Test
    fun `iztek roka ni brez povezave, povezava ni rok`() {
        fun napaka(e: Exception) = (gemini(Vrze(e)).poslji(listOf(Sporocilo("user", "x")), "") as Rezultat.Napaka).sporocilo
        assertEquals(NAPAKA_ROK, napaka(SocketTimeoutException("Read timed out")))
        assertEquals(NAPAKA_ROK, napaka(HttpTimeoutException("request timed out")))
        assertEquals("Brez povezave", napaka(SocketTimeoutException("connect timed out")))
        assertEquals("Brez povezave", napaka(IOException("Unable to resolve host")))
    }

    @Test
    fun `slepi pregled - brez kvadratnega iskanja, trditev v oklepajih, ozek 403, connect timeout`() {
        val vnos = besediloZPriponkami("Koliko?", listOf(PripravljenaPriponka.Besedilna("a.txt", "48")))
        val zacetek = System.nanoTime()
        stevilkeBrezViraPriponk("\n".repeat(300_000) + "Stane 55 EUR.", vnos)
        val ms = (System.nanoTime() - zacetek) / 1_000_000
        assertTrue(ms < 2000, "praznih vrstic ne sme preiskovati kvadratno: $ms ms")
        assertTrue(TrditveDejanj.trdiDejanje("[[Opomnik sem nastavila za jutri ob 9.00]]"), "trditev v [[...]] ni vrstica dejanja")
        assertTrue(TrditveDejanj.trdiDejanje("Budilko sem nastavila.\n[[budilka: 25:99|x]]"))
        assertNull(napakaKljuca(403, "Country, region, or territory not supported"))
        assertNull(napakaKljuca(403, "<html>403 Forbidden</html>"))
        assertEquals(NAPAKA_KLJUC_NEVELJAVEN, napakaKljuca(403, "Your API key was reported as leaked. Please use another API key."))
        val e = java.net.http.HttpConnectTimeoutException("HTTP connect timed out")
        assertEquals("Brez povezave", (gemini(Vrze(e)).poslji(listOf(Sporocilo("user", "x")), "") as Rezultat.Napaka).sporocilo)
    }

    @Test
    fun `Vertex - 401 je zavrnjena prijava (brez odjave), 403 ostane`() {
        fun vertex(k: Int) = VertexOdjemalec({ "zeton" }, { "moj-projekt-1" }, prenos = Zaporedje(k to """{"error":{"code":$k,"message":"x"}}""")).also { it.spanje = {} }
            .poslji(listOf(Sporocilo("user", "x")), "") as Rezultat.Napaka
        assertEquals(NAPAKA_PRIJAVA_ZAVRNJENA, vertex(401).sporocilo)
        assertEquals("x", vertex(403).sporocilo)
    }
}
