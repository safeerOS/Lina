package si.safeer.lina.telecom

import android.content.Intent
import si.safeer.lina.protocol.ZdravjeTajnice
import si.safeer.lina.shell.TajnicaZdravje
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.SystemClock
import android.telecom.Call
import android.telecom.CallAudioState
import android.telecom.DisconnectCause
import android.telecom.TelecomManager
import org.junit.Before
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyBoolean
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.doNothing
import org.mockito.Mockito.doReturn
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.`when`
import si.safeer.lina.R
import si.safeer.lina.asistent.DnevnikKlicevSkupni
import si.safeer.lina.asistent.SkupniKljuci
import si.safeer.lina.protocol.CapturePorts
import si.safeer.lina.protocol.CommandAction
import si.safeer.lina.protocol.EmergencyLock
import si.safeer.lina.protocol.GatewayCommand
import si.safeer.lina.protocol.Line
import si.safeer.lina.protocol.RingTimeoutGate
import si.safeer.lina.protocol.TelecomPhase
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.KandidatMozganov
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.PomnilniskiShranjevalnik
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.PonudnikOdjemalec
import si.safeer.lina.samostojna.RazlogBrezSporocila
import si.safeer.lina.samostojna.Rezultat
import si.safeer.lina.samostojna.SintetizatorPozdrava
import si.safeer.lina.samostojna.Sporocilo
import si.safeer.lina.samostojna.live.BesedilniPogovor
import si.safeer.lina.samostojna.live.GeminiLiveOdjemalec
import si.safeer.lina.samostojna.live.GlasovnaPot
import si.safeer.lina.samostojna.live.GovorLupine
import si.safeer.lina.samostojna.live.OpenAiRealtimeOdjemalec
import si.safeer.lina.samostojna.live.PreklopniMost
import si.safeer.lina.samostojna.live.PrepisLupine
import si.safeer.lina.samostojna.live.WsFabrika
import si.safeer.lina.samostojna.live.WsPoslusalec
import si.safeer.lina.samostojna.live.WsPovezava
import si.safeer.lina.samostojna.prehod.ZvocniMost
import si.safeer.lina.shell.Dostopi
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private const val MIN = 60_000L

/** Kaj sledi poteku casa zvonjenja: Lina klic najavi, zvocni pomocnik ne tece (prava pot do zapisa razloga) ali pa preverba se traja. */
private enum class Prevzem { USPE, POMOCNIK_NE_TECE, TRAJA }

/** Kdaj klici odklopljene storitve dobijo DISCONNECTED: vrstni red z onDestroy ni zagotovljen, na nekaterih razlicicah ga v podrobnostih ni. */
private enum class Konec { NIKOLI, PRED_ONDESTROY, PO_ONDESTROY }

/**
 * Prava storitev klicev od zvonjenja do prevzema; lazen je samo Android: ura, glavna nit (vrsta del), Telecom, linija SIM in shrambe.
 * Prevzem je delo, ki ga storitev po preverbi pomocnika z druge niti vrne glavni: steje se vsak.
 */
private class Okolje(seznam: Boolean = false, dovoljene: String = "", stik: Boolean? = false, vSiliPred: Long? = null) : AutoCloseable {
    private class Delo(val ob: Long, val zap: Int, val r: Runnable)

    val t = LazniTelefon()
    val telecom: TelecomManager = mock(TelecomManager::class.java)
    private val glavna = Thread.currentThread()
    private val stareNiti = niti()
    private var ura = 1_000_000L
    private val vrsta = ArrayList<Delo>()
    private var zap = 0
    private var potekel: String? = null
    private val zapri = ArrayList<AutoCloseable>()
    private val klici = ArrayList<Klic>()
    val dnevnik = DnevnikKlicev(PomnilniskaShramba())
    private val poljeDnevnika = DnevnikKlicevSkupni::class.java.getDeclaredField("primerek").apply { isAccessible = true }
    var prevzem = Prevzem.USPE
    private val prevzemi = ArrayList<String>()
    /** Zadnje stanje mikrofona, ki ga je Telecom dobil od Line. */
    var utisan = false
    /** Klic druge aplikacije (WhatsApp, Teams): storitev ga ne dobi, vidi se samo nacin zvoka. */
    var drugaAplikacija = false
    lateinit var s: GatewayInCallService

    init {
        t.zImenikom(stik) {}
        t.prefs("lina_policy").edit().putInt("ring_timeout_sec", 25).putBoolean("allowlist_enabled", seznam).putString("allowlist", dovoljene).commit()
        t.prefs("lina_opozorilo").edit().putInt("potrjena_razlicica", 1).commit()
        vSiliPred?.let(::klicVSiliPred)
        poljeDnevnika.set(null, dnevnik)
        RouteGuard.externalPickup = false
        zapri += mockStatic(SystemClock::class.java).also { m -> m.`when`<Any> { SystemClock.elapsedRealtime() }.thenAnswer { ura } }
        zapri += mockConstruction(Handler::class.java) { h, _ ->
            `when`(h.post(any())).thenAnswer { i -> i.getArgument<Runnable>(0).let { r -> if (Thread.currentThread() === glavna) dodaj(0, r) else obPrevzemu(r) }; true }
            `when`(h.postDelayed(any(), anyLong())).thenAnswer { dodaj(it.getArgument(1), it.getArgument(0)); true }
            doAnswer { i -> synchronized(vrsta) { vrsta.removeAll { d -> d.r === i.getArgument<Runnable>(0) } }; null }.`when`(h).removeCallbacks(any())
        }
        zapri += mockConstruction(LineSource::class.java) { m, _ ->
            `when`(m.getLines()).thenReturn(listOf(Line("L1", "SIM", isEsim = false, active = true)))
            `when`(m.idOf(any())).thenReturn("L1")
        }
        val zvok = mock(AudioManager::class.java)
        `when`(zvok.mode).thenAnswer { if (drugaAplikacija) AudioManager.MODE_IN_COMMUNICATION else AudioManager.MODE_RINGTONE }
        `when`(t.ctx.getSystemService(AudioManager::class.java)).thenReturn(zvok)
        `when`(t.ctx.getSystemService(TelecomManager::class.java)).thenReturn(telecom)
        `when`(t.ctx.getString(anyInt())).thenAnswer { niz(it.getArgument(0)) }
        zazeniStoritev()
    }

    /** Uporabnik je pred [ms] klical v sili. */
    fun klicVSiliPred(ms: Long) { t.prefs(EmergencyLock.PREFS).edit().putLong(EmergencyLock.KEY_EPOCH_MS, System.currentTimeMillis() - ms).commit() }

    /**
     * Klic v sili vodi tovarniska aplikacija: sistem Linino storitev odklopi (onCallRemoved ne pride) in jo po njem naveze znova.
     */
    fun sistemOdklopi(konec: Konec) {
        val vodeni = klici.filter { CallRegistry.callIdFor(it.c) != null }
        s.onUnbind(null)
        if (konec == Konec.PRED_ONDESTROY) vodeni.forEach { it.vStanje(TelecomPhase.STATE_DISCONNECTED) }
        s.onDestroy()
        if (konec == Konec.PO_ONDESTROY) vodeni.forEach { it.vStanje(TelecomPhase.STATE_DISCONNECTED) }
        zazeniStoritev()
    }

    /** Ali je racunalnik izvedel, da je klica konec (dogodki cakajo, ker v preizkusu ni povezan). */
    fun racunalnikVeZaKonec(id: String): Boolean {
        val cakajo = si.safeer.lina.transport.GatewayRuntime::class.java.getDeclaredField("pendingEvents").apply { isAccessible = true }
            .get(null) as si.safeer.lina.protocol.PendingCallEvents
        return cakajo.encoded().any { id in it && "call.disconnected" in it }
    }

    /** Telecom storitev naveze na novo (nov primerek). */
    fun zazeniStoritev() {
        val ctx = t.ctx
        val imenik = ctx.contentResolver
        val viri = mock(android.content.res.Resources::class.java)
        `when`(viri.configuration).thenReturn(android.content.res.Configuration())
        s = Mockito.spy(GatewayInCallService::class.java)
        doReturn(viri).`when`(s).resources
        doReturn(ctx).`when`(s).applicationContext
        doReturn(imenik).`when`(s).contentResolver
        doAnswer { t.prefs(it.getArgument(0)) }.`when`(s).getSharedPreferences(anyString(), anyInt())
        doAnswer { ctx.getSystemService(it.getArgument<Class<Any>>(0)) }.`when`(s).getSystemService(any<Class<Any>>())
        doAnswer { ctx.checkSelfPermission(it.getArgument<String>(0)) }.`when`(s).checkSelfPermission(anyString())
        doNothing().`when`(s).startActivity(any())
        doAnswer { niz(it.getArgument(0)) }.`when`(s).getString(anyInt())
        doAnswer { utisan = it.getArgument(0); null }.`when`(s).setMuted(anyBoolean())
        s.onCreate()
    }

    private fun dodaj(cez: Long, r: Runnable) { synchronized(vrsta) { vrsta += Delo(ura + cez, zap++, r) } }

    /** Klic vodi Lina: delo glasovnih odjemalcev z drugih niti gre na glavno nit brez poteka casa zvonjenja. */
    var glasLine = false

    private fun obPrevzemu(r: Runnable) {
        if (glasLine) return dodaj(0, r)
        val id = checkNotNull(potekel) { "delo z druge niti brez poteka casa zvonjenja" }
        prevzemi += id
        when (prevzem) {
            Prevzem.USPE -> dodaj(0) { LinaCallGate.announce(id) }
            Prevzem.POMOCNIK_NE_TECE -> dodaj(0, r)
            Prevzem.TRAJA -> dodaj(5_000) { LinaCallGate.announce(id) }
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun casovniki() = GatewayInCallService::class.java.getDeclaredField("timers").apply { isAccessible = true }.get(s) as Map<String, Runnable>

    private fun niti(): Set<Thread> = arrayOfNulls<Thread>(Thread.activeCount() + 32).also { Thread.enumerate(it) }.filterNotNull().toSet()

    /** Preverba pomocnika, seznam blokiranih in dnevnik tecejo v svojih nitih: pocakamo jih, da je izid dolocen. */
    private fun pocakajNiti() {
        for (n in niti() - stareNiti) if (n.name.startsWith("Thread-") || n.name.startsWith("lina-")) n.join(10_000)
    }

    /** Ura tece, dela glavne niti se izvedejo po vrsti. */
    fun napredi(ms: Long) {
        val konec = ura + ms
        while (true) {
            val d = synchronized(vrsta) { vrsta.filter { it.ob <= konec }.minWithOrNull(compareBy({ it.ob }, { it.zap }))?.also { vrsta.remove(it) } } ?: break
            ura = maxOf(ura, d.ob)
            potekel = casovniki().entries.firstOrNull { it.value === d.r }?.key
            d.r.run()
            pocakajNiti()
        }
        ura = konec
        pocakajNiti()
    }

    /** Telecom javi zvocne poti, ki so na voljo, in stanje mikrofona. */
    fun zvok(naVoljo: Int = CallAudioState.ROUTE_EARPIECE or CallAudioState.ROUTE_SPEAKER, utisan: Boolean = this.utisan) {
        val z = mock(CallAudioState::class.java)
        `when`(z.supportedRouteMask).thenReturn(naVoljo); `when`(z.route).thenReturn(CallAudioState.ROUTE_SPEAKER); `when`(z.isMuted).thenReturn(utisan)
        this.utisan = utisan
        s.onCallAudioStateChanged(z)
        napredi(0)
    }

    fun niz(id: Int) = "niz $id"
    /** Razlogi, ki jih uporabnik vidi v seznamu klicev. */
    fun razlogi() = dnevnik.seznam().map { it.brezSporocilaRazlog }
    fun blokirane() = NezeleniTelefon.dobi(t.ctx).blokirane
    fun dohodni(stevilka: String?, vararg oznake: Int) = Klic(stevilka, Call.Details.DIRECTION_INCOMING, oznake).pride()
    fun odhodni(stevilka: String) = Klic(stevilka, Call.Details.DIRECTION_OUTGOING, intArrayOf()).pride()
    /** Isti zvoneci klic, ki ga Telecom po ponovni vezavi doda kot nov Call. */
    fun vrnjen(k: Klic) = Klic(k.stevilka, Call.Details.DIRECTION_INCOMING, intArrayOf()).also { it.nastal = k.nastal }.pride()
    /** Ze sprejet dohodni klic, ki ga Telecom ob ponovni vezavi doda kot nov Call. */
    fun zivi(stevilka: String, stanje: Int) = Klic(stevilka, Call.Details.DIRECTION_INCOMING, intArrayOf(), stanje).pride()

    /** Uporabnik poklice s tipkovnice Line; vrne, ali je bil mikrofon utisan v trenutku, ko je Telecom klic dobil (null = ni ga dobil). */
    fun poklici(stevilka: String): Boolean? {
        var obOddaji: Boolean? = null
        doAnswer { obOddaji = utisan; null }.`when`(telecom).placeCall(any(), any())
        CallCommandController(t.ctx).placeLocalCall("moj", stevilka) {}
        napredi(0)
        return obOddaji
    }

    inner class Klic(
        var stevilka: String?, smer: Int, oznake: IntArray,
        private var stanje: Int = if (smer == Call.Details.DIRECTION_INCOMING) TelecomPhase.STATE_RINGING else TelecomPhase.STATE_DIALING,
    ) {
        private val d: Call.Details = podrobnosti(*oznake)
        var vzrokKonca = 0
        var nastal = 1_000L + klici.size
        val c: Call = mock(Call::class.java)
        private var cb: Call.Callback? = null
        var zavrnjen = 0
        lateinit var id: String
        val prevzemov get() = prevzemi.count { it == id }

        init {
            val u = mock(Uri::class.java)
            val vzrok = mock(DisconnectCause::class.java)
            `when`(u.schemeSpecificPart).thenAnswer { stevilka }
            `when`(d.handle).thenAnswer { if (stevilka == null) null else u }
            `when`(d.callDirection).thenReturn(smer)
            `when`(vzrok.code).thenAnswer { vzrokKonca }
            `when`(d.creationTimeMillis).thenAnswer { nastal }
            `when`(d.disconnectCause).thenReturn(vzrok)
            `when`(c.details).thenReturn(d)
            @Suppress("DEPRECATION") `when`(c.state).thenAnswer { stanje }
            doAnswer { cb = it.getArgument(0); null }.`when`(c).registerCallback(any())
            doAnswer { zavrnjen++; null }.`when`(c).reject(anyBoolean(), any())
            klici += this
        }

        fun pride() = apply { s.onCallAdded(c); id = CallRegistry.callIdFor(c)!!; napredi(0) }
        fun vStanje(n: Int) { stanje = n; cb!!.onStateChanged(c, n); napredi(0) }
        fun podrobnostiSpremenjene() { cb!!.onDetailsChanged(c, d); napredi(0) }
        fun konec() { vStanje(TelecomPhase.STATE_DISCONNECTED); s.onCallRemoved(c); napredi(0) }

        /** Uporabnik dvigne na zaslonu Line. */
        fun dvigneUporabnik() = apply {
            CallCommandController(t.ctx).performLocal(GatewayCommand("ui", id, CommandAction.ANSWER)) {}
            napredi(0)
            vStanje(TelecomPhase.STATE_ACTIVE)
        }

        /** Lina je klic najavila, utisala mikrofon in ga dvignila. */
        fun dvigneLina() = apply {
            LinaCallGate.announce(id)
            UtisanMikrofon.utisaj(s)
            assertTrue(LinaCallGate.beginAnswer(id))
            vStanje(TelecomPhase.STATE_ACTIVE)
            assertTrue(LinaCallGate.isOwned(id) && utisan)
        }
    }

    override fun close() {
        for (k in klici) CallRegistry.remove(k.c)?.let(LinaCallGate::clear)
        s.onDestroy()
        (GatewayInCallService::class.java.getDeclaredField("odlozeniNeprevzeti").apply { isAccessible = true }.get(null) as MutableMap<*, *>).clear()
        UtisanMikrofon.utisano = false
        RouteGuard.externalPickup = false
        poljeDnevnika.set(null, null)
        zapri.asReversed().forEach { it.close() }
    }
}

/** Prevzem klica, mikrofon in klic v sili v pravi storitvi klicev (pregled 22. 12. 2026). Stevilke so izmisljene, stevilke v sili ne klice nihce. */
class StoritevKlicevTest {
    private val a = "+38640000001"
    private val b = "+38640000002"
    private val center = "+38610000010"
    private val tujec = "+21600000001"

    /** Kontrola ob vsakem preizkusu: nobeno pravilo ne sme ustaviti ali podvojiti navadnega prevzema (TelecomManager.isInCall bi ga ustavil). */
    @Before fun `sam klic zvoni uporabniku 25 s, nato ga Lina dvigne enkrat`() = Okolje().use { o ->
        val k = o.dohodni(b)
        o.napredi(24_900)
        assertEquals(0, k.prevzemov)
        o.napredi(1_100)
        assertEquals(1, k.prevzemov)
        o.napredi(2 * MIN)
        assertEquals(1, k.prevzemov)
        assertEquals(emptyList(), o.razlogi())
    }

    // --- ponovna presoja zvonecega klica ---

    @Test fun `klic, ki je zazvonil med uporabnikovim pogovorom, Lina prevzame po njem, uporabnik ima spet ves cas zvonjenja`() = Okolje().use { o ->
        val prvi = o.dohodni(a).dvigneUporabnik()
        o.napredi(MIN)
        val drugi = o.dohodni(b)
        o.napredi(8_000)
        prvi.konec()
        o.napredi(24_900)
        assertEquals(0, drugi.prevzemov)
        o.napredi(2 * MIN)
        assertEquals(1, drugi.prevzemov)
        assertEquals(0, prvi.prevzemov)
    }

    @Test fun `od dveh klicev, ki zvonita hkrati, Lina prevzame tistega, ki ostane`() {
        for (ostanePrvi in listOf(false, true)) Okolje().use { o ->
            val prvi = o.dohodni(a)
            o.napredi(2_000)
            val drugi = o.dohodni(b)
            o.napredi(24_000)
            assertEquals(0, prvi.prevzemov + drugi.prevzemov, "dokler zvonita oba, Lina drugega ne bi smela dati na cakanje")
            val (ostane, obesi) = if (ostanePrvi) prvi to drugi else drugi to prvi
            obesi.konec()
            o.napredi(2 * MIN)
            assertEquals(1 to 0, ostane.prevzemov to obesi.prevzemov)
        }
    }

    @Test fun `cas zvonjenja potece med uporabnikovim odhodnim klicem, Lina prevzame po njem`() = Okolje().use { o ->
        val drugi = o.dohodni(b)
        o.napredi(10_000)
        val moj = o.odhodni(a).apply { vStanje(TelecomPhase.STATE_ACTIVE) }
        o.napredi(15_100)
        assertEquals(0, drugi.prevzemov)
        assertEquals(emptyList(), o.razlogi(), "pogovor na telefonu ni klic druge aplikacije")
        moj.konec()
        o.napredi(2 * MIN)
        assertEquals(1, drugi.prevzemov)
    }

    @Test fun `znan klicatelj, ki zvoni med Lininim klicem po klicu v sili, je prevzet po njem, neznan zvoni uporabniku`() {
        for (stik in listOf(true, false)) Okolje(stik = stik, vSiliPred = 60 * MIN).use { o ->
            val prvi = o.dohodni(a).dvigneLina()
            val drugi = o.dohodni(b)
            o.napredi(30_000)
            assertEquals(0 to 0, drugi.zavrnjen to drugi.prevzemov, "24 ur po klicu v sili ni zasedenega znaka, Lina pa vodi en klic")
            prvi.konec()
            o.napredi(2 * MIN)
            assertEquals(if (stik) 1 else 0, drugi.prevzemov)
        }
    }

    @Test fun `brez klica v sili dobi drugi klic med Lininim zaseden znak in se na zaslonu ne pokaze niti za hip`() = Okolje().use { o ->
        o.dohodni(a).dvigneLina()
        val zvoni = HashSet<String>() // kar bi zaslon klica ob katerem koli obvestilu registra pokazal kot zvonece
        val zaslon = CallRegistry.Listener {
            for (e in CallRegistry.snapshot()) if (CallRegistry.androidState(e.call) == TelecomPhase.STATE_RINGING && !CallRegistry.wasBusyRejected(e.callId)) zvoni += e.callId
        }
        CallRegistry.addListener(zaslon)
        try {
            val drugi = o.dohodni(b)
            o.napredi(2 * MIN)
            assertEquals(1 to 0, drugi.zavrnjen to drugi.prevzemov)
            assertEquals(emptySet(), zvoni)
        } finally { CallRegistry.removeListener(zaslon) }
    }

    @Test fun `odklop slusalk med zvonjenjem Lini vrne prevzem`() = Okolje().use { o ->
        o.zvok(CallAudioState.ROUTE_WIRED_HEADSET or CallAudioState.ROUTE_SPEAKER)
        val k = o.dohodni(b)
        o.napredi(3_000)
        o.zvok(CallAudioState.ROUTE_WIRED_HEADSET or CallAudioState.ROUTE_SPEAKER)
        o.napredi(MIN)
        assertEquals(0, k.prevzemov, "s slusalkami klic zvoni uporabniku")
        o.zvok()
        o.napredi(2 * MIN)
        assertEquals(1, k.prevzemov)
    }

    @Test fun `stevilka, ki pride po zacetku zvonjenja, je presojena znova`() = Okolje(seznam = true, dovoljene = b).use { o ->
        val k = o.dohodni(null)
        o.napredi(500)
        k.stevilka = b
        k.podrobnostiSpremenjene()
        o.napredi(2 * MIN)
        assertEquals(1, k.prevzemov)
    }

    @Test fun `zavrnjen klic, ki ga Telecom se odstranjuje, drugemu ne vzame prevzema`() = Okolje().use { o ->
        assertTrue(NezeleniTelefon.spremeni(o.t.ctx) { it.blokiraj(a, true, System.currentTimeMillis()) })
        val blokiran = o.dohodni(a)
        val drugi = o.dohodni(b)
        o.napredi(500)
        blokiran.konec()
        o.napredi(2 * MIN)
        assertEquals(1 to 0, blokiran.zavrnjen to blokiran.prevzemov)
        assertEquals(1, drugi.prevzemov)
    }

    /** Preverba pomocnika traja; klic medtem se zvoni in dobiva dogodke. */
    @Test fun `med prevzemom, ki ze tece, se drugi ne zacne`() = Okolje().use { o ->
        o.prevzem = Prevzem.TRAJA
        val k = o.dohodni(b)
        o.napredi(25_000)
        assertEquals(1, k.prevzemov)
        k.podrobnostiSpremenjene()
        o.zvok()
        o.dohodni(null).konec()
        o.napredi(2 * MIN)
        assertEquals(1, k.prevzemov)
    }

    @Test fun `neuspel prevzem se ob naslednji spremembi klica poskusi znova, prevzet klic nima zapisa`() = Okolje().use { o ->
        o.prevzem = Prevzem.POMOCNIK_NE_TECE
        val k = o.dohodni(b)
        o.napredi(26_000)
        k.podrobnostiSpremenjene()
        o.napredi(1_000)
        assertEquals(2, k.prevzemov)
        assertEquals(emptyList(), o.razlogi())
        o.prevzem = Prevzem.USPE
        k.podrobnostiSpremenjene()
        o.napredi(2 * MIN)
        assertEquals(3, k.prevzemov)
        assertTrue(LinaCallGate.isAnnounced(k.id))
        k.konec()
        assertEquals(emptyList(), o.razlogi(), "pozneje prevzet klic ni neprevzet")
    }

    @Test fun `klica, ki ga je dvignil ali zavrnil uporabnik, nova presoja ne vzame`() = Okolje().use { o ->
        val prvi = o.dohodni(a)
        val drugi = o.dohodni(b).dvigneUporabnik()
        prvi.konec()
        drugi.podrobnostiSpremenjene()
        o.zvok()
        o.napredi(2 * MIN)
        assertEquals(0, prvi.prevzemov + drugi.prevzemov)
    }

    // --- klic druge aplikacije ---

    @Test fun `med klicem druge aplikacije Lina ne dvigne, razlog je v seznamu klicev`() = Okolje().use { o ->
        o.drugaAplikacija = true
        val k = o.dohodni(b)
        o.napredi(2 * MIN)
        assertEquals(0 to 0, k.prevzemov to k.zavrnjen, "klic zvoni uporabniku")
        k.podrobnostiSpremenjene()
        o.napredi(MIN)
        assertEquals(emptyList(), o.razlogi(), "dokler zvoni, ga uporabnik se lahko dvigne")
        k.konec()
        assertEquals(listOf(RingTimeoutGate.DRUGA_APLIKACIJA), o.razlogi())
    }

    @Test fun `klic, ki ga Lina ni prevzela, uporabnik pa ga je dvignil sam, ni neprevzet`() = Okolje().use { o ->
        o.prevzem = Prevzem.POMOCNIK_NE_TECE
        val k = o.dohodni(b)
        o.napredi(26_000)
        k.dvigneUporabnik().konec()
        assertEquals(emptyList(), o.razlogi())
    }

    @Test fun `sistem odklopi storitev med zvonjenjem, razlog neprevzetega klica se ne izgubi`() {
        for (konec in Konec.values()) Okolje().use { o ->
            o.prevzem = Prevzem.POMOCNIK_NE_TECE
            o.dohodni(b)
            o.napredi(26_000)
            o.sistemOdklopi(konec)
            o.napredi(2 * MIN)
            assertEquals(listOf(RingTimeoutGate.NI_POMOCNIKA), o.razlogi(), "$konec")
        }
    }

    @Test fun `klic se po ponovni vezavi vrne, uporabnikov dvig ni zgresen, nesprejet klic ima en zapis`() {
        for (konec in Konec.values()) for (dvigne in listOf(true, false)) for (odklopov in 1..2) Okolje().use { o ->
            o.prevzem = Prevzem.POMOCNIK_NE_TECE
            var k = o.dohodni(b)
            o.napredi(26_000)
            repeat(odklopov) {
                o.sistemOdklopi(konec)
                o.napredi(20_000)
                k = o.vrnjen(k)
            }
            o.napredi(50_000)
            assertEquals(emptyList(), o.razlogi(), "dokler zvoni: $konec, odklopov=$odklopov")
            if (dvigne) k.dvigneUporabnik()
            k.konec()
            o.napredi(5 * MIN)
            assertEquals(if (dvigne) emptyList() else listOf(RingTimeoutGate.NI_POMOCNIKA), o.razlogi(), "$konec, dvigne=$dvigne, odklopov=$odklopov")
        }
    }

    @Test fun `drugi odklop istega klica, zapis prvega odklopa ga ne prehiti`() = Okolje().use { o ->
        o.prevzem = Prevzem.POMOCNIK_NE_TECE
        val k = o.dohodni(b)
        o.napredi(26_000)
        o.sistemOdklopi(Konec.PRED_ONDESTROY)
        o.napredi(5_000)
        val drugic = o.vrnjen(k)
        o.napredi(5_000)
        o.sistemOdklopi(Konec.PRED_ONDESTROY)
        o.napredi(55_000) // prvi rok (60 s) je potekel, drugi se ne
        assertEquals(emptyList(), o.razlogi())
        o.vrnjen(drugic).dvigneUporabnik().konec()
        o.napredi(5 * MIN)
        assertEquals(emptyList(), o.razlogi())
    }

    /** V preizkusu je InCallService.onUnbind prazen, v telefonu pa klice oznaci kot koncane: zajem mora biti pred njim. */
    @Test fun `zvoneci klici so zajeti, preden jih Android ob odklopu oznaci kot koncane`() {
        val telo = java.io.File("src/main/kotlin/si/safeer/lina/telecom/GatewayInCallService.kt").readText().substringAfter("override fun onUnbind(").substringBefore("\n    }\n")
        assertTrue(telo.indexOf("zvoniliObOdklopu =") in 0 until telo.indexOf("super.onUnbind("))
    }

    @Test fun `klic, ki ga uporabnik zavrne ali sprejme na drugi napravi, ni zgresen`() {
        for (vzrok in listOf(DisconnectCause.REJECTED, DisconnectCause.ANSWERED_ELSEWHERE, DisconnectCause.CALL_PULLED, DisconnectCause.MISSED)) Okolje().use { o ->
            o.prevzem = Prevzem.POMOCNIK_NE_TECE
            val k = o.dohodni(b)
            o.napredi(26_000)
            k.vzrokKonca = vzrok
            k.konec()
            assertEquals(if (vzrok == DisconnectCause.MISSED) listOf(RingTimeoutGate.NI_POMOCNIKA) else emptyList(), o.razlogi(), "vzrok $vzrok")
        }
    }

    @Test fun `klic, zavrnjen na zaslonu Line, ni zgresen tudi brez vzroka sistema`() = Okolje().use { o ->
        o.prevzem = Prevzem.POMOCNIK_NE_TECE
        val k = o.dohodni(b)
        o.napredi(26_000)
        CallCommandController(o.t.ctx).performLocal(GatewayCommand("ui", k.id, CommandAction.REJECT)) {}
        o.napredi(0)
        k.konec()
        assertEquals(emptyList(), o.razlogi())
    }

    @Test fun `klic druge aplikacije se konca pred iztekom, Lina dvigne kot obicajno`() = Okolje().use { o ->
        o.drugaAplikacija = true
        val k = o.dohodni(b)
        o.napredi(10_000)
        o.drugaAplikacija = false
        o.napredi(14_900)
        assertEquals(0, k.prevzemov)
        o.napredi(1_100)
        assertEquals(1, k.prevzemov)
        assertEquals(emptyList(), o.razlogi())
    }

    @Test fun `klic, ki ga Lina ne bi vzela, zaradi druge aplikacije nima zapisa`() = Okolje(seznam = true, dovoljene = a).use { o ->
        o.drugaAplikacija = true
        o.dohodni(b)
        o.napredi(2 * MIN)
        assertEquals(emptyList(), o.razlogi())
    }

    // --- pogovor z modelom, ko zvoni drug klic ---

    private class Pogovor : ZvocniMost {
        var koncev = 0
        override fun vKlic(okvir: ByteArray) {}
        override fun nastaviIzhod(posljiOkvir: (ByteArray) -> Unit) {}
        override fun pocisti() {}
        override fun konecKlica() { koncev++ }
    }

    /** Lina vodi klic, telefon je v 24 urah po klicu v sili (drugi klic zato zvoni, zasedenega znaka ni). */
    private fun medLininimKlicem(delo: Okolje.(Pogovor, Okolje.Klic) -> Unit) = Okolje(vSiliPred = 60 * MIN).use { o ->
        val pogovor = Pogovor()
        LokalniPrehodUpravljalnik.most = PreklopniMost(pogovor)
        try { o.delo(pogovor, o.dohodni(a).dvigneLina()) } finally { LokalniPrehodUpravljalnik.most = null }
    }

    @Test fun `ko zvoni drug klic, se zvok Lininega ustavi, pogovor z modelom pa pocaka, dokler klic vodi Lina`() = medLininimKlicem { pogovor, prvi ->
        val drugi = dohodni(center)
        fun stanje() = listOf(CallLine.permitsCapture(prvi.id), CallLine.linaVodi(prvi.id), CallLine.linaVodi(drugi.id))
        assertEquals(listOf(false, true, false), stanje())
        drugi.dvigneUporabnik()
        prvi.vStanje(TelecomPhase.STATE_HOLDING)
        assertEquals(listOf(false, true, false), stanje(), "Linin klic je na cakanju, drugega vodi uporabnik")
        drugi.konec()
        prvi.vStanje(TelecomPhase.STATE_ACTIVE)
        assertEquals(listOf(true, true, false), stanje())
        assertEquals(0, pogovor.koncev)
        prvi.vStanje(TelecomPhase.STATE_DISCONNECTED)
        assertFalse(CallLine.linaVodi(prvi.id), "koncan klic")
        prvi.konec()
        assertEquals(1, pogovor.koncev)
        val vir = java.io.File("src/main/kotlin/si/safeer/lina/telecom/LokalniPrehodUpravljalnik.kt").readText()
        assertTrue(vir.contains("LokalniPrehod(sslContext, zeton, preklopni, klicTece = CallLine::linaVodi, besedila = prepis)"))
    }

    /** Zadrzan pogovor nima zvocne poti, ki bi se zaprla: zapreti ga mora vsak, ki klic vzame Lini. */
    @Test fun `klic, ki ga Lina ne vodi vec, zapre tudi pogovor, ki caka`() {
        val poti = mapOf<String, Okolje.(Okolje.Klic) -> Unit>(
            "uporabnik ga prevzame" to { PrevzemKlica.ustavi(it.id) },
            "zajem se ne da nadaljevati, klic dobi uporabnik" to {
                val vrata = Class.forName("si.safeer.lina.audio.CallAudioBridge\$Ports").getDeclaredField("INSTANCE").apply { isAccessible = true }.get(null)
                (vrata as CapturePorts).markManual(it.id)
            },
            "sistem storitev odklopi (klic v sili)" to { s.onDestroy() },
        )
        for ((ime, pot) in poti) medLininimKlicem { pogovor, prvi ->
            dohodni(center)
            assertEquals(0, pogovor.koncev, ime)
            pot(prvi)
            napredi(0)
            assertEquals(1, pogovor.koncev, ime)
        }
    }

    /**
     * Lastnik 28. 12. 2026: »Ampak ce je drugi ponudnik mozganov deloval, bi se morala Lina oglasiti.« Prijava Google odpove, ko je klic ze
     * dvignjen: isti klic prevzame OpenAI; brez njega Lina klic prekine in seznam klicev pove, zakaj. Lazen je samo splet.
     */
    @Test fun `ko prijava Google odpove ob dvigu, isti klic prevzame OpenAI, brez njega ga Lina prekine z razlogom`() {
        for (openAi in listOf(true, false)) Okolje().use { o ->
            fun shramba(k: String?) = PomnilniskiShranjevalnik().apply { k?.let { shrani(KljucGemini(it)) } }
            val naslovi = CopyOnWriteArrayList<String>()
            val splet = object : WsFabrika {
                override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec) =
                    object : WsPovezava { override fun posiljiBesedilo(besedilo: String) {}; override fun zapri(koda: Int, razlog: String) {} }
                        .also { naslovi += url; poslusalec.onOpen(it) }
            }
            val gemini = GeminiLiveOdjemalec(apiKljuc = shramba(null), googleZeton = { null }, projekt = { "p" }, dnevnik = o.dnevnik, wsFabrika = splet)
            LokalniPrehodUpravljalnik.gemini = gemini
            LokalniPrehodUpravljalnik.openai = OpenAiRealtimeOdjemalec(shramba(if (openAi) "sk-" + "izmisljen-".repeat(3) else null), o.dnevnik, splet)
            LokalniPrehodUpravljalnik.most = PreklopniMost(gemini)
            try {
                val k = o.dohodni(b)
                var koncev = 0
                doAnswer { koncev++; null }.`when`(k.c).disconnect()
                o.glasLine = true
                LinaCallGate.announce(k.id)
                LokalniKrmilnik(o.t.ctx).emitCallAdded(k.id, k.c, GlasovnaPot.GEMINI)
                val rok = System.currentTimeMillis() + 5_000
                while (naslovi.isEmpty() && koncev == 0 && System.currentTimeMillis() < rok) { o.napredi(0); Thread.sleep(10) }
                Mockito.verify(k.c).answer(anyInt())
                if (openAi) {
                    assertTrue(naslovi.single().startsWith("wss://api.openai.com/"), "$naslovi")
                    assertEquals(0, koncev, "klicatelj ostane na zvezi")
                    LokalniKrmilnik(o.t.ctx).emitCallRemoved(k.id, k.c)
                    assertFalse(RazlogBrezSporocila.BREZ_GLASU in o.razlogi())
                } else {
                    o.napredi(0)
                    assertEquals(1, koncev)
                    assertTrue(RazlogBrezSporocila.BREZ_GLASU in o.razlogi(), "${o.razlogi()}")
                }
                assertEquals(listOf(b), o.dnevnik.seznam().map { it.stevilka }.filter { it != "Sistem" }, "en klic = en zapis s stevilko klicatelja")
            } finally {
                LokalniPrehodUpravljalnik.gemini = null; LokalniPrehodUpravljalnik.openai = null; LokalniPrehodUpravljalnik.most = null
            }
        }
    }

    /**
     * Isti dan: prijava Google ne dela, kljuca OpenAI ni, Claude dela. Klic prevzame Claude z glasom telefona. Lazni so splet, odgovor ponudnika,
     * lupina in glas telefona; odlocitev o poti, predaja, pogovor in zapis so pravi.
     */
    @Test fun `ko prijava Google odpove in dela samo Claude, isti klic prevzame Claude z glasom telefona`() = Okolje().use { o ->
        val c = o.t.ctx
        Dostopi(o.t).use { d ->
            SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
            d.kljuc(Ponudnik.CLAUDE, d.drugi); d.govorTelefona()
            val vprasan = CopyOnWriteArrayList<String>()
            val claude = object : PonudnikOdjemalec {
                override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
                    vprasan += zgodovina.last().besedilo
                    return Rezultat.Besedilo("""{"povej":"Zapisala sem.","konec":false,"sporocilo":{"ime":"Ana","priimek":"Izmišljena","podjetje":"","sporocilo":"Pride jutri."}}""")
                }
            }
            val prepis = PrepisLupine()
            val pogovor = BesedilniPogovor(
                prepis, { listOf(KandidatMozganov("claude", "model", odtis = "o") to claude) },
                object : SintetizatorPozdrava { override fun sintetiziraj(besedilo: String) = ByteArray(besedilo.length * 640) },
            )
            val gemini = GeminiLiveOdjemalec(
                apiKljuc = PomnilniskiShranjevalnik(), googleZeton = { null }, projekt = { "p" }, dnevnik = o.dnevnik,
                wsFabrika = object : WsFabrika {
                    override fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec) = error("brez zetona povezave ni")
                },
            )
            LokalniPrehodUpravljalnik.gemini = gemini
            LokalniPrehodUpravljalnik.openai = OpenAiRealtimeOdjemalec(PomnilniskiShranjevalnik(), o.dnevnik, pogovor)
            LokalniPrehodUpravljalnik.besedilo = OpenAiRealtimeOdjemalec(BesedilnaPot.odtisi(c), o.dnevnik, pogovor, ime = "Glas telefona", glasTelefona = true)
            val most = PreklopniMost(gemini)
            LokalniPrehodUpravljalnik.most = most
            try {
                assertEquals(null, SamostojnaPripravljenost.glasovnaPot(c), "brez samopreizkusa klic zvoni uporabniku")
                assertTrue(BesedilnaPot.preizkusi(c))
                assertEquals(GlasovnaPot.BESEDILO, SamostojnaPripravljenost.glasovnaPot(c))
                val k = o.dohodni(b)
                var koncev = 0
                doAnswer { koncev++; null }.`when`(k.c).disconnect()
                o.glasLine = true
                LinaCallGate.announce(k.id)
                LokalniKrmilnik(c).emitCallAdded(k.id, k.c, GlasovnaPot.GEMINI)
                prepis.odprto { ukaz ->
                    if (GovorLupine.preberiUkaz(ukaz) == true) prepis.sporocilo(GovorLupine.sporocilo(GovorLupine.Stanje.PRIPRAVLJENA))
                }
                val okvirjev = AtomicInteger()
                most.nastaviIzhod { okvirjev.incrementAndGet() }
                fun pocakaj(kaj: String, je: () -> Boolean) {
                    val rok = System.currentTimeMillis() + 10_000
                    while (!je()) { check(System.currentTimeMillis() < rok) { "$kaj: ${o.razlogi()} ${o.dnevnik.seznam()}" }; o.napredi(0); Thread.sleep(10) }
                }
                pocakaj("pozdrav") { okvirjev.get() > 0 }
                Mockito.verify(k.c).answer(anyInt())
                // meja pred prepisom, po koncu pozdrava: odgovor, ki prispe takoj, ne sme steti vanjo
                var pozdrav = 0
                pocakaj("konec pozdrava") { pozdrav = okvirjev.get(); Thread.sleep(500); okvirjev.get() == pozdrav }
                prepis.sporocilo(GovorLupine.sporocilo(GovorLupine.Stanje.BESEDILO, "Povejte, da pridem jutri.", koncno = true))
                pocakaj("vprasanje ponudniku") { vprasan.isNotEmpty() }
                assertTrue("Povejte, da pridem jutri." in vprasan.first(), vprasan.first())
                pocakaj("klicatelj slisi odgovor") { okvirjev.get() > pozdrav }
                assertEquals(0, koncev, "klicatelj ostane na zvezi")
                LokalniKrmilnik(c).emitCallRemoved(k.id, k.c)
                val zapis = o.dnevnik.seznam().single { it.stevilka != "Sistem" }
                assertEquals(b to "Pride jutri.", zapis.stevilka to zapis.sporocilo, "en klic = en zapis s stevilko klicatelja in sporocilom")
                assertTrue(zapis.prepisPogovora.any { it.besedilo == "Zapisala sem." }, "${zapis.prepisPogovora}")
                assertFalse(RazlogBrezSporocila.BREZ_GLASU in o.razlogi())
            } finally {
                LokalniPrehodUpravljalnik.gemini = null; LokalniPrehodUpravljalnik.openai = null; LokalniPrehodUpravljalnik.besedilo = null; LokalniPrehodUpravljalnik.most = null
            }
        }
    }

    @Test fun `med zvonjenjem odpovedan glas telefona pot zapre, da telefon zvoni uporabniku`() = Okolje().use { o ->
        val c = o.t.ctx
        Dostopi(o.t).use { d ->
            SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
            d.kljuc(Ponudnik.CLAUDE, d.drugi); d.govorTelefona()
            o.t.klicTece = false
            assertTrue(BesedilnaPot.preizkusi(c))
            d.govorTelefona(glas = false)
            val pot = Mockito.mock(OpenAiRealtimeOdjemalec::class.java); `when`(pot.imaPot()).thenReturn(true)
            val nit = TajnicaZdravje.vNiti; val preverbe = java.util.concurrent.CopyOnWriteArrayList<() -> Unit>()
            TajnicaZdravje.vNiti = { preverbe += it }
            LokalniPrehodUpravljalnik.besedilo = pot
            LokalniPrehodUpravljalnik.gemini = Mockito.mock(GeminiLiveOdjemalec::class.java)
            try {
                o.dohodni(b)
                val rok = System.currentTimeMillis() + 5_000
                while (BesedilnaPot.stanje(c) == ZdravjeTajnice.Besedilo.VELJA && System.currentTimeMillis() < rok) Thread.sleep(10)
                assertEquals(ZdravjeTajnice.Besedilo.NEZNANO, BesedilnaPot.stanje(c))
            } finally {
                LokalniPrehodUpravljalnik.gemini = null; LokalniPrehodUpravljalnik.besedilo = null
                TajnicaZdravje.vNiti = nit
                mockConstruction(si.safeer.lina.shell.ShellClient::class.java).use { mockConstruction(Intent::class.java, Mockito.withSettings().defaultAnswer(Mockito.RETURNS_SELF)).use { preverbe.forEach { it() } } }
            }
        }
    }

    /** Povezava z lupino pade tudi brez zadrzanja: samo klic na cakanju sme cakati brez meje. */
    @Test fun `tretja pot loci zadrzan Linin klic od padle povezave`() = Okolje().use { o ->
        val pogovor = LokalniPrehodUpravljalnik.besedilniPogovor(o.t.ctx, PrepisLupine())
        @Suppress("UNCHECKED_CAST")
        val zadrzan = pogovor.javaClass.getDeclaredField("zadrzanKlic").apply { isAccessible = true }.get(pogovor) as () -> Boolean
        val k = o.dohodni(a).dvigneLina()
        assertFalse(zadrzan(), "klic tece: tisina je okvara")
        k.vStanje(TelecomPhase.STATE_HOLDING)
        assertTrue(zadrzan())
        k.vStanje(TelecomPhase.STATE_ACTIVE)
        assertFalse(zadrzan())
    }

    /** Klic v mostu brez odjemalca (prehod se ni zagnan): Lina ne dvigne v tisino, telefon zvoni uporabniku. */
    @Test fun `brez glasovnega odjemalca Lina klica ne dvigne`() = Okolje().use { o ->
        val k = o.dohodni(b)
        LinaCallGate.announce(k.id)
        LokalniKrmilnik(o.t.ctx).emitCallAdded(k.id, k.c, GlasovnaPot.GEMINI)
        o.napredi(0)
        Mockito.verify(k.c, Mockito.never()).answer(anyInt())
    }

    // --- mikrofon ---

    /** Telecom ob dvigu mikrofon odklopi in javi novo stanje (Samsung): kdo je govoril zadnji, odloca Lina. */
    private fun Okolje.telecomOdklopi() = zvok(utisan = false)

    @Test fun `uporabnik med Lininim klicem dvigne povratni klic centra, center ga slisi, po njem je Linin klic spet utisan`() = Okolje(vSiliPred = 60 * MIN).use { o ->
        val prvi = o.dohodni(a).dvigneLina()
        val klicCentra = o.dohodni(center)
        o.zvok()
        assertTrue(o.utisan, "center samo zvoni, uporabnik se ne govori")
        klicCentra.dvigneUporabnik()
        assertFalse(o.utisan)
        prvi.vStanje(TelecomPhase.STATE_HOLDING)
        o.telecomOdklopi()
        assertFalse(o.utisan)
        klicCentra.konec()
        prvi.vStanje(TelecomPhase.STATE_ACTIVE)
        assertTrue(o.utisan, "Lina spet govori sama")
        o.telecomOdklopi()
        assertTrue(o.utisan)
        prvi.konec()
        assertFalse(o.utisan)
    }

    /** Vrstni red dogodkov ni zagotovljen: Linin klic je lahko spet aktiven, se preden je uporabnikov koncan ali odstranjen. */
    @Test fun `Linin klic se nadaljuje pred koncem uporabnikovega, mikrofon je vseeno utisan`() {
        for (sele in listOf("na cakanju", "koncan", "odstranjen")) Okolje().use { o ->
            val prvi = o.dohodni(a).dvigneLina()
            val moj = o.odhodni(b)
            prvi.vStanje(TelecomPhase.STATE_HOLDING)
            moj.vStanje(TelecomPhase.STATE_ACTIVE)
            assertFalse(o.utisan, "uporabnik govori v svojem klicu")
            prvi.vStanje(TelecomPhase.STATE_ACTIVE)
            assertFalse(o.utisan, "dokler je uporabnikov klic aktiven, ga mora druga stran slisati")
            when (sele) {
                "na cakanju" -> moj.vStanje(TelecomPhase.STATE_HOLDING)
                "koncan" -> moj.vStanje(TelecomPhase.STATE_DISCONNECTED)
                else -> moj.konec()
            }
            assertTrue(o.utisan, sele)
        }
    }

    @Test fun `uporabnikovega lastnega utisanja v njegovem klicu Lina ne odklopi`() = Okolje().use { o ->
        val prvi = o.dohodni(a).dvigneLina()
        val moj = o.odhodni(b)
        prvi.vStanje(TelecomPhase.STATE_HOLDING)
        moj.vStanje(TelecomPhase.STATE_ACTIVE)
        o.zvok(utisan = true) // gumb za utisanje na slusalkah ali v avtu
        moj.vStanje(TelecomPhase.STATE_ACTIVE)
        assertTrue(o.utisan)
    }

    @Test fun `stevilka v sili med Lininim klicem gre Telecomu z vklopljenim mikrofonom, ki po njej ostane vklopljen, nova storitev spet utisa`() = Okolje().use { o ->
        val prvi = o.dohodni(a).dvigneLina()
        assertEquals(false, o.poklici("112"), "Telecom klic v sili dobi z vklopljenim mikrofonom")
        o.telecomOdklopi()
        prvi.vStanje(TelecomPhase.STATE_HOLDING)
        prvi.vStanje(TelecomPhase.STATE_ACTIVE)
        UtisanMikrofon.utisaj(o.s)
        assertFalse(o.utisan, "storitev je lahko ze odvezana, zadnje stanje mora ostati vklopljeno")
        prvi.konec()
        o.s.onDestroy()
        o.zazeniStoritev()
        o.dohodni(b).dvigneLina()
        assertTrue(o.utisan, "naslednji Linin klic je spet utisan")
    }

    /** Preklican klic v sili ali samo odprt sistemski klicalnik: storitev ostane ista in tega ne izve. */
    @Test fun `najpozneje 10 minut po klicanju v sili je Linin klic spet utisan, naslednji in tisti, ki se tece`() {
        Okolje(stik = true).use { o ->
            assertEquals(false, o.poklici("112"))
            o.napredi(10 * MIN)
            LinaCallGate.announce(o.dohodni(a).id)
            UtisanMikrofon.utisaj(o.s)
            assertTrue(o.utisan, "naslednji Linin klic")
        }
        Okolje().use { o ->
            o.dohodni(a).dvigneLina()
            assertEquals(false, o.poklici("112"))
            o.napredi(9 * MIN)
            o.telecomOdklopi()
            assertFalse(o.utisan)
            o.napredi(MIN)
            assertTrue(o.utisan, "Linin klic, ki se tece")
        }
    }

    /** Klica v sili s slusalk ali iz avta Lina ne vidi ob klicanju, ampak sele v registru. */
    @Test fun `klic v sili, ki ni poklican iz Line, je slisan ze med vzpostavljanjem`() = Okolje().use { o ->
        val prvi = o.dohodni(a).dvigneLina()
        val vSili = o.odhodni("113")
        assertFalse(o.utisan)
        prvi.vStanje(TelecomPhase.STATE_HOLDING)
        assertFalse(o.utisan)
        vSili.konec()
        prvi.vStanje(TelecomPhase.STATE_ACTIVE)
        assertTrue(o.utisan)
    }

    @Test fun `Linin klic je utisan tudi, ce telefon ne pove, ali je stevilka v sili`() = Okolje().use { o ->
        o.t.napakaTelefonije = true
        o.dohodni(a).dvigneLina()
        o.zvok()
        assertTrue(o.utisan)
    }

    /** 113 za Telecom ni nujno klic v sili: takrat ga vodi Linina storitev in je v registru. */
    @Test fun `klic v sili, ki ga vodi Linina storitev, ni utisan niti po 10 minutah niti na cakanju, po njem je Linin klic spet utisan`() = Okolje().use { o ->
        val prvi = o.dohodni(a).dvigneLina()
        assertEquals(false, o.poklici("113"))
        val vSili = o.odhodni("113")
        prvi.vStanje(TelecomPhase.STATE_HOLDING)
        vSili.vStanje(TelecomPhase.STATE_ACTIVE)
        o.napredi(11 * MIN)
        assertFalse(o.utisan)
        vSili.vStanje(TelecomPhase.STATE_HOLDING)
        prvi.vStanje(TelecomPhase.STATE_ACTIVE)
        assertFalse(o.utisan, "klic v sili se lahko vsak hip nadaljuje")
        vSili.konec()
        assertTrue(o.utisan)
    }

    /** Lina klic najavi in utisa mikrofon, nekaj sto milisekund pozneje ga dvigne; vmes ga lahko uporabnik na slusalkah ali uri. */
    @Test fun `klic, ki ga med Lininim prevzemom dvigne uporabnik na slusalkah, ima mikrofon vklopljen`() = Okolje().use { o ->
        val k = o.dohodni(b)
        LinaCallGate.announce(k.id)
        UtisanMikrofon.utisaj(o.s)
        assertTrue(o.utisan)
        k.vStanje(TelecomPhase.STATE_ACTIVE)
        assertFalse(o.utisan)
    }

    /** Uporabnik se v svojem klicu utisa sam, medtem se na cakanju konca Linin klic. */
    @Test fun `konec Lininega klica na cakanju uporabnikovega utisanja ne odklopi`() = Okolje().use { o ->
        val prvi = o.dohodni(a).dvigneLina()
        val moj = o.odhodni(b)
        prvi.vStanje(TelecomPhase.STATE_HOLDING)
        moj.vStanje(TelecomPhase.STATE_ACTIVE)
        o.zvok(utisan = true)
        prvi.konec()
        assertTrue(o.utisan)
    }

    @Test fun `navadna stevilka med Lininim klicem mikrofona ne vklopi pred pogovorom`() = Okolje().use { o ->
        o.dohodni(a).dvigneLina()
        assertEquals(true, o.poklici("+38640000009"))
        o.zvok()
        assertTrue(o.utisan)
    }

    /** Zapis okna za povratni klic je pomozen: pokvarjena shramba ali podatki kartice klica v sili ne smejo zadrzati. */
    @Test fun `klic v sili gre Telecomu tudi, ko shramba ali podatki omrezja vrzejo izjemo`() = Okolje().use { o ->
        o.dohodni(a).dvigneLina()
        `when`(o.t.ctx.getSharedPreferences(anyString(), anyInt())).thenThrow(IllegalStateException("shramba"))
        `when`(o.t.ctx.getSystemService(android.telephony.TelephonyManager::class.java)).thenThrow(IllegalStateException("kartica"))
        assertEquals(false, o.poklici("112"))
    }

    // --- po klicu v sili ---

    @Test fun `neznane stevilke Lina 24 ur po klicu v sili ne prevzame, klic zvoni uporabniku`() {
        for (min in listOf(4L, 6L, 10L, 23 * 60L)) Okolje(vSiliPred = min * MIN).use { o ->
            val k = o.dohodni(center)
            o.napredi(2 * MIN)
            assertEquals(0 to 0, k.prevzemov to k.zavrnjen, "$min min")
        }
        Okolje(vSiliPred = 25 * 60 * MIN).use { o ->
            val k = o.dohodni(center)
            o.napredi(2 * MIN)
            assertEquals(1, k.prevzemov, "25 ur")
        }
    }

    @Test fun `znano stevilko Lina po petih minutah spet prevzame`() {
        val stik: () -> Okolje = { Okolje(stik = true, vSiliPred = 6 * MIN) }
        val dovoljena: () -> Okolje = { Okolje(seznam = true, dovoljene = b, vSiliPred = 6 * MIN) }
        for (odpri in listOf(stik, dovoljena)) odpri().use { o ->
            val k = o.dohodni(b)
            o.napredi(2 * MIN)
            assertEquals(1, k.prevzemov)
        }
        Okolje(stik = true, vSiliPred = 4 * MIN).use { o ->
            val k = o.dohodni(b)
            o.napredi(30_000)
            assertEquals(0, k.prevzemov, "prvih 5 minut ne prevzame nikogar")
        }
        // brez dovoljenja za imenik ne vemo, ali je klicatelj znan
        Okolje(stik = null, vSiliPred = 6 * MIN).use { o ->
            val k = o.dohodni(b)
            o.napredi(2 * MIN)
            assertEquals(0, k.prevzemov)
        }
    }

    @Test fun `po klicu v sili med Lininim klicem starega klica ni vec, znanega klicatelja Lina prevzame po 6 minutah, neznanega po 25 urah`() {
        for (konec in Konec.entries) for ((stik, pred) in listOf(true to 6 * MIN, false to 25 * 60 * MIN)) Okolje(stik = stik).use { o ->
            val prvi = o.dohodni(a).dvigneLina()
            assertEquals(false, o.poklici("112"))
            o.sistemOdklopi(konec)
            o.klicVSiliPred(pred)
            val drugi = o.dohodni(b)
            o.napredi(2 * MIN)
            assertEquals(0 to 1, drugi.zavrnjen to drugi.prevzemov, "$konec, znan=$stik")
            assertEquals(listOf(drugi.id), CallRegistry.snapshot().map { it.callId }, "zaslon klica kaze en klic")
            assertFalse(LinaCallGate.isOwned(prvi.id))
            assertTrue(o.racunalnikVeZaKonec(prvi.id), "$konec: klic, ki ga vodi racunalnik, se mora tam koncati")
        }
        // zajema zvoka v preizkusu ni: ustavi ga isto ciscenje kot ob odstranjenem klicu
        val vir = java.io.File("src/main/kotlin/si/safeer/lina/telecom/GatewayInCallService.kt").readText()
        assertTrue(vir.substringAfter("private fun pozabi(").substringBefore("\n    }\n").contains("CallAudioBridge.onCallEnded("), "zajem starega klica")
    }

    @Test fun `klic, ki po klicu v sili se traja, je po ponovni vezavi uporabnikov, z vklopljenim mikrofonom, po njem Lina spet prevzema`() {
        for (stanje in listOf(TelecomPhase.STATE_ACTIVE, TelecomPhase.STATE_HOLDING)) for (izLine in listOf(true, false)) Okolje(stik = true).use { o ->
            val opis = "stanje $stanje, klic v sili iz Line=$izLine"
            o.dohodni(a).dvigneLina()
            if (izLine) o.poklici("112")
            o.sistemOdklopi(Konec.NIKOLI)
            o.klicVSiliPred(6 * MIN)
            val znova = o.zivi(a, stanje)
            znova.vStanje(TelecomPhase.STATE_ACTIVE)
            assertEquals(listOf(znova.id), CallRegistry.snapshot().map { it.callId }, opis)
            assertTrue(LinaCallGate.isManual(znova.id) && !LinaCallGate.isOwned(znova.id), opis)
            assertFalse(o.utisan, opis)
            val drugi = o.dohodni(b)
            o.napredi(2 * MIN)
            assertEquals(0 to 0, drugi.zavrnjen to drugi.prevzemov, "$opis: med uporabnikovim pogovorom")
            znova.konec()
            o.napredi(2 * MIN)
            assertEquals(0 to 1, znova.prevzemov to drugi.prevzemov, opis)
        }
    }

    @Test fun `razlog, da Lina po klicu v sili ne prevzame, je v seznamu klicev`() {
        val razlog: Okolje.() -> List<String> = { listOf(RingTimeoutGate.PO_KLICU_V_SILI) }
        Okolje(vSiliPred = 60 * MIN).use { o ->
            val k = o.dohodni(b)
            o.napredi(20_000)
            assertEquals(emptyList(), o.razlogi(), "cas zvonjenja se ni potekel")
            o.napredi(MIN)
            k.podrobnostiSpremenjene()
            o.napredi(MIN)
            assertEquals(0 to 0, k.prevzemov to k.zavrnjen, "klic zvoni uporabniku")
            k.konec()
            assertEquals(o.razlog(), o.razlogi(), "neznana stevilka, en zapis na klic")
        }
        Okolje(stik = true, vSiliPred = 4 * MIN).use { o ->
            val k = o.dohodni(b)
            o.napredi(30_000)
            k.konec()
            assertEquals(o.razlog(), o.razlogi(), "prvih 5 minut tudi znana")
        }
        Okolje(vSiliPred = 60 * MIN).use { o ->
            o.drugaAplikacija = true
            val k = o.dohodni(b)
            o.napredi(MIN)
            k.konec()
            assertEquals(o.razlog(), o.razlogi(), "tudi brez klica druge aplikacije je Lina ne bi prevzela")
        }
        Okolje().use { o ->
            val k = o.dohodni(b, Call.Details.PROPERTY_NETWORK_IDENTIFIED_EMERGENCY_CALL)
            o.napredi(2 * MIN)
            assertEquals(0 to 0, k.prevzemov to k.zavrnjen)
            k.konec()
            assertEquals(o.razlog(), o.razlogi(), "povratni klic, ki ga je oznacilo omrezje")
        }
    }

    @Test fun `klic, ki ga Lina ne bi vzela ali ga dvigne uporabnik, po klicu v sili nima zapisa`() {
        Okolje(seznam = true, dovoljene = a, vSiliPred = 60 * MIN).use { o ->
            o.dohodni(b)
            o.napredi(2 * MIN)
            assertEquals(emptyList(), o.razlogi(), "stevilke ni na seznamu dovoljenih")
        }
        Okolje(vSiliPred = 60 * MIN).use { o ->
            o.dohodni(b).dvigneUporabnik()
            o.napredi(2 * MIN)
            assertEquals(emptyList(), o.razlogi())
        }
    }

    @Test fun `stevilka, ki jo je blokiral uporabnik, je zavrnjena tudi po klicu v sili, skrita zvoni`() = Okolje(vSiliPred = 60 * MIN).use { o ->
        assertTrue(NezeleniTelefon.spremeni(o.t.ctx) { it.blokiraj(b, true, System.currentTimeMillis()) })
        val blokiran = o.dohodni(b)
        val skrit = o.dohodni(null)
        o.napredi(2 * MIN)
        assertEquals(listOf(1 to 0, 0 to 0), listOf(blokiran, skrit).map { it.zavrnjen to it.prevzemov })
    }

    // --- kratko zvonjenje iz tujine ---

    @Test fun `kratko zvonjenje iz tujine se zapomni tudi z vklopljenim seznamom dovoljenih in med drugim klicem`() {
        for (seznam in listOf(true, false)) for (medKlicem in listOf(true, false)) Okolje(seznam = seznam).use { o ->
            if (medKlicem) o.dohodni(a).dvigneUporabnik()
            val k = o.dohodni(tujec)
            o.napredi(2_000)
            k.konec()
            assertEquals(listOf(tujec), o.blokirane(), "seznam=$seznam, med klicem=$medKlicem")
        }
        Okolje(seznam = true).use { o ->
            val k = o.dohodni(tujec)
            o.napredi(6_000)
            k.vStanje(TelecomPhase.STATE_RINGING)
            k.konec()
            assertEquals(emptyList(), o.blokirane(), "zvonil je dlje kot 5 s")
        }
    }
}
