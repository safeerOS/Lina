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
    private val zaklep = Any()
    private val datoteka: File get() = File(c.filesDir, "graf_znanja.json")

    override fun trditve(): List<TrditevZnanja> = synchronized(zaklep) {
        val f = datoteka
        if (!f.isFile) return emptyList()
        runCatching { UcniGraf.izJson(f.readText(Charsets.UTF_8)) }.getOrDefault(emptyList())
    }

    override fun zapisi(predlogi: List<PredlogZnanja>) {
        if (predlogi.isEmpty()) return
        synchronized(zaklep) {
            val trenutne = trditve()
            // pokvarjen ali neberljiv graf: pred prepisom shrani varnostno kopijo
            if (trenutne.isEmpty() && datoteka.isFile && datoteka.length() > 0L) {
                if (runCatching { datoteka.copyTo(File(c.filesDir, "graf_znanja.pokvarjen.${System.currentTimeMillis()}.json"), overwrite = true) }.isFailure) return
            }
            val nove = UcniGraf.posodobi(trenutne, predlogi, System.currentTimeMillis())
            val zacasna = File(c.filesDir, "graf_znanja.${System.nanoTime()}.tmp")
            runCatching {
                zacasna.writeText(UcniGraf.vJson(nove), Charsets.UTF_8)
                if (!zacasna.renameTo(datoteka)) {
                    datoteka.writeText(UcniGraf.vJson(nove), Charsets.UTF_8)
                    zacasna.delete()
                }
            }.onFailure {
                runCatching { zacasna.delete() }
            }
        }
    }

    fun pocisti() = synchronized(zaklep) {
        runCatching { datoteka.delete() }
    }
}
