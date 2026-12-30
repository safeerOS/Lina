package si.safeer.lina.shell

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.app.role.RoleManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import android.telecom.TelecomManager
import android.util.Log
import io.github.muntashirakon.adb.AbsAdbConnectionManager
import si.safeer.lina.DialerActivity
import si.safeer.lina.R
import si.safeer.lina.protocol.ZdravjeTajnice
import si.safeer.lina.protocol.ZdravjeTajnice.Adb
import si.safeer.lina.protocol.ZdravjeTajnice.Besedilo
import si.safeer.lina.protocol.ZdravjeTajnice.Google
import si.safeer.lina.protocol.ZdravjeTajnice.Kljuc
import si.safeer.lina.protocol.ZdravjeTajnice.Pot
import si.safeer.lina.protocol.ZdravjeTajnice.Stanje
import si.safeer.lina.protocol.ZdravjeTajnice.Vzrok
import si.safeer.lina.samostojna.GoogleOAuth
import si.safeer.lina.samostojna.GoogleZetonOsvezevalnik
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.Prenos
import si.safeer.lina.samostojna.UsmerjanjeObrata
import si.safeer.lina.samostojna.live.odtisVertexa
import si.safeer.lina.telecom.BesedilnaPot
import java.security.PrivateKey
import java.security.cert.Certificate

/**
 * Naloga 93: zdravje tajnice na telefonu - en vir za vse vzroke (prijava Google, mozgani, preklican kljuc ADB, vloga za klice,
 * dovoljenja, baterija). Preverba vedno tece (zagon, vrnitev v aplikacijo, vsako uro, po neuspelem klicu); stikalo izklopi samo
 * opomnike vnaprej. Obvestilo je na skupnem kanalu z visoko prednostjo, ki ga uporablja tudi AdbKeyWatch (naloga 89).
 * Nic ne porabi denarja: Google samo osvezitev zetona, ADB samo kratka povezava brez ukaza. NEPREVERJENO na napravi.
 */
object TajnicaZdravje {
    private const val TAG = "TajnicaZdravje"
    private const val SHRAMBA = "tajnica_zdravje"
    private const val K_SKUPNO = "skupno"
    private const val K_VZROKI = "vzroki"
    private const val K_ADB = "adb"
    private const val K_GOOGLE = "google"
    private const val K_NAPAKA = "prva_napaka"
    private const val K_NADOMESTEK = "nadomestek"
    private const val K_GLAVNA = "glavna"
    private const val K_NEDELUJOCE = "nedelujoce"
    private const val K_BESEDILO = "besedilo"
    private val preverbe = si.safeer.lina.protocol.EnaPreverbaNaenkrat()
    private const val K_ZADNJE = "zadnje_obvestilo"
    private const val K_ZADNJA = "zadnja_preverba"
    private const val K_GOOGLE_ROK = "google_rok"
    /** Odtis prijave, za katero velja [K_GOOGLE_ROK]: prijava, usklajena z druge naprave, roka prejsnje ne podeduje. */
    private const val K_GOOGLE_ROK_ZA = "google_rok_prijava"
    // Odtisi dostopov (ne vrednosti), ki jih je ob klicu zavrnil streznik: nov kljuc ali nova prijava zavrnitve ne podeduje.
    private const val K_ZAVRNJEN_KLJUC = "live_zavrnjen_kljuc"
    private const val K_ZAVRNJEN_VERTEX = "live_zavrnjen_vertex_odtis"
    private const val K_ZAVRNJEN_OPENAI = "live_zavrnjen_openai"
    /** Do 0.2.64: zavrnitev klica s prijavo Google brez podatka, katere prijave (true). */
    private const val K_ZAVRNJEN_VERTEX_STARO = "live_zavrnjen_vertex"
    /** Glavna pot je prijava Google, ki je Google sam ne zavraca, klice z njo pa. */
    private const val K_KLIC_ZAVRNJEN = "glavna_klic_zavrnjen"
    /** Odtis prijave, za katero je izmerjen [K_GOOGLE]. */
    private const val K_GOOGLE_DOSTOP = "google_dostop"
    private const val ID_NALOGE = 9301
    private const val ID_OBVESTILA = 9301
    const val KANAL = "zdravje_tajnice"
    private const val PO_ZAGONU_MS = 60_000L
    private const val KANAL_OPOMNIK = "shell"
    const val ODPRI = "si.safeer.lina.ODPRI_ZDRAVJE"
    const val EXTRA_VZROK = "si.safeer.lina.extra.VZROK"

    private val zaklepGlasu = Any()
    private val zadnjaMeritev = java.util.concurrent.atomic.AtomicInteger()
    internal var prenosTest: Prenos? = null
    /** Preizkus preverbo pozene v svoji niti. */
    internal var vNiti: (() -> Unit) -> Unit = { Thread(it, "lina-zdravje").start() }

    private fun shramba(c: Context) = c.applicationContext.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)

    /** Zadnje izmerjeno skupno stanje za prvi zaslon; brez meritve NEZNANO (nikoli zeleno na pamet). */
    fun skupno(c: Context): Stanje =
        runCatching { Stanje.valueOf(shramba(c).getString(K_SKUPNO, null) ?: "") }.getOrDefault(Stanje.NEZNANO)

    fun vzroki(c: Context): List<Vzrok> = (shramba(c).getString(K_VZROKI, "") ?: "").split(',')
        .mapNotNull { n -> runCatching { Vzrok.valueOf(n) }.getOrNull() }

    /** Ali je bila vsaj ena preverba; do takrat prvi zaslon stanja ne ve. */
    fun izmerjeno(c: Context): Boolean = shramba(c).contains(K_ZADNJA)

    /** Tablica brez telefonije: sistem vloge za klice nima, zato Lina tam klicev ne sprejema in to ni napaka. */
    fun imaKlice(c: Context): Boolean =
        runCatching { c.getSystemService(RoleManager::class.java).isRoleAvailable(RoleManager.ROLE_DIALER) }.getOrDefault(true)

    fun adb(c: Context): Adb = runCatching { Adb.valueOf(shramba(c).getString(K_ADB, null) ?: "") }.getOrDefault(Adb.NEZNANO)

    private fun prijava(c: Context) =
        GoogleZetonOsvezevalnik(si.safeer.lina.asistent.SkupniKljuci.shrambaZaPonudnika(c, Ponudnik.VERTEX), prenosTest ?: si.safeer.lina.asistent.AndroidPrenos())

    /** Po prijavi Google: rok osvezitvenega zetona (ce ga Google pove). Preverbo sprozi [izmeri], ko je shranjen se projekt. */
    fun poPrijaviGoogle(c: Context, osvezitveniPotecePoS: Long?) {
        val e = shramba(c).edit().remove(K_ZAVRNJEN_VERTEX_STARO) // zavrnitev prejsnje prijave
        if (osvezitveniPotecePoS != null) e.putLong(K_GOOGLE_ROK, System.currentTimeMillis() + osvezitveniPotecePoS * 1000) else e.remove(K_GOOGLE_ROK)
        e.putString(K_GOOGLE_ROK_ZA, prijava(c).odtisPrijave()).apply()
    }

    /** Slepi pregled n93 (2): uspesna seznanitev ali zagon lupine - kljuc velja, rdece in obvestilo izgineta takoj. */
    fun poSeznanitvi(c: Context) {
        shramba(c).edit().putString(K_ADB, Adb.VELJA.name).apply()
        vOzadju(c)
    }

    /** Zvok klica tece (ShellLauncher.ensureRunning, vse poti zagona): obvestilo, da ne tece, izgine takoj; samopreizkus razpoznave je zdaj mogoc. */
    fun poZagonuZvoka(c: Context) {
        if (Vzrok.ZVOK_KLICA_NE_TECE in vzroki(c)) poSeznanitvi(c)
        else if (shramba(c).getString(K_BESEDILO, null) == Besedilo.NEZNANO.name) vOzadju(c)
    }

    fun obZagonu(c: Context) {
        nacrtuj(c.applicationContext)
        // telefon se v omrezje poveze sele po zagonu: prezgodnja meritev bi javila napako, ki cez nekaj sekund mine
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ vOzadju(c) }, PO_ZAGONU_MS)
    }

    /** Vrnitev v aplikacijo: najvec vsakih 5 min; obIzidu tece na niti preverbe. */
    fun obVrnitvi(c: Context, obIzidu: () -> Unit) {
        if (!ZdravjeTajnice.preveriObVrnitvi(shramba(c).getLong(K_ZADNJA, 0L), System.currentTimeMillis(), skupno(c))) return
        vOzadju(c, obIzidu)
    }

    /** Klic ni uspel (npr. mozgani niso odgovorili): preveri takoj, da uporabnik izve vzrok. */
    fun poNeuspelemKlicu(c: Context) {
        // Ponovni poskusi povezave v istem klicu ne smejo vsakic znova osveziti zetona: najvec enkrat na minuto.
        if (System.currentTimeMillis() - shramba(c).getLong(K_ZADNJA, 0L) in 0 until 60_000L) return
        vOzadju(c)
    }

    /** Kljuc, prijava (s shranjenim projektom) ali ponudnik se je spremenil ali pa klic ni dobil glasu: rdeca vrstica in obvestilo povesta novo stanje. */
    fun izmeri(c: Context) = vOzadju(c)

    /** Ena preverba naenkrat: ce ze tece, se nova ne zacne (slepi pregled n93, 7); obIzidu tece v vsakem primeru. */
    private fun vOzadju(c: Context, obIzidu: () -> Unit = {}) {
        val ac = c.applicationContext
        // slepi pregled 113-2 in CodeRabbit 113b-3: zahteva med tekom (npr. druga zavrnitev poti) se ne izgubi, tudi tik pred
        // koncem delavca - pravilo in preizkus v EnaPreverbaNaenkrat (protocol)
        if (!preverbe.zahtevaj()) { obIzidu(); return }
        vNiti {
            preverbe.teci { runCatching { preveri(ac) }.onFailure { Log.w(TAG, "preverba", it) } }
            obIzidu()
        }
    }

    fun nacrtuj(c: Context) {
        val js = c.getSystemService(JobScheduler::class.java) ?: return
        if (js.getPendingJob(ID_NALOGE) != null) return
        runCatching {
            js.schedule(
                JobInfo.Builder(ID_NALOGE, ComponentName(c, TajnicaZdravjeJob::class.java))
                    .setPeriodic(ZdravjeTajnice.PERIOD_MS)
                    // brez omrezja meritev ne da izida (slepi pregled n93, 1)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .build(),
            )
        }
    }

    /**
     * Glas za klice, izmerjen kot klic sam (NALOGA-105/113): prijava Google neodvisno od aktivnega ponudnika asistentke (osvezitev zetona,
     * brezplacno), kljuca Gemini in OpenAI po obliki in po izidu zadnjega klica, [BesedilnaPot] po zadnjem samopreizkusu. Blokira (omrezje).
     * Zvocni pomocnik, vloga in dovoljenja so tu »v redu«; izmeri jih [preveri]. Svoj zaklep: »Mozgani in kljuci« ne cakajo na preizkus ADB,
     * izida dveh meritev pa se ne prepletata.
     */
    fun glas(c: Context): ZdravjeTajnice.Dejstva = synchronized(zaklepGlasu) {
        val s = shramba(c)
        val prijava = prijava(c)
        val projekt = si.safeer.lina.asistent.GoogleShramba(c).projekt()
        val dostop = odtisVertexa(prijava, projekt)
        if (s.getBoolean(K_ZAVRNJEN_VERTEX_STARO, false)) s.edit().remove(K_ZAVRNJEN_VERTEX_STARO).putString(K_ZAVRNJEN_VERTEX, dostop).apply()
        // znana zavrnitev prezivi meritev brez izida (ohrani) samo za isto prijavo, ne za novo ali usklajeno z druge naprave
        val prej = if (s.getString(K_GOOGLE_DOSTOP, null) != dostop) Google.NEZNANO
        else runCatching { Google.valueOf(s.getString(K_GOOGLE, null) ?: "") }.getOrDefault(Google.NEZNANO)
        val google = ZdravjeTajnice.ohrani(prej, if (projekt == null) Google.NI_PRIJAVLJEN else google(prijava))
        s.edit().putString(K_GOOGLE, google.name).putString(K_GOOGLE_DOSTOP, dostop).apply()
        // NALOGA-113: Live je zadnji klic zavrnil (npr. projekt brez API); osvezitev zetona tega ne pove, tudi brez omrezja ni NEZNANO
        val klicZavrnjen = (google == Google.VELJA || google == Google.NEZNANO) && s.getString(K_ZAVRNJEN_VERTEX, null) == dostop
        val rokZa = s.getString(K_GOOGLE_ROK_ZA, null)
        val rok = if (rokZa == null || rokZa == prijava.odtisPrijave()) s.getLong(K_GOOGLE_ROK, 0L) else 0L
        ZdravjeTajnice.Dejstva(
            vertex = si.safeer.lina.asistent.SkupniKljuci.aktivniPonudnik(c) == Ponudnik.VERTEX,
            google = if (klicZavrnjen) Google.KLIC_ZAVRNJEN else google,
            // prijava, ki jo Google potrdi tudi po roku, ni potekla
            googleRokMs = if (google == Google.VELJA && rok <= System.currentTimeMillis()) 0L else rok,
            kljucGemini = kljucGemini(c),
            adb = Adb.VELJA, zvokTece = true, privzetaZaKlice = true, dovoljenjaKlicev = true, baterijaBrezOmejitev = true,
            zdajMs = System.currentTimeMillis(),
            kljucOpenAi = kljucOpenAi(c),
            besedilo = if (imaKlice(c)) BesedilnaPot.stanje(c) else Besedilo.NI,
        )
    }

    /** [glas] za zaslon ali klic: ce se razlikuje od zadnje preverbe, se posodobita se prvi zaslon in obvestilo. Blokira (omrezje). */
    fun izmeriGlas(c: Context): ZdravjeTajnice.Dejstva = glas(c).also { d ->
        val prej = listOf(vzroki(c).filter { it in ZdravjeTajnice.GLASOVNI || it == Vzrok.PRIJAVA_GOOGLE_KMALU }, nadomestek(c), glavna(c), klicZavrnjen(c), nedelujoce(c))
        val zdaj = listOf(ZdravjeTajnice.tezave(d).map { it.vzrok }, ZdravjeTajnice.nadomestek(d), ZdravjeTajnice.glavna(d), d.google == Google.KLIC_ZAVRNJEN, ZdravjeTajnice.nedelujoce(d))
        if (zdaj != prej) vOzadju(c)
    }

    @Synchronized
    fun preveri(c: Context): Stanje {
        val stanje = izmeriInShrani(c)
        // samopreizkus traja: izmerjeno je ze shranjeno in javljeno, po novem izidu se izmeri znova
        val nov = imaKlice(c) && runCatching { BesedilnaPot.preizkusi(c) }.onFailure { Log.w(TAG, "samopreizkus razpoznave", it) }.getOrDefault(false)
        return if (nov) izmeriInShrani(c) else stanje
    }

    private fun izmeriInShrani(c: Context): Stanje {
        val klici = imaKlice(c)
        val d = glas(c).copy(
            adb = if (klici) ZdravjeTajnice.ohrani(adb(c), sondaAdb(c)) else Adb.VELJA,
            // zasedena lupina na en ping ne odgovori: sele drugi molk je ustavljen zvok
            zvokTece = (1..2).any { si.safeer.lina.audio.CallAudioBridge.status(c) == si.safeer.lina.audio.CallAudioBridge.Status.READY },
            privzetaZaKlice = !klici || runCatching { c.getSystemService(RoleManager::class.java).isRoleHeld(RoleManager.ROLE_DIALER) }.getOrDefault(false),
            dovoljenjaKlicev = !klici || c.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED,
            baterijaBrezOmejitev = runCatching { c.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(c.packageName) }.getOrDefault(false),
            zdajMs = System.currentTimeMillis(),
            zvokPotreben = klici && si.safeer.lina.config.LinaSettingsStore(c).load().sprejemKlicev && !vKlicu(c),
        )
        val tezave = ZdravjeTajnice.tezave(d)
        val skupno = ZdravjeTajnice.skupno(d)
        val vzrok = ZdravjeTajnice.zaObvestilo(tezave, AdbKeyWatch.vklopljeno(c))
        val zadnje = shramba(c).getString(K_ZADNJE, null)
        shramba(c).edit()
            .putString(K_SKUPNO, skupno.name)
            .putString(K_VZROKI, tezave.joinToString(",") { it.vzrok.name })
            .putString(K_ADB, d.adb.name)
            .putString(K_NAPAKA, ZdravjeTajnice.prvaNapaka(tezave)?.name ?: "")
            .putString(K_NADOMESTEK, ZdravjeTajnice.nadomestek(d)?.name ?: "")
            .putString(K_GLAVNA, ZdravjeTajnice.glavna(d).name)
            .putString(K_NEDELUJOCE, ZdravjeTajnice.nedelujoce(d).joinToString(",") { it.name })
            .putString(K_BESEDILO, d.besedilo.name)
            .putBoolean(K_KLIC_ZAVRNJEN, d.google == Google.KLIC_ZAVRNJEN)
            .putLong(K_ZADNJA, d.zdajMs)
            .apply()
        if (vzrok == null) {
            preklici(c)
            shramba(c).edit().remove(K_ZADNJE).apply()
        } else if (ZdravjeTajnice.najObvesti(vzrok, zadnje) && obvesti(c, vzrok)) {
            shramba(c).edit().putString(K_ZADNJE, vzrok.name).apply()
        }
        // Premor poti mine sam, samopreizkus pa pocaka konec klica: stanje se izmeri znova takrat, ne sele ob naslednji redni preverbi (caka samo zadnja).
        val meritev = zadnjaMeritev.incrementAndGet()
        val prehod = si.safeer.lina.telecom.LokalniPrehodUpravljalnik
        val premor = listOfNotNull(
            prehod.openai?.premorMs(), prehod.besedilo?.premorMs(), PO_ZAGONU_MS.takeIf { d.besedilo == Besedilo.NEZNANO && vKlicu(c) },
        ).filter { it > 0 }.minOrNull()
        if (premor != null) {
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ if (zadnjaMeritev.get() == meritev) vOzadju(c) }, premor + 1_000L)
        }
        return skupno
    }

    /**
     * NALOGA-105: kljuc Gemini tako, kot ga uporabi klic (LokalniPrehodUpravljalnik, GeminiLiveOdjemalec: samo oblika kljuca Google
     * API). NALOGA-113: brez izlocitev asistentke (IzlocitveKljucev) - klic jih ne bere in kljuc vseeno poskusi; izlocitev asistentke
     * bi pokazala rdece, ceprav klic dela. Kljuc.IZLOCEN = kljuc je zavrnil streznik Live (poIzidu), do spremembe kljuca.
     */
    private fun kljucGemini(c: Context): Kljuc {
        val v = kljuc(c, Ponudnik.GEMINI) ?: return Kljuc.NI
        return when {
            // naprava brez klicev: oblika, ki je klic ne pozna, tu ni napaka
            !si.safeer.lina.samostojna.live.jeKljucGoogleApi(v) -> if (imaKlice(c)) Kljuc.NEPREPOZNAN else Kljuc.NI
            // slepi pregled 113 (1): kljuc, ki ga je streznik Live zavrnil (pred setupComplete), je IZLOCEN do spremembe kljuca
            shramba(c).getString(K_ZAVRNJEN_KLJUC, null) == UsmerjanjeObrata.odtis(v) -> Kljuc.IZLOCEN
            else -> Kljuc.VELJA
        }
    }

    /** Rezervna glasovna pot: zavrnjen kljuc je IZLOCEN do novega kljuca ali uspelega klica, po izpadu povezave pa do konca premora poti. */
    private fun kljucOpenAi(c: Context): Kljuc {
        val v = kljuc(c, Ponudnik.OPENAI) ?: return Kljuc.NI
        val zavrnjen = shramba(c).getString(K_ZAVRNJEN_OPENAI, null) == UsmerjanjeObrata.odtis(v)
        return if (zavrnjen || si.safeer.lina.telecom.LokalniPrehodUpravljalnik.openai?.imaPot() == false) Kljuc.IZLOCEN else Kljuc.VELJA
    }

    private fun kljuc(c: Context, p: Ponudnik): String? =
        runCatching { si.safeer.lina.asistent.SkupniKljuci.shrambaZaPonudnika(c, p).preberi()?.izpostavi() }.getOrNull()?.takeIf { it.isNotBlank() }

    /**
     * NALOGA-113: izid poti klica (naIzidPoti obeh glasovnih odjemalcev) - kar klic res dozivi, ne izlocitve asistentke. Zavrnitev takoj
     * sprozi preverbo (rdece in obvestilo), sprejem jo pobrise. Zapis ostane, dokler dostopa klic ne poskusi znova
     * (pri delujocem Vertexu zdravje pove »prek prijave Google, ker kljuc Gemini ne deluje« - resnicno za zadnji izmerjeni izid).
     */
    fun poIzidu(c: Context, pot: Pot, sprejeta: Boolean, odtisDostopa: String?) {
        val s = shramba(c)
        val k = when (pot) {
            Pot.VERTEX -> K_ZAVRNJEN_VERTEX
            Pot.KLJUC_GEMINI -> K_ZAVRNJEN_KLJUC
            Pot.KLJUC_OPENAI -> K_ZAVRNJEN_OPENAI
            Pot.BESEDILO -> return // zavrnjen kljuc izloci pogovor sam (IzlocitveKljucev)
        }
        // CodeRabbit 113b-5: odtis dostopa, ki ga je klic poskusil (ne tistega v shrambi zdaj); sprejem pobrise samo istega
        val prej = s.getString(k, null)
        val zdaj = ZdravjeTajnice.zavrnjenKljucPoIzidu(prej, odtisDostopa, sprejeta)
        val staro = pot == Pot.VERTEX && s.getBoolean(K_ZAVRNJEN_VERTEX_STARO, false)
        // brez spremembe ni preverbe (sprejem ob vsakem klicu)
        if (zdaj == prej && !staro) return
        s.edit().remove(K_ZAVRNJEN_VERTEX_STARO).apply { if (zdaj == null) remove(k) else putString(k, zdaj) }.apply()
        // zavrnitev: rdece takoj; sprejem po zavrnitvi: rdece in obvestilo izgineta takoj
        vOzadju(c)
    }

    /**
     * Uporabnik je [kljuc] vpisal znova in ponudnik ga je sprejel (npr. po dopolnjenem dobroimetju): zavrnitev zadnjega klica in premor poti
     * ne veljata vec, naslednji klic ga poskusi.
     */
    fun poPotrjenemKljucu(c: Context, p: Ponudnik, kljuc: String) {
        val prehod = si.safeer.lina.telecom.LokalniPrehodUpravljalnik
        prehod.besedilo?.koncajPremor()
        val pot = when (p) {
            Ponudnik.GEMINI -> { prehod.gemini?.koncajPremorKljuca(); Pot.KLJUC_GEMINI }
            Ponudnik.OPENAI -> { prehod.openai?.koncajPremor(); Pot.KLJUC_OPENAI }
            else -> return
        }
        poIzidu(c, pot, true, UsmerjanjeObrata.odtis(kljuc))
    }

    private fun google(prijava: GoogleZetonOsvezevalnik): Google {
        if (!prijava.prijavljen()) return Google.NI_PRIJAVLJEN
        return when (prijava.preveri()) {
            GoogleOAuth.IzidPreverbe.VELJA -> Google.VELJA
            GoogleOAuth.IzidPreverbe.ZAVRNJENO -> Google.ZAVRNJENO
            GoogleOAuth.IzidPreverbe.NEZNANO -> Google.NEZNANO
        }
    }

    /** Lastna kratka povezava z istim kljucem kot lupina; drzana seja ostane nedotaknjena (svoj objekt povezave). */
    private class Sonda(private val k: PrivateKey, private val cert: Certificate) : AbsAdbConnectionManager() {
        init { api = Build.VERSION.SDK_INT }
        override fun getPrivateKey(): PrivateKey = k
        override fun getCertificate(): Certificate = cert
        override fun getDeviceName(): String = "safeer-lina"
    }

    fun vKlicu(c: Context) = runCatching { c.getSystemService(TelecomManager::class.java).isInCall }.getOrDefault(true)

    private fun sondaAdb(c: Context): Adb {
        if (!ShellLauncher.isPaired(c)) return Adb.NI_SEZNANJENO
        if (!ZdravjeTajnice.smePreskusitiAdb(seznanjeno = true, klicTece = vKlicu(c))) return adb(c)
        if (!si.safeer.lina.transport.DeviceHealth.isOnWifi(c)) return Adb.NEZNANO
        val mgr = runCatching { GatewayAdbManager.get(c) }.getOrNull() ?: return Adb.NEZNANO
        val s = Sonda(mgr.kljuc(), mgr.certifikat())
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) org.lsposed.hiddenapibypass.HiddenApiBypass.addHiddenApiExemptions("L")
            if (s.autoConnect(c, 8_000L)) Adb.VELJA else Adb.NEZNANO
        } catch (_: io.github.muntashirakon.adb.AdbPairingRequiredException) {
            Adb.PREKLICAN
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            Adb.NEZNANO
        } catch (e: Exception) {
            Adb.NEZNANO
        } finally {
            // disconnect, ne close: close() neposredno unici zasebni kljuc, ki je skupen z GatewayAdbManager.
            runCatching { s.disconnect() }
        }
    }

    private fun preklici(c: Context) {
        c.getSystemService(NotificationManager::class.java)?.cancel(ID_OBVESTILA)
    }

    private fun besedilo(c: Context, v: Vzrok): String = c.getString(
        when (v) {
            Vzrok.PRIJAVA_GOOGLE_POTEKLA -> R.string.zdravje_google_potekla
            Vzrok.KLIC_GOOGLE_ZAVRNJEN -> R.string.zdravje_google_klic
            Vzrok.PRIJAVA_GOOGLE_KMALU -> R.string.zdravje_google_kmalu
            Vzrok.KLJUC_GEMINI_NE_DELUJE -> R.string.zdravje_kljuc_gemini
            Vzrok.KLJUC_GEMINI_NEPREPOZNAN -> R.string.zdravje_kljuc_neprepoznan
            Vzrok.OPENAI_NE_ODGOVARJA -> R.string.zdravje_openai
            Vzrok.PONUDNIKI_NE_ODGOVARJAJO -> R.string.zdravje_ponudniki
            Vzrok.GOVOR_TELEFONA_NE_DELA -> R.string.zdravje_govor
            Vzrok.MOZGANI_NISO_NASTAVLJENI -> R.string.zdravje_mozgani
            Vzrok.MOZGANI_NEIZMERJENI -> R.string.zdravje_mozgani_neizmerjeni
            Vzrok.GOVOR_NEIZMERJEN -> R.string.zdravje_govor_neizmerjen
            Vzrok.KLJUC_ADB_PREKLICAN -> R.string.zdravje_adb_preklican
            Vzrok.ZVOK_KLICA_NE_TECE -> R.string.zdravje_zvok_ne_tece
            Vzrok.NI_PRIVZETA_ZA_KLICE -> R.string.zdravje_vloga
            Vzrok.DOVOLJENJA_KLICEV -> R.string.zdravje_dovoljenja
            Vzrok.ZVOK_KLICA_NI_NASTAVLJEN -> R.string.audio_setup
            Vzrok.BATERIJA_OMEJENA -> R.string.zdravje_baterija
        },
    )

    /** Prva shranjena NAPAKA (rdeca vrstica in njen dotik). */
    fun prvaNapaka(c: Context): Vzrok? = runCatching { Vzrok.valueOf(shramba(c).getString(K_NAPAKA, null) ?: "") }.getOrNull()

    /** NALOGA-105: zadnja izmerjena pot, prek katere klic dela namesto glavne; null = glavna dela ali ni nobene. */
    fun nadomestek(c: Context): Pot? = runCatching { Pot.valueOf(shramba(c).getString(K_NADOMESTEK, null) ?: "") }.getOrNull()

    private fun glavna(c: Context): Pot? = runCatching { Pot.valueOf(shramba(c).getString(K_GLAVNA, null) ?: "") }.getOrNull()
    private fun klicZavrnjen(c: Context): Boolean = shramba(c).getBoolean(K_KLIC_ZAVRNJEN, false)

    /** NALOGA-105: zelena vrstica prvega zaslona »Lina sprejema klice prek nadomestka (X), ker Y ne deluje«. */
    fun besediloNadomestka(c: Context): String? {
        val prek = nadomestek(c) ?: return null
        val glavna = glavna(c) ?: return null
        val neDela = if (glavna == Pot.VERTEX && klicZavrnjen(c)) R.string.zdravje_pot_google_klic else imePoti(glavna)
        return c.getString(R.string.zdravje_nadomestek, c.getString(imePoti(prek)), c.getString(neDela))
    }

    private fun imePoti(p: Pot): Int = when (p) {
        Pot.VERTEX -> R.string.zdravje_pot_google
        Pot.KLJUC_GEMINI -> R.string.zdravje_pot_gemini
        Pot.KLJUC_OPENAI -> R.string.zdravje_pot_openai
        Pot.BESEDILO -> R.string.zdravje_pot_besedilo
    }

    /** Nastavitve > Mozgani in kljuci: prek cesa Lina na telefonu prevzame klic ali zakaj ga ne more, in kateri kljuci za klic se ne delajo. */
    fun besediloGlasu(c: Context, d: ZdravjeTajnice.Dejstva): String {
        ZdravjeTajnice.potGlasu(d)?.let { pot ->
            val glas = if (pot != Pot.BESEDILO) c.getString(R.string.brains_calls_ok_fmt, c.getString(imePoti(pot)))
            else c.getString(R.string.brains_calls_text_fmt, BesedilnaPot.prvi(c)?.let { Ponudnik.izId(it.ponudnik).oznaka }.orEmpty())
            return glas + nedelujociKljuci(c, d)
        }
        val neDela = when (ZdravjeTajnice.vzrokGlasu(d)) {
            Vzrok.PRIJAVA_GOOGLE_POTEKLA -> imePoti(Pot.VERTEX)
            Vzrok.KLIC_GOOGLE_ZAVRNJEN -> R.string.zdravje_pot_google_klic
            Vzrok.KLJUC_GEMINI_NE_DELUJE, Vzrok.KLJUC_GEMINI_NEPREPOZNAN -> imePoti(Pot.KLJUC_GEMINI)
            Vzrok.OPENAI_NE_ODGOVARJA -> imePoti(Pot.KLJUC_OPENAI)
            Vzrok.PONUDNIKI_NE_ODGOVARJAJO -> return c.getString(R.string.brains_calls_providers_bad)
            Vzrok.GOVOR_TELEFONA_NE_DELA -> return c.getString(R.string.brains_calls_speech_bad)
            Vzrok.GOVOR_NEIZMERJEN -> return c.getString(R.string.brains_calls_speech_unknown) + nedelujociKljuci(c, d)
            Vzrok.MOZGANI_NEIZMERJENI -> return c.getString(R.string.brains_calls_unknown) + nedelujociKljuci(c, d)
            else -> return c.getString(R.string.brains_calls_none)
        }
        return c.getString(R.string.brains_calls_bad_fmt, c.getString(neDela)) + nedelujociKljuci(c, d, neDela)
    }

    /** Dodatek k [besediloGlasu]: poti, za katere je ze znano, da klic z njimi ne dela; [povedan] je v besedilu ze naveden. */
    fun nedelujociKljuci(c: Context, d: ZdravjeTajnice.Dejstva, povedan: Int = 0): String = nedelujoce(c, ZdravjeTajnice.nedelujoce(d), povedan)

    private fun nedelujoce(c: Context): List<Pot> =
        (shramba(c).getString(K_NEDELUJOCE, null) ?: "").split(',').mapNotNull { n -> runCatching { Pot.valueOf(n) }.getOrNull() }

    private fun nedelujoce(c: Context, poti: List<Pot>, povedan: Int = 0): String =
        poti.map(::imePoti).filter { it != povedan }.joinToString { c.getString(it) }
            .let { if (it.isEmpty()) "" else " " + c.getString(R.string.brains_calls_keys_bad_fmt, it) }

    /** Vrstica prvega zaslona, ko glas za klice ni izmerjen: kaj ni znano in kaj ze dokazano ne dela. */
    fun besediloNeizmerjenega(c: Context): String =
        besedilo(c, if (Vzrok.GOVOR_NEIZMERJEN in vzroki(c)) Vzrok.GOVOR_NEIZMERJEN else Vzrok.MOZGANI_NEIZMERJENI) +
            nedelujoce(c, nedelujoce(c))

    /** Besedilo rdece vrstice prvega zaslona: prva NAPAKA (ne prva tezava). */
    fun besediloStanja(c: Context): String? = prvaNapaka(c)?.let { besedilo(c, it) }

    private fun obvesti(c: Context, v: Vzrok): Boolean = objavi(c, ID_OBVESTILA, besedilo(c, v), namenPopravka(c, v))

    /** Dotik obvestila: en korak do popravka vzroka [v]; zeton proti tujim namenom. */
    fun namenPopravka(c: Context, v: Vzrok): Intent =
        zZetonom(c, Intent(c, DialerActivity::class.java).setAction(ODPRI).putExtra(EXTRA_VZROK, v.name))

    private fun zZetonom(c: Context, namen: Intent): Intent = namen.putExtra(AdbKeyWatch.EXTRA_ZETON, AdbKeyWatch.zeton(c))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    /**
     * Skupno obvestilo tajnice (tudi AdbKeyWatch): en dotik do resitve, zeton proti tujim namenom. napaka=true: tajnica ne
     * sprejema klicev - kanal z visoko prednostjo in naslov "Lina ne more sprejemati klicev"; sicer (opomnik) prejsnji kanal
     * "shell" s privzeto pomembnostjo in naslov Lina (slepi pregled n93, 6).
     */
    fun objavi(c: Context, id: Int, tekst: String, namen: Intent, napaka: Boolean = true): Boolean {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false
        val nm = c.getSystemService(NotificationManager::class.java) ?: return false
        // Nov id kanala: obstojecemu kanalu ("shell", privzeta pomembnost) Android pomembnosti ne dovoli zvisati.
        val kanal = if (napaka) KANAL else KANAL_OPOMNIK
        nm.createNotificationChannel(
            if (napaka) NotificationChannel(KANAL, c.getString(R.string.zdravje_kanal), NotificationManager.IMPORTANCE_HIGH)
            else NotificationChannel(KANAL_OPOMNIK, c.getString(R.string.shell_channel), NotificationManager.IMPORTANCE_DEFAULT),
        )
        val pi = PendingIntent.getActivity(c, id, zZetonom(c, namen), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = Notification.Builder(c, kanal)
            .setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(c.getString(if (napaka) R.string.zdravje_naslov else R.string.app_name))
            .setContentText(tekst)
            .setStyle(Notification.BigTextStyle().bigText(tekst))
            .setCategory(if (napaka) Notification.CATEGORY_ERROR else Notification.CATEGORY_REMINDER)
            .setContentIntent(pi)
            .setAutoCancel(true)
            .build()
        return runCatching { nm.notify(id, n) }.isSuccess
    }
}

/** JobScheduler: preverba vsako uro (sistem jo lahko zamakne; zato tudi ob zagonu in vrnitvi v aplikacijo). */
class TajnicaZdravjeJob : JobService() {
    override fun onStartJob(p: JobParameters): Boolean {
        val ac = applicationContext
        Thread({
            runCatching { TajnicaZdravje.preveri(ac) }
            jobFinished(p, false)
        }, "lina-zdravje").start()
        return true
    }

    override fun onStopJob(p: JobParameters): Boolean = false
}
