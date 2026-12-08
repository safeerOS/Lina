package si.safeer.lina.samostojna

/**
 * Optimizacija vnesenih podatkov uporabnika pred posiljanjem modelu (Android asistentka):
 * - odstrani nevidne nadzorne/zero-width znake (ohrani nove vrstice in tabulatorje),
 * - stisne odvecne prazne vrstice in podvojene zaporedne vrstice pri prilepljenih dnevnikih/zapiskih,
 * - ohrani bloke kode (```...```) nedotaknjene,
 * - pri predolgih vnosih ohrani zacetek in konec (kljucne napake, poti, stevilke) namesto slepega rezanja konca.
 */
object OptimizacijaVnosa {
    /** Najdaljsi vnos lastnika v pogovoru, ki gre modelu cel (ista meja kot MEJA_VNOSA na racunalniku; lastnik 6. 12. 2026). */
    const val NAJVEC_VNOSA = 90_000
    /** Dolg vnos iz prejsnjih obratov se v zgodovini skrci na to dolzino (zacetek in konec), da ne gre cel ob vsakem vprasanju. */
    const val NAJVEC_STAREGA = 12_000

    /** Rez na [n] znakov, ki ne razpolovi nadomestnega para (osamljena polovica ni veljaven Unicode in jo racunalnik zavrne). */
    fun rez(b: String, n: Int): String = b.take(n).let { if (it.isNotEmpty() && it.last().isHighSurrogate()) it.dropLast(1) else it }
    private val NEVIDNI_RE = Regex("""[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]""")
    private val VEC_PRAZNIH_RE = Regex("""\n{3,}""")

    data class RezultatOptimizacije(
        val besedilo: String,
        val izvirnihZnakov: Int,
        val skrajsano: Boolean,
    )

    fun optimiziraj(vnos: String, najvecZnakov: Int = 12_000): RezultatOptimizacije {
        val izvirno = vnos.length
        if (vnos.isBlank()) return RezultatOptimizacije("", izvirno, false)

        val brezNevidnih = vnos.replace("\r\n", "\n").replace("\r", "\n").replace(NEVIDNI_RE, "")
        val vrstice = brezNevidnih.split("\n")
        val ven = ArrayList<String>(vrstice.size)
        var vKodi = false
        var prejsnja: String? = null
        var ponovitev = 0
        var bilaPonovitev = false

        for (v in vrstice) {
            val trimana = v.trimStart()
            if (trimana.startsWith("```")) {
                vKodi = !vKodi
                prejsnja = null
                ponovitev = 0
                ven.add(v.trimEnd())
                continue
            }
            if (vKodi) {
                ven.add(v)
                continue
            }
            val cista = v.trimEnd()
            if (cista.isNotEmpty() && cista == prejsnja) {
                ponovitev++
                bilaPonovitev = true
                if (ponovitev == 1) ven.add("[... ponovljena vrstica izpuščena ...]")
                continue
            }
            prejsnja = cista
            ponovitev = 0
            ven.add(cista)
        }

        val zdruzeno = VEC_PRAZNIH_RE.replace(ven.joinToString("\n").trim(), "\n\n")
        if (najvecZnakov <= 0 || zdruzeno.length <= najvecZnakov) {
            return RezultatOptimizacije(zdruzeno, izvirno, zdruzeno.length < izvirno || bilaPonovitev)
        }
        val glava = (najvecZnakov * 65) / 100
        val rep = (najvecZnakov - glava - 60).coerceAtLeast(200)
        val skrajsano = rez(zdruzeno, glava).trimEnd() +
            "\n\n[... srednji del (${zdruzeno.length - glava - rep} znakov) optimizirano izpuščen ...]\n\n" +
            zdruzeno.takeLast(rep).let { if (it.first().isLowSurrogate()) it.drop(1) else it }.trimStart()
        return RezultatOptimizacije(skrajsano, izvirno, true)
    }
}
