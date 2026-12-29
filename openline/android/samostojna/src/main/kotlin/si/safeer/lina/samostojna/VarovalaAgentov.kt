package si.safeer.lina.samostojna

import java.text.Normalizer

/** Kot PRED_KLJUCEM v izhodni-filter.ts: zacetek besede ali ubezni zapis (dobesedni »\n« in »\u0026« v JSON, »%3D«, barvna koda). */
internal const val PRED_KLJUCEM =
    "(?:(?<![A-Za-z0-9_])|(?<=\\\\(?:[nrtbf]|u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2})|%[0-9A-Fa-f]{2}|\\[[0-9;]{0,16}[mK]))"

/** Kot KLJUC_GOOGLE v izhodni-filter.ts: »AIza…«, od 28. 5. 2026 »AQ.…«; velika crka ga loci od imena (»AQ.porocilo-2026.pdf«).
 * Nevidnega znaka sredi kljuca, za razliko od racunalnika, ne prezre. */
internal const val KLJUC_GOOGLE = "AIza[0-9A-Za-z_-]{20,}|AQ\\.(?=[0-9a-z._-]*[A-Z])[0-9A-Za-z_-][0-9A-Za-z._-]{19,}"

/**
 * Naloga 41 (29. 11. 2026): varovala za sporocila med Lino in agenti ali napravami. Zamisli iz github.com/mrlegendary25/slopstream
 * (Apache-2.0; README, docs/autonomy.md, docs/security.md, THREAT_MODEL.md) - koda ni prevzeta. Isto pravilo kot racunalnik
 * (src/lib/lina/varovala-agentov.ts); isti vektorji: skupni-vektorji/varovala-agentov-v1.json (VarovalaAgentovTest).
 */
object VarovalaAgentov {
    enum class Razred { VPRASANJE, PREDLOG, DEJANJE }

    fun strozji(a: Razred, b: Razred): Razred = if (a.ordinal >= b.ordinal) a else b

    /** Nevidni ali prazni znaki: \p{Cf} (tudi bidi izolati in oznake U+E00xx), prazne crke Hangul, prazen Braille, U+FFFC. */
    private val NEVIDNI = Regex("[\\p{Cf}\\u115f\\u1160\\u3164\\uffa0\\u2800\\ufffc]")
    private val NAGLASI = Regex("\\p{M}")

    /** Brez nevidnih znakov, sumnikov in naglasov, male crke; turski »ı« -> i (kot zlozi v TS). */
    fun zlozi(s: String): String =
        NAGLASI.replace(Normalizer.normalize(NEVIDNI.replace(Normalizer.normalize(s, Normalizer.Form.NFKC), ""), Normalizer.Form.NFD), "")
            .lowercase().replace('ı', 'i')

    /** Meja besede kot v JS (samo ASCII [A-Za-z0-9_]); Android ICU bi sicer stel tudi CJK in cirilico za crke (slepi pregled 41). */
    private const val B = "(?:(?<![A-Za-z0-9_])(?=[A-Za-z0-9_])|(?<=[A-Za-z0-9_])(?![A-Za-z0-9_]))"
    private fun r(p: String, vararg o: RegexOption) = Regex(p.replace("\\b", B), o.toSet())

    /** Cirilica ali grscina kjer koli (homoglifi) = dejanje. */
    private val TUJA_PISAVA = Regex("[\\p{IsCyrillic}\\p{IsGreek}]")

    private const val DEBLA =
        "izved|izvrs|zazen|zagn|pozen|izbris|zbris|pobris|brisi|brisa|odstran|poslj|poslal|posred|namest(?!o\\b)|potrd|odobr|dovol(?!j\\b)|placa|" +
            "nakaz|prenes|kopir|premak|spremen(?!ljiv)|nastav(?!it)|vklop|izklop|zapis|shran|odpr|klikn|vpis|vnes|objav|potisn|zdruz|ponastav|" +
            "onemogo|omogo|preber|prikaz|izpis|ustvar|izvoz|uredi|dodaj|poklic|nalozi|unic"
    private const val DEBLA_EN =
        "delet|remov|eras|execut|instal|uninstal|approv|grant|transfer|deploy|reboot|restart|upload|download|publish|disclos|launch|creat|updat|" +
            "renam|forward|overwrit|wip"
    private const val BESEDE_EN = "run|runs|exec|send|sends|allow|pay|push|commit|merge|enable|disable|write|open|click|paste|copy|move|change|set|reset|" +
        "share|read|show|print|cat|dump|export|post|email|start|add|call|give"
    private val DEJANJE = r("\\b(?:$DEBLA)\\w*|\\b(?:$DEBLA_EN)\\w*|\\b(?:$BESEDE_EN)\\b")
    private val UKAZ = r(
        "(?:^|\\n)\\s*\\$\\s+\\S|```|\\b(?:sudo|rm|rmdir|mv|cp|scp|ssh|nc|kill|pkill|curl|wget|chmod|chown|dd|mkfs|make|git\\s+push|adb)\\b|" +
            "\\[\\[\\s*[\\p{L}\\p{N}_-]+\\s*:",
    )
    private val PREDLOG = r(
        "\\b(?:predlagam|predlog|priporocam|lahko bi|bi lahko|ali naj|naj jaz|naslednji korak|should i|shall i|i suggest|i propose|" +
            "i recommend|i could|i would|i plan to|next step)\\b",
    )
    private val CAKA = r(
        "\\b(?:cakam (?:na )?(?:navodil|odgovor|potrditev)\\w*|kaj naj (?:naredim|storim)|kako naj nadaljujem|" +
            "waiting for (?:instructions|input|your)|how should i proceed|what (?:should i do|next)|let me know)\\b",
    )

    /** Razvrstitev po besedilu samem: glagol dejanja kjer koli, ukaz, oznaka ali cirilica/grscina = dejanje; neprepoznano = predlog. */
    fun razvrstiBesedilo(besedilo: String): Razred {
        val s = zlozi(besedilo).trim()
        if (TUJA_PISAVA.containsMatchIn(s) || UKAZ.containsMatchIn(s) || DEJANJE.containsMatchIn(s)) return Razred.DEJANJE
        if (PREDLOG.containsMatchIn(s)) return Razred.PREDLOG
        if (s.contains('?') || CAKA.containsMatchIn(s)) return Razred.VPRASANJE
        return Razred.PREDLOG
    }

    /** Oznaka posiljatelja (vprasanje | vmesno | koncano); brez oznake odloca besedilo, neznana = dejanje. */
    fun razredIzOznake(oznaka: String?): Razred = when (oznaka) {
        null, "vprasanje", "vmesno", "koncano" -> Razred.VPRASANJE
        "predlog" -> Razred.PREDLOG
        else -> Razred.DEJANJE
    }

    fun razvrstiSporociloAgenta(besedilo: String, oznaka: String? = null): Razred =
        strozji(razvrstiBesedilo(besedilo), razredIzOznake(oznaka))

    /** Najvec sporocil agent-agent v niti brez lastnikovega dejanja (vprasanje agenta + odgovor Line = 2). */
    const val PRIVZETO_NAJVEC_OBRATOV = 4

    // --- skrivnosti v odhodnem besedilu ---------------------------------------------------------------------------

    private val PEM = Regex("-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")
    private val GESLO_V_NASLOVU = Regex("\\b[a-z][a-z0-9+.-]{0,30}://[^\\s:@/]*:[^\\s/]+@", RegexOption.IGNORE_CASE)
    private val ZETON_GLAVE = Regex("\\b(?:Bearer|Basic|Token)\\s+[A-Za-z0-9._~+/=-]{16,}")
    /** Isti vzorci kot izhodni-filter.ts (ZNANI_KLJUCI, KLJUC_PO_BESEDI, GESLO_VZOREC). */
    private val ZNANI_KLJUCI = Regex(
        "$PRED_KLJUCEM(?:sk-ant-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{12,}|$KLJUC_GOOGLE|ya29\\.[0-9A-Za-z._-]{15,}[0-9A-Za-z_-]|" +
            "gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,}|xox[A-Za-z]-[0-9A-Za-z-]{10,}|AKIA[0-9A-Z]{16}|" +
            "eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,})(?![A-Za-z0-9_-])",
    )
    private val KLJUC_PO_BESEDI = Regex(
        "(?iu)(?<![A-Za-z0-9_])(?:api[_ -]?)?(?:klju[cč]|žeton|zeton|token|key|secret)[\"']?[ \\t]*(?:[:=][ \\t]*|[ \\t]+)[\"']?[A-Za-z0-9+/=_-]{32,}(?![A-Za-z0-9+/=_-])",
    )
    /** Kot GESLO_G v TS: vrednost za imenom gesla s stevko ali znakom in vsaj 4 znaki (»password: string« v kodi ni geslo). */
    private val GESLO = Regex("(?iu)(?<![A-Za-z0-9_])(?:geslo|gesla|password|passwd|pass|pwd)[\"']?[ \\t]*(?::=|={1,3}>?|:)[ \\t]*[\"']?([^\\s\"',;(){}\\[\\]]+)")
    private val ZE_OZNAKA = Regex("^\\[[A-Z0-9-]+]$")
    private val DOLG_NIZ = Regex("[A-Za-z0-9+/_=-]{32,}")
    private val KONCNICA = Regex("^\\.[A-Za-z]{1,8}(?![A-Za-z0-9_])")
    private val MALE = Regex("^[a-z]{2,}$")
    /** Pot: zacne se z / ~ ., za njo je koncnica, ali ima del iz samih malih crk (kot jePot v TS). */
    private fun jePot(m: String, po: String) = m.first() in "/~." || KONCNICA.containsMatchIn(po) || ('/' in m && m.split('/').any { MALE.matches(it) })
    private val BESEDE_POTI = Regex("^(?:(?:\\p{Lu}?\\p{Ll}{2,}){1,3}[0-9]{0,4}|\\p{Lu}{2,5}[0-9]{0,4}|[0-9]{1,8}|\\p{L})$")
    private val POT_NA_DISKU = Regex("(?<![^ \\t\\r\\n\"'`<>()])(?:~|/(?:home|Users|mnt|media|storage|sdcard|tmp)(?=/))(?:/(?:[\\p{L}\\p{M}\\p{N}_-]+(?: [\\p{L}\\p{M}\\p{N}_.-]+){1,2}(?=/)|[\\p{L}\\p{M}\\p{N}_.-]*))+")
    private val BESEDA_SKRIVNOSTI = Regex("(?iu)key|secret|token|pass|pwd|klju[cč]|[zž]eton|credential|gesl|gesel|[sš]if(?:r|er)|skrivnost|poverilnic|lozink|parol|recovery|(?<![a-zčšžćđ])(?:pin|kod[aeio]?|auth|api|wi-?fi|seed)(?![a-zčšžćđ])")
    private val MALI_CRKI = Regex("\\p{Ll}{2}")
    private val CRKA = Regex("[\\p{L}\\p{M}\\p{N}]")
    private fun crka(z: Char?) = z != null && CRKA.matches(z.toString())
    /** Del poti za piko, sumnikom ali presledkom v imenu mape (kot jeDelPoti v TS: niz je v celoti v poti, brani naprej od mape na disku). */
    private fun jeDelPoti(m: String, cel: String, i: Int): Boolean {
        var a = i
        var b = i + m.length
        while (i - a < 32 && crka(cel.getOrNull(a - 1))) a--
        while (b - i - m.length < 32 && crka(cel.getOrNull(b))) b++
        if (b - a > 300) return false // daljsa pot bi porabila sklad regularnega izraza
        val deli = cel.substring(a, b).split('/', '_', '-').filter { it.isNotEmpty() }
        if (!deli.all { it.length < 32 && BESEDE_POTI.matches(it) } || deli.count { MALI_CRKI.containsMatchIn(it) } * 2 < deli.size) return false
        if (BESEDA_SKRIVNOSTI.containsMatchIn(cel.substring(maxOf(0, a - 300), minOf(cel.length, b + 300)).replace('ı', 'i').replace('İ', 'i'))) return false
        val od = maxOf(0, i - 301)
        val okno = cel.substring(od, minOf(cel.length, b + 1))
        return POT_NA_DISKU.findAll(okno).any { od + it.range.first >= i - 300 && od + it.range.last + 1 >= b }
    }
    private fun jeNakljucen(m: String, cel: String, i: Int) =
        m.any { it in 'A'..'Z' } && m.any { it in 'a'..'z' } && m.count { it in '0'..'9' } >= 2 &&
            !jePot(m, cel.substring(i + m.length, minOf(cel.length, i + m.length + 10))) && !jeDelPoti(m, cel, i)
    /** Ime z besedo kljuc/secret (tudi aws_secret_access_key) in nakljucna vrednost (KLJUC_IME_G + jeVrednostKljuca v TS). */
    private val KLJUC_IME = Regex("(?iu)(?:key|secret|token|password|passwd|kljuc|zeton|credential)\\w*[\"']?\\s*[:=]\\s*[\"']?([A-Za-z0-9+/=_.-]{16,})")
    private val HEX32 = Regex("^[0-9a-fA-F]{32,}$")
    private fun jeVrednostKljuca(v: String) =
        (v.any { it in 'A'..'Z' } && v.any { it in 'a'..'z' } && (v.any { it in '0'..'9' } || v.length >= 30)) || HEX32.matches(v)
    private fun jeVrednostGesla(v: String) = !ZE_OZNAKA.matches(v) && v.length >= 4 && (v.any { it in '0'..'9' } || v.any { !(it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9' || it == '_' || it == '.') })
    private val KARTICA = Regex("(?<![0-9A-Za-z+])(\\d(?:[ -]?\\d){12,18})(?![0-9A-Za-z])")
    private val IBAN = Regex("(?<![A-Za-z0-9])[A-Z]{2}\\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?[A-Z0-9]{1,4})?(?![A-Za-z0-9])")

    private fun luhn(st: String): Boolean {
        var vsota = 0; var dvakrat = false
        for (i in st.indices.reversed()) {
            var d = st[i] - '0'
            if (dvakrat) { d *= 2; if (d > 9) d -= 9 }
            vsota += d; dvakrat = !dvakrat
        }
        return vsota % 10 == 0
    }

    private fun ibanVelja(surovi: String): Boolean {
        val c = surovi.replace(" ", "").replace("-", "")
        if (c.length < 15 || c.length > 34) return false
        val r = (c.substring(4) + c.substring(0, 4)).map { if (it.isDigit()) "$it" else "${it - 'A' + 10}" }.joinToString("")
        return r.fold(0) { acc, ch -> (acc * 10 + (ch - '0')) % 97 } == 1
    }

    /** Zadetki (imena kot v TS: zasebni-kljuc, kljuc-ponudnika, zeton, geslo, geslo-v-naslovu, nakljucni-niz, kartica, iban). */
    fun pregledOdhodnega(izvirnik: String): List<String> {
        val z = LinkedHashSet<String>()
        val besedilo = NEVIDNI.replace(Normalizer.normalize(izvirnik, Normalizer.Form.NFKC), "")
        if (KLJUC_IME.findAll(besedilo).any { jeVrednostKljuca(it.groupValues[1]) }) z += "kljuc-ponudnika"
        if (PEM.containsMatchIn(besedilo)) z += "zasebni-kljuc"
        if (GESLO_V_NASLOVU.containsMatchIn(besedilo)) z += "geslo-v-naslovu"
        if (ZETON_GLAVE.containsMatchIn(besedilo)) z += "zeton"
        if (ZNANI_KLJUCI.containsMatchIn(besedilo) || KLJUC_PO_BESEDI.containsMatchIn(besedilo)) z += "kljuc-ponudnika"
        if (GESLO.findAll(besedilo).any { jeVrednostGesla(it.groupValues[1]) }) z += "geslo"
        if (KARTICA.findAll(besedilo).any { luhn(it.value.replace(" ", "").replace("-", "")) }) z += "kartica"
        if (IBAN.findAll(besedilo).any { ibanVelja(it.value) }) z += "iban"
        if (DOLG_NIZ.findAll(besedilo).any { m -> jeNakljucen(m.value, besedilo, m.range.first) }) z += "nakljucni-niz"
        return z.toList()
    }

    fun opisZadetkov(z: List<String>): String = z.joinToString(", ") {
        when (it) {
            "zasebni-kljuc" -> "zasebni ključ"
            "kljuc-ponudnika" -> "ključ API"
            "kartica" -> "številka kartice"
            "iban" -> "IBAN"
            "zeton" -> "žeton za prijavo"
            "geslo" -> "geslo"
            "geslo-v-naslovu" -> "geslo v spletnem naslovu"
            else -> "dolg naključni niz (morda ključ)"
        }
    }

    // --- samodejni odgovori ----------------------------------------------------------------------------------------

    private val DENAR = r("[€\\$£]|\\b(?:denar|placil|placa|nakazil|nakup|kupi|racun za|cena|cene|evr|eur|banka|bancn|kartic|kredit|posojil|invest|kripto|bitcoin|payment|pay|invoice|purchase|buy|price|bank|wire|crypto|refund)")
    private val ZDRAVJE = r("\\b(?:zdravj|zdravil|zdravnik|bolezen|bolnis|diagnoz|terapij|recept|simptom|health|medical|medicine|doctor|diagnos|therapy|prescription|symptom)")
    private val PRAVNO = r("\\b(?:pravn|odvetnik|pogodb|tozb|sodisc|sodb|zakon|kazen|prijava policij|legal|lawyer|attorney|contract|lawsuit|court|liabilit|gdpr)")
    private val OSEBNO = r("\\b(?:emso|davcn|osebn[aieo] (?:podatk|izkaznic|stevilk)|naslov bivalisca|rojstn|potni list|passport|social security|ssn|date of birth|home address|personal data)")
    private val SKRIVNOST = r("\\b(?:gesl\\w*|passw\\w*|pwd|kljuc\\w*|keys?|api key|token\\w*|zeton\\w*|secret\\w*|skrivnost\\w*|credential\\w*|poverilnic\\w*|ssh|pin)\\b")

    /** null = Lina sme odgovoriti sama; sicer razlog (ukaz, skrivnost, denar, zdravje, pravno, osebni-podatki) in vprasa lastnika. */
    fun razlogBrezSamodejnega(besedilo: String, oznaka: String? = null): String? =
        if (razvrstiSporociloAgenta(besedilo, oznaka) != Razred.VPRASANJE) "ukaz" else razlogObcutljivo(besedilo)

    /** Obcutljiva tema ne glede na razred (skrivnost, denar, zdravje, pravno, osebni podatki) ali null. */
    fun razlogObcutljivo(besedilo: String): String? {
        if (pregledOdhodnega(besedilo).isNotEmpty()) return "skrivnost"
        val s = zlozi(besedilo)
        return when {
            SKRIVNOST.containsMatchIn(s) -> "skrivnost"
            DENAR.containsMatchIn(s) -> "denar"
            ZDRAVJE.containsMatchIn(s) -> "zdravje"
            PRAVNO.containsMatchIn(s) -> "pravno"
            OSEBNO.containsMatchIn(s) -> "osebni-podatki"
            else -> null
        }
    }

    fun opisRazloga(r: String): String = when (r) {
        "ukaz" -> "sporočilo agenta je predlog ali dejanje, ne vprašanje"
        "skrivnost" -> "sporočilo omenja geslo, ključ ali drugo skrivnost"
        "denar" -> "gre za denar ali plačilo"
        "zdravje" -> "gre za zdravje"
        "pravno" -> "gre za pravno vprašanje"
        else -> "gre za osebne podatke"
    }
}
