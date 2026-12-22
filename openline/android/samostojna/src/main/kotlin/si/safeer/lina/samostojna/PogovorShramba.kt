package si.safeer.lina.samostojna

import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/**
 * Trajen pogovor lastnika z Lino na telefonu (20. 11. 2026): shrani se, da ga sinhronizacija prenese na racunalnik in da se pogovor
 * lahko nadaljuje tam (in obratno). Najvec [NAJVEC] sporocil; sporocilo je enolicno po (vloga, cas, besedilo), kot na racunalniku.
 */
class PogovorShramba(private val shramba: Shramba) {
    companion object {
        const val NAJVEC = 200
        const val NAJVEC_ZNAKOV = 2000
        private const val MEJA = "meja"
        /** Brez coerceInputValues: neznana oznaka podatek bi postala false in zasebno sporocilo navadno; tak zapis raje odpade (v kopijo). */
        private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    }

    /** false = zadnje branje ni uspelo (npr. kljuc ta hip ni na voljo); [dopolni] ga poskusi znova. */
    private var prebrano = false
    private var sporocila: MutableList<PogovorSinhron> = nalozi()

    private fun nalozi(): MutableList<PogovorSinhron> = try {
        prebrano = false
        val zapisi = shramba.preberiZapise(json, ::razumljivo)
        prebrano = true
        zapisi.filter(::veljavno).toMutableList()
    } catch (_: Exception) {
        mutableListOf()
    }

    private fun dopolni() {
        if (prebrano) return
        val vmes = sporocila
        sporocila = (nalozi() + vmes).distinct().sortedBy { java.time.Instant.parse(it.cas) }.toMutableList()
    }

    /** Zapis meje (F3 »Nov pogovor«): sporocila z istim ali starejsim casom niso vec del pogovora in jih sinhronizacija ne vrne. */
    private fun jeMeja(p: PogovorSinhron) = p.vloga == MEJA

    private fun razumljivo(p: PogovorSinhron) =
        (p.vloga == "lastnik" || p.vloga == "lina" || p.vloga == MEJA) && runCatching { java.time.Instant.parse(p.cas) }.isSuccess

    private fun veljavno(p: PogovorSinhron) = razumljivo(p) && p.besedilo.isNotBlank() && p.besedilo.length <= NAJVEC_ZNAKOV

    private fun mejaCas(): java.time.Instant? =
        sporocila.filter(::jeMeja).maxOfOrNull { java.time.Instant.parse(it.cas) }

    /** Sporocila tekocega pogovora (brez starih pred mejo in brez mej). */
    @Synchronized
    fun vsa(): List<PogovorSinhron> {
        dopolni()
        val meja = mejaCas()
        return sporocila.filter { !jeMeja(it) && (meja == null || java.time.Instant.parse(it.cas) > meja) }
    }

    /**
     * F3: nov pogovor. Stara sporocila ostanejo v datoteki (nic se ne izbrise), a niso vec del pogovora: [vsa] jih ne vrne, [zlij]
     * jih ne sprejme nazaj. Meja ima cas zadnjega sporocila, da sporocila, ki pridejo kasneje, ostanejo.
     */
    @Synchronized
    fun novPogovor(cas: java.time.Instant = java.time.Instant.now()) {
        dopolni()
        val zadnji = sporocila.filter { !jeMeja(it) }.maxOfOrNull { java.time.Instant.parse(it.cas) } ?: cas
        sporocila.add(PogovorSinhron(MEJA, "-", maxOf(zadnji, cas).toString()))
        sporocila = sporocila.sortedBy { java.time.Instant.parse(it.cas) }.takeLast(NAJVEC + 1).toMutableList()
        try { shramba.shrani(json.encodeToString(sporocila)) } catch (_: Exception) { /* ostane v pomnilniku */ }
    }

    /** Doda sporocilo (besedilo se skrajsa na mejo); vrne false, ce je prazno ali ze obstaja. */
    @Synchronized
    fun dodaj(vloga: String, besedilo: String, cas: java.time.Instant = java.time.Instant.now(), podatek: Boolean = false): Boolean =
        zlij(listOf(PogovorSinhron(vloga, OptimizacijaVnosa.rez(besedilo.trim(), NAJVEC_ZNAKOV), cas.toString(), podatek))) > 0

    /** Sporocila z racunalnika: dodajo se manjkajoca, vrstni red po casu; vrne stevilo dodanih. */
    @Synchronized
    fun zlij(prejeta: List<PogovorSinhron>): Int = zlijInVrni(prejeta).size

    /** Kot [zlij], vrne pa dodana sporocila (za spomin pogovorov: samo nova, brez podvajanja). */
    @Synchronized
    fun zlijInVrni(prejeta: List<PogovorSinhron>): List<PogovorSinhron> {
        dopolni()
        // pravi zapis z oznako podatek zamenja nadomestek, ki ga je telefon dobil pred posodobitvijo (isti vloga in cas)
        val zamenjani = prejeta.filter { it.podatek && veljavno(it) }.map { it.vloga to it.cas }.toSet()
        val odstranjeno = zamenjani.isNotEmpty() && sporocila.removeAll { it.besedilo == NADOMESTEK_PODATKA && (it.vloga to it.cas) in zamenjani }
        val znana = sporocila.map { Triple(it.vloga, it.cas, it.besedilo) }.toHashSet()
        val meja = mejaCas()
        val dodana = mutableListOf<PogovorSinhron>()
        for (p in prejeta) {
            if (!veljavno(p) || jeMeja(p) || (meja != null && !java.time.Instant.parse(p.cas).isAfter(meja)) || !znana.add(Triple(p.vloga, p.cas, p.besedilo))) continue
            sporocila.add(p); dodana += p
        }
        if (dodana.isEmpty() && !odstranjeno) return dodana
        sporocila = sporocila.sortedBy { java.time.Instant.parse(it.cas) }.takeLast(NAJVEC).toMutableList()
        try { shramba.shrani(json.encodeToString(sporocila)) } catch (_: Exception) { /* ostane v pomnilniku, naslednji zapis poskusi znova */ }
        return dodana
    }
}
