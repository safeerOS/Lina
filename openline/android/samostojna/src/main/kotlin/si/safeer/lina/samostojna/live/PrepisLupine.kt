package si.safeer.lina.samostojna.live

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put

/** Besede klicatelja med klicem. Klici poslusalca pridejo z niti vticnice in ne smejo cakati. */
interface PrepisKlica {
    interface Poslusalec {
        /** Ukaz za razpoznavo je sel lupini: od zdaj tece rok do [pripravljen]. */
        fun zahtevana() {}

        /** Razpoznava slisi klicatelja; tudi znova, ko se zadrzan klic nadaljuje. */
        fun pripravljen()

        /** [koncno] = odsek je zakljucen; sicer dosedanji prepis tekocega odseka, ki se se lahko popravi. */
        fun besedilo(besedilo: String, koncno: Boolean)

        /** Zvocna pot je zaprta (zvoni drug klic); nadaljevanje pove [pripravljen]. */
        fun prekinjen()

        /** Razpoznave na telefonu ni ali se je dokoncno ustavila. */
        fun odpoved(razlog: String)
    }

    fun zacni(poslusalec: Poslusalec)

    /** Samo za istega poslusalca: zapoznel konec prejsnjega klica ne ustavi razpoznave naslednjega. */
    fun koncaj(poslusalec: Poslusalec)
}

/** Besedilni okvirji zvocne povezave z lupino (LokalniPrehod); zvok gre po svoji poti. */
interface BesedilniKanal {
    fun odprto(poslji: (String) -> Unit)
    fun sporocilo(besedilo: String)
    fun zaprto()
}

/** Besedila med aplikacijo in zvocno lupino; obe strani berejo in pisejo samo tu. */
object GovorLupine {
    enum class Stanje { PRIPRAVLJENA, BESEDILO, ODPOVED }

    class Sporocilo(val stanje: Stanje, val besedilo: String, val koncno: Boolean)

    /** Razlog odpovedi: na telefonu ni Googlove razpoznave govora. */
    const val MANJKA = "manjka"

    fun ukaz(vklop: Boolean): String = buildJsonObject { put("type", TIP); put("vklop", vklop) }.toString()

    /** null = besedilo ni ukaz za razpoznavo. */
    fun preberiUkaz(besedilo: String): Boolean? = (predmet(besedilo)?.get("vklop") as? JsonPrimitive)?.booleanOrNull

    fun sporocilo(stanje: Stanje, besedilo: String = "", koncno: Boolean = false): String =
        buildJsonObject { put("type", TIP); put("stanje", stanje.name); put("besedilo", besedilo); put("koncno", koncno) }.toString()

    fun preberi(besedilo: String): Sporocilo? {
        val o = predmet(besedilo) ?: return null
        fun polje(n: String) = o[n] as? JsonPrimitive
        val stanje = Stanje.entries.firstOrNull { it.name == polje("stanje")?.contentOrNull } ?: return null
        return Sporocilo(stanje, polje("besedilo")?.contentOrNull.orEmpty(), polje("koncno")?.booleanOrNull == true)
    }

    private fun predmet(besedilo: String): JsonObject? =
        (runCatching { Json.parseToJsonElement(besedilo) }.getOrNull() as? JsonObject)?.takeIf { (it["type"] as? JsonPrimitive)?.contentOrNull == TIP }

    private const val TIP = "govor"
}

/**
 * Razpoznava govora v zvocni lupini, kot jo slisi klic. Vsaka nova zvocna povezava (nadaljevan klic, padla vticnica) jo zazene znova.
 * [naOdpoved]: razpoznava na telefonu ne dela (tudi sredi klica).
 */
class PrepisLupine(private val naOdpoved: (String) -> Unit = {}) : PrepisKlica, BesedilniKanal {
    private var poslusalec: PrepisKlica.Poslusalec? = null
    private var poslji: ((String) -> Unit)? = null

    /** Ukazi gredo v vrstnem redu prijav: posilja jih ena nit naenkrat, zunaj zaklepa. Sicer zapoznel konec ustavi nov klic. */
    private class Ukaz(val poslji: (String) -> Unit, val vklop: Boolean, val zahteva: PrepisKlica.Poslusalec? = null)
    private val ukazi = ArrayDeque<Ukaz>()
    private var posiljam = false

    override fun zacni(poslusalec: PrepisKlica.Poslusalec) {
        synchronized(this) { this.poslusalec = poslusalec; poslji?.also { ukazi.addLast(Ukaz(it, true, poslusalec)) } } ?: return
        izprazni()
    }

    override fun koncaj(poslusalec: PrepisKlica.Poslusalec) {
        synchronized(this) {
            if (this.poslusalec !== poslusalec) return
            this.poslusalec = null
            poslji?.let { ukazi.addLast(Ukaz(it, false)) }
        }
        izprazni()
    }

    override fun odprto(poslji: (String) -> Unit) {
        synchronized(this) { this.poslji = poslji; poslusalec?.also { ukazi.addLast(Ukaz(poslji, true, it)) } } ?: return
        izprazni()
    }

    private fun izprazni() {
        synchronized(this) { if (posiljam) return; posiljam = true }
        while (true) {
            val u = synchronized(this) { ukazi.removeFirstOrNull() ?: run { posiljam = false; return } }
            // »zahtevana« tik pred svojim ukazom: »pripravljen« ga ne more prehiteti
            runCatching { u.zahteva?.zahtevana() }
            runCatching { u.poslji(GovorLupine.ukaz(u.vklop)) }
        }
    }

    // klici poslusalca so zunaj zaklepa: ta med svojim zaklepom klice zacni in koncaj
    override fun zaprto() {
        synchronized(this) { poslji = null; poslusalec }?.prekinjen()
    }

    override fun sporocilo(besedilo: String) {
        val s = GovorLupine.preberi(besedilo) ?: return
        if (s.stanje == GovorLupine.Stanje.ODPOVED) naOdpoved(s.besedilo)
        val p = synchronized(this) { poslusalec } ?: return
        when (s.stanje) {
            GovorLupine.Stanje.PRIPRAVLJENA -> p.pripravljen()
            GovorLupine.Stanje.BESEDILO -> p.besedilo(s.besedilo, s.koncno)
            GovorLupine.Stanje.ODPOVED -> p.odpoved(s.besedilo)
        }
    }
}
