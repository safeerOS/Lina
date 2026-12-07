package si.safeer.lina.shell

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import si.safeer.lina.transport.GatewayConnectionService

/**
 * Po zagonu telefona znova odpre povezavo do streznika in poskusi zagnati lupino (uspe le, ce je brezzicno odpravljanje napak ze vklopljeno).
 * Po posodobitvi aplikacije se lupina znova zazene: stara nosi staro konfiguracijo.
 * Ni tcpip 5555, ni podelitve pravic in ni vklopa brezzicnega odpravljanja napak.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action !in HANDLED) return
        val app = context.applicationContext
        GatewayConnectionService.start(app)
        // Naloga 89: po ponovnem zagonu je brezzicno odpravljanje napak pogosto izklopljeno; uporabnik izve takoj.
        AdbKeyWatch.obZagonu(app)
        TajnicaZdravje.obZagonu(app)
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            Thread { runCatching { ShellLauncher.ensureRunning(app) } }.start()
        } else {
            // Lastnik 7. 12. 2026: po zagonu telefona naj pomocnik stece sam, cim je brezzicno odpravljanje napak dosegljivo.
            runCatching { ShellClient(app).forgetDetach() }
            ShellLauncher.zazeniCeNeTece(app)
        }
    }

    private companion object {
        val HANDLED = setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)
    }
}
