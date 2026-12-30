package si.safeer.lina.samostojna

/**
 * NALOGA-42 (lastnik 29. 11. 2026: »Imam vnešenih več api lina naj lahko preklaplja med njimi glede na zahtevnost naloge«).
 * Dvojnik racunalniskega izbira-mozganov.ts: ista pravila razvrstitve, ocene modela, vrstnega reda in nadomestka; skupni vektorji
 * v IzbiraMozganovTest. Razvrstitev odloca samo lastnikovo besedilo in vrsta naloge (nikoli zgodovina, priponke ali izid orodij).
 * Klici (tajnica) teh pravil ne uporabljajo.
 */
enum class Stopnja(val id: String) { PREPROSTO("preprosto"), SREDNJE("srednje"), ZAHTEVNO("zahtevno") }

data class Razvrstitev(val stopnja: Stopnja, val razlog: String)

data class Ocena(val moc: Int, val cena: Int)

/** [odtis] = odtis vrednosti kljuca (UsmerjanjeObrata.odtis), za izlocitev do spremembe kljuca (NALOGA-95); ni del id. */
data class KandidatMozganov(val ponudnik: String, val model: String, val oznaka: String = "", val odtis: String? = null) {
    val id: String get() = "$ponudnik|$model"
}

/**
 * NALOGA-95 (enako kot preklop-ponudnikov.ts na racunalniku): kljuc z napako dostopa (401/403) je izlocen, dokler se vrednost kljuca
 * ne spremeni (drug odtis); 402 (dobroimetje) za [RAZMIK_DOBROIMETJA_MS]. Samo v pomnilniku procesa.
 */
object IzlocitveKljucev {
    const val RAZMIK_DOBROIMETJA_MS: Long = 15 * 60_000L
    var ura: () -> Long = { System.currentTimeMillis() }
    private val izloceni = java.util.concurrent.ConcurrentHashMap<String, Pair<Int, Long>>()

    private val obvesceni = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

    /** true = nova izlocitev, o kateri lastnik se ni bil obvescen (obvestilo enkrat na kljuc). */
    fun izloci(ponudnik: String, odtis: String, koda: Int): Boolean {
        izloceni["$ponudnik|$odtis"] = koda to ura()
        return obvesceni.add("$ponudnik|$odtis")
    }

    fun jeIzlocen(ponudnik: String, odtis: String): Boolean {
        val z = izloceni["$ponudnik|$odtis"] ?: return false
        if (z.first == 402 && ura() - z.second >= RAZMIK_DOBROIMETJA_MS) {
            izloceni.remove("$ponudnik|$odtis")
            return false
        }
        return true
    }

    /** Ponudnik je kljuc pravkar sprejel (preizkusni klic ob shranjevanju): prejsnja zavrnitev istega kljuca ne velja vec. */
    fun sprosti(ponudnik: String, odtis: String) { izloceni.remove("$ponudnik|$odtis"); obvesceni.remove("$ponudnik|$odtis") }

    fun steviloIzlocenih(): Int = izloceni.keys.count { k -> jeIzlocen(k.substringBefore('|'), k.substringAfter('|')) }

    fun pocisti() { izloceni.clear(); obvesceni.clear() }
}

object IzbiraMozganov {
    const val KRATKO = 120
    const val KRATEK_POVZETEK = 1500
    const val DOLGO = 6000

    private fun beseda(vzorec: String) = Regex("(?<![\\p{L}\\p{N}])(?:$vzorec)", RegexOption.IGNORE_CASE)

    private val ZAHTEVNO = beseda(
        "programir|sprogramir|kod[aoie]\\b|izvorn|funkcij|skript|hrošč|razhrošč|bug|debug|popravi napak|napak[ao]? v (kodi|programu|aplikaciji)|" +
            "varnostn|ranljiv|refaktor|arhitektur|implementir|načrt (večjega|projekta|celotnega|dela|aplikacije)|" +
            "typescript|javascript|python|kotlin|sql\\b|regex|code\\b|refactor|security|vulnerab|architect|implement",
    )
    private val SREDNJE = beseda(
        "napiši|sestavi|pripravi|razišči|raziskaj|primerjaj|analiz|oceni|predlagaj|načrtuj|korak|e-?pošt|e-?mail|pismo|članek|poročil|objav|" +
            "write|draft|research|compare|analy|plan\\b|steps|report|article|letter",
    )
    private val POZDRAV = Regex(
        "^(živjo|zdravo|hej|hvala|lp|dober dan|dobro jutro|dober večer|ok|okej|hi|hello|hey|thanks|thank you|good morning)\\b[\\s!.,?]*$",
        RegexOption.IGNORE_CASE,
    )
    private val MILIJARDE = Regex("(?:^|[-/.:])(\\d+(?:\\.\\d+)?)b(?:$|[-/.:])")
    private val PREVOD_POVZETEK =beseda("prevedi|prevod|povzemi|povzetek|translate|summari[sz]e|summary")

    fun razvrsti(besedilo: String, orodja: Boolean = false): Razvrstitev {
        val t = besedilo.trim()
        if (orodja) return Razvrstitev(Stopnja.ZAHTEVNO, "orodja")
        if (ZAHTEVNO.containsMatchIn(t)) return Razvrstitev(Stopnja.ZAHTEVNO, "kljucne-besede")
        if (t.length > DOLGO) return Razvrstitev(Stopnja.ZAHTEVNO, "dolzina")
        if (POZDRAV.containsMatchIn(t)) return Razvrstitev(Stopnja.PREPROSTO, "pozdrav")
        if (PREVOD_POVZETEK.containsMatchIn(t)) {
            return if (t.length <= KRATEK_POVZETEK) Razvrstitev(Stopnja.PREPROSTO, "prevod-povzetek") else Razvrstitev(Stopnja.SREDNJE, "dolzina")
        }
        if (SREDNJE.containsMatchIn(t)) return Razvrstitev(Stopnja.SREDNJE, "kljucne-besede")
        if (t.length <= KRATKO) return Razvrstitev(Stopnja.PREPROSTO, "kratko")
        return Razvrstitev(Stopnja.SREDNJE, "privzeto")
    }

    private val GEN_GLAVNI = Regex("(?:gemini|gpt|grok|o|qwen|llama|deepseek)[-_ ]?(\\d+(?:[.-]\\d+)?)", RegexOption.IGNORE_CASE)
    private val GEN_CLAUDE = Regex("(?:opus|sonnet|haiku)[-_ ]?(\\d+(?:[.-]\\d+)?)", RegexOption.IGNORE_CASE)
    private val GEMINI_4_PLUS = Regex("(?:^|/)gemini-(?:[4-9]|[1-9]\\d)")

    fun generacijaModela(model: String): Double {
        val m = model.lowercase()
        val match = GEN_GLAVNI.find(m) ?: GEN_CLAUDE.find(m) ?: return 0.0
        return match.groupValues[1].replace('-', '.').toDoubleOrNull() ?: 0.0
    }

    /** Relativna moc in cena (1..4, brezplacni cena 0); vir in omejitev kot v izbira-mozganov.ts (red iz imena, ne cenik). */
    fun oceni(ponudnik: String, model: String): Ocena {
        val m = model.lowercase()
        if (jeBrezplacenModel(model)) return Ocena(1, 0)
        if (Regex("opus|(^|[-/.])pro($|[-/.])|ultra|-max($|-)").containsMatchIn(m)) return Ocena(4, 4)
        if (Regex("(^|[-/.:])(lite|mini|nano|haiku|small|fast)($|[-/.:])").containsMatchIn(m)) return Ocena(1, 1)
        // NALOGA-48/52 (kot racunalnik 17fab8c): stevilo parametrov je sibek kazalnik (Chinchilla); sibek je samo model < 15B.
        val milijard = MILIJARDE.find(m)?.groupValues?.get(1)?.toDoubleOrNull()
        if (milijard != null && milijard < 15) return Ocena(1, 1)
        if (GEMINI_4_PLUS.containsMatchIn(m)) {
            return if (m.contains("flash")) Ocena(3, 2) else Ocena(4, 4)
        }
        if (m.contains("flash")) return Ocena(2, 1)
        if (m.contains("sonnet")) return Ocena(3, 3)
        if (ponudnik == "omniroute" && m == "auto") return Ocena(2, 1)
        return Ocena(2, 2)
    }

    /** preprosto = najcenejsi, zahtevno = najmocnejsi + novejsa generacija, srednje = najcenejsi z mocjo vsaj 2; [prvi] = lastnikova izbira na zacetek. */
    fun vrstniRed(stopnja: Stopnja, kandidati: List<KandidatMozganov>, prvi: String? = null): List<KandidatMozganov> {
        data class Zapis(val k: KandidatMozganov, val i: Int, val o: Ocena, val gen: Double)
        val z = kandidati.mapIndexed { i, k -> Zapis(k, i, oceni(k.ponudnik, k.model), generacijaModela(k.model)) }
        val primerjaj = Comparator<Zapis> { a, b ->
            when (stopnja) {
                Stopnja.PREPROSTO -> compareValuesBy(a, b, { it.o.cena }, { it.o.moc }, { -it.gen }, { it.i })
                Stopnja.ZAHTEVNO -> compareValuesBy(a, b, { -it.o.moc }, { it.o.cena }, { -it.gen }, { it.i })
                Stopnja.SREDNJE -> compareValuesBy(a, b, { if (it.o.moc >= 2) 0 else 1 }, { it.o.cena }, { -it.o.moc }, { -it.gen }, { it.i })
            }
        }
        val red = z.sortedWith(primerjaj).map { it.k }.toMutableList()
        val j = if (prvi != null) red.indexOfFirst { it.id == prvi } else -1
        if (j > 0) red.add(0, red.removeAt(j))
        return red
    }

    /** Nadomestki samo iste ali vecje moci kot prvi (nikoli tiho nizje). */
    fun nadomestki(red: List<KandidatMozganov>): List<KandidatMozganov> {
        if (red.isEmpty()) return emptyList()
        val moc = oceni(red[0].ponudnik, red[0].model).moc
        return red.drop(1).filter { oceni(it.ponudnik, it.model).moc >= moc }
    }

    /** 429, porabljena kvota/dobroimetje, 5xx ali casovna omejitev. */
    fun jePrehodna(status: Int?, casovnaOmejitev: Boolean = false): Boolean =
        casovnaOmejitev || status == 429 || status == 402 || (status != null && status in 500..599)

    /** NALOGA-95: napaka dostopa (kljuc 401/403, brez dobroimetja 402) - takoj naslednji kljuc, brez ponovitve. */
    fun jeDostop(status: Int?): Boolean = status == 401 || status == 403 || status == 402

    /** NALOGA-101c (slepi pregled zdravja H1): tudi Googlov 400 »API key not valid« (NAPAKA_KLJUC_NEVELJAVEN) je napaka kljuca. */
    fun jeDostopNapake(n: Rezultat.Napaka): Boolean =
        jeDostop(n.koda) || n.sporocilo == NAPAKA_KLJUC_NEVELJAVEN || n.sporocilo == NAPAKA_KLJUC_BLOKIRAN

    /** Koda za izlocitev: 401/402/403 kot je, kljuc z drugo kodo (400) = 401. */
    fun kodaIzlocitve(n: Rezultat.Napaka): Int = n.koda?.takeIf { jeDostop(it) } ?: 401
}

/**
 * Naloga 52: Asistent odjemalcu pove nalogo obrata ENKRAT na lastnikov obrat (iz lastnikovega besedila, preden ga doseze izid orodja);
 * null = obrat brez samodejne izbire (priponke, nezaupano besedilo, odgovor agentu) - takrat velja dosedanja pot.
 */
interface NalogaObrata {
    fun nastaviNalogo(r: Razvrstitev?)
}

object UsmerjanjeObrata {
    /** Samodejno se izbira samo za glavni odgovor zaupanega obrata brez priponk; besedilo tretjih (datoteka, Deli, klicatelj) nikoli ne izbira modela. */
    fun razvrstitev(vnos: String, priponke: Boolean): Razvrstitev? =
        if (priponke || Asistent.jeNezaupano(vnos)) null else IzbiraMozganov.razvrsti(vnos)

    /** Odtis vrednosti kljuca (SHA-256, z oznako namena): potrditev je vezana na VREDNOST, ne na ponudnika. */
    fun odtis(vrednost: String): String =
        java.security.MessageDigest.getInstance("SHA-256").digest("lina-potrditev-kljuca-v1|$vrednost".toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

    /**
     * Kandidati na telefonu: samo ponudniki, katerih TRENUTNA vrednost kljuca ima odtis, ki ga je lastnik potrdil na tem telefonu
     * ([potrjeni]: ponudnik -> odtis; vpis kljuca, »Uporabi« na seznamu kljucev). Kljuc, ki ga je v mesto vpisala ali zamenjala
     * uskladitev z racunalnikom, nima potrjenega odtisa in ni kandidat (zlonamerni racunalnik v paru ne doloci, kam gre pogovor);
     * pozabljen kljuc ni kandidat. Brez Vertexa (prijava Google) in brez brezplacnih modelov (ti so samo za kljuc asistentke, C6).
     * [tudiIzloceni]: tudi kljuci, ki jih je ponudnik zavrnil (klic jih preskoci sam, zdravje pa pove, da ne delajo).
     */
    fun kandidati(
        potrjeni: Map<String, String>, vrednost: (Ponudnik) -> String?, model: (Ponudnik) -> String, tudiIzloceni: Boolean = false,
    ): List<Pair<KandidatMozganov, KljucGemini>> =
        Ponudnik.entries.filter { it != Ponudnik.VERTEX }.mapNotNull { p ->
            // vrednost se prebere ENKRAT: preverjena vrednost je tista, ki jo dobi odjemalec (uskladitev med obratom je ne zamenja)
            val v = vrednost(p) ?: return@mapNotNull null
            val o = odtis(v)
            if (potrjeni[p.id] != o) return@mapNotNull null
            // NALOGA-95: kljuc z napako dostopa ni kandidat, dokler ga lastnik ne zamenja
            if (!tudiIzloceni && IzlocitveKljucev.jeIzlocen(p.id, o)) return@mapNotNull null
            KandidatMozganov(p.id, model(p), odtis = o) to KljucGemini(v)
        }.filter { !jeBrezplacenModel(it.first.model) }
}

/**
 * Odjemalec asistentke: za glavni odgovor obrata izbere mozgane po [NalogaObrata] (ne po zgodovini - vanjo pisejo tudi orodja in program)
 * in ob prehodni napaki (429, kvota, 5xx, brez povezave/rok) poskusi naslednjega iste ali vecje moci. Nic ne shrani. Ko enako mocnih ni
 * vec, vrne napako z vprasanjem (nikoli tiho sibkejsega). Brez naloge ali z manj kot dvema kandidatoma gre vse k [privzeti] (dosedanja
 * pot). [kandidati] se zgradijo enkrat na obrat (v [nastaviNalogo]; krogi orodij istega obrata uporabijo isti seznam), zato izklop
 * stikala ali odstranjen kljuc velja od naslednjega obrata. [privzetiKandidat] = kaj bi uporabila dosedanja pot: zahtevna naloga nikoli
 * ne gre k sibkejsemu modelu od njega (ce se je seznam skrcil, npr. kljuc odstranjen ali neberljiv). [prvi] = lastnikov prvi model po stopnjah.
 */
class UsmerjeniOdjemalec(
    private val kandidati: () -> List<Pair<KandidatMozganov, PonudnikOdjemalec>>,
    private val privzeti: () -> PonudnikOdjemalec,
    private val prvi: Map<Stopnja, String> = emptyMap(),
    private val privzetiKandidat: () -> KandidatMozganov? = { null },
    private val ura: () -> Long = { System.currentTimeMillis() },
    /** NALOGA-95: kandidati samo kot nadomestek ob napaki dostopa dosedanje poti (npr. Vertex: brez izbire po zahtevnosti). */
    private val samoNadomestek: () -> Boolean = { false },
) : PonudnikOdjemalec, NalogaObrata {
    /** NALOGA-95: dosedanja pot je po napaki dostopa v premoru (15 min), da je lastnik ne klice ob vsakem obratu. */
    @Volatile private var privzetiVPremoruDo: Long = 0L
    @Volatile private var privzetiObvescen = false
    /**
     * Preklop, o katerem lastnik se ni bil obvescen (odgovor ni bil besedilo): ponudnik, ki ne deluje. Obvestilo se sestavi sele ob prvem
     * besedilnem odgovoru, iz kandidata, ki ga je res dal (NALOGA-101, CodeRabbit: prej je obvestilo imenovalo kandidata z napako).
     */
    @Volatile private var cakajociPreklopIz: String? = null

    private fun zObvestilom(izid: Rezultat, odgovoril: KandidatMozganov): Rezultat {
        val iz = cakajociPreklopIz ?: return izid
        if (izid !is Rezultat.Besedilo) return izid
        cakajociPreklopIz = null
        return Rezultat.Besedilo("${izid.besedilo}\n\n(${obvestiloPreklopa(iz, odgovoril)})")
    }

    private fun jeDostopPrivzetega(n: Rezultat.Napaka): Boolean =
        IzbiraMozganov.jeDostopNapake(n) || n.sporocilo == "Prijava poteka" || n.sporocilo == NAPAKA_PRIJAVA_ZAVRNJENA

    private fun nadomestekPrivzetega(vsi: List<Pair<KandidatMozganov, PonudnikOdjemalec>>, stopnja: Stopnja, zgodovina: List<Sporocilo>, sistemsko: String, napaka: Rezultat.Napaka?): Rezultat {
        // isti vrstni red kot glavna zanka (zahtevno = najmocnejsi najprej)
        val red = IzbiraMozganov.vrstniRed(stopnja, vsi.map { it.first }, prvi[stopnja])
        for (k in red) {
            val o = vsi.first { it.first === k }.second
            if (k.odtis != null && IzlocitveKljucev.jeIzlocen(k.ponudnik, k.odtis)) continue
            val izid = o.poslji(zgodovina, sistemsko)
            if (izid is Rezultat.Napaka && IzbiraMozganov.jeDostopNapake(izid)) {
                if (k.odtis != null) IzlocitveKljucev.izloci(k.ponudnik, k.odtis, IzbiraMozganov.kodaIzlocitve(izid))
                continue
            }
            preklop = true
            if (!privzetiObvescen) {
                privzetiObvescen = true
                cakajociPreklopIz = privzetiKandidat()?.ponudnik ?: "izbrani ponudnik"
            }
            return zObvestilom(izid, k)
        }
        return napaka ?: Rezultat.Napaka(401, "Vsi vneseni ključi so zdaj izločeni (ključ ne deluje ali ni dobroimetja). Popravite ključ v Nastavitvah.")
    }

    private fun obvestiloPreklopa(iz: String, na: KandidatMozganov): String =
        if (iz == "vertex") "Prijava Google ne deluje - Lina dela prek ${na.ponudnik} ${na.model}. Prijavite se znova v Nastavitvah."
        else "Ključ za $iz ne deluje - Lina dela prek ${na.ponudnik} ${na.model}."
    @Volatile private var naloga: Razvrstitev? = null
    @Volatile private var obrat: List<Pair<KandidatMozganov, PonudnikOdjemalec>> = emptyList()

    /** Kdo je odgovoril na zadnji obrat in zakaj (null = dosedanja pot). */
    @Volatile var zadnja: Pair<KandidatMozganov, Razvrstitev>? = null
        private set

    /** NALOGA-95: zadnji obrat je odgovoril nadomestek (prvi je odpadel); vmesnik to pove lastniku. */
    @Volatile var preklop: Boolean = false
        private set

    override fun nastaviNalogo(r: Razvrstitev?) {
        naloga = r
        obrat = if (r == null) emptyList() else kandidati()
    }

    override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
        preklop = false
        val r = naloga
        val vsi = obrat
        if (r == null || vsi.size < 2 || samoNadomestek()) {
            zadnja = null
            // NALOGA-95: dosedanja pot (npr. aktivni ponudnik ali Vertex s potekla prijavo) je v premoru po napaki dostopa: naravnost k
            // vnesenemu kljucu, ki se deluje (samo zaupan lastnikov obrat; priponke in nezaupano besedilo ostanejo na dosedanji poti)
            if (r != null && vsi.isNotEmpty() && ura() < privzetiVPremoruDo) return nadomestekPrivzetega(vsi, r.stopnja, zgodovina, sistemsko, null)
            val izid = privzeti().poslji(zgodovina, sistemsko)
            if (r != null && vsi.isNotEmpty() && izid is Rezultat.Napaka && jeDostopPrivzetega(izid)) {
                privzetiVPremoruDo = ura() + IzlocitveKljucev.RAZMIK_DOBROIMETJA_MS
                return nadomestekPrivzetega(vsi, r.stopnja, zgodovina, sistemsko, izid)
            }
            // dosedanja pot spet dela (npr. nova prijava Google): ob naslednjem izpadu znova obvestilo
            // (obvestilo o preklopu, ki se ni bilo pokazano, ne velja vec: odgovorila je dosedanja pot, ne nadomestek)
            if (izid is Rezultat.Besedilo) { privzetiVPremoruDo = 0L; privzetiObvescen = false; cakajociPreklopIz = null }
            return izid
        }
        val red = IzbiraMozganov.vrstniRed(r.stopnja, vsi.map { it.first }, prvi[r.stopnja])
        if (r.stopnja == Stopnja.ZAHTEVNO) {
            val dosedanji = privzetiKandidat()
            if (dosedanji != null && IzbiraMozganov.oceni(red[0].ponudnik, red[0].model).moc < IzbiraMozganov.oceni(dosedanji.ponudnik, dosedanji.model).moc) {
                zadnja = null
                return privzeti().poslji(zgodovina, sistemsko)
            }
        }
        // NALOGA-95: napaka dostopa (401/403/402) -> takoj naslednji, tudi sibkejsi, ce so vsi dosedanji odpadli zaradi dostopa (ne tiho:
        // zadnja.preklop); prehodna (429, 5xx, rok) -> samo iste ali vecje moci kot prej (nikoli tiho nizje).
        val mocPrvega = IzbiraMozganov.oceni(red[0].ponudnik, red[0].model).moc
        var vsiDostop = true
        var novaIzlocitev: KandidatMozganov? = null
        var zadnjaNapaka: Rezultat? = null
        for ((i, k) in red.withIndex()) {
            if (i > 0 && !vsiDostop && IzbiraMozganov.oceni(k.ponudnik, k.model).moc < mocPrvega) continue
            if (k.odtis != null && IzlocitveKljucev.jeIzlocen(k.ponudnik, k.odtis)) continue
            val izid = vsi.first { it.first === k }.second.poslji(zgodovina, sistemsko)
            val koda = (izid as? Rezultat.Napaka)?.koda
            val dostop = izid is Rezultat.Napaka && IzbiraMozganov.jeDostopNapake(izid)
            val prehodna = !dostop && izid is Rezultat.Napaka && IzbiraMozganov.jePrehodna(koda, koda == null && (izid.sporocilo == "Brez povezave" || izid.sporocilo == NAPAKA_ROK))
            if (!dostop && !prehodna) {
                zadnja = k to r
                preklop = i > 0
                val iz = novaIzlocitev
                if (preklop && iz != null) cakajociPreklopIz = iz.ponudnik
                return zObvestilom(izid, k)
            }
            if (dostop) {
                if (k.odtis != null && IzlocitveKljucev.izloci(k.ponudnik, k.odtis, IzbiraMozganov.kodaIzlocitve(izid as Rezultat.Napaka))) novaIzlocitev = k
                zadnjaNapaka = izid
            } else vsiDostop = false
        }
        if (vsiDostop && zadnjaNapaka != null) return zadnjaNapaka
        if (vsiDostop) return Rezultat.Napaka(401, "Vsi vneseni ključi so zdaj izločeni (ključ ne deluje ali ni dobroimetja). Popravite ključ v Nastavitvah.")
        return Rezultat.Napaka(null, "Možgani za to nalogo (${r.stopnja.id}) so zdaj nedosegljivi. Šibkejšega modela nisem uporabila sama; poskusite čez trenutek.")
    }
}
