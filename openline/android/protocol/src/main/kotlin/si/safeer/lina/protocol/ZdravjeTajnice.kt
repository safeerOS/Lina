package si.safeer.lina.protocol

/**
 * Naloga 93: en skupni "zdravje tajnice" za vse, od cesar je odvisno sprejemanje klicev na telefonu. Nic, kar tajnica potrebuje,
 * ne sme odpovedati tiho (lastnik 29. 11. 2026: potekla prijava Google je bila vidna sele v pogovoru z asistentko).
 * Stanje je posteno: POVEZANO / NI_NASTAVLJENO / NAPAKA / NEZNANO (ni omrezja, ni mogoce preveriti) - nikoli lazna zelena.
 * Seznanitev ADB (rok 7 dni, izklop brezzicnega) obvesca AdbPairingWatch iz naloge 89; tu je samo preklican kljuc, ki ga
 * je zaznala nova povezava, ker drzana seja zvok se nosi (CallAudioBridge READY).
 */
object ZdravjeTajnice {
    const val PERIOD_MS = 3_600_000L
    const val OPOMNIK_PRED_MS = 86_400_000L
    /** Ob vrnitvi v aplikacijo najvec enkrat na toliko (osvezitev zetona je omrezni klic, brezplacen). */
    const val NAJMANJ_MED_PREVERBAMI_MS = 5 * 60_000L

    enum class Stanje { POVEZANO, NI_NASTAVLJENO, NAPAKA, NEZNANO }

    /**
     * Prijava Google (Vertex): izid osvezitve zetona, brez klica modela. KLIC_ZAVRNJEN = prijava ni zavrnjena, zadnjega klica s to prijavo
     * in projektom pa Google ni sprejel (API, obracun ali model projekta).
     */
    enum class Google { NI_V_RABI, NI_PRIJAVLJEN, VELJA, ZAVRNJENO, NEZNANO, KLIC_ZAVRNJEN }

    /**
     * Kljuc glasovne poti: ni / velja (oblika, ni izlocen) / izlocen (streznik ga je ob klicu zavrnil ali ni odgovoril) / shranjen, a
     * oblike klic ne pozna (Google je 28. 5. 2026 zamenjal »AIza« z »AQ.«; tak kljuc je bil tiho prezrt).
     */
    enum class Kljuc { NI, VELJA, IZLOCEN, NEPREPOZNAN }

    /**
     * Tretja glasovna pot (lastnik 28. 12. 2026): klicatelja poslusa Googlova razpoznava govora v telefonu, odgovori katerikoli potrjen
     * ponudnik mozganov, izgovori glas telefona. NI = izklopljena, starejsi Android ali ni potrjenega kljuca; PONUDNIKI = noben kljuc ne
     * odgovarja; GOVOR = razpoznava ali slovenski glas telefona ne dela; NEZNANO = samopreizkusa se ni bilo.
     */
    enum class Besedilo { NI, VELJA, PONUDNIKI, GOVOR, NEZNANO }

    /** Poti klica po vrsti: GeminiLiveOdjemalec (najprej Vertex, nato kljuc Gemini), OpenAiRealtimeOdjemalec, nato [Besedilo]. */
    enum class Pot { VERTEX, KLJUC_GEMINI, KLJUC_OPENAI, BESEDILO }

    /** Kljuc ADB po kratki NOVI povezavi z lastnim kljucem. */
    enum class Adb { NI_SEZNANJENO, VELJA, PREKLICAN, NEZNANO }

    /** Vrstni red = prednost obvestila (prvi najprej). */
    enum class Vzrok {
        PRIJAVA_GOOGLE_POTEKLA,
        /** Google je zadnji klic zavrnil (projekt, obracun, model), prijava sama pa ne, in ni druge delujoce poti. */
        KLIC_GOOGLE_ZAVRNJEN,
        /** NALOGA-105: kljuc Gemini je izlocen (401/403) in ni druge delujoce poti. */
        KLJUC_GEMINI_NE_DELUJE,
        /** Shranjen kljuc Gemini nima oblike, ki jo klic pozna, in ni druge delujoce poti. */
        KLJUC_GEMINI_NEPREPOZNAN,
        /** OpenAI Realtime ob zadnjem klicu ni spregovoril (kljuc, dobroimetje, povezava) in ni druge delujoce poti. */
        OPENAI_NE_ODGOVARJA,
        /** Klic bi vodil drug ponudnik (Claude, Grok, OpenRouter ...), a noben potrjen kljuc ne odgovarja in ni druge delujoce poti. */
        PONUDNIKI_NE_ODGOVARJAJO,
        /** Klic bi vodil drug ponudnik, a razpoznava govora ali slovenski glas telefona ne dela in ni druge delujoce poti. */
        GOVOR_TELEFONA_NE_DELA,
        MOZGANI_NISO_NASTAVLJENI,
        /** NALOGA-113b: nobena pot klica ni izmerjena kot delujoca, prijava Google pa ni izmerjena (brez omrezja) - ni zeleno, ni rdece. */
        MOZGANI_NEIZMERJENI,
        /** Klic bi vodil drug ponudnik, samopreizkusa razpoznave govora pa se ni bilo (zvok klica ne tece). */
        GOVOR_NEIZMERJEN,
        KLJUC_ADB_PREKLICAN,
        /** Seznanjena, zvok klica pa ne tece in ga ni mogoce zagnati (npr. po ponovnem zagonu telefona brez Wi-Fi): klici zvonijo lastniku. */
        ZVOK_KLICA_NE_TECE,
        NI_PRIVZETA_ZA_KLICE,
        DOVOLJENJA_KLICEV,
        ZVOK_KLICA_NI_NASTAVLJEN,
        PRIJAVA_GOOGLE_KMALU,
        BATERIJA_OMEJENA,
    }

    data class Dejstva(
        /** Aktivni ponudnik je Vertex (prijava Google), sicer kljuc API. */
        val vertex: Boolean,
        val google: Google,
        /** Rok osvezitvenega zetona (Google refresh_token_expires_in); 0 = ni znan (trajen ali stara prijava). */
        val googleRokMs: Long,
        /** NALOGA-105: kljuc Gemini za klic (kljuc drugega ponudnika klic ne uporabi). */
        val kljucGemini: Kljuc,
        val adb: Adb,
        /** Lupina zvoka tece (drzana ali samostojna) - preklican kljuc je takrat "dela do izklopa seje". */
        val zvokTece: Boolean,
        val privzetaZaKlice: Boolean,
        val dovoljenjaKlicev: Boolean,
        val baterijaBrezOmejitev: Boolean,
        val zdajMs: Long,
        /** Sprejem klicev je vklopljen in klic ne tece (zasedena lupina na ping ne odgovori); sicer ustavljen zvok ni napaka. */
        val zvokPotreben: Boolean = true,
        /** Kljuc OpenAI (rezervna glasovna pot, lastnik 8. 12. 2026). */
        val kljucOpenAi: Kljuc = Kljuc.NI,
        val besedilo: Besedilo = Besedilo.NI,
    )

    data class Tezava(val vzrok: Vzrok, val stanje: Stanje)

    private fun potekla(d: Dejstva) = d.google == Google.ZAVRNJENO || (d.google == Google.VELJA && d.googleRokMs > 0 && d.zdajMs >= d.googleRokMs)
    private fun vertexDela(d: Dejstva) = d.google == Google.VELJA && !potekla(d)
    private fun dela(d: Dejstva, p: Pot) = when (p) {
        Pot.VERTEX -> vertexDela(d)
        Pot.KLJUC_GEMINI -> d.kljucGemini == Kljuc.VELJA
        Pot.KLJUC_OPENAI -> d.kljucOpenAi == Kljuc.VELJA
        Pot.BESEDILO -> d.besedilo == Besedilo.VELJA
    }

    /**
     * Glavna pot klica po nastavljenem: aktivni Vertex, sicer vnesen kljuc Gemini, sicer prijava Google (slepi pregled 105, 8: aktiven
     * je npr. Claude), brez obojega OpenAI, brez vsega drug ponudnik z glasom telefona.
     */
    fun glavna(d: Dejstva): Pot = when {
        d.vertex -> Pot.VERTEX
        d.kljucGemini != Kljuc.NI -> Pot.KLJUC_GEMINI
        d.google != Google.NI_PRIJAVLJEN && d.google != Google.NI_V_RABI -> Pot.VERTEX
        d.kljucOpenAi != Kljuc.NI -> Pot.KLJUC_OPENAI
        d.besedilo != Besedilo.NI -> Pot.BESEDILO
        else -> Pot.VERTEX
    }

    private fun glavnaDela(d: Dejstva) = dela(d, glavna(d))

    /**
     * NALOGA-105: pot, prek katere klic dela, ko [glavna] dokazano ne dela; null = glavna dela, glavna ni izmerjena (NEZNANO) ali ni
     * nobene delujoce poti. Glavna Vertex brez izmere (ni omrezja) ni »prek nadomestka«.
     */
    fun nadomestek(d: Dejstva): Pot? = when {
        glavnaDela(d) || (glavna(d) == Pot.VERTEX && d.google == Google.NEZNANO) -> null
        else -> potGlasu(d)
    }

    /** Glavna ne dela, nadomestka ni, a prijava Google (ali edina pot, [Besedilo]) ni izmerjena: posteno NEZNANO (ni zeleno, ni rdece). */
    private fun neznano(d: Dejstva) = !glavnaDela(d) && nadomestek(d) == null &&
        (d.google == Google.NEZNANO || (glavna(d) == Pot.BESEDILO && d.besedilo == Besedilo.NEZNANO))

    /** Vzroki, zaradi katerih klic nima glasu (popravek je v Nastavitve > Mozgani in kljuci). */
    val GLASOVNI = setOf(
        Vzrok.PRIJAVA_GOOGLE_POTEKLA, Vzrok.KLIC_GOOGLE_ZAVRNJEN, Vzrok.KLJUC_GEMINI_NE_DELUJE, Vzrok.KLJUC_GEMINI_NEPREPOZNAN,
        Vzrok.OPENAI_NE_ODGOVARJA, Vzrok.PONUDNIKI_NE_ODGOVARJAJO, Vzrok.GOVOR_TELEFONA_NE_DELA, Vzrok.MOZGANI_NISO_NASTAVLJENI,
        Vzrok.MOZGANI_NEIZMERJENI, Vzrok.GOVOR_NEIZMERJEN,
    )

    /** Pot, prek katere bi Lina na telefonu ta hip prevzela klic; null = glasu nima ([vzrokGlasu]). */
    fun potGlasu(d: Dejstva): Pot? = Pot.values().firstOrNull { dela(d, it) }

    /** Poti, za katere je ze znano, da klic z njimi ne dela, poleg prijave Google. */
    fun nedelujoce(d: Dejstva): List<Pot> = listOfNotNull(
        Pot.KLJUC_GEMINI.takeIf { d.kljucGemini == Kljuc.IZLOCEN || d.kljucGemini == Kljuc.NEPREPOZNAN },
        Pot.KLJUC_OPENAI.takeIf { d.kljucOpenAi == Kljuc.IZLOCEN || d.kljucOpenAi == Kljuc.NEPREPOZNAN },
        Pot.BESEDILO.takeIf { d.besedilo == Besedilo.PONUDNIKI || d.besedilo == Besedilo.GOVOR },
    )

    /** Zakaj klic nima glasu; null = pot je ([potGlasu]). */
    fun vzrokGlasu(d: Dejstva): Vzrok? = tezave(d).firstOrNull { it.vzrok in GLASOVNI }?.vzrok

    fun tezave(d: Dejstva): List<Tezava> {
        val out = mutableListOf<Tezava>()
        // opomnik pred rokom, dokler Vertex se dela (tudi ce je vnesen kljuc Gemini)
        if (d.vertex && vertexDela(d) && d.googleRokMs > 0 && d.zdajMs >= d.googleRokMs - OPOMNIK_PRED_MS) {
            out += Tezava(Vzrok.PRIJAVA_GOOGLE_KMALU, Stanje.POVEZANO)
        }
        // NALOGA-105: rdece samo, ko ni nobene delujoce poti klica; prek nadomestka ni tezave (prvi zaslon pove nadomestek)
        if (!glavnaDela(d) && nadomestek(d) == null && !neznano(d)) {
            if (potekla(d)) out += Tezava(Vzrok.PRIJAVA_GOOGLE_POTEKLA, Stanje.NAPAKA)
            if (d.google == Google.KLIC_ZAVRNJEN) out += Tezava(Vzrok.KLIC_GOOGLE_ZAVRNJEN, Stanje.NAPAKA)
            if (d.kljucGemini == Kljuc.IZLOCEN) out += Tezava(Vzrok.KLJUC_GEMINI_NE_DELUJE, Stanje.NAPAKA)
            if (d.kljucGemini == Kljuc.NEPREPOZNAN) out += Tezava(Vzrok.KLJUC_GEMINI_NEPREPOZNAN, Stanje.NAPAKA)
            if (d.kljucOpenAi == Kljuc.IZLOCEN) out += Tezava(Vzrok.OPENAI_NE_ODGOVARJA, Stanje.NAPAKA)
            if (d.besedilo == Besedilo.PONUDNIKI) out += Tezava(Vzrok.PONUDNIKI_NE_ODGOVARJAJO, Stanje.NAPAKA)
            if (d.besedilo == Besedilo.GOVOR) out += Tezava(Vzrok.GOVOR_TELEFONA_NE_DELA, Stanje.NAPAKA)
            if (out.none { it.vzrok in GLASOVNI }) out += Tezava(Vzrok.MOZGANI_NISO_NASTAVLJENI, Stanje.NI_NASTAVLJENO)
        }
        // NALOGA-113b (CodeRabbit 4): shranjena vrednost za prvi zaslon - skupno NEZNANO je lahko tudi samo neizmerjen ADB (mobilni podatki)
        // (z delujocim kljucem Gemini ali OpenAI ima klic pot tudi ob neizmerjeni prijavi: ostane zeleno)
        if (neznano(d) && potGlasu(d) == null) {
            out += Tezava(if (d.google == Google.NEZNANO) Vzrok.MOZGANI_NEIZMERJENI else Vzrok.GOVOR_NEIZMERJEN, Stanje.NEZNANO)
        }
        if (d.adb == Adb.PREKLICAN) out += Tezava(Vzrok.KLJUC_ADB_PREKLICAN, Stanje.NAPAKA)
        // Slepi pregled n93 (4): brez seznanitve in brez tekoce lupine ni zvoka klica - nikoli zeleno.
        if (d.adb == Adb.NI_SEZNANJENO && !d.zvokTece) out += Tezava(Vzrok.ZVOK_KLICA_NI_NASTAVLJEN, Stanje.NI_NASTAVLJENO)
        // brez vloge ali dovoljenja Lina klicev ne sprejema: pravi vzrok je tisti, ne zvok
        if (d.adb == Adb.NEZNANO && !d.zvokTece && d.zvokPotreben && d.privzetaZaKlice && d.dovoljenjaKlicev) out += Tezava(Vzrok.ZVOK_KLICA_NE_TECE, Stanje.NAPAKA)
        if (!d.privzetaZaKlice) out += Tezava(Vzrok.NI_PRIVZETA_ZA_KLICE, Stanje.NAPAKA)
        if (!d.dovoljenjaKlicev) out += Tezava(Vzrok.DOVOLJENJA_KLICEV, Stanje.NAPAKA)
        if (!d.baterijaBrezOmejitev) out += Tezava(Vzrok.BATERIJA_OMEJENA, Stanje.NI_NASTAVLJENO)
        return out.sortedBy { it.vzrok.ordinal }
    }

    /** Skupno stanje za prvi zaslon: NAPAKA > NI_NASTAVLJENO > NEZNANO > POVEZANO. Neznano nikoli ni zeleno. */
    fun skupno(d: Dejstva): Stanje {
        val t = tezave(d)
        if (t.any { it.stanje == Stanje.NAPAKA }) return Stanje.NAPAKA
        if (t.any { it.stanje == Stanje.NI_NASTAVLJENO }) return Stanje.NI_NASTAVLJENO
        if (neznano(d) || d.adb == Adb.NEZNANO) return Stanje.NEZNANO
        return Stanje.POVEZANO
    }

    /** Vzrok, o katerem obvestimo zdaj. Napake vedno; opomnik (kmalu, baterija) samo ob vklopljenem stikalu. */
    fun zaObvestilo(t: List<Tezava>, opomniki: Boolean): Vzrok? =
        t.firstOrNull { it.stanje == Stanje.NAPAKA || (opomniki && (it.vzrok == Vzrok.PRIJAVA_GOOGLE_KMALU)) }?.vzrok

    /** NALOGA-113: vrstica prvega zaslona za lokalni sprejem klicev (racunalnik ni povezan, Lina je privzeta za klice). */
    enum class Vrstica { NAPAKA, NADOMESTEK, LOKALNO, BREZ_MOZGANOV, NEZNANO, PREVERJAM }

    /**
     * NALOGA-113: DialerActivity.renderConnection. [pripravljena] = SamostojnaPripravljenost.jePripravljena (shranjena prijava ALI
     * kljuc); zadnja meritev ([skupno], [vzroki], [nadomestek]) pove, ali klic res ima pot. [izmerjeno] = meritev je ze bila.
     */
    fun vrsticaLokalno(pripravljena: Boolean, skupno: Stanje, vzroki: List<Vzrok>, nadomestek: Pot?, izmerjeno: Boolean = true): Vrstica = when {
        skupno == Stanje.NAPAKA -> Vrstica.NAPAKA
        // shranjena prijava brez projekta (ali brez kljuca) je »pripravljena«, klic pa nima poti: ni zeleno
        !pripravljena || Vzrok.MOZGANI_NISO_NASTAVLJENI in vzroki -> Vrstica.BREZ_MOZGANOV
        !izmerjeno -> Vrstica.PREVERJAM
        // NALOGA-113b (CodeRabbit 4): pot klica ni izmerjena - neznano nikoli ni zeleno
        Vzrok.MOZGANI_NEIZMERJENI in vzroki || Vzrok.GOVOR_NEIZMERJEN in vzroki -> Vrstica.NEZNANO
        nadomestek != null -> Vrstica.NADOMESTEK
        else -> Vrstica.LOKALNO
    }

    /**
     * NALOGA-113b: nov shranjen odtis dostopa (kljuc ali prijava s projektom), ki ga je ob klicu zavrnil streznik, po izidu poskusa z
     * dostopom [odtisPoskusa] (odtis, ki ga je klic prebral ob povezavi). null = ni zavrnjenega dostopa.
     */
    fun zavrnjenKljucPoIzidu(shranjen: String?, odtisPoskusa: String?, sprejeta: Boolean): String? =
        when {
            odtisPoskusa == null -> shranjen
            // sprejem pobrise samo zavrnitev istega kljuca (vmes zamenjan kljuc ostane zavrnjen, ce je bil)
            sprejeta -> if (shranjen == odtisPoskusa) null else shranjen
            else -> odtisPoskusa
        }

    /** Besedilo rdece vrstice: prva NAPAKA, ne prva tezava (slepi pregled n93, 5). */
    fun prvaNapaka(t: List<Tezava>): Vzrok? = t.firstOrNull { it.stanje == Stanje.NAPAKA }?.vzrok

    /**
     * Slepi pregled n93 (1): meritev brez izida (brez omrezja, brez Wi-Fi, med klicem) ne sme pobrisati zadnje izmerjene vrednosti,
     * sicer znana napaka in obvestilo utripata. Lepljiva je samo napaka (do izmerjene popravljene); zelena zahteva svezo meritev.
     */
    fun ohrani(prej: Adb, zdaj: Adb): Adb = if (zdaj == Adb.NEZNANO && prej == Adb.PREKLICAN) prej else zdaj

    fun ohrani(prej: Google, zdaj: Google): Google = if (zdaj == Google.NEZNANO && prej == Google.ZAVRNJENO) prej else zdaj

    /** Isti vzrok obvestimo enkrat; ko izgine, se pozabi, da naslednja odpoved spet obvesti. */
    fun najObvesti(vzrok: Vzrok?, zadnji: String?): Boolean = vzrok != null && vzrok.name != zadnji

    /**
     * Ob vrnitvi v aplikacijo: preveri, ce je zadnja preverba starejsa od NAJMANJ_MED_PREVERBAMI_MS (ali je ni bilo). Ce zadnje
     * stanje ni zeleno, vedno: uporabnik se pogosto vraca prav iz popravka (vloga, dovoljenje, prijava) in rdece mora izginiti takoj.
     */
    fun preveriObVrnitvi(zadnjaMs: Long, zdajMs: Long, zadnje: Stanje = Stanje.POVEZANO): Boolean =
        zadnje != Stanje.POVEZANO || zadnjaMs <= 0 || zdajMs - zadnjaMs >= NAJMANJ_MED_PREVERBAMI_MS || zdajMs < zadnjaMs

    /** Kratka nova povezava ADB: nikoli med klicem (odklop bi lahko vzel zvok) in samo, ce je Lina seznanjena. */
    fun smePreskusitiAdb(seznanjeno: Boolean, klicTece: Boolean): Boolean = seznanjeno && !klicTece

    /** Gumb v koraku Zvok klica: "Znova seznani" je vedno dosegljiv; ob preklicanem kljucu je glavno dejanje. */
    fun znovaSeznaniGlavno(adb: Adb): Boolean = adb == Adb.PREKLICAN
}
