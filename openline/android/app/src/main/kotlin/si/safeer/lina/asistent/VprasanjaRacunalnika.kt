package si.safeer.lina.asistent

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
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

/**
 * Vprasanja nalog, zacetih na racunalniku: poizvedovanje iz stalne storitve (GatewayConnectionService), obvestilo brez vsebine in odgovor.
 * Pravila (kaj se sme dovoliti, kaj je novo, kaj zaprto, razmik) so v VprasanjaLine; tu so samo niti, omrezje in obvestila.
 * shortcut: casovnik v globokem spanju (Doze) stoji in vprasanje lahko potece neopazeno; resitev bi bilo potisno sporocilo racunalnika.
 */
object VprasanjaRacunalnika {
    const val EXTRA_ID = "vprasanje"
    private const val KANAL = "vprasanja_racunalnika"
    private const val OBVESTILO = 7010
    private const val NAJVEC_SVOJIH = 200

    class Odprto(val racunalnik: Racunalnik, val vprasanje: VprasanjeAgenta) { val kljuc = kljuc(racunalnik.odtis, vprasanje.id) }

    /** Id doloci racunalnik sam: kljuc nosi oba, da vprasanje enega racunalnika ne prepise ali zapre vprasanja drugega. Enaka je oznaka obvestila. */
    private fun kljuc(odtis: String, id: String) = "$odtis|$id"

    private val delavec = Executors.newSingleThreadScheduledExecutor { Thread(it, "lina-vprasanja") }
    /** Vidna vprasanja po kljucu (racunalnik|id); ce je kljuc v [obvescena], ga zavrzeno obvestilo ne vrne. Oboje pod zaklepom objekta. */
    private val odprta = HashMap<String, Odprto>()
    private val obvescena = HashSet<String>()
    private val svoje = LinkedHashSet<String>()
    private val prenosi = HashMap<String, PrenosPoPoti>()
    private var naslednja: ScheduledFuture<*>? = null
    private var tece = false
    /** Poizvedba, ki tece ob ustavitvi, po novem zagonu ne nadaljuje svoje verige (sicer bi tekli dve). */
    private var veriga = 0

    /** Storitev klice to ob vsakem onStartCommand; ze zagnano poizvedovanje ostane. */
    @Synchronized
    fun zazeni(context: Context) {
        if (tece) return
        tece = true
        razporedi(context.applicationContext, 0L, ++veriga)
    }

    @Synchronized
    fun ustavi() {
        tece = false
        naslednja?.cancel(false)
        naslednja = null
    }

    @Synchronized
    private fun razporedi(app: Context, cez: Long, v: Int) {
        if (!tece || v != veriga) return
        naslednja = delavec.schedule({ razporedi(app, runCatching { poizvedi(app) }.getOrDefault(VprasanjaLine.RAZMIK_MIROVANJA_MS), v) }, cez, TimeUnit.MILLISECONDS)
    }

    @Synchronized
    fun odprto(kljuc: String): Odprto? = odprta[kljuc]

    /** Okno po ponovnem zagonu procesa: vprasanj se ni v pomnilniku, zato ena poizvedba takoj. */
    fun osvezi(context: Context, potem: () -> Unit) {
        val app = context.applicationContext
        delavec.execute { runCatching { poizvedi(app) }; potem() }
    }

    /** Telefon isto vprasanje ze kaze kot odobritev svoje naloge: obvestilo racunalnika ga ne podvoji. */
    @Synchronized
    fun svojaOdobritev(context: Context, zahtevaId: String) {
        svoje.add(zahtevaId)
        if (svoje.size > NAJVEC_SVOJIH) svoje.remove(svoje.first())
        odprta.values.filter { VprasanjaLine.oznakaOdobritve(it.vprasanje.id) == zahtevaId }.forEach { umakni(context, it.kljuc) }
    }

    private fun prikazana(app: Context) = upravljalec(app)?.activeNotifications.orEmpty().filter { it.id == OBVESTILO }.mapNotNull { it.tag }

    private fun upravljalec(context: Context) = context.getSystemService(NotificationManager::class.java)

    /** Vsi seznanjeni racunalniki (naloga lahko tece na vsakem). Vrne razmik do naslednje poizvedbe. */
    private fun poizvedi(app: Context): Long {
        val racunalniki = AsistentShramba.seznam(app).racunalniki
        val seznanjeni = racunalniki.map { it.odtis }.toSet()
        synchronized(this) {
            // pozabljen racunalnik ali davno potekel rok (racunalnik ne odgovarja): sicer bi se poizvedovalo pogosto brez konca
            val zdaj = java.time.Instant.now()
            // po ponovnem zagonu procesa pomnilnik ne pozna obvestil: tudi obvestilo medtem odstranjenega racunalnika se umakne
            obvescena += prikazana(app)
            val stara = obvescena.filter { it.substringBefore('|') !in seznanjeni } + odprta.filterValues { VprasanjaLine.jePoteklo(it.vprasanje, zdaj) }.keys
            stara.forEach { umakni(app, it) }
        }
        // brez seznanitve ali dovoljenja za obvestila ni komu povedati: brez omrezja in brez kljuca naprave
        if (racunalniki.isEmpty() || upravljalec(app)?.areNotificationsEnabled() != true) return VprasanjaLine.RAZMIK_MIROVANJA_MS
        val id = NapravaKljuc.id()
        var dela = false
        for (r in racunalniki) {
            val pov = PovezavaLine.ustvari(app, prenosi.getOrPut(r.odtis) { PrenosPoPoti() }, r) ?: continue
            val s = try {
                VprasanjaLine.stanje(pov, id, System.currentTimeMillis(), NalogaLine.nakljucno(32)) { c, e -> NapravaKljuc.podpisiStanjeVprasanj(c, e) }
            } finally {
                pov.zapri()
            } ?: continue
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
        val izbira = VprasanjaLine.izberi(ziva, obvescena.filter { it.startsWith(kljuc(r.odtis, "")) }.map { it.substringAfter('|') }.toSet(), svoje)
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
                    VprasanjaLine.odgovori(pov, NapravaKljuc.id(), o.vprasanje, dovoli, System.currentTimeMillis(), NalogaLine.nakljucno(32), NapravaKljuc::podpisiOdgovorVprasanja)
                } finally {
                    pov.zapri()
                }
            }.getOrDefault(IzidOdgovoraVprasanja.NAPAKA)
            if (izid == IzidOdgovoraVprasanja.SPREJETO || izid == IzidOdgovoraVprasanja.ZAPRTO) umakni(app, o.kljuc)
            poIzidu(izid)
        }, "lina-odgovor").start()
    }
}
