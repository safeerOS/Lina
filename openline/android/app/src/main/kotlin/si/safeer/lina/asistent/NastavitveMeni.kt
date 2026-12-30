package si.safeer.lina.asistent

import android.app.Activity
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import si.safeer.lina.R

/**
 * Nastavitve s podmeniji (lastnik 22. 11. 2026: »tudi na telefonu morejo imeti nastavitve več podmenijev, da olajša uporabniku
 * brskanje«). Obstojeci razdelki zavihka Nastavitve se ob zagonu razdelijo v skupine; zacetni zaslon je seznam podmenijev,
 * izbran podmeni pokaze samo svojo skupino z vrstico »‹ Nastavitve«. Pogledi ostanejo isti (NastavitveKljuciPogled in ostali
 * jih se naprej upravljajo), samo prestavijo se v svoje plosce.
 */
class NastavitveMeni(
    private val a: Activity, private val odpriPripravo: () -> Unit, private val odpriRacunalnik: () -> Unit,
    /** Nastavitve > O Lini: opozorilo (osebna raba, odgovornost, nadzor), vedno dosegljivo (24. 11. 2026). */
    private val odpriOLini: () -> Unit,
    /** Odprla so se »Mozgani in kljuci«: stanje prijave in glasu se izmeri znova. */
    private val izmeriGlas: () -> Unit,
) {
    enum class Podmeni { IME, MOZGANI, SPOMIN, ORODJA, KLICI, ZAPISKI, DOVOLJENJA, DOKUMENTI, POSODOBITEV }

    private val koren: LinearLayout = a.findViewById(R.id.tabSettings)
    private val meni = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
    private val plosce = mutableMapOf<Podmeni, LinearLayout>()
    private var odprt: Podmeni? = null
    private val vrstice = mutableMapOf<Podmeni, View>()
    /** Tablica: seznam podmenijev ostane levo, izbran podmeni je desno. */
    var dvaStolpca = false; private set
    /** Nastavitve > Dovoljenja: sistemski nadzor in trajne potrditve (24. 11. 2026). */
    private val dovoljenja = DovoljenjaPogled(a)
    /** Nastavitve > Dokumenti (lokalni indeks in OCR, 23. 11. 2026); plosca je zgrajena v kodi, brez postavitve XML. */
    lateinit var dokumenti: DokumentiPogled; private set
    /** Nastavitve > Mozgani > Offline lokalni mozgani (GGUF + RAM varovalo). */
    lateinit var lokalniGguf: LokalniGgufPogled; private set
    /** Nastavitve > Posodobitev (naloga 28): posodobitev Line z GitHuba brez racunalnika. */
    lateinit var posodobitev: PosodobitevPogled; private set

    /** Nastavitve > Klici > Nezeleni klici. */
    lateinit var nezeleni: NezeleniKliciPogled; private set

    private fun dp(v: Int) = si.safeer.lina.vPx(v, a.resources.displayMetrics.density)

    init {
        val klici = koren.getChildAt(0)
        val zapiski: View = a.findViewById(R.id.notesStoragePanel)
        val asist: LinearLayout = a.findViewById(R.id.assistantSetupPanel)
        val otroci = (0 until asist.childCount).map { asist.getChildAt(it) }
        val iGoogle = otroci.indexOf(a.findViewById<View>(R.id.assistantGoogleBlock))
        val iOrodja = otroci.indexOf(a.findViewById<View>(R.id.assistantToolsTitle))
        val iPozabi = otroci.indexOf(a.findViewById<View>(R.id.assistantKeyForget))
        val naslovSpomina = a.getString(R.string.memory_heading)
        val iSpomin = otroci.indexOfFirst { (it as? TextView)?.text?.toString() == naslovSpomina }.takeIf { it in (iGoogle + 1) until iOrodja } ?: iOrodja
        // Gumb »Nazaj na asistentko« ni vec potreben: vrstica »‹ Nastavitve« in spodnja vrstica.
        a.findViewById<View>(R.id.assistantBackToAssistant).visibility = View.GONE

        val skupine = linkedMapOf(
            Podmeni.IME to otroci.subList(iGoogle + 1, iSpomin),
            Podmeni.MOZGANI to otroci.subList(0, iGoogle + 1) + listOf(otroci[iPozabi]),
            Podmeni.SPOMIN to otroci.subList(iSpomin, iOrodja),
            Podmeni.ORODJA to otroci.subList(iOrodja, iPozabi),
        )
        for ((p, pogledi) in skupine) {
            val plosca = novaPlosca(p)
            for (v in pogledi) { asist.removeView(v); plosca.addView(v) }
        }
        // Celotni plosci Klici in Zapiski ostaneta, kot sta (sta ze svoji plosci), samo zavijeta z vrstico nazaj.
        for ((p, v) in listOf(Podmeni.KLICI to klici, Podmeni.ZAPISKI to zapiski)) {
            koren.removeView(v)
            val plosca = novaPlosca(p, okvir = false)
            if (p == Podmeni.KLICI) { dodajStikaloSprejema(plosca); dodajNocniNacin(plosca); nezeleni = NezeleniKliciPogled(a, plosca) }
            plosca.addView(v)
            if (p == Podmeni.KLICI) dodajStikaloHrupa(plosca)
        }
        novaPlosca(Podmeni.DOVOLJENJA).addView(dovoljenja.koren)
        koren.removeView(asist)
        dokumenti = DokumentiPogled(a, novaPlosca(Podmeni.DOKUMENTI))
        plosce[Podmeni.MOZGANI]!!.addView(karticaSvetovalca(a))
        lokalniGguf = LokalniGgufPogled(a, plosce[Podmeni.MOZGANI]!!)
        posodobitev = PosodobitevPogled(a, novaPlosca(Podmeni.POSODOBITEV))
        zgradiMeni()
        koren.addView(meni, 0)
        for (p in Podmeni.entries) plosce[p]?.let { koren.addView(it) }
        pokaziMeni()
    }

    private fun novaPlosca(p: Podmeni, okvir: Boolean = true): LinearLayout {
        val plosca = LinearLayout(a).apply {
            orientation = LinearLayout.VERTICAL
            if (okvir) { background = a.getDrawable(R.drawable.bg_panel); setPadding(dp(18), dp(8), dp(18), dp(18)) }
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
        }
        plosce[p] = plosca
        val zunanja = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
        zunanja.addView(TextView(a, null, 0, R.style.Gw_Heading).apply {
            text = "‹ " + a.getString(R.string.settings_title)
            minHeight = dp(48)
            gravity = Gravity.CENTER_VERTICAL
            isClickable = true; isFocusable = true
            background = a.getDrawable(android.R.drawable.list_selector_background)
            setOnClickListener { pokaziMeni() }
        })
        // Plosca je v zunanji, da je vrstica nazaj nad okvirjem; v korenu je zunanja.
        plosce[p] = zunanja.also { it.addView(plosca) }
        return plosca
    }

    /** Stikalo »Sprejem klicev« (privzeto vklopljeno): vsi samodejni dvigi tega telefona, tudi prek racunalnika; shrani se takoj. */
    private fun dodajStikaloSprejema(plosca: LinearLayout) {
        val lp = { zgoraj: Int -> LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(zgoraj) } }
        val nastavitve = si.safeer.lina.config.LinaSettingsStore(a)
        plosca.addView(android.widget.CheckBox(a).apply {
            setText(R.string.set_call_pickup)
            setTextAppearance(R.style.Gw_Body)
            minimumHeight = dp(48)
            isChecked = nastavitve.load().sprejemKlicev
            setOnCheckedChangeListener { _, vklop ->
                // neshranjeno stikalo bi se po ponovnem zagonu tiho vrnilo: lastnik mora to izvedeti
                if (!nastavitve.saveSprejemKlicev(vklop)) android.widget.Toast.makeText(a, R.string.didnt_work, android.widget.Toast.LENGTH_LONG).show()
                si.safeer.lina.transport.GatewayConnectionService.start(a) // stalno obvestilo pove novo stanje
            }
        }, lp(12))
        plosca.addView(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.set_call_pickup_note) }, lp(4))
    }

    /** Nocni nacin (privzeto izklopljen): med izbranima urama telefon zvoni najkrajsi cas, nato se oglasi Lina; shrani se takoj. */
    private fun dodajNocniNacin(plosca: LinearLayout) {
        val lp = { zgoraj: Int -> LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(zgoraj) } }
        val nastavitve = si.safeer.lina.config.LinaSettingsStore(a)
        val ure = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
        fun shrani(noc: Pair<Int, Int>?) {
            if (!nastavitve.saveNoc(noc)) android.widget.Toast.makeText(a, R.string.didnt_work, android.widget.Toast.LENGTH_LONG).show()
        }
        fun pokaziUre() {
            ure.removeAllViews()
            val s = nastavitve.load()
            val od = s.nocOd ?: return
            val konec = s.nocDo ?: return
            fun gumb(besedilo: Int, minuta: Int, nova: (Int) -> Pair<Int, Int>) = android.widget.Button(a, null, 0, R.style.Gw_Button).apply {
                text = a.getString(besedilo, "%02d:%02d".format(minuta / 60, minuta % 60))
                minimumHeight = dp(48)
                setOnClickListener {
                    android.app.TimePickerDialog(a, { _, h, m -> shrani(nova(h * 60 + m)); pokaziUre() }, minuta / 60, minuta % 60, true).show()
                }
            }
            ure.addView(gumb(R.string.set_night_from, od) { it to konec }, lp(4))
            ure.addView(gumb(R.string.set_night_to, konec) { od to it }, lp(8))
        }
        plosca.addView(android.widget.CheckBox(a).apply {
            setText(R.string.set_night)
            setTextAppearance(R.style.Gw_Body)
            minimumHeight = dp(48)
            isChecked = nastavitve.load().nocOd != null
            setOnCheckedChangeListener { _, vklop ->
                shrani(if (vklop) si.safeer.lina.protocol.LinaSettingsLogic.DEFAULT_NOC_OD to si.safeer.lina.protocol.LinaSettingsLogic.DEFAULT_NOC_DO else null)
                pokaziUre()
            }
        }, lp(12))
        plosca.addView(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.set_night_note) }, lp(4))
        plosca.addView(ure, lp(0))
        pokaziUre()
    }

    /** Stikalo »Zmanjsanje hrupa« (lastnik 24. 11. 2026: privzeto vklopljeno): klic in mikrofon asistentke; shrani se takoj. */
    private fun dodajStikaloHrupa(plosca: LinearLayout) {
        val lp = { zgoraj: Int -> LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(zgoraj) } }
        plosca.addView(android.widget.CheckBox(a).apply {
            setText(R.string.set_noise_reduction)
            setTextAppearance(R.style.Gw_Body)
            minimumHeight = dp(48)
            isChecked = ZmanjsanjeHrupa.vklopljeno(a)
            setOnCheckedChangeListener { _, vklop -> ZmanjsanjeHrupa.nastavi(a, vklop) }
        }, lp(12))
        plosca.addView(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.set_noise_reduction_note) }, lp(4))
        plosca.addView(android.widget.CheckBox(a).apply {
            setText(R.string.set_prewarm)
            setTextAppearance(R.style.Gw_Body)
            minimumHeight = dp(48)
            isChecked = PredgretjeSeje.vklopljeno(a)
            setOnCheckedChangeListener { _, vklop -> PredgretjeSeje.nastavi(a, vklop) }
        }, lp(12))
        plosca.addView(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.set_prewarm_note) }, lp(4))
        plosca.addView(android.widget.CheckBox(a).apply {
            setText(R.string.set_local_greeting)
            setTextAppearance(R.style.Gw_Body)
            minimumHeight = dp(48)
            isChecked = LokalniPozdravStikalo.vklopljeno(a)
            setOnCheckedChangeListener { _, vklop -> LokalniPozdravStikalo.nastavi(a, vklop) }
        }, lp(12))
        plosca.addView(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.set_local_greeting_note) }, lp(4))
        // Naloga 89: opomnik pred iztekom seznanitve ADB (privzeto vklopljeno); obvestilo ob dejanski izgubi ostane vedno.
        plosca.addView(android.widget.CheckBox(a).apply {
            setText(R.string.adbkey_switch)
            setTextAppearance(R.style.Gw_Body)
            minimumHeight = dp(48)
            isChecked = si.safeer.lina.shell.AdbKeyWatch.vklopljeno(a)
            setOnCheckedChangeListener { _, vklop -> si.safeer.lina.shell.AdbKeyWatch.nastavi(a, vklop) }
        }, lp(12))
        plosca.addView(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.adbkey_switch_note) }, lp(4))
        // Naloga 94: samodejna obnova lastne seznanitve (privzeto vklopljeno).
        plosca.addView(android.widget.CheckBox(a).apply {
            setText(R.string.adbkey_renew_switch)
            setTextAppearance(R.style.Gw_Body)
            minimumHeight = dp(48)
            isChecked = si.safeer.lina.shell.AdbKeyWatch.obnovaVklopljena(a)
            setOnCheckedChangeListener { _, vklop -> si.safeer.lina.shell.AdbKeyWatch.nastaviObnovo(a, vklop) }
        }, lp(12))
        plosca.addView(TextView(a).apply { setTextAppearance(R.style.Gw_Muted); setText(R.string.adbkey_renew_note) }, lp(4))
    }

    private fun naslovInOpis(p: Podmeni): Pair<Int, Int> = when (p) {
        Podmeni.IME -> R.string.set_menu_name to R.string.set_menu_name_desc
        Podmeni.MOZGANI -> R.string.set_menu_brain to R.string.set_menu_brain_desc
        Podmeni.SPOMIN -> R.string.set_menu_memory to R.string.set_menu_memory_desc
        Podmeni.ORODJA -> R.string.set_menu_tools to R.string.set_menu_tools_desc
        Podmeni.KLICI -> R.string.set_menu_calls to R.string.set_menu_calls_desc
        Podmeni.ZAPISKI -> R.string.set_menu_notes to R.string.set_menu_notes_desc
        Podmeni.DOVOLJENJA -> R.string.set_menu_permissions to R.string.set_menu_permissions_desc
        Podmeni.DOKUMENTI -> R.string.set_menu_docs to R.string.set_menu_docs_desc
        Podmeni.POSODOBITEV -> R.string.set_menu_update to R.string.set_menu_update_desc
    }

    private fun vrstica(naslov: Int, opis: Int, klik: () -> Unit): View = LinearLayout(a).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(64)
        setPadding(dp(16), dp(10), dp(12), dp(10))
        background = a.getDrawable(R.drawable.bg_tile)
        isClickable = true; isFocusable = true
        setOnClickListener { klik() }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
        val besedila = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
        besedila.addView(TextView(a, null, 0, R.style.Gw_Heading).apply { setText(naslov) })
        besedila.addView(TextView(a, null, 0, R.style.Gw_Muted).apply { setText(opis) })
        addView(besedila, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        addView(TextView(a, null, 0, R.style.Gw_Muted).apply { text = "›"; textSize = 24f; importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO })
        contentDescription = a.getString(naslov) + ", " + a.getString(opis)
    }

    private fun skupinaNaslov(naslov: Int): View = TextView(a, null, 0, R.style.Gw_Muted).apply {
        setText(naslov)
        textSize = 13f
        isAllCaps = true
        isAccessibilityHeading = true
        setPadding(dp(4), dp(16), dp(4), dp(2))
    }

    private fun dodajPodmeni(p: Podmeni) {
        val (n, o) = naslovInOpis(p)
        meni.addView(vrstica(n, o) { odpri(p) }.also { vrstice[p] = it })
    }

    private fun zgradiMeni() {
        meni.addView(TextView(a, null, 0, R.style.Gw_Title).apply { setText(R.string.settings_title); isAccessibilityHeading = true })

        meni.addView(skupinaNaslov(R.string.set_group_personal))
        dodajPodmeni(Podmeni.IME)
        dodajPodmeni(Podmeni.KLICI)
        dodajPodmeni(Podmeni.ZAPISKI)
        meni.addView(vrstica(R.string.set_menu_setup, R.string.set_menu_setup_desc) { odpriPripravo() })

        meni.addView(skupinaNaslov(R.string.set_group_ai))
        dodajPodmeni(Podmeni.MOZGANI)
        dodajPodmeni(Podmeni.SPOMIN)
        dodajPodmeni(Podmeni.DOKUMENTI)

        meni.addView(skupinaNaslov(R.string.set_group_connections))
        dodajPodmeni(Podmeni.ORODJA)
        meni.addView(vrstica(R.string.set_menu_computer, R.string.set_menu_computer_desc) { odpriRacunalnik() })
        dodajPodmeni(Podmeni.DOVOLJENJA)

        meni.addView(skupinaNaslov(R.string.set_group_system))
        dodajPodmeni(Podmeni.POSODOBITEV)
        meni.addView(vrstica(R.string.set_menu_about, R.string.set_menu_about_desc) { odpriOLini() })
    }

    fun pokaziMeni() {
        odprt = null
        prikazi()
    }

    fun postavi(dva: Boolean) {
        if (dva == dvaStolpca) return
        dvaStolpca = dva
        // iz dveh stolpcev v enega: polje, v katero uporabnik prav zdaj pise, ostane odprto
        if (!dva && odprt == null && plosce[Podmeni.IME]?.hasFocus() == true) odprt = Podmeni.IME
        koren.orientation = if (dva) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
        fun mera(delez: Float, zacetek: Int) =
            if (dva) LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, delez).apply { marginStart = dp(zacetek) }
            else LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
        meni.layoutParams = mera(2f, 0)
        for (v in plosce.values) {
            v.layoutParams = mera(3f, 24)
            v.getChildAt(0).visibility = if (dva) View.GONE else View.VISIBLE // »‹ Nastavitve«: seznam je ze zraven
        }
        prikazi()
    }

    private fun prikazi() {
        val viden = odprt ?: Podmeni.IME.takeIf { dvaStolpca }
        meni.visibility = if (viden == null || dvaStolpca) View.VISIBLE else View.GONE
        for ((k, v) in plosce) v.visibility = if (k == viden) View.VISIBLE else View.GONE
        for ((k, v) in vrstice) v.isSelected = dvaStolpca && k == viden
        koren.rootView.findViewById<View>(R.id.root)?.scrollTo(0, 0)
    }

    fun odpri(p: Podmeni) {
        odprt = p
        if (p == Podmeni.MOZGANI) izmeriGlas()
        if (p == Podmeni.DOVOLJENJA) dovoljenja.osvezi()
        if (p == Podmeni.KLICI) nezeleni.osvezi() // seznam se lahko spremeni z racunalnika
        if (p == Podmeni.DOKUMENTI) dokumenti.osvezi()
        if (p == Podmeni.POSODOBITEV) posodobitev.osvezi()
        prikazi()
    }

    /** Sistemski gumb Nazaj v podmeniju vrne na seznam podmenijev; vrne true, ce je bil obdelan. */
    fun nazaj(): Boolean {
        if (odprt == null || dvaStolpca) return false
        pokaziMeni()
        return true
    }
}
