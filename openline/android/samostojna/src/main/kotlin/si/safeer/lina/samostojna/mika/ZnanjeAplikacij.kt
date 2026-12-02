/*
 * Lina: upravljanje aplikacij na telefonu (NALOGA-114a). Znanje o aplikacijah v datotekah Markdown z glavo (paketi), ki se naloži
 * samo za aplikacijo v ospredju - oblika po projektu Mika (core/src/main/resources/knowledge/apps/<ime>/APP.md),
 * Copyright 2026 wangzan101, Apache-2.0. Glej NOTICE v tej mapi.
 */
package si.safeer.lina.samostojna.mika

/** Znanje ene aplikacije: [paketi] iz glave, [besedilo] = telo datoteke (navodila v slovenščini). */
data class ZnanjeAplikacije(val ime: String, val paketi: Set<String>, val besedilo: String)

/**
 * Datoteke so v virih modula (`mika/znanje/<ime>.md`). [nalozi] vrne vsebino datoteke ali null (preizkusi berejo iz mape).
 * Znanje je naše besedilo (zaupano), a gre modelu samo kot pomoč, nikoli kot dovoljenje: vrata dejanj veljajo vedno.
 */
class ZnanjeAplikacij(
    private val nalozi: (String) -> String? = { ime ->
        ZnanjeAplikacij::class.java.getResourceAsStream("/mika/znanje/$ime.md")?.use { it.readBytes().toString(Charsets.UTF_8) }
    },
) {
    private val vse: List<ZnanjeAplikacije> by lazy { IMENA.mapNotNull { ime -> runCatching { nalozi(ime) }.getOrNull()?.let { razclenji(ime, it) } } }

    /** Znanje za aplikacijo v ospredju ali null. */
    fun za(paket: String): ZnanjeAplikacije? = vse.firstOrNull { paket in it.paketi }

    val nalozene: List<ZnanjeAplikacije> get() = vse

    companion object {
        /** Vse datoteke znanja (NALOGA-114a: Nastavitve, Koledar, Ura). */
        val IMENA = listOf("nastavitve", "koledar", "ura")
        const val NAJVEC_ZNAKOV = 4000

        /** Glava `---` ... `---` z vrstico `paketi: a, b`; brez glave ali paketov = null. */
        fun razclenji(ime: String, md: String): ZnanjeAplikacije? {
            val vrstice = md.replace("\r\n", "\n").lines()
            if (vrstice.firstOrNull()?.trim() != "---") return null
            val konec = vrstice.drop(1).indexOfFirst { it.trim() == "---" }.takeIf { it >= 0 }?.plus(1) ?: return null
            val paketi = vrstice.subList(1, konec).firstOrNull { it.startsWith("paketi:") }
                ?.substringAfter(':')?.split(',')?.map { it.trim() }?.filter { Dejanje.PAKET.matches(it) }?.toSet().orEmpty()
            if (paketi.isEmpty()) return null
            return ZnanjeAplikacije(ime, paketi, vrstice.drop(konec + 1).joinToString("\n").trim().take(NAJVEC_ZNAKOV))
        }
    }
}
