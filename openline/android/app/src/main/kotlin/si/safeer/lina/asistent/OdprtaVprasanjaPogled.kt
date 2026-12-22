package si.safeer.lina.asistent

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import si.safeer.lina.R
import si.safeer.lina.pokaziVarno

/**
 * Odprta vprasanja z racunalnika na vrhu aplikacije, v vsakem zavihku: dosegljiva tudi po zavrzenem obvestilu ali brez dovoljenja zanj.
 * [svoja]: caka odobritev naloge, ki jo je dal ta telefon (njena kartica je v zavihku Racunalnik); [odpriSvojo] jo pokaze.
 */
class OdprtaVprasanjaPogled(private val a: Activity, okno: LinearLayout, private val svoja: () -> Boolean, private val odpriSvojo: () -> Unit) {
    private val gumb = Button(a, null, 0, R.style.Gw_Button_Solid).apply {
        visibility = View.GONE
        minimumHeight = dp(48)
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        setOnClickListener { izberi() }
    }

    // tik pod zgornjo vrstico okna
    init { okno.addView(gumb, 1, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { setMargins(dp(16), 0, dp(16), dp(8)) }) }

    private fun dp(v: Int) = (v * a.resources.displayMetrics.density).toInt()

    /** Takoj, kar je znano, nato sveze stanje racunalnika. */
    fun osvezi() {
        pokazi()
        VprasanjaRacunalnika.osvezi(a) { a.runOnUiThread { if (!a.isFinishing && !a.isDestroyed) pokazi() } }
    }

    /** Klice ga tudi osvezevalnik zaslona: enako besedilo se ne zapise znova (postavitev, bralnik zaslona). */
    fun pokazi() {
        val n = VprasanjaRacunalnika.vsaOdprta().size + if (svoja()) 1 else 0
        val napis = a.getString(R.string.pcq_open_fmt, n)
        if (gumb.text.toString() != napis) gumb.text = napis
        gumb.visibility = if (n > 0) View.VISIBLE else View.GONE
    }

    private fun izberi() {
        // ime racunalnika in orodje sta NEZAUPANA: samo besedilo; vsebina in gumba so v oknu vprasanja
        val izbire = (if (svoja()) listOf(a.getString(R.string.assistant_approval_dialog_title) to odpriSvojo) else emptyList()) +
            VprasanjaRacunalnika.vsaOdprta().map { "${it.racunalnik.ime} · ${it.vprasanje.orodje}" to { odpri(it) } }
        when (izbire.size) {
            0 -> pokazi()
            1 -> izbire.first().second()
            else -> AlertDialog.Builder(a, R.style.Gw_Dialog)
                .setTitle(R.string.pcq_title)
                .setItems(izbire.map { it.first }.toTypedArray()) { _, i -> izbire[i].second() }
                .setNegativeButton(R.string.close, null)
                .pokaziVarno()
        }
    }

    private fun odpri(o: VprasanjaRacunalnika.Odprto) {
        a.startActivity(Intent(a, VprasanjeRacunalnikaActivity::class.java).putExtra(VprasanjaRacunalnika.EXTRA_ID, o.kljuc))
    }
}
