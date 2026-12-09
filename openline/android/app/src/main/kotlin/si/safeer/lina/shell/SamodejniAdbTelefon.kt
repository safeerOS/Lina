package si.safeer.lina.shell

import android.content.Context
import android.content.pm.PackageManager
import android.provider.Settings
import android.util.Log
import si.safeer.lina.protocol.SamodejniAdb
import si.safeer.lina.transport.DeviceHealth
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Stikalo »Po ponovnem zagonu sama vklopi brezzicno odpravljanje napak« (lastnik 9. 12. 2026). Odlocitev je v
 * SamodejniAdb (protocol, preizkus). Klice ob zagonu telefona in ob vsakem novem omrezju.
 * NEPREVERJENO na napravi: ali Android po putInt res odpre vrata (na WP28 S je enak postopek deloval 1. 10. 2026 v adb-strazarju).
 */
object SamodejniAdbTelefon {
    private const val TAG = "SamodejniAdb"
    private const val SHRAMBA = "samodejni_adb"
    private const val K_VKLOP = "vklop"
    private const val CAKAJ_VRATA_MS = 5_000L
    private val tece = AtomicBoolean(false)

    private fun shramba(c: Context) = c.applicationContext.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)

    fun vklopljeno(c: Context): Boolean = shramba(c).getBoolean(K_VKLOP, false)

    fun imaDovoljenje(c: Context): Boolean = c.checkSelfPermission(SamodejniAdb.DOVOLJENJE) == PackageManager.PERMISSION_GRANTED

    /** Izven glavne niti. Vklop uspe samo, ce si Lina dovoljenje res podeli; vrne novo stanje stikala. */
    fun nastavi(c: Context, vklop: Boolean): Boolean {
        val ac = c.applicationContext
        if (vklop && !imaDovoljenje(ac)) runCatching { ShellLauncher.spremeniDovoljenje(ac, podeli = true) }
        val novo = vklop && imaDovoljenje(ac)
        shramba(ac).edit().putBoolean(K_VKLOP, novo).commit()
        // izklop: dovoljenje vrni (ce ADB ni dosegljiv, ostane, a ga Lina ne uporablja vec)
        if (!vklop && imaDovoljenje(ac)) runCatching { ShellLauncher.spremeniDovoljenje(ac, podeli = false) }
        if (novo) obDogodku(ac)
        return novo
    }

    /** Zagon telefona ali novo omrezje; ne blokira. */
    fun obDogodku(c: Context) {
        val ac = c.applicationContext
        if (!vklopljeno(ac) || !tece.compareAndSet(false, true)) return
        Thread({ try { runCatching { korak(ac) }.onFailure { Log.w(TAG, "samodejni ADB", it) } } finally { tece.set(false) } }, "lina-samodejni-adb").start()
    }

    private fun korak(c: Context) {
        val cr = c.contentResolver
        fun brezzicno() = runCatching { Settings.Global.getInt(cr, SamodejniAdb.NASTAVITEV) == 1 }.getOrDefault(false)
        when (SamodejniAdb.odloci(vklopljeno(c), imaDovoljenje(c), DeviceHealth.isOnWifi(c), brezzicno(), ShellClient(c).isRunning())) {
            SamodejniAdb.Dejanje.NIC -> return
            SamodejniAdb.Dejanje.VKLOPI_BREZZICNO -> {
                Settings.Global.putInt(cr, SamodejniAdb.NASTAVITEV, 1)
                Thread.sleep(CAKAJ_VRATA_MS)
                // nepotrjeno omrezje: Android ga takoj izklopi; ne silimo
                if (!brezzicno()) return
            }
            SamodejniAdb.Dejanje.ZAZENI_POMOCNIKA -> Unit
        }
        ShellLauncher.ensureRunning(c)
    }
}
