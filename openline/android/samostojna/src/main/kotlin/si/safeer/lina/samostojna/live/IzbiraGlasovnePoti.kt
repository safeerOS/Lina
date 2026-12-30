package si.safeer.lina.samostojna.live

import si.safeer.lina.samostojna.SejaKlica
import si.safeer.lina.samostojna.prehod.ZvocniMost

/** [BESEDILO] = razpoznava govora v telefonu, ponudnik brez govora (Claude, Grok ...), glas telefona ([BesedilniPogovor]). */
enum class GlasovnaPot { GEMINI, OPENAI, BESEDILO }

/** Uvod za model z glasom ob novem klicu; besede pozdrava ima v navodilu. */
internal const val UVOD_POZDRAV = "Lina se predstavi."

/** Uvod, ko pot prevzame klic sredi pogovora. */
internal const val UVOD_PREKINITVE = "Zveza se je za trenutek prekinila in pogovor nadaljujes ti."
internal const val OPRAVICILO_PREKINITVE = "Oprostite, zveza se je za trenutek prekinila. Tukaj spet Lina, umetna inteligenca."

private val KODA_ROKOVANJA = Regex("'(4\\d\\d)\\b")

/**
 * NALOGA-113: streznik je rokovanje WebSocket zavrnil (npr. 401/403) in to samo od sebe ne mine. OkHttp tak odgovor javi z onFailure, brez
 * onClosed: ProtocolException »...but was '403 Forbidden'« (RealWebSocket). 408/429, 5xx in druge IOException (omrezje) niso trajna zavrnitev.
 */
internal fun jeZavrnjenoRokovanje(napaka: Throwable): Boolean {
    val koda = (napaka as? java.net.ProtocolException)?.message?.let { KODA_ROKOVANJA.find(it) }?.groupValues?.get(1)?.toInt()
    return koda != null && koda != 408 && koda != 429
}

/** Razlog v naNapako: klic je bil, zapisa pa ni v seznamu klicev. Drugi razlogi povedo, da klic nima glasu. */
const val ZAPIS_NI_SHRANJEN = "Zapisa klica ni bilo mogoče shraniti"

/**
 * Vrstni red pri dvigu (lastnik 8. 12. 2026: »Naj zvoni in ce ima uporabnik vnesen drugi api lahko uporabi model drugega api«):
 * Gemini Live (kljuc Gemini ali Vertex, pot zunaj premora) -> OpenAI Realtime (shranjen kljuc OpenAI) -> ponudnik brez govora (lastnik
 * 28. 12. 2026) -> null = Lina ne dvigne, zvoni uporabniku.
 */
fun izberiGlasovnoPot(gemini: Boolean, openAi: Boolean, besedilo: Boolean): GlasovnaPot? = when {
    gemini -> GlasovnaPot.GEMINI
    openAi -> GlasovnaPot.OPENAI
    besedilo -> GlasovnaPot.BESEDILO
    else -> null
}

/** Pot, ki klic prevzame po odpovedi [po]. Vrstni red gre samo naprej, zato se poti ne izmenjujeta. */
fun naslednjaGlasovnaPot(po: GlasovnaPot, openAi: Boolean, besedilo: Boolean): GlasovnaPot? =
    izberiGlasovnoPot(gemini = false, openAi = openAi && po < GlasovnaPot.OPENAI, besedilo = besedilo && po < GlasovnaPot.BESEDILO)

/** Klic, ki ga pot brez glasu preda naslednji: [seja] tece naprej, zato ima klic en zapis. */
class PredajaKlica(
    val seja: SejaKlica,
    /** Klicatelj je slisal cel pozdrav s telefona in se ni spregovoril: nova pot ga samo poslusa. */
    val samoPozdrav: Boolean,
    /** Zacetek pogovora brez cakanja: rok klica na novi poti ne zacne znova. */
    val klicOd: Long,
)

/** Odjemalec glasovne poti, kot ga vodi [VodenjeGlasu]. */
interface GlasovniOdjemalec : ZvocniMost {
    var stevilkaNaslednjegaKlica: String
    var naKonecPogovora: (() -> Unit)?
    var naTezavoSlisnosti: (() -> Unit)?

    /**
     * Klicatelj je na zvezi, ta pot pa nima vec glasu (null = zvocne poti se ni bilo). true = klic je prevzela druga pot; false = nihce,
     * klic se prekine. Med predgretjem se ne poklice (klic takrat se zvoni uporabniku).
     */
    var naBrezModela: ((PredajaKlica?) -> Boolean)?

    /** Ob dvigu ali, s [predaja], sredi klica. */
    fun pripraviKlic(predaja: PredajaKlica? = null)
}

/** Lokalni prehod ima en most; ta ga za vsak klic preusmeri na izbrano glasovno pot, tudi sredi klica ([preklopi]). */
class PreklopniMost(@Volatile var cilj: ZvocniMost) : ZvocniMost {
    private var izhod: ((ByteArray) -> Unit)? = null
    /** Zvoni drug klic. Pot, ki klic prevzame natanko takrat, prav tako caka: klicatelja ne odlozi in ga ne nagovori v prazno. */
    private var zadrzan = false
    /** Zaporedna stevilka klica, ki tece; 0 = klica ni. */
    private var tekoci = 0L
    private var zadnji = 0L

    /** Vrne stevilko klica za [preklopi]. */
    @Synchronized fun zacni(novi: ZvocniMost): Long { cilj = novi; izhod = null; zadrzan = false; tekoci = ++zadnji; return tekoci }

    /** [klic] nadaljuje [novi]: [pripravi] odpre njegovo sejo, nato dobi ze odprto zvocno pot. false = klica ni vec, nic se ne odpre. */
    @Synchronized fun preklopi(klic: Long, novi: ZvocniMost, pripravi: () -> Unit): Boolean {
        if (klic != tekoci) return false
        cilj = novi
        pripravi()
        if (zadrzan) novi.zadrzi() else izhod?.let(novi::nastaviIzhod)
        return true
    }

    override fun vKlic(okvir: ByteArray) = cilj.vKlic(okvir)
    @Synchronized override fun nastaviIzhod(posljiOkvir: (ByteArray) -> Unit) { izhod = posljiOkvir; zadrzan = false; cilj.nastaviIzhod(posljiOkvir) }
    override fun pocisti() = cilj.pocisti()
    @Synchronized override fun konecKlica() { izhod = null; tekoci = 0L; cilj.konecKlica() }
    @Synchronized override fun zadrzi() { zadrzan = true; cilj.zadrzi() }
    @Synchronized override fun nadaljuj(posljiOkvir: (ByteArray) -> Unit): Boolean = cilj.nadaljuj(posljiOkvir).also { if (it) { izhod = posljiOkvir; zadrzan = false } }
}

/**
 * Klic na glasovni poti. Ko pot odpove pri klicatelju, ki je ze na zvezi, ga prevzame naslednja (lastnik 28. 12. 2026: »ce je drugi ponudnik
 * mozganov deloval, bi se morala Lina oglasiti«).
 */
class VodenjeGlasu(
    private val most: PreklopniMost,
    private val odjemalec: (GlasovnaPot) -> GlasovniOdjemalec?,
    /** Pot, ki klic ta hip lahko prevzame po odpovedi dane; null = nobena ([naslednjaGlasovnaPot]). */
    private val naslednja: (GlasovnaPot) -> GlasovnaPot?,
) {
    class Klic(
        val stevilka: String,
        val prekini: () -> Unit,
        val slisnost: () -> Unit,
    )

    /** Pred dvigom usmeri klic na [pot]; vrnjeno poklici, ko je klic dvignjen. null = odjemalca ni. */
    fun zacni(pot: GlasovnaPot, klic: Klic): (() -> Unit)? {
        val o = odjemalec(pot) ?: return null
        nastavi(pot, o, klic, most.zacni(o))
        return { o.pripraviKlic() }
    }

    private fun nastavi(pot: GlasovnaPot, o: GlasovniOdjemalec, klic: Klic, st: Long) {
        o.stevilkaNaslednjegaKlica = klic.stevilka
        o.naKonecPogovora = klic.prekini
        o.naTezavoSlisnosti = klic.slisnost
        o.naBrezModela = { predaja -> preklopi(pot, klic, st, predaja) }
    }

    private fun preklopi(po: GlasovnaPot, klic: Klic, st: Long, predaja: PredajaKlica?): Boolean {
        val pot = naslednja(po) ?: return false
        val o = odjemalec(pot) ?: return false
        return most.preklopi(st, o) { nastavi(pot, o, klic, st); o.pripraviKlic(predaja) }
    }
}
