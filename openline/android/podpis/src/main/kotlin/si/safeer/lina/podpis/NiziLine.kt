package si.safeer.lina.podpis

import java.security.MessageDigest

/**
 * Nizi, ki jih telefon podpise za Lino na racunalniku. Prepis iz lina-asistent2 src/lib/lina/kanal-claude.ts @f871fc2
 * (nizNaloge v1, nizOdobritve v3, nizUstavitve v1, zgostitevPrikaza). Ujemanje bajt za bajtom drzi NiziLineTest
 * (vektor, izracunan s TS kodo 14. 11. 2026). ODVISNOST: nizOdobritve v Lini spreminja drug agent - ob spremembi tam
 * najprej nov vektor iz TS, nato ta datoteka.
 *
 * Pregled 17 (A3): vsak niz se sestavi SAMO iz preverjenih polj (vzorci iz kanal-claude.ts in asistent.server.ts); polje z
 * napacno obliko ali prelomom vrstice da null in se ne podpise - tako polje ne more premakniti meje med polji niza.
 * Vsak niz se zacne s predpono svojega namena (safeer-lina-...), nikoli s safeer-krog-clan-v1 (A2).
 */
object NiziLine {
    /** Okno veljavnosti podpisa v Lini (OKNO_PODPISA_MS). */
    const val OKNO_PODPISA_MS = 2 * 60_000L
    /** Enkratni niz (ENKRATNI v kanal-claude.ts). */
    val ENKRATNI = Regex("^[A-Za-z0-9_-]{16,64}$")
    /** Id naloge in pogovora (asistent.server.ts dovoljenaNaloga). */
    val ID_NALOGE = Regex("^[A-Za-z0-9_-]{8,64}$")
    /** Id naprave (ID_NAPRAVE v kanal-claude.ts). */
    val ID_NAPRAVE = Regex("^n-[0-9a-f]{16}(-[A-Za-z0-9._-]{1,100})?$")
    /** Id zahteve za odobritev (ID_ODOBRITVE v kanal-claude.ts). */
    val ID_ODOBRITVE = Regex("^[a-km-z]{5}$")
    private val ZGOSTITEV = Regex("^[0-9a-f]{64}$")

    const val PREDPONA_NALOGE = "safeer-lina-naloga-v1"
    const val PREDPONA_ODOBRITVE = "safeer-lina-odobritev-v3"
    const val PREDPONA_USTAVITVE = "safeer-lina-ustavi-v1"
    /** Odgovor v obstojeco nalogo (kanal-claude.ts nizNadaljevanja, 23. 11. 2026). */
    const val PREDPONA_NADALJEVANJA = "safeer-lina-nadaljuj-v1"
    /** v2 (20. 12. 2026): z virom odgovora ([VirOdgovora]); Lina sprejme oba, v1 velja kot nezaupan podatek. */
    const val PREDPONA_NADALJEVANJA_V2 = "safeer-lina-nadaljuj-v2"
    const val PREDPONA_SEZNANITVE = "safeer-lina-seznani-v1"
    const val PREDPONA_STANJA = "safeer-lina-stanje-v1"
    const val PREDPONA_DOGODKI = "safeer-lina-dogodki-v1"
    const val PREDPONA_KLICI = "safeer-lina-klici-v1"
    const val PREDPONA_SINHRON = "safeer-lina-sinhron-v1"
    const val PREDPONA_DATOTEKA = "safeer-lina-datoteka-v1"
    /** NALOGA-35: izmenjava kljucev za mozgane (POST /kljuci); locen namen, da podpis sinhronizacije ne velja zanjo. */
    const val PREDPONA_KLJUCEV = "safeer-lina-kljuci-v1"
    const val PREDPONA_DODATKI_STANJE = "safeer-lina-dodatki-stanje-v1"
    const val PREDPONA_DODATEK = "safeer-lina-dodatek-v1"
    /** Dodatki na racunalniku, ki jih telefon sme videti in preklopiti (kanal-claude.ts DODATKI_TELEFONA, 23. 11. 2026). */
    val DODATKI = listOf("paperclip", "n8n", "affine", "slovenski")
    /** Enkratna koda asistentke iz zdruzenega QR v1 (linakoda). */
    val KODA_SEZNANITVE = Regex("^[A-Za-z0-9_-]{22,64}$")
    private val B64 = Regex("^[A-Za-z0-9+/]{40,200}={0,2}$")

    /** Ime telefona: 1-60 znakov, brez nadzornih in oblikovnih znakov (pogodba seznanitve @7a065fb). */
    fun veljavnoIme(ime: String): Boolean =
        ime.length in 1..60 && praviUnicode(ime) && !samoPresledki(ime) &&
            ime.none { Character.isISOControl(it) || Character.getType(it) == Character.FORMAT.toInt() }

    /**
     * Ime iz samih presledkov (Zs vkljucno z NBSP in ideografskim, Zl, Zp). Lina (imeNaprave: ime.trim() ni prazno) ga zavrne
     * s 400, zato ga telefon ne sme podpisati in poslati; skupni vektor TS <-> Kotlin (15. 11. 2026) je odkril, da ga je
     * Android prej sprejel.
     */
    private fun samoPresledki(ime: String): Boolean = ime.all {
        val t = Character.getType(it)
        t == Character.SPACE_SEPARATOR.toInt() || t == Character.LINE_SEPARATOR.toInt() || t == Character.PARAGRAPH_SEPARATOR.toInt()
    }

    /** Pogodba seznanitve @7a065fb (kanal-claude.ts nizSeznanitve); id mora biti izpeljan iz [kljuc]. */
    fun nizSeznanitve(koda: String, id: String, kljuc: String, ime: String, cas: Long, enkratni: String): String? {
        if (!KODA_SEZNANITVE.matches(koda) || !skupno(id, cas, enkratni) || !B64.matches(kljuc) || !veljavnoIme(ime)) return null
        if (runCatching { KrogKljuc.idIzKljuca(kljuc) }.getOrNull() != id) return null
        return "$PREDPONA_SEZNANITVE\n$koda\n$id\n$kljuc\n$cas\n$enkratni\n$ime"
    }

    /** Poizvedba o stanju seje Claude Code (kanal-claude.ts nizStanja @7a065fb). */
    fun nizStanja(posiljatelj: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_STANJA\n$posiljatelj\n$cas\n$enkratni"
    }

    /** Branje dogodkov naloge (kanal-claude.ts nizDogodkov, T1-N3): bere samo naprava, ki je dala nalogo. */
    fun nizDogodkov(id: String, posiljatelj: String, cas: Long, enkratni: String): String? {
        if (!ID_NALOGE.matches(id) || !skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_DOGODKI\n$id\n$posiljatelj\n$cas\n$enkratni"
    }

    private val ODTIS_RACUNALNIKA = Regex("[0-9a-f]{64}")

    /** Prevzem poti klicev OpenLine po lastnikovem »Dodaj« (kanal-claude.ts nizKlici, T1-S1); koda = koda QR ali pair_id. */
    fun nizKlici(koda: String, posiljatelj: String, cas: Long, enkratni: String): String? {
        // odtis namesto kode: ze dodana naprava prevzame pot klicev pozneje (podpis velja samo za ta racunalnik)
        if (!(KODA_SEZNANITVE.matches(koda) || ODTIS_RACUNALNIKA.matches(koda)) || !skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_KLICI\n$koda\n$posiljatelj\n$cas\n$enkratni"
    }

    private fun skupno(posiljatelj: String, cas: Long, enkratni: String): Boolean =
        ID_NAPRAVE.matches(posiljatelj) && cas > 0 && ENKRATNI.matches(enkratni)

    /** Besedilo je zadnje polje: sme imeti prelome, ne sme pa osamljenih nadomestnih znakov. */
    fun nizNaloge(id: String, posiljatelj: String, besedilo: String, cas: Long, enkratni: String): String? {
        if (!ID_NALOGE.matches(id) || !skupno(posiljatelj, cas, enkratni) || !praviUnicode(besedilo)) return null
        return "$PREDPONA_NALOGE\n$id\n$posiljatelj\n$cas\n$enkratni\n$besedilo"
    }

    /**
     * Odgovor ali nadaljnje navodilo v ISTO nalogo (lastnik 23. 11. 2026 »Lina sama odgovori Claude Code«); lastna predpona,
     * zato podpis naloge ni prenosljiv sem in obratno.
     */
    fun nizNadaljevanja(id: String, posiljatelj: String, besedilo: String, cas: Long, enkratni: String, vir: String? = null): String? {
        if (!ID_NALOGE.matches(id) || !skupno(posiljatelj, cas, enkratni) || !praviUnicode(besedilo)) return null
        if (vir == null) return "$PREDPONA_NADALJEVANJA\n$id\n$posiljatelj\n$cas\n$enkratni\n$besedilo"
        if (vir !in VirOdgovora.VSI) return null
        return "$PREDPONA_NADALJEVANJA_V2\n$id\n$posiljatelj\n$cas\n$enkratni\n$vir\n$besedilo"
    }

    /** Podpis je vezan na nalogo (chatId) in na prikazano (zgostitev): odobritev ni prenosljiva na drugo vsebino. */
    fun nizOdobritve(
        zahtevaId: String, dovoli: Boolean, posiljatelj: String, cas: Long, enkratni: String, chatId: String, zgostitev: String,
    ): String? {
        if (!ID_ODOBRITVE.matches(zahtevaId) || !skupno(posiljatelj, cas, enkratni)) return null
        if (!ID_NALOGE.matches(chatId) || !ZGOSTITEV.matches(zgostitev)) return null
        return "$PREDPONA_ODOBRITVE\n$zahtevaId\n${if (dovoli) "allow" else "deny"}\n$posiljatelj\n$cas\n$enkratni\n$chatId\n$zgostitev"
    }

    /**
     * SHA-256 (hex) TEGA, kar telefon pokaze: orodje, predogled, opis (v3, slepi pregled BBB1). Vsako polje ima pred seboj dolzino
     * v bajtih UTF-8 (`dolzina:vsebina`), zato razrez na polja ni dvoumen. Enako kot zgostitevPrikaza v kanal-claude.ts (Lina).
     */
    fun zgostitevPrikaza(orodje: String, predogled: String, opis: String): String {
        fun polje(s: String) = "${s.toByteArray(Charsets.UTF_8).size}:$s"
        return MessageDigest.getInstance("SHA-256")
            .digest("safeer-lina-zgostitev-v3\n${polje(orodje)}${polje(predogled)}${polje(opis)}".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
    }

    fun nizUstavitve(id: String, posiljatelj: String, cas: Long, enkratni: String): String? {
        if (!ID_NALOGE.matches(id) || !skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_USTAVITVE\n$id\n$posiljatelj\n$cas\n$enkratni"
    }

    /** SHA-256 (hex) niza `vsebina` (JSON sinhronizacije), kot zgostitevSinhron v kanal-claude.ts. */
    fun zgostitevSinhron(vsebina: String): String =
        MessageDigest.getInstance("SHA-256").digest(vsebina.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

    /** Sinhronizacija klicev, pogovora in navodil (20. 11. 2026): podpis pokriva zgostitev celotne vsebine. */
    fun nizSinhron(posiljatelj: String, cas: Long, enkratni: String, zgostitev: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || !ZGOSTITEV.matches(zgostitev)) return null
        return "$PREDPONA_SINHRON\n$posiljatelj\n$cas\n$enkratni\n$zgostitev"
    }

    /** Priponka na racunalnik (kanal-claude.ts nizDatoteke): podpis pokriva sha256 (hex) bajtov in ime datoteke (zadnje polje). */
    fun nizDatoteke(posiljatelj: String, cas: Long, enkratni: String, zgostitev: String, ime: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || !ZGOSTITEV.matches(zgostitev) || ime.isEmpty() || ime.length > 200 || !praviUnicode(ime)) return null
        return "$PREDPONA_DATOTEKA\n$posiljatelj\n$cas\n$enkratni\n$zgostitev\n$ime"
    }

    /** NALOGA-35 (kanal-claude.ts nizKljucev): podpis pokriva zgostitev vsebine (javni kljuc para in zapisi v ovojnicah). */
    fun nizKljucev(posiljatelj: String, cas: Long, enkratni: String, zgostitev: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || !ZGOSTITEV.matches(zgostitev)) return null
        return "$PREDPONA_KLJUCEV\n$posiljatelj\n$cas\n$enkratni\n$zgostitev"
    }

    /** Branje stanja dodatkov na racunalniku (kanal-claude.ts nizStanjaDodatkov). */
    fun nizStanjaDodatkov(posiljatelj: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_DODATKI_STANJE\n$posiljatelj\n$cas\n$enkratni"
    }

    /** Vklop ali izklop enega dodatka (kanal-claude.ts nizDodatka): podpis veze dodatek in smer. */
    fun nizDodatka(posiljatelj: String, dodatek: String, vklop: Boolean, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || dodatek !in DODATKI) return null
        return "$PREDPONA_DODATEK\n$posiljatelj\n$dodatek\n${if (vklop) "vklopi" else "izklopi"}\n$cas\n$enkratni"
    }

    const val PREDPONA_GRADNJE_STANJE = "safeer-lina-gradnje-stanje-v1"
    const val PREDPONA_GRADNJA_PREDLOG = "safeer-lina-gradnja-predlog-v1"
    const val PREDPONA_GRADNJA_POTRDI = "safeer-lina-gradnja-potrdi-v1"
    const val PREDPONA_GRADNJA_APK = "safeer-lina-gradnja-apk-v1"
    /** Id predloga gradnje (asistent-streznik.server.ts potrdiGradnjo). */
    val ID_GRADNJE = Regex("^[a-f0-9]{16}$")

    /** Gradnje na GitHubu (kanal-claude.ts nizStanjaGradenj, 24. 11. 2026): branje stanja. */
    fun nizStanjaGradenj(posiljatelj: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_GRADNJE_STANJE\n$posiljatelj\n$cas\n$enkratni"
    }

    /** Predlog gradnje (kanal-claude.ts nizPredlogaGradnje): tok s stalnega seznama, veja prave oblike (gradnje-github.ts oblikaVeje). */
    fun nizPredlogaGradnje(posiljatelj: String, tok: String, veja: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || tok !in GradnjeLine.TOKOVI || !GradnjeLine.oblikaVeje(veja)) return null
        return "$PREDPONA_GRADNJA_PREDLOG\n$posiljatelj\n$tok\n$veja\n$cas\n$enkratni"
    }

    /** Potrditev zagona (kanal-claude.ts nizPotrditveGradnje): podpis veze id predloga in zgostitev (repozitorij, tok, veja, commit). Oblika niza je ista. */
    fun nizPotrditveGradnje(posiljatelj: String, id: String, zgostitev: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || !ID_GRADNJE.matches(id) || !ZGOSTITEV.matches(zgostitev)) return null
        return "$PREDPONA_GRADNJA_POTRDI\n$posiljatelj\n$id\n$zgostitev\n$cas\n$enkratni"
    }

    /** Prenos APK zadnje potrjene gradnje (kanal-claude.ts nizApkGradnje). */
    fun nizApkGradnje(posiljatelj: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_GRADNJA_APK\n$posiljatelj\n$cas\n$enkratni"
    }

    const val PREDPONA_AGENTI_STANJE = "safeer-lina-agenti-stanje-v1"
    const val PREDPONA_AGENT_DODELI = "safeer-lina-agent-dodeli-v1"
    const val PREDPONA_AGENT_PREKLICI = "safeer-lina-agent-preklici-v1"
    const val PREDPONA_USTAVI_VSE = "safeer-lina-ustavi-vse-v1"

    /** Vrsta nalog agentov (kanal-claude.ts nizStanjaAgentNalog, 24. 11. 2026): branje. */
    fun nizStanjaAgentNalog(posiljatelj: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_AGENTI_STANJE\n$posiljatelj\n$cas\n$enkratni"
    }

    /** Dodelitev naloge agentu (kanal-claude.ts nizDodelitveAgentNaloge): podpis veze zgostitev (agent, mapa, besedilo, pogoj). */
    fun nizDodelitveAgentNaloge(posiljatelj: String, zgostitev: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || !ZGOSTITEV.matches(zgostitev)) return null
        return "$PREDPONA_AGENT_DODELI\n$posiljatelj\n$zgostitev\n$cas\n$enkratni"
    }

    /** Preklic dodeljene naloge (kanal-claude.ts nizPreklicaAgentNaloge): podpis veze id. */
    fun nizPreklicaAgentNaloge(posiljatelj: String, id: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || !AgentiLine.ID.matches(id)) return null
        return "$PREDPONA_AGENT_PREKLICI\n$posiljatelj\n$id\n$cas\n$enkratni"
    }

    /** »Ustavi vse« (kanal-claude.ts nizUstaviVse): ustavi agente, Kernel in naloge na racunalniku; nadaljuje samo lastnik na racunalniku. */
    fun nizUstaviVse(posiljatelj: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_USTAVI_VSE\n$posiljatelj\n$cas\n$enkratni"
    }

    const val PREDPONA_VPRASANJA_STANJE = "safeer-lina-agent-vprasanja-stanje-v1"
    const val PREDPONA_VPRASANJE = "safeer-lina-agent-vprasanje-v1"
    const val PREDPONA_SLIKE_VPRASANJA = "safeer-lina-agent-vprasanje-slika-v1"

    /** Vprasanja nalog na racunalniku (kanal-claude.ts nizStanjaVprasanj): branje. */
    fun nizStanjaVprasanj(posiljatelj: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni)) return null
        return "$PREDPONA_VPRASANJA_STANJE\n$posiljatelj\n$cas\n$enkratni"
    }

    /** Odgovor na vprasanje (kanal-claude.ts nizOdgovoraVprasanja): podpis veze id, odlocitev in zgostitev prikazanega. */
    fun nizOdgovoraVprasanja(posiljatelj: String, id: String, dovoli: Boolean, zgostitev: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || !AgentiLine.ID.matches(id) || !ZGOSTITEV.matches(zgostitev)) return null
        return "$PREDPONA_VPRASANJE\n$posiljatelj\n$id\n${VprasanjaLine.odlocitev(dovoli)}\n$zgostitev\n$cas\n$enkratni"
    }

    /** L1b: slika okna, o kateri Lina vprasa (kanal-claude.ts nizSlikeVprasanja): branje, podpis veze id vprasanja. */
    fun nizSlikeVprasanja(posiljatelj: String, id: String, cas: Long, enkratni: String): String? {
        if (!skupno(posiljatelj, cas, enkratni) || !AgentiLine.ID.matches(id)) return null
        return "$PREDPONA_SLIKE_VPRASANJA\n$posiljatelj\n$id\n$cas\n$enkratni"
    }

    /** Besedilo brez osamljenih nadomestnih znakov; tako besedilo se zavrne, ne popravi (praviUnicode v Lini). */
    fun praviUnicode(s: String): Boolean {
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (Character.isHighSurrogate(c)) {
                if (i + 1 >= s.length || !Character.isLowSurrogate(s[i + 1])) return false
                i += 2
                continue
            }
            if (Character.isLowSurrogate(c)) return false
            i++
        }
        return true
    }
}
