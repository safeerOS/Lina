package si.safeer.lina.telecom

import android.content.Context
import android.os.Build
import android.util.Log
import si.safeer.lina.asistent.AndroidPrenos
import si.safeer.lina.asistent.SkupniKljuci
import si.safeer.lina.asistent.potrjeniPonudniki
import si.safeer.lina.protocol.ZdravjeTajnice.Besedilo
import si.safeer.lina.samostojna.IzbiraMozganov
import si.safeer.lina.samostojna.IzlocitveKljucev
import si.safeer.lina.samostojna.KandidatMozganov
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.PonudnikOdjemalec
import si.safeer.lina.samostojna.Rezultat
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.Sporocilo
import si.safeer.lina.samostojna.Stopnja
import si.safeer.lina.samostojna.live.GlasovnaPot
import si.safeer.lina.samostojna.live.PreizkusRazpoznave
import si.safeer.lina.shell.ShellClient
import si.safeer.lina.shell.TajnicaZdravje
import si.safeer.lina.transport.DeviceHealth

/**
 * Tretja glasovna pot (lastnik 28. 12. 2026: »ce je drugi ponudnik mozganov deloval, bi se morala Lina oglasiti«): klicatelja poslusa Googlova
 * razpoznava govora v telefonu, odgovori izbrani ali drug potrjeni ponudnik, izgovori ga glas telefona. Klic jo dobi sele, ko je samopreizkus
 * na tem telefonu uspel: Lina, ki klicatelja ne slisi, je slabsa od telefona, ki zvoni.
 */
object BesedilnaPot {
    private const val SHRAMBA = "lina_zvok"
    private const val K_VKLOP = "klici_drugi_ponudniki"
    private const val K_IZID = "govor_stanje"
    private const val DELA = "DELA"
    private const val GOVOR = "GOVOR"
    private const val PONUDNIKI = "PONUDNIKI"
    private const val K_CAS = "govor_cas"
    private const val K_ZA = "govor_za"
    /** Uspel preizkus se ponovi po tem casu, velja pa stirikrat dlje: pot zaradi zamujene redne preverbe ne izgine. */
    private const val PONOVI_MS = 43_200_000L

    private val zaklep = Any()
    /** Razveljavitve izida; loceno od [zaklep], da [pozabiPreizkus] ne caka tekocega preizkusa. */
    private val vpis = Any()
    private var razveljavitve = 0

    // Preizkusi tecejo brez Androida, lupine in govornega motorja.
    internal var sdk = Build.VERSION.SDK_INT
    internal var razpoznava: (Context) -> PreizkusRazpoznave.Izid? = { ShellClient(it).govor() }
    internal var brezOmrezja: (Context) -> Boolean = { DeviceHealth.networkType(it) == "none" }
    internal var glas: (Context) -> Boolean = { c -> AndroidSintetizatorPozdrava.zaTretjoPot(c).run { (sintetiziraj("Dober dan.") ?: sintetiziraj("Dober dan.")).also { koncaj() } } != null }

    /** Ali vsaj en ponudnik odgovori na drobno zahtevo (dobroimetje, povezava): shranjen kljuc se ni delujoc kljuc. */
    internal var odgovarja: (List<Pair<KandidatMozganov, PonudnikOdjemalec>>) -> Boolean = { vsi ->
        vsi.any { (_, o) -> runCatching { o.poslji(listOf(Sporocilo("user", "Odgovori samo z besedo da.")), "") }.getOrNull() is Rezultat.Besedilo }
    }

    private fun shramba(c: Context) = c.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)

    /** Android do 12 zvoka iz programa razpoznavi ne more dati. */
    fun naVoljo(): Boolean = sdk >= Build.VERSION_CODES.TIRAMISU

    /** Stikalo v »Mozgani in kljuci«, privzeto VKLOPLJENO (lastnik 28. 12. 2026). */
    fun vklopljena(c: Context): Boolean = shramba(c).getBoolean(K_VKLOP, true)
    fun nastavi(c: Context, vklop: Boolean) = shramba(c).edit().putBoolean(K_VKLOP, vklop).apply()

    /** Ponudniki po vrsti za klic (najprej izbrani), tudi tisti, ki so kljuc ze zavrnili ([IzlocitveKljucev]). */
    fun ponudniki(c: Context): List<Pair<KandidatMozganov, PonudnikOdjemalec>> {
        if (!naVoljo() || !vklopljena(c)) return emptyList()
        val vsi = potrjeniPonudniki(c, AndroidPrenos(), zaKlic = true)
        val vrsta = IzbiraMozganov.vrstniRed(Stopnja.SREDNJE, vsi.map { it.first })
        val izbrani = SkupniKljuci.aktivniPonudnik(c).id
        return vsi.sortedBy { if (it.first.ponudnik == izbrani) -1 else vrsta.indexOf(it.first) }
    }

    /** Lina na telefonu naj bo za to pot pripravljena; ali klic ta hip dela, pove [stanje]. */
    fun nastavljena(c: Context): Boolean = ponudniki(c).isNotEmpty()

    /** »Kljuc« poti za premor po neuspehu: odtisi potrjenih kljucev, nikoli kljuci. Nov kljuc premor konca. */
    fun odtisi(c: Context) = object : ShranjevalnikKljuca {
        override fun preberi() = ponudniki(c).mapNotNull { it.first.odtis }.sorted().joinToString("|").takeIf { it.isNotEmpty() }?.let(::KljucGemini)
        override fun shrani(k: KljucGemini) = Unit
        override fun izbrisi() = Unit
    }

    fun stanje(c: Context): Besedilo {
        val vsi = ponudniki(c)
        val izid = izid(c, vsi)
        return when {
            vsi.isEmpty() -> Besedilo.NI
            delujoci(vsi).isEmpty() || izid == PONUDNIKI -> Besedilo.PONUDNIKI
            izid == null -> Besedilo.NEZNANO
            // premor po klicu: odpovedala je razpoznava ali glas (ponudnika, ki ne odgovori, zamenja pogovor sam)
            izid == GOVOR || LokalniPrehodUpravljalnik.besedilo?.imaPot() == false -> Besedilo.GOVOR
            else -> Besedilo.VELJA
        }
    }

    /** Zvoni klic po tej poti: glas telefona, ki zdaj odpove, pomeni, da naj telefon zvoni lastniku. Blokira (sinteza). */
    fun potrdiGlas(c: Context) {
        if (SamostojnaPripravljenost.glasovnaPot(c) != GlasovnaPot.BESEDILO || glas(c)) return
        pozabiPreizkus(c)
        TajnicaZdravje.izmeri(c)
    }

    /** Kdo bi odgovoril prvi. */
    fun prvi(c: Context): KandidatMozganov? = delujoci(ponudniki(c)).firstOrNull()

    private fun delujoci(vsi: List<Pair<KandidatMozganov, PonudnikOdjemalec>>) =
        vsi.map { it.first }.filterNot { k -> k.odtis?.let { IzlocitveKljucev.jeIzlocen(k.ponudnik, it) } == true }

    /** Izid velja za to razlicico Line, sistema, govornih storitev in za te kljuce; null = preizkusa ni bilo ali je uspeh starejsi od [najvecMs]. */
    private fun izid(c: Context, vsi: List<Pair<KandidatMozganov, PonudnikOdjemalec>>, najvecMs: Long = 4 * PONOVI_MS): String? {
        val s = shramba(c)
        val izid = s.getString(K_IZID, null) ?: return null
        if (s.getString(K_ZA, null) != okolje(c, vsi)) return null
        return izid.takeIf { it != DELA || System.currentTimeMillis() - s.getLong(K_CAS, 0L) in 0 until najvecMs }
    }

    private fun okolje(c: Context, vsi: List<Pair<KandidatMozganov, PonudnikOdjemalec>>): String {
        fun paket(ime: String) = runCatching { c.packageManager.getPackageInfo(ime, 0).lastUpdateTime }.getOrDefault(0L)
        return "${paket(c.packageName ?: "")}|${paket("com.google.android.tts")}|${Build.FINGERPRINT}|${vsi.mapNotNull { it.first.odtis }.sorted().joinToString("|")}"
    }

    /**
     * Samopreizkus razpoznave (v zvocni lupini), slovenskega glasu in vsaj enega ponudnika. Neuspeh se meri ob vsaki preverbi, da popravek velja
     * takoj; med klicem preizkusa ni, neuspeh brez omrezja pa ne pove nicesar. true = izid je nov. Blokira (lupina in omrezje).
     */
    fun preizkusi(c: Context): Boolean = synchronized(zaklep) {
        val vsi = ponudniki(c)
        if (vsi.isEmpty() || izid(c, vsi, PONOVI_MS) == DELA || TajnicaZdravje.vKlicu(c)) return false
        val prej = synchronized(vpis) { razveljavitve }
        val govor = razpoznava(c) ?: return false
        if (govor == PreizkusRazpoznave.Izid.PREKINJEN) return false
        val izid = when {
            govor != PreizkusRazpoznave.Izid.DELA || !glas(c) -> GOVOR
            !odgovarja(vsi.filter { it.first in delujoci(vsi) }) -> PONUDNIKI
            else -> DELA
        }
        if (izid != DELA && brezOmrezja(c)) return false
        Log.i("BesedilnaPot", "samopreizkus: razpoznava $govor, izid $izid")
        synchronized(vpis) {
            if (razveljavitve != prej) return false // med preizkusom je klic ali zvonjenje pot ovrglo
            shramba(c).edit().putString(K_IZID, izid).putLong(K_CAS, System.currentTimeMillis()).putString(K_ZA, okolje(c, vsi)).apply()
        }
        return true
    }

    /** Klic po tej poti ni uspel: dokler je preizkus ne potrdi znova, klicev ne prevzame. */
    fun pozabiPreizkus(c: Context) = synchronized(vpis) {
        razveljavitve++
        shramba(c).edit().remove(K_IZID).apply()
    }
}
