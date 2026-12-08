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
