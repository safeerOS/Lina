package si.safeer.lina.asistent

import android.app.Activity
import android.app.AlertDialog
import android.app.Dialog
import android.app.KeyguardManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Typeface
import android.os.Bundle
import android.speech.RecognizerIntent
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import si.safeer.lina.AppLocale
import si.safeer.lina.R
import si.safeer.lina.podpis.DeloZaslona
import si.safeer.lina.podpis.IzidOdgovoraVprasanja
import si.safeer.lina.podpis.IzidZaslona
import si.safeer.lina.podpis.SlikaOkna
import si.safeer.lina.podpis.UkazZaslona
import si.safeer.lina.podpis.Ustavitev
import si.safeer.lina.podpis.VprasanjaLine
import si.safeer.lina.podpis.VrstaVprasanjaZaslona
import si.safeer.lina.podpis.ZaslonLine
import si.safeer.lina.pokaziVarno

/**
 * Vprasanje naloge z racunalnika. Enaka pravila kot PotrditevDejanjaActivity: neizvozena, brez showWhenLocked, odklenjenost se prebere ob
 * kliku. Obvestilo sme zavrniti takoj; dovolitev je samo tu, po ogledu celega besedila. Namen nosi samo kljuc (racunalnik|id); vsebina
 * pride iz podpisane poizvedbe.
 * Delo na Lininem zaslonu (lastnik 22. 12. 2026): isto okno pokaze tudi korak ter Ustavi, Dopolni in Spremeni, ob vprasanju in brez njega.
 */
class VprasanjeRacunalnikaActivity : Activity() {
    @Volatile private var okno: AlertDialog? = null
    /** L1b: slika okna cez ves zaslon. */
    private var povecava: Dialog? = null
    private var prikazanId: String? = null
    /** Odprt vnos za »Dopolni« ali »Spremeni«: besedilo prezivi zasuk in narek. */
    private var vnos: Vnos? = null
    private class Vnos(val kljuc: String, val ukaz: UkazZaslona, val polje: EditText)

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(AppLocale.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        odprta = this
        val prej = savedInstanceState?.getString(VprasanjaRacunalnika.EXTRA_DELO)
        pokazi(if (prej == null) intent else Intent().putExtra(VprasanjaRacunalnika.EXTRA_DELO, prej)
            .putExtra(VprasanjaRacunalnika.EXTRA_UKAZ, savedInstanceState.getString(VprasanjaRacunalnika.EXTRA_UKAZ)).putExtra(BESEDILO, savedInstanceState.getString(BESEDILO)))
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        vnos?.let {
            outState.putString(VprasanjaRacunalnika.EXTRA_DELO, it.kljuc)
            outState.putString(VprasanjaRacunalnika.EXTRA_UKAZ, it.ukaz.name)
            outState.putString(BESEDILO, it.polje.text.toString())
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        pokazi(intent)
    }

    override fun onDestroy() {
        zapriOkno()
        if (odprta === this) odprta = null
        super.onDestroy()
    }

    companion object {
        @Volatile private var odprta: VprasanjeRacunalnikaActivity? = null
        private const val ZAMIK_GUMBA_MS = 500L
        private const val BESEDILO = "besedilo"
        private const val ZAHTEVA_NAREK = 1

        /** Vprasanje [id] ni vec odprto: okno z njim se zapre, okno drugega vprasanja ostane. */
        fun zapri(id: String) { odprta?.let { a -> a.runOnUiThread { if (a.prikazanId == id && !a.isFinishing) { a.sporoci(R.string.zas_question_closed); a.finish() } } } }
    }

    private fun odklenjena(): Boolean = !(getSystemService(KeyguardManager::class.java)?.isKeyguardLocked ?: true)

    private fun sporoci(besedilo: Int) = Toast.makeText(this, besedilo, Toast.LENGTH_LONG).show()

    /** En del besedila vprasanja; koda = ukaz ali vnos orodja, s pisavo enake sirine. */
    private class Del(val besedilo: String, val slog: Int = R.style.Gw_Body, val koda: Boolean = false)

    private fun pokazi(namen: Intent, poPoizvedbi: Boolean = false) {
        zapriOkno()
        namen.getStringExtra(VprasanjaRacunalnika.EXTRA_DELO)?.let { pokaziDelo(namen, it, poPoizvedbi); return }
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
        val zaslon = v.zaslon
        val slika = if (zaslon == VrstaVprasanjaZaslona.SLIKA) ImageView(this) else null
        val ukaz = if (v.zaRacunalnik || zaslon != null) null else VprasanjaLine.ukazIzPredogleda(v.predogled)
        // vsi deli so v istem drsnem delu: lastno drsenje predogleda bi zaobslo dokaz branja (koJePrebrano)
        val deli = listOfNotNull(
            Del(getString(R.string.pcq_computer, o.racunalnik.ime), R.style.Gw_Muted),
            Del(getString(if (ukaz != null) R.string.pcq_wants_run else R.string.assistant_approval_tool, v.orodje)).takeUnless { v.zaRacunalnik || zaslon != null },
            ukaz?.let { Del("\u202D$it\u202C", koda = true) }, // od leve proti desni: crke druge smeri ne zamenjajo argumentov
            Del(getString(R.string.pcq_risky)).takeIf { v.nevarno },
            // slika pride posebej (naloziSliko); brez nje to pove njen napis
            if (v.zaRacunalnik) Del(getString(R.string.pcq_answer_there)) else if (v.odrezano && slika == null) Del(getString(R.string.pcq_cut)) else null,
            // vprasanje z Lininega zaslona je ze stavek za lastnika, ne vnos orodja; predogled ostane cel
            Del(getString(R.string.assistant_approval_preview), R.style.Gw_Muted).takeUnless { v.zaRacunalnik || zaslon != null },
            Del(v.predogled, koda = !v.zaRacunalnik && zaslon == null),
        )
        val (da, ne) = gumba(zaslon)
        // delo tega vprasanja: »Ustavi« iz okna velja zanj, tudi ce je telefon medtem izvedel za novejse
        val delo = VprasanjaRacunalnika.deloNa(o.racunalnik.odtis)?.takeIf { it.zaslon.koda == v.koda }
            ?: VprasanjaRacunalnika.Delo(o.racunalnik, DeloZaslona(v.koda.orEmpty(), "", null, null, ""), true)
        val prvi = if (zaslon?.samoPrvi == true && v.smeDovoliti) gumb(R.string.zas_allow_first) { dovoliSamoPrvi(o) } else null
        // bralnik zaslona pomika ne potrebuje, zato je njegov dokaz fokus na tej oznaki za besedilom (koJePrebrano)
        val konec = TextView(this, null, 0, R.style.Gw_Muted).apply { setText(R.string.zas_end); setPadding(dp(24), dp(4), dp(24), dp(4)); visibility = if (bralnik()) View.VISIBLE else View.GONE }
        val napisSlike = TextView(this, null, 0, R.style.Gw_Muted).apply {
            setText(R.string.zas_picture_loading); setPadding(dp(24), dp(4), dp(24), dp(4))
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            visibility = if (slika == null) View.GONE else View.VISIBLE
        }
        val stran = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            for (del in deli) addView(TextView(context, null, 0, del.slog).apply {
                text = del.besedilo
                if (del.koda) typeface = Typeface.MONOSPACE
                setPadding(dp(24), dp(if (del.koda) 2 else 12), dp(24), dp(4))
            })
            if (slika != null) addView(slika)
            addView(napisSlike)
            addView(konec)
        }
        val besedilo = ScrollView(this).apply { addView(stran) }
        val namig = TextView(this, null, 0, R.style.Gw_Muted).apply { setText(R.string.zas_read_all); setPadding(dp(24), dp(4), dp(24), 0); visibility = View.GONE }
        val vsebina = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            // drsi samo besedilo; namig in gumbi ostanejo vidni
            addView(besedilo, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
            addView(namig)
        }
        val gradnja = AlertDialog.Builder(this).setTitle(VprasanjaRacunalnika.naslov(v)).setView(vsebina).setCancelable(false)
            .setNeutralButton(R.string.close) { _, _ -> finish() }
        if (v.smeDovoliti) gradnja.setPositiveButton(da) { _, _ -> odgovori(o, true) }
        if (slika != null) gradnja.setPositiveButton(da) { _, _ -> dovoliSliko(o) }
        // »Ustavi« je vedno ustavitev naloge, ne odgovor na vprasanje: velja tudi, ce je okno na racunalniku medtem ze odgovorilo
        if (v.smeZavrniti) gradnja.setNegativeButton(ne) { _, _ -> if (zaslon?.zavrniUstavi == true) ustaviDelo(delo) else odgovori(o, false) }
        if (zaslon != null) vsebina.addView(ukaziDela(delo, zUstavi = !zaslon.zavrniUstavi, prvi))
        val d = gradnja.pokaziVarno()
        okno = d
        val dovoljenja = listOfNotNull(d.getButton(AlertDialog.BUTTON_POSITIVE)?.takeIf { v.smeDovoliti || slika != null }, prvi)
        dovoljenja.forEach { it.isEnabled = false }
        // okno se lahko pokaze pod prstom: najprej kratek zamik, nato mora biti prebran konec besedila (pri nacrtu vsi kliki)
        val odkleni = { besedilo.postDelayed({ koJePrebrano(besedilo, konec, namig) { dovoljenja.forEach { it.isEnabled = true } } }, ZAMIK_GUMBA_MS) }
        if (slika == null) odkleni() else naloziSliko(o, d, slika, napisSlike) { odkleni() }
    }

    /**
     * L1b: slika okna za to vprasanje, samo v odklenjeni Lini in samo v pomnilniku; posnetka zaslona ali predogleda med nedavnimi je ni. [potem]
     * sele, ko je prikazana cela (pod besedilom, zato jo zajame tudi pomik do konca). Brez nje je tu mogoce samo zavrniti.
     */
    private fun naloziSliko(o: VprasanjaRacunalnika.Odprto, d: AlertDialog, pogled: ImageView, napis: TextView, potem: () -> Unit) {
        for (w in listOfNotNull(window, d.window)) w.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        fun velja() = okno === d && !isFinishing && !isDestroyed
        fun prikazi(bmp: Bitmap?) {
            if (!velja()) return
            napis.setText(if (bmp == null) R.string.zas_picture_failed else R.string.zas_picture_zoom)
            if (bmp == null) { d.getButton(AlertDialog.BUTTON_POSITIVE)?.visibility = View.GONE; return }
            pogled.adjustViewBounds = true
            pogled.contentDescription = getString(R.string.zas_picture)
            pogled.setPadding(dp(24), dp(4), dp(24), dp(4))
            pogled.setImageBitmap(bmp)
            pogled.setOnClickListener { povecajSliko(bmp) }
            potem()
        }
        if (!odklenjena()) { prikazi(null); return }
        var desetin = 0L
        VprasanjaRacunalnika.slika(this, o, napredek = { prejeto, vse ->
            // po mobilni povezavi lahko tece minuto: odstotki vsakih 10, da bralnik zaslona ne govori brez konca; zaprto okno prenos prekine
            val zdaj = if (vse > 0) prejeto * 10 / vse else 0
            if (zdaj > desetin) { desetin = zdaj; runOnUiThread { if (velja()) napis.text = getString(R.string.zas_picture_progress, (zdaj * 10).toInt()) } }
            velja()
        }) { s ->
            val bmp = (s as? SlikaOkna.Png)?.bajti?.let { runCatching { BitmapFactory.decodeByteArray(it, 0, it.size) }.getOrNull() }
            runOnUiThread { prikazi(bmp) }
        }
    }

    private fun povecajSliko(bmp: Bitmap) {
        val cel = Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        cel.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        cel.setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            fitsSystemWindows = true
            addView(SlikaOknaPogled(context, bmp).apply { contentDescription = getString(R.string.zas_picture) }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
            addView(gumb(R.string.close, R.style.Gw_Button_Solid) { cel.dismiss() }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        })
        povecava = cel
        cel.show()
    }

    private fun bralnik(): Boolean = getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true

    /**
     * Enkrat [potem], ko je lastnik prisel do konca besedila: konec je na zaslonu, z bralnikom zaslona pa je njegov fokus na oznaki [konec]
     * (vidnost zanj ni dokaz, da je besedilo slisal). Do takrat [namig] pove, zakaj gumba ne delata.
     */
    private fun koJePrebrano(besedilo: ScrollView, konec: View, namig: View, potem: () -> Unit) {
        if (!besedilo.isLaidOut) { besedilo.postDelayed({ koJePrebrano(besedilo, konec, namig, potem) }, ZAMIK_GUMBA_MS); return }
        var caka = true
        fun prebrano() {
            if (!caka) return
            caka = false
            namig.visibility = View.GONE
            potem()
        }
        fun viden() = !bralnik() && !besedilo.canScrollVertically(1)
        if (viden() || bralnik() && konec.isAccessibilityFocused) { prebrano(); return }
        namig.visibility = View.VISIBLE
        besedilo.setOnScrollChangeListener { _, _, _, _, _ -> if (viden()) prebrano() }
        konec.accessibilityDelegate = object : View.AccessibilityDelegate() {
            override fun sendAccessibilityEvent(host: View, eventType: Int) {
                super.sendAccessibilityEvent(host, eventType)
                if (eventType == AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED) prebrano()
            }
        }
    }

    private fun zapriOkno() {
        runCatching { povecava?.dismiss() }
        povecava = null
        runCatching { okno?.dismiss() }
        okno = null
        vnos = null
    }

    /** Kaj pomenita gumba pri vprasanju te vrste; »ne« na »naj nadaljujem?« nalogo ustavi. */
    private fun gumba(z: VrstaVprasanjaZaslona?): Pair<Int, Int> = when (z) {
        VrstaVprasanjaZaslona.POTRDITEV, VrstaVprasanjaZaslona.SLIKA -> R.string.zas_allow_once to R.string.app_ctrl_deny
        VrstaVprasanjaZaslona.NACRT, VrstaVprasanjaZaslona.NACRT_ALI_PRVI -> R.string.zas_allow_all to R.string.app_ctrl_deny
        VrstaVprasanjaZaslona.CAKAM -> R.string.zas_done to R.string.zas_stop
        VrstaVprasanjaZaslona.POLOVICA -> R.string.zas_continue to R.string.zas_stop
        null -> R.string.app_ctrl_allow to R.string.app_ctrl_deny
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
                IzidOdgovoraVprasanja.ZAPRTO -> R.string.zas_answered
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

    /* ---------------------------------------------------------------- delo na Lininem zaslonu */

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun gumb(napis: Int, slog: Int = R.style.Gw_Button, obKliku: () -> Unit) = Button(this, null, 0, slog).apply {
        setText(napis)
        minimumHeight = dp(48)
        setOnClickListener { obKliku() }
    }

    /** Ustavi, Dopolni in Spremeni pod besedilom okna; [prvi] = »Samo prvi korak« nacrta (odklene ga isti pogoj kot »Dovoli«). */
    private fun ukaziDela(d: VprasanjaRacunalnika.Delo, zUstavi: Boolean, prvi: Button? = null): View = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(8), dp(16), 0)
        if (prvi != null) addView(prvi)
        val vrsta = LinearLayout(context)
        if (zUstavi) vrsta.addView(gumb(R.string.zas_stop) { ustaviDelo(d) })
        vrsta.addView(gumb(R.string.zas_add) { vnesi(d, UkazZaslona.DOPOLNI) })
        vrsta.addView(gumb(R.string.zas_change) { vnesi(d, UkazZaslona.SPREMENI) })
        // enako siroki gumbi; daljsi prevod se prelomi, nikoli ne odreze
        for (i in 0 until vrsta.childCount) vrsta.getChildAt(i).layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f).apply { if (i > 0) marginStart = dp(8) }
        addView(vrsta)
    }

    /** Iz obvestila ali kartice: vprasanje, ce caka, sicer korak in ukazi; gumb »Dopolni« ali »Spremeni« odpre naravnost vnos. */
    private fun pokaziDelo(namen: Intent, kljuc: String, poPoizvedbi: Boolean) {
        prikazanId = null
        val odtis = kljuc.substringBefore('|')
        val d = VprasanjaRacunalnika.deloNa(odtis)
        if (d == null) {
            if (poPoizvedbi) { sporoci(R.string.zas_over); finish(); return }
            sporoci(R.string.builds_loading)
            VprasanjaRacunalnika.osvezi(this) { runOnUiThread { if (!isFinishing && !isDestroyed) pokazi(namen, true) } }
            return
        }
        UkazZaslona.entries.find { it.name == namen.getStringExtra(VprasanjaRacunalnika.EXTRA_UKAZ) }?.let { vnesi(d, it, namen.getStringExtra(BESEDILO).orEmpty()); return }
        VprasanjaRacunalnika.vsaOdprta().find { it.racunalnik.odtis == odtis && it.vprasanje.koda == d.zaslon.koda }
            ?.let { pokazi(Intent().putExtra(VprasanjaRacunalnika.EXTRA_ID, it.kljuc)); return }
        okno = AlertDialog.Builder(this).setTitle(R.string.zas_title).setMessage(VprasanjaRacunalnika.opisDela(this, d)).setView(ukaziDela(d, zUstavi = true)).setCancelable(false)
            .setNeutralButton(R.string.close) { _, _ -> finish() }
            .pokaziVarno()
    }

    private fun ustaviDelo(d: VprasanjaRacunalnika.Delo) {
        sporoci(R.string.zas_stopping)
        val app = applicationContext
        VprasanjaRacunalnika.ustaviDelo(this, d.kljuc) { pokaziToast(app, izidUstavitve(it)) }
        finish()
    }

    private fun dovoliSamoPrvi(o: VprasanjaRacunalnika.Odprto) = dovoliZaslonu(o, R.string.zas_first_allowed, VprasanjaRacunalnika::dovoliSamoPrvi)

    private fun dovoliSliko(o: VprasanjaRacunalnika.Odprto) = dovoliZaslonu(o, R.string.zas_picture_allowed, VprasanjaRacunalnika::dovoliSliko)

    /** Dovoljenje, ki ga pot »dovoli« ne pozna; enaka pravila kot [odgovori]. */
    private fun dovoliZaslonu(o: VprasanjaRacunalnika.Odprto, uspeh: Int, poslji: (Context, VprasanjaRacunalnika.Odprto, (IzidZaslona) -> Unit) -> Unit) {
        if (!odklenjena()) { sporoci(R.string.app_ctrl_res_locked); finish(); return }
        if (VprasanjaLine.jePoteklo(o.vprasanje, java.time.Instant.now())) { sporoci(R.string.zas_answered); finish(); return }
        prikazanId = null
        val app = applicationContext
        poslji(this, o) { izid -> pokaziToast(app, if (izid == IzidZaslona.NE_TECE) R.string.zas_answered else izidUkaza(izid, uspeh)) }
        finish()
    }

    /** Vnos za »Dopolni« ali »Spremeni«: tipkanje ali narek v isto polje; poslje ga sele gumb, na odklenjenem telefonu. Ob neuspehu besedilo ostane. */
    private fun vnesi(delo: VprasanjaRacunalnika.Delo, ukaz: UkazZaslona, besedilo: String = "") {
        if (!odklenjena()) { sporoci(R.string.app_ctrl_res_locked); finish(); return }
        zapriOkno()
        prikazanId = null
        var d = delo
        val opis = TextView(this, null, 0, R.style.Gw_Muted)
        fun pokaziOpis() { opis.text = listOfNotNull(VprasanjaRacunalnika.opisDela(this, d), getString(R.string.zas_pending_note).takeIf { d.caka }).joinToString("\n\n") }
        pokaziOpis()
        val polje = EditText(this, null, 0, R.style.Gw_Field).apply {
            isFocusable = true
            isFocusableInTouchMode = true
            setHint(if (ukaz == UkazZaslona.DOPOLNI) R.string.zas_add_hint else R.string.zas_change_hint)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            minimumHeight = dp(48)
            maxLines = 6
            setText(besedilo)
            setSelection(text.length)
        }
        val stevec = TextView(this, null, 0, R.style.Gw_Muted)
        val napaka = TextView(this, null, 0, R.style.Gw_Body).apply { visibility = View.GONE; accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE }
        fun sporociVOknu(b: String) { napaka.text = b; napaka.visibility = View.VISIBLE }
        val stolpec = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0) }
        val razmik = { LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) } }
        for (pogled in listOf(opis, polje, stevec, gumb(R.string.chat_mic) { narekuj() }, napaka)) stolpec.addView(pogled, razmik())
        val trenutno = Vnos(d.kljuc, ukaz, polje)
        vnos = trenutno
        val o = AlertDialog.Builder(this).setTitle(if (ukaz == UkazZaslona.DOPOLNI) R.string.zas_add_title else R.string.zas_change_title)
            .setView(ScrollView(this).apply { addView(stolpec) }).setCancelable(false)
            .setPositiveButton(R.string.assistant_send, null)
            .setNegativeButton(R.string.assistant_confirm_cancel) { _, _ -> finish() }
            .pokaziVarno()
        okno = o
        val poslji = o.getButton(AlertDialog.BUTTON_POSITIVE)
        var posiljam = false
        // predolgo besedilo ostane vidno z mejo; telefon ga nikoli ne odreze sam
        fun preveri() {
            val n = polje.text.trim().length
            stevec.text = getString(R.string.zas_count, n, ukaz.najvec)
            poslji.isEnabled = !posiljam && ZaslonLine.smePoslati(ukaz, polje.text.toString())
            if (n > ukaz.najvec) sporociVOknu(getString(R.string.zas_too_long, ukaz.najvec)) else napaka.visibility = View.GONE
        }
        preveri()
        polje.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) = preveri()
        })
        poslji.setOnClickListener {
            if (!odklenjena()) { sporociVOknu(getString(R.string.app_ctrl_res_locked)); return@setOnClickListener }
            posiljam = true
            preveri()
            val uspeh = if (ukaz == UkazZaslona.DOPOLNI) R.string.zas_sent_add else R.string.zas_sent_change
            VprasanjaRacunalnika.posljiDelu(this, d, ukaz, polje.text.toString()) { izid ->
                if (izid == IzidZaslona.SPREJETO) pokaziToast(this, uspeh)
                runOnUiThread {
                    if (isFinishing || isDestroyed || vnos !== trenutno) return@runOnUiThread
                    if (izid == IzidZaslona.SPREJETO) { finish(); return@runOnUiThread }
                    posiljam = false
                    preveri()
                    sporociVOknu(getString(izidUkaza(izid, uspeh)))
                    // naloga je medtem druga: lastnik vidi, kaj tece zdaj, in poslje znova sam
                    if (izid == IzidZaslona.NE_TECE) VprasanjaRacunalnika.osvezi(this) { runOnUiThread { VprasanjaRacunalnika.deloNa(d.racunalnik.odtis)?.let { d = it; pokaziOpis() } } }
                }
            }
        }
    }

    private fun narekuj() {
        val namen = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, resources.configuration.locales[0].toLanguageTag())
        try { startActivityForResult(namen, ZAHTEVA_NAREK) } catch (_: ActivityNotFoundException) { sporoci(R.string.chat_mic_fail) }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val izrek = data?.takeIf { requestCode == ZAHTEVA_NAREK && resultCode == RESULT_OK }?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull() ?: return
        vnos?.polje?.run { setText(listOf(text.toString().trimEnd(), izrek).filter { it.isNotEmpty() }.joinToString(" ")); setSelection(text.length) }
    }
}

/** Izid ukaza Lininemu zaslonu, ki ni uspel; [uspeh] = besedilo za SPREJETO. */
internal fun izidUkaza(izid: IzidZaslona, uspeh: Int): Int = when (izid) {
    IzidZaslona.SPREJETO -> uspeh
    IzidZaslona.NE_TECE -> R.string.zas_gone
    IzidZaslona.NEDOSEGLJIV -> R.string.zas_unreachable
    IzidZaslona.NEZNAN -> R.string.zas_unknown
    IzidZaslona.NI_POTRDITVE -> R.string.builds_need_warning
    IzidZaslona.NAPAKA -> R.string.didnt_work
}

/** Toast iz ozadja, tudi ko se je okno ze zaprlo. */
internal fun pokaziToast(c: Context, besedilo: Int) {
    val app = c.applicationContext
    android.os.Handler(android.os.Looper.getMainLooper()).post { Toast.makeText(app, AppLocale.wrap(app).getString(besedilo), Toast.LENGTH_LONG).show() }
}

/** »Ustavljena« sele po potrditvi racunalnika; ce tece druga naloga, to pove (ustavi jo gumb na obvestilu ali kartici). */
internal fun izidUstavitve(u: Ustavitev): Int = if (u.ustavljeno) R.string.zas_stopped else if (u.druga != null) R.string.zas_other else R.string.zas_stop_failed
