package si.safeer.lina.podpis

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put
import java.util.concurrent.CompletableFuture

/** Vprasanje svetovalcu, katerega odgovora lastnik se ni videl. [odtis] = racunalnik, [cas] = ura telefona (ms). */
data class OddanoVprasanje(val id: String, val odtis: String, val vnos: String, val glas: Boolean, val cas: Long) {
    fun vZapis(): String = buildJsonObject { put("id", id); put("odtis", odtis); put("vnos", vnos); put("glas", glas); put("cas", cas) }.toString()

    companion object {
        fun izZapisa(s: String): OddanoVprasanje? = try {
            val o = Json.parseToJsonElement(s).jsonObject
            fun p(k: String) = o.getValue(k).jsonPrimitive
            OddanoVprasanje(p("id").content, p("odtis").content, p("vnos").content, p("glas").boolean, p("cas").long)
        } catch (_: Exception) {
            null
        }
    }
}

/**
 * Najvec eno vprasanje svetovalcu, na ravni procesa: nov zaslon (menjava teme, jezika, pisave) ga ne prekine, ampak prevzame. Zapis v [shramba]
 * prezivi tudi smrt procesa; racunalnik izid hrani en dan. Ustavi ga samo lastnik.
 */
class SvetovalecVTeku(
    private val shramba: Zapis, private val zdaj: () -> Long,
    /** Blokira do izida; besedilo null = vprasanje je ze oddano ([SvetovalecLine.vprasaj]). */
    private val vprasaj: (OddanoVprasanje, String?, () -> Boolean) -> IzidSvetovalca,
    private val ozadje: (() -> Unit) -> Unit = { Thread(it, "lina-svetovalec").start() },
) {
    interface Zapis { fun preberi(): String?; fun shrani(zapis: String); fun izbrisi() }

    /** Zaslon, ki caka na izid; neziv (unicen, v zapiranju) vprasanje prepusti naslednjemu. */
    fun interface Zaslon { fun ziv(): Boolean }

    class Cakanje internal constructor(val vprasanje: OddanoVprasanje, internal var zaslon: Zaslon) {
        val izid = CompletableFuture<IzidSvetovalca>()
        @Volatile internal var ustavljeno = false
    }

    /** Racunalnik ustavitve ni potrdil; zaslon takrat ne caka vec. Klic iz ozadja. */
    @Volatile var obNepotrjeni: (() -> Unit)? = null
    private var tece: Cakanje? = null
    private var zapis: OddanoVprasanje? = null
    private var prebrano = false

    /** Bere z diska: ne na glavni niti. */
    private fun shranjeno(): OddanoVprasanje? {
        if (!prebrano) runCatching { shramba.preberi() }.onSuccess { s -> zapis = s?.let(OddanoVprasanje::izZapisa); prebrano = true }
        if (zapis?.let { zdaj() - it.cas !in 0..ROK_PREVZEMA_MS } == true) izbrisi()
        return zapis
    }

    private fun izbrisi() {
        zapis = null
        prebrano = true
        runCatching { shramba.izbrisi() }
    }

    /** Vprasanje, na katero ne caka noben ziv zaslon. */
    @Synchronized
    fun cakajoce(): OddanoVprasanje? = if (tece?.zaslon?.ziv() == true) null else shranjeno()

    @Synchronized
    fun jeOddano(vnos: String): Boolean = shranjeno()?.vnos == vnos

    /** Novo vprasanje; isti [vnos], ki ze tece ali caka na racunalniku, se prevzame in ne odda znova. */
    @Synchronized
    fun zacni(zaslon: Zaslon, odtis: String, vnos: String, glas: Boolean, besedilo: String): Cakanje {
        tece?.let { if (it.vprasanje.vnos == vnos) return it.also { c -> c.zaslon = zaslon }; ustavi() }
        val oddano = shranjeno()?.takeIf { it.vnos == vnos }
        val c = Cakanje(oddano ?: OddanoVprasanje(SvetovalecLine.novId(), odtis, vnos, glas, zdaj()), zaslon)
        tece = c
        if (oddano == null) {
            zapis = c.vprasanje
            // pred oddajo; brez zapisa vprasanje se vedno dela, ne prezivi pa smrti procesa
            runCatching { shramba.shrani(c.vprasanje.vZapis()) }
        }
        ozadje {
            val izid = runCatching { vprasaj(c.vprasanje, if (oddano == null) besedilo else null) { c.ustavljeno } }.getOrDefault(IzidSvetovalca.Nedosegljiv)
            c.izid.complete(izid)
            if (izid == IzidSvetovalca.UstavitevNepotrjena) obNepotrjeni?.invoke()
        }
        return c
    }

    /** Zaslon je prost takoj; podpisana ustavitev gre na racunalnik z niti, ki bere, ko se njeno branje konca. Prekinjeno vprasanje se ne ponovi vec. */
    @Synchronized
    fun ustavi() {
        val c = tece ?: return izbrisi()
        tece = null
        c.ustavljeno = true
        c.izid.complete(IzidSvetovalca.Ustavljen)
        izbrisi()
    }

    /** Zaslona ni vec: vprasanje tece naprej in caka naslednjega. */
    @Synchronized
    fun opusti(zaslon: Zaslon) { tece?.let { if (it.zaslon === zaslon) it.zaslon = Zaslon { false } } }

    /** Obrat z [vnos] je na zaslonu. Prekinjeno vprasanje brez odgovora ([napaka]) ostane, da ga ponovitev prevzame. */
    @Synchronized
    fun zakljuci(vnos: String, napaka: Boolean) {
        val c = tece?.takeIf { it.vprasanje.vnos == vnos }
        if (c != null) tece = null
        if (zapis?.vnos == vnos && !(napaka && c?.izid?.getNow(null) == IzidSvetovalca.Prekinjen)) izbrisi()
    }

    private companion object { const val ROK_PREVZEMA_MS = 24 * 60 * 60_000L }
}
