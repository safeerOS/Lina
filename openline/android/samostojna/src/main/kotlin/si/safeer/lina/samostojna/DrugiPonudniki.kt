package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.http.HttpConnectTimeoutException
import java.net.http.HttpTimeoutException

/**
 * Ponudniki, ki jih uporabnik izbere s svojim kljucem (lastnik 18. 11. 2026: na telefonu manjkajo kljuci drugih agentov).
 * Naslovi so vgrajeni in nespremenljivi: kljuc nikoli ne gre na naslov, ki bi ga vnesel uporabnik ali napadalec.
 */
/**
 * Privzeti modeli, preverjeni proti javni dokumentaciji 24. 11. 2026 (enako kot racunalnik types.ts DEFAULT_BRAIN_MODELS):
 * gemini-2.5-flash zastarel, gpt-4.1-mini zastarel, claude-sonnet-4-5 se umakne 30. 11. 2026, grok-4 ni vec na seznamu xAI.
 * Ce ponudnik model kljub temu ne pozna, ga Lina zamenja sama (SamodejniModel.kt).
 */
enum class Ponudnik(val id: String, val oznaka: String, val model: String) {
    GEMINI("gemini", "Gemini", "gemini-3.8-flash"),
    OPENAI("openai", "OpenAI", "gpt-6-luna"),
    CLAUDE("claude", "Claude", "claude-sonnet-5-5"),
    GROK("grok", "Grok", "grok-4.5"),
    /** Lastnik 22. 11. 2026: tudi kljuc OpenRouter (kot na racunalniku; ID modela s predpono ponudnika). */
    OPENROUTER("openrouter", "OpenRouter", "openai/gpt-4o"),
    /** Prijava z Google racunom (Vertex AI); namesto kljuca zeton Google. */
    /** Isti model kot racunalniska Lina (types.ts DEFAULT_BRAIN_MODELS.vertex); 22. 11. 2026 gemini-2.5-flash na lastnikovem projektu vrne 404. */
    VERTEX("vertex", "Google Cloud", "gemini-3-flash-preview");

    companion object {
        fun izId(id: String?): Ponudnik = entries.firstOrNull { it.id == id } ?: GEMINI
    }
}

private val json = Json { ignoreUnknownKeys = true }

/**
 * Brezplacni modeli OpenRouter (lastnik 24. 11. 2026): ponudnik lahko pozive uporabi za ucenje, zato SAMO za asistentko.
 * Enako kot racunalnik (types.ts): siroko za zaporo (vse, kar je videti brezplacno), ozko za izpust »data_collection: deny«.
 */
fun jeBrezplacenModel(model: String): Boolean {
    val m = model.trim().lowercase()
    return m.contains(":free") || m.startsWith("openrouter/free")
}

private val TOCNO_BREZPLACEN = Regex("^[a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._-]*:free$")
fun jeTocnoBrezplacen(model: String): Boolean = model == "openrouter/free" || TOCNO_BREZPLACEN.matches(model)

/** Predlogi z orodji (javni seznam OpenRouter, 24. 11. 2026); prvi je privzeti. Kakovost NI izmerjena (meritev C7). */
val PREDLOGI_BREZPLACNIH = listOf("google/gemma-4-31b-it:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "inclusionai/ling-3.2-flash:free", "openrouter/free")
val PRIVZETI_BREZPLACNI = PREDLOGI_BREZPLACNIH[0]
const val SOGLASJE_BREZPLACNI = "Za brezplačne modele potrdite obvestilo (ponudnik lahko sporočila uporabi za učenje)."

/** Rok enega odgovora modela (prej vgrajen 30 s; besedilo za uporabnika ga navede). */
const val ROK_ODGOVORA_MS = 30000L
/** Najdaljsi rok za zahteve z veliko priponko (PDF do 15 MB v base64): model jo prebere dlje kot kratko vprasanje (S25 12. 12. 2026, E0g tocka 4). */
const val ROK_ODGOVORA_NAJVEC_MS = 120000L
/** 30 s za kratke zahteve, +1 s na vsakih 10 kB telesa, najvec [ROK_ODGOVORA_NAJVEC_MS]. */
fun rokOdgovoraMs(velikostTelesa: Int): Long =
    (ROK_ODGOVORA_MS + (velikostTelesa / 10_000) * 1000L).coerceIn(ROK_ODGOVORA_MS, ROK_ODGOVORA_NAJVEC_MS)
/** Oznaka napake: model ni odgovoril v [ROK_ODGOVORA_MS] (aplikacija pokaze besedilo iz virov). */
const val NAPAKA_ROK = "Rok"
/** Oznaki napake kljuca (naloga 73 = racunalnik 69 sporociloKljuca): aplikacija pokaze besedilo z enim korakom iz virov. */
const val NAPAKA_KLJUC_BLOKIRAN = "Ključ blokiran"
const val NAPAKA_KLJUC_NEVELJAVEN = "Ključ neveljaven"
/** T14: model je porabil mejo zetonov, preden je nastalo besedilo (finishReason MAX_TOKENS brez delov); aplikacija pokaze besedilo iz virov. */
const val NAPAKA_ODREZANO = "Odgovor odrezan"

/**
 * Napaka kljuca iz statusa in sporocila ponudnika, ali null. Blokiran = kljuc velja, a ta API je zanj zaprt (Google 403
 * API_KEY_SERVICE_BLOCKED, »... are blocked«); neveljaven = 401/403 ali Googlov 400 »API key not valid / expired«.
 * Sporocilo ponudnika se ne prenese (lahko vsebuje del kljuca ali projekt).
 */
private val KLJUC_V_SPOROCILU = Regex("api[ _-]?key", RegexOption.IGNORE_CASE)

fun napakaKljuca(koda: Int?, sporocilo: String): String? = when {
    koda == 403 && (sporocilo.contains("API_KEY_SERVICE_BLOCKED") || Regex("\\b(are|is) blocked\\b", RegexOption.IGNORE_CASE).containsMatchIn(sporocilo)) -> NAPAKA_KLJUC_BLOKIRAN
    koda == 401 -> NAPAKA_KLJUC_NEVELJAVEN
    // slepi pregled 73 (3): 403 je tudi regija, moderacija, posrednik (HTML) - kljuc samo, ce ga sporocilo omenja
    koda == 403 && KLJUC_V_SPOROCILU.containsMatchIn(sporocilo) -> NAPAKA_KLJUC_NEVELJAVEN
    koda == 400 && KLJUC_V_SPOROCILU.containsMatchIn(sporocilo) -> NAPAKA_KLJUC_NEVELJAVEN
    else -> null
}

/** Skupna zanka: privzeto do 3 poskusov pri 429 in 5xx, drugace takoj; odgovor nad 1 MB je zavrnjen. Kljuca nikoli ne vstavi v sporocilo napake. */
internal fun posljiZPonovitvami(
    prenos: Prenos, url: String, glave: Map<String, String>, telo: String, spanje: (Long) -> Unit,
    razberi: (String) -> Rezultat,
    najvecPoskusov: Int = 3,
): Rezultat {
    var poskusi = 0
    var odlogMs = 500L
    while (true) {
        val odgovor = try {
            prenos.post(url, glave, telo, rokOdgovoraMs(telo.length))
        } catch (e: HttpConnectTimeoutException) {
            // slepi pregled 73 (4): podrazred HttpTimeoutException, a povezave ni bilo
            return Rezultat.Napaka(null, "Brez povezave")
        } catch (e: HttpTimeoutException) {
            // naloga 73 (= racunalnik 69): iztek roka ni »brez povezave« (HttpTimeoutException je IOException, zato pred njo)
            return Rezultat.Napaka(null, NAPAKA_ROK)
        } catch (e: SocketTimeoutException) {
            // HttpURLConnection (AndroidPrenos): »connect timed out« = ni povezave, branje = model ni odgovoril v roku
            return Rezultat.Napaka(null, if (e.message.orEmpty().contains("connect", ignoreCase = true)) "Brez povezave" else NAPAKA_ROK)
        } catch (e: IOException) {
            return Rezultat.Napaka(null, "Brez povezave")
        } catch (e: InterruptedException) {
            return Rezultat.Napaka(null, "Brez povezave")
        }
        if (odgovor.telo.length > 1024 * 1024) return Rezultat.Napaka(null, "Odgovor prevelik")
        val ponovi = odgovor.koda == 429 || odgovor.koda >= 500
        if (odgovor.koda == 200 || !ponovi) return sKodoHttp(odgovor.koda, razberi(odgovor.telo))
        poskusi++
        if (poskusi >= najvecPoskusov) return sKodoHttp(odgovor.koda, razberi(odgovor.telo))
        spanje(odlogMs)
        odlogMs += 1000L
    }
}

/**
 * Odgovor, ki ni 200, je vedno napaka s kodo HTTP. NALOGA-101 (CodeRabbit): napaka iz telesa (npr. Claude 401 `invalid x-api-key`) je prej
 * izgubila kodo (`Napaka(null, ...)`), zato preklop na drug kljuc (401/403/402) in na enako mocnega (429/5xx) ni stekel.
 */
internal fun sKodoHttp(koda: Int, r: Rezultat): Rezultat = when {
    koda == 200 -> r
    r is Rezultat.Besedilo -> Rezultat.Napaka(koda, "Napaka $koda")
    r is Rezultat.Napaka && r.koda == null -> Rezultat.Napaka(koda, r.sporocilo)
    else -> r
}

private fun napakaIzTelesa(o: JsonObject): Rezultat.Napaka? {
    val e = o["error"] ?: return null
    val sporocilo = when (e) {
        is JsonObject -> (e["message"] as? JsonPrimitive)?.contentOrNull
        is JsonPrimitive -> e.contentOrNull
        else -> null
    }
    return Rezultat.Napaka(null, sporocilo?.take(300) ?: "Neznana napaka")
}

/** OpenAI in Grok (xAI) govorita isti protokol chat/completions. */
class OpenAiOdjemalec(
    private val shramba: ShranjevalnikKljuca,
    private val osnovniNaslov: String = "https://api.openai.com",
    private val model: String = Ponudnik.OPENAI.model,
    private val prenos: Prenos = JavaHttpPrenos(),
    /** OpenRouter: ponudnikom prepove hrambo podatkov (data_collection deny), kot racunalniska Lina. */
    private val openRouter: Boolean = false,
    /** B8: deny sme izpasti SAMO asistentki s potrditvijo in tocnim :free modelom; privzeto false (klici in vse drugo). */
    private val dovoliBrezplacne: Boolean = false,
    /** C6: brezplacni model, ki enkrat odgovori, ce placljiv vrne 402 (samo z dovoliBrezplacne); nikoli drug ponudnik (B9). */
    private val rezervniBrezplacni: String? = null,
) : PonudnikOdjemalec {
    init { require(!dovoliBrezplacne || openRouter) { "brezplacni modeli samo pri OpenRouter" } }

    var spanje: (Long) -> Unit = { Thread.sleep(it) }

    fun gradiTelo(zgodovina: List<Sporocilo>, sistemsko: String, model: String = this.model): String = buildJsonObject {
        put("model", model)
        if (openRouter && !(dovoliBrezplacne && jeTocnoBrezplacen(model))) put("provider", buildJsonObject { put("data_collection", "deny") })
        put("messages", buildJsonArray {
            if (sistemsko.isNotEmpty()) add(buildJsonObject { put("role", "system"); put("content", sistemsko) })
            for (s in zgodovina) add(buildJsonObject {
                put("role", if (s.vloga == "model") "assistant" else "user")
                if (s.priponke.isEmpty()) put("content", s.besedilo)
                // Slike kot data URL, PDF kot »file« (OpenAI, OpenRouter); ostale vrste zavrne ze pripraviPriponko.
                else put("content", buildJsonArray {
                    add(buildJsonObject { put("type", "text"); put("text", s.besedilo) })
                    for (p in s.priponke) add(
                        if (p.vrsta == VrstaPriponke.PDF) buildJsonObject {
                            put("type", "file")
                            put("file", buildJsonObject { put("filename", p.ime); put("file_data", "data:${p.mime};base64,${p.base64}") })
                        } else buildJsonObject {
                            put("type", "image_url")
                            put("image_url", buildJsonObject { put("url", "data:${p.mime};base64,${p.base64}") })
                        },
                    )
                })
            })
        })
    }.toString()

    override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
        val kljuc = shramba.preberi() ?: return Rezultat.Napaka(null, "Manjka kljuc")
        val r = enkrat(kljuc, zgodovina, sistemsko, model)
        val rezerva = rezervniBrezplacni
        if (r is Rezultat.Napaka && r.koda == 402 && dovoliBrezplacne && rezerva != null && !jeBrezplacenModel(model) && jeTocnoBrezplacen(rezerva)) {
            val r2 = enkrat(kljuc, zgodovina, sistemsko, rezerva)
            return if (r2 is Rezultat.Besedilo) Rezultat.Besedilo("${r2.besedilo}\n\n(Na računu OpenRouter ni dobroimetja, zato je odgovoril brezplačni model $rezerva.)") else r2
        }
        return r
    }

    private fun enkrat(kljuc: KljucGemini, zgodovina: List<Sporocilo>, sistemsko: String, m: String): Rezultat {
        val url = "${osnovniNaslov.trimEnd('/')}/v1/chat/completions"
        val glave = buildMap {
            put("Authorization", "Bearer ${kljuc.izpostavi()}")
            if (openRouter) put("X-Title", "Lina")
        }
        // Zadnja koda HTTP (posljiZPonovitvami jo pri telesu z napako izgubi), da je sporocilo OpenRouter razumljivo.
        var koda = 0
        val sledi = object : Prenos {
            override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp = prenos.post(url, glave, telo, casMs).also { koda = it.koda }
        }
        val r = posljiZPonovitvami(sledi, url, glave, gradiTelo(zgodovina, sistemsko, m), spanje, ::razberi)
        if (r !is Rezultat.Napaka) return r
        if (openRouter) razlogOpenRouter(koda, m)?.let { return Rezultat.Napaka(koda, it) }
        napakaKljuca(koda, r.sporocilo)?.let {
            val morda = it == NAPAKA_KLJUC_BLOKIRAN && "API_KEY_SERVICE_BLOCKED" !in r.sporocilo && !KLJUC_V_SPOROCILU.containsMatchIn(r.sporocilo)
            return Rezultat.Napaka(koda, it, mordaVsebina = morda)
        }
        // C10: ponudnik lahko v sporocilu napake ponovi kljuc - kljuc nikoli v sporocilo (kot hideSecret na racunalniku).
        return Rezultat.Napaka(r.koda, r.sporocilo.replace(kljuc.izpostavi(), "••••"))
    }

    /** B6, C8: razumljiva sporocila OpenRouter (enaka kot na racunalniku, pot asistentke). */
    private fun razlogOpenRouter(koda: Int, m: String): String? {
        val brezplacen = jeBrezplacenModel(m)
        return when {
            koda == 401 -> "OpenRouter: ključ ni veljaven."
            koda == 402 -> "OpenRouter: na računu OpenRouter ni dobroimetja ali je negativen; izberite brezplačen model ali dodajte kredit."
            koda == 429 && brezplacen -> "OpenRouter: dosežena omejitev brezplačnih modelov (20 zahtevkov na minuto; 50 na dan, z vsaj 10 kupljenimi krediti 1000)."
            (koda == 404 || koda == 503) && brezplacen ->
                if (dovoliBrezplacne) "OpenRouter: vklopite brezplačne modele v računu OpenRouter (Privacy) ali izberite drug model."
                else "OpenRouter: vklopite stikalo za brezplačne modele."
            else -> null
        }
    }

    fun razberi(telo: String): Rezultat {
        val o = try { json.parseToJsonElement(telo).jsonObject } catch (e: Exception) { return Rezultat.Napaka(null, "Neveljaven JSON") }
        napakaIzTelesa(o)?.let { return it }
        val izbira = ((o["choices"] as? JsonArray)?.firstOrNull() as? JsonObject) ?: return Rezultat.Napaka(null, "Prazen odgovor")
        val finishReason = (izbira["finish_reason"] as? JsonPrimitive)?.contentOrNull
        if (finishReason == "content_filter") return Rezultat.Zavrnjeno("content_filter")
        val besedilo = ((izbira["message"] as? JsonObject)?.get("content") as? JsonPrimitive)?.contentOrNull
        return if (besedilo.isNullOrEmpty()) Rezultat.Napaka(null, "Manjka besedilo") else Rezultat.Besedilo(besedilo, odrezano = finishReason == "length")
    }
}

class ClaudeOdjemalec(
    private val shramba: ShranjevalnikKljuca,
    private val osnovniNaslov: String = "https://api.anthropic.com",
    private val model: String = Ponudnik.CLAUDE.model,
    private val prenos: Prenos = JavaHttpPrenos(),
    /** Klicatelj caka na odgovor: manj razmisljanja. */
    private val hitro: Boolean = false,
) : PonudnikOdjemalec {
    var spanje: (Long) -> Unit = { Thread.sleep(it) }

    fun gradiTelo(zgodovina: List<Sporocilo>, sistemsko: String): String = buildJsonObject {
        put("model", model)
        put("max_tokens", 4096)
        // starejsi modeli (npr. Sonnet 4.5) polja effort ne poznajo in zahtevo zavrnejo
        if (hitro && IzbiraMozganov.generacijaModela(model) >= 4.6) put("output_config", buildJsonObject { put("effort", "low") })
        if (sistemsko.isNotEmpty()) put("system", sistemsko)
        put("messages", buildJsonArray {
            for (s in zgodovina) add(buildJsonObject {
                put("role", if (s.vloga == "model") "assistant" else "user")
                if (s.priponke.isEmpty()) put("content", s.besedilo)
                else put("content", buildJsonArray {
                    for (p in s.priponke) add(buildJsonObject {
                        put("type", if (p.vrsta == VrstaPriponke.PDF) "document" else "image")
                        put("source", buildJsonObject { put("type", "base64"); put("media_type", p.mime); put("data", p.base64) })
                    })
                    add(buildJsonObject { put("type", "text"); put("text", s.besedilo) })
                })
            })
        })
    }.toString()

    override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
        val kljuc = shramba.preberi() ?: return Rezultat.Napaka(null, "Manjka kljuc")
        val url = "${osnovniNaslov.trimEnd('/')}/v1/messages"
        val glave = mapOf("x-api-key" to kljuc.izpostavi(), "anthropic-version" to "2023-06-01")
        val r = posljiZPonovitvami(prenos, url, glave, gradiTelo(zgodovina, sistemsko), spanje, ::razberi)
        // Pregled 0250 (E-#7): kljuc nikoli v sporocilo napake (kot OpenAI zgoraj)
        return if (r is Rezultat.Napaka) Rezultat.Napaka(r.koda, r.sporocilo.replace(kljuc.izpostavi(), "••••")) else r
    }

    fun razberi(telo: String): Rezultat {
        val o = try { json.parseToJsonElement(telo).jsonObject } catch (e: Exception) { return Rezultat.Napaka(null, "Neveljaven JSON") }
        napakaIzTelesa(o)?.let { return it }
        val stopReason = (o["stop_reason"] as? JsonPrimitive)?.contentOrNull
        if (stopReason == "refusal") return Rezultat.Zavrnjeno("refusal")
        val besedilo = (o["content"] as? JsonArray)?.mapNotNull { (it as? JsonObject)?.takeIf { b -> (b["type"] as? JsonPrimitive)?.contentOrNull == "text" }?.get("text")?.jsonPrimitive?.contentOrNull }?.joinToString("")
        return if (besedilo.isNullOrEmpty()) Rezultat.Napaka(null, "Manjka besedilo") else Rezultat.Besedilo(besedilo, odrezano = stopReason == "max_tokens")
    }
}

/** Odjemalec za izbranega ponudnika; naslovi so vgrajeni (Grok: xAI). Model je samodejno izbran ali privzeti. */
fun ustvariOdjemalca(p: Ponudnik, shramba: ShranjevalnikKljuca, prenos: Prenos, model: String = p.model, hitro: Boolean = false): PonudnikOdjemalec = when (p) {
    Ponudnik.GEMINI -> GeminiOdjemalec(shramba, model = model, prenos = prenos)
    Ponudnik.OPENAI -> OpenAiOdjemalec(shramba, "https://api.openai.com", model, prenos)
    Ponudnik.CLAUDE -> ClaudeOdjemalec(shramba, model = model, prenos = prenos, hitro = hitro)
    Ponudnik.GROK -> OpenAiOdjemalec(shramba, "https://api.x.ai", model, prenos)
    Ponudnik.OPENROUTER -> OpenAiOdjemalec(shramba, "https://openrouter.ai/api", model, prenos, openRouter = true)
    // Vertex ne uporablja kljuca: odjemalca gradi aplikacija z zetonom Google (glej VertexOdjemalec).
    Ponudnik.VERTEX -> throw IllegalArgumentException("Vertex: uporabi VertexOdjemalec")
}
