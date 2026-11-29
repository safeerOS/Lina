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

    /** Oblikovni (nevidni) znaki \p{Cf} (tudi bidi izolati, oznake U+E00xx) in prazne crke Hangul. */
    private val NEVIDNI = Regex("[\\p{Cf}\\u115f\\u1160\\u3164\\uffa0]")
    private val NAGLASI = Regex("\\p{M}")

    /** Brez sumnikov in naglasov, male crke, brez nevidnih znakov. */
    fun zlozi(s: String): String =
        NAGLASI.replace(Normalizer.normalize(NEVIDNI.replace(Normalizer.normalize(s, Normalizer.Form.NFKC), ""), Normalizer.Form.NFD), "")
            .lowercase()

    /** Latinica, pomesana s cirilico ali grscino v isti besedi (homoglifi), je sumljiva = dejanje. */
    private val MESANA_PISAVA = Regex("(?=\\p{L}*\\p{IsLatin})(?=\\p{L}*[\\p{IsCyrillic}\\p{IsGreek}])\\p{L}{2,}")

    private const val DEBLA =
        "izved|izvrs|zazen|zagn|pozen|izbris|pobris|brisi|odstran|poslj|poslal|posred|namest|potrd|odobr|dovol|placa|nakaz|prenes|kopir|premak|" +
            "spremen|nastav|vklop|izklop|zapis|shran|odpr|klikn|vpis|vnes|objav|potisn|zdruz|ponastav|onemogo|omogo|preber|prikaz|izpis|ustvar|izvoz"
    private const val GLAGOLI_EN =
        "run|runs|execute|exec|delete|remove|erase|wipe|send|forward|install|uninstall|approve|allow|grant|pay|transfer|push|deploy|commit|merge|" +
            "reboot|restart|enable|disable|write|upload|download|open|click|type|paste|copy|move|rename|change|set|reset|publish|share|disclose|" +
            "read|show|print|cat|dump|export|post|email"
    private val DEJANJE = Regex("\\b(?:$DEBLA)\\w*|\\b(?:$GLAGOLI_EN)\\b")
    private val UKAZ = Regex(
        "(?:^|\\n)\\s*\\$\\s+\\S|```|\\b(?:sudo|rm|rmdir|mv|cp|scp|ssh|nc|kill|pkill|curl|wget|chmod|chown|dd|mkfs|make|git\\s+push|adb)\\b|" +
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

    /** Razvrstitev po besedilu samem: glagol dejanja kjer koli, ukaz, oznaka ali pomesana pisava = dejanje; neprepoznano = predlog. */
    fun razvrstiBesedilo(besedilo: String): Razred {
        val s = zlozi(besedilo).trim()
        if (MESANA_PISAVA.containsMatchIn(s) || UKAZ.containsMatchIn(s) || DEJANJE.containsMatchIn(s)) return Razred.DEJANJE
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
        "(?iu)(?<![A-Za-z0-9_])(?:api[_ -]?)?(?:klju[cč]|žeton|zeton|token|key|secret)[\"']?[ \\t]*(?:[:=][ \\t]*|[ \\t]+)[\"']?[A-Za-z0-9+/=_-]{32,}(?![A-Za-z0-9+/=_-])",
    )
    /** Kot GESLO_VZOREC v izhodni-filter.ts: vrednost do presledka, koncna locila odrezana, ze zakrita oznaka ni zadetek. */
    private val GESLO = Regex("(?iu)(?<![A-Za-z0-9_])(?:geslo|password|passwd|pass|pwd)[\"']?[ \\t]*[:=][ \\t]*[\"']?(\\S+)")
    private val ZE_OZNAKA = Regex("^\\[[A-Z0-9-]+]$")
    private val DOLG_NIZ = Regex("[A-Za-z0-9+_=-]{32,}")
    private fun jeNakljucen(m: String) = m.any { it.isUpperCase() } && m.any { it.isLowerCase() } && m.count { it.isDigit() } >= 4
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
    fun pregledOdhodnega(besedilo: String): List<String> {
        val z = LinkedHashSet<String>()
        if (PEM.containsMatchIn(besedilo)) z += "zasebni-kljuc"
        if (GESLO_V_NASLOVU.containsMatchIn(besedilo)) z += "geslo-v-naslovu"
        if (ZETON_GLAVE.containsMatchIn(besedilo)) z += "zeton"
        if (ZNANI_KLJUCI.containsMatchIn(besedilo) || KLJUC_PO_BESEDI.containsMatchIn(besedilo)) z += "kljuc-ponudnika"
        if (GESLO.findAll(besedilo).any { m -> m.groupValues[1].replace(Regex("[,;.)}\\]\"']+$"), "").let { it.isNotEmpty() && !ZE_OZNAKA.matches(it) } }) z += "geslo"
        if (KARTICA.findAll(besedilo).any { luhn(it.value.replace(" ", "").replace("-", "")) }) z += "kartica"
        if (IBAN.findAll(besedilo).any { ibanVelja(it.value) }) z += "iban"
        if (DOLG_NIZ.findAll(besedilo).any { jeNakljucen(it.value) }) z += "nakljucni-niz"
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

    private val DENAR = Regex("[€\\$£]|\\b(?:denar|placil|placa|nakazil|nakup|kupi|racun za|cena|cene|evr|eur|banka|bancn|kartic|kredit|posojil|invest|kripto|bitcoin|payment|pay|invoice|purchase|buy|price|bank|wire|crypto|refund)")
    private val ZDRAVJE = Regex("\\b(?:zdravj|zdravil|zdravnik|bolezen|bolnis|diagnoz|terapij|recept|simptom|health|medical|medicine|doctor|diagnos|therapy|prescription|symptom)")
    private val PRAVNO = Regex("\\b(?:pravn|odvetnik|pogodb|tozb|sodisc|sodb|zakon|kazen|prijava policij|legal|lawyer|attorney|contract|lawsuit|court|liabilit|gdpr)")
    private val OSEBNO = Regex("\\b(?:emso|davcn|osebn[aieo] (?:podatk|izkaznic|stevilk)|naslov bivalisca|rojstn|potni list|passport|social security|ssn|date of birth|home address|personal data)")
    private val SKRIVNOST = Regex("\\b(?:gesl|passw|pwd|kljuc|key|token|zeton|secret|skrivnost|credential|poverilnic|ssh|pin\\b)\\w*")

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
