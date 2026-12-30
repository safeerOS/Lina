package si.safeer.lina.transport

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import android.telecom.Call
import android.telecom.DisconnectCause
import si.safeer.lina.config.GatewayConfig
import si.safeer.lina.config.GatewayConfigStore
import si.safeer.lina.telecom.CallCommandController
import si.safeer.lina.telecom.CallRegistry
import si.safeer.lina.protocol.CallCommandPolicy
import si.safeer.lina.protocol.CommandParseResult
import si.safeer.lina.protocol.GatewayCommand
import si.safeer.lina.protocol.GatewayCommandParser
import si.safeer.lina.protocol.GatewayEvent
import si.safeer.lina.protocol.GatewayProtocol
import si.safeer.lina.protocol.GatewayUrl
import java.time.Instant
import si.safeer.lina.protocol.PendingCallEvents
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.min

object GatewayRuntime : si.safeer.lina.telecom.CallEventSink {
    private const val MAX_QUEUED_EVENTS = 100
    private const val HEALTH_INTERVAL_SECONDS = 60L

    private val lock = Any()
    private val pendingEvents = PendingCallEvents()
    private val reconnectHandler = Handler(Looper.getMainLooper())

    private var appContext: Context? = null
    private var configStore: GatewayConfigStore? = null
    private var controller: CallCommandController? = null
    private var transport: GatewayTransport? = null
    private var connected = false
    private var glasRacunalnika: Boolean? = null
    private var sprejemaRacunalnik: Boolean? = null
    private var onConnectionChanged: ((Boolean) -> Unit)? = null
    private var reconnectAttempt = 0
    private var intentionallyClosed = false
    private var connectStartedAt = 0L
    private var currentNetwork: Network? = null
    private val healthWorker = Executors.newSingleThreadScheduledExecutor { Thread(it, "gateway-health") }

    fun initialize(context: Context) {
        synchronized(lock) {
            if (appContext != null) return
            appContext = context.applicationContext
            configStore = GatewayConfigStore(context.applicationContext)
            controller = CallCommandController(context.applicationContext)
        }
        connectFromStoredConfig()
        watchNetwork(context.applicationContext)
        healthWorker.scheduleWithFixedDelay(::sendHealth, HEALTH_INTERVAL_SECONDS, HEALTH_INTERVAL_SECONDS, TimeUnit.SECONDS)
        // zadnje znano omrezje za klice v letalskem nacinu in med menjavo omrezja
        healthWorker.scheduleWithFixedDelay({ runCatching { si.safeer.lina.telecom.KrajTelefona.drzave(context) } }, 0, 15, TimeUnit.MINUTES)
        checkLokalniPrehod()
    }

    /** Cakajoci ponovni zagon lokalnega prehoda, najvec eden. */
    internal var ponovniZagon: java.util.concurrent.ScheduledFuture<*>? = null
        private set

    /**
     * Zazene ali ustavi sprejem klicev na telefonu po shranjenih kljucih. Shramba kljucev (AndroidKeyStore) je lahko za hip nedosegljiva, npr.
     * po zagonu telefona: brez prehoda Lina klicev ne prevzame, zato se zagon cez minuto ponovi.
     */
    fun checkLokalniPrehod() {
        val napaka = runCatching(::uskladiLokalniPrehod).exceptionOrNull()
        synchronized(lock) {
            ponovniZagon?.cancel(false)
            ponovniZagon = if (napaka == null) null else healthWorker.schedule(::checkLokalniPrehod, 1, TimeUnit.MINUTES)
        }
        if (napaka != null) android.util.Log.w("GatewayRuntime", "lokalni prehod se ni zagnal", napaka)
    }

    private fun uskladiLokalniPrehod() {
        val context = synchronized(lock) { appContext } ?: return
        val wasRunning = si.safeer.lina.telecom.LokalniPrehodUpravljalnik.tece()
        if (si.safeer.lina.telecom.SamostojnaPripravljenost.imaNastavljenKljuc(context)) {
            si.safeer.lina.telecom.LokalniPrehodUpravljalnik.start(context)
            if (!wasRunning && si.safeer.lina.telecom.LokalniPrehodUpravljalnik.tece()) {
                si.safeer.lina.audio.CallAudioBridge.syncShell(context)
            }
        } else {
            si.safeer.lina.telecom.LokalniPrehodUpravljalnik.ustavi()
            if (wasRunning && !si.safeer.lina.telecom.LokalniPrehodUpravljalnik.tece()) {
                si.safeer.lina.audio.CallAudioBridge.syncShell(context)
            }
        }
    }

    /** Sends a health report now (off the calling thread). */
    fun reportHealthSoon() {
        healthWorker.execute(::sendHealth)
    }

    private fun sendHealth() {
        val context = synchronized(lock) { appContext.takeIf { connected } } ?: return
        val report = runCatching { DeviceHealth.collect(context) }.getOrNull() ?: return
        synchronized(lock) { if (connected) transport?.send(report) }
    }

    /**
     * Reconnects at once when the phone switches networks (Wi-Fi <-> mobile data) instead of waiting
     * for the old socket to time out, and when a network comes back while offline.
     */
    private fun watchNetwork(context: Context) {
        val connectivity = context.getSystemService(ConnectivityManager::class.java)
        runCatching {
            connectivity.registerDefaultNetworkCallback(
                object : ConnectivityManager.NetworkCallback() {
                    override fun onAvailable(network: Network) {
                        val switched = synchronized(lock) {
                            val previous = currentNetwork
                            currentNetwork = network
                            previous != null && previous != network
                        }
                        reconnectHandler.post { reconnectNow(force = switched) }
                        reportHealthSoon()
                        si.safeer.lina.asistent.SinhronizacijaZLino.poVrnitviOmrezja(context)
                        si.safeer.lina.audio.CallAudioBridge.obOmrezju(context)
                    }

                    override fun onLost(network: Network) {
                        reportHealthSoon()
                    }
                },
                reconnectHandler,
            )
        }
    }

    private fun reconnectNow(force: Boolean) {
        val dropped = synchronized(lock) {
            if (appContext == null || intentionallyClosed) return
            if (!force && (connected || System.currentTimeMillis() - connectStartedAt < 5_000)) return
            reconnectHandler.removeCallbacksAndMessages(null)
            reconnectAttempt = 0
            transport?.setListener(null)
            transport?.close()
            transport = null
            connected = false
            true
        }
        if (dropped) publishConnection(false)
        connectFromStoredConfig()
    }

    fun isConnected(): Boolean = synchronized(lock) { connected }

    /** 16. 12. 2026: ali ima Lina na racunalniku glas za klic (LinaGlasSporocilo); null = ni javila ali povezave ni. */
    fun glasRacunalnika(): Boolean? = synchronized(lock) { if (connected) glasRacunalnika else null }

    /** Lastnik 16. 12. 2026: false = Lina na racunalniku klicev ne sprejema (telefon zvoni uporabniku); null = ni javila ali povezave ni. */
    fun sprejemaRacunalnik(): Boolean? = synchronized(lock) { if (connected) sprejemaRacunalnik else null }

    /**
     * Klic in njegov zvok gresta racunalniku: povezan IN ni javil, da je brez glasu (enako kot potPrevzema). En vir za prevzem,
     * predgretje in pot zvoka, da telefon ne prevzame sam, zvok pa poslje racunalniku (tisina).
     */
    fun racunalnikPrevzame(): Boolean = synchronized(lock) { connected && glasRacunalnika != false && sprejemaRacunalnik != false }

    /** Pot zvoka po klicu, odlocena ob prevzemu (GatewayInCallService); CallAudioBridge je ne racuna znova. */
    val potKlica = si.safeer.lina.protocol.PotKlica()

    /** Obvestilo povezave. Klic takoj z dejanskim stanjem, nato ob vsaki spremembi. */
    fun setConnectionChangedListener(listener: ((Boolean) -> Unit)?) {
        val current = synchronized(lock) {
            onConnectionChanged = listener
            connected
        }
        listener?.invoke(current)
    }

    private fun publishConnection(up: Boolean) {
        val listener = synchronized(lock) { onConnectionChanged }
        listener?.invoke(up)
    }

    fun reconfigure() {
        synchronized(lock) {
            intentionallyClosed = true
            reconnectHandler.removeCallbacksAndMessages(null)
            transport?.setListener(null)
            transport?.close()
            transport = null
            connected = false
            reconnectAttempt = 0
            intentionallyClosed = false
        }
        publishConnection(false)
        connectFromStoredConfig()
        checkLokalniPrehod()
    }

    override fun emitCallAdded(callId: String, call: Call) {
        emit(
            callId = callId,
            event = "call.new",
            payload = callPayload(call),
        )
        emitCallState(callId, call)
    }

    override fun emitCallState(callId: String, call: Call) {
        val state = CallRegistry.stateWireName(call)
        if (state == "unknown") return
        val event = if (state == "disconnected" && CallRegistry.wasRejected(callId)) {
            "call.rejected"
        } else {
            "call.$state"
        }
        emit(
            callId = callId,
            event = event,
            payload = callPayload(call),
        )
    }

    override fun emitCallRemoved(callId: String, call: Call) {
        si.safeer.lina.telecom.LokalniPrehodUpravljalnik.most?.konecKlica()
        val disconnectCause = call.details.disconnectCause
        emit(
            callId = callId,
            event = if (
                CallRegistry.wasRejected(callId) ||
                disconnectCause.code == DisconnectCause.REJECTED
            ) {
                "call.rejected"
            } else {
                "call.disconnected"
            },
            payload = callPayload(call) + mapOf(
                "disconnectCause" to disconnectCause.code.toString(),
            ),
        )
    }

    private fun connectFromStoredConfig() {
        val config = synchronized(lock) { configStore?.load() } ?: return
        if (!config.isConnectable()) return

        val newTransport = OkHttpGatewayTransport(config)
        newTransport.setListener(
            object : GatewayTransport.Listener {
                override fun onOpen() {
                    synchronized(lock) {
                        connected = true
                        reconnectAttempt = 0
                    }
                    publishConnection(true)
                    flushPendingEvents()
                    reportHealthSoon()
                }

                override fun onMessage(text: String) {
                    si.safeer.lina.protocol.LinaGlasSporocilo.razberi(text)?.let { glas ->
                        val sprejema = si.safeer.lina.protocol.LinaGlasSporocilo.razberiSprejema(text)
                        synchronized(lock) { glasRacunalnika = glas; sprejemaRacunalnik = sprejema }
                        return
                    }
                    when (val parsed = GatewayCommandParser.parse(text)) {
                        is CommandParseResult.Success -> execute(parsed.command)
                        is CommandParseResult.Error -> Unit
                    }
                }

                override fun onClosed() {
                    synchronized(lock) { connected = false; glasRacunalnika = null; sprejemaRacunalnik = null }
                    publishConnection(false)
                    scheduleReconnect()
                }

                override fun onFailure() {
                    synchronized(lock) { connected = false; glasRacunalnika = null; sprejemaRacunalnik = null }
                    publishConnection(false)
                    scheduleReconnect()
                }
            },
        )

        synchronized(lock) {
            transport = newTransport
            connectStartedAt = System.currentTimeMillis()
        }
        newTransport.connect()
    }

    private fun execute(command: GatewayCommand) {
        val commandController = synchronized(lock) { controller } ?: return
        commandController.handle(command) { result ->
            emit(
                callId = command.callId,
                event = CallCommandPolicy.commandResultEvent(result.ok),
                payload = buildMap {
                    put("commandId", command.commandId)
                    put("action", command.action.wireName)
                    put("ok", result.ok.toString())
                    result.error?.let { put("reason", it) }
                },
            )
        }
    }

    fun notifyCallEnded(callId: String) {
        emit(callId, "call.disconnected", mapOf("reason" to "user_took_call"))
    }

    /** markManual: stevilka iz cakajoce vrste ne sme oditi kasneje. */
    fun forgetCall(callId: String) {
        synchronized(lock) { pendingEvents.drop(callId) }
    }

    private fun emit(callId: String, event: String, payload: Map<String, String>) {
        val encoded = GatewayProtocol.encodeEvent(
            GatewayEvent(
                eventId = "evt_${UUID.randomUUID()}",
                callId = callId,
                event = event,
                timestamp = Instant.now().toString(),
                payload = payload,
            ),
        )

        synchronized(lock) {
            if (connected && transport?.send(encoded) == true) return
            while (pendingEvents.encoded().size >= MAX_QUEUED_EVENTS) pendingEvents.removeFirst()
            pendingEvents.add(callId, encoded)
        }
    }

    private fun flushPendingEvents() {
        synchronized(lock) {
            val activeTransport = transport ?: return
            while (!pendingEvents.isEmpty()) {
                val next = pendingEvents.peek() ?: return
                if (!activeTransport.send(next)) return
                pendingEvents.removeFirst()
            }
        }
    }

    private fun scheduleReconnect() {
        val delay = synchronized(lock) {
            if (intentionallyClosed || appContext == null) return
            reconnectAttempt += 1
            min(30_000L, 1_000L shl min(reconnectAttempt - 1, 5))
        }
        reconnectHandler.postDelayed({
            synchronized(lock) {
                transport?.setListener(null)
                transport?.close()
                transport = null
            }
            connectFromStoredConfig()
        }, delay)
    }

    private fun callPayload(call: Call): Map<String, String> {
        val details = call.details
        val direction = when (details.callDirection) {
            Call.Details.DIRECTION_INCOMING -> "incoming"
            Call.Details.DIRECTION_OUTGOING -> "outgoing"
            else -> "unknown"
        }
        return buildMap {
            details.handle?.schemeSpecificPart?.takeIf { it.isNotBlank() }?.let { put("number", it) }
            put("direction", direction)
            put("state", CallRegistry.stateWireName(call))
            put(
                "canHold",
                ((details.callCapabilities and Call.Details.CAPABILITY_HOLD) != 0).toString(),
            )
        }
    }

    private fun GatewayConfig.isConnectable(): Boolean =
        GatewayUrl.accept(wsUrl, deviceToken) && certSha256.isNotBlank() && si.safeer.lina.protocol.GatewayDeviceId.check(deviceId) == si.safeer.lina.protocol.GatewayDeviceId.Problem.NONE && deviceToken.isNotBlank()
}
