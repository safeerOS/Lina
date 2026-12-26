package si.safeer.lina.telecom

import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.telecom.Call
import android.telecom.CallAudioState
import android.telecom.DisconnectCause
import android.telecom.InCallService
import android.util.Log
import si.safeer.lina.InCallActivity
import si.safeer.lina.audio.CallAudioBridge
import si.safeer.lina.config.LinaSettingsStore
import si.safeer.lina.protocol.FilterKlicev
import si.safeer.lina.protocol.RazlogZavrnitve
import si.safeer.lina.protocol.ScamBurstPolicy
import si.safeer.lina.transport.GatewayRuntime
import si.safeer.lina.shell.ShellClient
import si.safeer.lina.protocol.IncomingCallAlert
import si.safeer.lina.protocol.EmergencyNote
import si.safeer.lina.protocol.LineCall
import si.safeer.lina.protocol.LineRecheck
import si.safeer.lina.protocol.MicMutePolicy
import si.safeer.lina.protocol.SecondCallPolicy
import si.safeer.lina.protocol.CallAudioAction
import si.safeer.lina.protocol.CallAudioPolicy
import si.safeer.lina.protocol.CallLifecycle
import si.safeer.lina.protocol.RingTimeoutGate
import si.safeer.lina.protocol.TakeoverDirection
import si.safeer.lina.protocol.TakeoverFacts
import si.safeer.lina.protocol.TakeoverPhase
import si.safeer.lina.protocol.TakeoverPolicy
import si.safeer.lina.protocol.TakeoverVerdict
import si.safeer.lina.protocol.TelecomPhase
import org.lsposed.hiddenapibypass.HiddenApiBypass

/**
 * Klic najprej zvoni na telefonu. Lina ga prevzame samo, ce je dohoden, se neodgovorjen,
 * potece nastavljeni cas in je stevilka na seznamu. Sicer ni dogodka na streznik
 * in zvok ostane na slusalki (brez enterBackgroundAudioProcessing).
 */
class GatewayInCallService : InCallService() {
    private companion object {
        const val TAG = "GatewayInCallService"
        /** Lastnik 13. 12. 2026: »1 sekundo predenj Lina prevzame klic, da se lahko pripravi«. */
        const val PREDGRETJE_PRED_PREVZEMOM_MS = 1_000L
        /** Klic zvoni najvec priblizno minuto; po tem se po odklopu storitve ne vrne vec. */
        const val ODKLOP_CAKANJE_MS = 60_000L
        /** Namenoma brez equals: ob drugem odklopu istega klica prvi zakasnjeni zapis ne sme pobrati drugega. */
        class Odlozen(val razlog: String)
        /** Cas nastanka klica -> razlog; prezivi ponovno vezavo storitve. Samo glavna nit. */
        val odlozeniNeprevzeti = HashMap<Long, Odlozen>()
        /** Uporabnik je klic zavrnil ali ga je sprejel na drugi napravi: ni zgresen. */
        val KONEC_BREZ_ZGRESENEGA = setOf(
            android.telecom.DisconnectCause.REJECTED, android.telecom.DisconnectCause.ANSWERED_ELSEWHERE, android.telecom.DisconnectCause.CALL_PULLED,
        )
    }

    private val callbacks = mutableMapOf<Call, Call.Callback>()
    private var zadnjaPot = -1
    @Volatile private var linaPrevzelaOb = 0L
    /** Od kdaj klic zvoni in ga Lina sme prevzeti: med drugim klicem ali s slusalkami cas zvonjenja se ne tece. */
    private val ringStartedAt = mutableMapOf<String, Long>()
    /** Prvo zvonjenje klica, ne glede na to, ali ga Lina sme prevzeti (learnWangiri). */
    private val zazvonilOb = mutableMapOf<String, Long>()
    private val handler = Handler(Looper.getMainLooper())
    private val timers = mutableMapOf<String, Runnable>()
    /** Prevzem ze tece (preverba pomocnika v svoji niti): nov dogodek klica ga ne sme zaceti drugic. Samo glavna nit. */
    private val vPrevzemu = mutableSetOf<String>()
    /** Lastnik 13. 12. 2026: seja z modelom se odpre 1 s PRED prevzemom (predgretje); klici s predgreto sejo. */
    private val predgretja = mutableMapOf<String, Runnable>()
    private val predgreti = mutableSetOf<String>()
    private val pozdravPripravljen = mutableSetOf<String>()

    /** Klici, zavrnjeni z zasedenim znakom, dokler jih Telecom ne odstrani. Samo glavna nit. */
    private val busyRejected = mutableSetOf<String>()
    /** Zakaj Lina ob zvonjenju klica ni prevzela; presodi se ob koncu klica. Samo glavna nit. */
    private val neprevzetiRazlog = HashMap<String, String>()
    private val bilAktiven = HashSet<String>()
    private var zvoniliObOdklopu: Set<Call> = emptySet()
    // samostojni klici: konec gre tudi lokalnemu prehodu (zapis klica, ciscenje)
    private val lokalniKlici = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

    /**
     * Lastnik 18. 11. 2026: val prevar (3 razlicne neznane stevilke v 15 s) se zavrne in zapomni. Stevilke gredo v skupni seznam blokiranih
     * (NezeleniTelefon), kjer jih uporabnik vidi in odblokira; ostanejo na telefonu, nikoli v dnevniku ali repozitoriju.
     */
    private val scamChecked = mutableSetOf<String>()
    private val nezeleniPreverjeni = mutableSetOf<String>()
    private val scamPolicy = ScamBurstPolicy()

    /** Wangiri: neodgovorjen klic iz tuje neznane stevilke, ki je zvonil < 5 s, se zapomni (naslednjic zavrnjen). */
    private fun learnWangiri(callId: String, call: Call) {
        val started = zazvonilOb.remove(callId) ?: return
        if (callId in busyRejected || directionOf(call) != TakeoverDirection.INCOMING) return
        if (call.details.connectTimeMillis != 0L) return
        val number = numberOf(call)
        // gumb v Lini ali zavrnitev s slusalk, ure ali avta
        val declined = LinaCallGate.isManual(callId) || call.details.disconnectCause?.code == DisconnectCause.REJECTED
        // brez dovoljenja za imenik ne vemo, ali klice stik: tuja stevilka se takrat ne zapomni
        val exempt = KlicVSili.morda(this, number, call.details) || NezeleniTelefon.izvzeta(this, number) || si.safeer.lina.ContactSearch(this).jeStik(number) == null
        if (ScamBurstPolicy.isWangiri(number, SystemClock.elapsedRealtime() - started, exempt, declined)) NezeleniTelefon.zapomni(this, listOf(number))
    }

    /** Druga plast za FilterKlicevStoritev: blokirana ali tuja stevilka, ki je vseeno zazvonila, se zavrne (nikoli dvigne). Preverjeno enkrat na klic. */
    private fun rejectIfNezelen(callId: String, call: Call): Boolean {
        if (callId in busyRejected) return true
        if (directionOf(call) != TakeoverDirection.INCOMING || phaseOf(call) != TakeoverPhase.RINGING) return false
        val number = numberOf(call)
        // brez stevilke klic se ni preverjen; ponovi se ob onDetailsChanged
        if (number.isBlank() || !nezeleniPreverjeni.add(callId)) return false
        return zavrniNezelen(callId, call, NezeleniTelefon.odlocitev(this, number, call.details) ?: return false)
    }

    /** Zavrnitev z zapisom v seznam klicev: uporabnik vidi vsak klic, ki ga je Lina zavrnila, in razlog. */
    private fun zavrniNezelen(callId: String, call: Call, razlog: RazlogZavrnitve): Boolean {
        LinaCallGate.markManual(callId)
        if (runCatching { call.reject(false, null) }.isFailure) {
            Log.w(TAG, "zavrnitev nezelenega klica $callId ni uspela; klic zvoni kot obicajno")
            return false
        }
        busyRejected += callId
        CallRegistry.markBusyRejected(callId)
        cancelTimer(callId)
        NezeleniTelefon.zapisi(this, numberOf(call), razlog)
        return true
    }

    private fun rejectIfScam(callId: String, call: Call): Boolean {
        if (callId in busyRejected) return true
        if (callId in scamChecked) return false
        if (directionOf(call) != TakeoverDirection.INCOMING || phaseOf(call) != TakeoverPhase.RINGING) return false
        scamChecked += callId
        val number = numberOf(call)
        val exempt = KlicVSili.morda(this, number, call.details) || NezeleniTelefon.izvzeta(this, number)
        val prevare = scamPolicy.onIncoming(number, System.currentTimeMillis(), exempt)
        if (prevare.isEmpty()) return false
        NezeleniTelefon.zapomni(this, prevare)
        if (!zavrniNezelen(callId, call, RazlogZavrnitve.BLOKIRANA)) return false
        // Prejsnji klici istega vala, ki se zvonijo, gredo za njim.
        val kljuci = prevare.mapNotNull(FilterKlicev::kljuc)
        for (entry in CallRegistry.snapshot()) {
            if (entry.callId in busyRejected) continue
            if (phaseOf(entry.call) == TakeoverPhase.RINGING && directionOf(entry.call) == TakeoverDirection.INCOMING &&
                FilterKlicev.kljuc(numberOf(entry.call)) in kljuci && !KlicVSili.morda(this, numberOf(entry.call), entry.call.details)
            ) zavrniNezelen(entry.callId, entry.call, RazlogZavrnitve.BLOKIRANA)
        }
        return true
    }

    /**
     * Zajem zadrzanega Lininega klica oceni ista politika na glavni niti (po koncu tujega klica in
     * v vsakem krogu najema). Klica, ki ni vec Linin, ne ocenjujemo: zanj bi politika vsakic
     * poslala onUnsafeDownlink, ceprav se ni nic spremenilo.
     */
    private val lineRecheck: (String) -> Unit = { callId ->
        handler.post {
            val call = CallRegistry.get(callId)
            if (call != null && LineRecheck.shouldSync(LinaCallGate.isOwned(callId))) syncCallAudio(callId, call)
        }
    }

    init {
        // Po uspesnem answer je klic ze lahko ACTIVE. Zvok se sprozi sele, ko je owned.
        LinaCallGate.setOwnedListener { callId ->
            // Glavna nit: najprej zavrni klice, ki ze zvonijo (N13-2), uskladi utisanje mikrofona, sele nato oceni linijo.
            linaPrevzelaOb = SystemClock.elapsedRealtime()
            handler.post {
                UtisanMikrofon.uskladi(this)
                rejectRingingOthers(callId)
                CallRegistry.get(callId)?.let { syncCallAudio(callId, it) }
            }
        }
        CallAudioBridge.setLineRecheck(lineRecheck)
    }

    override fun onCreate() {
        super.onCreate()
        UtisanMikrofon.novaStoritev(this)
    }

    /** Android ob odklopu vse klice sam oznaci kot koncane (InCallService.onUnbind), se preden pride onDestroy: kateri zvonijo, je znano samo prej. */
    override fun onUnbind(intent: android.content.Intent?): Boolean {
        zvoniliObOdklopu = callbacks.keys.filterTo(HashSet()) { phaseOf(it) == TakeoverPhase.RINGING }
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        UtisanMikrofon.sluzba = null
        UtisanMikrofon.sistemskoUtisan = null
        CallAudioBridge.clearLineRecheck(lineRecheck)
        LinaCallGate.setOwnedListener(null)
        // sistem je storitev odklopil (klic v sili): onCallRemoved ne pride. Klic, ki se traja, pride ob ponovni vezavi kot nov Call, stari vnos pa
        // bi Lini do konca procesa zasedal linijo, zadrzan pogovor in klic na racunalniku bi ostala odprta.
        for (call in callbacks.keys) CallRegistry.callIdFor(call)?.let { presodiNeprevzet(it, call, lahkoSeVrne = call in zvoniliObOdklopu); pozabi(it, call) }
        super.onDestroy()
    }

    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)
        val entry = CallRegistry.register(call)
        val callback = object : Call.Callback() {
            override fun onStateChanged(call: Call, state: Int) {
                onCallUpdated(entry.callId, call)
            }

            override fun onDetailsChanged(call: Call, details: Call.Details) {
                // stevilka lahko pride sele zdaj
                if (entry.callId !in busyRejected && rejectIfNezelen(entry.callId, call)) refreshIncomingNotice(entry.callId, call)
                presodiZvonece()
                if (CallLifecycle.publishWhileAnnounced(LinaCallGate.isAnnounced(entry.callId))) {
                    GatewayRuntime.emitCallState(entry.callId, call)
                }
                CallRegistry.notifyChanged()
            }
        }
        callbacks[call] = callback
        odlozeniNeprevzeti.remove(call.details?.creationTimeMillis ?: 0L)?.let { neprevzetiRazlog[entry.callId] = it.razlog }
        call.registerCallback(callback)
        onCallUpdated(entry.callId, call)
        // Klic, zavrnjen z zasedenim znakom, se uporabniku ne pokaze kot dohodni klic.
        if (entry.callId !in busyRejected) showInCallUi()
    }

    override fun onCallRemoved(call: Call) {
        val callId = CallRegistry.callIdFor(call)
        callbacks.remove(call)?.let(call::unregisterCallback)
        if (callId != null) {
            learnWangiri(callId, call)
            presodiNeprevzet(callId, call)
            busyRejected.remove(callId)
            scamChecked.remove(callId)
            nezeleniPreverjeni.remove(callId)
            pozdravPripravljen.remove(callId)
            ringStartedAt.remove(callId)
            UtisanMikrofon.uskladi(this, bilaLina = pozabi(callId, call))
            presodiZvonece()
        }
        super.onCallRemoved(call)
    }

    /**
     * Zapis in obvestilo sele ob koncu klica (pred [pozabi], ki stanje pocisti): klic, ki ga je sprejel uporabnik ali pozneje Lina, je dobil
     * zaseden znak ali ga je uporabnik zavrnil, ni neprevzet.
     */
    private fun presodiNeprevzet(callId: String, call: Call, lahkoSeVrne: Boolean = false) {
        val obravnavan = bilAktiven.remove(callId) || LinaCallGate.isOwned(callId) || LinaCallGate.isAnnounced(callId) ||
            CallRegistry.wasBusyRejected(callId) || CallRegistry.wasRejected(callId) || call.details?.disconnectCause?.code in KONEC_BREZ_ZGRESENEGA
        RingTimeoutGate.zapisNeprevzetega(neprevzetiRazlog.remove(callId), obravnavan)?.let { razlog ->
            val nastal = call.details?.creationTimeMillis ?: 0L
            val cas = System.currentTimeMillis()
            if (!lahkoSeVrne || nastal <= 0) return@let zapisiNeprevzet(callId, call, razlog, cas)
            // Odklop med zvonjenjem: isti klic se lahko po ponovni vezavi vrne (isti cas nastanka) in ga uporabnik se dvigne. Dnevnika Lina sama
            // ne brise, zato zapis pocaka; klic, ki se ne vrne, se zapise.
            val odlozen = Odlozen(razlog)
            odlozeniNeprevzeti[nastal] = odlozen
            handler.postDelayed({ if (odlozeniNeprevzeti.remove(nastal, odlozen)) zapisiNeprevzet(callId, call, razlog, cas) }, ODKLOP_CAKANJE_MS)
        }
    }

    /** Klica ni vec ali ga storitev ne vodi vec: zapre vse, kar je zanj odprtega na telefonu in racunalniku. Vrne, ali je bil Linin. */
    private fun pozabi(callId: String, call: Call): Boolean {
        IncomingCallNotice.cancel(this, callId)
        cancelTimer(callId)
        // Vedno, tudi ce je markManual owned ze pobrisal.
        if (CallLifecycle.stopCaptureOnRemoved(LinaCallGate.isOwned(callId), LinaCallGate.isManual(callId))) {
            CallAudioBridge.onCallEnded(callId)
        }
        val bilaLina = CallLifecycle.emitRemoval(LinaCallGate.isOwned(callId), LinaCallGate.isAnnounced(callId))
        if (bilaLina) GatewayRuntime.emitCallRemoved(callId, call)
        // samostojni klic: pocisti prehod in zapisi zapis klica
        GatewayRuntime.potKlica.pozabi(callId)
        if (lokalniKlici.remove(callId)) LokalniKrmilnik(this).emitCallRemoved(callId, call)
        LinaCallGate.clear(callId)
        CallRegistry.remove(call)
        return bilaLina
    }

    /**
     * Klic, ki ga Lina ob zvonjenju ni smela prevzeti (drug klic na liniji, stevilke se ni bilo, slusalke), presodi znova, ko se to spremeni:
     * sicer bi zvonil v prazno. armRingTimer izpusti klice, ki casovnik ze imajo, in tiste, ki so Linini ali uporabnikovi.
     */
    private fun presodiZvonece() {
        for (entry in CallRegistry.snapshot()) if (phaseOf(entry.call) == TakeoverPhase.RINGING) armRingTimer(entry.callId, entry.call)
    }

    /**
     * Odlocitev lastnika (10. 11. 2026): telefon zmore en klic naenkrat. Dokler Lina govori, drug dohodni
     * klic dobi zaseden znak in ne zvoni. Uporabnik ga vidi v obvestilu kot zgresen klic. Klic, ki je morda v sili, in 24 ur po klicu v sili
     * vsak klic, ki ga ni blokiral uporabnik, zvoni njemu; Lina ga ne dvigne (CallLine.hasOtherLiveCall).
     */
    private fun rejectIfLinaBusy(callId: String, call: Call): Boolean {
        if (callId in busyRejected) return true
        val number = numberOf(call)
        val emergency = KlicVSili.morda(this, number, call.details)
        val candidate = LineCall(callId, LinaCallGate.isOwned(callId), CallRegistry.androidState(call))
        val incoming = directionOf(call) == TakeoverDirection.INCOMING
        if (!SecondCallPolicy.rejectAsBusy(candidate, incoming, emergency, CallLine.snapshot())) return false
        // Oznaka pred Telecomom: Lina tega klica ne sme vec prevzeti, tudi ce zavrnitev ne uspe.
        LinaCallGate.markManual(callId)
        if (runCatching { call.reject(false, null) }.isFailure) {
            Log.w(TAG, "zaseden znak za $callId ni uspel; klic zvoni kot obicajno")
            return false
        }
        busyRejected += callId
        CallRegistry.markBusyRejected(callId)
        MissedCallNotice.show(this, callId, number)
        return true
    }

    /**
     * N13-2: klic, ki je zazvonil PRED Lininim ACTIVE, ob njegovem dogodku ni bil ocenjen. Ko Lina govori,
     * ga ocenimo zdaj (zaseden znak, razen klica v sili). Samo glavna nit.
     */
    private fun rejectRingingOthers(exceptCallId: String) {
        for (entry in CallRegistry.snapshot()) {
            if (entry.callId == exceptCallId || entry.callId in busyRejected) continue
            if (phaseOf(entry.call) == TakeoverPhase.RINGING) rejectIfLinaBusy(entry.callId, entry.call)
        }
    }

    /** Linijo ponovno oceni za vsak Linin klic (po dogodku tujega klica, ki ga politika sicer ne vidi). */
    private fun resyncOwnedCalls() {
        for (entry in CallRegistry.snapshot()) {
            if (LinaCallGate.isOwned(entry.callId)) syncCallAudio(entry.callId, entry.call)
        }
    }

    /** N14-4: obvestilo dohodnega klica z dvigni/zavrni; odlocitev je v protocol/IncomingCallAlert. */
    private fun refreshIncomingNotice(callId: String, call: Call) {
        val action = IncomingCallAlert.decide(
            phase = phaseOf(call),
            direction = directionOf(call),
            busyRejected = callId in busyRejected,
            ownedByLina = LinaCallGate.isOwned(callId),
            manual = LinaCallGate.isManual(callId),
            uiVisible = InCallActivity.visible,
        )
        runCatching {
            if (action == IncomingCallAlert.Action.SHOW) IncomingCallNotice.show(this, callId, numberOf(call))
            else IncomingCallNotice.cancel(this, callId)
        }.onFailure { Log.w(TAG, "obvestilo dohodnega klica ni uspelo") }
    }

    private fun onCallUpdated(callId: String, call: Call) {
        if (rejectIfNezelen(callId, call) || rejectIfScam(callId, call) || rejectIfLinaBusy(callId, call)) {
            refreshIncomingNotice(callId, call)
            CallRegistry.notifyChanged()
            return
        }
        val phase = phaseOf(call)
        if (phase == TakeoverPhase.ACTIVE) bilAktiven += callId
        if (phase == TakeoverPhase.RINGING) zazvonilOb.putIfAbsent(callId, SystemClock.elapsedRealtime())
        // N13-2: Linin klic je aktiven, drugi klici pa ze zvonijo: oceni jih (ob napaki ostanejo na liniji).
        if (LinaCallGate.isOwned(callId) && phase == TakeoverPhase.ACTIVE) rejectRingingOthers(callId)
        if (EmergencyNote.record(
                outgoing = directionOf(call) == TakeoverDirection.OUTGOING,
                listedEmergency = TakeoverPolicy.isEmergency(numberOf(call)),
                carrierEmergency = KlicVSili.jeOperaterjeva(this, numberOf(call)) == true,
            ) || KlicVSili.jeOznacen(call.details) // oznacen klic v obe smeri pove, da je bil klic v sili, tudi ce ga je vodila tovarniska aplikacija
        ) {
            KlicVSili.zapisi(this)
        }
        if (phase == TakeoverPhase.ACTIVE && !LinaCallGate.isOwned(callId)) {
            if (!LinaCallGate.confirmOwnedOnActive(callId)) {
                handler.post {
                    if (!LinaCallGate.isOwned(callId) && !LinaCallGate.isManual(callId)) {
                        if (LinaCallGate.markManual(callId)) {
                            CallAudioBridge.onCallEnded(callId)
                            GatewayRuntime.notifyCallEnded(callId)
                        }
                        // klic, ki ga je Lina ze najavila (mikrofon utisan), je uporabnik dvignil na slusalkah ali uri
                        UtisanMikrofon.uskladi(this)
                    }
                }
            }
            cancelTimer(callId)
        }
        if (phase == TakeoverPhase.ENDED) cancelTimer(callId)
        if (phase == TakeoverPhase.RINGING && !LinaCallGate.isManual(callId) && !LinaCallGate.isOwned(callId)) {
            armRingTimer(callId, call)
        }
        if (CallLifecycle.publishWhileAnnounced(LinaCallGate.isAnnounced(callId))) {
            GatewayRuntime.emitCallState(callId, call)
        }
        UtisanMikrofon.uskladi(this)
        syncCallAudio(callId, call)
        // N13-2: tuj klic, ki zvoni in ni zavrnjen, zasede linijo Lininemu klicu (politika ga zanj ne vidi).
        if (phase == TakeoverPhase.RINGING && !LinaCallGate.isOwned(callId)) resyncOwnedCalls()
        refreshIncomingNotice(callId, call)
        CallRegistry.notifyChanged()
    }

    /** Ob poteku casa ponovno preveri seznam, smer in ali je klic se neodgovorjen. */
    private fun onRingTimeout(callId: String) {
        timers.remove(callId)
        val call = CallRegistry.get(callId) ?: return
        when (val verdict = evaluate(callId, call)) {
            TakeoverVerdict.TAKE -> Thread {
                val fresh = runCatching { ShellClient(this).ping() != null }.getOrDefault(false)
                
                val racunalnik = GatewayRuntime.isConnected()
                val samostojnaPripravljena = SamostojnaPripravljenost.jePripravljena(this)
                val potLive = SamostojnaPripravljenost.glasovnaPot(this) != null
                val glas = GatewayRuntime.glasRacunalnika()
                val sprejema = GatewayRuntime.sprejemaRacunalnik()
                val pot = SamostojnaPripravljenost.potPrevzema(racunalnik, samostojnaPripravljena, potLive, glas, sprejema)

                handler.post {
                    vPrevzemu.remove(callId)
                    val still = CallRegistry.get(callId) ?: return@post
                    val zdaj = evaluate(callId, still)
                    if (!RingTimeoutGate.admit(verdict, fresh, pot, zdaj)) {
                        preklicPredgretja(callId)
                        SamostojnaPripravljenost.razlogNeprevzema(
                            RingTimeoutGate.razlogNeprevzema(verdict, fresh, pot, zdaj), racunalnik, samostojnaPripravljena, potLive,
                            getString(si.safeer.lina.R.string.call_not_taken_model_unavailable), glas, sprejema,
                        )?.let { neprevzetiRazlog[callId] = it }
                        return@post
                    }
                    // razsodba 5: glasovna pot enkrat, PRED najavo in utisanjem; lastnik je vmes izbrisal kljuc = neprevzet klic, ne dvig
                    val glasovna = if (pot == si.safeer.lina.protocol.PotPrevzema.SAMOSTOJNO) {
                        SamostojnaPripravljenost.glasovnaPot(this) ?: run {
                            preklicPredgretja(callId)
                            neprevzetiRazlog[callId] = getString(si.safeer.lina.R.string.call_not_taken_model_unavailable)
                            return@post
                        }
                    } else { preklicPredgretja(callId); null } // pot ni samostojna (racunalnik): predgreta seja ni potrebna
                    GatewayRuntime.potKlica.zapomni(callId, lokalno = pot == si.safeer.lina.protocol.PotPrevzema.SAMOSTOJNO)
                    neprevzetiRazlog.remove(callId)
                    LinaCallGate.announce(callId)
                    // Lastnik 22. 11. in 4. 12. 2026: mikrofon telefona je pri Lininem klicu izklopljen v OBEH poteh (samostojno in racunalnik);
                    // vklopljen je le, ko uporabnik klic sprejme ali prevzame sam. Izklop: lina_zvok/utisaj_mikrofon = false.
                    UtisanMikrofon.utisaj(this, "mikrofon telefona utisan za Linin klic $callId ($pot)")

                    if (glasovna != null) {
                        lokalniKlici += callId
                        LokalniKrmilnik(this).emitCallAdded(callId, still, glasovna)
                    } else {
                        GatewayRuntime.emitCallAdded(callId, still)
                    }
                }
            }.also { vPrevzemu += callId }.start()
            TakeoverVerdict.WAIT -> armRingTimer(callId, call, reschedule = true)
            // ustavil jo je samo pogovor v drugi aplikaciji ali nedaven klic v sili: uporabnik naj v seznamu klicev vidi, zakaj Lina ni dvignila
            TakeoverVerdict.REFUSE -> if (evaluate(callId, call, drugaAplikacija = false) == TakeoverVerdict.TAKE) {
                neprevzetiRazlog[callId] = getString(si.safeer.lina.R.string.call_not_taken_other_app)
            } else if (evaluate(callId, call, drugaAplikacija = false, poKlicuVSili = false) == TakeoverVerdict.TAKE) {
                neprevzetiRazlog[callId] = getString(si.safeer.lina.R.string.call_not_taken_emergency)
            }
        }
    }

    /** Lastnik 7. 12. 2026: klic, ki ga Lina ni mogla prevzeti in ga ni sprejel nihce, gre v njen seznam klicev in v obvestilo. */
    private fun zapisiNeprevzet(callId: String, call: Call, razlog: String, cas: Long) {
        val stevilka = numberOf(call)
        val zapis = si.safeer.lina.samostojna.ZapisKlica(
            id = "neprevzet-$cas-$callId",
            casZacetka = cas,
            stevilka = numberOf(call).ifBlank { "skrita številka" },
            trajanjeS = 0,
            povzetek = razlog,
            brezSporocilaRazlog = razlog,
        )
        val app = applicationContext
        Thread {
            fun poskus() = runCatching { si.safeer.lina.asistent.DnevnikKlicevSkupni.dobi(app).dodaj(zapis) }.getOrDefault(false)
            // En ponovni poskus: zapis na disk lahko pade prehodno, klic pa ne sme izginiti s seznama.
            val zapisan = poskus() || run { Thread.sleep(1_000); poskus() }
            if (!zapisan) Log.w(TAG, "neprevzet klic ni zapisan v dnevnik klicev")
            // Iskanje imena v imeniku je IO: ne na glavni niti.
            runCatching { MissedCallNotice.show(app, callId, stevilka, MissedCallNotice.besediloNeprevzetega(zapisan)) }
        }.start()
    }

    private fun armRingTimer(callId: String, call: Call, reschedule: Boolean = false) {
        if (LinaCallGate.isAnnounced(callId) || LinaCallGate.isOwned(callId) || LinaCallGate.isManual(callId) || callId in vPrevzemu) return
        if (!reschedule && timers.containsKey(callId)) return
        // pogovor v drugi aplikaciji ali prvih 5 minut po klicu v sili se lahko konca pred iztekom: odloca sele presoja ob izteku, ki zapise tudi razlog
        if (evaluate(callId, call, drugaAplikacija = false, poKlicuVSili = false) == TakeoverVerdict.REFUSE) return
        ringStartedAt.putIfAbsent(callId, SystemClock.elapsedRealtime())
        val elapsed = SystemClock.elapsedRealtime() - (ringStartedAt[callId] ?: SystemClock.elapsedRealtime())
        val timeoutMs = LinaSettingsStore(this).load().casZvonjenjaMs(minutaDneva())
        val delay = (timeoutMs - elapsed).coerceAtLeast(250L)
        cancelTimer(callId, predgretjeTudi = false)
        val runnable = Runnable { onRingTimeout(callId) }
        timers[callId] = runnable
        handler.postDelayed(runnable, delay)
        armPredgretje(callId, delay)
        pripraviLokalniPozdrav(callId, call)
    }

    /** Lokalna priprava med zvonjenjem (13. 12. 2026): pozdrav se sintetizira na telefonu, da ob dvigu zasliši takoj; v oblak ne gre nic. Enkrat na klic. */
    private fun pripraviLokalniPozdrav(callId: String, call: Call) {
        if (!pozdravPripravljen.add(callId)) return
        val gemini = LokalniPrehodUpravljalnik.gemini ?: return
        val stevilka = numberOf(call)
        Thread({ runCatching { gemini.pripraviLokalniPozdrav(stevilka) } }, "lina-pozdrav-priprava").start()
    }

    /** 1 s pred potekom casovnika odpre sejo Gemini, da je Lina ob dvigu ze nared. Brez poti Gemini, z racunalnikom ali ob zavrnitvi ne naredi nicesar. */
    private fun armPredgretje(callId: String, delay: Long) {
        predgretja.remove(callId)?.let(handler::removeCallbacks)
        if (predgreti.contains(callId)) return
        if (delay < PREDGRETJE_PRED_PREVZEMOM_MS) return // ponovni oklep (WAIT): predgretje bi sprozilo takoj, brez namena
        val r = Runnable {
            predgretja.remove(callId)
            val call = CallRegistry.get(callId) ?: return@Runnable
            if (LinaCallGate.isAnnounced(callId) || LinaCallGate.isOwned(callId) || LinaCallGate.isManual(callId)) return@Runnable
            if (evaluate(callId, call) == TakeoverVerdict.REFUSE) return@Runnable
            if (!si.safeer.lina.asistent.PredgretjeSeje.vklopljeno(this)) return@Runnable // privzeto vklopljeno (lastnik 13. 12. 2026); izklop: podatki ostanejo doma do prevzema
            if (GatewayRuntime.racunalnikPrevzame()) return@Runnable // racunalnik z glasom ima prednost, sejo odpre on
            // 20. 12. 2026: racunalnik, ki ne sprejema, ne ustavi Line na telefonu (racunalnikPrevzame() je takrat false)
            val gemini = LokalniPrehodUpravljalnik.gemini ?: return@Runnable
            if (SamostojnaPripravljenost.glasovnaPot(this) != si.safeer.lina.samostojna.live.GlasovnaPot.GEMINI) return@Runnable
            predgreti.add(callId)
            Log.i("LinaPozdrav", "${System.currentTimeMillis() % 100000} ms: predgretje seje (1 s pred prevzemom)")
            runCatching { gemini.predgrej(numberOf(call)) }
        }
        predgretja[callId] = r
        handler.postDelayed(r, (delay - PREDGRETJE_PRED_PREVZEMOM_MS).coerceAtLeast(0L))
    }

    /** Klic ni bil prevzet: predgreto sejo zapri (po dvigu je preklic brez ucinka). */
    private fun preklicPredgretja(callId: String) {
        predgretja.remove(callId)?.let(handler::removeCallbacks)
        if (predgreti.remove(callId)) runCatching { LokalniPrehodUpravljalnik.gemini?.preklicPredgretja() }
    }

    private fun minutaDneva(): Int = java.time.LocalTime.now().let { it.hour * 60 + it.minute }

    /** [poKlicuVSili] = false: presoja, kot da klica v sili ni bilo (samo za razlog neprevzema). */
    private fun evaluate(
        callId: String, call: Call, drugaAplikacija: Boolean = CallLine.klicDrugeAplikacije(this), poKlicuVSili: Boolean = true,
    ): TakeoverVerdict {
        // Opozorilo ob prvem zagonu (24. 11. 2026): nova namestitev brez »Razumem« klica ne prevzame (zvoni kot obicajno);
        // ze namescena Lina sprejema kot prej, dokler ga ne potrdi (OpozoriloLine.smeSprejematiKlice).
        if (!si.safeer.lina.config.OpozoriloShramba(this).smeSprejematiKlice()) return TakeoverVerdict.REFUSE
        val settings = LinaSettingsStore(this).load()
        val started = ringStartedAt[callId]
        val elapsed = if (started == null) 0L else SystemClock.elapsedRealtime() - started
        val number = call.details.handle?.schemeSpecificPart.orEmpty()
        return TakeoverPolicy.evaluate(
            TakeoverFacts(
                direction = directionOf(call),
                phase = phaseOf(call),
                manuallyAnswered = LinaCallGate.isManual(callId),
                ringingForMs = elapsed,
                ringTimeoutMs = settings.casZvonjenjaMs(minutaDneva()),
                number = number,
                allowlist = settings.allowlist,
                allowlistEnabled = settings.allowlistEnabled,
                carrierEmergency = KlicVSili.jeOperaterjeva(this, number) == true,
                userCallActive = CallLine.hasOtherLiveCall(callId) || drugaAplikacija,
                emergencyCallback = poKlicuVSili && KlicVSili.jeOznacen(call.details),
                emergencyCooldown = poKlicuVSili && TakeoverPolicy.inEmergencyCooldown(KlicVSili.zadnji(this), System.currentTimeMillis()) {
                    TakeoverPolicy.onAllowlist(number, settings.allowlist) || si.safeer.lina.ContactSearch(this).isKnown(number)
                },
                externalPickup = RouteGuard.externalPickup,
                lineAllowed = LinaLine.allowed(this, call),
                sprejemKlicev = settings.sprejemKlicev,
            ),
        )
    }

    /**
     * Zvocno obdelavo v ozadju zazene samo prevzet klic. Ob HOLDING in ob tujem
     * aktivnem klicu se zajem ustavi, da zvok klica B ne gre na streznik.
     */
    private fun syncCallAudio(callId: String, call: Call) {
        val otherLive = CallLine.blocksCapture(callId)
        val akcija = CallAudioPolicy.action(LinaCallGate.isOwned(callId), CallLine.audioState(call), otherLive)
        // Diagnostika (22. 11. 2026: na Samsungu klic sprejet, zvoka Line ni bilo, brez zapisa v dnevniku): brez stevilke in vsebine.
        Log.i(TAG, "zvok $callId: lina=${LinaCallGate.isOwned(callId)} stanje=${CallRegistry.androidState(call)} drug=$otherLive -> $akcija")
        when (akcija) {
            CallAudioAction.START -> startOwnedAudio(callId, call)
            CallAudioAction.STOP -> {
                // Linin klic ostane Linin (cakanje, uporabnikov klic): zajem se zadrzi, ne konca.
                if (LinaCallGate.isOwned(callId)) CallAudioBridge.onCallSuspended(callId)
                else CallAudioBridge.onUnsafeDownlink()
            }
            CallAudioAction.LEAVE -> Unit
        }
    }

    private fun startOwnedAudio(callId: String, call: Call) {
        // Po prevzemu (gumb, slusalke) Lina ne sme znova zagnati zvoka: ne takoj ne v zakasnjenem klicu spodaj (CodeRabbit 22. 11. 2026).
        if (!LinaCallGate.isOwned(callId) || LinaCallGate.isManual(callId)) return
        when (CallRegistry.androidState(call)) {
            Call.STATE_ACTIVE -> {
                Log.i("LinaPozdrav", "${System.currentTimeMillis() % 100000} ms: klic je ACTIVE, zahtevam obdelavo zvoka v ozadju")
                val routed = runCatching { enterBackgroundAudioProcessing(call) }
                    .onFailure { Log.w(TAG, "background audio processing refused for $callId", it) }
                    .isSuccess
                if (!routed) CallAudioBridge.onCallActive(callId)
                else {
                    Log.i(TAG, "zvok $callId: zahtevana obdelava v ozadju")
                    // Ce Telecom klica ne prestavi v AUDIO_PROCESSING (izmerjeno na Samsungu 22. 11. 2026: ANSWERED -> ACTIVE, nic vec),
                    // Lina sicer nikoli ne spregovori: po 1,5 s zacne zvok tudi v ACTIVE.
                    // Telefon, ki AUDIO_PROCESSING enkrat ni dal, ga ne da nikoli: od drugega klica naprej zvok zacne TAKOJ v ACTIVE
                    // (klic 22. 11. 2026 ob 10.39: 1,5 s tisine pred pozdravom samo zaradi tega cakanja).
                    val zvokPrefs = getSharedPreferences("lina_zvok", MODE_PRIVATE)
                    if (zvokPrefs.getBoolean("brez_audio_processing", false)) {
                        Log.i(TAG, "zvok $callId: telefon ne da AUDIO_PROCESSING, zvok se zacne takoj v ACTIVE")
                        Log.i("LinaPozdrav", "${System.currentTimeMillis() % 100000} ms: zvok se zacne takoj v ACTIVE (telefon ne da AUDIO_PROCESSING)")
                        CallAudioBridge.onCallActive(callId)
                    } else handler.postDelayed({
                        if (LinaCallGate.isOwned(callId) && !LinaCallGate.isManual(callId) && CallRegistry.androidState(call) == Call.STATE_ACTIVE) {
                            Log.w(TAG, "zvok $callId: AUDIO_PROCESSING ni prisel v 1500 ms, zvok se zacne v ACTIVE")
                            Log.w("LinaPozdrav", "${System.currentTimeMillis() % 100000} ms: AUDIO_PROCESSING ni prisel v 1500 ms (1,5 s tisine, samo prvi klic)")
                            zvokPrefs.edit().putBoolean("brez_audio_processing", true).apply()
                            CallAudioBridge.onCallActive(callId)
                        }
                    }, 1500)
                }
            }
            Call.STATE_AUDIO_PROCESSING -> {
                Log.i("LinaPozdrav", "${System.currentTimeMillis() % 100000} ms: AUDIO_PROCESSING, zvok se zacne")
                CallAudioBridge.onCallActive(callId)
            }
        }
    }

    /** `Call.enterBackgroundAudioProcessing()` je @SystemApi; Telecom zahteva privzeti klicnik. */
    private fun enterBackgroundAudioProcessing(call: Call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) HiddenApiBypass.addHiddenApiExemptions("Landroid/telecom/Call;")
        Call::class.java.getMethod("enterBackgroundAudioProcessing").invoke(call)
    }

    private fun cancelTimer(callId: String, predgretjeTudi: Boolean = true) {
        timers.remove(callId)?.let(handler::removeCallbacks)
        if (predgretjeTudi) preklicPredgretja(callId)
    }

    private fun showInCallUi() {
        startActivity(
            Intent(this, InCallActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        )
    }

    override fun onCallAudioStateChanged(audioState: CallAudioState) {
        super.onCallAudioStateChanged(audioState)
        // Samsung Telecom ob call.answer() sam odklopi mikrofon (~10 ms po ANSWER): znova utisamo, dokler je klic Linin.
        UtisanMikrofon.obSpremembiZvoka(this, audioState.isMuted)
        val mask = audioState.supportedRouteMask
        val wiredOrBt = (mask and (CallAudioState.ROUTE_BLUETOOTH or CallAudioState.ROUTE_WIRED_HEADSET)) != 0
        val car = (resources.configuration.uiMode and Configuration.UI_MODE_TYPE_MASK) == Configuration.UI_MODE_TYPE_CAR
        RouteGuard.externalPickup = wiredOrBt || car
        if (!RouteGuard.externalPickup) presodiZvonece() // slusalke odklopljene med zvonjenjem
        // Lastnik 22. 11. 2026: prevzem prek slušalk. Če uporabnik med Linino tajnico preklopi zvok na slušalke ali Bluetooth,
        // je to prevzem klica (Lina utihne, mikrofon se vklopi). Prvi dogodek in dogodki prvih 3 s po prevzemu klica Line se ne štejejo.
        val pot = audioState.route
        val prejsnja = zadnjaPot
        zadnjaPot = pot
        val naSlusalke = pot == CallAudioState.ROUTE_BLUETOOTH || pot == CallAudioState.ROUTE_WIRED_HEADSET
        if (prejsnja != -1 && pot != prejsnja && naSlusalke) {
            val vsi = CallRegistry.snapshot()
            // Zvok ima klic v stanju ACTIVE: prevzem je samo, ce je ta klic Linin. Zadrzan Linin klic ob aktivnem uporabnikovem klicu ni prevzem
            // (CodeRabbit 22. 11. 2026); en sam aktiven Linin klic ostane prevzem.
            val linin = vsi.firstOrNull { LinaCallGate.isOwned(it.callId) && !LinaCallGate.isManual(it.callId) && CallRegistry.androidState(it.call) == Call.STATE_ACTIVE }
            val tujAktiven = vsi.any { !LinaCallGate.isOwned(it.callId) && CallRegistry.androidState(it.call) == Call.STATE_ACTIVE }
            if (linin != null && !tujAktiven && SystemClock.elapsedRealtime() - linaPrevzelaOb > 3_000L) {
                Log.i(TAG, "prevzem klica ${linin.callId}: zvok preklopljen na slusalke")
                PrevzemKlica.ustavi(linin.callId)
                runCatching { CallBackgroundAudio.exit(linin.call) }
            }
        }
    }

    private fun numberOf(call: Call): String = call.details.handle?.schemeSpecificPart.orEmpty()

    private fun phaseOf(call: Call): TakeoverPhase = TelecomPhase.phase(CallRegistry.androidState(call))

    private fun directionOf(call: Call): TakeoverDirection = when (call.details.callDirection) {
        Call.Details.DIRECTION_INCOMING -> TakeoverDirection.INCOMING
        Call.Details.DIRECTION_OUTGOING -> TakeoverDirection.OUTGOING
        else -> TakeoverDirection.UNKNOWN
    }
}

/**
 * Mikrofon telefona je pri Lininem klicu utisan (lastnik 22. 11. 2026). Vklop nazaj: ob koncu Linine klica in ko uporabnik klic vzame nazaj.
 */
object UtisanMikrofon {
    @Volatile var sluzba: InCallService? = null
    @Volatile var utisano = false
    @Volatile var sistemskoUtisan: Boolean? = null
    /** Kdaj je uporabnik poklical stevilko v sili (elapsedRealtime); nova storitev pomeni, da je klica konec. */
    @Volatile private var vSiliOb: Long? = null
    /** Preklicanega klica in samo odprtega sistemskega klicalnika Lina ne vidi, storitev pa ostane ista: po tem casu velja, da klica ni. */
    private const val V_SILI_NAJVEC_MS = 10 * 60_000L

    fun novaStoritev(nova: InCallService) {
        sluzba = nova
        sistemskoUtisan = null
        vSiliOb = null
    }

    /**
     * Pred oddajo klica v sili: klic prevzame tovarniska aplikacija, Linina storitev je odvezana in mikrofona ne more vec vklopiti, zato mora
     * biti zadnje stanje, ki ga Telecom dobi od Line, vklopljen mikrofon.
     */
    fun klicVSili() {
        vSiliOb = SystemClock.elapsedRealtime()
        odutisaj(sila = true)
        Handler(Looper.getMainLooper()).postDelayed({ sluzba?.let { uskladi(it) } }, V_SILI_NAJVEC_MS) // Linin klic, ki se takrat se tece
    }

    /** Prvo pravilo: dokler klic v sili tece ali bi lahko tekel, se mikrofon ne utisa. */
    fun dovoljiUtisanje(context: Context): Boolean {
        val poklical = vSiliOb
        if ((poklical != null && SystemClock.elapsedRealtime() - poklical < V_SILI_NAJVEC_MS) || KlicVSili.tece(context)) return false
        return context.applicationContext.getSharedPreferences("lina_zvok", Context.MODE_PRIVATE).getBoolean("utisaj_mikrofon", true)
    }

    fun posnetekKlicev(): List<MicMutePolicy.CallState> =
        CallRegistry.snapshot().map { entry ->
            MicMutePolicy.CallState(
                callId = entry.callId,
                ownedByLina = LinaCallGate.isOwned(entry.callId),
                announcedByLina = LinaCallGate.isAnnounced(entry.callId),
                answeringByLina = LinaCallGate.isAnswering(entry.callId),
                manual = LinaCallGate.isManual(entry.callId),
                phase = TelecomPhase.phase(CallRegistry.androidState(entry.call)),
                held = CallRegistry.androidState(entry.call) == Call.STATE_HOLDING,
            )
        }

    fun utisaj(context: Context, razlog: String? = null) {
        if (!dovoljiUtisanje(context)) return
        runCatching {
            sluzba?.setMuted(true)
            utisano = true
            if (razlog != null) Log.i("GatewayInCallService", razlog)
        }
    }

    fun obSpremembiZvoka(context: Context, systemMuted: Boolean) {
        sistemskoUtisan = systemMuted
        if (MicMutePolicy.enforceOnAudioStateChanged(systemMuted, posnetekKlicev(), dovoljiUtisanje(context))) {
            utisaj(context, "mikrofon ponovno utisan (Telecom odklopil med Lininim klicem)")
        }
    }

    /** Po vsaki spremembi klicev; [bilaLina]: odstranjen je bil Linin klic, mikrofon se vklopi tudi brez zastavice. */
    fun uskladi(context: Context, bilaLina: Boolean = false) {
        val klici = posnetekKlicev()
        if (MicMutePolicy.shouldMute(klici, dovoljiUtisanje(context))) {
            if (sistemskoUtisan != true || !utisano) utisaj(context)
        } else {
            // med uporabnikovim pogovorom samo, kar je utisala Lina: njegovega lastnega utisanja ne odklopi
            odutisaj(sila = bilaLina && !MicMutePolicy.userTalks(klici))
        }
    }

    fun odutisajObPrevzemu(context: Context?, callId: String) {
        val dovolji = context?.let(::dovoljiUtisanje) ?: true
        if (MicMutePolicy.shouldUnmuteOnManualControl(posnetekKlicev(), callId, dovolji)) {
            odutisaj(sila = true)
        }
    }

    /** [sila]: ob prevzemu klica se mikrofon vklopi vedno, tudi ce zastavica ni bila nastavljena (uporabnik mora biti slišen). */
    fun odutisaj(sila: Boolean = false) {
        if (!utisano && !sila) return
        utisano = false
        runCatching { sluzba?.setMuted(false) }
    }
}
