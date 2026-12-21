package si.safeer.lina.telecom

import android.content.Context
import android.telecom.Call
import android.telephony.TelephonyManager
import si.safeer.lina.AppLocale
import si.safeer.lina.ContactSearch
import si.safeer.lina.R
import si.safeer.lina.asistent.DnevnikKlicevSkupni
import si.safeer.lina.asistent.SinhronizacijaZLino
import si.safeer.lina.config.LinaSettingsStore
import si.safeer.lina.protocol.EmergencyLock
import si.safeer.lina.protocol.FilterKlicev
import si.safeer.lina.protocol.NezeleniKlici
import si.safeer.lina.protocol.RazlogZavrnitve
import si.safeer.lina.protocol.TakeoverPolicy
import si.safeer.lina.samostojna.ZapisKlica

/**
 * Blokirane stevilke in klici iz tujine na telefonu (lastnik 21. 12. 2026). Pravila so v FilterKlicev (protocol); tu so shramba, imenik,
 * sila in zapis zavrnjenega klica. Odlocitev uporabljata FilterKlicevStoritev (pred zvonjenjem) in GatewayInCallService (druga plast).
 */
object NezeleniTelefon {
    private const val PREFS = "lina_nezeleni"
    private const val KLJUC = "stanje"

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun dobi(context: Context): NezeleniKlici = NezeleniKlici.preberi(prefs(context).getString(KLJUC, null))

    @Synchronized
    private fun zamenjaj(context: Context, f: (NezeleniKlici) -> NezeleniKlici): Boolean {
        val prej = dobi(context)
        val novo = f(prej)
        return novo == prej || prefs(context).edit().putString(KLJUC, novo.zapis()).commit()
    }

    /** Sprememba uporabnika: shrani jo in jo takoj poslje racunalniku. false = zapis na disk ni uspel. */
    fun spremeni(context: Context, f: (NezeleniKlici) -> NezeleniKlici): Boolean =
        zamenjaj(context, f).also { if (it) SinhronizacijaZLino.zazeni(context, takoj = true) }

    /** Spremembe z racunalnika (nezaupane, preveri jih NezeleniKlici). */
    fun sprejmi(context: Context, odgovor: String) { zamenjaj(context) { it.sprejmi(odgovor, System.currentTimeMillis()) } }

    /** null = klic zvoni kot obicajno. Napaka branja, neznan imenik in klic v sili (tudi povratni) klica nikoli ne zavrnejo. */
    fun odlocitev(context: Context, stevilka: String, povratniVSili: Boolean): RazlogZavrnitve? = runCatching {
        val razlog = FilterKlicev.odlocitev(stevilka, dobi(context), LinaSettingsStore(context).load().allowlist) ?: return null
        if (povratniVSili || context.getSystemService(TelephonyManager::class.java)?.isEmergencyNumber(stevilka) == true) return null
        val vSili = EmergencyLock.read(context.getSharedPreferences(EmergencyLock.PREFS, Context.MODE_PRIVATE).getLong(EmergencyLock.KEY_EPOCH_MS, 0L))
        if (TakeoverPolicy.inEmergencyCooldown(vSili, System.currentTimeMillis())) return null
        // stik telefona sme iz tujine; brez dovoljenja za imenik ne vemo, kdo je stik, zato tak klic zvoni
        razlog.takeUnless { it == RazlogZavrnitve.TUJINA && ContactSearch(context).jeStik(stevilka) != false }
    }.getOrNull()

    fun zapisi(context: Context, stevilka: String, razlog: RazlogZavrnitve) {
        val app = context.applicationContext
        val cas = System.currentTimeMillis()
        val besedilo = besediloRazloga(AppLocale.wrap(app), razlog.oznaka)
        val zapis = ZapisKlica(
            id = "zavrnjen-$cas-${java.util.UUID.randomUUID().toString().take(8)}", casZacetka = cas, stevilka = stevilka, trajanjeS = 0,
            povzetek = besedilo, brezSporocilaRazlog = besedilo, zavrnjen = razlog.oznaka,
        )
        Thread({
            if (runCatching { DnevnikKlicevSkupni.dobi(app).dodaj(zapis) }.getOrDefault(false)) SinhronizacijaZLino.zazeni(app, takoj = true)
        }, "lina-zavrnjen").start()
    }

    fun besediloRazloga(context: Context, oznaka: String): String =
        context.getString(if (oznaka == RazlogZavrnitve.TUJINA.oznaka) R.string.call_rejected_foreign else R.string.call_rejected_blocked)

    fun povratniVSili(d: Call.Details): Boolean = runCatching {
        d.hasProperty(Call.Details::class.java.getField("PROPERTY_EMERGENCY_CALLBACK_MODE").getInt(null))
    }.getOrDefault(false)
}
