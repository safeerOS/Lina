package si.safeer.lina.asistent

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import si.safeer.lina.AppLocale
import si.safeer.lina.R
import si.safeer.lina.podpis.IzidOdgovoraVprasanja
import si.safeer.lina.podpis.NalogaLine
import si.safeer.lina.podpis.NapravaKljuc
import si.safeer.lina.podpis.VprasanjaLine
import si.safeer.lina.podpis.VprasanjeAgenta
import si.safeer.lina.samostojna.PrenosPoPoti
import si.safeer.lina.samostojna.Racunalnik
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Vprasanja nalog, zacetih na racunalniku: poizvedovanje iz stalne storitve (GatewayConnectionService), obvestilo brez vsebine in odgovor.
 * Pravila (kaj se sme dovoliti, kaj je novo, kaj zaprto, razmik) so v VprasanjaLine; tu so samo niti, omrezje in obvestila.
 * Dokler na racunalniku kaj tece ali caka, telefon v globokem spanju (Doze) zbudi budilka (VprasanjaPrejemnik), brez dovoljenja za tocne alarme.
 * shortcut: Android tako budilko v globokem spanju spusti priblizno na 9 minut, rok vprasanja je 10; naloga, zaceta, ko je telefon ze spal in na
 * racunalniku ni teklo nic, se vidi sele ob naslednjem bujenju sistema. Ce to ne zadosca, je resitev potisno sporocilo racunalnika.
 */
object VprasanjaRacunalnika {
    const val EXTRA_ID = "vprasanje"
    private const val KANAL = "vprasanja_racunalnika"
    private const val OBVESTILO = 7010

    class Odprto(val racunalnik: Racunalnik, val vprasanje: VprasanjeAgenta) { val kljuc = kljuc(racunalnik.odtis, vprasanje.id) }

    /** Id doloci racunalnik sam: kljuc nosi oba, da vprasanje enega racunalnika ne prepise ali zapre vprasanja drugega. Enaka je oznaka obvestila. */
    private fun kljuc(odtis: String, id: String) = "$odtis|$id"

    private val delavec = Executors.newSingleThreadScheduledExecutor { Thread(it, "lina-vprasanja") }
    /** Vidna vprasanja po kljucu (racunalnik|id); ce je kljuc v [obvescena], ga zavrzeno obvestilo ne vrne. Oboje pod zaklepom objekta. */
    private val odprta = HashMap<String, Odprto>()
    private val obvescena = HashSet<String>()
    /** Odobritev svoje naloge, ki jo zaslon telefona prav zdaj kaze (null = nobene); ista tu ni prikazana se enkrat. */
    private var svoja: String? = null
    private val prenosi = HashMap<String, PrenosPoPoti>()
    private var naslednja: ScheduledFuture<*>? = null
    private var tece = false
    /** Storitev je ustavljena: budilka se ne nastavi vec. Po smrti procesa je false in budilka sme nadaljevati. */
    private var ustavljeno = false
    /** Racunalniki, na katerih po zadnjem znanem stanju kaj tece ali caka -> zaporedni neuspehi od takrat. Samo nit [delavec]. */
    private val dejavni = HashMap<String, Int>()
    /** Poizvedba, ki tece ob ustavitvi, po novem zagonu ne nadaljuje svoje verige (sicer bi tekli dve). */
    private var veriga = 0

    /** Storitev klice to ob vsakem onStartCommand; ze zagnano poizvedovanje ostane. */
    @Synchronized
    fun zazeni(context: Context) {
        if (tece) return
        tece = true
        ustavljeno = false
        razporedi(context.applicationContext, 0L, ++veriga)
    }

    @Synchronized
    fun ustavi(context: Context) {
        tece = false
        ustavljeno = true
        budilka(context, null)
        naslednja?.cancel(false)
        naslednja = null
    }

    @Synchronized
    private fun razporedi(app: Context, cez: Long, v: Int) {
        if (!tece || v != veriga) return
        naslednja = delavec.schedule({ razporedi(app, krog(app), v) }, cez, TimeUnit.MILLISECONDS)
    }

    /** Poizvedba in nova budilka: dokler telefon bedi, jo vsaka poizvedba premakne naprej in se ne sprozi. */
    private fun krog(app: Context): Long {
        val cez = runCatching { poizvedi(app) }.getOrDefault(VprasanjaLine.RAZMIK_MIROVANJA_MS)
        synchronized(this) { if (!ustavljeno) budilka(app, VprasanjaLine.budilkaMs(dejavni.isNotEmpty(), dejavni.values.minOrNull() ?: 0)) }
        return cez
    }

    /** null = preklici. Nenatancna budilka, ki dela v Doze; posebno dovoljenje ni potrebno. */
    private fun budilka(context: Context, cez: Long?) {
        val app = context.applicationContext
        val am = app.getSystemService(AlarmManager::class.java) ?: return
        val pi = PendingIntent.getBroadcast(app, OBVESTILO, Intent(app, VprasanjaPrejemnik::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if (cez == null) am.cancel(pi)
        else am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + cez, pi)
    }

    internal fun obBudilki(context: Context, potem: () -> Unit) {
        val app = context.applicationContext
        delavec.execute { krog(app); potem() }
    }

    /** Odprta vprasanja za prikaz v aplikaciji, najblizji rok najprej. */
    @Synchronized
    fun vsaOdprta(): List<Odprto> {
        val zdaj = java.time.Instant.now()
        return odprta.values.filterNot { VprasanjaLine.jePoteklo(it.vprasanje, zdaj) }.sortedBy { it.vprasanje.rok }
    }

    @Synchronized
    fun odprto(kljuc: String): Odprto? = odprta[kljuc]

    /** Aplikacija je odprta (ali okno po ponovnem zagonu procesa): ena poizvedba takoj, tudi brez dovoljenja za obvestila. */
    fun osvezi(context: Context, potem: () -> Unit) {
        val app = context.applicationContext
        delavec.execute { runCatching { poizvedi(app, vAplikaciji = true) }; potem() }
    }

    /**
     * Zaslon telefona kaze odobritev [zahtevaId] svoje naloge (null = nobene). Prejsnje ni vec na zaslonu: ce se caka, se takoj pokaze tu, da je
     * vprasanje, ki ga Lina zastavi, vedno nekje vidno (tudi po zaprtem ali znova ustvarjenem zaslonu, ko proces zivi naprej).
     */
    @Synchronized
    fun svojaOdobritev(context: Context, zahtevaId: String?) {
        if (zahtevaId == svoja) return
        val prejsnja = svoja
        svoja = zahtevaId
        odprta.values.filter { VprasanjaLine.oznakaOdobritve(it.vprasanje.id) == zahtevaId }.forEach { umakni(context, it.kljuc) }
        if (prejsnja != null) osvezi(context) {}
    }

    private fun prikazana(app: Context) = upravljalec(app)?.activeNotifications.orEmpty().filter { it.id == OBVESTILO }.mapNotNull { it.tag }

    private fun upravljalec(context: Context) = context.getSystemService(NotificationManager::class.java)

    /** Vsi seznanjeni racunalniki (naloga lahko tece na vsakem). Vrne razmik do naslednje poizvedbe. */
    private fun poizvedi(app: Context, vAplikaciji: Boolean = false): Long {
        val racunalniki = AsistentShramba.seznam(app).racunalniki
        val seznanjeni = racunalniki.map { it.odtis }.toSet()
        dejavni.keys.retainAll(seznanjeni)
        synchronized(this) {
            // pozabljen racunalnik ali davno potekel rok (racunalnik ne odgovarja): sicer bi se poizvedovalo pogosto brez konca
            val zdaj = java.time.Instant.now()
            // po ponovnem zagonu procesa pomnilnik ne pozna obvestil: tudi obvestilo medtem odstranjenega racunalnika se umakne
            obvescena += prikazana(app)
            val stara = obvescena.filter { it.substringBefore('|') !in seznanjeni } + odprta.filterValues { VprasanjaLine.jePoteklo(it.vprasanje, zdaj) }.keys
            stara.forEach { umakni(app, it) }
        }
        // brez seznanitve ali dovoljenja za obvestila ni komu povedati (razen v odprti aplikaciji): brez omrezja in brez kljuca naprave
        if (racunalniki.isEmpty() || (!vAplikaciji && upravljalec(app)?.areNotificationsEnabled() != true)) {
            dejavni.clear()
            return VprasanjaLine.RAZMIK_MIROVANJA_MS
        }
        val id = NapravaKljuc.id()
        var dela = false
        for (r in racunalniki) {
            val pov = PovezavaLine.ustvari(app, prenosi.getOrPut(r.odtis) { PrenosPoPoti() }, r) ?: continue
            val s = try {
                VprasanjaLine.stanje(pov, id, System.currentTimeMillis(), NalogaLine.nakljucno(32)) { c, e -> NapravaKljuc.podpisiStanjeVprasanj(c, e) }
            } finally {
                pov.zapri()
            }
            if (s == null) {
                dejavni.computeIfPresent(r.odtis) { _, n -> n + 1 }
                continue
            }
            if (s.tece || s.caka.isNotEmpty()) dejavni[r.odtis] = 0 else dejavni.remove(r.odtis)
            dela = dela || s.tece
            uporabi(app, r, s.caka)
        }
        return VprasanjaLine.razmikMs(dela, synchronized(this) { odprta.isNotEmpty() })
    }

    @Synchronized
    private fun uporabi(app: Context, r: Racunalnik, caka: List<VprasanjeAgenta>) {
        // ura racunalnika lahko zaostaja: vprasanja, ki ga ta telefon ze steje za poteklo, ne javlja znova ob vsaki poizvedbi
        val zdaj = java.time.Instant.now()
        val ziva = caka.filterNot { VprasanjaLine.jePoteklo(it, zdaj) }
        val izbira = VprasanjaLine.izberi(ziva, obvescena.filter { it.startsWith(kljuc(r.odtis, "")) }.map { it.substringAfter('|') }.toSet(), setOfNotNull(svoja))
        for (id in izbira.zaprta) umakni(app, kljuc(r.odtis, id))
        for (v in izbira.vidna) Odprto(r, v).let { odprta[it.kljuc] = it }
        for (v in izbira.nova) { obvescena += kljuc(r.odtis, v.id); obvesti(app, kljuc(r.odtis, v.id), v) }
    }

    /** Umakne obvestilo in zapre okno vprasanja, ki ni vec odprto (odgovorjeno drugje, rok, konec naloge). */
    @Synchronized
    private fun umakni(context: Context, kljuc: String) {
        odprta.remove(kljuc)
        if (obvescena.remove(kljuc)) upravljalec(context)?.cancel(kljuc, OBVESTILO)
        VprasanjeRacunalnikaActivity.zapri(kljuc)
    }

    /** Besedilo je splosno (obvestila bere tudi zaklenjen zaslon in vsaka aplikacija z dostopom do njih); odgovori se samo v Lininem oknu. */
    private fun obvesti(app: Context, kljuc: String, v: VprasanjeAgenta) {
        val m = upravljalec(app) ?: return
        val c = AppLocale.wrap(app)
        m.createNotificationChannel(NotificationChannel(KANAL, c.getString(R.string.pcq_channel), NotificationManager.IMPORTANCE_HIGH))
        val odpri = PendingIntent.getActivity(
            app, kljuc.hashCode(),
            Intent(app, VprasanjeRacunalnikaActivity::class.java).putExtra(EXTRA_ID, kljuc).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        m.notify(kljuc, OBVESTILO, Notification.Builder(app, KANAL)
            .setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(c.getString(R.string.pcq_title))
            .setContentText(c.getString(R.string.pcq_text))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setOnlyAlertOnce(true)
            // ura racunalnika je lahko malo drugacna: vsaj minuta, najvec malo nad rokom vprasanja
            .setTimeoutAfter((v.rok.toEpochMilli() - System.currentTimeMillis()).coerceIn(60_000L, 15 * 60_000L))
            .setContentIntent(odpri)
            .build())
    }

    /** Odgovor na prikazano vprasanje gre racunalniku, ki je vprasal. [poIzidu] tece v ozadju. */
    fun odgovori(context: Context, o: Odprto, dovoli: Boolean, poIzidu: (IzidOdgovoraVprasanja) -> Unit) {
        val app = context.applicationContext
        Thread({
            val izid = runCatching {
                val r = AsistentShramba.seznam(app).po(o.racunalnik.odtis)
                val pov = r?.let { PovezavaLine.ustvari(app, PrenosPoPoti(), it) } ?: return@runCatching IzidOdgovoraVprasanja.NEDOSEGLJIV
                try {
                    VprasanjaLine.odgovori(pov, NapravaKljuc.id(), o.vprasanje, dovoli, System.currentTimeMillis(), NalogaLine.nakljucno(32), NapravaKljuc::podpisiOdgovorVprasanja, NapravaKljuc::podpisiStanjeVprasanj)
                } finally {
                    pov.zapri()
                }
            }.getOrDefault(IzidOdgovoraVprasanja.NAPAKA)
            if (izid in setOf(IzidOdgovoraVprasanja.SPREJETO, IzidOdgovoraVprasanja.ZAPRTO, IzidOdgovoraVprasanja.NEIZVEDENO)) umakni(app, o.kljuc)
            poIzidu(izid)
        }, "lina-odgovor").start()
    }
}

/** Budilka med delom na racunalniku. Android jo drzi budno, dokler poizvedba ne konca; meja je pod casom, ko sistem sprejemnik steje za obstalega. */
class VprasanjaPrejemnik : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val oddaja = goAsync()
        val konec = AtomicBoolean(false)
        val zakljuci = { if (konec.compareAndSet(false, true)) oddaja.finish() }
        Handler(Looper.getMainLooper()).postDelayed({ zakljuci() }, 25_000L)
        VprasanjaRacunalnika.obBudilki(context) { zakljuci() }
    }
}
