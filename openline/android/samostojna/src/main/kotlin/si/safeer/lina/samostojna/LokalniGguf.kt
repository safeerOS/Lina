package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * Offline lokalni mozgani (vzorec off-grid-ai OGAM, MIT):
 * 1) RAM varovalo pred OOM (pusti dovolj rezerve za One UI / klicalnik v ozadju - na S25 z 12 GB RAM je zlata sredina 3B-4B Q4_K_M),
 * 2) preverjanje GGUF datotek (magicna glava "GGUF" + velikost znotraj varne meje RAM),
 * 3) samodejni preklop na lokalni motor na 127.0.0.1 (samo loopback, nikoli v omrezje), ko oblačni ponudnik pade zaradi izpada interneta.
 * Strogo samo za asistentko (nikoli za tajnico / klice).
 */
data class RamProfil(
    val skupajMb: Long,
    val prostoMb: Long,
    val varnaMejaModelaMb: Long,
    val priporoceniRazred: String,
    val priporoceniKvCache: String,
    val priporoceneNiti: Int,
)

enum class OcenaVelikosti { VARNO, OPOZORILO, PREVELIKO }

data class KatalogGgufModel(
    val id: String,
    val ime: String,
    val kvantizacija: String,
    val velikostMb: Long,
    val minRamMb: Long,
    val opisSl: String,
    val opisEn: String,
    val prenosUrl: String = "",
    /** E7: SHA-256 (hex, 64 znakov) datoteke na pripeti reviziji; prazno = ni pripeto (prenos se zavrne v katalogu s preizkusom). */
    val sha256: String = "",
)

object RamVarovalo {
    /** Rezerva za sistem (One UI) in ozadne storitve klicalnika (GatewayConnectionService), da Android ne ubije procesa. */
    private const val REZERVA_SISTEMA_MB = 2_048L
    private const val MIN_VARNA_MEJA_MB = 700L
    private const val MAX_VARNA_MEJA_MB = 4_200L

    /** Izracuna varno mejo GGUF modela ter profil KV-cache in niti glede na RAM in jedra naprave. */
    fun izracunaj(skupajRamMb: Long, prostoRamMb: Long, jedraCpu: Int): RamProfil {
        val skupaj = skupajRamMb.coerceAtLeast(1_024L)
        val prosto = prostoRamMb.coerceIn(0L, skupaj)
        // Na 12 GB S25: (12288 * 0.30) = ~3686 MB, strogo omejeno tudi s prostim RAM minus rezerva za sistem in klice.
        val izSkupnega = (skupaj * 30L) / 100L
        val izProstega = (prosto - REZERVA_SISTEMA_MB).coerceAtLeast(0L)
        val mejaPoSkupnem = when {
            skupaj >= 10_000L -> minOf(MAX_VARNA_MEJA_MB, izSkupnega)
            skupaj >= 7_000L -> minOf(2_200L, izSkupnega)
            else -> minOf(1_200L, izSkupnega).coerceAtLeast(MIN_VARNA_MEJA_MB)
        }
        val varna = minOf(mejaPoSkupnem, izProstega)
        val razred = when {
            varna >= 2_600L -> "3B–4B Q4_K_M"
            varna >= 1_600L -> "1.5B–3B Q4_K_M"
            else -> "1B–1.5B Q4_K_M"
        }
        val kv = if (varna >= 2_400L) "q8_0" else "q4_0"
        val niti = (jedraCpu / 2).coerceIn(2, 6)
        return RamProfil(
            skupajMb = skupaj,
            prostoMb = prosto,
            varnaMejaModelaMb = varna,
            priporoceniRazred = razred,
            priporoceniKvCache = kv,
            priporoceneNiti = niti,
        )
    }

    /** Oceni, ali je GGUF datoteka velikosti [velikostMb] varna za podani [profil] (brez tveganja OOM za klicalnik). */
    fun oceniModel(velikostMb: Long, profil: RamProfil): OcenaVelikosti = when {
        velikostMb <= 0L -> OcenaVelikosti.PREVELIKO
        velikostMb <= profil.varnaMejaModelaMb -> OcenaVelikosti.VARNO
        velikostMb <= (profil.varnaMejaModelaMb * 125L) / 100L -> OcenaVelikosti.OPOZORILO
        else -> OcenaVelikosti.PREVELIKO
    }

    /** Preveri 4-bajtno magicno glavo datoteke GGUF ("GGUF" = 0x47 0x47 0x55 0x46). */
    fun jeVeljavnaGlavaGguf(prviBajti: ByteArray): Boolean =
        prviBajti.size >= 4 &&
            prviBajti[0] == 0x47.toByte() &&
            prviBajti[1] == 0x47.toByte() &&
            prviBajti[2] == 0x55.toByte() &&
            prviBajti[3] == 0x46.toByte()
}

/** Priporoceni lokalni modeli za telefone (na Samsung S25 z 12 GB RAM sta optimalna 3B-4B Q4_K_M). */
object KatalogGguf {
    val MODELI: List<KatalogGgufModel> = listOf(
        KatalogGgufModel(
            id = "gemma-3-4b-it-q4_k_m",
            ime = "Gemma 3 4B (Q4_K_M)",
            kvantizacija = "Q4_K_M",
            velikostMb = 2_550L,
            minRamMb = 10_000L,
            opisSl = "Zlata sredina za S25 (12 GB RAM): odlicna slovenscina, hiter odziv, nizko gretje.",
            opisEn = "Sweet spot for S25 (12 GB RAM): strong multilingual quality, fast, low heat.",
            // E7: pripeto na revizijo (ne veja main) + SHA-256 iz HuggingFace API (13. 12. 2026)
            prenosUrl = "https://huggingface.co/unsloth/gemma-3-4b-it-GGUF/resolve/5a3566e716d80f709ed7b79817eaf7733d2a1fce/gemma-3-4b-it-Q4_K_M.gguf",
            sha256 = "04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19",
        ),
        KatalogGgufModel(
            id = "qwen2.5-3b-instruct-q4_k_m",
            ime = "Qwen 2.5 3B Instruct (Q4_K_M)",
            kvantizacija = "Q4_K_M",
            velikostMb = 2_050L,
            minRamMb = 8_000L,
            opisSl = "Zelo zanesljiv pri strukturiranih ukazih (zapiski, koledar, opomniki) in kodi.",
            opisEn = "Very reliable for structured tool commands (notes, calendar, reminders) and code.",
            // E7: pripeto na revizijo (ne veja main) + SHA-256 iz HuggingFace API (13. 12. 2026)
            prenosUrl = "https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/7dabda4d13d513e3e842b20f0d435c732f172cbe/qwen2.5-3b-instruct-q4_k_m.gguf",
            sha256 = "626b4a6678b86442240e33df819e00132d3ba7dddfe1cdc4fbb18e0a9615c62d",
        ),
        KatalogGgufModel(
            id = "llama-3.2-3b-instruct-q4_k_m",
            ime = "Llama 3.2 3B Instruct (Q4_K_M)",
            kvantizacija = "Q4_K_M",
            velikostMb = 2_020L,
            minRamMb = 8_000L,
            opisSl = "Hiter splosni pogovor in povzetki brez interneta.",
            opisEn = "Fast general chat and summaries without internet.",
            // E7: pripeto na revizijo (ne veja main) + SHA-256 iz HuggingFace API (13. 12. 2026)
            prenosUrl = "https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/5ab33fa94d1d04e903623ae72c95d1696f09f9e8/Llama-3.2-3B-Instruct-Q4_K_M.gguf",
            sha256 = "6c1a2b41161032677be168d354123594c0e6e67d2b9227c84f296ad037c728ff",
        ),
        KatalogGgufModel(
            id = "qwen2.5-1.5b-instruct-q4_k_m",
            ime = "Qwen 2.5 1.5B Instruct (Q4_K_M)",
            kvantizacija = "Q4_K_M",
            velikostMb = 1_050L,
            minRamMb = 6_000L,
            opisSl = "Ultra-lahek model za telefone z manj RAM ali za najdaljso baterijo.",
            opisEn = "Ultra-light model for lower-RAM phones or maximum battery life.",
            // E7: pripeto na revizijo (ne veja main) + SHA-256 iz HuggingFace API (13. 12. 2026)
            prenosUrl = "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf",
            sha256 = "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
        ),
    )

    /** E7: primerjava vsote prenesene datoteke s pripeto (neobcutljivo na velikost crk); prazna pripeta vsota NIKOLI ne ujema. */
    fun vsotaUjema(izracunana: String, pripeta: String): Boolean =
        pripeta.length == 64 && izracunana.length == 64 && izracunana.equals(pripeta, ignoreCase = true)

    fun priporoceniZa(profil: RamProfil): List<KatalogGgufModel> =
        MODELI.filter { RamVarovalo.oceniModel(it.velikostMb, profil) == OcenaVelikosti.VARNO }

    /** Dovoljeni HTTPS gostitelji za samodejni prenos uradnih .gguf datotek (preverjeno ob vsakem preusmerjanju). */
    fun jeDovoljenGostiteljPrenosa(gostitelj: String): Boolean {
        val g = gostitelj.trim().lowercase()
        return g == "huggingface.co" || g == "hf.co" || g.endsWith(".huggingface.co") || g.endsWith(".hf.co") || g.endsWith(".xethub.hf.co")
    }
}

/**
 * Lokalni OpenAI-zdruzljivi odjemalec STROGO za loopback 127.0.0.1 (npr. lokalni llama.cpp / llama-server na telefonu).
 * Nikoli ne posilja zahtev na zunanji naslov; brez kljuca API; rok je krajsi, da ne zadrzuje vmesnika.
 */
class LokalniMotorOdjemalec(
    private val vrata: () -> Int,
    private val imeModela: () -> String = { "local-gguf" },
    private val prenos: Prenos = JavaHttpPrenos(),
    private val rokMs: Long = 30_000L,
) : PonudnikOdjemalec {
    private val json = Json { ignoreUnknownKeys = true }

    fun veljavnaVrata(v: Int): Boolean = v in 1024..65535

    fun gradiTelo(zgodovina: List<Sporocilo>, sistemsko: String, model: String): String = buildJsonObject {
        put("model", model.ifBlank { "local-gguf" })
        put("max_tokens", 1024)
        put("temperature", 0.2)
        put("messages", buildJsonArray {
            if (sistemsko.isNotEmpty()) add(buildJsonObject { put("role", "system"); put("content", sistemsko) })
            for (s in zgodovina) add(buildJsonObject {
                put("role", if (s.vloga == "model") "assistant" else "user")
                put("content", s.besedilo)
            })
        })
    }.toString()

    override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
        if (zgodovina.any { it.priponke.isNotEmpty() }) {
            return Rezultat.Napaka(null, "Lokalni offline model ne podpira priponk (slike/PDF).")
        }
        val v = vrata()
        if (!veljavnaVrata(v)) return Rezultat.Napaka(null, "Neveljavna lokalna vrata")
        val url = "http://127.0.0.1:$v/v1/chat/completions"
        val odg = try {
            prenos.post(url, emptyMap(), gradiTelo(zgodovina, sistemsko, imeModela()), rokMs)
        } catch (e: Exception) {
            return Rezultat.Napaka(null, "Lokalni motor ni dosegljiv (${e.javaClass.simpleName})")
        }
        if (odg.koda !in 200..299) return Rezultat.Napaka(odg.koda, "Lokalni motor je vrnil HTTP ${odg.koda}")
        val o = try { json.parseToJsonElement(odg.telo).jsonObject } catch (_: Exception) { return Rezultat.Napaka(null, "Neveljaven JSON lokalnega motorja") }
        val izbira = ((o["choices"] as? JsonArray)?.firstOrNull() as? JsonObject) ?: return Rezultat.Napaka(null, "Prazen odgovor lokalnega motorja")
        val finishReason = (izbira["finish_reason"] as? JsonPrimitive)?.contentOrNull
        val besedilo = ((izbira["message"] as? JsonObject)?.get("content") as? JsonPrimitive)?.contentOrNull
        return if (besedilo.isNullOrEmpty()) Rezultat.Napaka(null, "Manjka besedilo")
        else Rezultat.Besedilo(besedilo, odrezano = finishReason == "length")
    }
}

/**
 * Ovojnica okoli glavnega (oblacnega) odjemalca: kadar glavni klic pade zaradi izpada omrezja (brez HTTP kode, tj. offline/letalski nacin/brez signala),
 * samodejno preklopi na lokalni offline motor (127.0.0.1) in uporabniku posteno oznaci, da je odgovoril lokalni model.
 * Napake kljuca (401/403/402) ali zavrnitve vsebine se NE preklopijo tiho.
 */
class OfflineRezervaOdjemalec(
    private val glavni: PonudnikOdjemalec,
    private val lokalni: PonudnikOdjemalec,
    private val vklopljen: () -> Boolean,
    private val imeLokalnega: () -> String = { "lokalni GGUF" },
    private val oznaka: (String) -> String = { "(Odgovoril lokalni offline model: $it.)" },
) : PonudnikOdjemalec, NalogaObrata {
    @Volatile
    var zadnjiIzLokalnega: Boolean = false
        private set

    override fun nastaviNalogo(r: Razvrstitev?) {
        (glavni as? NalogaObrata)?.nastaviNalogo(r)
    }

    override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
        zadnjiIzLokalnega = false
        val r = glavni.poslji(zgodovina, sistemsko)
        // Samo ob omreznem izpadu (koda == null, ne 401/403/402/429), brez priponk in ob vklopljenem offline preklopu poskusimo lokalni motor.
        return if (r is Rezultat.Napaka && r.koda == null) lokalno(zgodovina, sistemsko) ?: r else r
    }

    /** Oznacen odgovor lokalnega modela; null = izklopljen, priponke ali ne odgovori. */
    internal fun lokalno(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat.Besedilo? {
        if (!vklopljen() || zgodovina.any { it.priponke.isNotEmpty() }) return null
        val l = lokalni.poslji(zgodovina, sistemsko) as? Rezultat.Besedilo ?: return null
        zadnjiIzLokalnega = true
        return if (l.odrezano) l else Rezultat.Besedilo(l.besedilo + "\n\n" + oznaka(imeLokalnega()), odrezano = false)
    }
}
