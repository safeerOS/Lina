package si.safeer.lina.asistent

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import si.safeer.lina.R
import si.safeer.lina.pokaziVarno
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import si.safeer.lina.samostojna.Asistent
import si.safeer.lina.samostojna.BralnikNovic
import si.safeer.lina.samostojna.KoledarIzvajalec
import si.safeer.lina.samostojna.GoogleZetonOsvezevalnik
import si.safeer.lina.samostojna.PrijavaGoogle
import si.safeer.lina.samostojna.ProjektGoogle
import si.safeer.lina.samostojna.VertexOdjemalec
import si.safeer.lina.samostojna.poPrijaviGoogle
import si.safeer.lina.samostojna.vklopiVertex
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.PostavitevSirine
import si.safeer.lina.samostojna.SamodejniOdjemalec
import si.safeer.lina.samostojna.IzbiraAsistentke
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.Odgovor
import si.safeer.lina.samostojna.SistemskoNavodilo
import si.safeer.lina.samostojna.SistemskiNadzor
import si.safeer.lina.samostojna.soglasja.Izvor
import si.safeer.lina.samostojna.soglasja.VrstaDejanja
import android.widget.CheckBox
import si.safeer.lina.samostojna.IstiBralnik
import si.safeer.lina.samostojna.dodajZapisek
import si.safeer.lina.samostojna.izbrisiZapisek
import si.safeer.lina.samostojna.vidniZapiski
import si.safeer.lina.samostojna.Zapisek
import si.safeer.lina.samostojna.NAJVEC_BAJTOV_ARHIVA
import si.safeer.lina.samostojna.NAJVEC_PRIPONK
import si.safeer.lina.samostojna.PRIVZETA_ZAHTEVA_PRIPONKE
import si.safeer.lina.samostojna.PripravljenaPriponka
import si.safeer.lina.samostojna.OpozoriloDokumenta
import si.safeer.lina.samostojna.RazlogPriponke
import si.safeer.lina.samostojna.besediloZPriponkami
import si.safeer.lina.samostojna.pripraviPriponko
import si.safeer.lina.samostojna.poizvedbaFts
import si.safeer.lina.samostojna.zahtevaIskanjaVDokumentih
import si.safeer.lina.samostojna.OdlocitevDeljenja
import si.safeer.lina.samostojna.ZavrnitevDeljenja
import si.safeer.lina.samostojna.dovoljenNaslovDeljenja
import si.safeer.lina.samostojna.odlociDeljenje
import java.time.LocalDate
import java.time.ZonedDateTime
import java.util.UUID
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

class LinaPogovorPogled(
    private val a: Activity,
    private val nazaj: () -> Unit = {},
    /** Odpre podmeni Mozgani v Nastavitvah (namig v praznem pogovoru brez kljuca). */
    private val odpriNastavitve: () -> Unit = {},
    /** Povezava z Lino na racunalniku (nalogo podpise telefon, prevzame jo Claude Code). */
    /** Izmerjena dosegljivost racunalnika (klice se v ozadju ob vprasanju); seznanitev je [racunalnikSeznanjen] (naloga 11). */
    private val racunalnikPovezan: () -> Boolean = { false },
    private val racunalnikSeznanjen: () -> Boolean = { false },
    /** Poslje nalogo; izid (sprejeta s stevilko ali napaka) pride na glavni niti, sele po odgovoru racunalnika. */
    private val posljiRacunalniku: (String, (si.safeer.lina.samostojna.IzidPredaje, String?) -> Unit) -> Unit = { _, izid -> izid(si.safeer.lina.samostojna.IzidPredaje.NEDOSEGLJIV, null) },
    /** E0f(b): izrecni ukaz s priponkami; privzeto brez priponk (stari klicatelji). */
    private val posljiZPriponkami: (String, List<si.safeer.lina.samostojna.Priponka>, (si.safeer.lina.samostojna.IzidPredaje, String?) -> Unit) -> Unit = { b, _, izid -> posljiRacunalniku(b, izid) },
    /**
     * Odgovor v TEKOCO nalogo (POST /nadaljuj s podpisanim virom; lastnik 20. 12. 2026): besedilo, pritisnjen gumb Poslji,
     * posnetek cakanja ob izreku, ob zavrnitvi(v polje). false = ni naloge - klicatelj ravna kot prej (vrsta).
     */
    private val nadaljujRacunalnik: (String, Boolean, Int, (Boolean) -> Unit) -> Boolean = { _, _, _, _ -> false },
    /** Posnetek, ali racunalnik caka na odgovor (ob izreku); [racunalnikCaka] = caka zdaj (tudi naloga, dana drugje). */
    private val posnetekCakanja: () -> Int = { 0 },
    private val racunalnikCaka: () -> Boolean = { false },
    /** Shrani nalogo, ki jo telefon poslje, ko bo racunalnik dosegljiv (lastnikova potrditev v oknu). */
    private val shraniZaPozneje: (String, (si.safeer.lina.samostojna.IzidPredaje, String?) -> Unit) -> Boolean = { _, _ -> false },
) {
    private val glavna = Handler(Looper.getMainLooper())
    private val nit = enojnaNit()
    /** Samo klici [Asistent] (ni varen za hkratno rabo): svetovalec z racunalnika lahko odgovarja minute, [nit] medtem bere priponke in zapiske. */
    private val nitAsistenta = enojnaNit()
    private val svetovalec = SvetovalecTelefon(a, ::ziv,
        obNepotrjeni = { glavna.post { dodajObvestiloRacunalnika(a.getString(R.string.advisor_stop_unconfirmed), naGlas = false) } },
    ) { glavna.post { if (ziv()) { sprostiSamodejne(); narisiSporocila() } } }
    /** Samodejni odgovori agentu, ki cakajo v [nitAsistenta] za pogovorom. */
    private val samodejniVVrsti = java.util.concurrent.CopyOnWriteArrayList<SamodejniVVrsti>()
    private val zapiski = ZapiskiShramba(a)
    private val googleShramba = GoogleShramba(a)
    private val prenos = AndroidPrenos()
    // Naloga 32: en bralnik (predpomnilnik 10 min) za vse asistentke tega zaslona
    private val bralnikNovic = BralnikNovic(prenos)
    /** Priponke DOCX in ODT bere isti bralnik kot na racunalniku. */
    private val bralnikDokumentov = IstiBralnik(BralnikWebView(a))
    private val google = GoogleZetonOsvezevalnik(SkupniKljuci.shrambaZaPonudnika(a, Ponudnik.VERTEX), prenos)
    /** Sistemski nadzor telefona in skupni modul soglasij (24. 11. 2026). */
    private val sistem = SistemskiNadzorAndroid(a)
    private val soglasja = SistemskiNadzorAndroid.soglasja(a)
    private var asistent: Asistent? = null
    private var asistentDan: LocalDate? = null
    private var caka = false
    /** Sporocila na zaslonu (true = Lina). Ob zagonu se nalozi zadnjih [NAJVEC_PRIKAZANIH] iz trajnega pogovora. */
    private val sporocila = mutableListOf<Pair<Boolean, String>>()
    private var nalozeno = false
    /** Priponke za naslednje sporocilo (22. 11. 2026); prebrane in preverjene ob izbiri. */
    private val priponke = mutableListOf<PripravljenaPriponka>()
    /** Besedila lokalnih rezultatov na zaslonu (pod njimi je gumb »Pošlji Lini«). */
    private val lokalniRezultati = mutableSetOf<String>()
    private val vrsticaPriponk: LinearLayout by lazy { a.findViewById(R.id.assistantComposerAttachments) }

    private val info: TextView = a.findViewById(R.id.assistantLocalInfo)
    private val namig: TextView = a.findViewById<TextView>(R.id.assistantSetupHint).apply {
        // Uporabnik brez kljuca ne isce nastavitev sam: namig je gumb, ki odpre pravi podmeni (22. 11. 2026).
        setOnClickListener { odpriNastavitve() }
        isClickable = true
    }
    private val klepetBlok: View = a.findViewById(R.id.assistantChatBlock)
    private val klepetDnevnik: LinearLayout = a.findViewById(R.id.assistantChatLog)
    private val klepetPrazno: View = a.findViewById(R.id.chatEmpty)
    private val klepetPredlogi: LinearLayout = a.findViewById(R.id.chatChips)
    private val klepetDrsno: android.widget.ScrollView = a.findViewById(R.id.chatScroll)
    private val zapiskiPrazno: View = a.findViewById(R.id.notesEmpty)
    private val klepetVnos: EditText = a.findViewById(R.id.assistantChatInput)
    private val klepetPosli: View = a.findViewById(R.id.assistantChatSend)
    private val zapisekNaslov: TextView = a.findViewById(R.id.assistantNotesTitle)
    private val zapiskiSeznam: LinearLayout = a.findViewById(R.id.assistantNotesList)
    private val izvoz = ZapiskiIzvoz(a)
    private val izvozInfo: TextView = a.findViewById(R.id.notesStorageInfo)
    private val izvozStanje: TextView = a.findViewById(R.id.notesStorageStatus)
    private val izvozIzberi: Button = a.findViewById(R.id.notesStoragePick)
    private val izvozPrivzeto: Button = a.findViewById(R.id.notesStorageDefault)
    /** Povecamo ob spremembi nastavitev: odgovor, ki je bil zahtevan prej, se zavrze. */
    private var rod = 0
    private val nastavitveKljuci = NastavitveKljuciPogled(a, prenos, nit, glavna) {
        rod++; asistent = null
        svetovalec.ustavi() // odgovor na vprasanje pred spremembo se zavrze
        // Ključ ali prijava sta se spremenila: lokalni prehod mora steči takoj (19. 11. 2026 je bil po vnosu ključa zagnan šele ob ponovnem zagonu aplikacije).
        Thread({ si.safeer.lina.transport.GatewayRuntime.checkLokalniPrehod() }, "lokalni-prehod-zagon").start()
        osvezi()
    }

    init {
        a.findViewById<Button>(R.id.assistantBackToAssistant).setOnClickListener { nazaj() }
        klepetPosli.setOnClickListener { poslji() }
        // Optimizacija pisanja (0.2.25): fiksna visina v XML + sprememba visine SAMO, ko se dejansko spremeni stevilo vrstic (3..6),
        // da vsaka vtipkana crka ne sproza requestLayout() nad celotnim ScrollView-om.
        var zadnjeVrstice = 2
        klepetVnos.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: android.text.Editable?) {
                val vrstic = klepetVnos.lineCount.coerceIn(2, 6)
                if (vrstic == zadnjeVrstice) return
                zadnjeVrstice = vrstic
                val novaVisina = dp(44 + vrstic * 22).coerceIn(dp(84), dp(184))
                val lp = klepetVnos.layoutParams
                if (lp != null && lp.height != novaVisina) {
                    lp.height = novaVisina
                    klepetVnos.layoutParams = lp
                }
            }
        })
        a.findViewById<View>(R.id.assistantChatMic).apply {
            setOnClickListener { govori() }
            // Dolg pritisk = gumb »Poslušaj neprekinjeno« nad poljem (vklop ali izklop).
            setOnLongClickListener { preklopiNeprekinjeno(); true }
        }
        a.findViewById<View>(R.id.assistantListenToggle).setOnClickListener { preklopiNeprekinjeno() }
        a.findViewById<View>(R.id.assistantSendPendingCancel).setOnClickListener { prekliciOdlog(obvesti = true) }
        a.findViewById<android.widget.Switch>(R.id.assistantListenToComputer).setOnCheckedChangeListener { _, vklop -> if (!vklop) { prekliciOdlog(obvesti = true); opustiCakajoco(obvesti = true) } }
        // Potrditveno ali sistemsko okno vzame fokus (onPause se ne zgodi): mikrofon pocaka na odgovor lastnika, nato poslusa naprej.
        klepetVnos.viewTreeObserver.addOnWindowFocusChangeListener { fokus ->
            if (neprekinjeno && !fokus) { zajem?.ustavi(zavrzi = true); zajem = null }
            poslusajNaprej()
        }
        a.findViewById<View>(R.id.assistantChatAttach).setOnClickListener { izberiPriponke() }
        a.findViewById<View>(R.id.assistantChatPhoto).setOnClickListener { fotografiraj() }
        a.findViewById<android.widget.Switch>(R.id.assistantShareSwitch).apply {
            isChecked = sprejemaDeljenje(a)
            setOnCheckedChangeListener { _, vklop -> nastaviDeljenje(a, vklop) }
        }
        for (predlog in listOf(R.string.chat_chip_today, R.string.chat_chip_calls, R.string.chat_chip_remind)) {
            klepetPredlogi.addView(Button(a, null, 0, R.style.Gw_Button).apply {
                setText(predlog)
                background = a.getDrawable(R.drawable.bg_chip)
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
                setOnClickListener {
                    val besedilo = a.getString(predlog)
                    // »Opomni me …« potrebuje nadaljevanje: v polje, kurzor na konec; ostala dva se poslji takoj.
                    if (besedilo.endsWith("…")) {
                        klepetVnos.setText(besedilo.removeSuffix("…").trimEnd() + " ")
                        klepetVnos.setSelection(klepetVnos.text.length)
                        klepetVnos.requestFocus()
                    } else { klepetVnos.setText(besedilo); poslji() }
                }
            })
        }
        // F3: »Nov pogovor«: zacne prazen pogovor; stari obrati ostanejo v telefonu (povzetek za Lino), sinhronizacija jih ne vrne
        klepetPredlogi.addView(Button(a, null, 0, R.style.Gw_Button).apply {
            setText(R.string.chat_new_conversation)
            background = a.getDrawable(R.drawable.bg_chip)
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
            setOnClickListener { novPogovor() }
        })
        izvozIzberi.setOnClickListener {
            try { a.startActivityForResult(ZapiskiIzvoz.izbiraMape(), ZapiskiIzvoz.ZAHTEVA_MAPA) }
            catch (e: ActivityNotFoundException) { izvozStanje.text = a.getString(R.string.notes_storage_no_picker) }
        }
        izvozPrivzeto.setOnClickListener { izvoz.nastaviMapo(null); izvoziZapiske(); osveziIzvoz() }
        if (vidniZapiski(zapiski.beri()).isNotEmpty()) izvoziZapiske()
        if (racunalnikSeznanjen()) {
            UskladitevKljucev.zazeni(a) { glavna.post { if (!a.isFinishing) osvezi() } }
        }
    }

    private fun jeVertex() = SkupniKljuci.aktivniPonudnik(a) == Ponudnik.VERTEX
    private fun imaDostop() = racunalnikPovezan() || racunalnikSeznanjen() || imaKljucAsistentke() ||
        if (jeVertex()) google.prijavljen() && googleShramba.projekt() != null else SkupniKljuci.preberiKljucAktivnegaPonudnika(a) != null
    private fun imaKljucAsistentke() = SkupniKljuci.shrambaAsistentke(a).preberi() != null

    fun obdelajPovezavo(povezava: String): Boolean = nastavitveKljuci.obdelajPovezavo(povezava)

    private fun dp(v: Int) = si.safeer.lina.vPx(v, a.resources.displayMetrics.density)

    companion object {
        const val ZAHTEVA_GOVOR = 7311
        const val ZAHTEVA_PRIPONKA = 7312
        const val ZAHTEVA_FOTO = 7313
        const val KODA_MIKROFON = 7314
        private const val NAJVEC_PRIKAZANIH = 40
        private const val NASTAVITVE_VIDA = "lina_vid"
        private const val KLJUC_DELJENJE = "sprejemaj_deljenje"

        /** Stikalo »Sprejemaj slike iz drugih aplikacij« (lastnik 24. 11. 2026: privzeto vklopljeno). */
        fun sprejemaDeljenje(c: android.content.Context) =
            c.getSharedPreferences(NASTAVITVE_VIDA, android.content.Context.MODE_PRIVATE).getBoolean(KLJUC_DELJENJE, true)

        fun nastaviDeljenje(c: android.content.Context, vklop: Boolean) =
            c.getSharedPreferences(NASTAVITVE_VIDA, android.content.Context.MODE_PRIVATE).edit().putBoolean(KLJUC_DELJENJE, vklop).apply()
    }

    /**
     * Mikrofon (lastnik 24. 11. 2026, hrupna tiskarna): s stikalom »Zmanjsanje hrupa« (privzeto vklopljeno) in ponudnikom, ki bere zvok,
     * Lina zajame sama (VOICE_COMMUNICATION + NoiseSuppressor/AEC/AGC, konec govora odporen na hrup) in posnetek prepise isti ponudnik
     * kot pogovor. Sicer (stikalo izklopljeno, drug ponudnik, brez dovoljenja) sistemska prepoznava kot prej. Drugi dotik konca posnetek.
     * Besedilo gre v obeh primerih v polje, da ga uporabnik pregleda pred posiljanjem.
     */
    private fun govori() {
        if (neprekinjeno && glas?.govori() == true) { prekiniGovor(); return }
        zajem?.let { it.ustavi(); return }
        if (neprekinjeno) return // med neprekinjenim poslusanjem dotik samo konca trenutni izrek
        val ponudnik = if (imaKljucAsistentke()) Ponudnik.OPENROUTER else SkupniKljuci.aktivniPonudnik(a)
        if (imaDostop() && si.safeer.lina.samostojna.lastniZajemGovora(ZmanjsanjeHrupa.vklopljeno(a), ponudnik)) {
            if (a.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED) zacniZajem()
            else a.requestPermissions(arrayOf(android.Manifest.permission.RECORD_AUDIO), KODA_MIKROFON)
            return
        }
        sistemskaPrepoznava()
    }

    /** Izid vprasanja za mikrofon (DialerActivity): brez dovoljenja sistemska prepoznava kot prej (neprekinjeno: samo obvestilo). */
    fun poDovoljenjuMikrofona(dano: Boolean) {
        if (neprekinjenoPoDovoljenju) {
            neprekinjenoPoDovoljenju = false
            if (dano) zacniNeprekinjeno() else opozori(a.getString(R.string.chat_listen_unavailable))
            return
        }
        if (dano) zacniZajem() else sistemskaPrepoznava()
    }

    /** Aktivnost gre v ozadje: zajem se ustavi in zavrze (mikrofon ne tece v ozadju), neprekinjeno poslusanje se konca. */
    fun ustaviMikrofon() {
        zajem?.ustavi(zavrzi = true); zajem = null
        ustaviNeprekinjeno(R.string.chat_listen_stopped, obdrziDovoljenje = true)
        // Okno dovoljenja za mikrofon tudi sprozi onPause: takrat izbira ostane, sicer se stikalo ob odhodu izklopi.
        if (!neprekinjenoPoDovoljenju) izklopiStikaloRacunalnik()
    }

    /** Activity se unici: sprosti govorni motor. */
    fun zapri() {
        glas?.zapri()
        glas = null
        svetovalec.odklopi()
        // shutdown, ne shutdownNow: ze oddani zapisi se koncajo
        nit.shutdown()
        nitAsistenta.shutdown()
    }

    /** Uniceni zaslon (tudi menjava teme, jezika ali pisave) ne sme govoriti, odpirati oken ali oddajati nalog. */
    private fun ziv() = !a.isFinishing && !a.isDestroyed

    /** Vprasanje svetovalcu, ki ga je zacel prejsnji zaslon ali ugasnjen proces: isti obrat znova, [SvetovalecTelefon] prevzame isti id. */
    private fun prevzemiVprasanje() {
        if (caka) return
        val mojRod = rod
        nit.execute {
            val v = svetovalec.cakajoce() ?: return@execute
            // nov pogovor ali sprememba nastavitev med branjem: ustavljenega vprasanja ne poslji znova
            glavna.post { if (ziv() && !caka && mojRod == rod) posljiBesedilo(v.vnos, v.vnos, ukaz = "", izgovorjeno = v.glas) }
        }
    }

    private var zajem: ZajemMikrofona? = null

    // --- Neprekinjeno poslusanje (lastnik 17. 12. 2026): samo, ko je Pogovor odprt; brez storitve v ozadju. ---
    private var neprekinjeno = false
    /** Vklop caka na dovoljenje za mikrofon (okno dovoljenja sprozi onPause in s tem ustaviMikrofon). */
    private var neprekinjenoPoDovoljenju = false
    private var prepisujem = false
    /** Stevec vklopov: prepis izreka prejsnjega ali ustavljenega poslusanja se zavrze (konec zmaga, kamSPrepisom). */
    private var sejaPoslusanja = 0
    /** Stikalo »Pošlji računalniku« (lastnik 20. 12. 2026): glasovna narocila gredo racunalniku; ni v nastavitvah (nov zagon aplikacije = izklopljeno). */
    private val stikaloRacunalnik: android.widget.Switch by lazy { a.findViewById(R.id.assistantListenToComputer) }
    /** Naloga na racunalniku tece (sprejeta, koncni izid se ni prisel): tisina med cakanjem ne ustavi poslusanja. */
    private var racunalnikDela = false
    private val glasNapredka = si.safeer.lina.samostojna.GlasNapredka()
    /** Glasovno narocilo, ki je dobilo ZASEDENO: gre racunalniku, ko tekoca naloga konca (eno; novejse ga zamenja). */
    private var cakajocaNaloga: Pair<Asistent, String>? = null
    /** Slisana gola potrditev, ki caka v polju: gumb Poslji jo (nespremenjeno) poslje racunalniku, sama ne gre nikoli. */
    private var potrditevVPolju: String? = null
    private val ukazPoslusanja = si.safeer.lina.samostojna.NeprekinjenoPoslusanje()
    /** Kar Lina pove na glas, ko mikrofon ne poslusa (ne govori cez odprt mikrofon, da ne slisi sebe). */
    private val zaGovor = mutableListOf<String>()
    private var glas: GlasOdgovorov? = null
    private val gumbPoslusanja: Button by lazy { a.findViewById(R.id.assistantListenToggle) }
    private val stanjePoslusanja: TextView by lazy {
        a.findViewById<TextView>(R.id.assistantListenStatus).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
    }

    /** Med govorom gumb (»Utišaj«) Lino samo utisa in takoj poslusa; sicer vklop ali izklop poslusanja. */
    private fun preklopiNeprekinjeno() = when {
        neprekinjeno && glas?.govori() == true -> prekiniGovor()
        neprekinjeno -> ustaviNeprekinjeno(R.string.chat_listen_stopped)
        else -> zacniNeprekinjeno()
    }

    /**
     * Lastnik 20. 12. 2026: »lina dolgo govori ko ze jaz želim dati ukaz«. Dotik gumba, mikrofona ali pogovora med govorom: Lina takoj utihne
     * in mikrofon takoj poslusa. Mikrofon med govorom ostane zaprt (brez dokazanega odpravljanja odmeva bi Lina slisala sebe).
     */
    private fun prekiniGovor() {
        zaGovor.clear()
        glas?.utihni()
        poslusajNaprej()
    }

    /** DialerActivity.dispatchTouchEvent: dotik v pogovoru (tudi na oblacku) med govorom utisa Lino; dotik se obdela naprej kot prej. */
    fun dotikPogovora(x: Float, y: Float) {
        if (!neprekinjeno || glas?.govori() != true || !klepetDrsno.isShown) return
        val xy = IntArray(2).also { klepetDrsno.getLocationOnScreen(it) } // zaslonske koordinate kot rawX/rawY
        if (x >= xy[0] && x < xy[0] + klepetDrsno.width && y >= xy[1] && y < xy[1] + klepetDrsno.height) prekiniGovor()
    }

    private fun zacniNeprekinjeno() {
        if (neprekinjeno) return
        val ponudnik = if (imaKljucAsistentke()) Ponudnik.OPENROUTER else SkupniKljuci.aktivniPonudnik(a)
        // shortcut: samo lastni zajem (Gemini/Vertex + Zmanjsanje hrupa); sistemska prepoznava odpre svoje okno in zanke ne zmore.
        // Nadgradnja: android.speech.SpeechRecognizer brez okna za druge ponudnike.
        if (!imaDostop() || !si.safeer.lina.samostojna.lastniZajemGovora(ZmanjsanjeHrupa.vklopljeno(a), ponudnik)) {
            opozori(a.getString(R.string.chat_listen_unavailable))
            return
        }
        if (a.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            neprekinjenoPoDovoljenju = true
            a.requestPermissions(arrayOf(android.Manifest.permission.RECORD_AUDIO), KODA_MIKROFON)
            return
        }
        zajem?.ustavi(zavrzi = true); zajem = null
        neprekinjeno = true
        sejaPoslusanja++
        prepisujem = false
        ukazPoslusanja.ponastavi()
        // Telefon lezi na mizi: brez tega zaslon ugasne, onPause pa poslusanje ustavi.
        a.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (glas == null) glas = GlasOdgovorov(a, java.util.Locale.forLanguageTag("sl-SI")) { poslusajNaprej() }
        gumbPoslusanja.setText(R.string.chat_listen_stop)
        // Lastnik 20. 12. 2026: ob vklopu Lina ne govori (nic je ni vprasal); stanje pod gumbom pove, da poslusa, TalkBack prebere napoved.
        stanjePoslusanja.announceForAccessibility(a.getString(R.string.chat_listen_started))
        poslusajNaprej()
    }

    /** Konec poslusanja: gumb, glasovni ukaz, tisina, onPause. [obdrziDovoljenje]: vklop, ki caka na dovoljenje, ostane. */
    private fun ustaviNeprekinjeno(razlog: Int, obdrziDovoljenje: Boolean = false) {
        if (!obdrziDovoljenje) neprekinjenoPoDovoljenju = false
        if (!neprekinjeno) return
        neprekinjeno = false
        zajem?.ustavi(zavrzi = true); zajem = null
        // Konec poslusanja zmaga: cakajoce narocilo se ne poslje (besedilo ostane v polju), stikalo se izklopi.
        izklopiStikaloRacunalnik()
        prepisujem = false
        zaGovor.clear()
        glas?.utihni()
        a.window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        gumbPoslusanja.setText(R.string.chat_listen_start)
        stanjePoslusanja.text = ""
        opozori(a.getString(razlog)) // Toast prebere tudi TalkBack
    }

    /**
     * Edini korak zanke, klice se ob vsaki spremembi (osvezi, konec govora, fokus okna, prepis): najprej pove, kar caka, nato
     * poslusa naprej, ce Lina ne caka na odgovor, ne govori in ni odprtega okna.
     */
    private fun poslusajNaprej() {
        if (!neprekinjeno || a.isFinishing) return
        if (zajem == null && zaGovor.isNotEmpty()) {
            val g = glas
            for (b in zaGovor) g?.povej(b)
            zaGovor.clear()
        }
        if (zajem == null && !prepisujem && !caka && glas?.govori() != true && a.hasWindowFocus()) {
            // Lastnik je odsel na drug zavihek: tam Lina ne poslusa.
            if (!klepetBlok.isShown) { ustaviNeprekinjeno(R.string.chat_listen_stopped); return }
            zacniZajem()
        }
        val stanje = a.getString(when {
            zajem != null -> if (glasRacunalniku()) R.string.chat_listen_active_computer else R.string.chat_listen_active
            prepisujem -> R.string.chat_mic_transcribing
            glas?.govori() == true -> R.string.chat_listen_speaking
            else -> R.string.chat_listen_waiting
        })
        if (stanjePoslusanja.text.toString() != stanje) stanjePoslusanja.text = stanje
        // med govorom gumb utisa (besedilo gumba prebere tudi TalkBack)
        val gumb = a.getString(if (glas?.govori() == true) R.string.chat_listen_interrupt else R.string.chat_listen_stop)
        if (gumbPoslusanja.text.toString() != gumb) gumbPoslusanja.text = gumb
    }

    /** Izklop stikala »Pošlji računalniku« in preklic cakajocega posiljanja (brez obvestila: konec poslusanja ga da sam). */
    private fun izklopiStikaloRacunalnik() {
        prekliciOdlog(obvesti = false)
        opustiCakajoco(obvesti = false)
        potrditevVPolju = null
        if (stikaloRacunalnik.isChecked) stikaloRacunalnik.isChecked = false
    }

    // --- Odlog glasovnega narocila za racunalnik (pregled 20. 12. 2026): 3 s v polju z odstevanjem in gumbom Preklici. ---
    private val odlog = si.safeer.lina.samostojna.OdlogPosiljanja()
    private val vrsticaOdloga: View by lazy { a.findViewById(R.id.assistantSendPending) }
    // brez zive regije: stevilka se spreminja vsako sekundo, TalkBack bi jo vsakic prebral; napoved je enkratna (odstevaj)
    private val besediloOdloga: TextView by lazy { a.findViewById(R.id.assistantSendPendingText) }

    /** Odstrani [b] s konca polja (tja ga je dal odlog); osnutek pred njim ostane. */
    private fun odstraniIzPolja(b: String) {
        val polje = klepetVnos.text.toString().trimEnd()
        if (polje.endsWith(b)) { klepetVnos.setText(polje.removeSuffix(b).trimEnd()); klepetVnos.setSelection(klepetVnos.text.length) }
    }

    /** Stanje cakanja racunalnika ob zadnjem izreku (vir se odloci po izreku, ne ob koncu odloga). */
    private var cakanjeObIzreku = 0

    private fun zacniOdlog(vnos: String) {
        odlog.caka?.let { odstraniIzPolja(it) } // nov izrek zamenja cakajocega
        cakanjeObIzreku = posnetekCakanja()
        vstaviGovor(vnos)
        val r = odlog.nov(vnos)
        vrsticaOdloga.visibility = View.VISIBLE
        odstevaj(r, si.safeer.lina.samostojna.OdlogPosiljanja.SEKUND)
    }

    private fun odstevaj(r: Int, se: Int) {
        if (se > 0) {
            if (!odlog.tece(r)) return
            besediloOdloga.text = a.getString(R.string.chat_send_pending, se)
            if (odlog.napovej(r)) besediloOdloga.announceForAccessibility(besediloOdloga.text)
            glavna.postDelayed({ odstevaj(r, se - 1) }, 1000)
            return
        }
        val b = odlog.potece(r) ?: return
        vrsticaOdloga.visibility = View.GONE
        // Lina se odgovarja ali poslusanje ni vec za racunalnik: besedilo ostane v polju, lastnik ga poslje sam.
        if (caka || !neprekinjeno || !glasRacunalniku() || a.isFinishing) return
        odstraniIzPolja(b)
        klepetVnos.announceForAccessibility(a.getString(R.string.chat_send_sending)) // vrstica odstevanja je ze skrita
        // med tekoco nalogo gre izrek v ISTO nalogo (OpenSky »steer«); ce je racunalnik ne sprejme, v vrsto kot prej
        // tudi naloga, dana drugje (zavihek Racunalnik), ki caka odgovor: izrek gre v nalogo kot podatek ali ostane v polju
        if ((racunalnikDela || racunalnikCaka()) && nadaljujRacunalnik(b, false, cakanjeObIzreku) { _ -> glavna.post { poZavrnitvi(b) } }) {
            sporocila += (false to b); prisilnoNaDno = true; osvezi() // lastnikov izrek ostane viden v pogovoru
            return
        }
        // racunalnik caka odgovor, telefon pa naloge zanj ne najde: odgovor ni nova naloga, ostane v polju
        if (si.safeer.lina.podpis.CakanjeOdgovora.odgovorBrezNaloge(cakanjeObIzreku, racunalnikCaka())) { vstaviGovor(b); opozori(a.getString(R.string.chat_send_cancelled)); return }
        posljiBesedilo(b, b, naRacunalnik = true)
    }

    /**
     * Racunalnik odgovora v nalogo ni sprejel: besedilo nazaj v polje, nikoli samo kot nova naloga (pregled delte 0.2.61:
     * izrek, zavrnjen z 409 po »ustavi«, je sicer obtical v vrsti in se poslal po ustavitvi).
     */
    private fun poZavrnitvi(b: String) {
        if (a.isFinishing) return
        val i = sporocila.lastIndexOf(false to b)
        if (i >= 0) { sporocila.removeAt(i); osvezi() }
        vstaviGovor(b)
        opozori(a.getString(R.string.chat_send_cancelled))
    }

    private fun prekliciOdlog(obvesti: Boolean) {
        if (!odlog.preklici()) return
        vrsticaOdloga.visibility = View.GONE
        if (obvesti) opozori(a.getString(R.string.chat_send_cancelled)) // Toast prebere tudi TalkBack
    }

    /** Narocilo iz vrste ne gre racunalniku (konec poslusanja, izklop stikala, odhod, ustavi): besedilo nazaj v polje, model izve. */
    private fun opustiCakajoco(obvesti: Boolean) {
        val (asist, t) = cakajocaNaloga ?: return
        cakajocaNaloga = null
        vstaviGovor(t)
        val sporocilo = a.getString(R.string.chat_send_cancelled)
        nitAsistenta.execute { asist.nalogaNiPredana(t, sporocilo) }
        if (obvesti) opozori(sporocilo)
    }

    /** Glasovni »ustavi« za racunalnik: ista podpisana pot kot gumb »Ustavi vse« (AgentiNalogePogled), takoj in brez odloga. */
    private fun ustaviVseNaRacunalniku() {
        prekliciOdlog(obvesti = false)
        opustiCakajoco(obvesti = false)
        // svoja nit: ustavitev ne caka v vrsti za odgovorom modela
        Thread({
            val pov = PovezavaLine.ustvari(a, si.safeer.lina.samostojna.PrenosPoPoti())
            val izid = try {
                val id = runCatching { si.safeer.lina.podpis.NapravaKljuc.id() }.getOrNull()
                if (pov == null || id == null) null
                else si.safeer.lina.podpis.AgentiLine.ustaviVse(pov, id, System.currentTimeMillis(), si.safeer.lina.podpis.NalogaLine.nakljucno(32)) { c, e ->
                    si.safeer.lina.podpis.NapravaKljuc.podpisiUstaviVse(c, e)
                }
            } catch (_: Exception) {
                null
            } finally {
                pov?.zapri()
            }
            glavna.post {
                if (a.isFinishing) return@post
                val ustavljeno = izid as? si.safeer.lina.podpis.IzidAgentov.Ustavljeno
                if (ustavljeno != null) racunalnikDela = false
                obvestilo(a.getString(when {
                    ustavljeno == null -> R.string.chat_stop_failed
                    ustavljeno.vse == true -> R.string.agents_stopped_all
                    else -> R.string.agents_stopped_part
                }))
            }
        }, "lina-ustavi-vse").start()
    }

    private fun glasRacunalniku() = si.safeer.lina.samostojna.smerGlasovnegaNarocila(stikaloRacunalnik.isChecked, racunalnikSeznanjen()) ==
        si.safeer.lina.samostojna.SmerNarocila.RACUNALNIK

    /** Med neprekinjenim poslusanjem Lina odgovor pove na glas (brez markdowna in zacetnih znakov, kot je ✅). */
    private fun povejNaGlas(besedilo: String) {
        if (!neprekinjeno) return
        // Na glas samo prva ena ali dve povedi (lastnik 20. 12. 2026: »lina dolgo govori«); celoten odgovor ostane v klepetu.
        val b = si.safeer.lina.samostojna.kratkoZaGovor(si.safeer.lina.samostojna.besediloBrezMarkdowna(besedilo).trimStart { !it.isLetterOrDigit() })
        if (b.isNotBlank()) zaGovor += b
    }

    /** Prepis izreka med neprekinjenim poslusanjem: konec, znova ali narocilo po isti poti kot gumb Poslji. */
    private fun obdelajPrepis(prepis: String) {
        prepisujem = false
        if (!neprekinjeno) return
        // »ustavi« za racunalnik je »Ustavi vse«: pred koncem poslusanja (»stop«), tudi med odgovorom, nikoli v odlog
        if (glasRacunalniku() && si.safeer.lina.samostojna.glasZaRacunalnik(prepis) == si.safeer.lina.samostojna.GlasZaRacunalnik.USTAVI_VSE) {
            ustaviVseNaRacunalniku(); poslusajNaprej(); return
        }
        when (val u = ukazPoslusanja.odloci(prepis, cakaRacunalnik = racunalnikDela)) {
            si.safeer.lina.samostojna.UkazPoslusanja.Konec -> ustaviNeprekinjeno(R.string.chat_listen_stopped)
            si.safeer.lina.samostojna.UkazPoslusanja.PrevecPraznih -> ustaviNeprekinjeno(R.string.chat_listen_stopped_silence)
            si.safeer.lina.samostojna.UkazPoslusanja.Prazno -> poslusajNaprej()
            is si.safeer.lina.samostojna.UkazPoslusanja.Poslji -> when {
                !klepetBlok.isShown -> { vstaviGovor(u.besedilo); ustaviNeprekinjeno(R.string.chat_listen_stopped) }
                // Odgovor se se pripravlja (npr. lastnik je vmes tapnil predlog): besedilo v polje, nic se ne izgubi.
                caka -> { vstaviGovor(u.besedilo); poslusajNaprej() }
                else -> posljiGlasovno(u.besedilo)
            }
        }
    }

    private fun zacniZajem() {
        if (zajem != null) return
        if (!neprekinjeno) opozori(a.getString(R.string.chat_mic_listening))
        lateinit var nov: ZajemMikrofona
        nov = ZajemMikrofona { pcm, govor ->
            glavna.post {
                if (zajem !== nov) return@post // zavrzen ali ze nadomescen zajem
                zajem = null
                if (a.isFinishing) return@post
                when {
                    govor -> prepisi(pcm)
                    neprekinjeno -> obdelajPrepis("")
                    else -> opozori(a.getString(R.string.chat_mic_no_speech))
                }
            }
        }
        zajem = nov
        nov.zacni()
    }

    private fun prepisi(pcm: ByteArray) {
        if (neprekinjeno) { prepisujem = true; poslusajNaprej() } else opozori(a.getString(R.string.chat_mic_transcribing))
        val odjemalec = odjemalecAsistentke()
        val wav = si.safeer.lina.samostojna.wavIzPcm(pcm)
        val posnetek = si.safeer.lina.samostojna.Priponka("govor.wav", "audio/wav", java.util.Base64.getEncoder().encodeToString(wav), si.safeer.lina.samostojna.VrstaPriponke.ZVOK)
        val mojRod = rod
        val seja = if (neprekinjeno) sejaPoslusanja else null
        nit.execute {
            val prepis = try {
                si.safeer.lina.samostojna.prepisIzRezultata(odjemalec.poslji(
                    listOf(si.safeer.lina.samostojna.Sporocilo("user", "Prepiši posnetek.", listOf(posnetek))), si.safeer.lina.samostojna.NAVODILO_PREPISA))
            } catch (e: Exception) { "" }
            glavna.post {
                if (a.isFinishing) return@post
                val kam = si.safeer.lina.samostojna.kamSPrepisom(seja, sejaPoslusanja, neprekinjeno, prepis)
                if (kam == si.safeer.lina.samostojna.KamSPrepisom.ZAVRZI) return@post
                if (mojRod != rod) {
                    // Nov pogovor med prepisom: narocilo zanke se ne poslje v drug pogovor; narek za polje se ne izgubi.
                    when (kam) {
                        si.safeer.lina.samostojna.KamSPrepisom.ZANKA -> { prepisujem = false; poslusajNaprej() }
                        si.safeer.lina.samostojna.KamSPrepisom.POLJE -> vstaviGovor(prepis)
                        else -> {}
                    }
                    return@post
                }
                when (kam) {
                    si.safeer.lina.samostojna.KamSPrepisom.ZANKA -> obdelajPrepis(prepis)
                    si.safeer.lina.samostojna.KamSPrepisom.NAPAKA -> opozori(a.getString(R.string.chat_mic_fail))
                    else -> vstaviGovor(prepis)
                }
            }
        }
    }

    private fun sistemskaPrepoznava() {
        val namen = Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, java.util.Locale.getDefault().toLanguageTag())
        try { a.startActivityForResult(namen, ZAHTEVA_GOVOR) }
        catch (e: ActivityNotFoundException) { klepetVnos.requestFocus() }
    }

    fun vstaviGovor(besedilo: String) {
        if (besedilo.isBlank()) return
        val prej = klepetVnos.text.toString().trimEnd()
        klepetVnos.setText(if (prej.isEmpty()) besedilo else "$prej $besedilo")
        klepetVnos.setSelection(klepetVnos.text.length)
    }

    private fun naloziZgodovino() {
        if (nalozeno) return
        nalozeno = true
        runCatching {
            for (p in PogovorSkupni.dobi(a).vsa().takeLast(NAJVEC_PRIKAZANIH)) sporocila += (p.vloga == "lina") to p.besedilo
        }
    }

    /**
     * Znanje 22. 11. 2026 (skil safeer-lina-tajnica-asistent-ui-znanje): pod odgovorom Line »Kopiraj«, pod napako »Poskusi znova«
     * (besedilo uporabnika ostane), samodejni pomik na dno samo, ce je uporabnik ze na dnu ali je pravkar poslal sporocilo.
     */
    private var napakaZaPonovitev: Triple<String, String, List<si.safeer.lina.samostojna.Priponka>>? = null
    /** T11: vrstici neuspele prosnje in njene napake (po istovetnosti); gumb in odstranitev veljata zanju, ne za zadnji vrstici pogovora. */
    private val vrsticiZaPonovitev = VrsticiPonovitve()
    /** Dodatek (npr. blok »Za klic nazaj«) neuspele prosnje: ob ponovitvi se pripne enako kot prvic. */
    private var dodatekZaPonovitev: String = ""
    /** Neuspela prosnja je bila nezaupana (N2): ponovitev jo poslje enako oznaceno. */
    private var nezaupanoZaPonovitev = false
    private var izgovorjenoZaPonovitev = false
    /** V osnutku je besedilo iz Deli (druga aplikacija): naslednja poslana prosnja je nezaupana (N2). */
    // T1 (pregled 1915): DialerActivity jo shrani v onSaveInstanceState (EditText osnutek obnovi sam, zastavice ne).
    var deljenoVOsnutku = false
    private var prisilnoNaDno = true

    private fun jeNaDnu(): Boolean {
        val vsebina = klepetDrsno.getChildAt(0) ?: return true
        return klepetDrsno.scrollY + klepetDrsno.height >= vsebina.bottom - dp(96)
    }

    private fun kopiraj(besedilo: String) {
        val odlozisce = a.getSystemService(android.content.ClipboardManager::class.java) ?: return
        odlozisce.setPrimaryClip(android.content.ClipData.newPlainText("Lina", besedilo))
        // Android 13+ sam pokaze potrditev kopiranja; prej kratko obvestilo.
        if (android.os.Build.VERSION.SDK_INT < 33) opozori(a.getString(R.string.chat_copied))
    }

    private fun dejanje(besedilo: String, klik: () -> Unit) = gumbPogovora(a, besedilo, klik)

    private fun ponovi() {
        val (prikaz, vnos, binarne) = napakaZaPonovitev ?: return
        if (caka) return
        napakaZaPonovitev = null
        // Odstrani neuspelo prosnjo in napako; poslje se znova enako (tudi priponke). Obvestilo racunalnika, ki je prislo vmes, ostane.
        vrsticiZaPonovitev.odstrani(sporocila)
        posljiBesedilo(prikaz, vnos, binarne, dodatek = dodatekZaPonovitev, nezaupano = nezaupanoZaPonovitev, ukaz = "", izgovorjeno = izgovorjenoZaPonovitev) // sporocilo je slo modelu, torej ni bilo ukaz za racunalnik
    }

    private var zadnjiPodpisSporocil: Int = 0
    private var zapiskiPrvicOsvezeni = false

    private fun novPogovor() {
        if (caka && !svetovalec.caka) return // odgovor se se pripravlja: nov pogovor bi ga pustil brez vprasanja
        svetovalec.ustavi()
        runCatching { PogovorSkupni.dobi(a).novPogovor() }
        val prejsnji = asistent
        rod++ // izid ustavljenega vprasanja, prepis govora in prevzeto vprasanje ne smejo v nov pogovor
        if (caka) {
            nitAsistenta.execute { prejsnji?.novPogovor() } // za ustavljenim obratom, pred naslednjim
        } else prejsnji?.novPogovor()
        sporocila.clear()
        napakaZaPonovitev = null
        prisilnoNaDno = true
        osvezi()
    }

    private fun narisiSporocila() {
        val cfg = a.resources.configuration
        val sirinaMehurcka = dp(PostavitevSirine.izracunaj(cfg.screenWidthDp, cfg.screenHeightDp).sirinaMehurcka())
        // sirina v podpisu: po zasuku se mehurcki narisejo znova
        val podpis = sirinaMehurcka + 31 * ((sporocila.size * 31 + (sporocila.lastOrNull()?.hashCode() ?: 0)) * 31 + (if (napakaZaPonovitev != null) 1 else 0) + (if (svetovalec.caka) 2 else 0))
        if (podpis == zadnjiPodpisSporocil && klepetDnevnik.childCount > 0) return
        zadnjiPodpisSporocil = podpis
        val doDna = prisilnoNaDno || jeNaDnu()
        prisilnoNaDno = false
        val vrniFokus = zapomniFokus(klepetDnevnik)
        klepetDnevnik.removeAllViews()
        val razmislja = a.getString(R.string.local_thinking)
        for (par in sporocila) {
            val (jeLina, besedilo) = par
            val prikazano = if (jeLina) si.safeer.lina.samostojna.besediloBrezMarkdowna(besedilo) else besedilo
            klepetDnevnik.addView(TextView(a, null, 0, R.style.Gw_Body).apply {
                tag = par
                text = prikazano
                // Brez setTextIsSelectable(true) na 60 mehurckih (ustvari 60 tezkih Editorjev in povzroca zastoje pri pisanju);
                // dolg pritisk kopira takoj, pod odgovorom Line pa je tudi gumb Kopiraj.
                setOnLongClickListener { kopiraj(besedilo); true }
                background = a.getDrawable(if (jeLina) R.drawable.bg_bubble_lina else R.drawable.bg_bubble_jaz)
                if (!jeLina) setTextColor(0xFFFFFFFF.toInt())
                setPadding(dp(14), dp(10), dp(14), dp(10))
                maxWidth = sirinaMehurcka
                contentDescription = (if (jeLina) a.getString(R.string.local_lina) else a.getString(R.string.local_you)) + ": " + prikazano
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    topMargin = dp(8)
                    gravity = if (jeLina) android.view.Gravity.START else android.view.Gravity.END
                }
            })
            if (jeLina && besedilo == razmislja && svetovalec.caka)
                klepetDnevnik.addView(dejanje(a.getString(R.string.advisor_stop)) { svetovalec.ustavi() })
            if (jeLina && besedilo != razmislja) {
                val vrstica = LinearLayout(a).apply { orientation = LinearLayout.HORIZONTAL }
                vrstica.addView(dejanje(a.getString(R.string.chat_copy)) { kopiraj(besedilo) })
                // Lokalni rezultat iskanja po dokumentih gre Lini (v oblak) samo, ce ga uporabnik poslje sam.
                if (besedilo in lokalniRezultati) vrstica.addView(dejanje(a.getString(R.string.docs_chat_send)) {
                    if (!caka) a.getString(R.string.docs_chat_send_prefix).let { posljiBesedilo(it + "\n\n" + besedilo, it + "\n\n" + besedilo, nezaupano = true) }
                })
                // A1: ponudba »zazeni nalogo: ...« je pri zadnjem odgovoru gumb (naloga se nikoli ne zazene sama)
                if (par === sporocila.lastOrNull() && !caka) si.safeer.lina.samostojna.ukazIzPonudbeNaloge(besedilo)?.let { ukaz ->
                    vrstica.addView(dejanje(a.getString(R.string.chat_run_task)) { posljiBesedilo(ukaz, ukaz) })
                }
                if (vrsticiZaPonovitev.imaGumb(par, ponovitevMogoca = napakaZaPonovitev != null)) {
                    vrstica.addView(dejanje(a.getString(R.string.chat_retry)) { ponovi() })
                }
                klepetDnevnik.addView(vrstica)
            }
        }
        // Brez fullScroll: ta prestavi fokus na zadnji gumb (»Kopiraj«) in polju za vnos vzame tipkovnico (lastnik 22. 11. 2026).
        if (doDna) naDno()
        vrniFokus()
    }

    /** Pomik na zadnje sporocilo; klice ga tudi odprtje zavihka Pogovor (lastnik 7. 12. 2026: brez rocnega drsenja do zadnjega odgovora). */
    fun naDno() {
        klepetDrsno.post {
            val vsebina = klepetDrsno.getChildAt(0)
            if (vsebina != null) klepetDrsno.scrollTo(0, maxOf(0, vsebina.height - klepetDrsno.height + klepetDrsno.paddingBottom))
        }
    }

    /** Glavna nit: pregledno sporočilo o poteku ali zaključku naloge na računalniku neposredno v Pogovoru (0.2.26). */
    fun dodajObvestiloRacunalnika(besedilo: String, naGlas: Boolean = si.safeer.lina.samostojna.naGlasObvestilo(besedilo), vprasanje: Boolean = false) {
        if (a.isFinishing || a.isDestroyed) return
        val c = besedilo.trim()
        if (c.isEmpty() || sporocila.lastOrNull()?.second == c) return
        sporocila += true to c
        // Na glas koncni izid in vprasanje lastniku (naGlasObvestilo); sprotni napredek kratko, najvec na 15 s (GlasNapredka, po zgledu OpenSky).
        if (vprasanje) {
            // vprasanje racunalnika se pove CELO ali nic (predolgo ali vec vprasanj: na zaslonu), nikoli skrajsano
            if (neprekinjeno) zaGovor += si.safeer.lina.samostojna.vprasanjeZaGovor(c) ?: a.getString(R.string.chat_computer_question_on_screen)
        } else if (naGlas) povejNaGlas(c)
        else if (glasNapredka.lahko(c, android.os.SystemClock.elapsedRealtime(), racunalnikDela, neprekinjeno)) povejNaGlas(c)
        if (c.startsWith("✅") || c.startsWith("⚠️")) {
            racunalnikDela = false
            ukazPoslusanja.ponastavi()
            glasNapredka.ponastavi()
            // narocilo iz vrste: zdaj je racunalnik prost
            cakajocaNaloga?.let { (asist, t) ->
                if (si.safeer.lina.samostojna.smeIzVrste(neprekinjeno, klepetBlok.isShown)) { cakajocaNaloga = null; glavna.post { predajNalogo(asist, t) } }
                else opustiCakajoco(obvesti = false)
            }
        }
        if (sporocila.size > NAJVEC_PRIKAZANIH) sporocila.removeAt(0)
        prisilnoNaDno = true
        osvezi()
    }

    /** Pogovor je na voljo (ponudnik ima kljuc ali prijavo): takrat je vrstica za vnos vidna v zavihku Lina. */
    fun imaKlepet(): Boolean = klepetBlok.visibility == View.VISIBLE

    fun osvezi() {
        val novInfo = a.getString(R.string.local_info)
        if (info.text.toString() != novInfo) info.text = novInfo
        naloziZgodovino()
        if (klepetBlok.visibility != View.VISIBLE) klepetBlok.visibility = View.VISIBLE
        // Prazno stanje samo pred prvim sporocilom.
        val praznoVis = if (sporocila.isEmpty()) View.VISIBLE else View.GONE
        if (klepetPrazno.visibility != praznoVis) klepetPrazno.visibility = praznoVis
        if (klepetPredlogi.visibility != View.VISIBLE) klepetPredlogi.visibility = View.VISIBLE
        if (namig.visibility != View.GONE) namig.visibility = View.GONE
        narisiSporocila()
        klepetPosli.isEnabled = !caka
        val stikaloVis = if (racunalnikSeznanjen()) View.VISIBLE else View.GONE
        if (stikaloRacunalnik.visibility != stikaloVis) stikaloRacunalnik.visibility = stikaloVis
        poslusajNaprej()
        prevzemiVprasanje()
        if (!zapiskiPrvicOsvezeni || !klepetBlok.isShown) {
            zapiskiPrvicOsvezeni = true
            nastavitveKljuci.osvezi()
            osveziZapiske()
            osveziIzvoz()
        }
    }

    private fun shraniZapiske(novi: List<Zapisek>): Boolean {
        val uspelo = zapiski.shrani(novi)
        izvoziZapiske()
        return uspelo
    }

    private fun izvoziZapiske() {
        val seznam = zapiski.beri()
        nit.execute {
            izvoz.izvozi(seznam)
            glavna.post { if (!a.isFinishing) osveziIzvoz() }
        }
    }

    fun obdelajMapo(uri: Uri) {
        try {
            a.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        } catch (e: SecurityException) {
            izvozStanje.text = a.getString(R.string.notes_storage_fail)
            return
        }
        izvoz.nastaviMapo(uri)
        izvoziZapiske()
        osveziIzvoz()
    }

    private fun osveziIzvoz() {
        izvozInfo.text = a.getString(R.string.notes_storage_info_fmt, izvoz.opis())
        val (cas, uspelo) = izvoz.zadnji()
        izvozStanje.text = when {
            cas == 0L -> a.getString(R.string.notes_storage_empty)
            uspelo -> a.getString(R.string.notes_storage_ok_fmt, izvoz.oblikaCasa(cas))
            else -> a.getString(R.string.notes_storage_fail)
        }
        izvozPrivzeto.visibility = if (izvoz.mapa() != null) View.VISIBLE else View.GONE
    }

    private fun osveziZapiske() {
        val vidni = vidniZapiski(zapiski.beri())
        zapisekNaslov.text = a.getString(R.string.local_notes_title) + if (vidni.isEmpty()) "" else " (" + vidni.size + ")"
        zapiskiPrazno.visibility = if (vidni.isEmpty()) View.VISIBLE else View.GONE
        val oblika = java.time.format.DateTimeFormatter.ofLocalizedDateTime(java.time.format.FormatStyle.MEDIUM, java.time.format.FormatStyle.SHORT)
        zapiskiSeznam.removeAllViews()
        for (z in vidni) {
            val vrstica = LinearLayout(a).apply { orientation = LinearLayout.HORIZONTAL }
            val vsebina = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
            vsebina.addView(TextView(a).apply {
                text = oblika.format(java.time.Instant.ofEpochMilli(z.cas).atZone(java.time.ZoneId.systemDefault()))
                setTextAppearance(R.style.Gw_Muted)
            })
            vsebina.addView(TextView(a).apply { text = z.besedilo; setTextIsSelectable(true); setTextAppearance(R.style.Gw_Body) })
            vrstica.addView(vsebina, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            vrstica.addView(Button(a, null, 0, R.style.Gw_Button).apply {
                text = a.getString(R.string.local_note_delete)
                setOnClickListener {
                    val uspelo = shraniZapiske(izbrisiZapisek(zapiski.beri(), z.id, System.currentTimeMillis()))
                    if (!uspelo) android.widget.Toast.makeText(a, R.string.summary_delete_failed, android.widget.Toast.LENGTH_LONG).show()
                    osveziZapiske()
                }
            })
            zapiskiSeznam.addView(vrstica)
        }
    }

    /**
     * [usmerjeno] (naloga 52): samo za pogovor asistentke - glavni odgovor zaupanega obrata brez priponk izbere mozgane po zahtevnosti
     * (UsmerjeniOdjemalec, odlocitev v Asistent); vse ostalo (prepis govora, priponke, nezaupano, odgovor agentu) gre po dosedanji poti.
     */
    private fun odjemalecAsistentke(usmerjeno: Boolean = false): si.safeer.lina.samostojna.PonudnikOdjemalec {
        // A4, C (24. 11. 2026): kljuc samo za asistentko ima prednost; brez njega isti ponudnik kot klici (A6).
        val nastavitveAsistentke = AsistentkaShramba(a)
        val dosedanji = IzbiraAsistentke.odjemalec(SkupniKljuci.shrambaAsistentke(a), nastavitveAsistentke.model(), nastavitveAsistentke.brezplacni(), prenos)
            // Lastnik 24. 11. 2026: model, ki ga ponudnik ne pozna vec, Lina sama zamenja z delujocim istega ponudnika.
            ?: if (jeVertex()) VertexOdjemalec(google, { googleShramba.projekt() }, prenos = prenos)
            else SamodejniOdjemalec(SkupniKljuci.aktivniPonudnik(a), SkupniKljuci.shrambaZaPonudnika(a, SkupniKljuci.aktivniPonudnik(a)), prenos, ModelShrambaAndroid(a))
        if (!usmerjeno) return dosedanji
        // dosedanja pot kot kandidat (za spodnjo mejo moci pri zahtevni nalogi); samo, ce je to ponudnik za klice s kljucem
        val samodejni = dosedanji is SamodejniOdjemalec
        return si.safeer.lina.samostojna.UsmerjeniOdjemalec({ kandidatiAsistentke() }, { dosedanji }, privzetiKandidat = {
            if (samodejni) SkupniKljuci.aktivniPonudnik(a).let { p -> si.safeer.lina.samostojna.KandidatMozganov(p.id, ModelShrambaAndroid(a).beri(p) ?: p.model) }
            else if (jeVertex()) si.safeer.lina.samostojna.KandidatMozganov("vertex", "vertex") else null
        },
            // NALOGA-95: s prijavo Google (Vertex) brez izbire po zahtevnosti; drugi potrjeni kljuci samo, ce prijava ne deluje
            samoNadomestek = { jeVertex() })
    }

    /**
     * Naloga 52: kandidati ob vsakem obratu (na niti pogovora). Prazno = dosedanja pot: stikalo izklopljeno, kljuc samo za asistentko (A4),
     * prijava Google (Vertex) kot ponudnik za klice. Klici berejo aktivniPonudnik, ki ga ta pot nikoli ne zapise.
     */
    private fun kandidatiAsistentke(): List<Pair<si.safeer.lina.samostojna.KandidatMozganov, si.safeer.lina.samostojna.PonudnikOdjemalec>> {
        val n = AsistentkaShramba(a)
        // kljuc samo za asistentko (A4) ima prednost - tudi ce ga Keystore ta hip ne odpre (zapis obstaja): takrat ne usmerjamo drugam
        val kljucAsistentke = SkupniKljuci.shrambaAsistentke(a)
        if (!n.samodejnaIzbira() || (kljucAsistentke as? KeystoreShranjevalnik)?.imaZapis() == true || kljucAsistentke.preberi() != null) return emptyList()
        val modeli = ModelShrambaAndroid(a)
        return si.safeer.lina.samostojna.UsmerjanjeObrata.kandidati(
            n.potrjeniOdtisi(),
            { p -> runCatching { SkupniKljuci.shrambaZaPonudnika(a, p).preberi()?.izpostavi() }.getOrNull() },
            { p -> modeli.beri(p) ?: p.model },
        ).map { (k, kljuc) ->
            // preverjena vrednost v pomnilniku (ne zivo mesto Keystore): uporabi se natanko kljuc, ki je imel potrjen odtis
            val p = Ponudnik.izId(k.ponudnik)
            k to SamodejniOdjemalec(p, si.safeer.lina.samostojna.PomnilniskiShranjevalnik().also { it.shrani(kljuc) }, prenos, modeli)
        }
    }

    private fun trenutniAsistent(): Asistent {
        val zdaj = ZonedDateTime.now()
        val danes = zdaj.toLocalDate()
        val obstojeci = asistent
        if (obstojeci != null && asistentDan == danes) return obstojeci
        val osnovni = odjemalecAsistentke(usmerjeno = true)
        val loopbackLokalni = si.safeer.lina.samostojna.LokalniMotorOdjemalec(
            vrata = { LokalniGgufShramba.vrata(a) },
            imeModela = { LokalniGgufShramba.izbraniModel(a) },
            prenos = prenos,
        )
        val lokalni = VgrajeniLlamaMotor.izbirniOdjemalec(a, loopbackLokalni)
        val zOffline = zLokalnimModelom(a, osnovni, lokalni)
        val odjemalec = si.safeer.lina.samostojna.SodelujociOdjemalec(
            glavni = svetovalec.ovij(zOffline),
            drugi = lokalni,
            imeGlavnega = { SkupniKljuci.aktivniPonudnik(a).id },
            imeDrugega = { LokalniGgufShramba.izbraniModel(a) },
            en = { a.resources.configuration.locales[0]?.language == "en" },
            preskociSodelovanje = { zOffline.zadnjiIzLokalnega },
            samodejnoVklopljeno = { LokalniGgufShramba.samodejnoSodelovanje(a) },
            drugiZunanji = {
                val glavniId = SkupniKljuci.aktivniPonudnik(a).id
                kandidatiAsistentke().firstOrNull { (k, _) -> k.ponudnik != glavniId }
                    ?.let { (k, o) -> "${k.ponudnik}/${k.model}" to o }
            },
            oznaka = { prvi, drugi -> a.getString(R.string.local_models_together_fmt, prvi, drugi) },
        )
        val orodja = nastavitveKljuci.orodja()
        val navodilo = SistemskoNavodilo.zgradi(zdaj, iskanje = orodja.iskanjeNaVoljo, branje = orodja.branjeNaVoljo, koledar = true)
        vprasajZaKoledar()
        // Trajna zgodovina seje in zapiski kot podatek (lastnik 23. 11. 2026: Lina je pozabljala pogovor in ni brala zapiskov).
        return Asistent(odjemalec, navodilo, orodja = orodja, spomin = SpominPogovorovPogled.spomin(a), racunalnikPovezan = racunalnikPovezan,
            racunalnikSeznanjen = racunalnikSeznanjen, razlicica = si.safeer.lina.BuildConfig.VERSION_NAME,
            koledar = KoledarIzvajalec(KoledarAndroid(a)), seja = SpominPogovorovPogled.seja(a),
            zapiski = { vidniZapiski(zapiski.beri()).map { it.besedilo } }, tockeNaloge = { TockeNalog.vklopljeno(a) }, sistem = sistem,
            novice = bralnikNovic, upravljanje = { UpravljanjeAplikacij.naVoljo(a) }, ucniGraf = UcniGrafShramba(a), spol = { ImeUporabnika.spol(a) }).also { asistent = it; asistentDan = danes }
    }

    /** Enkrat (ob prvem pogovoru) vpraša za dovoljenje branja koledarja; zavrnitev se ne ponavlja (orodje takrat pove, da dovoljenja ni). */
    private fun vprasajZaKoledar() {
        val prefs = a.getSharedPreferences("lina_koledar", android.content.Context.MODE_PRIVATE)
        if (prefs.getBoolean("vprasano", false)) return
        if (a.checkSelfPermission(android.Manifest.permission.READ_CALENDAR) == android.content.pm.PackageManager.PERMISSION_GRANTED) return
        prefs.edit().putBoolean("vprasano", true).apply()
        a.requestPermissions(arrayOf(android.Manifest.permission.READ_CALENDAR), 1010)
    }

    /**
     * Lina sama odgovori Claude Code (23. 11. 2026): klic modela na niti pogovora (Asistent ni varen za hkratno rabo); rezultat
     * na glavni niti. Podpis in posiljanje naredi AsistentKontroler.
     */
    fun odgovoriClaudeCode(
        naloga: String, vprasanje: String, jeIzid: Boolean, izid: (si.safeer.lina.samostojna.SamodejniOdgovor.Odlocitev) -> Unit,
    ) {
        // za svetovalcem bi agent cakal minute
        if (svetovalec.caka) return izid(svetovalecZaseden())
        val asist = trenutniAsistent()
        val v = SamodejniVVrsti(izid).also { samodejniVVrsti += it }
        nitAsistenta.execute {
            if (v !in samodejniVVrsti) return@execute // odlocitev je ze pri lastniku
            val o = try { asist.odgovorZaClaudeCode(naloga, vprasanje, jeIzid) }
                catch (e: Exception) { si.safeer.lina.samostojna.SamodejniOdgovor.Odlocitev.VprasajLastnika(e.javaClass.simpleName) }
            glavna.post { if (samodejniVVrsti.remove(v) && ziv()) izid(o) }
        }
    }

    private class SamodejniVVrsti(val izid: (si.safeer.lina.samostojna.SamodejniOdgovor.Odlocitev) -> Unit)

    private fun svetovalecZaseden() = si.safeer.lina.samostojna.SamodejniOdgovor.Odlocitev.VprasajLastnika(a.getString(R.string.advisor_auto_busy))

    /** Obrat pred njimi je zacel cakati svetovalca: odloci lastnik. */
    private fun sprostiSamodejne() {
        if (svetovalec.caka) samodejniVVrsti.toList().forEach { v -> if (samodejniVVrsti.remove(v)) v.izid(svetovalecZaseden()) }
    }

    /** Obvestilo Line v pogovoru (npr. Claude Code sprasuje in Lina ne ve odgovora); ostane v trajnem pogovoru. */
    fun obvestilo(besedilo: String, naGlas: Boolean = true) {
        // ponovitev velja le, ce je napaka zadnja; obvestilo jo prekine
        napakaZaPonovitev = null
        sporocila += true to besedilo
        // predlog Line ob vprasanju agenta je lahko iz koledarja
        runCatching { PogovorSkupni.dobi(a).dodaj("lina", besedilo, podatek = asistent?.obratIzKoledarja == true) }
        if (naGlas) povejNaGlas(besedilo)
        osvezi()
    }

    /** Ali gre lastnikov izrek v tekoco nalogo (takrat Lina ne odgovarja namesto njega; DialerActivity.samodejnoOdgovori). */
    fun glasGreVNalogo(): Boolean = neprekinjeno && racunalnikDela && glasRacunalniku()

    /** Ali ima Lina mozgane (kljuc ali prijava Google s projektom); uporablja povzetek klicatelja v zavihku Klici. */
    fun imaMozgane(): Boolean = imaDostop()

    /**
     * Povzetek klicatelja iz zavihka Klici (22. 11. 2026): v klepetu se pokaze kratka prosnja, model dobi celoten poziv s
     * sporocili. Vrne false, ce Lina se caka na prejsnji odgovor.
     */
    fun posljiPoziv(prikaz: String, poziv: String, dodatek: String = ""): Boolean {
        if (caka) return false
        // Povzetek klicev nosi besedilo klicateljev: nezaupano (N2).
        posljiBesedilo(prikaz, poziv, dodatek = dodatek, nezaupano = true)
        return true
    }

    /** Povrne vnos in priponke trenutne oddaje, ce naloga ne pride na racunalnik; velja samo med klicem [poslji]. */
    private var vrniOddano: (() -> Unit)? = null

    private fun poslji() {
        val vnos = klepetVnos.text.toString().trim()
        if ((vnos.isEmpty() && priponke.isEmpty()) || caka) return
        klepetVnos.setText("")
        val nezaupano = deljenoVOsnutku
        deljenoVOsnutku = false
        (a.getSystemService(Activity.INPUT_METHOD_SERVICE) as? InputMethodManager)?.hideSoftInputFromWindow(klepetVnos.windowToken, 0)
        if (priponke.isEmpty() && DokumentiLokalno.vklopljeno(a)) zahtevaIskanjaVDokumentih(vnos)?.let { isciVDokumentih(vnos, it); return }
        // Gumb Poslji med odstevanjem: narocilo gre racunalniku takoj (deljena vsebina v osnutku nikoli).
        val cakalo = odlog.rocno() || potrditevVPolju == vnos
        potrditevVPolju = null
        if (cakalo) vrsticaOdloga.visibility = View.GONE
        if (priponke.isEmpty()) {
            // potrjeno z gumbom med tekoco nalogo (npr. gol »da« iz polja): v ISTO nalogo kot tipkano, sicer kot prej
            if (cakalo && !nezaupano && glasRacunalniku() && (racunalnikDela || racunalnikCaka()) && nadaljujRacunalnik(vnos, true, posnetekCakanja()) { _ -> glavna.post { poZavrnitvi(vnos) } }) {
                sporocila += (false to vnos); prisilnoNaDno = true; osvezi()
            } else if (cakalo && !nezaupano && glasRacunalniku() && si.safeer.lina.podpis.CakanjeOdgovora.odgovorBrezNaloge(cakanjeObIzreku or posnetekCakanja(), racunalnikCaka())) {
                vstaviGovor(vnos); opozori(a.getString(R.string.chat_send_cancelled)) // odgovor brez najdene naloge ni nova naloga
            } else if (cakalo && !nezaupano && glasRacunalniku()) posljiBesedilo(vnos, vnos, naRacunalnik = true)
            else posljiBesedilo(vnos, vnos, nezaupano = nezaupano)
            return
        }
        val izbrane = priponke.toList()
        priponke.clear()
        narisiPriponke()
        vrniOddano = {
            if (!a.isFinishing && !a.isDestroyed) {
                val prostor = (NAJVEC_PRIPONK - priponke.size).coerceAtLeast(0)
                priponke += izbrane.take(prostor)
                if (izbrane.size > prostor) opozori(a.getString(R.string.chat_attach_too_many, NAJVEC_PRIPONK))
                narisiPriponke()
                // novejse besedilo v polju ostane za vrnjenim; oznaka deljene vsebine se vrne z besedilom
                if (vnos.isNotEmpty()) {
                    klepetVnos.setText(listOf(vnos, klepetVnos.text.toString().trim()).filter { it.isNotEmpty() }.joinToString("\n"))
                    deljenoVOsnutku = deljenoVOsnutku || nezaupano
                }
            }
        }
        val imena = izbrane.joinToString(", ") { ime(it) }
        val prikaz = listOf(vnos, "📎 $imena").filter { it.isNotEmpty() }.joinToString("\n")
        val oddane = si.safeer.lina.samostojna.priponkeZaOddajo(vnos, izbrane)
        val binarne = oddane.filterIsInstance<PripravljenaPriponka.Binarna>().map { it.priponka }
        try {
            posljiBesedilo(prikaz, besediloZPriponkami(vnos.ifEmpty { if (binarne.any { it.vrsta == si.safeer.lina.samostojna.VrstaPriponke.ARHIV }) "" else PRIVZETA_ZAHTEVA_PRIPONKE }, oddane), binarne, nezaupano = nezaupano, ukaz = vnos)
        } finally { vrniOddano = null }
    }

    /** Glasovno narocilo (neprekinjeno poslusanje) po isti poti kot gumb Poslji: »poišči v mojih dokumentih« ostane na telefonu. */
    private fun posljiGlasovno(vnos: String) {
        if (DokumentiLokalno.vklopljeno(a)) zahtevaIskanjaVDokumentih(vnos)?.let { isciVDokumentih(vnos, it); return }
        // Glas lastnika: zaupano; osnutek, priponke in oznaka deljenja v polju ostanejo nedotaknjeni.
        // Za racunalnik nikoli takoj: 3 s v polju z gumbom Preklici (slisan govor ne sme postati naloga).
        if (glasRacunalniku()) {
            // Gola potrditev (»da«, »ok«) bi na racunalniku potrdila izdajo: nikoli sama; v polje, lastnik jo poslje z gumbom.
            if (si.safeer.lina.samostojna.glasZaRacunalnik(vnos) == si.safeer.lina.samostojna.GlasZaRacunalnik.V_POLJE) {
                prekliciOdlog(obvesti = false) // prejsnji izrek ne sme oditi z »da« na koncu polja
                vstaviGovor(vnos)
                potrditevVPolju = vnos
                opozori(a.getString(R.string.chat_confirm_in_field)) // Toast prebere tudi TalkBack
                poslusajNaprej()
                return
            }
            zacniOdlog(vnos); poslusajNaprej(); return
        }
        posljiBesedilo(vnos, vnos, izgovorjeno = true)
    }

    /**
     * »Poišči v mojih dokumentih …« (23. 11. 2026): isce samo lokalni indeks na telefonu. Vprasanje in rezultat sta samo na
     * zaslonu: ne gresta v trajni pogovor, sinhronizacijo z racunalnikom ali model, dokler uporabnik rezultata ne poslje Lini.
     */
    private fun isciVDokumentih(vnos: String, iskano: String) {
        napakaZaPonovitev = null
        prisilnoNaDno = true
        sporocila += false to vnos
        val poizvedba = poizvedbaFts(iskano)
        if (poizvedba == null || !DokumentiLokalno.imaIndeks(a)) {
            sporocila += true to a.getString(R.string.docs_chat_no_index)
            povejNaGlas(a.getString(R.string.docs_chat_no_index))
            osvezi()
            return
        }
        caka = true
        osvezi()
        DokumentiLokalno.iskanje.execute {
            val zadetki = runCatching { DokumentiLokalno.isci(a, poizvedba) }.getOrDefault(emptyList())
            glavna.post {
                if (a.isFinishing) return@post
                caka = false
                val besedilo = if (zadetki.isEmpty()) a.getString(R.string.docs_chat_none) else
                    a.getString(R.string.docs_chat_found) + "\n\n" + zadetki.joinToString("\n\n") { z ->
                        (z.stran?.let { a.getString(R.string.docs_source_page_fmt, z.ime, it) } ?: z.ime) + "\n" + z.izrezek
                    }
                sporocila += true to besedilo
                povejNaGlas(besedilo)
                if (zadetki.isNotEmpty()) lokalniRezultati += besedilo
                osvezi()
            }
        }
    }

    private fun ime(p: PripravljenaPriponka) = when (p) {
        is PripravljenaPriponka.Binarna -> p.priponka.ime
        is PripravljenaPriponka.Besedilna -> p.ime
        is PripravljenaPriponka.Napaka -> ""
    }

    // octet-stream: nekateri ponudniki tako javijo zip; vrsta se vedno preveri po bajtih
    /** Sistemski izbirnik datotek (brez dovoljenja za pomnilnik): slike, PDF, video, zvok, besedilo, ZIP, dokumenti; vec naenkrat. */
    private fun izberiPriponke() {
        val namen = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "application/pdf", "video/*", "audio/*", "text/*", "application/json", "application/octet-stream") + si.safeer.lina.samostojna.VRSTE_ZIP + si.safeer.lina.samostojna.VRSTE_DOKUMENTOV)
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        try { a.startActivityForResult(namen, ZAHTEVA_PRIPONKA) }
        catch (e: ActivityNotFoundException) { opozori(a.getString(R.string.chat_attach_no_picker)) }
    }

    /** Rezultat izbirnika (DialerActivity.onActivityResult). Branje in preverjanje na ozadni niti, meja 15 MB na datoteko. */
    fun dodajPriponke(data: Intent?) {
        val uriji = buildList {
            data?.clipData?.let { c -> for (i in 0 until c.itemCount) add(c.getItemAt(i).uri) }
            if (isEmpty()) data?.data?.let { add(it) }
        }
        dodajUrije(uriji)
    }

    /**
     * Ista pot za izbiro, deljenje in fotografijo: branje na ozadni niti (z mejo), vrsta po bajtih, meje priponk.
     * [poBranju] tece na ozadni niti po branju (fotografija: brisanje zacasne datoteke).
     */
    private fun dodajUrije(uriji: List<Uri>, poBranju: () -> Unit = {}) {
        if (uriji.isEmpty()) { poBranju(); return }
        val ponudnik = if (imaKljucAsistentke()) Ponudnik.OPENROUTER else SkupniKljuci.aktivniPonudnik(a)
        // vse priponke skupaj najvec 50 MB: v pomnilniku so do posiljanja
        fun bajtov(p: PripravljenaPriponka) = when (p) {
            is PripravljenaPriponka.Binarna -> p.priponka.velikost
            is PripravljenaPriponka.Besedilna -> (p.izvirnik?.size ?: 0).toLong()
            is PripravljenaPriponka.Napaka -> 0L
        }
        var prostora = NAJVEC_BAJTOV_ARHIVA - priponke.sumOf { bajtov(it) }
        nit.execute {
            val izidi = try { uriji.map { uri -> preberiPriponko(uri, ponudnik, prostora).also { prostora -= bajtov(it) } } } finally { poBranju() }
            glavna.post {
                if (a.isFinishing) return@post
                val zaNapoved = mutableListOf<String>()
                for (izid in izidi) {
                    when {
                        izid is PripravljenaPriponka.Napaka -> opozori(izid.sporocilo)
                        priponke.size >= NAJVEC_PRIPONK -> opozori(a.getString(R.string.chat_attach_too_many, NAJVEC_PRIPONK))
                        // dve hkratni izbiri (izbirnik in Deli) sta vsaka zase videli prosto mejo
                        priponke.sumOf { bajtov(it) } + bajtov(izid) > NAJVEC_BAJTOV_ARHIVA -> opozori(a.getString(R.string.chat_attach_too_big, ime(izid)))
                        else -> {
                            priponke += izid
                            // kaj ni prebrano ostane v pogovoru in na priponki (Toast izgine), TalkBack ga prebere
                            if (izid is PripravljenaPriponka.Besedilna && izid.opozorila.isNotEmpty()) {
                                val t = opisOpozoril(izid)
                                obvestilo(t)
                                zaNapoved += t
                            }
                        }
                    }
                }
                narisiPriponke()
                // ena napoved po risanju (vrstica priponk je prej skrita, vec zaporednih bi se prekinjalo)
                if (zaNapoved.isNotEmpty()) klepetVnos.announceForAccessibility(zaNapoved.joinToString(" "))
            }
        }
    }

    private fun opisOpozoril(p: PripravljenaPriponka): String = (p as? PripravljenaPriponka.Besedilna)?.opozorila?.joinToString(" ") { o ->
        a.getString(when (o) {
            OpozoriloDokumenta.SKRITO -> R.string.chat_attach_hidden_text
            OpozoriloDokumenta.NEPREBRANO -> R.string.chat_attach_not_read
            OpozoriloDokumenta.PREGLED -> R.string.chat_attach_review
            OpozoriloDokumenta.NEPREVERJENO -> R.string.chat_attach_unverified
            OpozoriloDokumenta.DELNO -> R.string.chat_attach_partial
        }, p.ime)
    }.orEmpty()

    /** Vrstica samo na zaslonu (kot rezultat iskanja po dokumentih): ne gre v trajni pogovor ali model. */
    private fun obvestilo(besedilo: String) {
        sporocila += true to besedilo
        prisilnoNaDno = true
        osvezi()
    }

    private fun vJezikuVmesnika(p: PripravljenaPriponka, ime: String?): PripravljenaPriponka {
        val razlog = (p as? PripravljenaPriponka.Napaka)?.razlog ?: return p
        return PripravljenaPriponka.Napaka(a.getString(when (razlog) {
            RazlogPriponke.PREVELIKA -> R.string.chat_attach_too_big
            RazlogPriponke.NEBERLJIVO_BESEDILO -> R.string.chat_attach_not_text
            RazlogPriponke.PREGLEDNICA -> R.string.chat_attach_spreadsheet
            RazlogPriponke.NEPODPRT_DOKUMENT -> R.string.chat_attach_document_unsupported
            RazlogPriponke.ZASCITEN_DOKUMENT -> R.string.chat_attach_protected
            RazlogPriponke.PREVELIK_DOKUMENT -> R.string.chat_attach_document_too_big
            RazlogPriponke.PRAZEN_DOKUMENT -> R.string.chat_attach_document_empty
            RazlogPriponke.POSKODOVAN_DOKUMENT -> R.string.chat_attach_document_damaged
            RazlogPriponke.NEBERLJIV_DOKUMENT -> R.string.chat_attach_docx_unreadable
        }, si.safeer.lina.samostojna.cistoImePriponke(ime)))
    }

    private fun preberiPriponko(uri: Uri, ponudnik: Ponudnik, prostora: Long): PripravljenaPriponka {
        val r = a.contentResolver
        var ime: String? = null
        var velikost = -1L
        runCatching {
            r.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME, android.provider.OpenableColumns.SIZE), null, null, null)?.use {
                if (it.moveToFirst()) {
                    ime = it.getString(0)
                    if (!it.isNull(1)) velikost = it.getLong(1)
                }
            }
        }
        if (velikost > prostora) return PripravljenaPriponka.Napaka(a.getString(R.string.chat_attach_too_big, ime ?: ""))
        val bajti = try {
            r.openInputStream(uri)?.use { vhod ->
                // Branje z mejo: ponudnik velikosti lahko ne pove, zato preberemo najvec meja + 1 bajt.
                // ZIP sme do 50 MB, drugo do 15 MB; znana velikost prihrani podvajanje medpomnilnika
                val izhod = object : java.io.ByteArrayOutputStream(velikost.coerceIn(32, NAJVEC_BAJTOV_ARHIVA.toLong()).toInt()) {
                    fun vzemi(): ByteArray = if (count == buf.size) buf else toByteArray() // brez drugega izvoda 50 MB
                }
                val med = ByteArray(64 * 1024)
                var skupaj = 0
                var meja = 0L
                while (true) {
                    var n = vhod.read(med)
                    if (n < 0) break
                    // vrsta (in z njo meja) se pozna sele iz prvih 4 bajtov
                    while (skupaj + n < 4) { val se = vhod.read(med, n, med.size - n); if (se < 0) break; n += se }
                    if (skupaj == 0) meja = minOf(prostora, si.safeer.lina.samostojna.mejaPriponke(med, n).toLong())
                    skupaj += n
                    if (skupaj > meja || velikost > meja) return PripravljenaPriponka.Napaka(a.getString(R.string.chat_attach_too_big, ime ?: ""))
                    izhod.write(med, 0, n)
                }
                izhod.vzemi()
            }
        } catch (e: Exception) { null } catch (e: OutOfMemoryError) { null } ?: return PripravljenaPriponka.Napaka(a.getString(R.string.chat_attach_read_fail, ime ?: ""))
        return try { vJezikuVmesnika(pripraviPriponko(ime, bajti, ponudnik, bralnikDokumentov), ime) }
            catch (e: OutOfMemoryError) { PripravljenaPriponka.Napaka(a.getString(R.string.chat_attach_too_big, ime ?: "")) }
    }

    /**
     * Deli -> Lina (24. 11. 2026). Vrne false, ce namen ni deljenje. Datoteke gredo samo med priponke, besedilo v polje:
     * NIC se ne poslje samo (tuja aplikacija ne sme sama sprozit poziva modelu), poslje lastnik s tapom Poslji.
     * URI se prebere takoj z zacasnim dovoljenjem namena (brez takePersistableUriPermission); file:// in lasten ponudnik se zavrneta.
     */
    fun sprejmiDeljenje(namen: Intent): Boolean {
        val uriji = runCatching { urijiDeljenja(namen) }.getOrDefault(emptyList())
        val besedilo = runCatching { namen.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() }.getOrNull()
        val lastne = setOf(PosnetekPonudnik.avtoriteta(a))
        fun odloci(mimeji: List<String?>) = odlociDeljenje(namen.action, namen.type, uriji.map { it.scheme to it.authority }, besedilo, sprejemaDeljenje(a), priponke.size, lastne, mimeji)
        // mesano deljenje (application/*, */*): vrsta vsake datoteke, samo za dovoljene naslove, na ozadni niti (ponudnik lahko zamudi);
        // neznano presodijo bajti
        val splosna = namen.action == Intent.ACTION_SEND_MULTIPLE && namen.type?.lowercase()?.substringBefore(';')?.trim() in setOf("*/*", "application/*")
        if (splosna && sprejemaDeljenje(a)) {
            nit.execute {
                val mimeji = uriji.map { u -> if (dovoljenNaslovDeljenja(u.scheme, u.authority, lastne)) runCatching { a.contentResolver.getType(u) }.getOrNull() else null }
                glavna.post { if (!a.isFinishing) obdelajDeljenje(odloci(mimeji), uriji) }
            }
            return true
        }
        return obdelajDeljenje(odloci(emptyList()), uriji)
    }

    /** Izid odlocitve o deljenju; false, ce namen ni deljenje. */
    private fun obdelajDeljenje(o: OdlocitevDeljenja, uriji: List<Uri>): Boolean {
        when (o) {
            OdlocitevDeljenja.NiDeljenje -> return false
            is OdlocitevDeljenja.Zavrni -> opozori(a.getString(when (o.razlog) {
                ZavrnitevDeljenja.IZKLOPLJENO -> R.string.share_off
                ZavrnitevDeljenja.NEPODPRTA_VRSTA -> R.string.share_unsupported
                ZavrnitevDeljenja.PRAZNO -> R.string.share_empty
            }))
            is OdlocitevDeljenja.Sprejmi -> {
                o.besedilo?.let { b ->
                    val zdaj = klepetVnos.text.toString().trimEnd()
                    klepetVnos.setText(if (zdaj.isEmpty()) b else "$zdaj\n$b")
                    deljenoVOsnutku = true
                    klepetVnos.setSelection(klepetVnos.text.length)
                }
                if (o.cezMejo > 0) opozori(a.getString(R.string.chat_attach_too_many, NAJVEC_PRIPONK))
                if (o.nedovoljeni > 0) opozori(a.getString(R.string.share_not_allowed, o.nedovoljeni))
                if (o.indeksi.isNotEmpty()) opozori(a.getString(R.string.share_ready))
                if (o.nepodprti.isNotEmpty()) nit.execute {
                    val imena = o.nepodprti.joinToString(", ") { imeDatoteke(uriji[it]) }
                    glavna.post { if (!a.isFinishing) obvestilo(a.getString(R.string.share_rejected_named, imena)) }
                }
                dodajUrije(o.indeksi.map { uriji[it] })
            }
        }
        return true
    }

    /** Ime za sporocilo (ponudnik ga lahko ne pove). */
    private fun imeDatoteke(uri: Uri): String = si.safeer.lina.samostojna.cistoImePriponke(runCatching {
        a.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
    }.getOrNull() ?: uri.lastPathSegment)

    @Suppress("DEPRECATION")
    private fun urijiDeljenja(namen: Intent): List<Uri> {
        val izDodatka = when (namen.action) {
            Intent.ACTION_SEND -> listOfNotNull(namen.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> namen.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            else -> emptyList()
        }.filterIsInstance<Uri>() // tuja aplikacija lahko v seznam da kar koli
        if (izDodatka.isNotEmpty()) return izDodatka
        val c = namen.clipData ?: return emptyList()
        return (0 until c.itemCount).mapNotNull { c.getItemAt(it).uri }
    }

    /**
     * Gumb »Fotografiraj«: program za fotografiranje, ki ga izbere sistem, zapise sliko v cacheDir prek [PosnetekPonudnik]
     * (zacasno dovoljenje za pisanje iz namena; Lina nima dovoljenja CAMERA).
     */
    private fun fotografiraj() {
        PosnetekPonudnik.datoteka(a).delete()   // ostanek, ce je bil proces med fotografiranjem ubit
        val uri = PosnetekPonudnik.naslov(a)
        val namen = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(android.provider.MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        namen.clipData = android.content.ClipData.newRawUri("", uri)
        try { a.startActivityForResult(namen, ZAHTEVA_FOTO) }
        catch (e: ActivityNotFoundException) { opozori(a.getString(R.string.chat_photo_no_app)) }
        catch (e: SecurityException) { opozori(a.getString(R.string.chat_photo_no_app)) }
    }

    /** Rezultat programa za fotografiranje (DialerActivity.onActivityResult): slika gre med priponke, zacasna datoteka se pobrise. */
    fun dodajFotografijo(uspeh: Boolean) {
        val uri = PosnetekPonudnik.naslov(a)
        a.revokeUriPermission(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val f = PosnetekPonudnik.datoteka(a)
        if (!uspeh || f.length() == 0L) {
            f.delete()
            // Nekateri programi EXTRA_OUTPUT prezrejo in vrnejo samo sliciko: datoteka ostane prazna.
            if (uspeh) opozori(a.getString(R.string.chat_attach_read_fail, f.name))
            return
        }
        dodajUrije(listOf(uri)) { f.delete() }
    }

    private fun narisiPriponke() {
        vrsticaPriponk.removeAllViews()
        for (p in priponke.toList()) {
            vrsticaPriponk.addView(TextView(a).apply {
                setTextAppearance(R.style.Gw_Muted)
                val opis = opisOpozoril(p)
                text = if (opis.isEmpty()) "📎 ${ime(p)}   ✕" else "📎 ${ime(p)} ⚠   ✕"
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.MIDDLE
                minHeight = dp(40)
                gravity = android.view.Gravity.CENTER_VERTICAL
                contentDescription = a.getString(R.string.chat_attach_remove, ime(p)) + if (opis.isEmpty()) "" else ". $opis"
                setOnClickListener { priponke.remove(p); narisiPriponke() }
            })
        }
        vrsticaPriponk.visibility = if (priponke.isEmpty()) View.GONE else View.VISIBLE
    }

    /** 0.2.44 S5: izid dejanja (koledar, budilka, Ne moti) je viden tudi v pogovoru, ne samo v Toastu, ki izgine. */
    private fun sporociIzid(vir: Int) {
        val besedilo = a.getString(vir)
        opozori(besedilo)
        dodajObvestiloRacunalnika(besedilo, naGlas = true) // izid lastnikovega ukaza je odgovor
    }

    private fun opozori(besedilo: String) {
        android.widget.Toast.makeText(a, besedilo, android.widget.Toast.LENGTH_LONG).show()
    }

    private fun posljiBesedilo(prikaz: String, vnos: String, binarne: List<si.safeer.lina.samostojna.Priponka> = emptyList(), dodatek: String = "", nezaupano: Boolean = false, naRacunalnik: Boolean = false, ukaz: String = vnos, izgovorjeno: Boolean = false) {
        caka = true
        napakaZaPonovitev = null
        prisilnoNaDno = true
        val prosnja = false to prikaz
        sporocila += prosnja
        // Nalagalno sporočilo se odstrani po identiteti: poročilo upravljanja se lahko vmes doda na konec (CodeRabbit 114a, 2).
        val nalaganje = true to a.getString(R.string.local_thinking)
        sporocila += nalaganje
        osvezi()
        val asist = trenutniAsistent()
        val mojRod = rod
        // E0f(a): izrecni ukaz »poslji na racunalnik« gre deterministicno na racunalnik, brez modela telefona (priponke: E0f b)
        val smejoNaRacunalnik = binarne.all { si.safeer.lina.samostojna.racunalnikSprejme(it) }
        // zip projekta (lastnik 12. 12. 2026): vedno na racunalnik, kjer ga Lina odpre (odpri_zunanjo_kodo), prebere kodo in predlaga popravke
        val imaArhiv = binarne.any { it.vrsta == si.safeer.lina.samostojna.VrstaPriponke.ARHIV }
        // naRacunalnik: stikalo »Pošlji računalniku« med poslusanjem - ista podpisana pot in varovala kot izrecni ukaz
        // ZIP ima vedno navodilo za odpiranje, tudi ob izrecnem »poslji na racunalnik«; besedilo iz deljenja (nezaupano) ostane podatek
        val nalogaZaRacunalnik = if (imaArhiv) si.safeer.lina.samostojna.nalogaZaZip(vnos, nezaupano)
            else vnos.trim().takeIf { naRacunalnik || si.safeer.lina.samostojna.UkazNaRacunalnik.razberi(ukaz) != null } // [ukaz]: samo lastnikove besede, ne vsebina priponke
        if (smejoNaRacunalnik && nalogaZaRacunalnik != null) {
            odstrani(nalaganje); caka = false; osvezi()
            // deljeno besedilo tuje aplikacije ne sme samo oddati naloge, tudi ob zipu ne: najprej potrditev (zip brez besedila je ne rabi)
            if (nezaupano && (!imaArhiv || si.safeer.lina.samostojna.besediloObZipu(vnos).isNotEmpty())) potrdiNalogoRacunalniku(asist, nalogaZaRacunalnik, priponke = binarne, vrni = vrniOddano)
            else predajNalogo(asist, nalogaZaRacunalnik, binarne, vrniOddano)
            return
        }
        // ZIP nikoli ne gre modelu telefona: ob priponki, ki je racunalnik ne sprejme (npr. fotografija), ostane vse v vnosu
        if (imaArhiv) {
            odstrani(nalaganje); caka = false; vrniOddano?.invoke(); osvezi()
            return obvestilo(a.getString(R.string.chat_attach_zip_mix))
        }
        // PDF, ki ga model telefona ne zna in ni naloga za racunalnik: jasno sporocilo (priloga je sprejeta zaradi racunalnika)
        val ponudnikPriponk = if (imaKljucAsistentke()) Ponudnik.OPENROUTER else SkupniKljuci.aktivniPonudnik(a)
        binarne.firstOrNull { !si.safeer.lina.samostojna.podpiraPriponko(ponudnikPriponk, it.vrsta, it.mime) }?.let { p ->
            odstrani(nalaganje); caka = false; osvezi()
            return obvestilo("Izbrani model ne zna prebrati ${p.vrsta.opis} (»${p.ime}«). Napiši »pošlji nalogo na računalnik«, da jo prebere računalnik, ali izberi Gemini v Nastavitvah → Možgani.")
        }
        val obrat = svetovalec.obrat(vnos, izgovorjeno)
        nitAsistenta.execute {
            svetovalec.zacni(obrat)
            val odgovor = try { asist.povej(vnos, binarne, nezaupano) } catch (e: Exception) { Odgovor.Napaka(e.javaClass.simpleName) }
            glavna.post {
                if (!ziv()) {
                    // navaden odgovor ostane v pogovoru, dejanje brez zaslona ne tece; vprasanje svetovalcu z odgovorom vred prevzame nov zaslon
                    if (!a.isFinishing && odgovor !is Odgovor.Napaka && !asist.odgovorilSvetovalec)
                        shraniObrat(asist, prikaz, (odgovor as? Odgovor.Besedilo)?.besedilo ?: a.getString(R.string.local_action_not_done), binarne.isNotEmpty() || nezaupano)
                    return@post
                }
                if (mojRod != rod) { odstrani(nalaganje); caka = false; osvezi(); return@post }
                odstrani(nalaganje)
                val besedilo = when (odgovor) {
                    is Odgovor.Besedilo -> {
                        // naloga 73: opombo o neizvedenem dejanju in stevilki brez vira doda aplikacija (jezik vmesnika), ne model
                        val opombe = listOfNotNull(
                            if (odgovor.neizvedeno) a.getString(R.string.local_action_not_done) else null,
                            if (odgovor.brezVira) a.getString(R.string.local_no_source_numbers) else null,
                        ).joinToString("\n")
                        val zOpombo = if (opombe.isEmpty()) odgovor.besedilo else odgovor.besedilo.trimEnd() + "\n\n" + opombe
                        if (dodatek.isBlank()) zOpombo else zOpombo.trimEnd() + "\n\n" + dodatek
                    }
                    // Pregled 0250: po nezaupani vsebini (splet, koledar, priponke) zapisek in opomnik sele po potrditvi lastnika.
                    is Odgovor.Zapisek ->
                        if (odgovor.potrditev) {
                            potrdiDejanje(R.string.local_note_confirm_title, odgovor.besedilo, R.string.name_save) { shraniZapisekZdaj(odgovor) }
                            odgovor.prikaz(a.getString(R.string.local_note_proposed, odgovor.besedilo))
                        } else odgovor.prikaz(shraniZapisekZdaj(odgovor))
                    is Odgovor.Opomnik ->
                        if (odgovor.potrditev) {
                            // neveljaven cas se pove takoj (ne sele po dotiku), v oknu je lokalni cas namesto surovega ISO
                            val casMs = si.safeer.lina.samostojna.OpomnikCas.izracunaj(odgovor.cas, System.currentTimeMillis())
                            if (casMs == null) a.getString(R.string.local_reminder_bad, odgovor.besedilo) else {
                                val kdaj = java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(casMs))
                                potrdiDejanje(R.string.local_reminder_confirm_title, odgovor.besedilo + "\n" + kdaj, R.string.local_alarm_add) { nastaviOpomnikZdaj(odgovor) }
                                a.getString(R.string.local_reminder_proposed, odgovor.besedilo)
                            }
                        } else nastaviOpomnikZdaj(odgovor)
                    is Odgovor.NovaBudilka ->
                        if (potrdiBudilko(odgovor, asist.zadnjiObratPoOrodjih)) a.getString(R.string.local_alarm_proposed, opisBudilke(odgovor))
                        else a.getString(R.string.sys_alarm_auto, opisBudilke(odgovor))
                    // Brez dostopa ostane v klepetu natancno ime nastavitve (tudi, ce uporabnik okno zapre).
                    is Odgovor.NeMoti ->
                        if (potrdiNeMoti(odgovor)) a.getString(if (odgovor.vklop) R.string.sys_dnd_proposed_on else R.string.sys_dnd_proposed_off)
                        else a.getString(R.string.sys_dnd_access_msg)
                    is Odgovor.Svetlost ->
                        if (potrdiSvetlost(odgovor)) a.getString(R.string.sys_brightness_proposed, odgovor.odstotek)
                        else a.getString(R.string.sys_brightness_access_msg)
                    is Odgovor.NoviDogodek -> {
                        val kdaj = java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(odgovor.zacetekMs))
                        potrdiDogodek(odgovor)
                        a.getString(R.string.local_event_proposed, odgovor.naslov, kdaj)
                    }
                    // T7 (pregled 1915): naloga iz nezaupane seje gre racunalniku sele po lastnikovi potrditvi.
                    is Odgovor.NalogaRacunalniku ->
                        if (asist.zadnjiObratPoOrodjih) { potrdiNalogoRacunalniku(asist, odgovor.besedilo); a.getString(R.string.local_task_proposed, odgovor.besedilo) }
                        else if (zahtevaPotrditevNaloge(vnos)) {
                            potrdiNalogoRacunalniku(asist, odgovor.besedilo, zZahtevoLastnika = true)
                            a.getString(R.string.local_task_confirm_chat, odgovor.besedilo)
                        }
                        else { predajNalogo(asist, odgovor.besedilo); a.getString(R.string.local_task_preverjam) }
                    is Odgovor.UpravljajAplikacijo -> upravljajAplikacijo(asist, odgovor)
                    is Odgovor.Napaka -> when (odgovor.sporocilo) {
                        "Brez povezave" -> a.getString(R.string.local_err_offline)
                        "Prijava poteka" -> { google.odjava(); a.getString(R.string.local_google_relogin) }
                        // naloga 73 (= racunalnik 69): en korak namesto surovega opisa ponudnika
                        si.safeer.lina.samostojna.NAPAKA_ROK -> a.getString(R.string.local_err_timeout, (si.safeer.lina.samostojna.rokOdgovoraMs(vnos.length + binarne.sumOf { it.base64.length }) / 1000).toInt())
                        si.safeer.lina.samostojna.NAPAKA_ODREZANO -> a.getString(R.string.local_err_truncated)
                        si.safeer.lina.samostojna.NAPAKA_KLJUC_BLOKIRAN -> a.getString(R.string.local_err_key_blocked)
                        si.safeer.lina.samostojna.NAPAKA_KLJUC_NEVELJAVEN -> a.getString(R.string.local_err_key_invalid)
                        si.safeer.lina.samostojna.NAPAKA_PRIJAVA_ZAVRNJENA -> a.getString(R.string.local_google_rejected)
                        si.safeer.lina.samostojna.NAPAKA_USTAVLJENO -> a.getString(R.string.advisor_stopped)
                        else -> a.getString(R.string.local_err_generic, odgovor.sporocilo)
                    } + odgovor.dodatek?.let { "\n\n$it" }.orEmpty()
                }
                val vrstica = true to besedilo
                sporocila += vrstica
                povejNaGlas(besedilo)
                if (odgovor is Odgovor.Napaka) { napakaZaPonovitev = Triple(prikaz, vnos, binarne); vrsticiZaPonovitev.zapomni(prosnja, vrstica); dodatekZaPonovitev = dodatek; nezaupanoZaPonovitev = nezaupano; izgovorjenoZaPonovitev = izgovorjeno }
                if (odgovor !is Odgovor.Napaka) shraniObrat(asist, prikaz, besedilo, binarne.isNotEmpty() || nezaupano)
                svetovalec.zakljuci(vnos, napaka = odgovor is Odgovor.Napaka)
                caka = false
                osvezi()
            }
        }
    }

    /** Odgovor na priponko, nezaupano vsebino ([podatek]), iz koledarja ali od svetovalca je podatek: na racunalniku in v spominu brez vsebine. */
    private fun shraniObrat(asist: Asistent, prikaz: String, besedilo: String, podatek: Boolean) {
        runCatching {
            val trajen = PogovorSkupni.dobi(a)
            trajen.dodaj("lastnik", prikaz)
            trajen.dodaj("lina", besedilo, podatek = podatek || asist.obratIzKoledarja || asist.odgovorilSvetovalec)
            SinhronizacijaZLino.zazeni(a, takoj = true)
        }
    }

    private fun shraniZapisekZdaj(o: Odgovor.Zapisek): String {
        val uspelo = shraniZapiske(dodajZapisek(zapiski.beri(), o.besedilo, System.currentTimeMillis(), UUID.randomUUID().toString()))
        return if (uspelo) a.getString(R.string.local_note_saved, o.besedilo) else a.getString(R.string.didnt_work)
    }

    /** 2j: pravi alarm ob casu; neveljaven ali pretekel cas se ne nastavi tiho, ampak se uporabniku pove. */
    private fun nastaviOpomnikZdaj(o: Odgovor.Opomnik): String {
        val casMs = si.safeer.lina.samostojna.OpomnikCas.izracunaj(o.cas, System.currentTimeMillis())
            ?: return a.getString(R.string.local_reminder_bad, o.besedilo)
        val natancno = si.safeer.lina.asistent.OpomnikAlarm.nastavi(
            a, si.safeer.lina.samostojna.CakajociOpomnik(UUID.randomUUID().toString(), casMs, o.besedilo),
        )
        val kdaj = java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(casMs))
        return a.getString(R.string.local_reminder_set, o.besedilo, kdaj) + if (natancno) "" else " " + a.getString(R.string.local_reminder_approx)
    }

    /** Dejanje iz nezaupanega obrata: izvede se sele po lastnikovem gumbu, izid se pokaze kot pri dogodku (sporociIzid). */
    private fun potrdiDejanje(naslov: Int, sporocilo: String, gumb: Int, izvedi: () -> String) {
        android.app.AlertDialog.Builder(a)
            .setTitle(naslov)
            .setMessage(sporocilo)
            .setPositiveButton(gumb) { _, _ -> val izid = izvedi(); opozori(izid); dodajObvestiloRacunalnika(izid, naGlas = true) }
            .setNegativeButton(R.string.local_event_cancel, null)
            .pokaziVarno()
    }

    /** Dogodek gre v koledar telefona sele po uporabnikovi potrditvi; brez dovoljenj se najprej zahtevajo (nato uporabnik znova povej). */
    private fun potrdiDogodek(d: Odgovor.NoviDogodek) {
        if (!KoledarAndroid.imaDovoljenja(a)) {
            a.requestPermissions(KoledarAndroid.DOVOLJENJA, KoledarAndroid.KODA_DOVOLJENJ)
            return
        }
        val kdaj = java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(d.zacetekMs))
        android.app.AlertDialog.Builder(a)
            .setTitle(R.string.local_event_confirm_title)
            .setMessage("${d.naslov}\n$kdaj")
            .setPositiveButton(R.string.local_event_add) { _, _ ->
                nit.execute {
                    val ok = KoledarAndroid(a).dodaj(d.naslov, d.zacetekMs, d.konecMs)
                    glavna.post { sporociIzid(if (ok) R.string.local_event_added else R.string.local_event_failed) }
                }
            }
            .setNegativeButton(R.string.local_event_cancel, null)
            .pokaziVarno()
    }

    /**
     * Naloga 11 (lastnik 25. 11. 2026): besedilo o predaji samo iz dejanskega izida (stevilka iz potrditve racunalnika); nedosegljiv
     * racunalnik -> »nisem mogla poslati« in ponudba, da jo telefon shrani in poslje, ko bo racunalnik dosegljiv.
     */
    private fun predajNalogo(asist: Asistent, besedilo: String, priponke: List<si.safeer.lina.samostojna.Priponka> = emptyList(), vrni: (() -> Unit)? = null) {
        // naloga 41 (slepi pregled T1): Linina naloga s skrivnostjo ne gre racunalniku sama - lastnik jo lahko poslje sam (potrditev)
        // besedilna datoteka gre mimo besedila naloge, varovalo pa velja zanjo enako (do iste meje kot v besedilu)
        val datoteke = priponke.filter { it.vrsta == si.safeer.lina.samostojna.VrstaPriponke.BESEDILO }.map { p -> p.bajti().let { String(it, 0, minOf(it.size, 4 * si.safeer.lina.samostojna.NAJVEC_ZNAKOV_DATOTEKE), Charsets.UTF_8) } }
        val zadetki = (datoteke.map { it.take(si.safeer.lina.samostojna.NAJVEC_ZNAKOV_DATOTEKE) } + besedilo).flatMap(si.safeer.lina.samostojna.VarovalaAgentov::pregledOdhodnega).distinct()
        if (zadetki.isNotEmpty()) { vrni?.invoke(); return obvestilo(a.getString(R.string.local_task_skrivnost, si.safeer.lina.samostojna.VarovalaAgentov.opisZadetkov(zadetki))) }
        var vrnjeno = false
        posljiZPriponkami(besedilo, priponke) { izid, id ->
            // naloga s priponko se ne shrani in ne caka v vrsti (tam je samo besedilo): vnos in datoteke se vrnejo v polje
            if (!vrnjeno && si.safeer.lina.samostojna.vrniPriponke(izid)) { vrnjeno = true; vrni?.invoke() }
            izidNaloge(asist, besedilo, izid, id, ponudiShranitev = vrni == null && priponke.isEmpty(), sPriponkami = vrni != null || priponke.isNotEmpty(),
                preglednica = priponke.any { si.safeer.lina.samostojna.jePreglednica(it) })
        }
    }

    /** Glavna nit: izid v klepet in (na niti pogovora, kot povej) v zgodovino Asistenta, da model ve, kaj se je zgodilo. */
    private fun izidNaloge(asist: Asistent, besedilo: String, izid: si.safeer.lina.samostojna.IzidPredaje, id: String?, ponudiShranitev: Boolean, sPriponkami: Boolean = false, preglednica: Boolean = false) {
        if (a.isFinishing) return
        // imena nizov = PredajaNaloge.kljuc(izid); ZvestobaVirom11Test preveri, da obstajajo v vseh jezikih
        val kljuc = when (izid) {
            si.safeer.lina.samostojna.IzidPredaje.SPREJETA -> R.string.local_task_sprejeta
            si.safeer.lina.samostojna.IzidPredaje.NEDOSEGLJIV -> if (preglednica) R.string.local_task_preglednica_ni else if (sPriponkami) R.string.local_task_datoteka_ni else R.string.local_task_nedosegljiv // s priponko ni ponudbe shranjevanja
            si.safeer.lina.samostojna.IzidPredaje.CLAUDE_CODE_NI -> R.string.local_task_claude_code_ni
            si.safeer.lina.samostojna.IzidPredaje.ZAVRNJENA -> R.string.local_task_zavrnjena
            si.safeer.lina.samostojna.IzidPredaje.PREVEC -> R.string.local_task_prevec
            si.safeer.lina.samostojna.IzidPredaje.ZASEDENO -> R.string.local_task_zasedeno
            si.safeer.lina.samostojna.IzidPredaje.NAPAKA -> R.string.local_task_napaka
            si.safeer.lina.samostojna.IzidPredaje.NEZNAN -> R.string.local_task_neznan
            si.safeer.lina.samostojna.IzidPredaje.DATOTEKA_NI -> if (preglednica) R.string.local_task_preglednica_ni else R.string.local_task_datoteka_ni
            si.safeer.lina.samostojna.IzidPredaje.PREDOLGA -> R.string.local_task_predolga
            // naloga 23t: Lina odpira Claude Code (vmesno; koncni izid pride za njim) in razlogi zagona seje
            si.safeer.lina.samostojna.IzidPredaje.ODPIRA -> R.string.local_task_odpira
            si.safeer.lina.samostojna.IzidPredaje.ZAGON_NI_TERMINALA -> R.string.local_task_zagon_ni_terminala
            si.safeer.lina.samostojna.IzidPredaje.ZAGON_NI_CLAUDE -> R.string.local_task_zagon_ni_claude
            si.safeer.lina.samostojna.IzidPredaje.ZAGON_IZKLOPLJENO -> R.string.local_task_zagon_izklopljeno
            si.safeer.lina.samostojna.IzidPredaje.ZAGON_OPOZORILO -> R.string.local_task_zagon_opozorilo
            si.safeer.lina.samostojna.IzidPredaje.ZAGON_OMEJITEV -> R.string.local_task_zagon_omejitev
            si.safeer.lina.samostojna.IzidPredaje.ZAGON_NAPAKA -> R.string.local_task_zagon_napaka
            si.safeer.lina.samostojna.IzidPredaje.ZAGON_ROK -> R.string.local_task_zagon_rok
            si.safeer.lina.samostojna.IzidPredaje.ZAGON_NI_SPREJELA -> R.string.local_task_zagon_ni_sprejela
        }
        // naloga 23t (slepi pregled N5): vmesni izid samo pokaze; v zgodovino modela gre sele koncni (sicer model misli, da ni predana)
        if (izid == si.safeer.lina.samostojna.IzidPredaje.ODPIRA) { racunalnikDela = true; obvestilo(a.getString(kljuc), naGlas = false); return }
        // neprekinjeno poslusanje: drugo narocilo med tekoco nalogo pocaka v vrsti, namesto da se izgubi
        if (izid == si.safeer.lina.samostojna.IzidPredaje.ZASEDENO && neprekinjeno && !sPriponkami) {
            cakajocaNaloga = asist to besedilo
            obvestilo(a.getString(R.string.chat_listen_queued))
            return
        }
        val sprejeta = izid == si.safeer.lina.samostojna.IzidPredaje.SPREJETA
        if (sprejeta) racunalnikDela = true
        val sporocilo = when {
            sprejeta -> a.getString(kljuc, besedilo, si.safeer.lina.samostojna.PredajaNaloge.stevilka(id ?: ""))
            izid == si.safeer.lina.samostojna.IzidPredaje.PREDOLGA -> a.getString(kljuc, id) // stevilo odvecnih znakov
            else -> a.getString(kljuc)
        }
        nitAsistenta.execute { if (sprejeta) asist.nalogaPredana(besedilo) else asist.nalogaNiPredana(besedilo, sporocilo) }
        // »Računalnik je sprejel nalogo« je stanje, ne odgovor: v klepetu, ne na glas (lastnik 20. 12. 2026); izid pride kot ✅ / ⚠️
        obvestilo(sporocilo, naGlas = !sprejeta)
        if (izid == si.safeer.lina.samostojna.IzidPredaje.NEDOSEGLJIV && ponudiShranitev) ponudiShranjevanje(asist, besedilo)
    }

    private fun ponudiShranjevanje(asist: Asistent, besedilo: String) {
        android.app.AlertDialog.Builder(a)
            .setTitle(R.string.local_task_shrani_naslov)
            .setMessage(besedilo)
            .setPositiveButton(R.string.local_task_shrani) { _, _ ->
                // izid poznejse predaje gre v klepet in zgodovino (shranjena naloga se ne ponudi znova)
                val ok = shraniZaPozneje(besedilo) { izid, id -> glavna.post { izidNaloge(asist, besedilo, izid, id, ponudiShranitev = false) } }
                obvestilo(a.getString(if (ok) R.string.local_task_shranjena else R.string.local_task_napaka))
            }
            .setNegativeButton(R.string.local_event_cancel, null)
            .pokaziVarno()
    }

    /** Naloga za racunalnik iz nezaupane seje: vedno potrditev (brez »Velja za podobne«), okno zavrne dotike skozi prekrivno plast. */
    /**
     * NALOGA-114a: zacetek upravljanja aplikacije. Naloga iz nezaupane seje (splet, priponka, prejsnji zaslon) se zacne sele po
     * lastnikovi potrditvi; brez obvestil (gumb Ustavi, potrditve) se ne zacne. Vrne besedilo za klepet.
     */
    private fun upravljajAplikacijo(asist: Asistent, o: Odgovor.UpravljajAplikacijo): String {
        // Nezacet zagon razresi svoj zapis v zgodovini Asistenta (sicer bi ostal »izid sporoci program«; 3. pregled 114a, 2).
        fun nezacet(id: Int): String = a.getString(id).also { m -> runCatching { nitAsistenta.execute { asist.zapisiUpravljanje(m, o.oznaka) } } }
        if (!UpravljanjeAplikacij.naVoljo(a) || UpravljanjeAplikacij.klicTece(a)) return nezacet(R.string.app_ctrl_unavailable)
        // Zaprt ukaz (0.2.51, 6) izbere koda iz lastnikovega besedila, ne model: potrditev nezaupane seje zanj ni potrebna.
        val potrdiZacetek = asist.zadnjiObratPoOrodjih && si.safeer.lina.samostojna.mika.ZaprtiUkazi.razberi(o.vnosLastnika) == null
        // 0.2.51 (pregled 0250, 2): koncan ukaz med tekom zamenja preostali cilj tekoce zanke (ustavljena zanka ga ne sprejme).
        fun zamenjaj(): String {
            // zeton vprasanja PRED zamenjavo: preklice se samo vprasanje stare naloge (pregled 0251 NIZKO-2)
            val ob = ObvestiloUpravljanja.aktivna.get()
            val zeton = ob?.cakajociZeton()
            if (UpravljanjeAplikacij.tekoca.get()?.zamenjajCilj(o.naloga, o.vnosLastnika) != true) {
                // zanka je ustavljena ali se konca: nov ukaz zacne novo zanko, ko se stara konca (pregled 0251 NIZKO-1, SREDNJE-1)
                UpravljanjeAplikacij.naslednja.set(o)
                if (UpravljanjeAplikacij.tekoca.get() == null && UpravljanjeAplikacij.naslednja.compareAndSet(o, null)) zazeniUpravljanje(asist, o)
                return a.getString(R.string.app_ctrl_started, o.naloga.take(300))
            }
            if (zeton != null) ob.preklici(zeton)
            return a.getString(R.string.app_ctrl_redirected, o.naloga.take(300)).also { m -> runCatching { nitAsistenta.execute { asist.zapisiUpravljanje(m, o.oznaka) } } }
        }
        if (UpravljanjeAplikacij.tekoca.get() != null) {
            if (!potrdiZacetek) return zamenjaj()
            android.app.AlertDialog.Builder(a)
                .setTitle(R.string.app_ctrl_start_title)
                .setMessage(a.getString(R.string.app_ctrl_start_msg, o.naloga.take(300)))
                // zanka se je med odlocanjem koncala: nova zanka
                .setPositiveButton(R.string.app_ctrl_start) { _, _ -> if (UpravljanjeAplikacij.tekoca.get() == null) zazeniUpravljanje(asist, o) else zamenjaj() }
                .setNegativeButton(R.string.app_ctrl_deny) { _, _ -> nezacet(R.string.app_ctrl_res_denied) }
                .pokaziVarno()
            return a.getString(R.string.app_ctrl_start_title)
        }
        if (!ObvestiloUpravljanja.obvestilaDovoljena(a)) return nezacet(R.string.app_ctrl_no_notifications)
        if (potrdiZacetek) {
            android.app.AlertDialog.Builder(a)
                .setTitle(R.string.app_ctrl_start_title)
                .setMessage(a.getString(R.string.app_ctrl_start_msg, o.naloga.take(300)))
                .setPositiveButton(R.string.app_ctrl_start) { _, _ -> zazeniUpravljanje(asist, o) }
                .setNegativeButton(R.string.app_ctrl_deny) { _, _ -> nezacet(R.string.app_ctrl_res_denied) }
                .pokaziVarno()
            return a.getString(R.string.app_ctrl_start_title)
        }
        zazeniUpravljanje(asist, o)
        return a.getString(R.string.app_ctrl_started, o.naloga.take(300))
    }

    private fun zazeniUpravljanje(asist: Asistent, o: Odgovor.UpravljajAplikacijo) {
        if (UpravljanjeAplikacij.tekoca.get() != null || !UpravljanjeAplikacij.vklopljeno(a)) return
        // 0.2.44 Z9: pravi razlog namesto tihe opustitve ali splosnega »screen could not be read«.
        val razlog = si.safeer.lina.samostojna.mika.RazlogZaslona.razlog(
            parjeno = si.safeer.lina.shell.ShellLauncher.isPaired(a), vKlicu = UpravljanjeAplikacij.klicTece(a),
            naWifi = si.safeer.lina.transport.DeviceHealth.isOnWifi(a))
        if (razlog != null) {
            opozori(a.getString(when (razlog) {
                si.safeer.lina.samostojna.mika.RazlogZaslona.NI_PARJENO -> R.string.app_ctrl_why_unpaired
                si.safeer.lina.samostojna.mika.RazlogZaslona.KLIC -> R.string.app_ctrl_why_call
                si.safeer.lina.samostojna.mika.RazlogZaslona.BREZ_WIFI -> R.string.app_ctrl_why_nowifi
            }))
            return
        }
        // Drevo zaslona gre samo lastnikovemu izbranemu ponudniku (brez usmerjanja med ponudniki).
        val odjemalec = odjemalecAsistentke(usmerjeno = false)
        lateinit var zanka: si.safeer.lina.samostojna.mika.ZankaUpravljanja
        val obvestilo = ObvestiloUpravljanja(a, o.naloga) { zanka.ustavi() }
        val vir = AdbZaslonVir(a) { zanka.jeUstavljena }
        zanka = si.safeer.lina.samostojna.mika.ZankaUpravljanja(odjemalec, vir, { obvestilo.potrdi(it) },
            vklopljeno = { UpravljanjeAplikacij.vklopljeno(a) && !UpravljanjeAplikacij.klicTece(a) },
            sistemska = { UpravljanjeAplikacij.sistemska(a, it) },
            potekloCakanje = { obvestilo.potekloCakanje() },
            nadaljuj = { k, ms -> obvestilo.nadaljuj(k, ms) })
        if (!UpravljanjeAplikacij.tekoca.compareAndSet(null, zanka)) return
        // Napaka obvestila ne sme pustiti zasedene zanke za ves proces (ponovni pregled 114a, 4).
        if (runCatching { obvestilo.zacni() }.isFailure) {
            runCatching { obvestilo.koncaj(null) }; UpravljanjeAplikacij.tekoca.compareAndSet(zanka, null)
            opozori(a.getString(R.string.app_ctrl_res_failed))
            return
        }
        Thread({
            var porocilo: String? = null
            var zaObvestilo: String? = null
            try {
                try {
                    val p = zanka.zazeni(o.naloga, o.vnosLastnika)
                    // sprejet, a neprevzet cilj (zanka se je koncala): nova zanka z novim zapisom
                    p.novaNaloga?.let { (n, v) -> UpravljanjeAplikacij.naslednja.compareAndSet(null, Odgovor.UpravljajAplikacijo(n, v)) }
                    porocilo = ObvestiloUpravljanja.porocilo(a, p)
                    zaObvestilo = ObvestiloUpravljanja.porocilo(a, p, sPovzetkom = false)
                } catch (e: Exception) {
                    porocilo = a.getString(R.string.app_ctrl_res_failed)
                }
            } finally {
                // najprej obvestilo te zanke, nato sprostitev (nova zanka ne izgubi svojega obvestila; 3. pregled 114a, 5)
                runCatching { obvestilo.koncaj(zaObvestilo ?: porocilo) }
                UpravljanjeAplikacij.tekoca.compareAndSet(zanka, null)
                // ukaz, ki je cakal na konec te zanke (ustavljena ali koncana), zacne novo zanko
                UpravljanjeAplikacij.naslednja.getAndSet(null)?.let { n -> glavna.post { zazeniUpravljanje(asistent ?: asist, n) } }
            }
            val besedilo = porocilo ?: a.getString(R.string.app_ctrl_res_failed)
            glavna.post {
                // Porocilo (s povzetkom z zaslona) ostane samo v tem pogovoru: ne v trajni pogovor in ne v sinhronizacijo.
                // Na niti pogovora (kot povej), da se zgodovina Asistenta ne spreminja socasno.
                // Trenutni Asistent (ob menjavi kljuca ali dneva je lahko nov; ponovni pregled 114a, 5); na niti pogovora kot povej.
                val cilj = asistent ?: asist
                runCatching { nitAsistenta.execute { cilj.zapisiUpravljanje(besedilo, o.oznaka) } }
                if (a.isFinishing) return@post
                sporocila += true to besedilo
                povejNaGlas(besedilo)
                osvezi()
            }
        }, "lina-upravljanje").apply { isDaemon = true }.start()
    }

    private fun zahtevaPotrditevNaloge(vnos: String): Boolean =
        Regex("""(?:za\s+potrditev|v\s+potrditev|preden\s+po[sš]lje|potrditven|poka[zž]i\s+nalog|predogled\s+nalog|\bconfirm\b|\bapproval\b)""", RegexOption.IGNORE_CASE)
            .containsMatchIn(vnos)

    private fun potrdiNalogoRacunalniku(asist: Asistent, besedilo: String, zZahtevoLastnika: Boolean = false, priponke: List<si.safeer.lina.samostojna.Priponka> = emptyList(), vrni: (() -> Unit)? = null) {
        if (a.isFinishing || a.isDestroyed) return
        val sporocilo = if (zZahtevoLastnika) {
            a.getString(R.string.local_task_confirm_own_msg, besedilo)
        } else {
            a.getString(R.string.local_task_confirm_msg, besedilo)
        }
        android.app.AlertDialog.Builder(a, R.style.Gw_Dialog)
            .setTitle(R.string.local_task_confirm_title)
            .setMessage(sporocilo)
            .setPositiveButton(R.string.local_task_confirm_send) { _, _ ->
                predajNalogo(asist, besedilo, priponke, vrni)
            }
            .setNegativeButton(R.string.local_event_cancel) { _, _ -> vrni?.invoke() }
            .setOnCancelListener { vrni?.invoke() }
            .pokaziVarno()
    }

    /** Opis za uporabnika: ura, oznaka in dnevi (kratka imena dni v jeziku telefona). */
    private fun opisBudilke(b: Odgovor.NovaBudilka): String {
        val ura = String.format(java.util.Locale.ROOT, "%02d:%02d", b.ura, b.minuta)
        val imena = java.text.DateFormatSymbols.getInstance().shortWeekdays
        val dnevi = b.dnevi.joinToString(", ") { imena[(it % 7) + 1] }
        return listOf(ura, b.oznaka, dnevi).filter { it.isNotBlank() }.joinToString(" · ")
    }

    /**
     * Potrditev dejanja s skupnim modulom soglasij (pravilo lastnika 19. in 24. 11. 2026): ob prvi potrditvi »Velja tudi za vse
     * podobne« (privzeto obkljukano, preklic v Nastavitve > Dovoljenja); spremembe nastavitev sistema vprasajo vedno.
     * Vrne true, ce je pokazala okno (dejanje se izvede ob potrditvi), false, ce je dejanje izvedla takoj.
     */
    private fun potrdi(vrsta: VrstaDejanja, naslov: Int, sporocilo: String, gumb: Int, poOrodjih: Boolean, izvedi: () -> Unit): Boolean {
        if (!SistemskiNadzor.potrebnaPotrditev(vrsta, soglasja, poOrodjih)) { izvedi(); return false }
        val zaPodobne = if (SistemskiNadzor.ponudiZaPodobne(vrsta)) CheckBox(a).apply {
            setTextAppearance(R.style.Gw_Body); setText(R.string.consent_similar); isChecked = true
        } else null
        val okno = android.app.AlertDialog.Builder(a).setTitle(naslov)
            .setMessage(if (zaPodobne == null) sporocilo + "\n\n" + a.getString(R.string.consent_always_asks) else sporocilo)
            .setPositiveButton(gumb) { _, _ ->
                if (zaPodobne?.isChecked == true) runCatching { soglasja.dodaj(vrsta, SistemskiNadzor.OBSEG, Izvor.UPORABNIK_V_APLIKACIJI, System.currentTimeMillis()) }
                izvedi()
            }
            .setNegativeButton(R.string.local_event_cancel, null)
        if (zaPodobne != null) okno.setView(android.widget.FrameLayout(a).apply { setPadding(dp(20), dp(4), dp(20), 0); addView(zaPodobne) })
        okno.pokaziVarno()
        return true
    }

    /** Dostop, ki ga da uporabnik sam v nastavitvah telefona: razlaga z natancnim imenom nastavitve in gumb, ki jo odpre. */
    private fun razloziDostop(sporocilo: Int, namen: android.content.Intent) {
        android.app.AlertDialog.Builder(a)
            .setTitle(R.string.sys_access_title)
            .setMessage(sporocilo)
            .setPositiveButton(R.string.sys_access_open) { _, _ ->
                if (runCatching { a.startActivity(namen) }.isFailure) opozori(a.getString(R.string.sys_access_open_failed))
            }
            .setNegativeButton(R.string.local_event_cancel, null)
            .pokaziVarno()
    }

    /** Vrne false, ce dostopa ni (pokazana je razlaga), sicer true. */
    private fun potrdiNeMoti(o: Odgovor.NeMoti): Boolean {
        if (!sistem.imaDostopNeMoti()) { razloziDostop(R.string.sys_dnd_access_msg, sistem.namenDostopNeMoti()); return false }
        return potrdi(VrstaDejanja.SPREMEMBA_NASTAVITEV_ALI_DOSTOPA, R.string.sys_dnd_confirm_title,
            a.getString(if (o.vklop) R.string.sys_dnd_on else R.string.sys_dnd_off), R.string.sys_apply, poOrodjih = false) {
            // Stikalo in dostop se preverita znova ob izvedbi (uporabnik ju je lahko vmes spremenil).
            val ok = sistem.vklopljen() && sistem.nastaviNeMoti(o.vklop)
            opozori(a.getString(if (ok) R.string.sys_done else R.string.sys_failed))
        }
    }

    private fun potrdiSvetlost(o: Odgovor.Svetlost): Boolean {
        if (!sistem.imaDostopSvetlost()) { razloziDostop(R.string.sys_brightness_access_msg, sistem.namenDostopSvetlost()); return false }
        return potrdi(VrstaDejanja.SPREMEMBA_NASTAVITEV_ALI_DOSTOPA, R.string.sys_brightness_confirm_title,
            a.getString(R.string.sys_brightness_msg, o.odstotek), R.string.sys_apply, poOrodjih = false) {
            val ok = sistem.vklopljen() && sistem.nastaviSvetlost(o.odstotek)
            opozori(a.getString(if (ok) R.string.sys_done else R.string.sys_failed))
        }
    }

    /** Budilka gre v aplikacijo Ura (AlarmClock.ACTION_SET_ALARM) po potrditvi ali s trajnim soglasjem; vrne true, ce je vprasala. */
    private fun potrdiBudilko(b: Odgovor.NovaBudilka, poOrodjih: Boolean): Boolean =
        potrdi(VrstaDejanja.NASTAVI_BUDILKO, R.string.local_alarm_confirm_title, opisBudilke(b), R.string.local_alarm_add, poOrodjih) {
                val namen = android.content.Intent(android.provider.AlarmClock.ACTION_SET_ALARM)
                    .putExtra(android.provider.AlarmClock.EXTRA_HOUR, b.ura)
                    .putExtra(android.provider.AlarmClock.EXTRA_MINUTES, b.minuta)
                    .putExtra(android.provider.AlarmClock.EXTRA_SKIP_UI, true)
                    .putExtra(android.provider.AlarmClock.EXTRA_VIBRATE, true)
                // Izrecno zvok budilke: brez njega Ura obstojeco (morda tiho) budilko ob isti uri samo vklopi in ta ostane tiha.
                android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_ALARM)?.let {
                    namen.putExtra(android.provider.AlarmClock.EXTRA_RINGTONE, it.toString())
                }
                if (b.oznaka.isNotBlank()) namen.putExtra(android.provider.AlarmClock.EXTRA_MESSAGE, b.oznaka)
                // ISO 1 = ponedeljek ... 7 = nedelja -> java.util.Calendar (nedelja = 1, ponedeljek = 2 ...).
                if (b.dnevi.isNotEmpty()) namen.putExtra(android.provider.AlarmClock.EXTRA_DAYS, ArrayList(b.dnevi.map { (it % 7) + 1 }))
                val ok = runCatching { a.startActivity(namen) }.isSuccess
                sporociIzid(if (ok) R.string.local_alarm_set else R.string.local_alarm_failed)
        }

    private fun odstrani(sporocilo: Pair<Boolean, String>) {
        val i = sporocila.indexOfLast { it === sporocilo }
        if (i >= 0) sporocila.removeAt(i)
    }
}

/** Ena nit; delo, oddano po shutdown (zaslona ni vec), se zavrze brez izjeme na glavni niti. */
internal fun enojnaNit() = ThreadPoolExecutor(1, 1, 0L, TimeUnit.MILLISECONDS, LinkedBlockingQueue(), ThreadPoolExecutor.DiscardPolicy())
