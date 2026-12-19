package si.safeer.lina.asistent

import android.content.Context
import si.safeer.lina.samostojna.PogovorShramba

/** EN trajni pogovor na proces (zaslon pogovora in sinhronizacija delata nad istim objektom). */
object PogovorSkupni {
    @Volatile private var primerek: PogovorShramba? = null

    fun dobi(context: Context): PogovorShramba = primerek ?: synchronized(this) {
        primerek ?: PogovorShramba(ZasebniZapisi.datoteka(context, "pogovor_lastnika.json")).also { primerek = it }
    }
}
