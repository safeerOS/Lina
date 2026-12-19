package si.safeer.lina.asistent

import android.content.Context
import si.safeer.lina.samostojna.PredlogZnanja
import si.safeer.lina.samostojna.TrditevZnanja
import si.safeer.lina.samostojna.UcniGraf
import si.safeer.lina.samostojna.UcniGrafVir
import java.io.File

/**
 * Lokalna atomska shramba trajnega grafa znanja za Android asistentko (graf_znanja.json v filesDir).
 * Strogo samo za asistentko (nikoli dostopno tajnici / klicem).
 */
class UcniGrafShramba(private val c: Context) : UcniGrafVir {
    /** Skupen vsem primerkom: vsi pisejo isto datoteko. */
    private companion object { val zaklep = Any() }
    private val datoteka: File get() = File(c.filesDir, "graf_znanja.json")

    private val shramba by lazy { ZasebniZapisi.datoteka(c, "graf_znanja.json") }

    override fun trditve(): List<TrditevZnanja> = synchronized(zaklep) { runCatching { preberi() }.getOrDefault(emptyList()) }

    /** Izjema = datoteke ta hip ni mogoce prebrati (ni prazen graf). */
    private fun preberi(): List<TrditevZnanja> {
        val json = shramba.preberi() ?: return emptyList()
        return runCatching { UcniGraf.izJson(json) }.getOrDefault(emptyList())
    }

    override fun zapisi(predlogi: List<PredlogZnanja>) {
        if (predlogi.isEmpty()) return
        synchronized(zaklep) {
            runCatching {
                val trenutne = preberi()
                // pokvarjen graf: pred prepisom shrani varnostno kopijo
                if (trenutne.isEmpty() && datoteka.isFile && datoteka.length() > 0L) {
                    datoteka.copyTo(File(c.filesDir, "graf_znanja.pokvarjen.${System.currentTimeMillis()}.json"), overwrite = true)
                }
                shramba.shrani(UcniGraf.vJson(UcniGraf.posodobi(trenutne, predlogi, System.currentTimeMillis())))
            }
        }
    }

    fun pocisti() = synchronized(zaklep) {
        runCatching { datoteka.delete() }
    }
}
