package si.safeer.lina.samostojna

import java.text.Normalizer

/**
 * Izrecni ukaz lastnika »poslji/prenesi/predaj (nalogo) na racunalnik« se prepozna v kodi, brez modela (E0f a, S25 12. 12. 2026:
 * ukaz je sel modelu s PDF priponko, model ni odgovoril v 30 s in naloga ni nastala). Vrne besedilo naloge ali null, ce ukaza ni.
 * Previdno: potreben je glagol predaje IN beseda racunalnik; vprasanje o racunalniku (»kaj je racunalnik«) ni ukaz.
 */
object UkazNaRacunalnik {
    private val GLAGOL = Regex("""\b(poslji|posljes|poslati|posljite|prenesi|prenesete|predaj|predas|predati)\b""")
    private val CILJ = Regex("""\b(na|v|k)\s+(moj\s+|mojega\s+|nas\s+)?racunalnik(u|a)?\b|\bracunalniku\b""")

    private fun brezRazlocnic(b: String): String =
        Normalizer.normalize(b.lowercase(), Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")

    fun razberi(vnos: String): String? {
        val b = vnos.trim()
        if (b.isEmpty()) return null
        val n = brezRazlocnic(b)
        return if (GLAGOL.containsMatchIn(n) && CILJ.containsMatchIn(n)) b else null
    }
}
