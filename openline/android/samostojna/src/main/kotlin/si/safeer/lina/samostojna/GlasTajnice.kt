package si.safeer.lina.samostojna

import java.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * Glas odgovorov med neprekinjenim poslusanjem (lastnik 20. 12. 2026: »lina dolgo govori ko ze jaz želim dati ukaz«, »glas kot tajnica«).
 * Na glas gre samo prva ena ali dve povedi (najvec [NAJVEC_ZNAKOV_GOVORA] znakov), celoten odgovor ostane v klepetu.
 * Glas je Gemini TTS Kore kot pri tajnici na racunalniku (src/lib/lina/glas.ts); ob vsaki napaki sistemski glas.
 */
const val NAJVEC_ZNAKOV_GOVORA = 220

/** Model kot namizni glas.ts (GLAS_MODEL); na Vertexu izmerjen na racunalniku 10. 11. 2026. */
const val GLAS_MODEL = "gemini-2.5-flash-tts"
/**
 * Ime istega modela v predogledu na Gemini API s kljucem; poskusi se, ce [GLAS_MODEL] s kljucem ne odgovori.
 * shortcut: nobeno ime s kljucem ni izmerjeno s telefona; napaka = naslednja pot ali sistemski glas, ne tisina.
 */
const val GLAS_MODEL_PREDOGLED = "gemini-2.5-flash-preview-tts"
const val GLAS_IME = "Kore"

/** Isto navodilo kot NAVODILO_SLOGA_HITREJE v glas.ts (lastnik 11. in 14. 11. 2026: slovenski naglas, malo hitreje). */
private const val NAVODILO_SLOGA = "Say the following in standard literary Slovenian with a Slovenian accent, not Croatian or Serbian; " +
    "pronounce l at the end of a word or before a consonant as u, and v before a consonant as u, use the Slovenian schwa, " +
    "at a natural, slightly faster pace, calm, without dramatization"
/** SEME_SINTEZE v glas.ts: isti stavek zveni vsakic enako. */
private const val SEME = 42
private val PROJEKT = Regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$")

// Konec povedi: locilo, nato presledek in velika zacetnica (lahko za narekovajem) ali alineja. »20. 12.«, »ob 8. uri« niso konec.
private val KONEC_POVEDI = Regex("""[.!?…]+(?=\s+(?:["»„“'(]?\p{Lu}|[•\-–]))""")
private val OKRAJSAVE = setOf("npr", "ipd", "itd", "oz", "tj", "t.i", "dr", "mag", "ga", "gdč", "g", "št", "tel", "prof", "ing", "sv", "mr", "mrs", "ms", "st", "vs", "e.g", "i.e")

/** Vse povedi besedila (presledki in vrstice zdruzeni). */
fun razdeliNaPovedi(besedilo: String): List<String> {
    val b = besedilo.replace(Regex("\\s+"), " ").trim()
    if (b.isEmpty()) return emptyList()
    val povedi = mutableListOf<String>()
    var zacetek = 0
    for (m in KONEC_POVEDI.findAll(b)) {
        if (m.range.first < zacetek) continue
        val zadnjaBeseda = b.substring(zacetek, m.range.first).substringAfterLast(' ').lowercase()
        if (zadnjaBeseda in OKRAJSAVE) continue
        povedi += b.substring(zacetek, m.range.last + 1).trim()
        zacetek = m.range.last + 1
    }
    b.substring(zacetek).trim().takeIf { it.isNotEmpty() }?.let { povedi += it }
    return povedi
}

/** Kar Lina pove na glas: prva poved, druga samo, ce obe skupaj ne presezeta [najvec]; predolga prva se odreze na besedi s »…«. */
fun kratkoZaGovor(besedilo: String, najvec: Int = NAJVEC_ZNAKOV_GOVORA): String {
    val povedi = razdeliNaPovedi(besedilo).filter { it.any(Char::isLetterOrDigit) }
    val prva = povedi.firstOrNull() ?: return ""
    if (prva.length > najvec) {
        val rez = prva.take(najvec - 1).substringBeforeLast(' ').trimEnd(',', ';', ':', ' ', '-', '–')
        return "$rez…"
    }
    val druga = povedi.getOrNull(1)
    return if (druga != null && prva.length + 1 + druga.length <= najvec) "$prva $druga" else prva
}

/**
 * Vprasanje racunalnika za govor: CELO besedilo (brez oznake 💻) ali null, ce je daljse od [najvec] ali vsebuje vec vprasanj - takrat
 * ostane na zaslonu. Nikoli ne skrajsuje: lastnik mora slisati vse, preden glasovni odgovor velja kot navodilo (pregled 20. 12. 2026).
 */
fun vprasanjeZaGovor(besedilo: String, najvec: Int = NAJVEC_ZNAKOV_GOVORA): String? {
    val t = besediloBrezMarkdowna(besedilo).trimStart { !it.isLetterOrDigit() }.replace(Regex("\\s+"), " ").trim()
    return t.takeIf { it.isNotEmpty() && it.length <= najvec && it.count { c -> c == '?' } <= 1 }
}

class ZahtevaGlasu(val url: String, val glave: Map<String, String>, val telo: String)

/** Telo kot teloGlasu v glas.ts: »{navodilo}: {besedilo}«, samo zvok, seme, sl-SI, glas Kore. */
fun teloGlasuTajnice(besedilo: String): String = buildJsonObject {
    putJsonArray("contents") {
        add(buildJsonObject {
            put("role", "user")
            putJsonArray("parts") { add(buildJsonObject { put("text", "$NAVODILO_SLOGA: ${besedilo.trim()}") }) }
        })
    }
    putJsonObject("generationConfig") {
        putJsonArray("responseModalities") { add(JsonPrimitive("AUDIO")) }
        put("seed", SEME)
        putJsonObject("speechConfig") {
            put("languageCode", "sl-SI")
            putJsonObject("voiceConfig") { putJsonObject("prebuiltVoiceConfig") { put("voiceName", GLAS_IME) } }
        }
    }
}.toString()

/** Kljuc Gemini samo v glavi x-goog-api-key (naslov gre v izjeme in dnevnike); kljuc drugega ponudnika nikoli Googlu. */
fun zahtevaGlasuKljuc(kljuc: String, besedilo: String, model: String = GLAS_MODEL): ZahtevaGlasu? {
    if (!si.safeer.lina.samostojna.live.jeKljucGoogleApi(kljuc)) return null
    return ZahtevaGlasu("https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent",
        mapOf("x-goog-api-key" to kljuc), teloGlasuTajnice(besedilo))
}

/** Pot Vertex kot naslovGlasu v glas.ts; ID projekta se preveri, da ne more spremeniti poti. */
fun zahtevaGlasuVertex(projekt: String, zeton: String, besedilo: String): ZahtevaGlasu? {
    if (!PROJEKT.matches(projekt)) return null
    return ZahtevaGlasu("https://aiplatform.googleapis.com/v1beta1/projects/$projekt/locations/global/publishers/google/models/$GLAS_MODEL:generateContent",
        mapOf("Authorization" to "Bearer $zeton"), teloGlasuTajnice(besedilo))
}

/** PCM 16-bit mono 24 kHz iz odgovora; druga oblika, brez zvoka ali pokvarjen JSON = null (rezerva, ne popacen glas). */
fun pcmIzOdgovoraGlasu(telo: String): ByteArray? = runCatching {
    val deli = Json.parseToJsonElement(telo).jsonObject["candidates"]?.jsonArray?.firstOrNull()?.jsonObject
        ?.get("content")?.jsonObject?.get("parts")?.jsonArray ?: return null
    val ven = java.io.ByteArrayOutputStream()
    for (d in deli) {
        val podatek = (d as? JsonObject)?.get("inlineData")?.jsonObject ?: continue
        val vrsta = podatek["mimeType"]?.jsonPrimitive?.content.orEmpty().lowercase()
        if (!vrsta.startsWith("audio/l16") || !Regex("rate=24000\\b").containsMatchIn(vrsta)) return null
        ven.write(Base64.getDecoder().decode(podatek["data"]?.jsonPrimitive?.content ?: return null))
    }
    ven.toByteArray().takeIf { it.isNotEmpty() }
}.getOrNull()

/**
 * Vrsta izrekov z glasom Kore; vse metode na glavni niti. Odgovor se razdeli na povedi, vsaka gre v sintezo hkrati ([vOzadju]),
 * predvaja se v vrstnem redu. Ce katera ne uspe ali rok [rokMs] potece, cel odgovor pove [rezerva] (sistemski glas), da se glasova ne mesata.
 * [govori] je true od [povej] do konca predvajanja (tudi med sintezo), da mikrofon ne slisi Line. [naKoncu]: vrsta je prazna.
 */
class VrstaGovora(
    private val sinteza: (String) -> ByteArray?,
    /** Prvi del izvede na delovni niti, drugega z njegovim izidom na glavni niti. */
    private val vOzadju: (() -> ByteArray?, (ByteArray?) -> Unit) -> Unit,
    private val zakasni: (Long, () -> Unit) -> Unit,
    /** Zacne predvajanje in vrne true; konec poklice na glavni niti, ko je zvok res odigran. false = rezerva. */
    private val predvajaj: (ByteArray, () -> Unit) -> Boolean,
    private val rezerva: (String, () -> Unit) -> Unit,
    private val naKoncu: () -> Unit,
    private val rokMs: Long = 6_000,
) {
    private val vrsta = ArrayDeque<String>()
    private var rod = 0
    private var aktiven = false
    private var zaprt = false

    fun govori(): Boolean = aktiven || vrsta.isNotEmpty()

    fun povej(besedilo: String) {
        val b = besedilo.trim()
        if (b.isEmpty() || zaprt) return
        vrsta.addLast(b)
        if (!aktiven) naslednji()
    }

    /** Takoj tiho, vrsta prazna; zamujeni rezultati in konci se prezrejo. [naKoncu] se ne poklice. */
    fun utihni() {
        vrsta.clear()
        rod++
        aktiven = false
    }

    fun zapri() {
        zaprt = true
        utihni()
    }

    private fun naslednji() {
        val b = vrsta.removeFirstOrNull() ?: run { aktiven = false; naKoncu(); return }
        aktiven = true
        val r = ++rod
        val povedi = razdeliNaPovedi(b).ifEmpty { listOf(b) }
        val zvoki = arrayOfNulls<ByteArray>(povedi.size)
        var prejetih = 0
        var odloceno = false
        fun koncaj() { if (r == rod) naslednji() }
        fun vRezervo() {
            if (r != rod || odloceno) return
            odloceno = true
            rezerva(b, ::koncaj)
        }
        povedi.forEachIndexed { i, p ->
            vOzadju({ runCatching { sinteza(p) }.getOrNull() }) { pcm ->
                if (r != rod || odloceno) return@vOzadju
                if (pcm == null) { vRezervo(); return@vOzadju }
                zvoki[i] = pcm
                if (++prejetih < povedi.size) return@vOzadju
                odloceno = true
                val vse = java.io.ByteArrayOutputStream().apply { zvoki.forEach { write(it!!) } }.toByteArray()
                if (!predvajaj(vse, ::koncaj)) { odloceno = false; vRezervo() }
            }
        }
        zakasni(rokMs) { vRezervo() }
    }
}

/**
 * Lastnik 20. 12. 2026: »lina govori samo če odgovarja ali sprašuje uporabnika«. Obvestilo racunalnika gre na glas samo kot koncni izid
 * (✅ / ⚠️) ali vprasanje lastniku; sprotni koraki (»💻 …«) in stanja (»sprejel nalogo«) ostanejo tiho v klepetu.
 */
fun naGlasObvestilo(besedilo: String): Boolean {
    val b = besedilo.trim()
    if (b.isEmpty()) return false
    // vprasanje racunalnika je vprasanje lastniku (lastnik 20. 12. 2026 popoldne: pogovor med nalogo) - takoj na glas
    if (b.startsWith("💻")) return b.contains('?')
    return b.startsWith("✅") || b.startsWith("⚠️") || b.contains('?')
}

/**
 * Sprotni napredek racunalnika na glas (po zgledu OpenSky, ki pove vsak korak): samo med tekoco nalogo in neprekinjenim
 * poslusanjem, najvec enkrat na [razmikMs], da mikrofon (zaprt med govorom) ne zamudi lastnika. Ura je vhod (preizkusi).
 */
class GlasNapredka(private val razmikMs: Long = 15_000) {
    private var zadnji = Long.MIN_VALUE / 2

    fun lahko(besedilo: String, zdajMs: Long, dela: Boolean, poslusa: Boolean): Boolean {
        val b = besedilo.trim()
        if (!dela || !poslusa || !b.startsWith("💻") || b.length < 6 || zdajMs - zadnji < razmikMs) return false
        zadnji = zdajMs
        return true
    }

    fun ponastavi() { zadnji = Long.MIN_VALUE / 2 }
}
