package si.safeer.lina.asistent

import android.app.ActivityManager
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import si.safeer.lina.samostojna.OcenaVelikosti
import si.safeer.lina.samostojna.RamProfil
import si.safeer.lina.samostojna.RamVarovalo
import java.io.File

/**
 * Shramba nastavitev za offline lokalne mozgane (GGUF + lokalni motor na 127.0.0.1).
 * Nikoli ne hrani API kljucev in ni dostopna tajnici (klicem).
 */
object LokalniGgufShramba {
    private const val PREFS = "lina_offline_gguf"
    private const val KLJUC_VKLOP = "samodejni_preklop"
    private const val KLJUC_VRATA = "lokalna_vrata"
    private const val KLJUC_MODEL = "izbrani_model"
    const val PRIVZETA_VRATA = 8080

    data class DatotekaGguf(val ime: String, val velikostMb: Long, val veljavnaGlava: Boolean, val ocena: OcenaVelikosti)

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun samodejniPreklop(c: Context): Boolean = prefs(c).getBoolean(KLJUC_VKLOP, false)
    fun nastaviSamodejniPreklop(c: Context, vklop: Boolean) = prefs(c).edit().putBoolean(KLJUC_VKLOP, vklop).apply()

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
}
