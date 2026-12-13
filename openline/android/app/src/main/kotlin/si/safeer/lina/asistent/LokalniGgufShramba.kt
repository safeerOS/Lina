package si.safeer.lina.asistent

import android.app.ActivityManager
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import si.safeer.lina.samostojna.KatalogGguf
import si.safeer.lina.samostojna.KatalogGgufModel
import si.safeer.lina.samostojna.OcenaVelikosti
import si.safeer.lina.samostojna.RamProfil
import si.safeer.lina.samostojna.RamVarovalo
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Shramba nastavitev za offline lokalne mozgane (GGUF + lokalni motor na 127.0.0.1).
 * Nikoli ne hrani API kljucev in ni dostopna tajnici (klicem).
 */
object LokalniGgufShramba {
    private const val PREFS = "lina_offline_gguf"
    private const val KLJUC_VKLOP = "samodejni_preklop"
    private const val KLJUC_VGRAJENI = "vgrajeni_llama_dovoljen"
    private const val KLJUC_SODELOVANJE = "samodejno_sodelovanje"
    private const val KLJUC_VRATA = "lokalna_vrata"
    private const val KLJUC_MODEL = "izbrani_model"
    const val PRIVZETA_VRATA = 8080

    data class DatotekaGguf(val ime: String, val velikostMb: Long, val veljavnaGlava: Boolean, val ocena: OcenaVelikosti)

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun samodejniPreklop(c: Context): Boolean = prefs(c).getBoolean(KLJUC_VKLOP, false)
    fun nastaviSamodejniPreklop(c: Context, vklop: Boolean) = prefs(c).edit().putBoolean(KLJUC_VKLOP, vklop).apply()

    fun vgrajeniMotorDovoljen(c: Context): Boolean = prefs(c).getBoolean(KLJUC_VGRAJENI, false)
    fun nastaviVgrajeniMotorDovoljen(c: Context, vklop: Boolean) = prefs(c).edit().putBoolean(KLJUC_VGRAJENI, vklop).apply()

    fun samodejnoSodelovanje(c: Context): Boolean = prefs(c).getBoolean(KLJUC_SODELOVANJE, true)
    fun nastaviSamodejnoSodelovanje(c: Context, vklop: Boolean) = prefs(c).edit().putBoolean(KLJUC_SODELOVANJE, vklop).apply()

    /** Vrne najprimernejso veljavno .gguf datoteko v zasebni mapi Line, ki je znotraj varne meje RAM. */
    fun aktivnaDatotekaGguf(c: Context): File? {
        val profil = ramProfil(c)
        val izbrani = izbraniModel(c)
        val kandidati = mapaGguf(c).listFiles()
            ?.filter { it.isFile && it.name.endsWith(".gguf", ignoreCase = true) }
            ?.sortedByDescending { it.name.removeSuffix(".gguf").equals(izbrani, ignoreCase = true) }
            .orEmpty()
        for (f in kandidati) {
            val glava = ByteArray(4)
            val prebrano = runCatching { f.inputStream().use { it.read(glava) } }.getOrDefault(0)
            val mb = (f.length() / (1024L * 1024L)).coerceAtLeast(1L)
            if (prebrano == 4 && RamVarovalo.jeVeljavnaGlavaGguf(glava) && RamVarovalo.oceniModel(mb, profil) != OcenaVelikosti.PREVELIKO) {
                return f
            }
        }
        return null
    }

    fun vrata(c: Context): Int = prefs(c).getInt(KLJUC_VRATA, PRIVZETA_VRATA).coerceIn(1024, 65535)
    fun nastaviVrata(c: Context, v: Int) = prefs(c).edit().putInt(KLJUC_VRATA, v.coerceIn(1024, 65535)).apply()

    fun izbraniModel(c: Context): String = prefs(c).getString(KLJUC_MODEL, null).orEmpty().ifBlank { "local-gguf" }
    fun nastaviIzbraniModel(c: Context, ime: String) = prefs(c).edit().putString(KLJUC_MODEL, ime.trim().take(120)).apply()

    fun mapaGguf(c: Context): File = File(c.filesDir, "gguf").apply { mkdirs() }

    /** Prebere dejanski skupni in prosti RAM naprave (npr. Samsung S25 = 12 GB) in vrne varni RamProfil. */
    fun ramProfil(c: Context): RamProfil {
        val am = c.getSystemService(ActivityManager::class.java)
        val mi = ActivityManager.MemoryInfo()
        am?.getMemoryInfo(mi)
        val skupajMb = (mi.totalMem / (1024L * 1024L)).coerceAtLeast(1_024L)
        val prostoMb = (mi.availMem / (1024L * 1024L)).coerceAtLeast(0L)
        val jedra = Runtime.getRuntime().availableProcessors().coerceAtLeast(2)
        return RamVarovalo.izracunaj(skupajMb, prostoMb, jedra)
    }

    /** Seznam uvozenih .gguf datotek v mapi aplikacije z oceno glave in RAM varnosti. */
    fun seznamDatotek(c: Context): List<DatotekaGguf> {
        val profil = ramProfil(c)
        return mapaGguf(c).listFiles()
            ?.filter { it.isFile && it.name.endsWith(".gguf", ignoreCase = true) }
            ?.sortedBy { it.name.lowercase() }
            ?.map { f ->
                val glava = ByteArray(4)
                val prebrano = runCatching { f.inputStream().use { it.read(glava) } }.getOrDefault(0)
                val mb = (f.length() / (1024L * 1024L)).coerceAtLeast(1L)
                DatotekaGguf(f.name, mb, prebrano == 4 && RamVarovalo.jeVeljavnaGlavaGguf(glava), RamVarovalo.oceniModel(mb, profil))
            }
            .orEmpty()
    }

    /**
     * Uvozi .gguf datoteko prek SAF (samo veljavna magicna glava "GGUF" in varna velikost glede na RAM).
     * Vrne null ob uspehu, sicer slovensko/anglesko sporocilo napake.
     */
    fun uvoziIzUri(c: Context, uri: Uri, en: Boolean = false): String? {
        val cr = c.contentResolver
        var ime = "model.gguf"
        var velikost = -1L
        runCatching {
            cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cur ->
                if (cur.moveToFirst()) {
                    val iIme = cur.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val iVel = cur.getColumnIndex(OpenableColumns.SIZE)
                    if (iIme >= 0) cur.getString(iIme)?.let { ime = it }
                    if (iVel >= 0) velikost = cur.getLong(iVel)
                }
            }
        }
        val cistoIme = ime.replace(Regex("[^A-Za-z0-9._-]"), "_").let { if (it.endsWith(".gguf", ignoreCase = true)) it else "$it.gguf" }
        val profil = ramProfil(c)
        val maxDovoljenoMb = (profil.varnaMejaModelaMb * 125L) / 100L
        if (maxDovoljenoMb <= 0L) {
            return if (en) "Not enough free RAM (${profil.prostoMb} MB) to safely import a local GGUF model."
            else "Trenutno ni dovolj prostega RAM (${profil.prostoMb} MB) za varen uvoz lokalnega GGUF modela."
        }
        val maxDovoljenoBajtov = maxDovoljenoMb * 1024L * 1024L
        if (velikost > 0L) {
            val mb = (velikost + (1024L * 1024L) - 1L) / (1024L * 1024L)
            if (RamVarovalo.oceniModel(mb, profil) == OcenaVelikosti.PREVELIKO) {
                return if (en) "Model ($mb MB) exceeds the safe RAM limit (${profil.varnaMejaModelaMb} MB) for this device."
                else "Model ($mb MB) presega varno mejo RAM (${profil.varnaMejaModelaMb} MB) za to napravo (tveganje za prekinitev klicev)."
            }
        }
        val glava = ByteArray(4)
        val n = runCatching { cr.openInputStream(uri)?.use { it.read(glava) } ?: 0 }.getOrDefault(0)
        if (n < 4 || !RamVarovalo.jeVeljavnaGlavaGguf(glava)) {
            return if (en) "Selected file is not a valid GGUF model (missing GGUF header)."
            else "Izbrana datoteka ni veljaven GGUF model (manjka glava GGUF)."
        }
        val mapa = mapaGguf(c)
        val cilj = File(mapa, cistoIme)
        val zacasna = File(mapa, "$cistoIme.${System.nanoTime()}.tmp")
        var prevelika = false
        return runCatching {
            var skupajBajtov = 0L
            cr.openInputStream(uri)?.use { vhod ->
                zacasna.outputStream().use { izhod ->
                    val medpomnilnik = ByteArray(64 * 1024)
                    while (true) {
                        val prebrano = vhod.read(medpomnilnik)
                        if (prebrano < 0) break
                        skupajBajtov += prebrano
                        if (skupajBajtov > maxDovoljenoBajtov) {
                            prevelika = true
                            error("prevelika")
                        }
                        izhod.write(medpomnilnik, 0, prebrano)
                    }
                    izhod.flush()
                }
            } ?: error("ni toka")
            if (skupajBajtov < 4L) error("prazna")
            if (!zacasna.renameTo(cilj)) error("preimenovanje")
            null
        }.getOrElse {
            runCatching { zacasna.delete() }
            if (prevelika) {
                if (en) "Model exceeds the safe RAM limit (${profil.varnaMejaModelaMb} MB) during import."
                else "Model med uvozom presega varno mejo RAM (${profil.varnaMejaModelaMb} MB) za to napravo."
            } else {
                if (en) "Import failed: ${it.javaClass.simpleName}" else "Uvoz ni uspel: ${it.javaClass.simpleName}"
            }
        }
    }

    /**
     * Samodejno prenese priporoceni .gguf model za to napravo prek HTTPS (samo dovoljeni gostitelji HuggingFace),
     * sproti preverja magicno glavo "GGUF" in varno mejo RAM ter atomsko shrani v zasebno mapo Line.
     */
    fun prenesiModel(
        c: Context,
        model: KatalogGgufModel,
        onNapredek: (prenesenoMb: Long, skupajMb: Long) -> Unit,
        en: Boolean = false,
    ): String? {
        if (model.prenosUrl.isBlank()) return if (en) "Download URL is missing." else "Manjka povezava za prenos."
        val profil = ramProfil(c)
        val maxDovoljenoMb = (profil.varnaMejaModelaMb * 125L) / 100L
        if (maxDovoljenoMb <= 0L || RamVarovalo.oceniModel(model.velikostMb, profil) == OcenaVelikosti.PREVELIKO) {
            return if (en) "Not enough free RAM (${profil.prostoMb} MB) for ${model.ime}."
            else "Premalo prostega RAM (${profil.prostoMb} MB) za varen prenos ${model.ime}."
        }
        val maxBajtov = maxDovoljenoMb * 1024L * 1024L
        val mapa = mapaGguf(c)
        val cilj = File(mapa, "${model.id}.gguf")
        val zacasna = File(mapa, "${model.id}.${System.nanoTime()}.tmp")
        var prevelika = false
        var slabaGlava = false
        var napacnaVsota = false
        return runCatching {
            var trenutniUrl = URL(model.prenosUrl)
            var conn: HttpURLConnection? = null
            var skoki = 0
            try {
                while (true) {
                    if (trenutniUrl.protocol != "https" || !KatalogGguf.jeDovoljenGostiteljPrenosa(trenutniUrl.host)) {
                        error("nedovoljen-gostitelj")
                    }
                    conn = (trenutniUrl.openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = false
                        connectTimeout = 15_000
                        readTimeout = 30_000
                        requestMethod = "GET"
                    }
                    val koda = conn.responseCode
                    if (koda in 301..308) {
                        val lok = conn.getHeaderField("Location") ?: error("manjka-preusmeritev")
                        conn.disconnect()
                        conn = null
                        if (++skoki > 5) error("prevec-preusmeritev")
                        trenutniUrl = URL(trenutniUrl, lok)
                        continue
                    }
                    if (koda !in 200..299) error("http-$koda")
                    val skupajBajtov = conn.contentLengthLong.takeIf { it > 0L } ?: (model.velikostMb * 1024L * 1024L)
                    var preneseno = 0L
                    var zadnjiObvestiloMb = -1L
                    val glava = ByteArray(4)
                    var glavaN = 0
                    val povzetek = java.security.MessageDigest.getInstance("SHA-256")
                    conn.inputStream.use { vhod ->
                        zacasna.outputStream().use { izhod ->
                            val buf = ByteArray(64 * 1024)
                            while (true) {
                                val n = vhod.read(buf)
                                if (n < 0) break
                                if (glavaN < 4) {
                                    val kop = minOf(4 - glavaN, n)
                                    System.arraycopy(buf, 0, glava, glavaN, kop)
                                    glavaN += kop
                                    if (glavaN == 4 && !RamVarovalo.jeVeljavnaGlavaGguf(glava)) {
                                        slabaGlava = true
                                        error("slaba-glava")
                                    }
                                }
                                preneseno += n
                                if (preneseno > maxBajtov) {
                                    prevelika = true
                                    error("prevelika")
                                }
                                izhod.write(buf, 0, n)
                                povzetek.update(buf, 0, n)
                                val mb = preneseno / (1024L * 1024L)
                                if (mb != zadnjiObvestiloMb && (mb - zadnjiObvestiloMb >= 10L || mb == 0L)) {
                                    zadnjiObvestiloMb = mb
                                    onNapredek(mb, (skupajBajtov / (1024L * 1024L)).coerceAtLeast(1L))
                                }
                            }
                            izhod.flush()
                        }
                    }
                    if (glavaN < 4) {
                        slabaGlava = true
                        error("slaba-glava")
                    }
                    // E7: vsota se preveri PRED preimenovanjem; neujemanje ali nepripeta vsota = datoteka se zavrze
                    val vsota = povzetek.digest().joinToString("") { "%02x".format(it) }
                    if (!KatalogGguf.vsotaUjema(vsota, model.sha256)) {
                        napacnaVsota = true
                        error("napacna-vsota")
                    }
                    if (!zacasna.renameTo(cilj)) error("preimenovanje")
                    nastaviIzbraniModel(c, model.id)
                    break
                }
            } finally {
                conn?.disconnect()
            }
            null
        }.getOrElse {
            runCatching { zacasna.delete() }
            when {
                napacnaVsota -> if (en) "Downloaded file does not match the pinned checksum and was discarded." else "Prenesena datoteka se ne ujema s pripeto vsoto in je bila zavrzena."
                slabaGlava -> if (en) "Downloaded file is not a valid GGUF model." else "Prenesena datoteka ni veljaven GGUF model."
                prevelika -> if (en) "Download exceeded safe RAM limit (${profil.varnaMejaModelaMb} MB)." else "Prenos je presegel varno mejo RAM (${profil.varnaMejaModelaMb} MB)."
                else -> if (en) "Download failed: ${it.message ?: it.javaClass.simpleName}" else "Prenos ni uspel: ${it.message ?: it.javaClass.simpleName}"
            }
        }
    }
}
