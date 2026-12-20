package si.safeer.lina.podpis

/**
 * Vir odgovora v tekoco nalogo (POST /nadaljuj v2; kanal-claude.ts VIRI_NADALJEVANJA). Lastnik 20. 12. 2026: »Uporabnikov glas je
 * navodilo le v kar uporabnik ni prepričan ali ni razumljivo je nepreverjen podatek« in »Ce v kaj uporabnik ni prepričan ali vprasa
 * lino za nasvet v tem primeru odgovarjajo mozgani glede na znanje ce pa ne vedo uporabijo svetovni splet«.
 * GLAS in TIPKANO sta lastnikovo navodilo; SAMODEJNO (Lina sama) in NEJASNO ostaneta podatek - nikoli ne podpisi samodejnega kot lastnika.
 */
object VirOdgovora {
    const val GLAS = "glas"
    const val TIPKANO = "tipkano"
    const val SAMODEJNO = "samodejno"
    const val NEJASNO = "nejasno"
    val VSI = setOf(GLAS, TIPKANO, SAMODEJNO, NEJASNO)

    // negotovost ali prosnja za nasvet; »?« na koncu je vprasanje, ne navodilo. Meje besed z lookaround: Android (ICU) ne pozna (?U),
    // \b na JVM pa c/s/z s strešico ne steje za crko (pregled 20. 12. 2026: (?U) bi sesul vsak odgovor v nalogo).
    private const val ZNAK = "[\\p{L}\\p{N}]"
    private val NEGOTOVO = Regex(
        "(?<!$ZNAK)(mogo[cč]e|morda|ne vem|nisem (?:prepri[cč]an|prepri[cč]ana|siguren|sigurna|ziher)|ali (?:bi|naj)|a bi|kaj (?:misli[sš]|predlaga[sš]|svetuje[sš])|" +
            "svetuj|predlagaj|ne razumem|maybe|not sure|i don'?t know|should i|what do you think)(?!$ZNAK)",
        RegexOption.IGNORE_CASE,
    )

    /**
     * Izgovorjen odgovor: GLAS, razen ce je negotov, vprasanje, prekratek za razumevanje ali odgovor na vprasanje racunalnika,
     * ki ga lastnik ni slisal v celoti ([slisano] = false) - takrat NEJASNO (podatek).
     */
    fun zaGlas(prepis: String, slisano: Boolean = true): String {
        val t = prepis.trim()
        if (!slisano || t.length < 2 || t.endsWith("?") || NEGOTOVO.containsMatchIn(t)) return NEJASNO
        return GLAS
    }

    /**
     * Vir odgovora s telefona v tekoco nalogo (pregled 20. 12. 2026, krog 3-4): gumb Poslji = TIPKANO; glas med cakajocim vprasanjem
     * racunalnika = NEJASNO (podatek, dokler ni dokazano, da ga je lastnik slisal celo); glas brez vprasanja (usmerjanje) = [zaGlas].
     */
    fun zaOdgovor(pritisnjeno: Boolean, cakaVprasanje: Boolean, besedilo: String): String = when {
        pritisnjeno -> TIPKANO
        cakaVprasanje -> NEJASNO
        else -> zaGlas(besedilo)
    }

    /** Vir, ki se podpise v v2: samo lastnikov (glas, tipkano); samodejno in nejasno gresta kot v1 brez vira (podatek). */
    fun zaPodpis(vir: String): String? = vir.takeIf(::jeLastnikov)

    /** Starejsa Lina pozna samo v1: ob 403 na podpisan v2 en ponovni poskus kot v1 (varna smer: postane podatek). */
    fun ponoviKotV1(podpisaniVir: String?, odgovor: OdgovorLine): Boolean =
        podpisaniVir != null && odgovor is OdgovorLine.Napaka && odgovor.status == 403

    /**
     * Odgovor v tekoco nalogo, ki obstaja: ce ga [poslji] sinhrono ne sprejme (posiljanje ze tece, neveljavno besedilo), gre izrek
     * v polje ([neuspeh](true)), nikoli kot nova naloga v vrsto (pregled 20. 12. 2026). Vedno true: klicatelj ne ravna »kot prej«.
     */
    fun vTekocoNalogo(poslji: ((Boolean) -> Unit) -> Boolean, neuspeh: (Boolean) -> Unit): Boolean {
        if (!poslji(neuspeh)) neuspeh(true)
        return true
    }

    /**
     * Racunalnik odgovora ni sprejel: true = besedilo nazaj v polje (lastnik odloci), false = sme v vrsto kot nova naloga.
     * Nejasen izrek in neznan izid (zahteva oddana, odgovor izgubljen - morda ze dostavljeno) nikoli ne postaneta nova naloga.
     */
    fun vPoljeObNeuspehu(vir: String, odgovor: OdgovorLine): Boolean = vir == NEJASNO || IzidOddaje.jeNeznan(odgovor)

    /** Lastnikovo navodilo; samo ta vira se podpiseta z v2 (podatek ostane v1, ki ga razume tudi starejsa Lina na racunalniku). */
    fun jeLastnikov(vir: String): Boolean = vir == GLAS || vir == TIPKANO
}
