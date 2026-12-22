package si.safeer.lina.asistent

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import si.safeer.lina.R
import si.safeer.lina.podpis.UkazZaslona
import si.safeer.lina.pokaziVarno

/**
 * Odprta vprasanja z racunalnika na vrhu aplikacije, v vsakem zavihku: dosegljiva tudi po zavrzenem obvestilu ali brez dovoljenja zanj.
 * [svoja]: caka odobritev naloge, ki jo je dal ta telefon (njena kartica je v zavihku Racunalnik); [odpriSvojo] jo pokaze.
 * Delo na Lininem zaslonu (kartica z Ustavi, Dopolni in Spremeni) je na vrhu zavihka Racunalnik.
 */
class OdprtaVprasanjaPogled(private val a: Activity, okno: LinearLayout, private val svoja: () -> Boolean = { false }, private val odpriSvojo: () -> Unit = {}) {
    private val gumb = Button(a, null, 0, R.style.Gw_Button_Solid).apply {
        visibility = View.GONE
        minimumHeight = dp(48)
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        setOnClickListener { izberi() }
    }

    private val dela = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
    /** Kljuc dela -> vrstica koraka; kartica ostane, dokler je delo isto (fokus bralnika in dotik se ne izgubita). */
    private val koraki = LinkedHashMap<String, TextView>()
    /** Dokler lastnik gleda kartico, je korak svez; skrit zavihek ali zaprta aplikacija ne poizveduje. */
    private val znova = Runnable { if (dela.isShown && dela.windowVisibility == View.VISIBLE) osvezi() }

    init {
        // tik pod zgornjo vrstico okna
        okno.addView(gumb, 1, siroko().apply { setMargins(dp(16), 0, dp(16), dp(8)) })
        a.findViewById<LinearLayout>(R.id.tabComputer).addView(dela, 0, siroko())
    }

    private fun siroko() = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
    private fun dp(v: Int) = (v * a.resources.displayMetrics.density).toInt()

    /** Takoj, kar je znano, nato sveze stanje racunalnika. */
    fun osvezi() {
        pokazi()
        VprasanjaRacunalnika.osvezi(a) { a.runOnUiThread { if (!a.isFinishing && !a.isDestroyed) { pokazi(); pozneje() } } }
    }

    /** Sele po koncani poizvedbi: pocasen ali nedosegljiv racunalnik ne sme nabrati vrste poizvedb. */
    private fun pozneje() {
        dela.removeCallbacks(znova)
        if (koraki.isNotEmpty()) dela.postDelayed(znova, RAZMIK_MS)
    }

    /** Klice ga tudi osvezevalnik zaslona: enako besedilo se ne zapise znova (postavitev, bralnik zaslona). */
    fun pokazi() {
        val n = VprasanjaRacunalnika.vsaOdprta().size + if (svoja()) 1 else 0
        val napis = a.getString(R.string.pcq_open_fmt, n)
        if (gumb.text.toString() != napis) gumb.text = napis
        gumb.visibility = if (n > 0) View.VISIBLE else View.GONE
        pokaziDela()
    }

    private fun pokaziDela() {
        val vsa = VprasanjaRacunalnika.vsaDela()
        if (vsa.map { it.kljuc } != koraki.keys.toList()) {
            dela.removeAllViews()
            koraki.clear()
            for (d in vsa) dela.addView(kartica(d.kljuc), siroko().apply { bottomMargin = dp(10) })
        }
        for (d in vsa) {
            val b = if (VprasanjaRacunalnika.seUstavlja(d.kljuc)) a.getString(R.string.zas_stopping) else VprasanjaRacunalnika.opisDela(a, d)
            koraki.getValue(d.kljuc).run { if (text.toString() != b) text = b }
        }
    }

    private fun kartica(kljuc: String) = LinearLayout(a).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundResource(R.drawable.bg_panel)
        setPadding(dp(14), dp(12), dp(14), dp(12))
        addView(TextView(a, null, 0, R.style.Gw_Heading).apply { setText(R.string.zas_title); isAccessibilityHeading = true })
        val korak = TextView(a, null, 0, R.style.Gw_Body).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        koraki[kljuc] = korak
        addView(korak, siroko().apply { topMargin = dp(4) })
        addView(LinearLayout(a).apply {
            fun gumb(napis: Int, slog: Int, obKliku: () -> Unit) = addView(Button(a, null, 0, slog).apply {
                setText(napis); minimumHeight = dp(48); setOnClickListener { obKliku() }
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f).apply { if (childCount > 0) marginStart = dp(8) })
            gumb(R.string.zas_stop, R.style.Gw_Button_End) {
                VprasanjaRacunalnika.ustaviDelo(a, kljuc) { u -> pokaziToast(a, izidUstavitve(u)); a.runOnUiThread { if (!a.isFinishing && !a.isDestroyed) osvezi() } }
                pokaziDela()
            }
            gumb(R.string.zas_add, R.style.Gw_Button) { a.startActivity(VprasanjaRacunalnika.namenDela(a, kljuc, UkazZaslona.DOPOLNI)) }
            gumb(R.string.zas_change, R.style.Gw_Button) { a.startActivity(VprasanjaRacunalnika.namenDela(a, kljuc, UkazZaslona.SPREMENI)) }
        }, siroko().apply { topMargin = dp(10) })
    }

    private fun izberi() {
        // ime racunalnika in orodje sta NEZAUPANA: samo besedilo; vsebina in gumba so v oknu vprasanja
        val izbire = (if (svoja()) listOf(a.getString(R.string.assistant_approval_dialog_title) to odpriSvojo) else emptyList()) +
            VprasanjaRacunalnika.vsaOdprta().map { "${it.racunalnik.ime} · ${if (it.vprasanje.zaslon == null) it.vprasanje.orodje else a.getString(VprasanjaRacunalnika.naslov(it.vprasanje))}" to { odpri(it) } }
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

    private companion object { const val RAZMIK_MS = 5_000L }
}
