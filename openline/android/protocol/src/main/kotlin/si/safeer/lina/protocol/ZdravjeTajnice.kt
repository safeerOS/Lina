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

    /** Kljuc ADB po kratki NOVI povezavi z lastnim kljucem. */
    enum class Adb { NI_SEZNANJENO, VELJA, PREKLICAN, NEZNANO }

    /** Vrstni red = prednost obvestila (prvi najprej). */
    enum class Vzrok {
        PRIJAVA_GOOGLE_POTEKLA,
        MOZGANI_NISO_NASTAVLJENI,
        KLJUC_ADB_PREKLICAN,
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
        /** Ponudnik s kljucem API ima shranjen kljuc. */
        val imaKljucApi: Boolean,
        val adb: Adb,
        /** Lupina zvoka tece (drzana ali samostojna) - preklican kljuc je takrat "dela do izklopa seje". */
        val zvokTece: Boolean,
        val privzetaZaKlice: Boolean,
        val dovoljenjaKlicev: Boolean,
        val baterijaBrezOmejitev: Boolean,
        val zdajMs: Long,
    )

    data class Tezava(val vzrok: Vzrok, val stanje: Stanje)

    fun tezave(d: Dejstva): List<Tezava> {
        val out = mutableListOf<Tezava>()
        if (d.vertex) {
            when (d.google) {
                Google.ZAVRNJENO -> out += Tezava(Vzrok.PRIJAVA_GOOGLE_POTEKLA, Stanje.NAPAKA)
                Google.NI_PRIJAVLJEN -> out += Tezava(Vzrok.MOZGANI_NISO_NASTAVLJENI, Stanje.NI_NASTAVLJENO)
                Google.VELJA -> if (d.googleRokMs > 0 && d.zdajMs >= d.googleRokMs - OPOMNIK_PRED_MS) {
                    out += Tezava(if (d.zdajMs >= d.googleRokMs) Vzrok.PRIJAVA_GOOGLE_POTEKLA else Vzrok.PRIJAVA_GOOGLE_KMALU,
                        if (d.zdajMs >= d.googleRokMs) Stanje.NAPAKA else Stanje.POVEZANO)
                }
                Google.NI_V_RABI, Google.NEZNANO -> Unit
            }
        } else if (!d.imaKljucApi) {
            out += Tezava(Vzrok.MOZGANI_NISO_NASTAVLJENI, Stanje.NI_NASTAVLJENO)
        }
        if (d.adb == Adb.PREKLICAN) out += Tezava(Vzrok.KLJUC_ADB_PREKLICAN, Stanje.NAPAKA)
        // Slepi pregled n93 (4): brez seznanitve in brez tekoce lupine ni zvoka klica - nikoli zeleno.
        if (d.adb == Adb.NI_SEZNANJENO && !d.zvokTece) out += Tezava(Vzrok.ZVOK_KLICA_NI_NASTAVLJEN, Stanje.NI_NASTAVLJENO)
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
        if ((d.vertex && d.google == Google.NEZNANO) || d.adb == Adb.NEZNANO) return Stanje.NEZNANO
        return Stanje.POVEZANO
    }

    /** Vzrok, o katerem obvestimo zdaj. Napake vedno; opomnik (kmalu, baterija) samo ob vklopljenem stikalu. */
    fun zaObvestilo(t: List<Tezava>, opomniki: Boolean): Vzrok? =
        t.firstOrNull { it.stanje == Stanje.NAPAKA || (opomniki && (it.vzrok == Vzrok.PRIJAVA_GOOGLE_KMALU)) }?.vzrok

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
