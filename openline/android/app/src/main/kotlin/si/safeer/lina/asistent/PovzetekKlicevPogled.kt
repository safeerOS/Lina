package si.safeer.lina.asistent

import android.app.Activity
import android.app.AlertDialog
import si.safeer.lina.pokaziVarno
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import si.safeer.lina.R
import si.safeer.lina.samostojna.ZapisKlica
import si.safeer.lina.samostojna.besediloDatotekeKlica
import si.safeer.lina.samostojna.jeKlicZapis
import si.safeer.lina.samostojna.jeNavadenKlic
import si.safeer.lina.samostojna.zaKlicNazaj
import si.safeer.lina.samostojna.pozivPovzetkaVsehKlicev
import si.safeer.lina.samostojna.povzetekVsehBrezModela
import si.safeer.lina.samostojna.skupineKlicateljev
import si.safeer.lina.samostojna.stevilkaZaPrikaz
import si.safeer.lina.protocol.FilterKlicev
import si.safeer.lina.telecom.NezeleniTelefon

/**
 * Sprejeti klici (lastnik 22. 11. 2026: »tako so zapiski, bi lahko bil tudi sprejeti klici«, »ko gor kliknem se mi prikaze dobesedni
 * zapis klica«). Seznam kot Zapiski: datum, besedilo, gumb Izbrisi (po potrditvi); dotik na klic odpre DOBESEDNI zapis klica
 * (klicateljeve besede). Zgoraj gumb »Povzemi vse z Lino«; [povzemi] vrne false, ce Lina nima mozganov ali se caka na odgovor,
 * takrat se pokaze lokalni povzetek.
 */
class PovzetekKlicevPogled(
    private val a: Activity,
    private val povzemi: (prikaz: String, poziv: String, dodatek: String) -> Boolean,
    private val obSpremembi: (() -> Unit)? = null,
) {
    private val naslov: TextView = a.findViewById(R.id.summaryTitle)
    private val prazno: TextView = a.findViewById(R.id.summaryEmpty)
    private val seznam: LinearLayout = a.findViewById(R.id.summaryList)
    private val gumb: Button = a.findViewById(R.id.summaryAll)

    fun osvezi() {
        var napakaBranja = false
        val zapisi = try { DnevnikKlicevSkupni.dobi(a).seznamPoDatumu(nujniNaVrhu = false) } catch (e: Exception) { napakaBranja = true; emptyList() }
        val klici = si.safeer.lina.ContactSearch(a).dopolniImena(zapisi.filter(::jeKlicZapis).sortedByDescending { it.casZacetka })
        naslov.text = a.getString(R.string.summary_title) + if (klici.isEmpty()) "" else " (" + klici.size + ")"
        prazno.setText(if (napakaBranja) R.string.summary_read_error else R.string.summary_empty)
        prazno.visibility = if (klici.isEmpty()) View.VISIBLE else View.GONE
        gumb.visibility = if (klici.none(::jeNavadenKlic)) View.GONE else View.VISIBLE
        gumb.setOnClickListener {
            val skupine = skupineKlicateljev(klici)
            if (!povzemi(a.getString(R.string.summary_all_prompt), pozivPovzetkaVsehKlicev(skupine), zaKlicNazaj(skupine))) {
                AlertDialog.Builder(a)
                    .setTitle(R.string.summary_title)
                    .setMessage(povzetekVsehBrezModela(skupine))
                    .setPositiveButton(android.R.string.ok, null)
                    .pokaziVarno()
            }
        }
        val oblika = java.time.format.DateTimeFormatter.ofLocalizedDateTime(java.time.format.FormatStyle.MEDIUM, java.time.format.FormatStyle.SHORT)
        val dp = a.resources.displayMetrics.density
        seznam.removeAllViews()

        if (klici.isNotEmpty()) {
            val nepreverjeni = PreverjeniKliciTelefon.steviloNepreverjenih(a, klici)
            val nadzorVrstica = LinearLayout(a).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = android.view.Gravity.CENTER_VERTICAL
                setPadding(0, 0, 0, (12 * dp).toInt())
            }
            val statusZnacka = TextView(a).apply {
                setTextAppearance(R.style.Gw_Body)
                typeface = android.graphics.Typeface.DEFAULT_BOLD
                if (nepreverjeni > 0) {
                    text = a.getString(R.string.lina_calls_unreviewed_fmt, nepreverjeni)
                    setTextColor(a.getColor(R.color.accent))
                } else {
                    text = a.getString(R.string.lina_calls_all_reviewed)
                    setTextColor(a.getColor(R.color.live))
                }
            }
            nadzorVrstica.addView(statusZnacka, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

            if (nepreverjeni > 0) {
                val gumbVsi = Button(a, null, 0, R.style.Gw_Button).apply {
                    text = a.getString(R.string.lina_calls_mark_all_reviewed)
                    textSize = 12f
                    setOnClickListener {
                        PreverjeniKliciTelefon.oznaciVsePreverjene(a, klici)
                        osvezi()
                        obSpremembi?.invoke()
                    }
                }
                nadzorVrstica.addView(gumbVsi)
            }
            seznam.addView(nadzorVrstica)
        }

        for (z in klici) {
            val stevilka = stevilkaZaPrikaz(z.stevilka, a.getString(R.string.home_hidden_number))
            val kdo = si.safeer.lina.samostojna.imeZaPrikaz(z).let { ime -> if (ime.isBlank()) stevilka else "$ime ($stevilka)" }
            val preverjen = PreverjeniKliciTelefon.jePreverjen(a, z)
            val vrstica = LinearLayout(a).apply {
                orientation = LinearLayout.HORIZONTAL
                isClickable = true
                isFocusable = true
                minimumHeight = (48 * dp).toInt()
                setOnClickListener { pokaziDobesedno(z, kdo) }
                setPadding(0, (6 * dp).toInt(), 0, (6 * dp).toInt())
            }
            val vsebina = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
            val glavaVrstica = LinearLayout(a).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = android.view.Gravity.CENTER_VERTICAL
            }
            glavaVrstica.addView(TextView(a).apply {
                text = oblika.format(java.time.Instant.ofEpochMilli(z.casZacetka).atZone(java.time.ZoneId.systemDefault())) + " · " + kdo
                setTextAppearance(R.style.Gw_Muted)
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

            glavaVrstica.addView(TextView(a).apply {
                textSize = 11f
                if (preverjen) {
                    text = a.getString(R.string.lina_calls_reviewed)
                    setTextColor(a.getColor(R.color.muted))
                } else {
                    text = a.getString(R.string.lina_calls_new)
                    setTextColor(a.getColor(R.color.accent))
                    typeface = android.graphics.Typeface.DEFAULT_BOLD
                }
                setPadding((6 * dp).toInt(), 0, 0, 0)
            })
            vsebina.addView(glavaVrstica)

            vsebina.addView(TextView(a).apply {
                // razlog zavrnitve v jeziku telefona, tudi ce je zapis prisel z racunalnika
                text = if (z.zavrnjen.isNotEmpty()) NezeleniTelefon.besediloRazloga(a, z.zavrnjen) else z.sporocilo.ifBlank {
                    val osnova = z.povzetek.ifBlank { z.brezSporocilaRazlog }
                    val dobesedno = z.sporociloDobesedno.replace(Regex("\\s+"), " ").trim()
                    if (z.brezSporocilaRazlog.isNotBlank() && dobesedno.isNotBlank()) osnova + "\n»" + dobesedno + "«" else osnova
                }
                maxLines = 6
                ellipsize = android.text.TextUtils.TruncateAt.END
                setTextAppearance(R.style.Gw_Body)
            })
            vrstica.addView(vsebina, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

            val gumbPreveri = Button(a, null, 0, R.style.Gw_Button).apply {
                text = if (preverjen) "✓" else a.getString(R.string.lina_calls_mark_reviewed)
                textSize = 12f
                setOnClickListener {
                    PreverjeniKliciTelefon.oznaciKlic(a, z.id, !preverjen)
                    osvezi()
                    obSpremembi?.invoke()
                }
            }
            if (z.zavrnjen.isEmpty()) vrstica.addView(gumbPreveri)

            vrstica.addView(Button(a, null, 0, R.style.Gw_Button).apply {
                text = a.getString(R.string.local_note_delete)
                textSize = 12f
                setOnClickListener { potrdiBrisanje(z, kdo) }
            })
            seznam.addView(vrstica)
        }
    }

    /** Dobesedni zapis klica (kar je povedal klicatelj, cas, trajanje); besedilo je izbirno za kopiranje. */
    private fun pokaziDobesedno(z: ZapisKlica, kdo: String) {
        val okno = AlertDialog.Builder(a)
            .setTitle(kdo)
            .setMessage(besediloDatotekeKlica(z))
            .setNegativeButton(R.string.close, null)
        val blokirana = NezeleniTelefon.dobi(a).jeBlokirana(z.stevilka)
        if (blokirana || FilterKlicev.jeBlokirljiva(z.stevilka)) {
            okno.setNeutralButton(if (blokirana) R.string.unwanted_unblock else R.string.unwanted_block) { _, _ ->
                val uspelo = NezeleniTelefon.spremeni(a) { it.blokiraj(z.stevilka, !blokirana, System.currentTimeMillis()) }
                val besedilo = when { !uspelo -> R.string.didnt_work; blokirana -> R.string.unwanted_unblocked; else -> R.string.unwanted_blocked }
                android.widget.Toast.makeText(a, besedilo, android.widget.Toast.LENGTH_LONG).show()
            }
        }
        val d = okno.pokaziVarno()
        d.findViewById<TextView>(android.R.id.message)?.setTextIsSelectable(true)
    }

    /** Brisanje samo po izrecni potrditvi uporabnika (DnevnikKlicev.izbrisi zahteva potrditev). */
    private fun potrdiBrisanje(z: ZapisKlica, kdo: String) {
        AlertDialog.Builder(a)
            .setTitle(kdo)
            .setMessage(R.string.summary_delete_q)
            .setPositiveButton(R.string.local_note_delete) { _, _ ->
                try { DnevnikKlicevSkupni.dobi(a).izbrisi(z.id, potrditevUporabnika = true) } catch (e: Exception) {
                    android.widget.Toast.makeText(a, R.string.summary_delete_failed, android.widget.Toast.LENGTH_LONG).show()
                }
                osvezi()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .pokaziVarno()
    }
}
