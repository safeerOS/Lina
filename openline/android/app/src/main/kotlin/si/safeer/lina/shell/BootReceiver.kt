package si.safeer.lina.shell

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import si.safeer.lina.transport.GatewayConnectionService

/**
 * Po zagonu telefona samo znova odpre povezavo do streznika.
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
        // 0.2.44 Z1: lupina se zazene tudi po ponovnem zagonu telefona (brez nje Lina ne bi prevzela nobenega klica);
        // brez Wi-Fi ali seznanitve ensureRunning ne naredi nic, klici ostanejo na telefonu (REFUSE).
        Thread { runCatching { ShellLauncher.ensureRunning(app) } }.start()
    }

    private companion object {
        val HANDLED = setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)
    }
}
