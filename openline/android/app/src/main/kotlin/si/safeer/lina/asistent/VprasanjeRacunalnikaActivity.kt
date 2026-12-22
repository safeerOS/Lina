package si.safeer.lina.asistent

import android.app.Activity
import android.app.AlertDialog
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import si.safeer.lina.AppLocale
import si.safeer.lina.R
import si.safeer.lina.podpis.IzidOdgovoraVprasanja
import si.safeer.lina.podpis.VprasanjaLine
import si.safeer.lina.pokaziVarno

/**
 * Vprasanje naloge z racunalnika. Enaka pravila kot PotrditevDejanjaActivity: neizvozena, brez showWhenLocked, gumba sta samo tu (ne na
 * obvestilu), odklenjenost se prebere ob kliku. Namen nosi samo kljuc (racunalnik|id); vsebina pride iz podpisane poizvedbe.
 */
class VprasanjeRacunalnikaActivity : Activity() {
    private var okno: AlertDialog? = null
    private var prikazanId: String? = null

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(AppLocale.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        odprta = this
        pokazi(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        pokazi(intent)
    }

    override fun onDestroy() {
        runCatching { okno?.dismiss() }
        okno = null
        if (odprta === this) odprta = null
        super.onDestroy()
    }

    companion object {
        @Volatile private var odprta: VprasanjeRacunalnikaActivity? = null
        private const val ZAMIK_GUMBA_MS = 500L

        /** Vprasanje [id] ni vec odprto: okno z njim se zapre, okno drugega vprasanja ostane. */
        fun zapri(id: String) { odprta?.let { a -> a.runOnUiThread { if (a.prikazanId == id) a.finish() } } }
    }

    private fun odklenjena(): Boolean = !(getSystemService(KeyguardManager::class.java)?.isKeyguardLocked ?: true)

    private fun sporoci(besedilo: Int) = Toast.makeText(this, besedilo, Toast.LENGTH_LONG).show()

    private fun pokazi(namen: Intent, poPoizvedbi: Boolean = false) {
        runCatching { okno?.dismiss() }
        okno = null
        val id = namen.getStringExtra(VprasanjaRacunalnika.EXTRA_ID)
        prikazanId = id
        val o = id?.let(VprasanjaRacunalnika::odprto)
        if (o == null) {
            if (id == null || poPoizvedbi) { sporoci(R.string.pcq_closed); finish(); return }
            sporoci(R.string.builds_loading)
            VprasanjaRacunalnika.osvezi(this) { runOnUiThread { if (!isFinishing && !isDestroyed && prikazanId == id) pokazi(namen, true) } }
            return
        }
        val v = o.vprasanje
        val deli = listOfNotNull(
            getString(R.string.pcq_computer, o.racunalnik.ime),
            getString(R.string.assistant_approval_tool, v.orodje).takeUnless { v.zaRacunalnik },
            getString(R.string.pcq_risky).takeIf { v.nevarno },
            if (v.zaRacunalnik) getString(R.string.pcq_answer_there) else if (v.odrezano) getString(R.string.pcq_cut) else null,
            if (v.zaRacunalnik) v.predogled else getString(R.string.assistant_approval_preview) + "\n" + v.predogled,
        )
        val gradnja = AlertDialog.Builder(this).setTitle(R.string.pcq_title).setMessage(deli.joinToString("\n\n")).setCancelable(false)
            .setNeutralButton(R.string.close) { _, _ -> finish() }
        if (v.smeDovoliti) gradnja.setPositiveButton(R.string.app_ctrl_allow) { _, _ -> odgovori(o, true) }
        if (v.smeZavrniti) gradnja.setNegativeButton(R.string.app_ctrl_deny) { _, _ -> odgovori(o, false) }
        okno = gradnja.pokaziVarno().also { d ->
            // okno se lahko pokaze pod prstom; Dovoli se odzove sele po kratkem zamiku
            d.getButton(AlertDialog.BUTTON_POSITIVE)?.takeIf { v.smeDovoliti }?.let { g -> g.isEnabled = false; g.postDelayed({ g.isEnabled = true }, ZAMIK_GUMBA_MS) }
        }
    }

    private fun odgovori(o: VprasanjaRacunalnika.Odprto, dovoli: Boolean) {
        if (!odklenjena()) { sporoci(R.string.app_ctrl_res_locked); finish(); return }
        if (VprasanjaLine.jePoteklo(o.vprasanje, java.time.Instant.now())) { sporoci(R.string.pcq_closed); finish(); return }
        val app = applicationContext
        val besedila = AppLocale.wrap(app)
        val glavna = android.os.Handler(mainLooper)
        VprasanjaRacunalnika.odgovori(app, o, dovoli) { izid ->
            val b = when (izid) {
                IzidOdgovoraVprasanja.SPREJETO -> if (dovoli) R.string.pcq_allowed else R.string.pcq_denied
                IzidOdgovoraVprasanja.ZAPRTO -> R.string.pcq_closed
                IzidOdgovoraVprasanja.NEDOSEGLJIV -> R.string.pcq_unreachable
                IzidOdgovoraVprasanja.NI_POTRDITVE -> R.string.builds_need_warning
                IzidOdgovoraVprasanja.NAPAKA -> R.string.didnt_work
                IzidOdgovoraVprasanja.NEIZVEDENO -> R.string.pcq_not_recorded
                IzidOdgovoraVprasanja.NEZNANO -> R.string.pcq_sent_unknown
            }
            // vprasanje, ki ni vec odprto, se umakne takoj, ne sele ob naslednji redni poizvedbi
            if (izid == IzidOdgovoraVprasanja.NEZNANO) VprasanjaRacunalnika.osvezi(app) {}
            glavna.post { Toast.makeText(app, besedila.getString(b), Toast.LENGTH_LONG).show() }
        }
        finish()
    }
}
