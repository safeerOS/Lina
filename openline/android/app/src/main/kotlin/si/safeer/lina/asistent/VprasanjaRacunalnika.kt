package si.safeer.lina.asistent

import android.app.ActivityManager
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Build
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import si.safeer.lina.AppLocale
import si.safeer.lina.R
import si.safeer.lina.podpis.DeloZaslona
import si.safeer.lina.podpis.DeloZeda
import si.safeer.lina.podpis.DogodekLine
import si.safeer.lina.podpis.IzidOdgovoraVprasanja
import si.safeer.lina.podpis.IzidSvetovalca
import si.safeer.lina.podpis.IzidZaslona
import si.safeer.lina.podpis.NalogaLine
import si.safeer.lina.podpis.NamestitevApk
import si.safeer.lina.podpis.NapravaKljuc
import si.safeer.lina.podpis.OddanoVprasanje
import si.safeer.lina.podpis.PovezavaZLino
import si.safeer.lina.podpis.SlikaOkna
import si.safeer.lina.podpis.StanjeVprasanj
import si.safeer.lina.podpis.SvetovalecLine
import si.safeer.lina.podpis.TekocaNaloga
import si.safeer.lina.podpis.UkazZaslona
import si.safeer.lina.podpis.Ustavitev
import si.safeer.lina.podpis.VirOdgovora
import si.safeer.lina.podpis.VprasanjaLine
import si.safeer.lina.podpis.VprasanjeAgenta
import si.safeer.lina.podpis.VrstaVprasanjaZaslona
import si.safeer.lina.podpis.ZaslonLine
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
 *
 * Delo na Lininem zaslonu (lastnik 22. 12. 2026): dokler tece, ima svoje obvestilo z Ustavi (tudi na zaklenjenem telefonu), Dopolni in
 * Spremeni (sele po odklepu, v Lininem oknu). Pravila in podpisana pot so v ZaslonLine.
 */
object VprasanjaRacunalnika {
    const val EXTRA_ID = "vprasanje"
    /** Delo na Lininem zaslonu ([Delo.kljuc]) in izbrani ukaz ([UkazZaslona]). */
    const val EXTRA_DELO = "delo"
    const val EXTRA_UKAZ = "ukaz"
    internal const val USTAVI_DELO = "si.safeer.lina.USTAVI_DELO_NA_ZASLONU"
    /** Zavrnitev z obvestila: takoj, tudi na zaklenjenem zaslonu. Dovolitev z obvestila ni: gumb samo odpre okno po odklepu. */
    internal const val ZAVRNI_VPRASANJE = "si.safeer.lina.ZAVRNI_VPRASANJE_Z_RACUNALNIKA"
    private const val KANAL_DELA = "delo_na_lininem_zaslonu"
    private const val OBVESTILO_DELA = 7011
    /** Obvestilo vsaka poizvedba podaljsa; brez racunalnika samo izgine. */
    private const val ROK_OBVESTILA_DELA_MS = 10 * 60_000L
    private const val KANAL_KONCA = "koncane_naloge"
    private const val OBVESTILO_KONCA = 7012
    private const val KANAL = "vprasanja_racunalnika"
    private const val OBVESTILO = 7010

    class Odprto(val racunalnik: Racunalnik, val vprasanje: VprasanjeAgenta) { val kljuc = kljuc(racunalnik.odtis, vprasanje.id) }

    /** Delo na Lininem zaslonu enega racunalnika; [caka] = na vprasanje tega dela se ni odgovora. */
    class Delo(val racunalnik: Racunalnik, val zaslon: DeloZaslona, val caka: Boolean) { val kljuc = kljuc(racunalnik.odtis, zaslon.koda) }

    /** Delo Line v urejevalniku Zed na enem racunalniku: samo prikaz v aplikaciji, brez obvestila in ukazov. [prebrano] = ura naprave (elapsedRealtime). */
    class DeloVZedu(val racunalnik: Racunalnik, val delo: DeloZeda, val prebrano: Long) { val kljuc = kljuc(racunalnik.odtis, delo.id) }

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
    /** Po odtisu racunalnika (na vsakem tece najvec eno); [ustavlja] = kljuci del, katerih ustavitev je prav zdaj na poti. */
    private val zasloni = HashMap<String, Delo>()
    private val ustavlja = HashSet<String>()
    private val zed = HashMap<String, List<DeloVZedu>>()
    /** Po odtisu racunalnika: naloge, ki so ob zadnji poizvedbi tekle. shortcut: samo v pomnilniku; konec med ponovnim zagonom procesa se ne javi. */
    private val tekoce = HashMap<String, Map<String, TekocaNaloga>>()
    /** Zadnja stevilka sprememb shrambe vprasanj; dolgo poizvedovanje jo poslje kot »odkar«. */
    private val zapVprasanj = HashMap<String, Long>()
    /** Naloga s tega telefona (racunalnik|id) -> ime njenega teka na racunalniku; po ponovnem zagonu ga znova preberejo dogodki naloge. */
    private val tekiNalog = HashMap<String, String>()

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

    @Synchronized
    fun vsaDela(): List<Delo> = zasloni.values.sortedBy { it.racunalnik.ime }

    /** Racunalnik, ki minuto ne odgovori, je lahko ugasnjen: telefon ne trdi, da Lina tam se dela. */
    @Synchronized
    fun vsaDelaZeda(): List<DeloVZedu> =
        zed.values.flatten().filter { SystemClock.elapsedRealtime() - it.prebrano < VprasanjaLine.RAZMIK_DELA_MS }.sortedBy { it.racunalnik.ime }

    /** Kar na tem racunalniku tece zdaj, tudi ce je nalogo medtem zamenjal nov cilj (druga koda). */
    @Synchronized
    fun deloNa(odtis: String): Delo? = zasloni[odtis]

    /** Dogodki naloge [id] z racunalnika ([HttpPovezavaZLino]): zadnje ime teka velja. */
    @Synchronized
    fun zapomniTek(odtis: String, id: String, dogodki: List<DogodekLine>) {
        dogodki.forEach { d -> (d as? DogodekLine.Stanje)?.tek?.let { tekiNalog[kljuc(odtis, id)] = it } }
    }

    /**
     * Lastnik s telefona ustavlja delo ([HttpPovezavaZLino]) ali zavrne korak na Lininem zaslonu ([odgovoriZaslonu]), obakrat pred oddajo: konec ni
     * novica. Spremljanje TE naloge se zacne znova, zato konca ne javi niti poizvedba, ki tece hkrati; druge naloge in racunalniki ostanejo
     * spremljani. [id] iz zahteve; null = »Ustavi vse«.
     */
    @Synchronized
    fun lastnikUstavlja(odtis: String, id: String?) {
        tekoce.computeIfPresent(odtis) { _, t -> VprasanjaLine.brezUstavljene(t, id, id?.let { tekiNalog[kljuc(odtis, it)] }) }
    }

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
            zasloni.keys.filter { it !in seznanjeni }.forEach { umakniDelo(app, it) }
            zed.keys.retainAll(seznanjeni)
            tekoce.keys.retainAll(seznanjeni)
        }
        // brez seznanitve ali dovoljenja za obvestila ni komu povedati (razen v odprti aplikaciji): brez omrezja in brez kljuca naprave
        if (racunalniki.isEmpty() || (!vAplikaciji && upravljalec(app)?.areNotificationsEnabled() != true)) {
            dejavni.clear()
            return VprasanjaLine.RAZMIK_MIROVANJA_MS
        }
        val id = NapravaKljuc.id()
        var dela = false
        var cakal = false
        for (r in racunalniki) {
            val pov = PovezavaLine.ustvari(app, prenosi.getOrPut(r.odtis) { PrenosPoPoti() }, r) ?: continue
            // dolgo poizvedovanje samo, dokler na tem racunalniku ze vemo, da kaj tece ali caka (prva poizvedba ostane takojšnja)
            val odkar = if (dejavni.containsKey(r.odtis) || odprta.keys.any { it.startsWith(kljuc(r.odtis, "")) }) zapVprasanj[r.odtis] ?: -1L else null
            val s = try {
                VprasanjaLine.stanje(pov, id, System.currentTimeMillis(), NalogaLine.nakljucno(32), { c, e -> NapravaKljuc.podpisiStanjeVprasanj(c, e) }, odkar)
            } finally {
                pov.zapri()
            }
            if (s == null) {
                dejavni.computeIfPresent(r.odtis) { _, n -> n + 1 }
                // ugasnjen racunalnik: obvestilo ne sme trditi, da Lina se dela
                if ((dejavni[r.odtis] ?: 0) >= 3) umakniDelo(app, r.odtis)
                continue
            }
            if (s.tece || s.caka.isNotEmpty()) dejavni[r.odtis] = 0 else dejavni.remove(r.odtis)
            val zap = s.zap
            if (zap != null) zapVprasanj[r.odtis] = zap else zapVprasanj.remove(r.odtis)
            cakal = cakal || s.cakal
            dela = dela || s.tece
            uporabi(app, r, s.caka)
            uporabiDelo(app, r, s)
            uporabiKonce(app, r, s)
            synchronized(this) { zed[r.odtis] = s.zed.map { DeloVZedu(r, it, SystemClock.elapsedRealtime()) } }
        }
        val gleda = app.getSystemService(PowerManager::class.java)?.isInteractive == true
        // cakal: racunalnik je ze pocakal do spremembe ali roka; naslednja poizvedba takoj, sicer bi vprasanje zamudilo do starega razmika
        if (cakal && (dela || odprta.isNotEmpty())) return 0L
        return synchronized(this) { VprasanjaLine.razmikMs(dela, odprta.isNotEmpty(), zaslon = zasloni.isNotEmpty() && gleda) }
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

    /** Izracun in obvestilo pod istim zaklepom kot [lastnikUstavlja]: po ustavitvi obvestila ni, tudi ce je bilo stanje ze prebrano. */
    @Synchronized
    internal fun uporabiKonce(app: Context, r: Racunalnik, s: StanjeVprasanj) {
        val prej = tekoce[r.odtis].orEmpty()
        tekoce[r.odtis] = VprasanjaLine.spremljaj(prej, s, SystemClock.elapsedRealtime())
        val koncane = VprasanjaLine.koncane(prej, s)
        // lastnik gleda Lino: izid vidi v njej
        if (!vOspredju()) koncane.forEach { (naloga, uspela) -> obvestiKonec(app, r, naloga, uspela) }
    }

    /** Umakne obvestilo in zapre okno vprasanja, ki ni vec odprto (odgovorjeno drugje, rok, konec naloge). */
    @Synchronized
    private fun umakni(context: Context, kljuc: String) {
        odprta.remove(kljuc)
        if (obvescena.remove(kljuc)) upravljalec(context)?.cancel(kljuc, OBVESTILO)
        VprasanjeRacunalnikaActivity.zapri(kljuc)
    }

    /** Besedilo je splosno (obvestila bere tudi zaklenjen zaslon). Zavrni gre takoj; Dovoli samo odpre okno po odklepu. */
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
            .setContentTitle(c.getString(naslov(v)))
            .setContentText(c.getString(R.string.pcq_text))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setOnlyAlertOnce(true)
            // ura racunalnika je lahko malo drugacna: vsaj minuta, najvec malo nad najdaljsim rokom (vprasanje z Lininega zaslona caka 30 minut)
            .setTimeoutAfter((v.rok.toEpochMilli() - System.currentTimeMillis()).coerceIn(60_000L, 35 * 60_000L))
            .setContentIntent(odpri)
            .addAction(Notification.Action.Builder(null, c.getString(R.string.pcq_deny), PendingIntent.getBroadcast(
                app, "zavrni|$kljuc".hashCode(), Intent(app, VprasanjaPrejemnik::class.java).setAction(ZAVRNI_VPRASANJE).putExtra(EXTRA_ID, kljuc),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )).build())
            .addAction(poOdklepu(c.getString(R.string.pcq_allow), odpri))
            .build())
    }

    /**
     * Vidna Lina brez fokusa (deljen zaslon, tuje okno cez njo) ima isto stopnjo kot dejavna (OomAdjuster.onVisibleActivity, onPausedActivity).
     * Visja meja bi obvestila utisala vedno: stalna storitev Line je IMPORTANCE_FOREGROUND_SERVICE.
     */
    private fun vOspredju(): Boolean =
        ActivityManager.RunningAppProcessInfo().also(ActivityManager::getMyMemoryState).importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND

    /** Konec naloge na racunalniku, brez njene vsebine (kot [obvesti]); klik odpre Lino. */
    private fun obvestiKonec(app: Context, r: Racunalnik, naloga: String, uspela: Boolean) {
        val m = upravljalec(app) ?: return
        val c = AppLocale.wrap(app)
        m.createNotificationChannel(NotificationChannel(KANAL_KONCA, c.getString(R.string.zas_task_channel), NotificationManager.IMPORTANCE_DEFAULT))
        val odpri = app.packageManager.getLaunchIntentForPackage(app.packageName)
            ?.let { PendingIntent.getActivity(app, OBVESTILO_KONCA, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
        m.notify(kljuc(r.odtis, naloga), OBVESTILO_KONCA, Notification.Builder(app, KANAL_KONCA)
            .setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(c.getString(if (uspela) R.string.zas_task_done else R.string.zas_task_not_done))
            .setContentText(c.getString(R.string.pcq_computer, r.ime))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setContentIntent(odpri)
            .build())
    }

    /** Naslov po vrsti vprasanja (stalno besedilo, brez vsebine z zaslona). */
    fun naslov(v: VprasanjeAgenta): Int = when (v.zaslon) {
        VrstaVprasanjaZaslona.POTRDITEV, VrstaVprasanjaZaslona.SLIKA -> R.string.zas_q_confirm
        VrstaVprasanjaZaslona.NACRT, VrstaVprasanjaZaslona.NACRT_ALI_PRVI -> R.string.zas_q_plan
        VrstaVprasanjaZaslona.CAKAM -> R.string.zas_q_wait
        VrstaVprasanjaZaslona.POLOVICA -> R.string.zas_q_half
        null -> R.string.pcq_title
    }

    /** Odgovor na prikazano vprasanje gre racunalniku, ki je vprasal. [poIzidu] tece v ozadju. */
    fun odgovori(context: Context, o: Odprto, dovoli: Boolean, poIzidu: (IzidOdgovoraVprasanja) -> Unit) {
        if (o.vprasanje.koda != null) return odgovoriZaslonu(context, o, dovoli, poIzidu)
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

    /* ---------------------------------------------------------------- delo na Lininem zaslonu */

    @Synchronized
    private fun uporabiDelo(app: Context, r: Racunalnik, s: StanjeVprasanj) {
        val z = s.zaslon ?: return umakniDelo(app, r.odtis)
        val d = Delo(r, z, s.caka.any { it.koda == z.koda })
        zasloni[r.odtis] = d
        if (d.kljuc !in ustavlja) obvestiDelo(app, d.kljuc, besediloDela(AppLocale.wrap(app), d))
    }

    /** Tudi obvestilo, ki je ostalo iz prejsnjega procesa. */
    @Synchronized
    private fun umakniDelo(app: Context, odtis: String) {
        zasloni.remove(odtis)
        upravljalec(app)?.cancel(odtis, OBVESTILO_DELA)
    }

    private fun besediloDela(c: Context, d: Delo): String = when {
        d.caka -> c.getString(R.string.zas_waiting)
        d.zaslon.korak != null && d.zaslon.najvec != null -> c.getString(R.string.zas_step, d.zaslon.korak, d.zaslon.najvec)
        else -> c.getString(R.string.pcq_computer, d.racunalnik.ime)
    }

    /** Za odklenjeno aplikacijo: racunalnik, naloga in korak ali vprasanje, kot jih je napisal racunalnik (NEZAUPAN navedek, samo besedilo). */
    fun opisDela(c: Context, d: Delo): String = listOf(
        c.getString(R.string.pcq_computer, d.racunalnik.ime),
        d.zaslon.naloga.takeIf { it.isNotEmpty() }?.let { c.getString(R.string.zas_task, it) },
        listOfNotNull(besediloDela(c, d).takeIf { d.caka || d.zaslon.korak != null }, d.zaslon.opis.takeIf { it.isNotEmpty() }).joinToString(": ").takeIf { it.isNotEmpty() },
    ).filterNotNull().joinToString("\n")

    /**
     * Obvestilo dela je vidno in »Ustavi« dosegljiv tudi na zaklenjenem telefonu, zato je v njem SAMO stevilka koraka: ne naloge ne besedila z
     * zaslona (bere ga tudi vsaka aplikacija z dostopom do obvestil). Dopolni in Spremeni odpreta Linino okno in zahtevata odklep.
     */
    private fun obvestiDelo(app: Context, kljuc: String, besedilo: String) {
        val m = upravljalec(app) ?: return
        val c = AppLocale.wrap(app)
        kanalDela(m, c)
        m.notify(kljuc.substringBefore('|'), OBVESTILO_DELA, Notification.Builder(app, KANAL_DELA)
            .setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(c.getString(R.string.zas_title))
            .setContentText(besedilo)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setTimeoutAfter(ROK_OBVESTILA_DELA_MS)
            .setContentIntent(odpriDelo(app, kljuc, null))
            .addAction(gumbUstavi(app, c, kljuc))
            .addAction(poOdklepu(c.getString(R.string.zas_add), odpriDelo(app, kljuc, UkazZaslona.DOPOLNI)))
            .addAction(poOdklepu(c.getString(R.string.zas_change), odpriDelo(app, kljuc, UkazZaslona.SPREMENI)))
            .build())
    }

    /** Brez zvoka, a ne med »tihimi« obvestili: ta so na zaklenjenem zaslonu lahko skrita, »Ustavi« pa mora biti dosegljiv. */
    private fun kanalDela(m: NotificationManager, c: Context) = m.createNotificationChannel(
        NotificationChannel(KANAL_DELA, c.getString(R.string.zas_channel), NotificationManager.IMPORTANCE_DEFAULT).apply { setSound(null, null); enableVibration(false) },
    )

    /** Takoj in brez odklepa; velja samo za delo [kljuc]. */
    private fun gumbUstavi(app: Context, c: Context, kljuc: String): Notification.Action = Notification.Action.Builder(null, c.getString(R.string.zas_stop), PendingIntent.getBroadcast(
        app, "ustavi|$kljuc".hashCode(), Intent(app, VprasanjaPrejemnik::class.java).setAction(USTAVI_DELO).putExtra(EXTRA_DELO, kljuc),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )).build()

    /** Izid »Ustavi«: svoje obvestilo, da ga naslednja poizvedba ne prepise; kar ni ustavljeno, glasno, druga naloga s svojim »Ustavi«. */
    private fun obvestiUstavitev(app: Context, odtis: String, u: Ustavitev) {
        val m = upravljalec(app) ?: return
        val c = AppLocale.wrap(app)
        kanalDela(m, c)
        m.createNotificationChannel(NotificationChannel(KANAL, c.getString(R.string.pcq_channel), NotificationManager.IMPORTANCE_HIGH))
        val besedilo = c.getString(izidUstavitve(u))
        m.notify("$odtis|konec", OBVESTILO_DELA, Notification.Builder(app, if (u.ustavljeno) KANAL_DELA else KANAL)
            .setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(c.getString(R.string.app_name))
            .setContentText(besedilo)
            .setStyle(Notification.BigTextStyle().bigText(besedilo))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setTimeoutAfter(if (u.ustavljeno) 10_000L else ROK_OBVESTILA_DELA_MS)
            .apply { u.druga?.let { addAction(gumbUstavi(app, c, kljuc(odtis, it.koda))) } }
            .build())
    }

    private fun poOdklepu(napis: String, namen: PendingIntent): Notification.Action = Notification.Action.Builder(null, napis, namen)
        .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setAuthenticationRequired(true) }.build()

    private fun odpriDelo(app: Context, kljuc: String, ukaz: UkazZaslona?): PendingIntent = PendingIntent.getActivity(
        app, "${ukaz?.name}|$kljuc".hashCode(), namenDela(app, kljuc, ukaz).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** Linino okno za delo [kljuc]; z [ukaz] naravnost v vnos. */
    fun namenDela(context: Context, kljuc: String, ukaz: UkazZaslona?): Intent =
        Intent(context, VprasanjeRacunalnikaActivity::class.java).putExtra(EXTRA_DELO, kljuc).putExtra(EXTRA_UKAZ, ukaz?.name)

    /** Povezava z racunalnikom [odtis] za en ukaz; null = ni vec seznanjen ali ni poti do njega. */
    private fun <T> naRacunalniku(app: Context, odtis: String, ukaz: (PovezavaZLino, String) -> T): T? {
        val r = AsistentShramba.seznam(app).po(odtis) ?: return null
        val pov = PovezavaLine.ustvari(app, PrenosPoPoti(), r) ?: return null
        return try { ukaz(pov, NapravaKljuc.id()) } finally { pov.zapri() }
    }

    /** Vprasanje svetovalcu na racunalniku, ki mu je namenjeno ([SvetovalecSkupni]); [besedilo] null = ze oddano. Blokira do izida. */
    fun vprasajSvetovalca(app: Context, v: OddanoVprasanje, besedilo: String?, ustavljeno: () -> Boolean): IzidSvetovalca =
        naRacunalniku(app, v.odtis) { pov, id ->
            // elapsedRealtime tece tudi v globokem spanju
            SvetovalecLine.vprasaj(pov, id, v.id, besedilo, if (v.glas) VirOdgovora.GLAS else VirOdgovora.TIPKANO, podpisi, ustavljeno, SystemClock::elapsedRealtime)
        } ?: if (besedilo == null && AsistentShramba.seznam(app).po(v.odtis) != null) IzidSvetovalca.Prekinjen else IzidSvetovalca.Nedosegljiv

    /**
     * »Ustavi« z obvestila (tudi z zaklenjenega telefona), kartice ali okna. Ustavitev nicesar ne zazene, zato ne rabi odklepa in se sme
     * ponoviti; dokler je racunalnik ne potrdi, telefon ne trdi, da je Lina ustavljena. Velja samo za nalogo [kljuc]: ce je obvestilo staro
     * in tece druga, to pove in ponudi ustavitev te. [poIzidu] tece v ozadju.
     */
    fun ustaviDelo(context: Context, kljuc: String, poIzidu: (Ustavitev) -> Unit = {}) {
        val app = context.applicationContext
        val odtis = kljuc.substringBefore('|')
        synchronized(this) { ustavlja += kljuc }
        obvestiDelo(app, kljuc, AppLocale.wrap(app).getString(R.string.zas_stopping))
        Thread({
            var u = Ustavitev(false)
            for (poskus in 0 until 3) {
                if (poskus > 0) Thread.sleep(1_000L)
                u = runCatching { naRacunalniku(app, odtis) { pov, id -> ZaslonLine.ustavi(pov, id, kljuc.substringAfter('|'), podpisi) } }.getOrNull() ?: Ustavitev(false)
                if (u.ustavljeno || u.druga != null) break
            }
            synchronized(this) {
                ustavlja -= kljuc
                if ((u.ustavljeno || u.druga != null) && zasloni[odtis]?.kljuc == kljuc) zasloni.remove(odtis)
                // »Ustavljam« zamenja, kar je o delu znano; obvestilo naslednje naloge ostane
                val tece = zasloni[odtis]
                if (tece == null) umakniDelo(app, odtis) else obvestiDelo(app, tece.kljuc, besediloDela(AppLocale.wrap(app), tece))
            }
            obvestiUstavitev(app, odtis, u)
            poIzidu(u)
            takojPoizvedi(app)
        }, "lina-ustavi-zaslon").start()
    }

    /** »Dopolni« ali »Spremeni«: besedilo je lastnik videl v polju in pritisnil Poslji, zato je vir podpisan kot tipkano (tudi po nareku). */
    fun posljiDelu(context: Context, d: Delo, ukaz: UkazZaslona, besedilo: String, poIzidu: (IzidZaslona) -> Unit) =
        vDelo(context, d.racunalnik.odtis, IzidZaslona.NEDOSEGLJIV, IzidZaslona.NAPAKA, poIzidu) { pov, id -> ZaslonLine.poslji(pov, id, d.zaslon.koda, ukaz, besedilo, VirOdgovora.TIPKANO, podpisi) }

    /** Nacrt: dovoli samo prvi korak prikazanega vprasanja. */
    fun dovoliSamoPrvi(context: Context, o: Odprto, poIzidu: (IzidZaslona) -> Unit) =
        vDelo(context, o.racunalnik.odtis, IzidZaslona.NEDOSEGLJIV, IzidZaslona.NAPAKA, poIzidu) { pov, id -> ZaslonLine.dovoliSamoPrvi(pov, id, o.vprasanje, podpisi) }

    /** Odgovor na vprasanje z Lininega zaslona velja sele, ko ga sprejme zanka: racunalnik ga zapise prej, okno ga lahko medtem prehiti. */
    private fun odgovoriZaslonu(context: Context, o: Odprto, dovoli: Boolean, poIzidu: (IzidOdgovoraVprasanja) -> Unit) = vDelo(
        context, o.racunalnik.odtis, IzidOdgovoraVprasanja.NEDOSEGLJIV, IzidOdgovoraVprasanja.NAPAKA,
        { izid: IzidOdgovoraVprasanja -> if (izid == IzidOdgovoraVprasanja.SPREJETO || izid == IzidOdgovoraVprasanja.ZAPRTO) umakni(context, o.kljuc); poIzidu(izid) },
    ) { pov, id ->
        // zavrnjen korak na Lininem zaslonu nalogo konca
        if (!dovoli) lastnikUstavlja(o.racunalnik.odtis, "zaslon-${o.vprasanje.koda}")
        val zapis = VprasanjaLine.odgovori(pov, id, o.vprasanje, dovoli, System.currentTimeMillis(), NalogaLine.nakljucno(32), NapravaKljuc::podpisiOdgovorVprasanja, NapravaKljuc::podpisiStanjeVprasanj)
        if (zapis == IzidOdgovoraVprasanja.SPREJETO) ZaslonLine.potrdi(pov, id, o.vprasanje, podpisi) else zapis
    }

    @Synchronized
    fun seUstavlja(kljuc: String): Boolean = kljuc in ustavlja

    private val podpisi = ZaslonLine.Podpisi(
        System::currentTimeMillis, { NalogaLine.nakljucno(32) }, NapravaKljuc::podpisiDogodke, NapravaKljuc::podpisiNadaljevanje,
        NapravaKljuc::podpisiUstavitev, NapravaKljuc::podpisiStanjeVprasanj, NapravaKljuc::podpisiSlikoVprasanja,
    )

    /**
     * L1b: slika okna za odprto okno na odklenjenem telefonu, samo v pomnilniku. Racunalnik oddaja najvec dve hkrati in eno na napravo; mesto
     * prenosa, ki je zastal (menjava omrezja), sprosti po 60 s, zato »zasedeno« poskusa dlje od tega. [napredek] (prejeto, vse; false = okna ni
     * vec, prenos se prekine) in [poIzidu] teceta v ozadju.
     */
    fun slika(context: Context, o: Odprto, napredek: (Long, Long) -> Boolean, poIzidu: (SlikaOkna) -> Unit) {
        val app = context.applicationContext
        Thread({
            var s: SlikaOkna = SlikaOkna.Zasedeno
            for (poskus in 0 until 45) {
                if (poskus > 0) { Thread.sleep(1_500L); if (!napredek(0, -1)) break }
                s = runCatching { naRacunalniku(app, o.racunalnik.odtis) { pov, id -> ZaslonLine.slika(pov, id, o.vprasanje, podpisi, napredek) } }.getOrNull() ?: SlikaOkna.Ni
                if (s != SlikaOkna.Zasedeno) break
            }
            (s as? SlikaOkna.Png)?.let { prejetaSlika = o.vprasanje.id to NamestitevApk.odtis(it.bajti) }
            poIzidu(s)
        }, "lina-slika-okna").start()
    }

    /** L1b: vprasanje in odtis njegove slike, ki jo je ta telefon zadnjo prejel celo. */
    @Volatile private var prejetaSlika = "" to ""

    /** L1b: »Dovoli« po ogledani sliki. */
    fun dovoliSliko(context: Context, o: Odprto, poIzidu: (IzidZaslona) -> Unit) {
        val odtis = prejetaSlika.takeIf { it.first == o.vprasanje.id }?.second ?: return poIzidu(IzidZaslona.NAPAKA)
        vDelo(context, o.racunalnik.odtis, IzidZaslona.NEDOSEGLJIV, IzidZaslona.NAPAKA, poIzidu) { pov, id -> ZaslonLine.dovoliSliko(pov, id, o.vprasanje, odtis, podpisi) }
    }

    /** Ukaz ali odgovor Lininemu zaslonu v ozadju; [nedosegljiv] in [napaka] = izida brez odgovora racunalnika. */
    private fun <T : Any> vDelo(context: Context, odtis: String, nedosegljiv: T, napaka: T, poIzidu: (T) -> Unit, ukaz: (PovezavaZLino, String) -> T) {
        val app = context.applicationContext
        Thread({
            poIzidu(runCatching { naRacunalniku(app, odtis, ukaz) ?: nedosegljiv }.getOrDefault(napaka))
            takojPoizvedi(app)
        }, "lina-ukaz-zaslonu").start()
    }

    /** Nova koda, korak, vprasanje ali konec: kartica in obvestilo ne kazeta starega stanja do naslednje poizvedbe. */
    private fun takojPoizvedi(app: Context) = delavec.execute { runCatching { poizvedi(app, vAplikaciji = true) } }

    /** Zavrnitev z obvestila. Dovolitve od tod ni. */
    fun zavrniZObvestila(context: Context, kljuc: String, poIzidu: () -> Unit) {
        val o = odprto(kljuc) ?: return poIzidu()
        odgovori(context, o, false) { poIzidu() }
    }
}

/** Budilka med delom na racunalniku in »Ustavi« z obvestila dela na Lininem zaslonu. Android jo drzi budno, dokler poizvedba ne konca; meja je pod casom, ko sistem sprejemnik steje za obstalega. */
class VprasanjaPrejemnik : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val oddaja = goAsync()
        val konec = AtomicBoolean(false)
        val zakljuci = { if (konec.compareAndSet(false, true)) oddaja.finish() }
        Handler(Looper.getMainLooper()).postDelayed({ zakljuci() }, 25_000L)
        val delo = intent.getStringExtra(VprasanjaRacunalnika.EXTRA_DELO)
        val vprasanje = intent.getStringExtra(VprasanjaRacunalnika.EXTRA_ID)
        if (intent.action == VprasanjaRacunalnika.ZAVRNI_VPRASANJE && vprasanje != null) VprasanjaRacunalnika.zavrniZObvestila(context, vprasanje) { zakljuci() }
        else if (intent.action == VprasanjaRacunalnika.USTAVI_DELO && delo != null) VprasanjaRacunalnika.ustaviDelo(context, delo) { zakljuci() }
        else VprasanjaRacunalnika.obBudilki(context) { zakljuci() }
    }
}
