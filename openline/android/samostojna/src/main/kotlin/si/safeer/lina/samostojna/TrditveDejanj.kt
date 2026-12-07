package si.safeer.lina.samostojna

import java.text.Normalizer

/**
 * Naloga 73 (= racunalnik naloga 69, trditve-dejanj.ts): Lina nikoli ne trdi dejanja, ki ga ni izvedla. Na telefonu dejanje
 * (opomnik, dogodek, zapisek, budilka, ne moti, svetlost) izvede samo aplikacija iz vrstice [[...]] in potrditev napise sama
 * (besedilo modela se takrat ne pokaze). Ce odgovor NIMA razclenjene vrstice dejanja, je trditev modela o opravljenem zapisu,
 * nastavitvi ali posiljanju neizvedena - koda jo oznaci (Asistent), ne model.
 * shortcut: vzorci kot na racunalniku (SL in EN, prva oseba, glagol dejanja s predmetom v blizini) + budilka/zapisek telefona;
 * nova oblika ostane neoznacena; za vse jezike bi bil potreben klasifikator.
 */
object TrditveDejanj {
    // enako kot guards.ts fold na racunalniku: NFD, brez naglasov, male crke (č -> c)
    private fun fold(s: String): String =
        Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()
    /** Samo znane vrstice dejanj in orodij (slepi pregled 73 (2): trditev v »[[...]]« sama ni vrstica dejanja in se preveri). */
    private val VRSTICA_DEJANJA = Regex("(?m)^[ \\t]*\\[\\[(opomnik|dogodek|zapisek|budilka|nemoti|svetlost|iskanje|beri|koledar|racunalnik):[^\\n]*]][ \\t]*$")
    /** Zanikanje tik pred glagolom (»nisem nastavila opomnika«, »I have not set«) ni trditev. */
    private val ZANIKANJE_PRED = Regex("\\b(nisem|ni|ne|se ni|not|never)\\s+((ga|jo|ju|jih|to|vam|ti|se|si|se|ze)\\s+)?$")
    private val ZANIKANJE_V = Regex("\\b(not|never)\\b|n't\\b")

    /** Glagol opravljenega dejanja (prva oseba, SL zenski spol; EN have + deleznik). */
    private val GLAGOL = Regex(
        "\\b(?:(?:sem\\s+(?:ze\\s+)?(?:ga|jo|ju|jih|to|vam|ti)?\\s*)?(?:zapisala|dodala|nastavila|poslala|shranila|zabelezila|vpisala|razporedila)(?:\\s+sem)?" +
            "|zabelezeno|zapisano|dodano|poslano|nastavljen[oa]?|i(?:'ve|\\s+have)\\s+(?:\\w+\\s+)?(?:noted|added|set|scheduled|sent|saved|booked|put))\\b",
    )
    /** Predmet dejanja, ki ga izvede samo aplikacija (racunalnik + budilka, zapisek, alarm na telefonu). */
    private val PREDMET = Regex(
        "\\b(opomni\\w*|dogod\\w*|sestan\\w*|koledar\\w*|sporocil\\w*|e-?post\\w*|mail\\w*|sms|termin\\w*|budilk\\w*|zapisk\\w*|zapisek|alarm\\w*" +
            "|reminder\\w*|event\\w*|meeting\\w*|calendar\\w*|appointment\\w*|message\\w*|email\\w*|note[ds]?\\s+down|noted|it\\s+down|that\\s+down)\\b",
    )
    /** Obljuba opomnika ali obvestila brez vrstice [[opomnik: ...]]. */
    private val OBLJUBA = Regex(
        "\\b(opomnila|obvestila)\\s+(vas|te)\\s+bom\\b|\\b(vas|te)\\s+bom\\s+(\\S+\\s+){0,6}?(opomnila|obvestila)\\b|\\bte\\s+opomnim\\b" +
            "|\\byou will (receive|get) a reminder\\b|\\bi'?ll remind you\\b|\\breminder (is|has been) set\\b|\\balarm (is|has been) set\\b",
    )
    // EN oblike (za jezik zapisa v zgodovini; vidno opombo izbere aplikacija po jeziku vmesnika)
    private val EN = Regex("\\b(i'?ve|i have|i'?ll|you will|reminder|alarm (is|has))\\b")

    /** Besedilo modela brez znanih vrstic dejanj in orodij. */
    // po vrsticah in s trim() kot Asistent.dejanjeIzVrstic: kar ta razcleni kot dejanje, tu ne sme ostati vidno
    fun brezVrsticDejanj(besedilo: String): String =
        besedilo.lines().filterNot { val v = it.trim(); v.startsWith("[[") && v.endsWith("]]") }.joinToString("\n").replace(Regex("\\n{3,}"), "\n\n").trim()

    /** Ali besedilo modela (brez vrstic [[...]]) trdi opravljen zapis/nastavitev/posiljanje ali obljublja opomnik. */
    fun trdiDejanje(besedilo: String): Boolean {
        // en presledek (brez kvadratnega iskanja pri dolgih vrstah presledkov), najvec 8000 znakov - kot racunalnik
        val f = fold(besedilo.take(8000).replace(VRSTICA_DEJANJA, " ").replace('’', '\'').replace(Regex("\\s+"), " "))
        if (OBLJUBA.containsMatchIn(f)) return true
        for (m in GLAGOL.findAll(f)) {
            val i = m.range.first
            if (ZANIKANJE_PRED.containsMatchIn(f.substring(maxOf(0, i - 24), i)) || ZANIKANJE_V.containsMatchIn(m.value)) continue
            if (PREDMET.containsMatchIn(f.substring(maxOf(0, i - 50), minOf(f.length, m.range.last + 1 + 60)))) return true
        }
        return false
    }

    /** Zapis za zgodovino in spomin (model ga v naslednjem obratu vidi; uporabnik vidi prevod iz virov aplikacije). */
    fun zapisNeizvedenega(besedilo: String): String =
        if (EN.containsMatchIn(fold(besedilo))) "[program: the app did NOT do this in this reply - nothing was saved, set or sent]"
        else "[program: tega v tem odgovoru aplikacija NI izvedla - nič ni zapisano, nastavljeno ali poslano]"
}
