package si.safeer.lina.asistent

/**
 * T11: »Poskusi znova« velja za vrstico napake in njeno prosnjo po istovetnosti, ne za zadnji vrstici pogovora.
 * Obvestilo racunalnika, ki pride vmes, ostane; prosnja se ob ponovitvi ne podvoji.
 */
internal object PonovitevPogovora {
    fun odstraniNeuspelo(sporocila: MutableList<Pair<Boolean, String>>, prosnja: Pair<Boolean, String>, napaka: Pair<Boolean, String>) {
        sporocila.removeAll { it === prosnja || it === napaka }
    }
}

/** T11: vezava v LinaPogovorPogled (gumb in odstranitev) - vrstici zadnje neuspele prosnje, izlocena zaradi preizkusa brez Androida. */
internal class VrsticiPonovitve {
    private var vrstici: Pair<Pair<Boolean, String>, Pair<Boolean, String>>? = null

    fun zapomni(prosnja: Pair<Boolean, String>, napaka: Pair<Boolean, String>) { vrstici = prosnja to napaka }

    /** Gumb samo pod vrstico napake neuspele prosnje, dokler je ponovitev mogoca (ne pod enakim besedilom ali zadnjo vrstico). */
    fun imaGumb(vrstica: Pair<Boolean, String>, ponovitevMogoca: Boolean): Boolean = ponovitevMogoca && vrstica === vrstici?.second

    fun odstrani(sporocila: MutableList<Pair<Boolean, String>>) {
        vrstici?.let { (prosnja, napaka) -> PonovitevPogovora.odstraniNeuspelo(sporocila, prosnja, napaka) }
        vrstici = null
    }
}
