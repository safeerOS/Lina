package si.safeer.lina.podpis

import java.security.MessageDigest

/**
 * Vprasanje, ki ga Lina zastavi pri delu na svojem zaslonu (stavek-dejanja.ts ORODJA_ZASLONA). [samoPrvi] = nacrt, pri katerem sme lastnik
 * dovoliti samo prvi korak; [zavrniUstavi] = »ne« na »naj nadaljujem?« nalogo ustavi, zato ima gumb tak napis.
 */
enum class VrstaVprasanjaZaslona(val orodje: String, val samoPrvi: Boolean = false, val zavrniUstavi: Boolean = false) {
    POTRDITEV("zaslon_potrditev"),
    NACRT("zaslon_nacrt"),
    NACRT_ALI_PRVI("zaslon_nacrt_prvi", samoPrvi = true),
    CAKAM("zaslon_cakam", zavrniUstavi = true),
    POLOVICA("zaslon_polovica", zavrniUstavi = true),
    /** L1b: poslje se slika okna; racunalnik jo oznaci kot odrezano, ker je starejsi telefon ne pokaze, dovoli jo [ZaslonLine.dovoliSliko]. */
    SLIKA("zaslon_slika"),
}

/** Delo na Lininem zaslonu, ki na racunalniku prav zdaj tece. [naloga] in [opis] sta NEZAUPANA navedka (samo prikaz v odklenjeni aplikaciji). */
data class DeloZaslona(val koda: String, val naloga: String, val korak: Int?, val najvec: Int?, val opis: String)

/** Kaj lastnik posilja tekoci nalogi; [najvec] = meja znakov, ki jo racunalnik sprejme (zanka-zaslona.server.ts NAJVEC_DOPOLNILA, NAJVEC_CILJA). */
enum class UkazZaslona(internal val oznaka: String, val najvec: Int) { DOPOLNI("dopolni", 300), SPREMENI("spremeni", 1000) }

/** Po »Ustavi«: [ustavljeno] = racunalnik je potrdil ali na Lininem zaslonu ne tece nic; [druga] = ta naloga je koncana, tece pa druga (ni ustavljena). */
data class Ustavitev(val ustavljeno: Boolean, val druga: DeloZaslona? = null)

/** L1b: izid prevzema slike okna. [Zasedeno] = racunalnik jo prav zdaj ze oddaja (tej napravi ali dvema drugima), poskusi cez hip. */
sealed class SlikaOkna {
    class Png(val bajti: ByteArray) : SlikaOkna()
    object Zasedeno : SlikaOkna()
    object Ni : SlikaOkna()
}

/** NE_TECE = naloga je medtem koncala ali se je spremenila (ali je racunalnik ni sprejel); NEZNAN = oddano, odgovora ni bilo. */
enum class IzidZaslona { SPREJETO, NE_TECE, NEDOSEGLJIV, NEZNAN, NI_POTRDITVE, NAPAKA }

/**
 * Lastnik 22. 12. 2026: »Z telefona ali mojega zaslona lahko kadarkoli dopolnim nalogo ali jo ustavim ali spremenim nalogo.« Nove poti ni:
 * delo se bere iz GET /agent-vprasanja, ukaz gre po podpisani poti naloge (dogodki, nadaljuj, ustavi) z id-jem kanala te naprave. Kaj lastnik
 * zeli, pove oznaka izbranega gumba v podpisanem besedilu; iz besedila se nikoli ne ugiba in nikoli ne nastane »dovoli«.
 */
object ZaslonLine {
    private val NALOGA = Regex("^zaslon-(N-[0-9]{4,12})$")
    private val KORAK = Regex("^Korak ([0-9]{1,4}) od ([0-9]{1,4}): (.*)$")
    private val ODGOVOR = Regex("^Odgovor ([0-9a-f]{16}): (velja|ne velja)$")
    private const val PREDPONA_NALOGE = "Naloga: "
    private const val NAJVEC_PRIKAZA = 500
    /** Meja racunalnika (zaslon-telefon.server.ts NAJVEC_SLIKE_B). */
    const val NAJVEC_SLIKE_B = 6 * 1024 * 1024
    /** Vecje slike nekateri telefoni ne narisejo (meja teksture), lastnik pa bi mislil, da jo je videl; Linin zaslon je 1920 x 1080. */
    private const val NAJVEC_STRANICA = 4096
    private val GLAVA_PNG = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)

    /** Koda naloge iz imena teka »zaslon-N-0012«; null = drug tek (agent, orkestrator). */
    fun koda(tek: String): String? = NALOGA.matchEntire(tek)?.groupValues?.get(1)

    /** Id, pod katerim ta naprava ukazuje nalogi [koda]: za vsako napravo in nalogo svoj, po ponovnem zagonu aplikacije isti. */
    fun kanal(koda: String, posiljatelj: String): String =
        "zaslon-$koda-" + MessageDigest.getInstance("SHA-256").digest("$posiljatelj\n$koda".toByteArray(Charsets.UTF_8)).take(12).joinToString("") { "%02x".format(it) }

    /** [vrstice] teka (zaslon-telefon.server.ts): zadnji »Naloga: ...« in »Korak 3 od 25: ...«; drugih vrstic telefon ne kaze. */
    internal fun delo(tek: String, vrstice: List<String>): DeloZaslona? {
        val koda = koda(tek) ?: return null
        val korak = vrstice.asReversed().firstNotNullOfOrNull(KORAK::matchEntire)?.groupValues
        return DeloZaslona(
            koda = koda,
            naloga = GradnjeLine.cisto(vrstice.lastOrNull { it.startsWith(PREDPONA_NALOGE) }.orEmpty().removePrefix(PREDPONA_NALOGE), NAJVEC_PRIKAZA),
            korak = korak?.get(1)?.toInt(), najvec = korak?.get(2)?.toInt(), opis = GradnjeLine.cisto(korak?.get(3).orEmpty(), NAJVEC_PRIKAZA),
        )
    }

    /** Kaj je zanka rekla na odgovore s telefona (id vprasanja -> velja); samo iz [vrstice] njenega teka, tudi koncanega. */
    internal fun odgovori(tek: String, vrstice: List<String>): Map<String, Boolean> =
        if (koda(tek) == null) emptyMap() else vrstice.mapNotNull(ODGOVOR::matchEntire).associate { it.groupValues[1] to (it.groupValues[2] == "velja") }

    /**
     * Racunalnik je odgovor na [v] zapisal (202), zanka pa ga vzame ali ne: okno, nov cilj ali konec naloge so ga lahko prehiteli (ZAPRTO).
     * Brez njenega izida (tudi ob napaki povezave ali podpisa) ne vemo, ali se je kaj izvedlo: NEZNANO, ne »ni uspelo«.
     */
    fun potrdi(pov: PovezavaZLino, posiljatelj: String, v: VprasanjeAgenta, p: Podpisi): IzidOdgovoraVprasanja =
        when (runCatching { VprasanjaLine.stanje(pov, posiljatelj, p.zdaj(), p.nakljucno(), p.stanje) }.getOrNull()?.odgovori?.get(v.id)) {
            true -> IzidOdgovoraVprasanja.SPREJETO
            false -> IzidOdgovoraVprasanja.ZAPRTO
            null -> IzidOdgovoraVprasanja.NEZNANO
        }

    /** Lina zapre vprasanje z novo nalogo ali dopolnilom nepotrjeno; predolgo besedilo telefon pokaze, nikoli ga tiho ne odreze. */
    fun smePoslati(ukaz: UkazZaslona, vnos: String): Boolean = vnos.trim().let { it.isNotEmpty() && it.length <= ukaz.najvec && NiziLine.praviUnicode(it) }

    private fun izid(o: OdgovorLine): IzidZaslona = when {
        o is OdgovorLine.Ok -> IzidZaslona.SPREJETO
        IzidOddaje.jeNeznan(o) -> IzidZaslona.NEZNAN
        o is OdgovorLine.Napaka && (o.status == 404 || o.status == 409) -> IzidZaslona.NE_TECE
        o is OdgovorLine.Napaka -> IzidZaslona.NAPAKA
        else -> IzidZaslona.NEDOSEGLJIV
    }

    /**
     * Ustavitev ne potrebuje »Razumem«, odklepa ali priklopa; ponovitev je varna. Velja samo za nalogo [koda]: ce je obvestilo staro in tece
     * druga, je racunalnik ne ustavi, stanje pa pove, katera tece.
     */
    fun ustavi(pov: PovezavaZLino, posiljatelj: String, koda: String, p: Podpisi): Ustavitev {
        val id = kanal(koda, posiljatelj)
        val cas = p.zdaj()
        val enkratni = p.nakljucno()
        val podpis = p.ustavitev(id, cas, enkratni) ?: return Ustavitev(false)
        if (pov.ustavi(AsistentProtokol.teloUstavitve(id, posiljatelj, cas, enkratni, podpis)) is OdgovorLine.Ok) return Ustavitev(true)
        val stanje = VprasanjaLine.stanje(pov, posiljatelj, p.zdaj(), p.nakljucno(), p.stanje) ?: return Ustavitev(false)
        return Ustavitev(stanje.zaslon == null, stanje.zaslon?.takeIf { it.koda != koda })
    }

    /** Podpisi (Podpisnik) in ura naprave; vsaka zahteva dobi svoj cas in enkratni niz. */
    class Podpisi(
        val zdaj: () -> Long, val nakljucno: () -> String,
        val dogodki: (String, Long, String) -> String?,
        val nadaljuj: (String, String, Long, String, String?) -> PodpisanaNaloga?,
        val ustavitev: (String, Long, String) -> String?,
        val stanje: (Long, String) -> String?,
        val slika: (String, Long, String) -> String?,
    )

    /**
     * L1b: slika okna (PNG), o kateri je vprasanje [v]; samo v pomnilniku, nikoli na disk. Racunalnik po njej od te naprave sprejme
     * [dovoliSliko], zato jo zahtevaj sele, ko jo lastnik lahko vidi (odprto okno na odklenjenem telefonu). [napredek]: PovezavaZLino.slikaVprasanja.
     */
    fun slika(pov: PovezavaZLino, posiljatelj: String, v: VprasanjeAgenta, p: Podpisi, napredek: (Long, Long) -> Boolean): SlikaOkna {
        if (v.zaslon != VrstaVprasanjaZaslona.SLIKA) return SlikaOkna.Ni
        val cas = p.zdaj()
        val enkratni = p.nakljucno()
        val podpis = p.slika(v.id, cas, enkratni) ?: return SlikaOkna.Ni
        val png = when (val o = pov.slikaVprasanja(v.id, posiljatelj, cas, enkratni, podpis, napredek)) {
            is OdgovorLine.Ok -> o.telo.toByteArray(Charsets.ISO_8859_1)
            is OdgovorLine.Napaka -> return if (o.status == 429) SlikaOkna.Zasedeno else SlikaOkna.Ni
            else -> return SlikaOkna.Ni
        }
        val velja = png.size > 24 && png.copyOf(8).contentEquals(GLAVA_PNG) && stranica(png, 16) in 1..NAJVEC_STRANICA && stranica(png, 20) in 1..NAJVEC_STRANICA
        return if (velja) SlikaOkna.Png(png) else SlikaOkna.Ni
    }

    /** Sirina (16) ali visina (20) iz glave PNG. */
    private fun stranica(png: ByteArray, od: Int): Int = java.nio.ByteBuffer.wrap(png, od, 4).int

    /** L1b: »Dovoli« na vprasanje o sliki, ki jo je lastnik videl; [odtis] prejetih bajtov racunalniku dokaze, da je bila cela in prava. */
    fun dovoliSliko(pov: PovezavaZLino, posiljatelj: String, v: VprasanjeAgenta, odtis: String, p: Podpisi): IzidZaslona {
        val koda = v.koda
        if (koda == null || v.zaslon != VrstaVprasanjaZaslona.SLIKA) return IzidZaslona.NAPAKA
        return vKanal(pov, posiljatelj, koda, "[zaslon:dovoli_sliko]\n${v.id}\n${v.zgostitev}\n$odtis", VirOdgovora.TIPKANO, p)
    }

    /** »Dopolni« ali »Spremeni«; [vir] = VirOdgovora.TIPKANO ali GLAS (podpisan: samo lastnikov vir je navodilo). */
    fun poslji(pov: PovezavaZLino, posiljatelj: String, koda: String, ukaz: UkazZaslona, vnos: String, vir: String, p: Podpisi): IzidZaslona =
        if (!smePoslati(ukaz, vnos)) IzidZaslona.NAPAKA else vKanal(pov, posiljatelj, koda, "[zaslon:${ukaz.oznaka}]\n${vnos.trim()}", vir, p)

    /** Nacrt: dovoli samo prvi korak PRIKAZANEGA vprasanja (id in zgostitev sta v podpisanem besedilu); enaka pravila kot za »Dovoli«. */
    fun dovoliSamoPrvi(pov: PovezavaZLino, posiljatelj: String, v: VprasanjeAgenta, p: Podpisi): IzidZaslona {
        val koda = v.koda
        if (koda == null || v.zaslon?.samoPrvi != true || !v.smeDovoliti) return IzidZaslona.NAPAKA
        return vKanal(pov, posiljatelj, koda, "[zaslon:samo_prvi]\n${v.id}\n${v.zgostitev}", VirOdgovora.TIPKANO, p)
    }

    private fun vKanal(pov: PovezavaZLino, posiljatelj: String, koda: String, besedilo: String, vir: String, p: Podpisi): IzidZaslona {
        val podpisaniVir = VirOdgovora.zaPodpis(vir) ?: return IzidZaslona.NAPAKA
        val id = kanal(koda, posiljatelj)
        // priklop (branje dogodkov): racunalnik kanal prizna samo napravi, ki je podpisala, in samo, dokler ta naloga tece
        val cas = p.zdaj()
        val enkratni = p.nakljucno()
        val podpis = p.dogodki(id, cas, enkratni) ?: return IzidZaslona.NAPAKA
        val priklop = izid(pov.dogodki(id, posiljatelj, cas, enkratni, podpis, 0, 0))
        if (priklop != IzidZaslona.SPREJETO) return if (priklop == IzidZaslona.NEZNAN) IzidZaslona.NEDOSEGLJIV else priklop
        val n = p.nadaljuj(id, besedilo, p.zdaj(), p.nakljucno(), podpisaniVir) ?: return IzidZaslona.NI_POTRDITVE
        return izid(pov.nadaljuj(AsistentProtokol.teloNadaljevanja(n)))
    }
}
