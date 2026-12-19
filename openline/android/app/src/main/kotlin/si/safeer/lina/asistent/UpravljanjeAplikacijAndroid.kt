/*
 * Lina: upravljanje aplikacij na telefonu (NALOGA-114a), gostitelj na Androidu. Jedro (zanka, vrata dejanj, ukazi, znanje) je v
 * modulu samostojna, paket si.safeer.lina.samostojna.mika (po zgledu projekta Mika, Apache-2.0; glej NOTICE v tisti mapi).
 */
package si.safeer.lina.asistent

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.telecom.TelecomManager
import java.security.SecureRandom
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import si.safeer.lina.R
import si.safeer.lina.samostojna.mika.ZankaUpravljanja
import si.safeer.lina.samostojna.mika.Dejanje
import si.safeer.lina.samostojna.mika.DrevoZaslona
import si.safeer.lina.samostojna.mika.IzidUpravljanja
import si.safeer.lina.samostojna.mika.PorociloUpravljanja
import si.safeer.lina.samostojna.mika.Smer
import si.safeer.lina.samostojna.mika.OdgovorPotrditve
import si.safeer.lina.samostojna.mika.Potrditev
import si.safeer.lina.samostojna.mika.Tveganje
import si.safeer.lina.samostojna.mika.UkaziAdb
import si.safeer.lina.samostojna.mika.Zaslon
import si.safeer.lina.samostojna.mika.ZaslonVir
import si.safeer.lina.shell.GatewayAdbManager
import si.safeer.lina.shell.ShellLauncher

/** Stikalo »Lina sme upravljati aplikacije« (lastnik 30. 11. 2026: privzeto VKLOPLJENO); izklop velja takoj (zanka ga bere ob vsakem koraku). */
object UpravljanjeAplikacij {
    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences("lina_aplikacije", Context.MODE_PRIVATE)
    fun vklopljeno(c: Context): Boolean = prefs(c).getBoolean("vklopljen", true)
    fun nastavi(c: Context, vklop: Boolean) {
        prefs(c).edit().putBoolean("vklopljen", vklop).apply()
        if (!vklop) tekoca.get()?.ustavi()
    }

    /** Ena zanka za ves proces (ne na pogled: ob ponovni ustvaritvi aktivnosti bi sicer tekli dve; slepi pregled 114a, 6). */
    val tekoca = AtomicReference<ZankaUpravljanja?>(null)
    /**
     * Pregled 0251 NIZKO-1 in SREDNJE-1: nov ukaz, ki ga tekoca zanka ne sprejme vec (ustavljena ali se ravno konca), pocaka na konec
     * te zanke in zacne novo (ustavitev velja do novega ukaza). Hrani se en, zadnji ukaz.
     */
    val naslednja = AtomicReference<si.safeer.lina.samostojna.Odgovor.UpravljajAplikacijo?>(null)
    /** Orodje je na voljo asistentki: stikalo vklopljeno IN lupina ADB seznanjena (sicer zaslona ni mogoce brati). */
    fun naVoljo(c: Context): Boolean = vklopljeno(c) && ShellLauncher.isPaired(c)
    /** Znanje velja samo za sistemsko aplikacijo z istim imenom paketa. */
    fun sistemska(c: Context, paket: String): Boolean = runCatching {
        (c.packageManager.getApplicationInfo(paket, 0).flags and android.content.pm.ApplicationInfo.FLAG_SYSTEM) != 0
    }.getOrDefault(false)
    fun klicTece(c: Context): Boolean = runCatching { c.getSystemService(TelecomManager::class.java).isInCall }.getOrDefault(true)
}

/**
 * Zaslon prek Linine lupine ADB (uid shell, seznanitev NALOGA-94). Uporablja SAMO openStream na skupnem upravljalniku; povezave nikoli
 * ne prekine (na njej tece tudi lupina zvoka klicev). Med klicem in brez Wi-Fi ne bere in ne izvaja nicesar.
 */
class AdbZaslonVir(c: Context, private val ustavljeno: () -> Boolean) : ZaslonVir {
    private val k = c.applicationContext
    private val nakljucno = SecureRandom()

    private fun povezava(): GatewayAdbManager? {
        if (!ShellLauncher.isPaired(k) || UpravljanjeAplikacij.klicTece(k)) return null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) org.lsposed.hiddenapibypass.HiddenApiBypass.addHiddenApiExemptions("L")
        val adb = GatewayAdbManager.get(k)
        if (!adb.isConnected) {
            if (!si.safeer.lina.transport.DeviceHealth.isOnWifi(k)) return null
            runCatching { adb.autoConnect(k, 8_000L) }
        }
        return if (adb.isConnected) adb else null
    }

    /** Izpis ukaza, omejen po velikosti in casu; Ustavi prekine branje. */
    private fun ukaz(cmd: String, najvecBajtov: Int, rokMs: Long): String? {
        val adb = povezava() ?: return null
        // Ustavi med ponovno povezavo (autoConnect do 8 s): ukaz se ne sme več začeti (CodeRabbit 114a, 1).
        if (ustavljeno()) return null
        val tok = runCatching { adb.openStream("shell:$cmd") }.getOrNull() ?: return null
        return try {
            val vhod = tok.openInputStream()
            val izhod = java.io.ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            val zacetek = System.currentTimeMillis()
            while (System.currentTimeMillis() - zacetek < rokMs && !ustavljeno() && izhod.size() < najvecBajtov) {
                val na = runCatching { vhod.available() }.getOrDefault(0)
                if (na <= 0) {
                    if (tok.isClosed) break
                    Thread.sleep(30)
                    continue
                }
                val n = vhod.read(buf, 0, minOf(buf.size, najvecBajtov - izhod.size()))
                if (n < 0) break
                izhod.write(buf, 0, n)
            }
            izhod.toString(Charsets.UTF_8.name())
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt(); null
        } catch (e: Exception) {
            null
        } finally {
            runCatching { tok.close() }
        }
    }

    override fun preberi(): Zaslon? {
        val ime = ByteArray(12).also { nakljucno.nextBytes(it) }.joinToString("") { "%02x".format(it) }
        val izpis = ukaz(UkaziAdb.branje(ime), DrevoZaslona.NAJVEC_BAJTOV, 15_000L) ?: return null
        return DrevoZaslona.razclenji(izpis)
    }

    override fun izvedi(ukaz: String): Boolean = ukaz(ukaz, 4096, 10_000L)?.contains("LINA-OK") == true

    override fun paketVOspredju(): String? = ukaz(UkaziAdb.OKNO_V_OSPREDJU, 8192, 8_000L)?.let { UkaziAdb.paketIzDumpsys(it) }
}

/**
 * Obvestilo med upravljanjem: »Ustavi« je vedno dosegljiv (tudi, ko je v ospredju druga aplikacija), potrditve tveganih dejanj so
 * gumba Dovoli / Zavrni na obvestilu. Sprejemnik ni izvožen (samo naši PendingIntenti); vsaka potrditev ima svoj žeton in velja enkrat.
 * Brez odgovora v [ROK_POTRDITVE_MS] = NE.
 */
/** Izid odgovora z zaslona Line; ZAKLENJENO samo, ko je zeton veljaven in je zavrnitev zaradi zaklepa. */
enum class IzidOdgovora { SPREJET, NI_VPRASANJA, ZAKLENJENO }

class ObvestiloUpravljanja(c: Context, private val opis: String, private val obUstavi: () -> Unit) {
    private val k = c.applicationContext
    private val nm = k.getSystemService(NotificationManager::class.java)
    private val nakljucno = SecureRandom()
    private val akcija = k.packageName + ".UPRAVLJANJE_APLIKACIJ"
    private val cakajoca = AtomicReference<Pair<String, CountDownLatch>?>(null)
    @Volatile private var odobreno: String? = null
    private val sejaZeton = zeton()
    @Volatile private var potekel = false
    /** Opis cakajoce potrditve za zaslon Line (sestavi ga koda, ne model). */
    @Volatile var cakajocOpis: String = ""
        private set

    /** 0.2.44 Z7: zadnje vprasanje je poteklo brez odgovora. */
    fun potekloCakanje(): Boolean = potekel

    /** 0.2.44 V2: odgovor z zaslona Line. Odobritev velja samo z istim zetonom in pri odklenjeni napravi. */
    fun zetonVeljaven(zeton: String): Boolean = cakajoca.get()?.first == zeton

    fun odgovoriIzZaslona(zeton: String, da: Boolean, odklenjena: Boolean): IzidOdgovora {
        // N4: najprej zeton (poteklo ali zamenjano vprasanje), sele nato zaklep - sicer zaklenjen telefon prekrije pravi vzrok
        val (z, l) = cakajoca.get() ?: return IzidOdgovora.NI_VPRASANJA
        if (z != zeton) return IzidOdgovora.NI_VPRASANJA
        if (da) {
            if (!OdgovorPotrditve.smeOdobriti(OdgovorPotrditve.Vir.ZASLON_LINE, odklenjena, Tveganje.NEZNANO)) return IzidOdgovora.ZAKLENJENO
            odobreno = z
        }
        l.countDown()
        return IzidOdgovora.SPREJET
    }

    /** Zeton vprasanja, ki trenutno caka (null = ni vprasanja). */
    fun cakajociZeton(): String? = cakajoca.get()?.first

    /** 0.2.51: nov cilj zapre TO vprasanje brez odobritve (zanka ne caka do roka); novejse vprasanje ostane (pregled 0251 NIZKO-2). */
    fun preklici(zeton: String) { cakajoca.get()?.let { (z, l) -> if (z == zeton) l.countDown() } }

    private fun zeton() = ByteArray(16).also { nakljucno.nextBytes(it) }.joinToString("") { "%02x".format(it) }

    private val sprejemnik = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.getStringExtra(SEJA) != sejaZeton) return
            when (intent.getStringExtra(DEJANJE)) {
                "ustavi" -> { obUstavi(); cakajoca.get()?.second?.countDown() }
                // 0.2.44 V2: »da« z obvestila ne velja (gumb sprozi vsaka aplikacija z dostopom do obvestil); odobri se v PotrditevDejanjaActivity.
                "ne" -> cakajoca.get()?.let { (z, l) -> if (intent.getStringExtra(ZETON) == z) l.countDown() }
            }
        }
    }

    fun zacni() {
        nm?.createNotificationChannel(NotificationChannel(KANAL, k.getString(R.string.app_ctrl_channel), NotificationManager.IMPORTANCE_HIGH))
        // Lastnik je blokiral samo ta kanal: brez vidnega Ustavi in potrditev zanka ne sme teči (CodeRabbit 114a, 3).
        check(obvestilaDovoljena(k)) { "kanal obvestil blokiran" }
        val filter = IntentFilter(akcija)
        if (Build.VERSION.SDK_INT >= 33) k.registerReceiver(sprejemnik, filter, Context.RECEIVER_NOT_EXPORTED)
        else k.registerReceiver(sprejemnik, filter, null, null)
        pokaziTek()
    }

    /** Konec: sprejemnik odjavljen, obvestilo z gumbi zamenja poročilo (vidno, tudi če se je pogled Line medtem zaprl). */
    fun koncaj(porocilo: String?) {
        runCatching { k.unregisterReceiver(sprejemnik) }
        cakajoca.getAndSet(null)?.second?.countDown()
        PotrditevDejanjaActivity.zapri()
        nm?.cancel(ID)
        if (porocilo != null) nm?.notify(ID, Notification.Builder(k, KANAL).setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(k.getString(R.string.app_ctrl_channel)).setContentText(porocilo)
            .setStyle(Notification.BigTextStyle().bigText(porocilo)).setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE).build())
    }

    /** Vsak gumb svoja koda zahteve: PendingIntent enakost ne upošteva dodatkov, star gumb tako ne dobi novega žetona (slepi pregled 114a, 8). */
    private fun namen(dejanje: String, zeton: String, koda: Int): PendingIntent = PendingIntent.getBroadcast(
        k, koda,
        Intent(akcija).setPackage(k.packageName).putExtra(SEJA, sejaZeton).putExtra(DEJANJE, dejanje).putExtra(ZETON, zeton),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** Potrditev se odpre na zaslonu Line (neizvozena aktivnost); obvestilo samo vodi tja, odobriti ne more. */
    private fun odpriPotrditev(zeton: String): PendingIntent = PendingIntent.getActivity(
        k, nakljucno.nextInt(),
        Intent(k, PotrditevDejanjaActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(ZETON, zeton),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun gumbUstavi() = Notification.Action.Builder(null, k.getString(R.string.app_ctrl_stop), namen("ustavi", "", nakljucno.nextInt())).build()

    private fun pokaziTek() {
        val o = Notification.Builder(k, KANAL).setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(k.getString(R.string.app_ctrl_running, opis.take(80)))
            .setOngoing(true).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE)
            .addAction(gumbUstavi()).build()
        nm?.notify(ID, o)
    }

    /** Blokira nit zanke do odgovora (ali Ustavi ali roka). Na glavni niti ne klicati. */
    fun potrdi(p: Potrditev): Boolean = vprasaj(
        k.getString(R.string.app_ctrl_confirm_text, k.getString(tveganje(p.tveganje)), p.paket, opisDejanja(p)),
        // besedilo vnosa (lahko geslo ali koda) samo v oknu Line; obvestilo vidijo poteg in poslusalci obvestil (pregled opomb 0.2.45)
        k.getString(R.string.app_ctrl_confirm_text, k.getString(tveganje(p.tveganje)), p.paket, opisDejanja(p, skrijVnos = true)),
    )

    /** 0.2.51 (pregled 0250, 10): na polovici meje isto vprasanje kot potrditev (zeton, zaslon Line); brez odgovora = ne. */
    fun nadaljuj(koraki: Int, ms: Long): Boolean = k.getString(R.string.app_ctrl_half_text, koraki, (ms / 1000).toInt()).let { vprasaj(it, it) }

    private fun vprasaj(besedilo: String, zaObvestilo: String): Boolean {
        val z = zeton()
        val l = CountDownLatch(1)
        odobreno = null
        potekel = false
        val par = z to l
        // ECC #6: opis pred zetonom, da zaslon potrditve nikoli ne vidi novega zetona brez opisa
        cakajocOpis = besedilo
        cakajoca.set(par)
        val o = Notification.Builder(k, KANAL).setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(k.getString(R.string.app_ctrl_confirm_title))
            .setContentText(zaObvestilo).setStyle(Notification.BigTextStyle().bigText(zaObvestilo))
            .setOngoing(true).setVisibility(Notification.VISIBILITY_PRIVATE).setCategory(Notification.CATEGORY_REMINDER)
            .addAction(Notification.Action.Builder(null, k.getString(R.string.app_ctrl_open_confirm), odpriPotrditev(z)).build())
            .addAction(Notification.Action.Builder(null, k.getString(R.string.app_ctrl_deny), namen("ne", z, nakljucno.nextInt())).build())
            .addAction(gumbUstavi()).build()
        aktivna.set(this)
        // ECC A7: ce prikaz obvestila vrze, vprasanje ne sme ostati odprto
        val pravocasno = try {
            nm?.notify(ID, o)
            try { l.await(ROK_POTRDITVE_MS, TimeUnit.MILLISECONDS) } catch (e: InterruptedException) { Thread.currentThread().interrupt(); false }
        } finally {
            cakajoca.compareAndSet(par, null)
            aktivna.compareAndSet(this, null)
            cakajocOpis = ""
            PotrditevDejanjaActivity.zapri()
        }
        // Žeton velja enkrat: po odgovoru se zamenja, star gumb na obvestilu ne potrdi naslednjega dejanja.
        val da = pravocasno && odobreno == z
        potekel = !pravocasno
        odobreno = null
        pokaziTek()
        return da
    }

    /** Opis dejanja za lastnika: sestavi ga koda (vrsta dejanja + napis cilja z zaslona, skrajšan), ne model. */
    private fun opisDejanja(p: Potrditev, skrijVnos: Boolean = false): String {
        val cilj = DrevoZaslona.enaVrstica(p.cilj).take(60)
        // Besedila iz virov v jeziku vmesnika (CodeRabbit 114a, 5).
        return when (val d = p.dejanje) {
            is Dejanje.Tap -> k.getString(R.string.app_ctrl_act_tap, cilj)
            is Dejanje.Vnos -> k.getString(R.string.app_ctrl_act_input, if (skrijVnos) "•••• (${d.besedilo.length})" else OdgovorPotrditve.prikazVnosa(d.besedilo), cilj)
            is Dejanje.Odpri -> k.getString(R.string.app_ctrl_act_open, d.paket)
            is Dejanje.Drsi -> k.getString(R.string.app_ctrl_act_scroll, k.getString(when (d.smer) {
                Smer.GOR -> R.string.app_ctrl_dir_up
                Smer.DOL -> R.string.app_ctrl_dir_down
                Smer.LEVO -> R.string.app_ctrl_dir_left
                Smer.DESNO -> R.string.app_ctrl_dir_right
            }))
            is Dejanje.Nazaj -> k.getString(R.string.app_ctrl_act_back)
            is Dejanje.Konec -> "" // konec nikoli ne gre v potrditev (ZankaUpravljanja)
        }
    }

    companion object {
        /** Trenutno vprasanje lastniku (ena zanka za ves proces); bere ga PotrditevDejanjaActivity. */
        val aktivna = AtomicReference<ObvestiloUpravljanja?>(null)
        const val ZETON_NAMEN = "zeton"
        const val KANAL = "lina_upravljanje"
        const val ID = 7114
        const val ROK_POTRDITVE_MS = 90_000L
        private const val SEJA = "seja"
        private const val DEJANJE = "dejanje"
        private const val ZETON = "zeton"

        /** Obvestila aplikacije IN kanal upravljanja niso blokirana (kanal, ki še ne obstaja, ni blokiran). */
        fun obvestilaDovoljena(c: Context): Boolean {
            val nm = c.getSystemService(NotificationManager::class.java) ?: return false
            return nm.areNotificationsEnabled() && nm.getNotificationChannel(KANAL)?.importance != NotificationManager.IMPORTANCE_NONE
        }

        fun tveganje(t: Tveganje): Int = when (t) {
            Tveganje.PLACILO -> R.string.app_ctrl_risk_pay
            Tveganje.POSILJANJE -> R.string.app_ctrl_risk_send
            Tveganje.KLIC -> R.string.app_ctrl_risk_call
            Tveganje.BRISANJE -> R.string.app_ctrl_risk_delete
            Tveganje.NASTAVITEV -> R.string.app_ctrl_risk_setting
            Tveganje.PRIJAVA -> R.string.app_ctrl_risk_login
            Tveganje.CAPTCHA -> R.string.app_ctrl_risk_captcha
            Tveganje.NEZNANO -> R.string.app_ctrl_risk_unknown
        }

        /** Poročilo ob koncu: sestavi ga koda; povzetek modela je nezaupan in je v navedku. */
        /** [sPovzetkom] = false za obvestilo: povzetek z zaslona ne gre v obvestila (berejo jih poslušalci obvestil; ponovni pregled 114a, 3). */
        fun porocilo(c: Context, p: PorociloUpravljanja, sPovzetkom: Boolean = true): String {
            val izid = c.getString(when (p.izid) {
                IzidUpravljanja.KONCANO -> R.string.app_ctrl_res_done
                IzidUpravljanja.USTAVLJENO -> R.string.app_ctrl_res_stopped
                IzidUpravljanja.ZAVRNJENO -> R.string.app_ctrl_res_refused
                IzidUpravljanja.IZKLOPLJENO -> R.string.app_ctrl_res_off
                IzidUpravljanja.MEJA_KORAKOV, IzidUpravljanja.MEJA_CASA -> R.string.app_ctrl_res_limit
                IzidUpravljanja.ZAVRNIL_LASTNIK -> R.string.app_ctrl_res_denied
                IzidUpravljanja.NI_ODGOVORA -> R.string.app_ctrl_res_noanswer
                IzidUpravljanja.ZASLON_SE_JE_SPREMENIL -> R.string.app_ctrl_res_changed
                IzidUpravljanja.ZASEBNO -> R.string.app_ctrl_res_private
                IzidUpravljanja.NAPAKA_ZASLONA, IzidUpravljanja.NAPAKA_MODELA -> R.string.app_ctrl_res_failed
            })
            val osnova = c.getString(R.string.app_ctrl_report, izid, p.koraki, (p.ms / 1000).toInt(), p.obratiModela, p.zetoniOcena)
            return if (p.povzetek.isBlank() || !sPovzetkom) osnova else osnova + "\n" + c.getString(R.string.app_ctrl_summary, p.povzetek)
        }
    }
}
