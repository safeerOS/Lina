package si.safeer.lina.samostojna

/**
 * Clen 4: Activity se ob spremembi teme ponovno ustvari in se je vrnila na Domov (izmerjeno na testnem telefonu WP28 S, 13. 12. 2026).
 * Izbrani zavihek se shrani; obnovi se samo zavihek z varnega seznama (brez Nastavitev in zavihkov z neželenimi stranskimi učinki).
 */
object ObnovaZavihka {
    private val OBNOVLJIVI = setOf("KLICI", "LINA", "ZAPISKI", "POVZETEK", "RACUNALNIK")

    /** Ime zavihka za obnovo ali null (ostane privzeti Domov). */
    fun izNiza(shranjeno: String?): String? = shranjeno?.takeIf { it in OBNOVLJIVI }
}
