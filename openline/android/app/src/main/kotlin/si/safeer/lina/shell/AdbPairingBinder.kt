package si.safeer.lina.shell

import android.os.IBinder

/**
 * Naloga 94, samo v lupini (uid shell): IAdbManager prek ServiceManager, kot scrcpy dostopa do sistemskih storitev.
 * AdbService enablePairingByQrCode/disablePairing preverita MANAGE_DEBUGGING (A14 403-418, A16 368-379), ki ga ima shell.
 * NEPREVERJENO na napravi (adb v seji 94 zavrnjen): ali so skriti razredi dosegljivi iz app_process in ali proizvajalec
 * (Samsung, OnePlus) metodi ohrani. Neuspeh = izjema; klicatelj seznanjanje zapre in ostane opomnik naloge 89.
 */
internal object AdbPairingBinder {
    private val manager: Any by lazy {
        val binder = Class.forName("android.os.ServiceManager")
            .getMethod("getService", String::class.java)
            .invoke(null, "adb") as IBinder? ?: error("adb service")
        Class.forName("android.debug.IAdbManager\$Stub")
            .getMethod("asInterface", IBinder::class.java)
            .invoke(null, binder) ?: error("IAdbManager")
    }

    fun open(serviceName: String, password: String) {
        manager.javaClass.getMethod("enablePairingByQrCode", String::class.java, String::class.java)
            .invoke(manager, serviceName, password)
    }

    fun close() {
        manager.javaClass.getMethod("disablePairing").invoke(manager)
    }
}
