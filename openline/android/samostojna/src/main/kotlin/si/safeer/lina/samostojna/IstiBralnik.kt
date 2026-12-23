package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.ByteArrayOutputStream
import java.util.Base64
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.zip.DataFormatException
import java.util.zip.Inflater

/** Kjer tece bralnik racunalnika (assets/bralnik.js, scripts/android-bralnik.mts): v aplikaciji WebView, v preizkusih lazni izvajalec. */
interface OkoljeBralnika {
    /** Zacne branje in se takoj vrne; [oddaj] dobi izid s katere koli niti (steje prvi), null = okolje je odpovedalo. */
    fun zacni(ime: String, bajti: ByteArray, oddaj: (String?) -> Unit)
    /** Po vsakem branju: sprosti pomnilnik. [visi] = izida do roka ni bilo, zato prekine tudi izvajanje. */
    fun ustavi(visi: Boolean)
}

/** Rok za en dokument skupaj z zagonom WebView; po njem ga prebere Kotlinov bralnik. */
const val ROK_BRALNIKA_MS = 10_000L

/** DOCX in ODT z ISTIM bralnikom kot na racunalniku. Klice se z ozadne niti: okolje dela na glavni. */
class IstiBralnik(private val okolje: OkoljeBralnika, private val rokMs: Long = ROK_BRALNIKA_MS) {
    /** Izvlecek z razlogom = bralnik je dokument zavrnil; null = veljavnega izida ni (sesutje, rok, napaka kode), prebere ga Kotlinov bralnik. */
    fun preberi(ime: String, bajti: ByteArray): IzvlecekDokumenta? = synchronized(ENOTA) {
        val izid = CompletableFuture<String?>()
        try {
            okolje.zacni(ime, bajti) { izid.complete(it) }
            izid.get(rokMs, TimeUnit.MILLISECONDS)?.let(::izIzida)
        } catch (e: Exception) { null } catch (e: OutOfMemoryError) { null } finally { okolje.ustavi(visi = !izid.isDone) }
    }

    private companion object {
        /** En dokument naenkrat v celi aplikaciji (pomnilnik telefona). */
        val ENOTA = Any()
        /** Oznake racunalnika (Izpusceno). »neprebrano« so na racunalniku tudi komentarji in sledene spremembe. */
        val OZNAKE = mapOf(
            "skrito" to OpozoriloDokumenta.SKRITO, "nevidniZnaki" to OpozoriloDokumenta.SKRITO, "skritiListi" to OpozoriloDokumenta.SKRITO,
            "pregled" to OpozoriloDokumenta.NEPREVERJENO, "neprebrano" to OpozoriloDokumenta.NEPREBRANO,
        )
        /** Zavrnitve dokumenta (RazlogDokumenta) brez »cas«: pocasen telefon ni razlog za zavrnitev. »pdfSken« je tudi DOCX ali ODT samo s sliko. */
        val ZAVRNITVE = mapOf(
            "sifriran" to RazlogPriponke.ZASCITEN_DOKUMENT, "velik" to RazlogPriponke.PREVELIK_DOKUMENT, "bomba" to RazlogPriponke.PREVELIK_DOKUMENT,
            "prazen" to RazlogPriponke.PRAZEN_DOKUMENT, "pdfSken" to RazlogPriponke.PRAZEN_DOKUMENT,
            "poskodovan" to RazlogPriponke.POSKODOVAN_DOKUMENT, "vrsta" to RazlogPriponke.POSKODOVAN_DOKUMENT, "kodiranje" to RazlogPriponke.NEBERLJIV_DOKUMENT,
        )

        /** { besedilo, izpusceno } ali { razlog }; neznana oznaka ali razlog vrze izjemo: tiho izpuscena oznaka bi dokument pokazala kot cist. */
        fun izIzida(json: String): IzvlecekDokumenta {
            val o = Json.parseToJsonElement(json).jsonObject
            o["razlog"]?.let { return IzvlecekDokumenta("", emptySet(), ZAVRNITVE.getValue(it.jsonPrimitive.content)) }
            val besedilo = o.getValue("besedilo").jsonPrimitive
            require(besedilo.isString)
            return IzvlecekDokumenta(besedilo.content, o["izpusceno"]?.jsonArray.orEmpty().map { OZNAKE.getValue(it.jsonPrimitive.content) }.toSet())
        }
    }
}

/**
 * Most bralnika (v WebView ni sinhronega razpakiranja): surovi tok deflate v base64 -> bajti v base64. »!« = izid presega [meja] (nikoli vec kot
 * [NAJVEC_BAJTOV_PRIPONK]), null = poskodovan ali nepopoln tok.
 */
fun napihniZaBralnik(stisnjeno: String, meja: Int): String? {
    val inflater = Inflater(true)
    try {
        inflater.setInput(Base64.getDecoder().decode(stisnjeno))
        val izhod = ByteArrayOutputStream()
        val kos = ByteArray(64 * 1024)
        while (!inflater.finished()) {
            val n = inflater.inflate(kos)
            if (n == 0 && !inflater.finished()) return null
            if (izhod.size() + n > minOf(meja, NAJVEC_BAJTOV_PRIPONK)) return "!"
            izhod.write(kos, 0, n)
        }
        return Base64.getEncoder().encodeToString(izhod.toByteArray())
    } catch (e: DataFormatException) { return null } catch (e: IllegalArgumentException) { return null } finally { inflater.end() }
}
