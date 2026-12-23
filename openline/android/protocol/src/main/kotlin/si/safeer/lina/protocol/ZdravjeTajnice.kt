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

    /** Prijava Google (Vertex): izid osvezitve zetona, brez klica modela. */
    enum class Google { NI_V_RABI, NI_PRIJAVLJEN, VELJA, ZAVRNJENO, NEZNANO }

    /** NALOGA-105: kljuc Gemini (edini kljuc API, ki ga sprejme klic Gemini Live): ni / velja (oblika, ni izlocen) / izlocen po 401/403. */
    enum class Kljuc { NI, VELJA, IZLOCEN }

    /** NALOGA-105: poti klica (GeminiLiveOdjemalec: najprej Vertex, nato kljuc Gemini). */
    enum class Pot { VERTEX, KLJUC_GEMINI }

    /** Kljuc ADB po kratki NOVI povezavi z lastnim kljucem. */
    enum class Adb { NI_SEZNANJENO, VELJA, PREKLICAN, NEZNANO }

    /** Vrstni red = prednost obvestila (prvi najprej). */
    enum class Vzrok {
        PRIJAVA_GOOGLE_POTEKLA,
        /** NALOGA-105: kljuc Gemini je izlocen (401/403) in ni druge delujoce poti. */
        KLJUC_GEMINI_NE_DELUJE,
        MOZGANI_NISO_NASTAVLJENI,
        /** NALOGA-113b: nobena pot klica ni izmerjena kot delujoca, prijava Google pa ni izmerjena (brez omrezja) - ni zeleno, ni rdece. */
        MOZGANI_NEIZMERJENI,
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
    )

    data class Tezava(val vzrok: Vzrok, val stanje: Stanje)

    private fun potekla(d: Dejstva) = d.google == Google.ZAVRNJENO || (d.google == Google.VELJA && d.googleRokMs > 0 && d.zdajMs >= d.googleRokMs)
    private fun vertexDela(d: Dejstva) = d.google == Google.VELJA && !potekla(d)
    private fun kljucDela(d: Dejstva) = d.kljucGemini == Kljuc.VELJA
    // Slepi pregled 105 (8): brez vnesenega kljuca Gemini (aktiven npr. Claude) je za klic glavna pot Vertex, ne »nadomestek«
    private fun glavnaDela(d: Dejstva) = if (d.vertex) vertexDela(d) else kljucDela(d) || (d.kljucGemini == Kljuc.NI && vertexDela(d))

    /**
     * NALOGA-105: pot, prek katere klic dela, ko glavna (aktivni ponudnik: Vertex ali kljuc) dokazano ne dela; null = glavna dela,
     * glavna ni izmerjena (NEZNANO) ali ni nobene delujoce poti. Glavna Vertex brez izmere (ni omrezja) ni »prek nadomestka«.
     */
    fun nadomestek(d: Dejstva): Pot? = when {
        glavnaDela(d) -> null
        d.vertex -> if (d.google != Google.NEZNANO && kljucDela(d)) Pot.KLJUC_GEMINI else null
        else -> if (vertexDela(d)) Pot.VERTEX else null
    }

    /** Glavna ne dela, nadomestka ni, a prijava Google ni izmerjena: posteno NEZNANO (ni zeleno, ni rdece). */
    private fun neznano(d: Dejstva) = !glavnaDela(d) && nadomestek(d) == null && d.google == Google.NEZNANO

    fun tezave(d: Dejstva): List<Tezava> {
        val out = mutableListOf<Tezava>()
        // opomnik pred rokom, dokler Vertex se dela (tudi ce je vnesen kljuc Gemini)
        if (d.vertex && vertexDela(d) && d.googleRokMs > 0 && d.zdajMs >= d.googleRokMs - OPOMNIK_PRED_MS) {
            out += Tezava(Vzrok.PRIJAVA_GOOGLE_KMALU, Stanje.POVEZANO)
        }
        // NALOGA-105: rdece samo, ko ni nobene delujoce poti klica; prek nadomestka ni tezave (prvi zaslon pove nadomestek)
        if (!glavnaDela(d) && nadomestek(d) == null && !neznano(d)) {
            if (potekla(d)) out += Tezava(Vzrok.PRIJAVA_GOOGLE_POTEKLA, Stanje.NAPAKA)
            if (d.kljucGemini == Kljuc.IZLOCEN) out += Tezava(Vzrok.KLJUC_GEMINI_NE_DELUJE, Stanje.NAPAKA)
            if (!potekla(d) && d.kljucGemini != Kljuc.IZLOCEN) out += Tezava(Vzrok.MOZGANI_NISO_NASTAVLJENI, Stanje.NI_NASTAVLJENO)
        }
        // NALOGA-113b (CodeRabbit 4): shranjena vrednost za prvi zaslon - skupno NEZNANO je lahko tudi samo neizmerjen ADB (mobilni podatki)
        // (z delujocim kljucem Gemini ima klic pot tudi ob neizmerjeni prijavi: ostane zeleno)
        if (neznano(d) && !kljucDela(d)) out += Tezava(Vzrok.MOZGANI_NEIZMERJENI, Stanje.NEZNANO)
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
    enum class Vrstica { NAPAKA, NADOMESTEK, LOKALNO, BREZ_MOZGANOV, NEZNANO }

    /**
     * NALOGA-113: DialerActivity.renderConnection. [pripravljena] = SamostojnaPripravljenost.jePripravljena (shranjena prijava ALI
     * kljuc); zadnja meritev ([skupno], [vzroki], [nadomestek]) pove, ali klic res ima pot.
     */
    fun vrsticaLokalno(pripravljena: Boolean, skupno: Stanje, vzroki: List<Vzrok>, nadomestek: Pot?): Vrstica = when {
        skupno == Stanje.NAPAKA -> Vrstica.NAPAKA
        // shranjena prijava brez projekta (ali brez kljuca) je »pripravljena«, klic pa nima poti: ni zeleno
        !pripravljena || Vzrok.MOZGANI_NISO_NASTAVLJENI in vzroki -> Vrstica.BREZ_MOZGANOV
        // NALOGA-113b (CodeRabbit 4): pot klica ni izmerjena - neznano nikoli ni zeleno
        Vzrok.MOZGANI_NEIZMERJENI in vzroki -> Vrstica.NEZNANO
        nadomestek != null -> Vrstica.NADOMESTEK
        else -> Vrstica.LOKALNO
    }

    /**
     * NALOGA-113b: nov shranjen odtis kljuca Gemini, ki ga je zavrnil streznik Live, po izidu poskusa s kljucem [odtisPoskusa]
     * (odtis, ki ga je klic prebral ob povezavi). null = ni zavrnjenega kljuca.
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
