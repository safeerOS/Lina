package si.safeer.lina.samostojna

import java.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Lastnik 20. 12. 2026: »lina dolgo govori ko ze jaz želim dati ukaz« in »glas kot tajnica«: kratek govor, glas Kore, rezerva. */
class GlasTajniceTest {
    // --- Kratek govor: prva ena ali dve povedi, najvec 220 znakov, celoten odgovor ostane v klepetu. ---

    @Test fun kratekOdgovorOstaneCel() {
        assertEquals("Ura je pet.", kratkoZaGovor("Ura je pet."))
    }

    @Test fun samoPrviDvePovedi() {
        assertEquals("Prva poved. Druga poved!", kratkoZaGovor("Prva poved. Druga poved! Tretja poved. Cetrta."))
    }

    @Test fun drugaPovedSeIzpustiCeBiPresegelaMejo() {
        val druga = "Druga " + "zelo ".repeat(60) + "dolga."
        assertEquals("Prva poved.", kratkoZaGovor("Prva poved. $druga"))
    }

    @Test fun datumiInOkrajsaveNisoKonecPovedi() {
        assertEquals("Sestanek je 20. 12. 2026 ob 8. uri, npr. v Ljubljani. Pridem.",
            kratkoZaGovor("Sestanek je 20. 12. 2026 ob 8. uri, npr. v Ljubljani. Pridem. Kaj se?"))
        assertEquals("Klicala je dr. Novak. Vrne klic.", kratkoZaGovor("Klicala je dr. Novak. Vrne klic. Hvala."))
    }

    @Test fun dolgaPovedBrezMejeSeOdrezeNaBesedi() {
        val dolga = "beseda ".repeat(80).trim() + "."
        val k = kratkoZaGovor(dolga)
        assertTrue(k.length <= NAJVEC_ZNAKOV_GOVORA, "dolzina ${k.length}")
        assertTrue(k.endsWith("beseda…"), k)
    }

    @Test fun presledkiInVrsticeSeZdruzijo() {
        assertEquals("Prva vrstica. Druga vrstica.", kratkoZaGovor("  Prva   vrstica.\n\nDruga vrstica.\n• tretja"))
    }

    @Test fun praznoOstanePrazno() {
        assertEquals("", kratkoZaGovor("   "))
    }

    // --- Zahteva za glas Kore: ista oblika kot namizni glas.ts (teloGlasu), kljuc samo v glavi. ---

    @Test fun teloKotNamizniGlas() {
        val t = Json.parseToJsonElement(teloGlasuTajnice("Dober dan.")).jsonObject
        val besedilo = t["contents"]!!.jsonArray[0].jsonObject["parts"]!!.jsonArray[0].jsonObject["text"]!!.jsonPrimitive.content
        assertTrue(besedilo.startsWith("Say the following in standard literary Slovenian"), besedilo)
        assertTrue(besedilo.endsWith(": Dober dan."), besedilo)
        val g = t["generationConfig"]!!.jsonObject
        assertEquals("AUDIO", g["responseModalities"]!!.jsonArray[0].jsonPrimitive.content)
        assertEquals("42", g["seed"]!!.jsonPrimitive.content)
        val s = g["speechConfig"]!!.jsonObject
        assertEquals("sl-SI", s["languageCode"]!!.jsonPrimitive.content)
        assertEquals("Kore", s["voiceConfig"]!!.jsonObject["prebuiltVoiceConfig"]!!.jsonObject["voiceName"]!!.jsonPrimitive.content)
    }

    @Test fun kljucSamoVGlavi() {
        val kljuc = "AIza" + "x".repeat(35)
        val z = zahtevaGlasuKljuc(kljuc, "Dober dan.")!!
        assertEquals(kljuc, z.glave["x-goog-api-key"])
        assertFalse(z.url.contains(kljuc))
        assertFalse(z.url.contains("key="))
        assertFalse(z.telo.contains(kljuc))
        assertTrue(z.url.startsWith("https://generativelanguage.googleapis.com/v1beta/models/"), z.url)
        assertTrue(z.url.endsWith("/gemini-2.5-flash-tts:generateContent"), z.url)
        assertTrue(zahtevaGlasuKljuc(kljuc, "Dober dan.", GLAS_MODEL_PREDOGLED)!!.url.endsWith("/gemini-2.5-flash-preview-tts:generateContent"))
    }

    @Test fun novaOblikaKljucaGoogleGreVGlavi() {
        val kljuc = "AQ." + "Ab8" + "x".repeat(47)
        val z = zahtevaGlasuKljuc(kljuc, "Dober dan.")!!
        assertEquals(kljuc, z.glave["x-goog-api-key"])
        assertFalse(z.url.contains(kljuc))
    }

    @Test fun kljucDrugegaPonudnikaNeGreGooglu() {
        assertNull(zahtevaGlasuKljuc("sk-ant-skrivnost-1234567890", "Dober dan."))
    }

    @Test fun vertexKotNamizniGlas() {
        val z = zahtevaGlasuVertex("moj-projekt", "zeton123", "Dober dan.")!!
        assertEquals("https://aiplatform.googleapis.com/v1beta1/projects/moj-projekt/locations/global/publishers/google/models/gemini-2.5-flash-tts:generateContent", z.url)
        assertEquals("Bearer zeton123", z.glave["Authorization"])
        assertFalse(z.url.contains("zeton123"))
    }

    @Test fun neveljavenProjektNeSpremeniPoti() {
        assertNull(zahtevaGlasuVertex("../drugo", "zeton", "Dober dan."))
        assertNull(zahtevaGlasuVertex("moj-projekt/x", "zeton", "Dober dan."))
    }

    // --- Odgovor: samo PCM 16-bit 24 kHz; vse drugo je rezerva (sistemski glas), ne popacen zvok. ---

    private fun odgovor(mime: String, bajti: ByteArray) =
        """{"candidates":[{"content":{"parts":[{"inlineData":{"mimeType":"$mime","data":"${Base64.getEncoder().encodeToString(bajti)}"}}]}}]}"""

    @Test fun pcmIzOdgovora() {
        val b = byteArrayOf(1, 2, 3, 4)
        assertEquals(b.toList(), pcmIzOdgovoraGlasu(odgovor("audio/L16;codec=pcm;rate=24000", b))!!.toList())
    }

    @Test fun drugaOblikaJeRezerva() {
        assertNull(pcmIzOdgovoraGlasu(odgovor("audio/L16;rate=16000", byteArrayOf(1, 2))))
        assertNull(pcmIzOdgovoraGlasu(odgovor("audio/mpeg", byteArrayOf(1, 2))))
        assertNull(pcmIzOdgovoraGlasu("""{"candidates":[{"content":{"parts":[{"text":"ni zvoka"}]}}]}"""))
        assertNull(pcmIzOdgovoraGlasu("""{"error":{"code":403}}"""))
        assertNull(pcmIzOdgovoraGlasu("""{"candidates":[{"content":{"parts":[{"inlineData":{"mimeType":"audio/L16;rate=24000","data":"AAEC"""))
    }

    // --- Vrsta govora: mikrofon caka, dokler Lina govori; utihni takoj; ob vsaki napaki sistemski glas. ---

    private class Okolje {
        val dela = mutableListOf<() -> Unit>()          // delovne niti (sinteza)
        val casovniki = mutableListOf<() -> Unit>()     // rok sinteze
        var predvajano = mutableListOf<ByteArray>()
        var koncajPredvajanje: (() -> Unit)? = null
        val rezerva = mutableListOf<String>()
        var koncajRezervo: (() -> Unit)? = null
        var konci = 0
        var sinteza: (String) -> ByteArray? = { byteArrayOf(it.length.toByte(), 0) }
        var predvajanjeUspe = true
        val vrsta = VrstaGovora(
            sinteza = { sinteza(it) },
            vOzadju = { delo, naprej -> dela += { naprej(delo()) } },
            zakasni = { _, f -> casovniki += f },
            predvajaj = { pcm, konec -> if (predvajanjeUspe) { predvajano += pcm; koncajPredvajanje = konec }; predvajanjeUspe },
            rezerva = { b, konec -> rezerva += b; koncajRezervo = konec },
            naKoncu = { konci++ },
        )
        fun izvediDela() { val d = dela.toList(); dela.clear(); d.forEach { it() } }
    }

    @Test fun govoriOdPovejDoKoncaPredvajanja() {
        val o = Okolje()
        o.vrsta.povej("Prva poved. Druga poved.")
        assertTrue(o.vrsta.govori(), "med sintezo mikrofon ne sme poslusati")
        assertEquals(2, o.dela.size, "vsaka poved svoja zahteva, hkrati")
        o.izvediDela()
        assertEquals(1, o.predvajano.size)
        assertEquals(listOf<Byte>(11, 0, 12, 0), o.predvajano[0].toList(), "povedi v pravem vrstnem redu")
        assertTrue(o.vrsta.govori())
        o.koncajPredvajanje!!()
        assertFalse(o.vrsta.govori())
        assertEquals(1, o.konci)
    }

    @Test fun napakaSintezeJeSistemskiGlasZaCelOdgovor() {
        val o = Okolje()
        o.sinteza = { if (it.startsWith("Druga")) null else byteArrayOf(1, 0) }
        o.vrsta.povej("Prva poved. Druga poved.")
        o.izvediDela()
        assertEquals(listOf("Prva poved. Druga poved."), o.rezerva, "brez mesanja glasov")
        assertTrue(o.predvajano.isEmpty())
        o.koncajRezervo!!()
        assertEquals(1, o.konci)
        assertFalse(o.vrsta.govori())
    }

    @Test fun izjemaSintezeJeRezerva() {
        val o = Okolje()
        o.sinteza = { throw java.io.IOException("brez omrezja") }
        o.vrsta.povej("Dober dan.")
        o.izvediDela()
        assertEquals(listOf("Dober dan."), o.rezerva)
    }

    @Test fun rokPotečeInPoznaSintezaSeZavrze() {
        val o = Okolje()
        o.vrsta.povej("Dober dan.")
        o.casovniki.single()()
        assertEquals(listOf("Dober dan."), o.rezerva)
        o.izvediDela() // pozen odgovor
        assertTrue(o.predvajano.isEmpty())
        o.koncajRezervo!!()
        assertEquals(1, o.konci)
    }

    @Test fun neuspeloPredvajanjeJeRezerva() {
        val o = Okolje()
        o.predvajanjeUspe = false
        o.vrsta.povej("Dober dan.")
        o.izvediDela()
        assertEquals(listOf("Dober dan."), o.rezerva)
    }

    @Test fun utihniTakojInBrezNaKoncu() {
        val o = Okolje()
        o.vrsta.povej("Prvi odgovor.")
        o.vrsta.povej("Drugi odgovor.")
        o.izvediDela()
        o.vrsta.utihni()
        assertFalse(o.vrsta.govori(), "mikrofon se lahko takoj odpre")
        o.koncajPredvajanje!!() // zamujen konec starega predvajanja
        o.izvediDela()
        assertEquals(0, o.konci)
        assertEquals(1, o.predvajano.size, "drugi odgovor iz vrste se ne predvaja")
    }

    @Test fun vrstaPoVrsti() {
        val o = Okolje()
        o.vrsta.povej("Prvi.")
        o.vrsta.povej("Drugi.")
        o.izvediDela()
        assertEquals(1, o.predvajano.size)
        o.koncajPredvajanje!!()
        assertEquals(0, o.konci, "drugi se caka")
        assertTrue(o.vrsta.govori())
        o.izvediDela()
        o.koncajPredvajanje!!()
        assertEquals(1, o.konci)
    }

    @Test fun zaprtaVrstaNeGovori() {
        val o = Okolje()
        o.vrsta.zapri()
        o.vrsta.povej("Dober dan.")
        assertFalse(o.vrsta.govori())
        assertTrue(o.dela.isEmpty())
    }

    // --- Lastnik 20. 12. 2026: »lina govori samo če odgovarja ali sprašuje uporabnika«: sprotna obvestila racunalnika ostanejo tiho v klepetu. ---

    @Test fun naGlasSamoIzidInVprasanje() {
        for (b in listOf("✅ Računalnik je končal:\nDatoteka je shranjena.", "⚠️ Računalnik:\nNaloga ni uspela.", "Ali naj pošljem mail Marku?", "💻 Ali naj nadaljujem?"))
            assertTrue(naGlasObvestilo(b), b)
        for (b in listOf("💻 Odpiram datoteko", "Računalnik je sprejel nalogo št. 12: odpri photocraft", "Klic modela končan.", ""))
            assertFalse(naGlasObvestilo(b), b)
    }

    @Test fun vprasanjeRacunalnikaCeloAliNaZaslonu() {
        assertEquals("Narisala sem jelko. Ali naj shranim na namizje?", vprasanjeZaGovor("💻 Narisala sem jelko.\nAli naj shranim na namizje?"))
        assertEquals("Izberi barvo: rdeča ali modra.", vprasanjeZaGovor("💻 Izberi barvo: rdeča ali modra."), "vprasanje brez »?«")
        assertNull(vprasanjeZaGovor("💻 Naj izbrišem mapo X? Ali naj shranim na namizje?"), "dve vprasanji ostaneta na zaslonu")
        assertNull(vprasanjeZaGovor("💻 Ali naj " + "zelo ".repeat(60) + "dolgo nadaljujem?"), "predolgo ostane na zaslonu, ne skrajsano")
    }

    @Test fun napredekNaGlasNajvecVsakih15s() {
        val g = GlasNapredka()
        assertTrue(g.lahko("💻 Odpiram Drawing.", 0, dela = true, poslusa = true))
        assertFalse(g.lahko("💻 Rišem jelko.", 10_000, dela = true, poslusa = true), "prehitro")
        assertTrue(g.lahko("💻 Rišem jelko.", 15_000, dela = true, poslusa = true))
        assertFalse(g.lahko("💻 Shranjujem.", 60_000, dela = false, poslusa = true), "naloga ne tece")
        assertFalse(g.lahko("💻 Shranjujem.", 60_000, dela = true, poslusa = false), "ne poslusa")
        assertFalse(g.lahko("Shranjujem.", 60_000, dela = true, poslusa = true), "ni obvestilo racunalnika")
    }
}
