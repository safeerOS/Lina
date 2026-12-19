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
        // 0.2.44 Z1: lupina se poskusi zagnati tudi po ponovnem zagonu telefona. Brez Wi-Fi (ob zagonu pogosto se ni povezan) ali
        // seznanitve ensureRunning ne naredi nic (NeedsWifi): to NI dokazano, da lupina po zagonu res tece; klici ostanejo na telefonu (REFUSE).
        // goAsync: proces ne sme biti ubit, ko onReceive vrne.
        // ECC #5: sprejemnik ima omejen cas; finish() najkasneje po 8 s (pod mejo 10 s za oddajanje v ospredju; zagon lupine tece naprej v svoji niti)
        val ostalo = goAsync()
        val koncano = java.util.concurrent.atomic.AtomicBoolean(false)
        val koncaj = { if (koncano.compareAndSet(false, true)) ostalo.finish() }
        Thread { try { runCatching { ShellLauncher.ensureRunning(app) } } finally { koncaj() } }.start()
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ koncaj() }, 8_000L)
    }

    private companion object {
        val HANDLED = setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)
    }
}
