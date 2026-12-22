package si.safeer.lina.telecom

import android.content.Context
import android.telecom.Call
import android.telephony.TelephonyManager
import si.safeer.lina.protocol.EmergencyLock
import si.safeer.lina.protocol.TakeoverPhase
import si.safeer.lina.protocol.TakeoverPolicy
import si.safeer.lina.protocol.TelecomPhase

/**
 * Klic v sili in povratni klic iz centra: eno pravilo za vse, kar klic zavrne (blokirani, tujina, prevare, zaseden znak). Ob dvomu klic zvoni.
 * Klic v sili vodi vedno tovarniska telefonska aplikacija (Android, InCallService), zato ga Linina storitev klicev ne dobi: zapise se ze ob
 * klicanju iz Line. Klica v sili z zaklenjenega zaslona Lina ne vidi; takrat povratni klic varujeta oznaka omrezja in v tujini [KrajTelefona].
 */
object KlicVSili {
    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(EmergencyLock.PREFS, Context.MODE_PRIVATE)

    /** Zadnji uporabnikov klic v sili (epoha; polje storitve se ob ponovnem zagonu izgubi). */
    fun zadnji(context: Context): Long? = EmergencyLock.read(prefs(context).getLong(EmergencyLock.KEY_EPOCH_MS, 0L))

    fun zapisi(context: Context) = prefs(context).edit().putLong(EmergencyLock.KEY_EPOCH_MS, System.currentTimeMillis()).apply()

    /**
     * Uporabnik klice [stevilka]; ce je v sili, se mikrofon vklopi in odpre okno za povratni klic, se preden klic prevzame tovarniska aplikacija.
     * Vse je v runCatching: nobena napaka (shramba, podatki kartice) klica v sili ne sme zadrzati, ne tu ne na mestih, ki to klicejo.
     */
    fun obKlicanju(context: Context, stevilka: String) {
        runCatching {
            if (!TakeoverPolicy.isEmergency(stevilka) && jeOperaterjeva(context, stevilka) != true) return
            UtisanMikrofon.klicVSili()
            zapisi(context)
        }
    }

    /** Ali je stevilka v sili po podatkih omrezja in kartice; null = telefon tega ne pove. */
    fun jeOperaterjeva(context: Context, stevilka: String): Boolean? {
        if (stevilka.isBlank()) return false
        val telefonija = context.getSystemService(TelephonyManager::class.java) ?: return false
        return runCatching { telefonija.isEmergencyNumber(stevilka) }.getOrNull()
    }

    /** Oznaki omrezja. Filter pred zvonjenjem ju ne dobi (Android mu pove samo smer, stevilko in case), zato je potrebna druga plast. */
    fun jeOznacen(d: Call.Details): Boolean =
        d.hasProperty(Call.Details.PROPERTY_EMERGENCY_CALLBACK_MODE) || d.hasProperty(Call.Details.PROPERTY_NETWORK_IDENTIFIED_EMERGENCY_CALL)

    /** Klic v sili, ki ga vodi Linina storitev (sistem je ne odklopi za vsako stevilko z Lininega seznama), se traja, tudi na cakanju. */
    fun tece(context: Context): Boolean = CallRegistry.snapshot().any { (_, klic) ->
        val stevilka = klic.details.handle?.schemeSpecificPart.orEmpty()
        TelecomPhase.phase(CallRegistry.androidState(klic)) in setOf(TakeoverPhase.DIALING, TakeoverPhase.ACTIVE) &&
            (jeOznacen(klic.details) || TakeoverPolicy.isEmergency(stevilka) || jeOperaterjeva(context, stevilka) == true)
    }

    /** Stevilka v sili ali oznacen povratni klic, tudi ko telefon tega ne ve: ne zavrne ga nic, niti uporabnikova blokada. */
    fun jeVSili(context: Context, stevilka: String, d: Call.Details): Boolean =
        jeOznacen(d) || TakeoverPolicy.isEmergency(stevilka) || jeOperaterjeva(context, stevilka) != false

    /** Klica, za katerega to velja, Lina sama ne zavrne: v 24 urah po klicu v sili lahko center klice s katere koli stevilke. */
    fun morda(context: Context, stevilka: String, d: Call.Details): Boolean =
        jeVSili(context, stevilka, d) || TakeoverPolicy.mayBeEmergencyCallback(zadnji(context), System.currentTimeMillis())
}
