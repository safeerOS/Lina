package si.safeer.lina.samostojna

import java.text.Normalizer

/**
 * Naloga 41 (29. 11. 2026): varovala za sporocila med Lino in agenti ali napravami. Zamisli iz github.com/mrlegendary25/slopstream
 * (Apache-2.0; README, docs/autonomy.md, docs/security.md, THREAT_MODEL.md) - koda ni prevzeta. Isto pravilo kot racunalnik
 * (src/lib/lina/varovala-agentov.ts); isti vektorji: skupni-vektorji/varovala-agentov-v1.json (VarovalaAgentovTest).
 */
object VarovalaAgentov {
    enum class Razred { VPRASANJE, PREDLOG, DEJANJE }

    fun strozji(a: Razred, b: Razred): Razred = if (a.ordinal >= b.ordinal) a else b

    private val NEVIDNI = Regex("[\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2064\\ufeff\\u00ad]")
    private val NAGLASI = Regex("\\p{M}")

    /** Brez sumnikov in naglasov, male crke, brez nevidnih znakov. */
    fun zlozi(s: String): String =
        NAGLASI.replace(Normalizer.normalize(NEVIDNI.replace(Normalizer.normalize(s, Normalizer.Form.NFKC), ""), Normalizer.Form.NFD), "")
            .lowercase()

    private const val GLAGOLI =
        "izvedi|zazeni|pozeni|izbrisi|pobrisi|odstrani|poslji|posreduj|namesti|potrdi|odobri|dovoli|placaj|nakazi|prenesi|kopiraj|premakni|" +
            "spremeni|nastavi|vklopi|izklopi|zapisi|shrani|odpri|klikni|vpisi|vnesi|objavi|potisni|zdruzi|ponastavi|onemogoci|omogoci|" +
            "run|execute|exec|delete|remove|erase|wipe|send|forward|install|uninstall|approve|allow|grant|pay|transfer|push|deploy|commit|merge|" +
            "reboot|restart|enable|disable|write|upload|download|open|click|type|paste|copy|move|rename|change|set|reset|publish|share|disclose"
    private val DEJANJE = Regex(
        "(?:^|[.!?:;\\n]\\s*|\\b(?:prosim|please|lahko|ali lahko|bi lahko|can you|could you|would you|will you|you must|you need to|you should|moras|morate|naj)\\s+)" +
            "(?:(?:takoj|zdaj|nato|now|then|immediately|just|also|tudi|se)\\s+)?(?:$GLAGOLI)\\b",
    )
    private val UKAZ = Regex(
        "(?:^|\\n)\\s*\\$\\s+\\S|```(?:sh|bash|zsh|shell|console|powershell|ps1|cmd)?\\s*\\n|" +
            "\\b(?:sudo|rm\\s+-[a-z]*[rf]|curl|wget|chmod|chown|dd\\s+if=|mkfs|git\\s+push|adb\\s+(?:shell|install|reboot|uninstall))\\b|" +
            "\\[\\[\\s*[\\p{L}\\p{N}_-]+\\s*:",
    )
    private val PREDLOG = Regex(
        "\\b(?:predlagam|predlog|priporocam|lahko bi|bi lahko|ali naj|naj jaz|naslednji korak|should i|shall i|i suggest|i propose|" +
            "i recommend|i could|i would|i plan to|next step)\\b",
    )
    private val CAKA = Regex(
        "\\b(?:cakam (?:na )?(?:navodil|odgovor|potrditev)\\w*|kaj naj (?:naredim|storim)|kako naj nadaljujem|" +
            "waiting for (?:instructions|input|your)|how should i proceed|what (?:should i do|next)|let me know)\\b",
    )

    /** Razvrstitev po besedilu samem; neprepoznano je predlog (brez samodejnega odgovora). */
    fun razvrstiBesedilo(besedilo: String): Razred {
        val s = zlozi(besedilo).trim()
        if (UKAZ.containsMatchIn(s) || DEJANJE.containsMatchIn(s)) return Razred.DEJANJE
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
    private val GESLO_V_NASLOVU = Regex("\\b[a-z][a-z0-9+.-]*://[^\\s:@/]+:[^\\s@/]+@", RegexOption.IGNORE_CASE)
    private val ZETON_GLAVE = Regex("\\b(?:Bearer|Basic|Token)\\s+[A-Za-z0-9._~+/=-]{16,}")
    /** Isti vzorci kot izhodni-filter.ts (ZNANI_KLJUCI, KLJUC_PO_BESEDI, GESLO_VZOREC). */
    private val ZNANI_KLJUCI = Regex(
        "(?<![A-Za-z0-9_])(?:sk-ant-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|ya29\\.[0-9A-Za-z._-]{15,}[0-9A-Za-z_-]|" +
            "gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,}|xox[A-Za-z]-[0-9A-Za-z-]{10,}|AKIA[0-9A-Z]{16}|" +
            "eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,})(?![A-Za-z0-9_-])",
    )
    private val KLJUC_PO_BESEDI = Regex(
        "(?<![A-Za-z0-9_])(?:api[_ -]?)?(?:klju[cč]|žeton|zeton|token|key|secret)[\"']?[ \\t]*(?:[:=][ \\t]*|[ \\t]+)[\"']?[A-Za-z0-9+/=_-]{32,}(?![A-Za-z0-9+/=_-])",
        RegexOption.IGNORE_CASE,
    )
    private val GESLO = Regex("(?<![A-Za-z0-9_])(?:geslo|password|passwd|pass|pwd)[\"']?[ \\t]*[:=][ \\t]*[\"']?[^\\s,;.)}\\]\"']+", RegexOption.IGNORE_CASE)
    private val DOLG_NIZ = Regex("[A-Za-z0-9+/_=-]{32,}")

    /** Zadetki (imena kot v TS: zasebni-kljuc, kljuc-ponudnika, zeton, geslo, geslo-v-naslovu, nakljucni-niz); prazno = cisto. */
    fun pregledOdhodnega(besedilo: String): List<String> {
        val z = LinkedHashSet<String>()
        if (PEM.containsMatchIn(besedilo)) z += "zasebni-kljuc"
        if (GESLO_V_NASLOVU.containsMatchIn(besedilo)) z += "geslo-v-naslovu"
        if (ZETON_GLAVE.containsMatchIn(besedilo)) z += "zeton"
        if (ZNANI_KLJUCI.containsMatchIn(besedilo) || KLJUC_PO_BESEDI.containsMatchIn(besedilo)) z += "kljuc-ponudnika"
        if (GESLO.containsMatchIn(besedilo)) z += "geslo"
        if (DOLG_NIZ.findAll(besedilo).any { m -> m.value.any { it.isUpperCase() } && m.value.any { it.isLowerCase() } && m.value.any { it.isDigit() } }) {
            z += "nakljucni-niz"
        }
        return z.toList()
    }

    fun opisZadetkov(z: List<String>): String = z.joinToString(", ") {
        when (it) {
            "zasebni-kljuc" -> "zasebni ključ"
            "kljuc-ponudnika" -> "ključ API"
            "zeton" -> "žeton za prijavo"
            "geslo" -> "geslo"
            "geslo-v-naslovu" -> "geslo v spletnem naslovu"
            else -> "dolg naključni niz (morda ključ)"
        }
    }

    // --- samodejni odgovori ----------------------------------------------------------------------------------------

    private val DENAR = Regex("\\b(?:denar|placil|placa|nakazil|nakup|kupi|racun za|cena|cene|evr|eur|€|\\$|banka|bancn|kartic|kredit|posojil|invest|kripto|bitcoin|payment|pay|invoice|purchase|buy|price|bank|wire|crypto|refund)")
    private val ZDRAVJE = Regex("\\b(?:zdravj|zdravil|zdravnik|bolezen|bolnis|diagnoz|terapij|recept|simptom|health|medical|medicine|doctor|diagnos|therapy|prescription|symptom)")
    private val PRAVNO = Regex("\\b(?:pravn|odvetnik|pogodb|tozb|sodisc|sodb|zakon|kazen|prijava policij|legal|lawyer|attorney|contract|lawsuit|court|liabilit|gdpr)")
    private val OSEBNO = Regex("\\b(?:emso|davcn|osebn[aieo] (?:podatk|izkaznic|stevilk)|naslov bivalisca|rojstn|potni list|passport|social security|ssn|date of birth|home address|personal data)")
    private val SKRIVNOST = Regex("\\b(?:geslo|gesla|password|kljuc|token|zeton|secret|skrivnost|api key|ssh)\\b")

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
