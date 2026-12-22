package si.safeer.lina.telecom

import android.annotation.SuppressLint
import android.content.Context
import android.telephony.TelephonyManager
import kotlin.math.abs

/**
 * Drzava, v kateri je telefon (lastnik 22. 12. 2026): v tujini Lina ne zavrne njenih stevilk, ker center za klic v sili poklice nazaj z njih. Pove
 * jo omrezje, ne kartica SIM ali jezik; dovoljenje ni potrebno. Podatek ostane na telefonu.
 */
object KrajTelefona {
    private const val PREFS = "lina_kraj"
    private const val DRZAVE = "drzave"
    private const val CAS = "cas"
    private const val VELJA_MS = 24 * 60 * 60 * 1000L

    /** ISO 3166 vseh omrezij telefona. Brez omrezja (letalski nacin, menjava ob meji) velja zadnje znano v 24 urah; vsak klic si ga zapomni. */
    fun drzave(context: Context): List<String> {
        val p = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val zdaj = System.currentTimeMillis()
        val drzave = izOmrezja(context)
        if (drzave.isNotEmpty()) p.edit().putString(DRZAVE, drzave.joinToString(",")).putLong(CAS, zdaj).apply()
        else if (abs(zdaj - p.getLong(CAS, 0L)) < VELJA_MS) return p.getString(DRZAVE, null).orEmpty().split(',')
        return drzave
    }

    @SuppressLint("NewApi") // Android 10 branja po karticah nima (NoSuchMethodError): samo privzeta
    private fun izOmrezja(context: Context): List<String> {
        val t = context.getSystemService(TelephonyManager::class.java) ?: return emptyList()
        return runCatching { (0 until t.activeModemCount).map { t.getNetworkCountryIso(it) } }
            .recoverCatching { listOf(t.networkCountryIso) }.getOrDefault(emptyList()).filter { it?.length == 2 }
    }
}
