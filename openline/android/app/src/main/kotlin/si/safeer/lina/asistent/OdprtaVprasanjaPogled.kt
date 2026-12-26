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
 * Delo na Lininem zaslonu (kartica z Ustavi, Dopolni in Spremeni) je na vrhu zavihka Racunalnik, pod njim delo v urejevalniku Zed (samo prikaz).
 */
class OdprtaVprasanjaPogled(private val a: Activity, vsebina: LinearLayout, private val svoja: () -> Boolean = { false }, private val odpriSvojo: () -> Unit = {}) {
    private val gumb = Button(a, null, 0, R.style.Gw_Button_Solid).apply {
        visibility = View.GONE
        minimumHeight = dp(48)
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        setOnClickListener { izberi() }
    }

    private val dela = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
    /** Kljuc dela -> vrstica koraka; kartica ostane, dokler je delo isto (fokus bralnika in dotik se ne izgubita). */
    private val koraki = LinkedHashMap<String, TextView>()
    private val zed = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
    private val vZedu = LinkedHashMap<String, BesedilaZeda>()
    /** [prej] = prejsnji koraki, [zdaj] = zadnji korak ali cakanje: samo tega bralnik zaslona prebere ob spremembi. */
    private class BesedilaZeda(val opis: TextView, val prej: TextView, val zdaj: TextView)
    /** Dokler lastnik gleda kartico, je korak svez; skrit zavihek ali zaprta aplikacija ne poizveduje. */
    private val znova = Runnable { if (dela.isShown && dela.windowVisibility == View.VISIBLE) osvezi() }

    init {
        // tik pod zgornjo vrstico; ne v okno, kjer je na tablici navigacija ob strani
        vsebina.addView(gumb, 1, siroko().apply { setMargins(dp(16), 0, dp(16), dp(8)) })
        a.findViewById<LinearLayout>(R.id.tabComputer).addView(dela, 0, siroko())
        a.findViewById<LinearLayout>(R.id.tabComputer).addView(zed, 1, siroko())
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
        // delo v Zedu nima obvestila: dokler je zavihek odprt, ga odkrije samo poizvedba; brez dela je redkejsa
        dela.postDelayed(znova, if (koraki.isEmpty() && vZedu.isEmpty()) RAZMIK_BREZ_DELA_MS else RAZMIK_MS)
    }

    /** Klice ga tudi osvezevalnik zaslona: enako besedilo se ne zapise znova (postavitev, bralnik zaslona). */
    fun pokazi() {
        val n = VprasanjaRacunalnika.vsaOdprta().size + if (svoja()) 1 else 0
        val napis = a.getString(R.string.pcq_open_fmt, n)
        if (gumb.text.toString() != napis) gumb.text = napis
        gumb.visibility = if (n > 0) View.VISIBLE else View.GONE
        pokaziDela()
        pokaziZed()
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

    private fun pokaziZed() {
        val vsa = VprasanjaRacunalnika.vsaDelaZeda()
        if (vsa.map { it.kljuc } != vZedu.keys.toList()) {
            zed.removeAllViews()
            vZedu.clear()
            for (d in vsa) zed.addView(karticaZeda(d.kljuc), siroko().apply { bottomMargin = dp(10) })
        }
        fun TextView.zapisi(b: String) { if (text.toString() != b) text = b; visibility = if (b.isEmpty()) View.GONE else View.VISIBLE }
        for (d in vsa) vZedu.getValue(d.kljuc).run {
            // projekt, naloga in koraki so NEZAUPANI navedki z racunalnika: samo besedilo
            opis.zapisi(listOfNotNull(
                a.getString(R.string.pcq_computer, d.racunalnik.ime),
                d.delo.projekt.takeIf { it.isNotEmpty() }?.let { a.getString(R.string.zas_zed_project, it) },
                d.delo.naloga.takeIf { it.isNotEmpty() }?.let { a.getString(R.string.zas_task, it) },
            ).joinToString("\n"))
            prej.zapisi(d.delo.koraki.dropLast(1).joinToString("\n"))
            zdaj.zapisi(if (d.delo.caka) a.getString(R.string.zas_zed_waiting) else d.delo.koraki.lastOrNull().orEmpty())
        }
    }

    private fun plosca(naslov: Int) = LinearLayout(a).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundResource(R.drawable.bg_panel)
        setPadding(dp(14), dp(12), dp(14), dp(12))
        addView(TextView(a, null, 0, R.style.Gw_Heading).apply { setText(naslov); isAccessibilityHeading = true })
    }

    /** Brez gumbov: »Ustavi« in dovoljenja telefona Zeda ne dosezejo, zato kartica pove, kje se delo ustavi. */
    private fun karticaZeda(kljuc: String) = plosca(R.string.zas_zed_title).apply {
        fun vrstica() = TextView(a, null, 0, R.style.Gw_Body).also { addView(it, siroko().apply { topMargin = dp(4) }) }
        vZedu[kljuc] = BesedilaZeda(vrstica(), vrstica(), vrstica().apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE })
        vrstica().setText(R.string.zas_zed_note)
    }

    private fun kartica(kljuc: String) = plosca(R.string.zas_title).apply {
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

    private companion object {
        const val RAZMIK_MS = 5_000L
        const val RAZMIK_BREZ_DELA_MS = 15_000L
    }
}
