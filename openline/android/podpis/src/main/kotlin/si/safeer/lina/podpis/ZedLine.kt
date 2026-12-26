package si.safeer.lina.podpis

/**
 * Lina dela v urejevalniku Zed na racunalniku (samo prikaz; dovoljenja in ustavitev so v Zedu). [koraki] = zadnji koraki te naloge, najnovejsi
 * zadnji; [caka] = Zed caka na lastnikovo dovoljenje. Besedila so NEZAUPANI navedki.
 */
data class DeloZeda(val id: String, val projekt: String, val naloga: String, val koraki: List<String>, val caka: Boolean)

/** Vrstice teka »zed-<id>« (zed-delo.server.ts): »Projekt: ...«, »Naloga: ...«, »Dela: <korak>« in »Čaka: <korak>«. */
object ZedLine {
    private val TEK = Regex("^zed-(lina-[a-z0-9-]{1,60})$")
    // brez presledka: prazno besedilo pride kot »Naloga:« in ne sme pokazati prejsnje naloge
    private const val PROJEKT = "Projekt:"
    private const val NALOGA = "Naloga:"
    private const val DELA = "Dela:"
    private const val CAKA = "Čaka:"
    private const val NAJVEC_KORAKOV = 3
    private const val NAJVEC_PRIKAZA = 300

    fun jeZed(tek: String): Boolean = TEK.matches(tek)

    /** null = tek ni iz Zeda (agent, orkestrator, Linin zaslon). */
    fun delo(tek: String, vrstice: List<String>): DeloZeda? {
        val id = TEK.matchEntire(tek)?.groupValues?.get(1) ?: return null
        fun zadnja(predpona: String) = vrstice.lastOrNull { it.startsWith(predpona) }.orEmpty()
        val naloga = zadnja(NALOGA)
        // koraki od zacetka te naloge: prejsnja naloga istega pogovora ne sodi zraven, ista pa se v vrsticah ponavlja
        val koraki = vrstice.drop(vrstice.indexOfLast { it.startsWith(NALOGA) && it != naloga } + 1).dropWhile { !it.startsWith(NALOGA) }
            .filter { it.startsWith(DELA) || it.startsWith(CAKA) }
        return DeloZeda(
            id, GradnjeLine.cisto(zadnja(PROJEKT).removePrefix(PROJEKT), NAJVEC_PRIKAZA), GradnjeLine.cisto(naloga.removePrefix(NALOGA), NAJVEC_PRIKAZA),
            koraki.takeLast(NAJVEC_KORAKOV).map { GradnjeLine.cisto(it.substringAfter(":"), NAJVEC_PRIKAZA) }.filter { it.isNotEmpty() },
            caka = koraki.lastOrNull()?.startsWith(CAKA) == true,
        )
    }
}
