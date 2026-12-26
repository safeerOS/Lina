package si.safeer.lina.podpis

sealed class IzidSvetovalca {
    data class Odgovor(val besedilo: String) : IzidSvetovalca()
    /** Racunalnik odgovora ne da in pove, zakaj: [besedilo] v svojem jeziku, [koda] znanega razloga (novejsa Lina), da ga telefon pove v svojem. */
    data class Razlog(val besedilo: String, val koda: String? = null) : IzidSvetovalca()
    /** 404: na racunalniku ni oznacenega svetovalca ali je Lina starejsa. */
    object NiSvetovalca : IzidSvetovalca()
    /** Ni povezave ali je racunalnik zaseden (429, 503); vprasanje ni bilo oddano. */
    object Nedosegljiv : IzidSvetovalca()
    /** Vprasanje je oddano, stika z racunalnikom pa ni: izid tam pocaka in se prevzame z istim id-jem. */
    object Prekinjen : IzidSvetovalca()
    object Zavrnjen : IzidSvetovalca()
    /** Lastnik se ni prebral opozorila (»Razumem«): vprasanje se ne podpise. */
    object NiPotrditve : IzidSvetovalca()
    object BrezOdgovora : IzidSvetovalca()
    /** Racunalnik odgovarja, vendar nerazumljivo. */
    object Neveljaven : IzidSvetovalca()
    object Ustavljen : IzidSvetovalca()
    /** Telefon ne caka vec, racunalnik pa ustavitve ni potrdil: svetovalec morda se dela. */
    object UstavitevNepotrjena : IzidSvetovalca()
}

/**
 * Vprasanje svetovalcu na racunalniku (lastnik 26. 12. 2026; streznik svetovalec-telefon.server.ts): prijava ostane tam, sem pride samo
 * besedilo. En id = eno vprasanje: priklop (GET /dogodki), oddaja (POST /nadaljuj), nato branje dogodkov istega id-ja do izida.
 */
object SvetovalecLine {
    /** Racunalnik vedno konca sam po 8 min in izid hrani se en dan; telefon caka malo dlje, da ga se dobi. */
    const val ROK_MS = 9 * 60_000L
    /** Kratko dolgo poizvedovanje: podpisana ustavitev gre na racunalnik najpozneje po njem. */
    private const val CAKAJ_S = 5
    private const val PREMOR_MS = 2_000L
    /** Toliko zaporednih neuspehov ni vec izguba enega odgovora. */
    private const val NAJVEC_ZAPOREDNIH = 3

    fun novId(): String = "svet-" + NalogaLine.nakljucno(32)

    /**
     * [besedilo] = telo {"novo", "zgodovina"}; null = vprasanje [id] je bilo ze oddano, telefon samo prevzame odgovor (nikoli ga ne odda znova).
     * Blokira do izida, roka ali [ustavljeno]: samo na svoji niti. [ura] v ms mora teci tudi med spanjem telefona, zato privzete ni.
     */
    fun vprasaj(
        pov: PovezavaZLino, posiljatelj: String, id: String, besedilo: String?, vir: String, p: ZaslonLine.Podpisi, ustavljeno: () -> Boolean,
        ura: () -> Long, spi: (Long) -> Unit = Thread::sleep,
    ): IzidSvetovalca {
        fun dogodki(od: Long, cakaS: Int): OdgovorLine {
            val cas = p.zdaj()
            val enkratni = p.nakljucno()
            val podpis = p.dogodki(id, cas, enkratni) ?: return OdgovorLine.Nedosegljiva
            return pov.dogodki(id, posiljatelj, cas, enkratni, podpis, od, cakaS)
        }
        /** Ali je racunalnik ustavitev potrdil (404 = vprasanja nima vec). */
        fun ustavi(): Boolean {
            val cas = p.zdaj()
            val enkratni = p.nakljucno()
            val o = p.ustavitev(id, cas, enkratni)?.let { pov.ustavi(AsistentProtokol.teloUstavitve(id, posiljatelj, cas, enkratni, it)) }
            return o is OdgovorLine.Ok || (o as? OdgovorLine.Napaka)?.status == 404
        }
        if (besedilo != null) {
            // podpis pred priklopom: kanal brez vprasanja na racunalniku zaseda eno od mest te naprave
            val podpisaniVir = VirOdgovora.zaPodpis(vir) ?: return IzidSvetovalca.Zavrnjen
            val n = p.nadaljuj(id, besedilo, p.zdaj(), p.nakljucno(), podpisaniVir) ?: return IzidSvetovalca.NiPotrditve
            // do sprejema en sam poskus: ob nedosegljivem racunalniku lastnik takoj izve, da kljuc ne deluje
            dogodki(0, 0).let { if (it !is OdgovorLine.Ok) return napaka(it) }
            if (ustavljeno()) { ustavi(); return IzidSvetovalca.Ustavljen }
            // neznan izid oddaje: vprasanje je morda ze tam, zato se bere isti id; ponovna oddaja bi bila drugo vprasanje
            pov.nadaljuj(AsistentProtokol.teloNadaljevanja(n)).let { if (it !is OdgovorLine.Ok && !IzidOddaje.jeNeznan(it)) return napaka(it) }
        }

        val konec = ura() + ROK_MS
        val odgovor = StringBuilder()
        var sprejeto = false
        var od = 0L
        var brezStika = 0
        var neveljavnih = 0
        while (!ustavljeno()) {
            // brez stika ustavitev ne bi prisla, odgovor pa je lahko ze na racunalniku
            if (ura() >= konec) return if (brezStika > 0) IzidSvetovalca.Prekinjen else { ustavi(); IzidSvetovalca.BrezOdgovora }
            val o = dogodki(od, CAKAJ_S)
            // tudi ce je v tem branju ze odgovor: lastnik ga noce vec
            if (ustavljeno()) break
            // 404 po oddaji: Lina na racunalniku se je zagnala znova in kanala nima vec
            if (o is OdgovorLine.Napaka && o.status in 400..499 && o.status != 429) return if (o.status == 404) IzidSvetovalca.BrezOdgovora else napaka(o)
            val d = (o as? OdgovorLine.Ok)?.let { AsistentProtokol.razberiDogodke(it.telo, od) }
            brezStika = if (o is OdgovorLine.Ok) 0 else brezStika + 1
            neveljavnih = if (o is OdgovorLine.Ok && d == null) neveljavnih + 1 else 0
            if (neveljavnih == NAJVEC_ZAPOREDNIH) { ustavi(); return IzidSvetovalca.Neveljaven }
            if (besedilo == null && brezStika == NAJVEC_ZAPOREDNIH) return IzidSvetovalca.Prekinjen
            for (x in d?.dogodki.orEmpty()) when (x) {
                // prvo stanje pove samo, da je vprasanje sprejeto; naslednja so zaporedni deli dolgega odgovora
                is DogodekLine.Stanje -> if (sprejeto) odgovor.append(x.besedilo) else sprejeto = true
                is DogodekLine.Izid -> odgovor.append(x.besedilo).toString().let {
                    return if (!x.ok && (x.koda != null || it.isNotBlank())) IzidSvetovalca.Razlog(it, x.koda) else if (it.isBlank()) IzidSvetovalca.BrezOdgovora else IzidSvetovalca.Odgovor(it)
                }
                is DogodekLine.Odobritev -> Unit
            }
            if (d?.koncano == true) return IzidSvetovalca.BrezOdgovora
            val prej = od
            if (d != null) od = AsistentProtokol.zadnjaSt((o as OdgovorLine.Ok).telo, od)
            if (od == prej) spi(PREMOR_MS)
        }
        return if (ustavi()) IzidSvetovalca.Ustavljen else IzidSvetovalca.UstavitevNepotrjena
    }

    private fun napaka(o: OdgovorLine): IzidSvetovalca = when ((o as? OdgovorLine.Napaka)?.status) {
        404 -> IzidSvetovalca.NiSvetovalca
        400, 403, 409, 413 -> IzidSvetovalca.Zavrnjen
        else -> IzidSvetovalca.Nedosegljiv
    }
}
