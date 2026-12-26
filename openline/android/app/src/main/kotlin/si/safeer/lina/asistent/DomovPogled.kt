package si.safeer.lina.asistent

import android.app.Activity
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import si.safeer.lina.R
import si.safeer.lina.samostojna.DelDneva
import si.safeer.lina.samostojna.PloscaDomov
import si.safeer.lina.samostojna.PostavitevSirine
import si.safeer.lina.samostojna.delDneva
import si.safeer.lina.samostojna.steviloDanes
import si.safeer.lina.samostojna.vrsticZadnjihKlicev
import si.safeer.lina.samostojna.vrsticaZadnjegaKlica
import si.safeer.lina.samostojna.zadnjiKlici
import java.time.ZoneId
import java.time.ZonedDateTime

/**
 * Domov brez drsenja (prenova 22. 11. 2026, NAVODILA-SEJA-LINA-TELEFON-UI-2211.md, svet Duck.ai): pozdrav v eni vrstici, vrstica
 * stanja (klik odpre Pripravo), kartica zadnjih klicev z gumbom »Vsi klici« (23. 11. 2026, nujni z rdeco piko), velik gumb
 * »Pogovor z Lino« in trije hitri gumbi (Klici, Povzetek, Zapiski). Vse se racuna iz lokalnih podatkov, zato dela brez racunalnika.
 */
class DomovPogled(
    private val a: Activity,
    private val odpri: (PloscaDomov) -> Unit,
    private val vprasaj: () -> Unit,
    private val odpriPripravo: () -> Unit,
    /** Odpre mapo z datotekami klicev (lastnik 22. 11. 2026: gumb »Odpri mapo« mora biti na domaci strani). */
    private val odpriMapoKlicev: () -> Unit = {},
) {
    private val pozdrav: TextView = a.findViewById(R.id.homeGreeting)
    private val gumbi: LinearLayout = a.findViewById(R.id.homeTiles)
    private val seznam: LinearLayout = a.findViewById(R.id.homeNoticesList)
    private val stevec: TextView = a.findViewById(R.id.homeTodayCount)
    /** Tablica brez telefonije: brez kartice in gumbov za klice. */
    private val klici = si.safeer.lina.shell.TajnicaZdravje.imaKlice(a)
    private var dvaStolpca = false

    /**
     * Hitri gumbi na Domovu (en skupni gradnik): ko je telefon seznanjen z racunalnikom (OpenClaw companion-node vzorec),
     * pokaze tudi hiter 1-klik gumb za Racunalnik / orkestrator neposredno z domacega zaslona.
     */
    private var zadnjiSeznanjen: Boolean? = null
    private fun hitriGumbi(seznanjen: Boolean): List<PloscaDomov> =
        (if (seznanjen) listOf(PloscaDomov.KLICI, PloscaDomov.RACUNALNIK, PloscaDomov.POVZETEK, PloscaDomov.ZAPISKI)
        else listOf(PloscaDomov.KLICI, PloscaDomov.POVZETEK, PloscaDomov.ZAPISKI))
            .filter { klici || (it != PloscaDomov.KLICI && it != PloscaDomov.POVZETEK) }

    init {
        a.findViewById<Button>(R.id.homeChat).setOnClickListener { vprasaj() }
        a.findViewById<View>(R.id.homeToday).setOnClickListener { odpri(PloscaDomov.POVZETEK) }
        a.findViewById<Button>(R.id.homeAllCalls).setOnClickListener { odpri(PloscaDomov.POVZETEK) }
        a.findViewById<View>(R.id.connectionRow).setOnClickListener { odpriPripravo() }
        a.findViewById<Button>(R.id.homeOpenFolder).setOnClickListener { odpriMapoKlicev() }
        if (!klici) for (id in listOf(R.id.homeToday, R.id.homeOpenFolder)) a.findViewById<View>(id).visibility = View.GONE
        zgradiGumbe(AsistentShramba.beri(a) != null)
    }

    /**
     * Siroko okno: levo stanje in zadnji klici, desno gumbi; ozko: en stolpec, kot je v postavitvi. Pogledi so isti, samo
     * prestavijo se. Na lezecem telefonu se pozdrav skrije, ker Domov ne drsi.
     */
    fun postavi(p: PostavitevSirine.Postavitev) {
        val domov: LinearLayout = a.findViewById(R.id.tabHome)
        val dva = p.dvaStolpca && klici
        pozdrav.visibility = if (dva && p.nizko) View.GONE else View.VISIBLE
        val rob = dp(p.odmik(if (klici) PostavitevSirine.DOMOV else PostavitevSirine.BRANJE, 24))
        domov.setPadding(rob, domov.paddingTop, rob, domov.paddingBottom)
        if (dva == dvaStolpca) return
        dvaStolpca = dva
        val levo = listOf(R.id.connectionRow, R.id.homeToday).map { a.findViewById<View>(it) }
        val desno = listOf(R.id.homeChat, R.id.homeTiles, R.id.homeOpenFolder).map { a.findViewById<View>(it) }
        val mesto = domov.indexOfChild(pozdrav) + 1
        if (!dva) domov.removeViewAt(mesto)
        for (v in levo + desno) (v.parent as LinearLayout).removeView(v)
        if (!dva) {
            (levo + desno).forEachIndexed { i, v -> domov.addView(v, mesto + i) }
            return
        }
        domov.addView(LinearLayout(a).apply {
            for ((i, pogledi) in listOf(levo, desno).withIndex()) {
                val stolpec = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
                pogledi.forEach(stolpec::addView)
                addView(stolpec, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { if (i > 0) marginStart = dp(24) })
            }
        }, mesto)
    }

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), a.resources.displayMetrics).toInt()

    private fun opis(p: PloscaDomov): Pair<Int, Int> = when (p) {
        PloscaDomov.POGOVOR -> R.drawable.ic_nav_lina to R.string.tab_chat
        PloscaDomov.KLICI -> R.drawable.ic_nav_calls to R.string.home_tile_calls
        PloscaDomov.POVZETEK -> R.drawable.ic_nav_lina to R.string.home_tile_summary
        PloscaDomov.ZAPISKI -> R.drawable.ic_notes to R.string.home_tile_notes
        PloscaDomov.PRIPRAVA -> R.drawable.ic_nav_phone to R.string.home_tile_setup
        PloscaDomov.RACUNALNIK -> R.drawable.ic_nav_computer to R.string.home_tile_computer
        PloscaDomov.NASTAVITVE -> R.drawable.ic_nav_settings to R.string.settings_title
    }

    private fun zgradiGumbe(seznanjen: Boolean) {
        if (zadnjiSeznanjen == seznanjen && gumbi.childCount > 0) return
        zadnjiSeznanjen = seznanjen
        val hitri = hitriGumbi(seznanjen)
        val razmik = if (hitri.size >= 4) dp(8) else dp(12)
        gumbi.removeAllViews()
        hitri.forEachIndexed { i, p ->
            val (ikona, naslov) = opis(p)
            gumbi.addView(Button(a, null, 0, R.style.Gw_Button).apply {
                setText(naslov)
                background = a.getDrawable(R.drawable.bg_tile)
                setCompoundDrawablesRelativeWithIntrinsicBounds(0, ikona, 0, 0)
                compoundDrawableTintList = android.content.res.ColorStateList.valueOf(a.getColor(R.color.accent))
                compoundDrawablePadding = dp(4)
                minHeight = dp(84)
                setPadding(dp(4), dp(12), dp(4), dp(10))
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                setOnClickListener { odpri(p) }
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { if (i > 0) marginStart = razmik }
            })
        }
    }

    /** Ob vsakem prikazu Domova: pozdrav po uri in imenu, stevilo danasnjih klicev in zadnji sprejeti klici (ime, cas, povzetek). */
    fun osvezi() {
        zgradiGumbe(AsistentShramba.beri(a) != null)
        val zdaj = ZonedDateTime.now()
        val dan = a.getString(when (delDneva(zdaj.hour)) {
            DelDneva.JUTRO -> R.string.home_greet_morning
            DelDneva.DAN -> R.string.home_greet_day
            DelDneva.VECER -> R.string.home_greet_evening
        })
        val ime = ImeUporabnika.preberi(a).first.trim()
        pozdrav.text = if (ime.isEmpty()) "$dan!" else "$dan, $ime!"

        val zapisi = try { DnevnikKlicevSkupni.dobi(a).seznamPoDatumu() } catch (e: Exception) { emptyList() }
        val cona = ZoneId.systemDefault()
        val ms = System.currentTimeMillis()
        val n = steviloDanes(zapisi, ms, cona)
        stevec.text = if (n > 0) a.getString(R.string.home_today_fmt, n) else ""
        seznam.removeAllViews()
        // Zadnji klici (3–5 po visini zaslona), ne samo danasnji: Domov se ne sme drsati, preostanek je na zaslonu Sprejeti klici.
        val cfg = a.resources.configuration
        val izbrani = zadnjiKlici(zapisi, vrsticZadnjihKlicev(cfg.screenHeightDp, cfg.fontScale, dvaStolpca))
        if (izbrani.isEmpty()) {
            seznam.addView(TextView(a, null, 0, R.style.Gw_Muted).apply { setText(R.string.home_recent_none) })
            return
        }
        // Ime iz imenika samo za prikazane vrstice (starejsi zapisi ga nimajo shranjenega); napaka imenika ne sme podreti Domova.
        val zImeni = runCatching { si.safeer.lina.ContactSearch(a).zaPrikaz(izbrani) }.getOrDefault(izbrani)
        for (v in zImeni.map { vrsticaZadnjegaKlica(it, ms, cona, najvecZnakov = 60) }) {
            val kdo = v.kdo.ifEmpty { a.getString(R.string.home_hidden_number) }
            seznam.addView(LinearLayout(a).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(3), 0, dp(3))
                addView(LinearLayout(a).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    addView(View(a).apply {
                        background = a.getDrawable(R.drawable.dot)
                        backgroundTintList = android.content.res.ColorStateList.valueOf(a.getColor(if (v.nujno) R.color.bad else R.color.accent))
                        layoutParams = LinearLayout.LayoutParams(dp(10), dp(10)).apply { marginEnd = dp(10) }
                    })
                    addView(TextView(a, null, 0, R.style.Gw_Body).apply {
                        text = kdo
                        maxLines = 1
                        ellipsize = android.text.TextUtils.TruncateAt.END
                        layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    addView(TextView(a, null, 0, R.style.Gw_Muted).apply {
                        text = v.ura
                        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(8) }
                    })
                })
                if (v.sporocilo.isNotEmpty()) addView(TextView(a, null, 0, R.style.Gw_Muted).apply {
                    text = v.sporocilo
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                    setPadding(dp(20), 0, 0, 0)
                })
                contentDescription = listOf(v.ura, kdo, v.sporocilo, if (v.nujno) a.getString(R.string.home_urgent) else "")
                    .filter { it.isNotEmpty() }.joinToString(", ")
            })
        }
    }
}
