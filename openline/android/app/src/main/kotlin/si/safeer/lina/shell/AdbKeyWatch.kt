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
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import si.safeer.lina.DialerActivity
import si.safeer.lina.R
import si.safeer.lina.protocol.AdbPairingRenewal
import si.safeer.lina.protocol.AdbPairingWatch
import si.safeer.lina.protocol.AdbPairingWatch.Verdict

/**
 * Naloga 89: Android seznanitev Line za brezzicno odpravljanje napak po `adb_allowed_connection_time` (privzeto 7 dni) sam
 * odstrani, povezava je ne podaljsa (AOSP, glej AdbPairingWatch). Lina zato priblizno dan prej opomni, izklop pokaze ob preverbi,
 * izgubo ob prvem neuspelem zagonu lupine (klic, odprtje Line), in v aplikaciji pove, kaj ne dela. Stikalo (privzeto vklopljeno) izklopi samo periodicno preverbo; obvestilo ob
 * dejanski izgubi (AdbPairingRequiredException) ostane. Nastavitev ne spreminja (bere dve). Naloga 94: z vklopljeno obnovo (privzeto)
 * lupina vsakih ~5 dni za najvec nekaj sekund odpre seznanjanje ADB za Linin kljuc (glej obnovi in AdbPairingRenewal).
 * NEPREVERJENO na napravi (app se lokalno ne prevaja).
 */
object AdbKeyWatch {
    private const val SHRAMBA = "adb_kljuc"
    private const val K_VKLOP = "opozorila"
    private const val K_SEZNANJENO = "seznanjeno_ms"
    private const val K_ZADNJE = "zadnje_obvestilo"
    private const val K_IZGUBLJENO = "izgubljeno"
    private const val ID_NALOGE = 8901
    // 7005 ze uporablja LokalniPrehodUpravljalnik (slepi pregled n89, najdba 1): obvestili bi se prepisali.
    private const val ID_OBVESTILA = 7007
    private const val K_ZETON = "zeton_namena"
    const val EXTRA_ZETON = "si.safeer.lina.extra.ZETON_SEZNANITVE"
    private const val KANAL = "shell"
    private const val NASTAVITEV_CAS = "adb_allowed_connection_time"
    private const val NASTAVITEV_BREZZICNO = "adb_wifi_enabled"

    /** Dotik obvestila: DialerActivity zacne ponovno seznanitev (PairingService) ali odpre Brezzicno odpravljanje napak. */
    const val SEZNANI = "si.safeer.lina.SEZNANI_ZNOVA"
    const val BREZZICNO = "si.safeer.lina.ODPRI_BREZZICNO"

    private fun shramba(c: Context) = c.applicationContext.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)

    /**
     * DialerActivity je izvozena: akcijo SEZNANI/BREZZICNO sprejme samo z zetonom, ki ga nosi le Linina PendingIntent
     * (nespremenljiva; tuja aplikacija njene vsebine ne prebere). Slepi pregled n89, najdba 2.
     */
    @Synchronized
    private fun zeton(c: Context): String = shramba(c).getString(K_ZETON, null) ?: java.util.UUID.randomUUID().toString().also {
        shramba(c).edit().putString(K_ZETON, it).apply()
    }

    fun namenJeLinin(c: Context, i: Intent?): Boolean = AdbPairingWatch.acceptsNoticeIntent(i?.getStringExtra(EXTRA_ZETON), zeton(c))

    fun vklopljeno(c: Context): Boolean = shramba(c).getBoolean(K_VKLOP, true)

    fun nastavi(c: Context, vklop: Boolean) {
        shramba(c).edit().putBoolean(K_VKLOP, vklop).apply()
        if (vklop) { nacrtuj(c); return }
        // naloga je skupna z obnovo (naloga 94): ustavi jo sele, ko sta izklopljena oba
        if (!obnovaVklopljena(c)) c.getSystemService(JobScheduler::class.java)?.cancel(ID_NALOGE)
        // opomnik ali izklop izgine s stikalom; obvestilo o dejanski izgubi ostane (slepi pregled 2, 5.3)
        if (!izgubljeno(c)) { preklici(c); shramba(c).edit().remove(K_ZADNJE).apply() }
    }

    /** Android je seznanitev odstranil (ali je potekla); velja do nove seznanitve. */
    fun izgubljeno(c: Context): Boolean = shramba(c).getBoolean(K_IZGUBLJENO, false)

    fun dovoljenoMs(c: Context): Long =
        AdbPairingWatch.allowedMs(runCatching { Settings.Global.getString(c.contentResolver, NASTAVITEV_CAS) }.getOrNull())

    /** Uspesna seznanitev: Android je cas kljuca nastavil zdaj (onPairingResult). */
    @Synchronized
    fun obSeznanitvi(c: Context) {
        // naloga 94: uspesna seznanitev (rocna ali obnova) ponastavi neuspehe obnove
        shramba(c).edit().putLong(K_SEZNANJENO, System.currentTimeMillis()).remove(K_ZADNJE).putBoolean(K_IZGUBLJENO, false)
            .remove(K_NEUSPEH).remove(K_NAPAKE).apply()
        preklici(c)
        nacrtuj(c)
    }

    /** Uporabnik je sam ustavil lupino in pozabil kljuc: ni kaj opominjati. */
    @Synchronized
    fun pozabi(c: Context) {
        shramba(c).edit().remove(K_SEZNANJENO).remove(K_ZADNJE).putBoolean(K_IZGUBLJENO, false)
            // K_ODPRTO ostane: zapiranje morda ni potrjeno, naslednja lupina ga zapre (slepi pregled 94-2, 4)
            .remove(K_POSKUS).remove(K_NEUSPEH).remove(K_NAPAKE).apply()
        preklici(c)
    }

    /**
     * Zagon lupine je vrnil AdbPairingRequiredException. Klice se PRED zapisom paired=false in pod isto kljucavnico kot preveri
     * (slepi pregled 2, 3.1: preveri bi sicer obvestilo o izgubi preklical ali prepisal).
     */
    @Synchronized
    fun obZahteviSeznanitve(c: Context, bilaSeznanjena: Boolean) {
        if (!AdbPairingWatch.notifyOnPairingRequired(bilaSeznanjena, seznanjeno(c), System.currentTimeMillis())) return
        shramba(c).edit().putBoolean(K_IZGUBLJENO, true).apply()
        if (obvesti(c, Verdict.EXPIRED, dejanskaIzguba = true)) shramba(c).edit().putString(K_ZADNJE, AdbPairingWatch.noticeKey(Verdict.EXPIRED, seznanjeno(c))).apply()
    }

    private fun seznanjeno(c: Context): Long = shramba(c).getLong(K_SEZNANJENO, 0L)

    /** Periodicno (12 h, brez omrezja, prezivi ponovni zagon); ze nacrtovane ne nadomesti. */
    fun nacrtuj(c: Context) {
        if (!vklopljeno(c) && !obnovaVklopljena(c)) return
        val js = c.getSystemService(JobScheduler::class.java) ?: return
        if (js.getPendingJob(ID_NALOGE) != null) return
        runCatching {
            js.schedule(
                JobInfo.Builder(ID_NALOGE, ComponentName(c, AdbKeyWatchJob::class.java))
                    .setPeriodic(AdbPairingWatch.PERIOD_MS)
                    .setPersisted(true)
                    .build(),
            )
        }
    }

    /** Ob zagonu aplikacije ali telefona: nacrt in takojsnja preverba (po ponovnem zagonu je brezzicno pogosto izklopljeno). */
    fun obZagonu(c: Context) {
        val ac = c.applicationContext
        nacrtuj(ac)
        // Naloga 94: najprej obnova (uspeh preklice opomnik), nato preverba naloge 89.
        // najprej opomnik (ne caka na obnovo, slepi pregled 94, 7), nato obnova; uspeh opomnik preklice (obSeznanitvi)
        Thread({ runCatching { preveri(ac) }; runCatching { obnovi(ac) } }, "lina-adb-kljuc").start()
    }

    /** Ena preverba; samo branje dveh nastavitev in lastne shrambe. */
    @Synchronized
    fun preveri(c: Context): Verdict {
        val cr = c.contentResolver
        val dejstva = AdbPairingWatch.Facts(
            watchOn = vklopljeno(c),
            paired = ShellLauncher.isPaired(c) && !izgubljeno(c),
            pairedAtMs = seznanjeno(c),
            allowedMs = dovoljenoMs(c),
            // neberljiva ali manjkajoca nastavitev = neznano, ne 'izklopljeno' (slepi pregled 2, 5.2)
            wirelessOn = runCatching { Settings.Global.getInt(cr, NASTAVITEV_BREZZICNO) == 1 }.getOrDefault(true),
            nowMs = System.currentTimeMillis(),
            onWifi = si.safeer.lina.transport.DeviceHealth.isOnWifi(c),
        )
        val v = AdbPairingWatch.verdict(dejstva)
        val zadnje = shramba(c).getString(K_ZADNJE, null)
        if (v == Verdict.QUIET) {
            // izgubljena seznanitev ostane v obvestilu do nove seznanitve
            if (!izgubljeno(c)) { preklici(c); shramba(c).edit().remove(K_ZADNJE).apply() }
        } else if (AdbPairingWatch.shouldNotify(v, dejstva.pairedAtMs, zadnje) && obvesti(c, v)) {
            shramba(c).edit().putString(K_ZADNJE, AdbPairingWatch.noticeKey(v, dejstva.pairedAtMs)).apply()
        }
        return v
    }

    // --- Naloga 94: samodejna obnova lastne seznanitve (AdbPairingRenewal) ---
    private const val K_OBNOVA = "samodejna_obnova"
    private const val K_POSKUS = "obnova_poskus_ms"
    /** Seznanjanje je bilo odprto in zapiranje ni potrjeno: naslednja preverba z zivo lupino ga zapre. */
    private const val K_ODPRTO = "obnova_odprto"
    private const val VRSTA_SEZNANJANJA = "_adb-tls-pairing._tcp"
    private const val K_NEUSPEH = "obnova_neuspeh"
    private const val K_NAPAKE = "obnova_napake"
    private const val TUJE_ISKANJE_MS = 1_500L
    private val obnovaTece = java.util.concurrent.atomic.AtomicBoolean(false)

    fun obnovaVklopljena(c: Context): Boolean = shramba(c).getBoolean(K_OBNOVA, true)

    fun nastaviObnovo(c: Context, vklop: Boolean) {
        shramba(c).edit().putBoolean(K_OBNOVA, vklop).apply()
        if (vklop) nacrtuj(c) else if (!vklopljeno(c)) c.getSystemService(JobScheduler::class.java)?.cancel(ID_NALOGE)
    }

    /** Za Pripravo telefona; null = obnova ne tece (izklop, ni seznanjeno, izgubljeno, Android ne odstranjuje, neznana starost). */
    fun naslednjaObnova(c: Context): Long? {
        // po neuspehu ne obljubljamo datuma (slepi pregled 94, 7): velja opomnik naloge 89
        if (!obnovaVklopljena(c) || !ShellLauncher.isPaired(c) || izgubljeno(c) || shramba(c).getBoolean(K_NEUSPEH, false)) return null
        return AdbPairingRenewal.nextAt(seznanjeno(c), dovoljenoMs(c))?.takeIf { it > 0L }
    }

    /** Lupina tece z odprtim seznanjanjem iz prejsnjega poskusa (zapiranje ni potrjeno): zapri. Klice tudi stopAndWipe. */
    fun zapriOdprto(c: Context, client: ShellClient) {
        if (shramba(c).getBoolean(K_ODPRTO, false) && client.closePairing()) shramba(c).edit().putBoolean(K_ODPRTO, false).apply()
    }

    /**
     * Ce je cas, lupina za nekaj sekund odpre seznanjanje z nakljucnim geslom, Lina se seznani s svojim kljucem na 127.0.0.1,
     * lupina zapre. Uspeh osvezi cas seznanitve (obSeznanitvi); neuspeh nicesar ne pozabi, opomnik naloge 89 ostane.
     * Klici izven glavne niti; hkrati tece najvec ena obnova.
     */
    fun obnovi(c: Context) {
        if (!obnovaTece.compareAndSet(false, true)) return
        try {
            val client = ShellClient(c)
            val ping = client.ping()
            val tece = ping != null
            // zastarelo odprtje zapri samo, ko uporabnik ne seznanja (zapiranje bi prekinilo njegovo, slepi pregled 94-2, 5)
            if (tece && !PairingService.aktivna) zapriOdprto(c, client)
            val cr = c.contentResolver
            val now = System.currentTimeMillis()
            val dejstva = AdbPairingRenewal.Facts(
                enabled = obnovaVklopljena(c),
                paired = ShellLauncher.isPaired(c),
                lost = izgubljeno(c),
                pairedAtMs = seznanjeno(c),
                allowedMs = dovoljenoMs(c),
                // neberljivo tu pomeni NE: vrat brez dokaza o potrjenem omrezju ne odpiramo
                wirelessOn = runCatching { Settings.Global.getInt(cr, NASTAVITEV_BREZZICNO) == 1 }.getOrDefault(false),
                onWifi = si.safeer.lina.transport.DeviceHealth.isOnWifi(c),
                shellRunning = tece,
                // klic v teku ali uporabnik prav zdaj seznanja (slepi pregled 94, 4 in 9)
                busy = ping?.optString("callId").orEmpty().isNotEmpty() || PairingService.aktivna,
                failures = shramba(c).getInt(K_NAPAKE, 0),
                lastAttemptMs = shramba(c).getLong(K_POSKUS, 0L),
                nowMs = now,
            )
            if (AdbPairingRenewal.decide(dejstva) != AdbPairingRenewal.Decision.RENEW) return
            // sistem ima eno nit seznanjanja: tuje odprto seznanjanje (Nastavitve) bi nase prepisalo in zapiranje bi ga ubilo
            if (odkrij(c, TUJE_ISKANJE_MS, ime = null) != null) {
                // trajen tuj oglas bi obnovo tiho ustavil: ne obljubljaj datuma (slepi pregled 94-2, 1)
                shramba(c).edit().putBoolean(K_NEUSPEH, true).apply()
                return
            }
            shramba(c).edit().putLong(K_POSKUS, now).putBoolean(K_ODPRTO, true).commit()
            val izid = runCatching {
                AdbPairingRenewal.run(object : AdbPairingRenewal.Steps {
                    override fun open(secret: AdbPairingRenewal.Secret) = client.openPairing(secret)
                    override fun findPort(secret: AdbPairingRenewal.Secret, timeoutMs: Long) = odkrij(c, timeoutMs, secret.name)
                    // »Pozabi« med obnovo: ne seznani na novo (slepi pregled 94-2, 7); rok, ker libadb pair() roka morda nima (94-2, 3)
                    override fun pair(port: Int, secret: AdbPairingRenewal.Secret) =
                        ShellLauncher.isPaired(c) && zRokom(AdbPairingRenewal.WINDOW_MS) { ShellLauncher.pair(c, port, secret.password) }
                    override fun close() = zapriOdprto(c, client)
                }, AdbPairingRenewal.newSecret(java.security.SecureRandom()))
            }.getOrNull()
            if (izid != AdbPairingRenewal.Outcome.RENEWED) {
                shramba(c).edit().putBoolean(K_NEUSPEH, true).putInt(K_NAPAKE, shramba(c).getInt(K_NAPAKE, 0) + 1).apply()
            }
            // brez gesla in vrat v dnevniku
            android.util.Log.i("AdbKeyWatch", "obnova seznanitve: ${izid ?: "napaka"}")
        } finally {
            obnovaTece.set(false)
        }
    }

    /**
     * mDNS kot PairingService. ime = null: ali kdorkoli oglasuje seznanjanje (vrne 0). Sicer samo nasa storitev, razresena na
     * naslov TEGA telefona (ponarejen SRV z drugega racunalnika zavrnemo, slepi pregled 94, 5); vrnemo samo vrata, seznanitev gre na 127.0.0.1.
     */
    @Suppress("DEPRECATION")
    private fun odkrij(c: Context, rokMs: Long, ime: String?): Int? {
        val nsd = c.getSystemService(android.net.nsd.NsdManager::class.java) ?: return null
        val vrata = java.util.concurrent.atomic.AtomicInteger(-1)
        val razreseno = java.util.concurrent.atomic.AtomicBoolean(false)
        val konec = java.util.concurrent.CountDownLatch(1)
        val iskanje = object : android.net.nsd.NsdManager.DiscoveryListener {
            override fun onServiceFound(info: android.net.nsd.NsdServiceInfo) {
                if (ime == null) { vrata.set(0); konec.countDown(); return }
                if (info.serviceName != ime || !razreseno.compareAndSet(false, true)) return
                nsd.resolveService(info, object : android.net.nsd.NsdManager.ResolveListener {
                    override fun onServiceResolved(r: android.net.nsd.NsdServiceInfo) {
                        if (r.serviceName == ime && jeLokalen(r.host)) vrata.set(r.port)
                        konec.countDown()
                    }
                    override fun onResolveFailed(r: android.net.nsd.NsdServiceInfo, napaka: Int) { konec.countDown() }
                })
            }
            override fun onStartDiscoveryFailed(t: String, napaka: Int) { konec.countDown() }
            override fun onStopDiscoveryFailed(t: String, napaka: Int) = Unit
            override fun onDiscoveryStarted(t: String) = Unit
            override fun onDiscoveryStopped(t: String) = Unit
            override fun onServiceLost(info: android.net.nsd.NsdServiceInfo) = Unit
        }
        nsd.discoverServices(VRSTA_SEZNANJANJA, android.net.nsd.NsdManager.PROTOCOL_DNS_SD, iskanje)
        try {
            konec.await(rokMs, java.util.concurrent.TimeUnit.MILLISECONDS)
        } finally {
            runCatching { nsd.stopServiceDiscovery(iskanje) }
        }
        return vrata.get().takeIf { it >= 0 }
    }

    /** Izvede v loceni niti; po roku vrne false (visea nit ostane, obnova pa se ne zaklene za vedno). */
    private fun zRokom(rokMs: Long, delo: () -> Unit): Boolean {
        val izvajalec = java.util.concurrent.Executors.newSingleThreadExecutor { r -> Thread(r, "lina-obnova-pair").apply { isDaemon = true } }
        return try {
            runCatching { izvajalec.submit(delo).get(rokMs, java.util.concurrent.TimeUnit.MILLISECONDS) }.isSuccess
        } finally {
            izvajalec.shutdownNow()
        }
    }

    private fun jeLokalen(a: java.net.InetAddress?): Boolean =
        a != null && (a.isLoopbackAddress || runCatching { java.net.NetworkInterface.getByInetAddress(a) != null }.getOrDefault(false))

    private fun preklici(c: Context) {
        c.getSystemService(NotificationManager::class.java)?.cancel(ID_OBVESTILA)
    }

    /** dejanskaIzguba: adbd je kljuc zavrnil; sicer je EXPIRED samo izracun ure in besedilo izgube ne trdi. */
    private fun obvesti(c: Context, v: Verdict, dejanskaIzguba: Boolean = false): Boolean {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false
        val nm = c.getSystemService(NotificationManager::class.java) ?: return false
        nm.createNotificationChannel(NotificationChannel(KANAL, c.getString(R.string.shell_channel), NotificationManager.IMPORTANCE_DEFAULT))
        val (besedilo, dejanje) = when (v) {
            Verdict.EXPIRED -> c.getString(if (dejanskaIzguba) R.string.adbkey_lost else R.string.adbkey_expired) to SEZNANI
            Verdict.EXPIRES_SOON -> c.getString(R.string.adbkey_soon) to SEZNANI
            Verdict.UNKNOWN_AGE -> c.getString(R.string.adbkey_unknown) to SEZNANI
            Verdict.WIRELESS_OFF -> c.getString(R.string.adbkey_wireless_off) to BREZZICNO
            Verdict.QUIET -> return false
        }
        val namen = Intent(c, DialerActivity::class.java).setAction(dejanje).putExtra(EXTRA_ZETON, zeton(c)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pi = PendingIntent.getActivity(c, ID_OBVESTILA, namen, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = Notification.Builder(c, KANAL)
            .setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(c.getString(R.string.app_name))
            .setContentText(besedilo)
            .setStyle(Notification.BigTextStyle().bigText(besedilo))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .build()
        return runCatching { nm.notify(ID_OBVESTILA, n) }.isSuccess
    }
}

/** JobScheduler: periodicna preverba seznanitve in (naloga 94) samodejna obnova, ki za nekaj sekund odpre seznanjanje ADB. */
class AdbKeyWatchJob : JobService() {
    override fun onStartJob(p: JobParameters): Boolean {
        val ac = applicationContext
        Thread({
            runCatching { AdbKeyWatch.preveri(ac) }
            runCatching { AdbKeyWatch.obnovi(ac) }
            jobFinished(p, false)
        }, "lina-adb-kljuc").start()
        return true
    }

    override fun onStopJob(p: JobParameters): Boolean = false
}
