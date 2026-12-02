package si.safeer.lina.asistent

import android.content.Context
import si.safeer.lina.samostojna.ZapisKlica

/**
 * Shramba in upravljanje preverjenih klicev na telefonu (lokalno v SharedPreferences).
 * Omogoča posamično označevanje ali množično označitev vseh klicev kot preverjene z enim klikom.
 */
object PreverjeniKliciTelefon {
    private const val PREFS = "lina_preverjeni_klici"
    private const val KLJUC_SIDI = "preverjeni_idji"
    private const val KLJUC_OGLED = "vse_preverjeno_cas"

    fun jePreverjen(c: Context, z: ZapisKlica): Boolean {
        val sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val sidi = sp.getStringSet(KLJUC_SIDI, emptySet()) ?: emptySet()
        if (sidi.contains(z.id)) return true
        val zadnjiOgled = sp.getLong(KLJUC_OGLED, 0L)
        if (zadnjiOgled > 0L && z.casZacetka <= zadnjiOgled) return true
        return false
    }

    /**
     * Naloga 38: kot prej v DialerActivity - sistemski vnosi (sys-, »Sistem«) niso klici; ob prvem zagonu po posodobitvi dosedanji
     * klici niso »nepreverjeni« (cas ogleda se zapise samo, ce ga se ni).
     */
    fun steviloNepreverjenih(c: Context, zapisi: List<ZapisKlica>): Int {
        val sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (!sp.contains(KLJUC_OGLED)) sp.edit().putLong(KLJUC_OGLED, System.currentTimeMillis()).apply()
        return zapisi.count { !it.id.startsWith("sys-") && it.stevilka != "Sistem" && !jePreverjen(c, it) }
    }

    fun oznaciKlic(c: Context, id: String, preverjen: Boolean) {
        val sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val sidi = (sp.getStringSet(KLJUC_SIDI, emptySet()) ?: emptySet()).toMutableSet()
        if (preverjen) sidi.add(id) else sidi.remove(id)
        sp.edit().putStringSet(KLJUC_SIDI, sidi).apply()
    }

    fun oznaciVsePreverjene(c: Context, zapisi: List<ZapisKlica>) {
        val sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val sidi = (sp.getStringSet(KLJUC_SIDI, emptySet()) ?: emptySet()).toMutableSet()
        for (z in zapisi) sidi.add(z.id)
        val zdaj = System.currentTimeMillis()
        sp.edit()
            .putStringSet(KLJUC_SIDI, sidi)
            .putLong(KLJUC_OGLED, zdaj)
            .apply()
    }
}
