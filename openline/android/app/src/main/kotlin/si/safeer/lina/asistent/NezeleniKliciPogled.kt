package si.safeer.lina.asistent

import android.app.Activity
import android.app.AlertDialog
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import si.safeer.lina.R
import si.safeer.lina.pokaziVarno
import si.safeer.lina.protocol.FilterKlicev
import si.safeer.lina.protocol.NezeleniKlici
import si.safeer.lina.telecom.NezeleniTelefon

/** Nastavitve > Klici > Nezeleni klici: stikalo tujine (privzeto izklopljeno), dovoljene drzave po imenu in vse blokirane stevilke (tudi tiste, ki jih je blokirala Lina). */
class NezeleniKliciPogled(private val a: Activity, plosca: LinearLayout) {
    companion object { const val KODA_IMENIK = 1107 }

    private val koren = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
    private val jezik get() = a.resources.configuration.locales[0]

    private fun dp(v: Int) = (v * a.resources.displayMetrics.density).toInt()

    init { plosca.addView(koren); osvezi() }

    private fun dodaj(v: View, zgoraj: Int) = koren.addView(v, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(zgoraj) })
    private fun opis(besedilo: Int) = TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(besedilo) }
    private fun gumb(besedilo: String, klik: () -> Unit) = Button(a, null, 0, R.style.Gw_Button).apply { text = besedilo; minimumHeight = dp(48); setOnClickListener { klik() } }

    private fun shrani(f: (NezeleniKlici) -> NezeleniKlici) {
        if (!NezeleniTelefon.spremeni(a, f)) Toast.makeText(a, R.string.didnt_work, Toast.LENGTH_LONG).show()
        osvezi()
    }

    fun osvezi() {
        val s = NezeleniTelefon.dobi(a)
        koren.removeAllViews()
        dodaj(TextView(a, null, 0, R.style.Gw_Heading).apply { setText(R.string.unwanted_title); isAccessibilityHeading = true }, 16)
        dodaj(CheckBox(a).apply {
            setText(R.string.unwanted_foreign)
            setTextAppearance(R.style.Gw_Body)
            minimumHeight = dp(48)
            isChecked = s.tujina.vklop
            setOnCheckedChangeListener { _, vklop ->
                shrani { it.nastaviTujino(vklop, it.tujina.izjeme, System.currentTimeMillis()) }
                if (vklop && !imaImenik()) prosiZaImenik()
            }
        }, 4)
        dodaj(opis(R.string.unwanted_foreign_note), 4)
        // brez imenika Lina znanega klicatelja ne loci od prevare: stevilke, ki jih je blokirala sama, zato zvonijo
        if (!imaImenik() && (s.tujina.vklop || s.blokirane.any { s.vnos(it)?.samodejno == true })) dodaj(gumb(a.getString(R.string.unwanted_contacts), ::prosiZaImenik), 8)
        if (s.tujina.vklop) {
            val imena = FilterKlicev.razberiIzjeme(s.tujina.izjeme).first.joinToString(", ") { FilterKlicev.imeIzjeme(it, jezik) }
            dodaj(gumb(a.getString(R.string.unwanted_countries_fmt, imena.ifEmpty { a.getString(R.string.unwanted_countries_none) })) { izberiDrzave(s) }, 8)
        }
        dodaj(gumb(a.getString(R.string.unwanted_blocked_fmt, s.blokirane.size)) { pokaziBlokirane(s) }.apply { isEnabled = s.blokirane.isNotEmpty() }, 8)
        dodaj(gumb(a.getString(R.string.unwanted_add)) { vpisi() }, 8)
    }

    private fun imaImenik() = a.checkSelfPermission(android.Manifest.permission.READ_CONTACTS) == android.content.pm.PackageManager.PERMISSION_GRANTED
    /** Izid sprejme DialerActivity ([KODA_IMENIK]) in osvezi ta pogled. */
    private fun prosiZaImenik() = a.requestPermissions(arrayOf(android.Manifest.permission.READ_CONTACTS), KODA_IMENIK)

    /** Drzave po imenu; izjema, ki ni drzava s seznama (npr. posamezna stevilka z racunalnika), je na vrhu in se da odstraniti. */
    private fun izberiDrzave(s: NezeleniKlici) {
        val zdaj = FilterKlicev.razberiIzjeme(s.tujina.izjeme).first
        val drzave = FilterKlicev.drzaveZaIzbiro(jezik)
        val vse = zdaj.filter { i -> drzave.none { it.first == i } }.map { it to it } + drzave
        val izbrane = LinkedHashSet(zdaj)
        AlertDialog.Builder(a, R.style.Gw_Dialog)
            .setTitle(R.string.unwanted_countries_title)
            .setMultiChoiceItems(vse.map { it.second }.toTypedArray(), BooleanArray(vse.size) { vse[it].first in izbrane }) { _, i, da ->
                if (da) izbrane += vse[i].first else izbrane -= vse[i].first
            }
            .setPositiveButton(android.R.string.ok) { _, _ -> shrani { it.nastaviTujino(it.tujina.vklop, izbrane.joinToString(", "), System.currentTimeMillis()) } }
            .setNegativeButton(android.R.string.cancel, null)
            .pokaziVarno()
    }

    private fun pokaziBlokirane(s: NezeleniKlici) {
        val imenik = si.safeer.lina.ContactSearch(a)
        val stevilke = s.blokirane
        // imena samo za prvih 50: ena poizvedba imenika na stevilko
        val napisi = stevilke.mapIndexed { i, st ->
            listOfNotNull(if (i < 50) imenik.nameOf(st) else null, st, a.getString(R.string.unwanted_auto).takeIf { s.vnos(st)?.samodejno == true }).joinToString(" · ")
        }
        AlertDialog.Builder(a, R.style.Gw_Dialog)
            .setTitle(R.string.unwanted_tap_unblock)
            .setItems(napisi.toTypedArray()) { _, i ->
                AlertDialog.Builder(a, R.style.Gw_Dialog).setTitle(napisi[i])
                    .setPositiveButton(R.string.unwanted_unblock) { _, _ -> shrani { it.blokiraj(stevilke[i], false, System.currentTimeMillis()) } }
                    .setNegativeButton(android.R.string.cancel, null)
                    .pokaziVarno()
            }
            .setNegativeButton(R.string.close, null)
            .pokaziVarno()
    }

    private fun vpisi() {
        val vnos = EditText(a, null, 0, R.style.Gw_Field).apply {
            inputType = InputType.TYPE_CLASS_PHONE
            isFocusable = true
            isFocusableInTouchMode = true
            setHint(R.string.unwanted_add_hint)
            filters = arrayOf(android.text.InputFilter.LengthFilter(30))
        }
        AlertDialog.Builder(a, R.style.Gw_Dialog)
            .setTitle(R.string.unwanted_add)
            .setView(vnos)
            .setPositiveButton(R.string.unwanted_block) { _, _ ->
                val st = vnos.text.toString()
                if (FilterKlicev.jeBlokirljiva(st)) shrani { it.blokiraj(st, true, System.currentTimeMillis()) }
                else Toast.makeText(a, R.string.unwanted_bad, Toast.LENGTH_LONG).show()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .pokaziVarno()
    }
}
