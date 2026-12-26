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
import si.safeer.lina.protocol.ZdravjeTajnice.Google
import si.safeer.lina.protocol.ZdravjeTajnice.Kljuc
import si.safeer.lina.protocol.ZdravjeTajnice.Pot
import si.safeer.lina.protocol.ZdravjeTajnice.Stanje
import si.safeer.lina.protocol.ZdravjeTajnice.Vzrok
import si.safeer.lina.samostojna.GoogleOAuth
import si.safeer.lina.samostojna.GoogleZetonOsvezevalnik
import si.safeer.lina.samostojna.Ponudnik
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
    private val preverbe = si.safeer.lina.protocol.EnaPreverbaNaenkrat()
    private const val K_ZADNJE = "zadnje_obvestilo"
    private const val K_ZADNJA = "zadnja_preverba"
    private const val K_GOOGLE_ROK = "google_rok"
    private const val K_ZAVRNJEN_KLJUC = "live_zavrnjen_kljuc" // odtis kljuca, ne vrednost
    private const val K_ZAVRNJEN_VERTEX = "live_zavrnjen_vertex"
    private const val ID_NALOGE = 9301
    private const val ID_OBVESTILA = 9301
    const val KANAL = "zdravje_tajnice"
    private const val PO_ZAGONU_MS = 60_000L
    private const val KANAL_OPOMNIK = "shell"
    const val ODPRI = "si.safeer.lina.ODPRI_ZDRAVJE"
    const val EXTRA_VZROK = "si.safeer.lina.extra.VZROK"

    private fun shramba(c: Context) = c.applicationContext.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)

    /** Zadnje izmerjeno skupno stanje za prvi zaslon; brez meritve NEZNANO (nikoli zeleno na pamet). */
    fun skupno(c: Context): Stanje =
        runCatching { Stanje.valueOf(shramba(c).getString(K_SKUPNO, null) ?: "") }.getOrDefault(Stanje.NEZNANO)

    fun vzroki(c: Context): List<Vzrok> = (shramba(c).getString(K_VZROKI, "") ?: "").split(',')
        .mapNotNull { n -> runCatching { Vzrok.valueOf(n) }.getOrNull() }

    /** Tablica brez telefonije: sistem vloge za klice nima, zato Lina tam klicev ne sprejema in to ni napaka. */
    fun imaKlice(c: Context): Boolean =
        runCatching { c.getSystemService(RoleManager::class.java).isRoleAvailable(RoleManager.ROLE_DIALER) }.getOrDefault(true)

    fun adb(c: Context): Adb = runCatching { Adb.valueOf(shramba(c).getString(K_ADB, null) ?: "") }.getOrDefault(Adb.NEZNANO)

    /** Po prijavi Google: rok osvezitvenega zetona (ce ga Google pove). Preverbo sprozi poPripravljenemProjektu (projekt je shranjen kasneje). */
    fun poPrijaviGoogle(c: Context, osvezitveniPotecePoS: Long?) {
        val e = shramba(c).edit()
        if (osvezitveniPotecePoS != null) e.putLong(K_GOOGLE_ROK, System.currentTimeMillis() + osvezitveniPotecePoS * 1000) else e.remove(K_GOOGLE_ROK)
        e.apply()
    }

    /** Slepi pregled n93 (3): projekt Google je shranjen - sele zdaj preverba vidi popolno prijavo in rdece izgine. */
    fun poPripravljenemProjektu(c: Context) {
        // Uspesna prijava je izmerjena veljavnost: lepljiva ZAVRNJENO + NEZNANO ne sme ohraniti rdecega (svetovalec n93).
        shramba(c).edit().putString(K_GOOGLE, Google.VELJA.name).remove(K_ZAVRNJEN_VERTEX).apply()
        vOzadju(c)
    }

    /** Slepi pregled n93 (2): uspesna seznanitev ali zagon lupine - kljuc velja, rdece in obvestilo izgineta takoj. */
    fun poSeznanitvi(c: Context) {
        shramba(c).edit().putString(K_ADB, Adb.VELJA.name).apply()
        vOzadju(c)
    }

    /** Zvok klica tece (ShellLauncher.ensureRunning, vse poti zagona): obvestilo, da ne tece, izgine takoj. */
    fun poZagonuZvoka(c: Context) {
        if (Vzrok.ZVOK_KLICA_NE_TECE in vzroki(c)) poSeznanitvi(c)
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

    /** Ena preverba naenkrat: ce ze tece, se nova ne zacne (slepi pregled n93, 7); obIzidu tece v vsakem primeru. */
    private fun vOzadju(c: Context, obIzidu: () -> Unit = {}) {
        val ac = c.applicationContext
        // slepi pregled 113-2 in CodeRabbit 113b-3: zahteva med tekom (npr. druga zavrnitev poti) se ne izgubi, tudi tik pred
        // koncem delavca - pravilo in preizkus v EnaPreverbaNaenkrat (protocol)
        if (!preverbe.zahtevaj()) { obIzidu(); return }
        Thread({
            preverbe.teci { runCatching { preveri(ac) }.onFailure { Log.w(TAG, "preverba", it) } }
            obIzidu()
        }, "lina-zdravje").start()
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

    @Synchronized
    fun preveri(c: Context): Stanje {
        val vertex = si.safeer.lina.asistent.SkupniKljuci.aktivniPonudnik(c) == Ponudnik.VERTEX
        val prejGoogle = runCatching { Google.valueOf(shramba(c).getString(K_GOOGLE, null) ?: "") }.getOrDefault(Google.NEZNANO)
        // NALOGA-105/113: klic (Gemini Live) vedno najprej poskusi Vertex, nato kljuc Gemini - prijavo Google merimo neodvisno od
        // aktivnega ponudnika asistentke, enako kot klic (osvezitev zetona, brezplacno)
        val kljucGemini = kljucGemini(c)
        val klici = imaKlice(c)
        val d = ZdravjeTajnice.Dejstva(
            vertex = vertex,
            google = ZdravjeTajnice.ohrani(prejGoogle, google(c)),
            googleRokMs = shramba(c).getLong(K_GOOGLE_ROK, 0L),
            kljucGemini = kljucGemini,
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
            .putString(K_GOOGLE, d.google.name)
            .putString(K_NAPAKA, ZdravjeTajnice.prvaNapaka(tezave)?.name ?: "")
            .putString(K_NADOMESTEK, ZdravjeTajnice.nadomestek(d)?.name ?: "")
            .putLong(K_ZADNJA, d.zdajMs)
            .apply()
        if (vzrok == null) {
            preklici(c)
            shramba(c).edit().remove(K_ZADNJE).apply()
        } else if (ZdravjeTajnice.najObvesti(vzrok, zadnje) && obvesti(c, vzrok)) {
            shramba(c).edit().putString(K_ZADNJE, vzrok.name).apply()
        }
        return skupno
    }

    /**
     * NALOGA-105: kljuc Gemini tako, kot ga uporabi klic (LokalniPrehodUpravljalnik, GeminiLiveOdjemalec: samo oblika kljuca Google
     * API). NALOGA-113: brez izlocitev asistentke (IzlocitveKljucev) - klic jih ne bere in kljuc vseeno poskusi; izlocitev asistentke
     * bi pokazala rdece, ceprav klic dela. Kljuc.IZLOCEN = kljuc je zavrnil streznik Live (poIzidu), do spremembe kljuca.
     */
    private fun kljucGemini(c: Context): Kljuc {
        val v = kljucGeminiVrednost(c) ?: return Kljuc.NI
        // slepi pregled 113 (1): kljuc, ki ga je streznik Live zavrnil (pred setupComplete), je IZLOCEN do spremembe kljuca
        return if (shramba(c).getString(K_ZAVRNJEN_KLJUC, null) == si.safeer.lina.samostojna.UsmerjanjeObrata.odtis(v)) Kljuc.IZLOCEN else Kljuc.VELJA
    }

    private fun kljucGeminiVrednost(c: Context): String? =
        runCatching { si.safeer.lina.asistent.SkupniKljuci.shrambaZaPonudnika(c, Ponudnik.GEMINI).preberi()?.izpostavi() }.getOrNull()
            ?.takeIf { si.safeer.lina.samostojna.live.jeKljucGoogleApi(it) }

    /**
     * NALOGA-113: izid poti klica (GeminiLiveOdjemalec.naIzidPoti) - kar klic res dozivi, ne izlocitve asistentke. Zavrnitev takoj
     * sprozi preverbo (rdece in obvestilo), sprejem jo pobrise. Zastavica kljuca ostane, dokler kljuca klic ne poskusi znova
     * (pri delujocem Vertexu zdravje pove »prek prijave Google, ker kljuc Gemini ne deluje« - resnicno za zadnji izmerjeni izid).
     */
    fun poIzidu(c: Context, pot: si.safeer.lina.samostojna.live.PotLive, sprejeta: Boolean, odtisKljuca: String?) {
        val s = shramba(c)
        val k = if (pot == si.safeer.lina.samostojna.live.PotLive.API_KLJUC) K_ZAVRNJEN_KLJUC else K_ZAVRNJEN_VERTEX
        // sprejem brez prejsnje zavrnitve: nic za spremeniti (brez preverbe ob vsakem klicu)
        if (sprejeta && !s.contains(k)) return
        val e = s.edit()
        when (pot) {
            si.safeer.lina.samostojna.live.PotLive.API_KLJUC -> {
                // CodeRabbit 113b-5: odtis kljuca, ki ga je klic poskusil (ne kljuca v shrambi zdaj); sprejem pobrise samo istega
                val prej = s.getString(K_ZAVRNJEN_KLJUC, null)
                val zdaj = ZdravjeTajnice.zavrnjenKljucPoIzidu(prej, odtisKljuca, sprejeta)
                if (zdaj == prej) return
                if (zdaj == null) e.remove(K_ZAVRNJEN_KLJUC) else e.putString(K_ZAVRNJEN_KLJUC, zdaj)
            }
            si.safeer.lina.samostojna.live.PotLive.VERTEX -> if (sprejeta) e.remove(K_ZAVRNJEN_VERTEX) else e.putBoolean(K_ZAVRNJEN_VERTEX, true)
        }
        e.apply()
        // zavrnitev: rdece takoj; sprejem po zavrnitvi: rdece in obvestilo izgineta takoj
        vOzadju(c)
    }

    private fun google(c: Context): Google {
        val o = GoogleZetonOsvezevalnik(si.safeer.lina.asistent.SkupniKljuci.shrambaZaPonudnika(c, Ponudnik.VERTEX), si.safeer.lina.asistent.AndroidPrenos())
        if (!o.prijavljen() || si.safeer.lina.asistent.GoogleShramba(c).projekt() == null) return Google.NI_PRIJAVLJEN
        // NALOGA-113: Vertex Live je klic zavrnil (npr. projekt brez API) - za klic prijava ne deluje, ne glede na osvezitev zetona
        // (tudi brez omrezja ne NEZNANO/zeleno; slepi pregled 113-2)
        if (shramba(c).getBoolean(K_ZAVRNJEN_VERTEX, false)) return Google.ZAVRNJENO
        return when (o.preveri()) {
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
            Vzrok.PRIJAVA_GOOGLE_KMALU -> R.string.zdravje_google_kmalu
            Vzrok.KLJUC_GEMINI_NE_DELUJE -> R.string.zdravje_kljuc_gemini
            Vzrok.MOZGANI_NISO_NASTAVLJENI -> R.string.zdravje_mozgani
            Vzrok.MOZGANI_NEIZMERJENI -> R.string.zdravje_mozgani_neizmerjeni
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

    /** NALOGA-105: zelena vrstica prvega zaslona »Lina sprejema klice prek nadomestka (X), ker Y ne deluje«. */
    fun besediloNadomestka(c: Context): String? {
        val (prek, glavna) = when (nadomestek(c) ?: return null) {
            Pot.KLJUC_GEMINI -> R.string.zdravje_pot_gemini to R.string.zdravje_pot_google
            Pot.VERTEX -> R.string.zdravje_pot_google to R.string.zdravje_pot_gemini
        }
        return c.getString(R.string.zdravje_nadomestek, c.getString(prek), c.getString(glavna))
    }

    /** Besedilo rdece vrstice prvega zaslona: prva NAPAKA (ne prva tezava). */
    fun besediloStanja(c: Context): String? = prvaNapaka(c)?.let { besedilo(c, it) }

    private fun obvesti(c: Context, v: Vzrok): Boolean =
        objavi(c, ID_OBVESTILA, besedilo(c, v), Intent(c, DialerActivity::class.java).setAction(ODPRI).putExtra(EXTRA_VZROK, v.name))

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
        namen.putExtra(AdbKeyWatch.EXTRA_ZETON, AdbKeyWatch.zeton(c)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pi = PendingIntent.getActivity(c, id, namen, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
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
