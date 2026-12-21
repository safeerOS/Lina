package si.safeer.lina.asistent

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import si.safeer.lina.R
import si.safeer.lina.pokaziVarno

/** Odprta vprasanja nalog z racunalnika na vrhu zavihka Racunalnik: dosegljiva tudi po zavrzenem obvestilu ali brez dovoljenja zanj. */
class OdprtaVprasanjaPogled(private val a: Activity, starsi: LinearLayout) {
    private val gumb = Button(a, null, 0, R.style.Gw_Button_Solid).apply {
        visibility = View.GONE
        minimumHeight = (48 * a.resources.displayMetrics.density).toInt()
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        setOnClickListener { izberi() }
    }

    init { starsi.addView(gumb, 0, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)) }

    /** Takoj, kar je znano, nato sveze stanje racunalnika. */
    fun osvezi() {
        pokazi()
        VprasanjaRacunalnika.osvezi(a) { a.runOnUiThread { if (!a.isFinishing && !a.isDestroyed) pokazi() } }
    }

    fun pokazi() {
        val n = VprasanjaRacunalnika.vsaOdprta().size
        gumb.text = a.getString(R.string.pcq_open_fmt, n)
        gumb.visibility = if (n > 0) View.VISIBLE else View.GONE
    }

    private fun izberi() {
        val vsa = VprasanjaRacunalnika.vsaOdprta()
        when (vsa.size) {
            0 -> pokazi()
            1 -> odpri(vsa.first())
            // ime racunalnika in orodje sta NEZAUPANA: samo besedilo; vsebina in gumba so v oknu vprasanja
            else -> AlertDialog.Builder(a, R.style.Gw_Dialog)
                .setTitle(R.string.pcq_title)
                .setItems(vsa.map { "${it.racunalnik.ime} · ${it.vprasanje.orodje}" }.toTypedArray()) { _, i -> odpri(vsa[i]) }
                .setNegativeButton(R.string.close, null)
                .pokaziVarno()
        }
    }

    private fun odpri(o: VprasanjaRacunalnika.Odprto) {
        a.startActivity(Intent(a, VprasanjeRacunalnikaActivity::class.java).putExtra(VprasanjaRacunalnika.EXTRA_ID, o.kljuc))
    }
}
