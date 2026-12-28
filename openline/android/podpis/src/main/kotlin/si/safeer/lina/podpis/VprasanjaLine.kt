package si.safeer.lina.podpis

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import java.security.MessageDigest
import java.time.Instant

/** Odprto vprasanje naloge na racunalniku (vprasanja-agentov.server.ts JavnoVprasanje). Orodje in predogled sta NEZAUPANA (samo prikaz). */
data class VprasanjeAgenta(
    val id: String, val orodje: String, val predogled: String, val odrezano: Boolean, val nevarno: Boolean, val rok: Instant, val zgostitev: String,
    /** Naloga na Lininem zaslonu, ki sprasuje (null = drug agent). Ime teka doloci Lina, ne agent, zato si ga ta ne more pripisati. */
    val koda: String? = null,
) {
    /** Vrsta vprasanja z Lininega zaslona: gumba in naslov; neznana novejsa vrsta = navadno vprasanje z Dovoli in Zavrni. */
    val zaslon: VrstaVprasanjaZaslona? get() = koda?.let { VrstaVprasanjaZaslona.entries.find { v -> v.orodje == orodje } }
    /** Lina pricakuje besedilo (tudi vprasanje o polnem disku, kjer bi odgovor z naprave nalogo ustavil): odgovori se na racunalniku. */
    val zaRacunalnik: Boolean get() = orodje == "vprasaj_lastnika"
    /** Lastnik odobri samo tisto, kar je v celoti videl. */
    val smeDovoliti: Boolean get() = !odrezano && !zaRacunalnik
    val smeZavrniti: Boolean get() = !zaRacunalnik
}

/** Kdaj je telefon nalogo prvic in nazadnje videl teci (ms od zagona telefona). */
data class TekocaNaloga(val od: Long, val nazadnje: Long)

/**
 * [tece] = na racunalniku tece vsaj ena naloga, ki lahko kaj vprasa telefon; [caka] = samo se neodgovorjena vprasanja; [zaslon] = delo na
 * Lininem zaslonu, ce tece; [odgovori] = id vprasanja z Lininega zaslona -> ali je odgovor s telefona veljal. [zed] = delo v urejevalniku Zed:
 * ne steje v [tece], ker telefon nanj ne odgovarja in ga zato ne sme pogosteje buditi (budilka, poizvedba na minuto). [tekoce] in [konci] =
 * imena nalog brez Zeda, ki tecejo, in koncanih (true = uspela).
 */
data class StanjeVprasanj(
    val tece: Boolean, val caka: List<VprasanjeAgenta>, val zaslon: DeloZaslona? = null, val odgovori: Map<String, Boolean> = emptyMap(),
    val zed: List<DeloZeda> = emptyList(), val tekoce: Set<String> = emptySet(), val konci: Map<String, Boolean> = emptyMap(),
    /** 27. 12. 2026: stevilka sprememb shrambe; null = starejsa Lina je ni poslala. [cakal] = odgovor je pocakal na spremembo. */
    val zap: Long? = null, val cakal: Boolean = false,
)

/** [vidna] = odprta vprasanja za ta telefon; [nova] = obvesti; [zaprta] = id-ji, ki jim se umakneta obvestilo in okno. */
data class IzbiraVprasanj(val vidna: List<VprasanjeAgenta>, val nova: List<VprasanjeAgenta>, val zaprta: Set<String>)

/**
 * SPREJETO pri »dovoli« = racunalnik je dovoljenje zapisal; NEIZVEDENO = zapis mu ni uspel (poln disk), zato je dejanje zavrnil; NEZNANO = odgovor
 * ima, izida pa telefon se ni prebral (ponovitev ni potrebna).
 */
enum class IzidOdgovoraVprasanja { SPREJETO, ZAPRTO, NEDOSEGLJIV, NI_POTRDITVE, NAPAKA, NEIZVEDENO, NEZNANO }

/**
 * Vprasanja nalog, zacetih na racunalniku: podpisano GET /agent-vprasanja in POST /agent-vprasanje/odgovor. Zgostitev veze tudi vnos, ki ga
 * telefon ne dobi, zato jo podpise tako, kot je prisla s prikazanim vprasanjem. Odgovor je nezaupljiv: neznana oblika = zavrzen ves.
 */
object VprasanjaLine {
    const val NAJVEC_ODGOVORA = 2 * 1024 * 1024
    /** Meja racunalnika (NAJVEC_PREDOGLED_TELEFON). */
    const val NAJVEC_PREDOGLED = 4000
    const val RAZMIK_DELA_MS = 60_000L
    /** Malo pod [RAZMIK_DELA_MS]: naloga mora teci ob dveh zaporednih poizvedbah v ozadju. */
    const val DOLGA_NALOGA_MS = 50_000L
    /** Lina dela na svojem zaslonu in lastnik gleda telefon: korak in vprasanje morata priti sproti. */
    const val RAZMIK_ZASLONA_MS = 10_000L
    /** Rok vprasanja je 10 minut, zato tudi v mirovanju najmanj dve poizvedbi na rok. */
    const val RAZMIK_MIROVANJA_MS = 5 * 60_000L
    /** Rok vprasanja je 10 minut; Android v globokem spanju budilko aplikacije zadrzi na priblizno 9 minut. */
    const val RAZMIK_BUDILKE_MS = 5 * 60_000L
    private val ZGOSTITEV = Regex("^[0-9a-f]{64}$")
    private val STANJA = setOf("caka", "dovoljeno", "zavrnjeno")
    private val STANJA_TEKA = setOf("tece", "koncano", "napaka")
    private val json = Json { ignoreUnknownKeys = true }

    internal fun odlocitev(dovoli: Boolean): String = if (dovoli) "dovoli" else "zavrni"

    fun razmikMs(tece: Boolean, caka: Boolean, zaslon: Boolean = false): Long =
        if (zaslon) RAZMIK_ZASLONA_MS else if (tece || caka) RAZMIK_DELA_MS else RAZMIK_MIROVANJA_MS

    /**
     * Budilka, ki dela tudi v globokem spanju (Doze): samo, dokler na katerem racunalniku kaj tece ali caka ([aktivno] = zadnje znano stanje).
     * null = brez budilke. Po treh zaporednih neuspehih (ugasnjen racunalnik) telefona ne budi vec; navaden casovnik ostane.
     */
    fun budilkaMs(aktivno: Boolean, neuspehov: Int): Long? = if (aktivno && neuspehov < 3) RAZMIK_BUDILKE_MS else null

    /** Rok po uri racunalnika z rezervo za razliko ur; do takrat odloca racunalnik. */
    fun jePoteklo(v: VprasanjeAgenta, zdaj: Instant): Boolean = zdaj.isAfter(v.rok.plusSeconds(120))

    /** Kljuci ukaza v JSON vnosu (zamisel: Agent HUD request-text.ts, Apache-2.0; koda je nasa). Ista pravila: stavek-dejanja.ts. */
    private val KLJUCI_UKAZA = listOf("command", "CommandLine", "commandLine", "command_line", "cmd", "script", "ukaz")
    /** Kje se izvede: od mape je odvisno, kaj izbrise `rm -r build`. */
    private val KLJUCI_MAPE = listOf("cwd", "Cwd", "workdir", "mapa")
    /** Ob ukazu smejo biti samo ti kljuci. Vsak drug (argumenti, vhod, cilj, urejevalnik s potjo, izklop peskovnika) lahko spremeni, kaj se izvede. */
    private val KLJUCI_OB_UKAZU = (KLJUCI_UKAZA + KLJUCI_MAPE).toSet() + setOf("description", "timeout", "run_in_background", "variant", "rok_s", "opozorilo_line")
    private val PRESLEDKI = Regex(" {8,}")
    private val GOL_ARGUMENT = Regex("^[\\p{L}\\p{N}_@%+=:,./~-]+$")
    private val PRELOM = Regex("\r\n?|[\n\u2028\u2029]")

    /** Vnos z ukazom, ob katerem ni nic nejasnega, in mapa v njem ("" = je ni); null = neznan kljuc ali razlicni mapi. */
    private fun vnosUkaza(predogled: String): Pair<JsonObject, String>? {
        val o = try {
            json.parseToJsonElement(predogled) as? JsonObject
        } catch (_: Exception) {
            null
        } ?: return null
        if (o.keys.any { it !in KLJUCI_OB_UKAZU }) return null
        val mape = KLJUCI_MAPE.mapNotNull { o[it] }.filter { it !is JsonNull }.map { niz(it) ?: return null }.filter { it.isNotEmpty() }.toSet()
        return if (mape.size > 1) null else o to mape.firstOrNull().orEmpty()
    }

    /**
     * Berljiv ukaz iz predogleda za okno potrditve; samo dodatek, predogled ostane cel. null = ni ukaza ali ni jasno, kaj in kje se izvede
     * (razlicna ukaza ali mapi, neznan kljuc): prikaz dela ukaza bi lastnika zavedel.
     */
    fun ukazIzPredogleda(predogled: String): String? {
        val (o) = vnosUkaza(predogled) ?: return null
        val ukazi = KLJUCI_UKAZA.mapNotNull { o[it] }.map { x ->
            niz(x)?.trim(' ', '\t', '\r', '\n') ?: (x as? JsonArray)?.map { niz(it) ?: return null }?.takeIf { u -> u.any(String::isNotBlank) }?.let(::izArgumentov).orEmpty()
        }.toSet()
        return ukazi.singleOrNull()?.takeIf { it.isNotEmpty() }?.let(::vidno)
    }

    /** Mapa, v kateri se ta ukaz izvede; null = ni zapisana. */
    fun mapaUkaza(predogled: String): String? = vnosUkaza(predogled)?.second?.let(::vidno)?.takeIf { it.isNotEmpty() }

    private val Z_DESNE = setOf(Character.DIRECTIONALITY_RIGHT_TO_LEFT, Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC, Character.DIRECTIONALITY_ARABIC_NUMBER)

    /** Znaki, ki smer pisave obrnejo ali koncajo (tudi konec odstavka): v predogledu so □, sicer bi iznicili poVrsti. */
    private val SMER = Regex("[\r\u001C-\u001E\u0085\u2028\u2029\u202A-\u202E\u2066-\u2069]")

    /** Crke, ki se berejo z desne na levo, bi na zaslonu zamenjale vrstni red poti: taka vrstica gre v U+202D … U+202C (znak za znakom od leve). */
    fun poVrsti(b: String): String = b.replace("\r\n", "\n").replace(SMER, "□").split("\n").joinToString("\n") { v ->
        if (v.codePoints().anyMatch { Character.getDirectionality(it) in Z_DESNE }) "\u202D$v\u202C" else v
    }

    private fun niz(x: JsonElement): String? = (x as? JsonPrimitive)?.takeIf { it.isString }?.content

    /** Argument s presledkom ali posebnim znakom je v narekovajih, da ena pot ni videti kot dve. */
    private fun izArgumentov(u: List<String>): String =
        u.joinToString(" ") { a -> if (GOL_ARGUMENT.matches(a)) a else "\"" + a.replace("\\", "\\\\").replace("\"", "\\\"") + "\"" }

    /** Prikaz ne sme skriti, kaj se izvede: prelom je ⏎ (za # se v novi vrstici zacne nov ukaz), nenavaden presledek ␣, neviden znak □, dolg niz presledkov ␣×n. */
    private fun vidno(x: String): String {
        val c = StringBuilder()
        PRELOM.replace(x.trim(' ', '\t', '\r', '\n'), " ⏎ ").codePoints().forEach { z ->
            when {
                z == ' '.code -> c.append(' ')
                z in 9..13 || z == 0xFEFF || Character.getType(z) == Character.SPACE_SEPARATOR.toInt() -> c.append('␣')
                neviden(z) -> c.append('□')
                else -> c.appendCodePoint(z)
            }
        }
        val s = PRESLEDKI.replace(c) { " ␣×${it.value.length} " }
        return poVrsti(if (s.length > 200) s.substring(0, 200).trimEnd { it.isHighSurrogate() } + "…" else s)
    }

    /** Krmilni, oblikovni in nedodeljeni znaki ter crke in oznake brez podobe (Default_Ignorable_Code_Point, prazna brajica). */
    private fun neviden(z: Int): Boolean = when (Character.getType(z).toByte()) {
        Character.CONTROL, Character.FORMAT, Character.PRIVATE_USE, Character.SURROGATE, Character.UNASSIGNED -> true
        else -> z == 0x034F || z in 0x115F..0x1160 || z in 0x17B4..0x17B5 || z in 0x180B..0x180F || z == 0x2800 || z == 0x3164 || z in 0xFE00..0xFE0F || z == 0xFFA0 || z in 0xE0100..0xE01EF
    }

    /** Oznaka, s katero pride isto vprasanje telefonu kot odobritev lastne naloge (izvajalec-orkestrator.server.ts oznakaOdobritve). */
    fun oznakaOdobritve(vprasanjeId: String): String =
        MessageDigest.getInstance("SHA-256").digest(vprasanjeId.toByteArray(Charsets.UTF_8)).take(5)
            .joinToString("") { "abcdefghijkmnopqrstuvwxyz"[(it.toInt() and 0xff) % 25].toString() }

    private class Slabo : RuntimeException()
    private fun slabo(): Nothing = throw Slabo()
    private fun JsonObject.niz(k: String): String = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: slabo()
    private fun JsonObject.bool(k: String): Boolean = (this[k] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull ?: slabo()
    private fun JsonObject.seznam(k: String): List<JsonElement> = (this[k] as? JsonArray) ?: slabo()
    private fun JsonObject.nizAliPrazno(k: String): String = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content.orEmpty()
    private fun String.ujema(r: Regex): String = also { if (!r.matches(it)) slabo() }
    private fun String.vNaboru(s: Set<String>): String = also { if (it !in s) slabo() }

    /** Nadzorni in oblikovni znaki (smer pisave, nicelna sirina) lahko skrijejo del dejanja. */
    private fun skritiZnaki(s: String): Boolean = s.codePoints().anyMatch {
        it != 0x09 && it != 0x0A && (Character.isISOControl(it) || Character.getType(it) == Character.FORMAT.toInt())
    }

    private fun vprasanje(o: JsonObject): VprasanjeAgenta {
        val predogled = o.niz("predogled")
        val orodje = o.niz("orodje")
        return VprasanjeAgenta(
            id = o.niz("id").ujema(AgentiLine.ID),
            orodje = GradnjeLine.cisto(orodje, 100).ifEmpty { slabo() },
            predogled = predogled.take(NAJVEC_PREDOGLED),
            odrezano = o.bool("odrezano") || predogled.length > NAJVEC_PREDOGLED || skritiZnaki(predogled) || skritiZnaki(orodje),
            nevarno = o.bool("nevarno"),
            rok = Instant.parse(o.niz("rok")),
            zgostitev = o.niz("zgostitev").ujema(ZGOSTITEV),
            koda = o.nizAliPrazno("naloga").let(ZaslonLine::koda),
        )
    }

    /** Odgovor GET /agent-vprasanja (vsebuje tudi ze zaprta vprasanja); null = neveljaven. */
    fun razcleni(telo: String): StanjeVprasanj? {
        if (telo.length > NAJVEC_ODGOVORA) return null
        return try {
            val o = json.parseToJsonElement(telo).jsonObject
            val caka = o.seznam("vprasanja").map { it as? JsonObject ?: slabo() }
                .filter { it.niz("stanje").vNaboru(STANJA) == "caka" }.map(::vprasanje)
            if (caka.map { it.id }.toSet().size != caka.size) return null
            val teki = o.seznam("teki").map { it as? JsonObject ?: slabo() }
            val tekoci = teki.filter { it.niz("stanje").vNaboru(STANJA_TEKA) == "tece" }
            fun vrstice(t: JsonObject) = (t["vrstice"] as? JsonArray).orEmpty().mapNotNull { v -> (v as? JsonPrimitive)?.takeIf { it.isString }?.content }
            val zed = tekoci.mapNotNull { ZedLine.delo(it.nizAliPrazno("naloga"), vrstice(it)) }
            val zap = (o["zap"] as? JsonPrimitive)?.takeUnless { it.isString }?.content?.toLongOrNull()?.takeIf { it >= -1 }
            val cakal = (o["cakal"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull == true
            StanjeVprasanj(
                tekoci.size > zed.size, caka, tekoci.firstNotNullOfOrNull { ZaslonLine.delo(it.nizAliPrazno("naloga"), vrstice(it)) },
                teki.map { ZaslonLine.odgovori(it.nizAliPrazno("naloga"), vrstice(it)) }.fold(emptyMap()) { a, b -> a + b },
                zed,
                tekoci.map { it.nizAliPrazno("naloga") }.filterNot(ZedLine::jeZed).toSet(),
                (teki - tekoci.toSet()).associate { it.nizAliPrazno("naloga") to (it.niz("stanje") == "koncano") }.filterKeys { !ZedLine.jeZed(it) },
                zap, cakal,
            )
        } catch (_: Exception) {
            null
        }
    }

    /** null = racunalnik ni dosegljiv, ne pozna poti ali je odgovor neveljaven: o vprasanjih ne vemo nic, zato se nic ne zapre. */
    fun stanje(pov: PovezavaZLino, posiljatelj: String, cas: Long, enkratni: String, podpisi: (Long, String) -> String?, odkar: Long? = null): StanjeVprasanj? {
        val podpis = podpisi(cas, enkratni) ?: return null
        val odgovor = if (odkar == null) pov.stanjeVprasanj(posiljatelj, cas, enkratni, podpis) else pov.stanjeVprasanj(posiljatelj, cas, enkratni, podpis, odkar)
        return (odgovor as? OdgovorLine.Ok)?.let { razcleni(it.telo) }
    }

    /** Naloge, ki tecejo, in cas, odkar jih telefon vidi teci. */
    fun spremljaj(prej: Map<String, TekocaNaloga>, s: StanjeVprasanj, zdaj: Long): Map<String, TekocaNaloga> =
        s.tekoce.associateWith { TekocaNaloga(prej[it]?.od ?: zdaj, zdaj) }

    /**
     * Naloge, ki jih je telefon videl teci vsaj [DOLGA_NALOGA_MS] in so zdaj koncane (kratko je lastnik docakal sam). Izginula naloga nima
     * znanega izida. Lina na svojem zaslonu ob novem cilju zakljuci staro ime in dela naprej pod novim: dokler tam kaj tece, to ni konec.
     */
    fun koncane(prej: Map<String, TekocaNaloga>, s: StanjeVprasanj): Map<String, Boolean> = s.konci.filterKeys { tek ->
        prej[tek]?.let { it.nazadnje - it.od >= DOLGA_NALOGA_MS } == true && (s.zaslon == null || ZaslonLine.koda(tek) == null)
    }

    /**
     * Spremljanje brez naloge [id], ki jo lastnik ustavlja (null = vse). Delo na Lininem zaslonu ima v zahtevi kanal te naprave, v teku kodo.
     * Naloga s tega telefona tece na racunalniku pod drugim imenom: [tekNaloge] iz njenih dogodkov ([DogodekLine.Stanje.tek]). Starejsa Lina
     * ga ne poslje (null): konec take naloge se po ustavitvi lahko se javi.
     */
    fun brezUstavljene(prej: Map<String, TekocaNaloga>, id: String?, tekNaloge: String? = null): Map<String, TekocaNaloga> =
        if (id == null) emptyMap() else prej.filterKeys { tek -> tek != id && tek != tekNaloge && ZaslonLine.koda(tek)?.let { id.startsWith("zaslon-$it-") } != true }

    /** [obvescena] = id-ji, za katere je telefon ze obvestil; [svoje] = oznake odobritev, ki jih telefon ze kaze za svojo nalogo. */
    fun izberi(caka: List<VprasanjeAgenta>, obvescena: Set<String>, svoje: Set<String>): IzbiraVprasanj {
        val vidna = caka.filter { oznakaOdobritve(it.id) !in svoje }
        return IzbiraVprasanj(vidna, vidna.filter { it.id !in obvescena }, obvescena - vidna.map { it.id }.toSet())
    }

    /**
     * Racunalnik »dovoli« sprejme (202), tudi ce ga ne more zapisati v dnevnik odlocitev; dejanje takrat zavrne. Zato velja sele stanje
     * vprasanja po odgovoru. Brez njega ne vemo, ali se je kaj izvedlo: ne »dovoljeno« ne »ni izvedeno«.
     */
    private fun potrdiDovoljenje(pov: PovezavaZLino, posiljatelj: String, id: String, cas: Long, podpisiStanje: (Long, String) -> String?): IzidOdgovoraVprasanja {
        val enkratni = NalogaLine.nakljucno(32)
        val stanje = try {
            val telo = podpisiStanje(cas, enkratni)?.let { pov.stanjeVprasanj(posiljatelj, cas, enkratni, it) as? OdgovorLine.Ok }?.telo.orEmpty()
            json.parseToJsonElement(telo).jsonObject.seznam("vprasanja").map { it as? JsonObject ?: slabo() }.single { it.niz("id") == id }.niz("stanje")
        } catch (_: Exception) {
            null
        }
        return when (stanje) {
            "dovoljeno" -> IzidOdgovoraVprasanja.SPREJETO
            "zavrnjeno" -> IzidOdgovoraVprasanja.NEIZVEDENO
            else -> IzidOdgovoraVprasanja.NEZNANO
        }
    }

    /** Odgovor na TOCNO prikazano vprasanje; [podpisi] = Podpisnik.podpisiOdgovorVprasanja (»dovoli« je null brez »Razumem«), [podpisiStanje] kot pri [stanje]. */
    fun odgovori(
        pov: PovezavaZLino, posiljatelj: String, v: VprasanjeAgenta, dovoli: Boolean, cas: Long, enkratni: String,
        podpisi: (String, Boolean, String, Long, String) -> String?, podpisiStanje: (Long, String) -> String?,
    ): IzidOdgovoraVprasanja {
        if (if (dovoli) !v.smeDovoliti else !v.smeZavrniti) return IzidOdgovoraVprasanja.NAPAKA
        val podpis = podpisi(v.id, dovoli, v.zgostitev, cas, enkratni)
            ?: return if (dovoli) IzidOdgovoraVprasanja.NI_POTRDITVE else IzidOdgovoraVprasanja.NAPAKA
        val o = pov.odgovorVprasanja(buildJsonObject {
            put("posiljatelj", posiljatelj); put("id", v.id); put("odlocitev", odlocitev(dovoli)); put("zgostitev", v.zgostitev)
            put("cas", cas); put("enkratni", enkratni); put("podpis", podpis)
        }.toString())
        return when {
            o is OdgovorLine.Ok -> if (dovoli) potrdiDovoljenje(pov, posiljatelj, v.id, cas, podpisiStanje) else IzidOdgovoraVprasanja.SPREJETO
            o is OdgovorLine.Nedosegljiva || IzidOddaje.jeNeznan(o) -> IzidOdgovoraVprasanja.NEDOSEGLJIV
            o is OdgovorLine.Napaka && o.koda == "ni-vprasanja" -> IzidOdgovoraVprasanja.ZAPRTO
            else -> IzidOdgovoraVprasanja.NAPAKA
        }
    }
}
