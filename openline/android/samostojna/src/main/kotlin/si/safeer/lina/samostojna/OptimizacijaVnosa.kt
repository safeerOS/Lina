package si.safeer.lina.samostojna

/**
 * Optimizacija vnesenih podatkov uporabnika pred posiljanjem modelu (Android asistentka):
 * - odstrani nevidne nadzorne/zero-width znake (ohrani nove vrstice in tabulatorje),
 * - stisne odvecne prazne vrstice in podvojene zaporedne vrstice pri prilepljenih dnevnikih/zapiskih,
 * - ohrani bloke kode (```...```) nedotaknjene,
 * - pri predolgih vnosih ohrani zacetek in konec (kljucne napake, poti, stevilke) namesto slepega rezanja konca.
 */
object OptimizacijaVnosa {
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
        val skrajsano = zdruzeno.take(glava).trimEnd() +
            "\n\n[... srednji del (${zdruzeno.length - glava - rep} znakov) optimizirano izpuščen ...]\n\n" +
            zdruzeno.takeLast(rep).trimStart()
        return RezultatOptimizacije(skrajsano, izvirno, true)
    }
}
