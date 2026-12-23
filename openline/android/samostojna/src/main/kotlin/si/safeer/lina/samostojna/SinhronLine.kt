package si.safeer.lina.samostojna

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull

/**
 * Sinhronizacija telefona z racunalnikom (lastnik 20. 11. 2026): zapisi klicev, pogovor in navodila lastnika. Racunalnik steje
 * REVIZIJE; telefon si zapomni zadnjo in ob naslednji izmenjavi prosi samo za novejse. Oblika vsebine = sinhron-telefon.server.ts.
 */
/** podatek: zasebna vsebina (priponka, vir, ucna ura): ostane oznacena v obe smeri, v spomin gre brez vsebine. Star racunalnik polja ne pozna. */
@Serializable
data class PogovorSinhron(val vloga: String, val besedilo: String, val cas: String, val podatek: Boolean = false) {
    /** Besedilo za spomin pogovorov. */
    fun zaSpomin(): String = if (podatek) "Zasebna vsebina (ni v spominu)." else besedilo
}

@Serializable
data class NavodilaSinhron(val besedilo: String, val cas: Long)

@Serializable
data class ZahtevaSinhron(
    val rev: Long,
    val klici: List<ZapisKlicaSinhronizacija>,
    val pogovor: List<PogovorSinhron> = emptyList(),
    val navodila: NavodilaSinhron? = null,
    val epoha: String? = null,
    /** Id klicev, ki jih je uporabnik izbrisal na telefonu (N3): racunalnik jih izbrise s prepisom vred in jih ne vrne vec. */
    val izbrisani: List<String> = emptyList(),
    /** Seznam blokiranih in stikalo tujine (NezeleniKlici v modulu protocol); starejsi racunalnik polje prezre. */
    val nezeleni: JsonElement? = null,
    /** Zmoznosti telefona: ZMOZNOST_PODATEK = racunalnik sme poslati oznako podatek namesto nadomestka (starejsi racunalnik polje prezre). */
    val zmoznosti: List<String> = listOf(ZMOZNOST_PODATEK),
)

@Serializable
data class OdgovorSinhron(
    val epoha: String = "",
    val rev: Long = 0,
    val klici: List<ZapisKlicaSinhronizacija> = emptyList(),
    val pogovor: List<PogovorSinhron> = emptyList(),
    val navodila: NavodilaSinhron? = null,
    val ostane: Boolean = false,
    /**
     * Kaj racunalnik zna (slepi pregled 17t, N1). "prepis-v1" = prepisPogovora sprejme in shrani (tudi za id, ki ga ze pozna brez prepisa).
     * Brez tega polja (racunalnik 0.2.13) telefon zapisa s prepisom ne steje za sprejetega: zadrzi ga in ga poslje znova po posodobitvi.
     */
    val zmoznosti: List<String> = emptyList(),
    /**
     * Rok hrambe podjetniskih klicev v dneh (zapiskiHrambaDni na racunalniku, 0214 A7); null = racunalnik ga ne poslje, velja zadnji znani.
     * Bere se strpno (slepi pregled 21t, #7): necelo stevilo, niz ali objekt ne zavrne celega odgovora, samo rok se ne uposteva.
     */
    val rokHrambeDni: JsonElement? = null,
    /** Novejse spremembe seznama blokiranih; [se] v njem = poslji stanje znova. Bere se strpno, preveri ga NezeleniKlici.sprejmi. */
    val nezeleni: JsonElement? = null,
)

const val ZMOZNOST_PREPIS = "prepis-v1"
/** Racunalnik zna izbrisati klic po seznamu izbrisani (N3); brez tega izbris ostane v vrsti telefona. */
const val ZMOZNOST_IZBRIS = "izbris-v1"
/** Telefon pozna oznako podatek (zahteva); brez nje racunalnik ob pravilu »zasebno samo lokalno« poslje NADOMESTEK_PODATKA. */
const val ZMOZNOST_PODATEK = "podatek-v1"
/** Enako besedilo je v sinhron-telefon.server.ts; pravi zapis z oznako podatek ga v PogovorShramba zamenja. */
const val NADOMESTEK_PODATKA = "Zasebna vsebina ostane na računalniku. Za prikaz posodobite Lino na telefonu. / Private content stays on the computer. Update Lina on the phone to see it."

object SinhronLine {
    const val NAJVEC_VNOSOV = 300
    /** Najvec bajtov klicev v eni zahtevi; manj, kadar pogovor in seznam blokiranih zasedeta telo (NAJVEC_BAJTOV_VSEBINE). */
    const val NAJVEC_BAJTOV_KLICEV = 400_000
    /** Vsa vsebina zahteve v telesu: racunalnik sprejme 768 KiB (NAJVEC_TELO_SINHRON v asistent-streznik.server.ts), 1 KiB je za podpis in druga polja. */
    private const val NAJVEC_BAJTOV_VSEBINE = 767 * 1024
    private const val NAJVEC_KROGOV = 20
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    fun zahteva(z: ZahtevaSinhron): String = json.encodeToString(z)

    /** Bajti v telesu: vsebina je v njem niz, zato so narekovaji in posevnice ubezani (Androidov JSONObject ubezi tudi /). */
    private fun vTelesu(zapis: String): Int = zapis.toByteArray(Charsets.UTF_8).size + zapis.count { it == '"' || it == '\\' || it == '/' }

    /** Vnosi od zacetka seznama, ki gredo v [prostor]; z [vsajEden] gre prvi vedno (ostali v naslednjem krogu). */
    private inline fun <reified T> kolikorGre(vnosi: List<T>, prostor: Int, vsajEden: Boolean): List<T> {
        var bajti = 0
        val meja = vnosi.indexOfFirst { bajti += vTelesu(json.encodeToString(it)) + 1; bajti > prostor }
        return if (meja < 0) vnosi else vnosi.take(if (vsajEden) maxOf(meja, 1) else meja)
    }

    /** null = odgovor ni veljaven (neznana oblika ali negativna revizija): telefon ne spremeni nicesar. */
    fun odgovor(telo: String): OdgovorSinhron? = try {
        // Polje rev mora biti izrecno prisotno: privzeta vrednost 0 ne sme potrditi vrste ob okvarjenem odgovoru.
        if (json.parseToJsonElement(telo).jsonObject["rev"] == null) null
        else json.decodeFromString<OdgovorSinhron>(telo).takeIf { it.rev >= 0 }
    } catch (_: Exception) {
        null
    }

    /**
     * Ena izmenjava (ali vec, ce racunalnik pove, da je se vnosov): [poslji] dobi JSON vsebine in vrne telo odgovora ali null
     * (ni povezave, zavrnjeno). Vrsta se potrdi SAMO po veljavnem odgovoru; ob neuspehu ostane nedotaknjena (brez izgube in dvojnikov).
     */
    fun izmenjaj(
        dnevnik: DnevnikKlicev,
        reviziji: Shramba,
        navodila: NavodilaSinhron? = null,
        pogovor: List<PogovorSinhron> = emptyList(),
        poslji: (String) -> String?,
        prejetoNavodilo: (NavodilaSinhron) -> Unit = {},
        prejetPogovor: (List<PogovorSinhron>) -> Unit = {},
        /** Stanje seznama blokiranih kot JSON (bere se ob vsakem posiljanju) in sprejem racunalnikovih sprememb. */
        nezeleni: () -> String? = { null },
        prejetiNezeleni: (String) -> Unit = {},
    ): Boolean {
        // Shramba hrani »revizija:epoha«; ce se stanje na racunalniku ponastavi, se epoha spremeni in telefon zacne znova pri 0.
        val shranjeno = try { reviziji.preberi()?.trim().orEmpty() } catch (_: Exception) { return false }
        var rev = shranjeno.substringBefore(':').toLongOrNull()?.takeIf { it >= 0 } ?: 0L
        var epoha = shranjeno.substringAfter(':', "")
        var prvi = true
        var posljiNezelene = true
        // Kar pogovora ne gre v zahtevo, gre v naslednji krog: starejse prej, ker racunalnik zasebnost odgovora presodi po sporocilih pred njim.
        var neposlan = pogovor.takeLast(NAJVEC_VNOSOV)
        repeat(NAJVEC_KROGOV) {
            val izbrisi = if (prvi) dnevnik.izbrisiZaRacunalnik().take(NAJVEC_VNOSOV) else emptyList()
            val osnova = ZahtevaSinhron(rev, emptyList(), emptyList(), if (prvi) navodila else null, epoha.ifEmpty { null }, izbrisi, if (posljiNezelene) nezeleni()?.let(json::parseToJsonElement) else null)
            val sporocila = kolikorGre(neposlan, NAJVEC_BAJTOV_VSEBINE - vTelesu(zahteva(osnova)), vsajEden = true)
            val prostor = NAJVEC_BAJTOV_VSEBINE - vTelesu(zahteva(osnova.copy(pogovor = sporocila)))
            val cakajoci = kolikorGre(dnevnik.cakajociZaSinhronizacijo().take(NAJVEC_VNOSOV), minOf(NAJVEC_BAJTOV_KLICEV, prostor), vsajEden = sporocila.isEmpty())
            val telo = zahteva(osnova.copy(klici = cakajoci, pogovor = sporocila))
            val odg = odgovor(poslji(telo) ?: return false) ?: return false
            val prepisSprejet = ZMOZNOST_PREPIS in odg.zmoznosti
            // Rok pred sprejemom klicev: podjetniski klic po roku racunalnika se ne sprejme.
            (odg.rokHrambeDni as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.let { try { dnevnik.nastaviRokHrambe(it) } catch (_: Exception) { return false } }
            neposlan = neposlan.drop(sporocila.size)
            dnevnik.potrdiPoslane(cakajoci, prepisSprejet)
            // Racunalnik zdaj zna prepis: zapisi, ki jih je star racunalnik dobil brez prepisa, gredo v vrsto (naslednji krog).
            if (prepisSprejet) dnevnik.vrniZadrzanePrepise()
            if (ZMOZNOST_IZBRIS in odg.zmoznosti) dnevnik.potrdiIzbrise(izbrisi)
            // Ce zapis prejetih klicev ne uspe, revizija ostane (racunalnik jih ob naslednjem krogu poslje znova).
            try { dnevnik.sprejmiIzRacunalnika(odg.klici) } catch (_: Exception) { return false }
            if (odg.pogovor.isNotEmpty()) prejetPogovor(odg.pogovor)
            odg.navodila?.let(prejetoNavodilo)
            val seznam = odg.nezeleni as? JsonObject
            if (seznam != null) prejetiNezeleni(seznam.toString())
            posljiNezelene = (seznam?.get("se") as? JsonPrimitive)?.booleanOrNull == true
            // Revizija se nikoli ne vrne nazaj, razen ob NOVI epohi (stanje na racunalniku ponastavljeno: odgovor vsebuje vse).
            val novaEpoha = odg.epoha.isNotEmpty() && odg.epoha != epoha
            if (novaEpoha || odg.rev > rev) {
                rev = odg.rev
                if (novaEpoha) epoha = odg.epoha
                try { reviziji.shrani("$rev:$epoha") } catch (_: Exception) { return false }
            }
            prvi = false
            // Konec, ko racunalnik nima vec vnosov in je vrsta telefona prazna (vrsta je lahko presegla mejo ene zahteve).
            if (!odg.ostane && !posljiNezelene && neposlan.isEmpty() && dnevnik.cakajociZaSinhronizacijo().isEmpty()) return true
        }
        return true
    }
}
