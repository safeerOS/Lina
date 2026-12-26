package si.safeer.lina.samostojna

import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** Kaj je dala pot do svetovalca na racunalniku. */
sealed class OdgovorSvetovalca {
    data class Besedilo(val besedilo: String) : OdgovorSvetovalca()
    /** [razlog] = stavek za lastnika v njegovem jeziku. */
    data class Ni(val razlog: String) : OdgovorSvetovalca()
    object Ustavljeno : OdgovorSvetovalca()
}

/** Lastnik je ustavil vprasanje svetovalcu: ne odgovori nihce drug (tudi lokalni model ne). */
const val NAPAKA_USTAVLJENO = "Vprašanje svetovalcu ustavljeno"

object VprasanjeSvetovalcu {
    /** Meja enega podpisanega besedila (NalogaLine.NAJVEC_ZNAKOV). */
    const val NAJVEC_ZNAKOV = 4000
    /** Racunalnik iz vsake vrstice zgodovine uporabi najvec toliko (svetovalec-mozgani.server.ts). */
    private const val NAJVEC_VRSTICE = 500

    /**
     * Zadnje sporocilo je vprasanje in gre vedno celo; null = predolgo. Zgodovina od najnovejse vrstice, dokler gre v mejo, in samo
     * vrstice, za katere [Asistent] ve, da so navaden pogovor ([Sporocilo.navadno]).
     */
    fun sestavi(zgodovina: List<Sporocilo>): String? {
        val novo = brezNeveljavnih(zgodovina.last().besedilo)
        val navadne = zgodovina.dropLast(1).filter { it.navadno }
        fun telo(vrstice: List<Sporocilo>) = buildJsonObject {
            put("novo", novo)
            putJsonArray("zgodovina") {
                for (v in vrstice) addJsonObject {
                    put("vloga", if (v.vloga == "user") "lastnik" else "lina")
                    put("besedilo", OptimizacijaVnosa.rez(brezNeveljavnih(v.besedilo.removePrefix(Asistent.OZNAKA_SVETOVALCA + "\n")), NAJVEC_VRSTICE))
                }
            }
        }.toString()
        return (0..navadne.size).asSequence().map { telo(navadne.takeLast(it)) }.takeWhile { it.length <= NAJVEC_ZNAKOV }.lastOrNull()
    }

    /** Racunalnik besedilo z U+0000 ali osamljenim surogatom zavrne (409); pretvorba v UTF-8 osamljenega zamenja z »?«. */
    private fun brezNeveljavnih(s: String) = String(s.replace("\u0000", "").toByteArray(Charsets.UTF_8), Charsets.UTF_8)
}

/** Odgovor svetovalca je samo besedilo: »[[ime: ...]]« bi [Asistent] razbral kot dejanje, zato dveh oklepajev skupaj v njem ni. */
internal fun brezOznakDejanj(s: String): String = s.replace(Regex("""\[(?=\[)"""), "[ ").replace(Regex("""\](?=\])"""), "] ")

private const val NAJVEC_RAZLOGA = 300

/**
 * Razlog lahko napise racunalnik ali program svetovalca, pokaze pa se ob odgovoru modela telefona, ki sme sproziti dejanja: ena vrstica,
 * omejena dolzina, brez ponudbe naloge ([ukazIzPonudbeNaloge] iz nje naredi gumb). Oklepaji zadnji: za njimi se nic ne izreze in ne zdruzi.
 */
internal fun varenRazlog(s: String): String = brezOznakDejanj(
    OptimizacijaVnosa.rez(s.replace(Regex("""[\s\p{Z}\p{C}]+"""), " ").trim(), NAJVEC_RAZLOGA).replace(Regex("(?i)(zazeni nalogo|run task) ?:"), "$1 -"),
)

/**
 * Ovojnica okoli glavnega odjemalca: svetovalec, v katerega je lastnik prijavljen na racunalniku (lastnik 26. 12. 2026), odgovori, ko
 * telefon nima dostopa do svojih mozganov ([rezerva]), ali vedno prvi ([prvi]). [glavni] ze vsebuje lokalni model ([OfflineRezervaOdjemalec]):
 * vprasanje, na katero odgovori telefon sam, ne gre v oblak, ce lastnik tega ni izbral. Samo prvi klic zaupanega obrata ([NalogaObrata]) brez
 * priponk in nezaupane vsebine v pogovoru; tajnica in odgovor agentu te poti nimata. Zaseden ali pocasen ponudnik (429, 5xx, rok) in
 * telefon brez omrezja ostaneta pri dosedanji poti.
 */
class SvetovalecOdjemalec(
    private val glavni: PonudnikOdjemalec,
    /** Seznanjen racunalnik obstaja; brez njega se poti ne omenja. */
    private val naVoljo: () -> Boolean,
    private val vprasaj: (String) -> OdgovorSvetovalca,
    private val prvi: () -> Boolean,
    private val rezerva: () -> Boolean,
    private val oznaka: () -> String,
    private val niOdgovoril: (String) -> String,
    private val predolgo: () -> String,
    private val nezaupano: () -> String,
) : PonudnikOdjemalec, NalogaObrata {
    private var zaupanObrat = false

    override fun nastaviNalogo(r: Razvrstitev?) {
        zaupanObrat = r != null
        (glavni as? NalogaObrata)?.nastaviNalogo(r)
    }

    override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
        // nadaljevanje odrezanega odgovora in krogi orodij istega obrata niso vec lastnikovo vprasanje
        val sme = zaupanObrat && naVoljo()
        zaupanObrat = false
        val r = if (sme && prvi()) null else glavni.poslji(zgodovina, sistemsko)
        if (r != null && !(sme && r is Rezultat.Napaka && jeBrezDostopa(r) && rezerva())) return r
        // zavrnjen kljuc (401, 402, 403) lokalnega modela se ni poskusil: vprasanje ne gre v oblak brez potrebe
        if (r is Rezultat.Napaka && r.koda != null) (glavni as? OfflineRezervaOdjemalec)?.lokalno(zgodovina, sistemsko)?.let { return it }
        return when (val s = svetovalec(zgodovina)) {
            is OdgovorSvetovalca.Besedilo -> Rezultat.Besedilo(brezOznakDejanj(s.besedilo) + "\n\n" + oznaka(), samoIzPogovora = true)
            OdgovorSvetovalca.Ustavljeno -> Rezultat.Napaka(null, NAPAKA_USTAVLJENO)
            is OdgovorSvetovalca.Ni -> {
                val razlog = varenRazlog(s.razlog)
                when (val g = r ?: glavni.poslji(zgodovina, sistemsko)) {
                    is Rezultat.Napaka -> g.copy(dodatek = razlog)
                    // na zacetku: ponudba naloge in vrstice orodij so na koncu odgovora
                    is Rezultat.Besedilo -> (niOdgovoril(razlog) + "\n\n").let { g.copy(besedilo = it + g.besedilo, uvod = it) }
                    is Rezultat.Zavrnjeno -> g
                }
            }
        }
    }

    private fun svetovalec(zgodovina: List<Sporocilo>): OdgovorSvetovalca =
        if (zgodovina.any { it.priponke.isNotEmpty() || Asistent.jeNezaupano(it.besedilo) }) OdgovorSvetovalca.Ni(nezaupano())
        else VprasanjeSvetovalcu.sestavi(zgodovina)?.let(vprasaj) ?: OdgovorSvetovalca.Ni(predolgo())

    private fun jeBrezDostopa(n: Rezultat.Napaka) =
        IzbiraMozganov.jeDostopNapake(n) || n.sporocilo in setOf("Manjka kljuc", "Manjka projekt", "Prijava poteka", NAPAKA_PRIJAVA_ZAVRNJENA)
}
