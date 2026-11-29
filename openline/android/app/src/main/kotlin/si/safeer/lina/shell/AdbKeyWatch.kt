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
import si.safeer.lina.protocol.AdbPairingWatch
import si.safeer.lina.protocol.AdbPairingWatch.Verdict

/**
 * Naloga 89: Android seznanitev Line za brezzicno odpravljanje napak po `adb_allowed_connection_time` (privzeto 7 dni) sam
 * odstrani, povezava je ne podaljsa (AOSP, glej AdbPairingWatch). Lina zato priblizno dan prej opomni, izklop pokaze ob preverbi,
 * izgubo ob prvem neuspelem zagonu lupine (klic, odprtje Line), in v aplikaciji pove, kaj ne dela. Stikalo (privzeto vklopljeno) izklopi samo periodicno preverbo; obvestilo ob
 * dejanski izgubi (AdbPairingRequiredException) ostane. Nic ne vklaplja in ne spreminja nastavitev: samo bere dve nastavitvi.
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
        c.getSystemService(JobScheduler::class.java)?.cancel(ID_NALOGE)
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
        shramba(c).edit().putLong(K_SEZNANJENO, System.currentTimeMillis()).remove(K_ZADNJE).putBoolean(K_IZGUBLJENO, false).apply()
        preklici(c)
        nacrtuj(c)
    }

    /** Uporabnik je sam ustavil lupino in pozabil kljuc: ni kaj opominjati. */
    @Synchronized
    fun pozabi(c: Context) {
        shramba(c).edit().remove(K_SEZNANJENO).remove(K_ZADNJE).putBoolean(K_IZGUBLJENO, false).apply()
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
        if (!vklopljeno(c)) return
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
        Thread({ runCatching { preveri(ac) } }, "lina-adb-kljuc").start()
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

/** JobScheduler: periodicna preverba seznanitve (samo branje nastavitev; nicesar ne vklopi). */
class AdbKeyWatchJob : JobService() {
    override fun onStartJob(p: JobParameters): Boolean {
        val ac = applicationContext
        Thread({
            runCatching { AdbKeyWatch.preveri(ac) }
            jobFinished(p, false)
        }, "lina-adb-kljuc").start()
        return true
    }

    override fun onStopJob(p: JobParameters): Boolean = false
}
