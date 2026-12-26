package si.safeer.lina.asistent

import android.app.Activity
import android.content.Context
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import si.safeer.lina.R
import si.safeer.lina.samostojna.ImeTozilnik

/**
 * Ime uporabnika za pozdrav osebne tajnice (lastnik 21. 11. 2026: »Poklicali ste Tomaža«; brez imena »Dosegli ste glasovno tajnico.«).
 * Shranjeno lokalno v telefonu (zasebne nastavitve aplikacije); klic ga prebere ob vsakem zacetku (LokalniPrehodUpravljalnik).
 */
object ImeUporabnika {
    const val PREFS = "lina_ime"
    const val KLJUC_IME = "ime"
    const val KLJUC_TOZILNIK = "tozilnik"
    /** Stikalo »Ime povej samo znanim klicateljem« (lastnik 23. 11. 2026), privzeto vklopljeno. */
    const val KLJUC_SAMO_ZNANIM = "samo_znanim"
    private const val NAJVEC = 60

    fun preberi(c: Context): Pair<String, String> {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return (p.getString(KLJUC_IME, "") ?: "") to (p.getString(KLJUC_TOZILNIK, "") ?: "")
    }

    /** Spol uporabnika (lastnik 9. 12. 2026): »moski«, »zenski«, »neopredeljeno«; prazno = se ni izbran. */
    const val KLJUC_SPOL = "spol"
    val SPOLI = listOf("moski", "zenski", "neopredeljeno")

    fun spol(c: Context): String = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KLJUC_SPOL, "").orEmpty().takeIf { it in SPOLI }.orEmpty()

    fun shraniSpol(c: Context, spol: String) {
        if (spol in SPOLI) c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KLJUC_SPOL, spol).apply()
    }

    fun samoZnanim(c: Context): Boolean = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KLJUC_SAMO_ZNANIM, true)

    fun nastaviSamoZnanim(c: Context, vklop: Boolean) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KLJUC_SAMO_ZNANIM, vklop).apply()
    }

    fun shrani(c: Context, ime: String, tozilnik: String) {
        fun cisto(s: String) = s.replace(Regex("\\s+"), " ").trim().take(NAJVEC)
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KLJUC_IME, cisto(ime)).putString(KLJUC_TOZILNIK, cisto(tozilnik)).apply()
    }
}

/**
 * Razdelek »Kako vam je ime?« v nastavitvah asistentke (pred spletnimi orodji): ime, predlog tozilnika (popravljiv) in predogled pozdrava.
 * Vstavi se v [vsebnik] od mesta [zacetek]; [dodanih] pove, koliko pogledov je dodal.
 */
class ImeUporabnikaPogled(private val a: Activity, private val vsebnik: LinearLayout, zacetek: Int) {
    companion object {
        /** Koda zahteve za imenik; rezultat ni potreben (ob naslednjem klicu se dovoljenje preveri znova). */
        const val KODA_IMENIK = 1031
    }
    var dodanih = 0
        private set
    private fun dp(v: Int) = (v * a.resources.displayMetrics.density).toInt()

    init {
        var mesto = zacetek
        fun vrstica(v: View, zgoraj: Int) = vsebnik.addView(
            v, mesto++.also { dodanih++ },
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(zgoraj) },
        )
        val (ime0, toz0) = ImeUporabnika.preberi(a)
        vrstica(TextView(a).apply { setTextAppearance(R.style.Gw_Heading); setText(R.string.name_title) }, 16)
        vrstica(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.name_note) }, 4)
        fun polje(hint: Int, vrednost: String) = EditText(a, null, 0, R.style.Gw_Field).apply {
            setHint(hint)
            setText(vrednost)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PERSON_NAME or InputType.TYPE_TEXT_FLAG_CAP_WORDS
            filters = arrayOf(android.text.InputFilter.LengthFilter(60))
            // Slog polja jih sicer pusti nefokusirana (zaslon 22. 11. 2026: vnos ni bil mogoc); enako kot polja kljucev.
            isFocusable = true
            isFocusableInTouchMode = true
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
        }
        val imePolje = polje(R.string.name_hint, ime0).also { vrstica(it, 8) }
        val tozPolje = polje(R.string.name_acc_hint, toz0).also { vrstica(it, 8) }
        // Spol (lastnik 9. 12. 2026): Lina o uporabniku govori v pravem spolu; izbira se shrani takoj.
        vrstica(TextView(a).apply { setTextAppearance(R.style.Gw_Body); setText(R.string.name_gender_title); isAccessibilityHeading = true }, 12)
        vrstica(android.widget.RadioGroup(a).apply {
            orientation = LinearLayout.VERTICAL
            contentDescription = a.getString(R.string.name_gender_title)
            val izbran = ImeUporabnika.spol(a)
            for ((vrednost, besedilo) in listOf("moski" to R.string.name_gender_male, "zenski" to R.string.name_gender_female, "neopredeljeno" to R.string.name_gender_undisclosed)) {
                addView(android.widget.RadioButton(a).apply {
                    id = View.generateViewId()
                    setText(besedilo)
                    setTextAppearance(R.style.Gw_Body)
                    minimumHeight = dp(48)
                    isChecked = vrednost == izbran
                    setOnCheckedChangeListener { _, da -> if (da) ImeUporabnika.shraniSpol(a, vrednost) }
                })
            }
        }, 4)
        val predogled = TextView(a).apply { setTextAppearance(R.style.Gw_Muted); accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        vrstica(predogled, 6)
        val shrani = Button(a, null, 0, R.style.Gw_Button).apply { setText(R.string.name_save) }
        vrstica(shrani, 8)
        // Lastnik 23. 11. 2026 (po klicu prevaranta): ime samo znanim klicateljem; stikalo se shrani takoj.
        vrstica(android.widget.CheckBox(a).apply {
            setText(R.string.name_known_only)
            setTextAppearance(R.style.Gw_Body)
            minimumHeight = dp(48)
            isChecked = ImeUporabnika.samoZnanim(a)
            setOnCheckedChangeListener { _, vklop -> ImeUporabnika.nastaviSamoZnanim(a, vklop) }
        }, 12)
        vrstica(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.name_known_only_note) }, 4)
        // Imenik: brez dovoljenja je vsak klicatelj neznan (brez imena v pozdravu in v seznamu klicev); zavrnitev nicesar ne pokvari.
        if (a.checkSelfPermission(android.Manifest.permission.READ_CONTACTS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            vrstica(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.contacts_permission_reason) }, 8)
            vrstica(Button(a, null, 0, R.style.Gw_Button).apply {
                setText(R.string.contacts_permission_allow)
                setOnClickListener { a.requestPermissions(arrayOf(android.Manifest.permission.READ_CONTACTS), KODA_IMENIK) }
            }, 6)
        }

        fun osvezi() {
            val ime = imePolje.text.toString()
            // Predlog tozilnika je viden kot namig polja; rocni vnos ima prednost.
            tozPolje.hint = ImeTozilnik.imeVTozilniku(ime).ifEmpty { a.getString(R.string.name_acc_hint) }
            predogled.text = a.getString(R.string.name_preview_fmt, ImeTozilnik.pozdrav(ime, tozPolje.text.toString()))
        }
        val opazovalec = object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, z: Int, c: Int, p: Int) {}
            override fun onTextChanged(s: CharSequence?, z: Int, b: Int, c: Int) {}
            override fun afterTextChanged(s: Editable?) = osvezi()
        }
        imePolje.addTextChangedListener(opazovalec)
        tozPolje.addTextChangedListener(opazovalec)
        shrani.setOnClickListener {
            ImeUporabnika.shrani(a, imePolje.text.toString(), tozPolje.text.toString())
            predogled.text = a.getString(R.string.name_saved_fmt, ImeTozilnik.pozdrav(imePolje.text.toString(), tozPolje.text.toString()))
            (a.getSystemService(Activity.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager)?.hideSoftInputFromWindow(vsebnik.windowToken, 0)
        }
        osvezi()
    }
}
