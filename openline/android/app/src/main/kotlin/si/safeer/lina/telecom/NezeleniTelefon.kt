package si.safeer.lina.telecom

import android.app.role.RoleManager
import android.content.Context
import android.content.pm.PackageManager
import android.telecom.Call
import si.safeer.lina.AppLocale
import si.safeer.lina.ContactSearch
import si.safeer.lina.R
import si.safeer.lina.asistent.DnevnikKlicevSkupni
import si.safeer.lina.asistent.SinhronizacijaZLino
import si.safeer.lina.config.LinaSettingsStore
import si.safeer.lina.protocol.FilterKlicev
import si.safeer.lina.protocol.NezeleniKlici
import si.safeer.lina.protocol.RazlogZavrnitve
import si.safeer.lina.protocol.TakeoverPolicy
import si.safeer.lina.samostojna.ZapisKlica

/**
 * Blokirane stevilke in klici iz tujine na telefonu (lastnik 21. 12. 2026). Pravila so v FilterKlicev (protocol); tu so shramba, imenik
 * in zapis zavrnjenega klica. Odlocitev uporabljata FilterKlicevStoritev (pred zvonjenjem) in GatewayInCallService (druga plast). Seznam je
 * en sam: tudi stevilke, ki jih Lina prepozna kot prevaro, so v njem, vidne in jih uporabnik lahko odblokira.
 */
object NezeleniTelefon {
    private const val PREFS = "lina_nezeleni"
    private const val KLJUC = "stanje"
    /** Do 0.2.63 je imela Lina prepoznane stevilke v svojem, uporabniku skritem seznamu (samo stevke, po ena v vrstici). */
    private const val STARE = "lina_scam"
    private const val STARE_STEVILKE = "blocked"
    private const val STARE_PRENESENE = "preneseno"

    private fun prefs(context: Context, ime: String = PREFS) = context.applicationContext.getSharedPreferences(ime, Context.MODE_PRIVATE)

    /**
     * Stare stevilke, ki se niso prenesene, se pristejejo ze ob branju: prekinjena nadgradnja nicesar ne izgubi in nicesar ne podvoji (kar je v
     * seznamu, tudi odblokirano, ostane). Cas 1: vsaka odlocitev uporabnika je novejsa.
     */
    fun dobi(context: Context): NezeleniKlici = NezeleniKlici.preberi(prefs(context).getString(KLJUC, null)).blokirajSamodejno(neprenesene(context), 1)

    private fun neprenesene(context: Context): List<String> {
        val p = prefs(context, STARE)
        return p.getString(STARE_STEVILKE, null).orEmpty().lines() - p.getString(STARE_PRENESENE, null).orEmpty().lines().toSet()
    }

    @Synchronized
    private fun zamenjaj(context: Context, f: (NezeleniKlici) -> NezeleniKlici): Boolean {
        val stare = neprenesene(context)
        val prej = dobi(context)
        val novo = f(prej)
        if (novo == prej && stare.isEmpty()) return true
        if (!prefs(context).edit().putString(KLJUC, novo.zapis()).commit()) return false
        // sele po uspelem zapisu; stari seznam ostane za vrnitev na 0.2.63, oznaka pove, kaj je ze preneseno
        if (stare.isNotEmpty()) prefs(context, STARE).run { edit().putString(STARE_PRENESENE, getString(STARE_STEVILKE, null)).commit() }
        return true
    }

    /** Ob zagonu aplikacije: stari seznam gre enkrat v skupnega. Neuspel zapis ponovi naslednja sprememba ali zagon. */
    fun prenesiStare(context: Context) { zamenjaj(context) { it } }

    /** Stevilke, ki jih je prepoznala Lina. V ozadju: klicejo jih povratni klici Telecoma na glavni niti. */
    fun zapomni(context: Context, stevilke: List<String>) {
        val app = context.applicationContext
        Thread({ runCatching { zamenjaj(app) { it.blokirajSamodejno(stevilke, System.currentTimeMillis()) } } }, "lina-prevare").start()
    }

    /** Lina je sama ne sme blokirati: stik, dovoljena stevilka ali drzava, drzava, v kateri je telefon, in stevilka, ki jo je uporabnik odblokiral. */
    fun izvzeta(context: Context, stevilka: String): Boolean {
        val zaupane = LinaSettingsStore(context).load().allowlist
        return TakeoverPolicy.onAllowlist(stevilka, zaupane) || FilterKlicev.izvzeta(stevilka, dobi(context), zaupane) ||
            FilterKlicev.izKraja(stevilka, KrajTelefona.drzave(context)) || ContactSearch(context).isKnown(stevilka)
    }

    /** Sprememba uporabnika: shrani jo in jo takoj poslje racunalniku. false = zapis na disk ni uspel. */
    fun spremeni(context: Context, f: (NezeleniKlici) -> NezeleniKlici): Boolean =
        zamenjaj(context, f).also { if (it) SinhronizacijaZLino.zazeni(context, takoj = true) }

    /** Spremembe z racunalnika (nezaupane, preveri jih NezeleniKlici). */
    fun sprejmi(context: Context, odgovor: String) { zamenjaj(context) { it.sprejmi(odgovor, System.currentTimeMillis()) } }

    /**
     * null = klic zvoni kot obicajno. Klica v sili (tudi povratnega) ne zavrne nic, rocna blokada sicer velja vedno, tudi 24 ur po klicu v sili
     * (lastnik 22. 12. 2026). Tujina in Linina prepoznava takrat ne veljata, sicer pa zavrneta samo klicatelja, za katerega vemo, da ni stik: ob
     * napaki branja ali brez dovoljenja za imenik klic zvoni.
     */
    fun odlocitev(context: Context, stevilka: String, d: Call.Details): RazlogZavrnitve? = runCatching {
        val s = dobi(context)
        val razlog = FilterKlicev.odlocitev(stevilka, s, LinaSettingsStore(context).load().allowlist) ?: return null
        when {
            KlicVSili.jeVSili(context, stevilka, d) -> null
            // uporabnikova blokada velja vedno, tudi za stik in za drzavo, v kateri je telefon; Linina prepoznava in tujina ne
            razlog == RazlogZavrnitve.BLOKIRANA && s.vnos(stevilka)?.samodejno == false -> razlog
            KlicVSili.morda(context, stevilka, d) || FilterKlicev.izKraja(stevilka, KrajTelefona.drzave(context)) -> null
            else -> razlog.takeIf { ContactSearch(context).jeStik(stevilka) == false }
        }
    }.getOrNull()

    /** Vsebina za racunalnik s stanjem ob izmenjavi: vlogo ali dovoljenje lahko uporabnik vmes da ali odvzame. */
    fun izmenjava(context: Context): String = dobi(context).let { it.izmenjava(jeDejaven(context, it)) }

    /** Ali Lina klice na tem telefonu res presoja pred zvonjenjem: ima vlogo in, ce zavraca tujino, tudi imenik (sicer tak klic zvoni). */
    private fun jeDejaven(context: Context, s: NezeleniKlici): Boolean {
        val vloge = context.getSystemService(RoleManager::class.java) ?: return false
        val presoja = runCatching { vloge.isRoleHeld(RoleManager.ROLE_DIALER) || vloge.isRoleHeld(RoleManager.ROLE_CALL_SCREENING) }.getOrDefault(false)
        return presoja && (!s.tujina.vklop || context.checkSelfPermission(android.Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED)
    }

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
}
