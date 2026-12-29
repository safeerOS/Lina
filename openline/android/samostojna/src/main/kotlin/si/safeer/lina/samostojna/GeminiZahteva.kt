package si.safeer.lina.samostojna

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/** [priponke]: slike, PDF, video, zvok samo v trenutnem obratu; po odgovoru Asistent v zgodovini pusti samo besedilo. */
data class Sporocilo(
    val vloga: String, val besedilo: String, val priponke: List<Priponka> = emptyList(),
    /**
     * Zaprti svet: true samo za izmenjavo, za katero [Asistent] ve, da je navaden pogovor. Samo take vrstice gredo svetovalcu na racunalnik;
     * vse drugo (priponke, splet, novice, koledar, orodja, dejanja, zapiski, spomin, obnovljeno iz trajnega zapisa) ne.
     */
    val navadno: Boolean = false,
)

sealed class Rezultat {
    /**
     * [samoIzPogovora]: odgovor svetovalca z racunalnika. Videl je samo vprasanje in navaden pogovor ([Sporocilo.navadno]), ne podatkov telefona.
     * [uvod]: zacetek [besedilo], ki ga je dodal program (zakaj svetovalec ni odgovoril).
     */
    data class Besedilo(val besedilo: String, val odrezano: Boolean = false, val samoIzPogovora: Boolean = false, val uvod: String? = null) : Rezultat()
    data class Zavrnjeno(val razlog: String) : Rezultat()
    /** [dodatek] = se en stavek za lastnika (zakaj ni odgovoril niti svetovalec z racunalnika). */
    data class Napaka(
        val koda: Int?, val sporocilo: String, val dodatek: String? = null,
        /** »Kljuc blokiran« samo po besedah »is/are blocked«: lahko je zavrnjena vsebina. Upostevajo ga samo klici. */
        val mordaVsebina: Boolean = false,
    ) : Rezultat()
}

class KljucGemini(private val vrednost: String) {
    fun izpostavi(): String = vrednost
    override fun toString(): String = "KljucGemini(***)"
}

@Serializable
private data class InlineData(val mimeType: String, val data: String)

/** Prazna polja se ne zapisejo (privzete vrednosti brez encodeDefaults): del je besedilo ALI vgrajeni podatki. */
@Serializable
private data class Part(val text: String? = null, val inlineData: InlineData? = null)

@Serializable
private data class Content(val role: String? = null, val parts: List<Part> = emptyList()) // odgovor brez parts ne sme podreti razbiranja

@Serializable
private data class SystemInstruction(val parts: List<Part>)

@Serializable
private data class GeminiRequest(
    val systemInstruction: SystemInstruction? = null,
    val contents: List<Content>
)

private val jsonFormat = Json { ignoreUnknownKeys = true }

fun gradiTelo(zgodovina: List<Sporocilo>, sistemskoNavodilo: String): String {
    val systemInstruction = if (sistemskoNavodilo.isNotEmpty()) {
        SystemInstruction(listOf(Part(sistemskoNavodilo)))
    } else {
        null
    }
    
    val contents = zgodovina.map {
        Content(role = it.vloga, parts = it.priponke.map { p -> Part(inlineData = InlineData(p.mime, p.base64)) } + Part(it.besedilo))
    }
    
    val request = GeminiRequest(systemInstruction = systemInstruction, contents = contents)
    return jsonFormat.encodeToString(request)
}

@Serializable
private data class PromptFeedback(val blockReason: String? = null)

@Serializable
private data class GeminiResponse(
    val candidates: List<Candidate>? = null,
    val promptFeedback: PromptFeedback? = null,
    val error: GeminiError? = null
)

@Serializable
private data class Candidate(
    val content: Content? = null,
    val finishReason: String? = null
)

@Serializable
private data class GeminiError(
    val code: Int? = null,
    val message: String? = null
)

fun razberiOdgovor(json: String): Rezultat {
    val response = try {
        jsonFormat.decodeFromString<GeminiResponse>(json)
    } catch (e: Exception) {
        return Rezultat.Napaka(null, "Neveljaven JSON")
    }

    if (response.error != null) {
        return Rezultat.Napaka(response.error.code, response.error.message ?: "Neznana napaka")
    }

    if (response.promptFeedback?.blockReason != null) {
        return Rezultat.Zavrnjeno(response.promptFeedback.blockReason)
    }

    val candidates = response.candidates
    if (candidates.isNullOrEmpty()) {
        return Rezultat.Napaka(null, "Prazen odgovor")
    }

    val candidate = candidates.first()
    
    val zavrnjenoRazlogi = setOf("SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY")
    if (candidate.finishReason in zavrnjenoRazlogi) {
        return Rezultat.Zavrnjeno(candidate.finishReason!!)
    }

    // T14: odrezan odgovor brez besedila ni »manjka besedilo« - uporabnik mora izvedeti, da je bila dosezena meja
    val prazno = if (candidate.finishReason == "MAX_TOKENS") NAPAKA_ODREZANO else "Manjka besedilo"
    val parts = candidate.content?.parts
    if (parts.isNullOrEmpty()) {
        return Rezultat.Napaka(null, prazno)
    }
    
    val text = parts.joinToString("") { it.text.orEmpty() }
    if (text.isEmpty()) {
        return Rezultat.Napaka(null, prazno)
    }

    return Rezultat.Besedilo(text, odrezano = candidate.finishReason == "MAX_TOKENS")
}
