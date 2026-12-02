package si.safeer.lina.samostojna

/**
 * Napredni nacini Android asistentke 0.2.22 (cista lastna koda Safeer):
 * 1) Vec-stopenjska n8n avtomatizacija v enem koraku (sprožilec -> pogoj IF -> obdelava -> akcija + veja za napake, vedno active: false do potrditve).
 * 2) Globoko raziskovanje (Deep Research): prednost primarnih virov, navzkrizno preverjanje, stroga locitev dejstev od sklepov.
 * 3) Napredna vizualizacija in mikro-interakcije pri frontend nacrtovanju (6 stanj, casovnice 150-250 ms, dostopnost WCAG AA).
 * Strogo samo za asistentko (nikoli dostopno tajnici / telefonskim klicem).
 */
object NapredniNacini {
    private val N8N_RE = Regex("""\b(n8n|avtomatizacij\p{L}*|workflow|delovni\s+tok|webhook\s+tok|spro[zž]ilec)\b""", RegexOption.IGNORE_CASE)
    private val DEEP_RESEARCH_RE = Regex(
        """\b(globok\p{L}*\s+razi[sš][cč]\p{L}*|globok\p{L}*\s+razisk\p{L}*|deep\s+research|primarn\p{L}*\s+vir\p{L}*|preveri\s+vir\p{L}*|neizpodbitn\p{L}*\s+dejstv\p{L}*|primerjaln\p{L}*\s+analiz\p{L}*|fact-?check|primary\s+sources?)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val UI_VIZ_RE = Regex(
        """\b(mikro-?interakcij\p{L}*|micro-?interactions?|frontend\s+na[cč]rt\p{L}*|vizualizacij\p{L}*\s+vmesnik\p{L}*|dizajn\s+zaslon\p{L}*|ui/ux|ux/ui|uporabni[sš]k\p{L}*\s+izku[sš]nj\p{L}*|animacij\p{L}*\s+vmesnik\p{L}*)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val CEVOVOD_RE = Regex(
        """\b(cevovod\s+izdaj\p{L}*|release\s+pipeline|coderabbit|github\s*(?:ci|actions)|namestitven\p{L}*\s+paket|zgradi\s+(?:paket|apk|deb)|objavi\s+(?:izdaj\p{L}*|na\s+github)|daj\s+(?:v\s+ci|na\s+github))\b""",
        RegexOption.IGNORE_CASE,
    )

    fun jeN8n(besedilo: String): Boolean = N8N_RE.containsMatchIn(besedilo)
    fun jeGlobokoRaziskovanje(besedilo: String): Boolean = DEEP_RESEARCH_RE.containsMatchIn(besedilo)
    fun jeUiVizualizacija(besedilo: String): Boolean = UI_VIZ_RE.containsMatchIn(besedilo)
    fun jeCevovodIzdaje(besedilo: String): Boolean = CEVOVOD_RE.containsMatchIn(besedilo)

    fun zgradiKontekst(besedilo: String, en: Boolean = false): String {
        val deli = mutableListOf<String>()
        if (jeN8n(besedilo)) {
            deli.add(
                if (en) "Multi-step n8n automation mode: design the complete workflow in ONE clear step (Trigger -> IF/Filter -> Transform -> Action + Error branch). List every node, connection, and credential. Keep new workflows inactive until explicit owner confirmation."
                else "Nacin vec-stopenjske n8n avtomatizacije: v ENEM preglednem koraku pripravi celoten tok (Sprozilec -> Pogoj/IF -> Obdelava -> Akcija + veja za napake). Jasno navedi vozlisca, povezave in poverilnice. Nov tok ostane neaktiven do izrecne potrditve lastnika.",
            )
        }
        if (jeGlobokoRaziskovanje(besedilo)) {
            deli.add(
                if (en) "Deep Research mode (primary sources first): 1) Break down into sub-questions; 2) Prioritize primary sources (official docs, specs, code, papers); 3) Clearly separate 'Verified facts (source + date)' from 'Inferences / uncertainties'. Never invent sources or numbers."
                else "Nacin globokega raziskovanja (primarni viri): 1) Razcleni vprasanje na podvprasanja; 2) Daj prednost primarnim virom (uradna dokumentacija, specifikacije, koda, objave); 3) Strogo loci 'Preverjena dejstva (vir + datum)' od 'Sklepi in negotovosti'. Nikoli ne izmisljaj virov ali stevilk.",
            )
        }
        if (jeUiVizualizacija(besedilo)) {
            deli.add(
                if (en) "Advanced UI & micro-interactions mode: specify all 6 states (default, hover, focus, active, loading, empty/error), transition timings (150-250 ms ease-out, prefers-reduced-motion), touch targets (>= 44x44 dp), WCAG AA contrast (>= 4.5:1), and visual hierarchy."
                else "Nacin napredne vizualizacije in mikro-interakcij: doloci vseh 6 stanj (privzeto, hover, fokus, aktivno, nalaganje, prazno/napaka), casovnice prehodov (150-250 ms ease-out, prefers-reduced-motion), tarce za dotik (>= 44x44 dp), kontrast WCAG AA (>= 4,5:1) in jasno hierarhijo.",
            )
        }
        if (jeCevovodIzdaje(besedilo)) {
            deli.add(
                if (en) "1-question release pipeline (Lina 0.2.23): the owner's computer supports a unified release pipeline (CodeRabbit review -> tests & git push -> GitHub Actions CI -> package build -> non-destructive install). Forward the request to the computer via [[racunalnik: ...]] without requiring Claude Code; once Lina asks ONE confirmation question, the owner can reply 'yes'/'da' on EITHER the phone or the computer."
                else "1-klik cevovod izdaje (Lina 0.2.23): racunalnik lastnika podpira enoten cevovod (CodeRabbit pregled -> testi in git push -> GitHub Actions CI -> gradnja paketa -> namestitev brez brisanja podatkov). Zahtevo posreduj racunalniku prek [[racunalnik: ...]] brez zahteve po Claude Code; na ENO potrditveno vprasanje lahko lastnik odgovori z »da« na telefonu ALI na racunalniku.",
            )
        }
        return if (deli.isEmpty()) "" else "\n\n" + deli.joinToString("\n\n")
    }
}
