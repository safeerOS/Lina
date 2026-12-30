package si.safeer.lina.audio

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Build
import android.os.SystemClock
import android.util.Log
import si.safeer.lina.transport.TlsPin
import si.safeer.lina.protocol.AudioArm
import si.safeer.lina.protocol.AudioWatchdog
import si.safeer.lina.protocol.MediaStream
import si.safeer.lina.protocol.ShellLease
import si.safeer.lina.protocol.UplinkGate
import si.safeer.lina.protocol.UplinkPacer
import si.safeer.lina.protocol.TlsPin as MediaPin
import si.safeer.lina.samostojna.live.GovorLupine
import si.safeer.lina.samostojna.live.RazpoznavaSeje
import si.safeer.lina.samostojna.live.VodenjeRazpoznave
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Tece v procesu lupine. Zajem VOICE_DOWNLINK in predvajanje v TELEPHONY.
 * Vticnica je samo TlsPin.client. Brez odtisa ali brez wss se zvok ne zacne.
 * Naslov in odtis sta tista, ki sta prisla ob zagonu, ne iz zahteve start.
 * Brez potrditve aplikacije se zajem sam ustavi.
 * Na streznik se seja poveze sele po ukazu open (N12-1): start samo pripravi zajem.
 */
class CallAudioEngine(
    private val context: Context?,
    /** Razpoznava govora za tretjo glasovno pot; null = tega telefon ne zmore. */
    val govor: VodenjeRazpoznave.Motor? = GooglovaRazpoznava.motor(context),
    /** Izhod v klic; preizkusi nimajo skritega API-ja AudioManager. */
    private val izhodVKlic: () -> AudioDeviceInfo? = ::telephonyOutput,
) {
    data class Target(
        val callId: String,
        val mediaUrl: String,
        val deviceId: String,
        val deviceToken: String,
        val certSha256: String,
    ) {
        override fun toString(): String = "Target(callId=$callId)"
    }

    private var client: OkHttpClient? = null
    private var clientPin: String? = null
    private var session: Session? = null
    private var armedCert: String = ""
    private var armedDevice: String = ""
    private var armedToken: String = ""
    private var localCert: String = ""
    private var localDevice: String = "local"
    private var localToken: String = ""

    /** Dovoljeni odtis in zetona naprave. Naslov klica se izpelje iz tega, ne iz zahteve. */
    @Synchronized
    fun arm(mediaUrl: String, certSha256: String, deviceId: String, deviceToken: String, localCertSha256: String = "", localDeviceToken: String = "") {
        armedCert = certSha256
        armedDevice = deviceId
        armedToken = deviceToken
        localCert = localCertSha256
        localToken = localDeviceToken
        if (mediaUrl.isBlank()) Log.w(TAG, "ob zagonu ni naslova prehoda")
    }

    @Synchronized
    fun start(target: Target): Boolean {
        val okMain = AudioArm.accepts(armedCert, armedToken, armedDevice, target.certSha256, target.deviceToken, target.deviceId)
        val okLocal = localToken.isNotBlank() && AudioArm.accepts(localCert, localToken, localDevice, target.certSha256, target.deviceToken, target.deviceId)
        if (!okMain && !okLocal) {
            Log.w(TAG, "odtis ali zeton ni tisti ob zagonu")
            return false
        }
        val pin = runCatching { MediaPin.requireMediaPin(target.mediaUrl, target.certSha256) }.getOrElse {
            Log.w(TAG, "ni wss ali odtisa")
            return false
        }
        if (session?.target?.callId == target.callId) return true
        stop()
        if (client == null || clientPin != pin) {
            client = TlsPin.client(pin)
            clientPin = pin
        }
        val s = Session(target, checkNotNull(client), lokalna = okLocal)
        session = s
        try {
            s.start()
        } catch (t: Throwable) {
            dropSession(s)
            throw t
        }
        return true
    }

    @Synchronized
    fun stop(callId: String? = null) {
        val current = session ?: return
        if (callId != null && current.target.callId != callId) return
        current.close()
        session = null
    }

    @Synchronized
    fun confirm() {
        session?.confirm()
    }

    /** Aplikacija potrdi, da je zajem dovoljen: sele zdaj se seja poveze na streznik. */
    @Synchronized
    fun open() {
        session?.open()
    }

    @Synchronized
    fun activeCallId(): String? = session?.target?.callId

    @Synchronized
    private fun dropSession(failed: Session) {
        if (session !== failed) return
        failed.close()
        if (session === failed) session = null
    }

    private inner class Session(val target: Target, private val client: OkHttpClient, lokalna: Boolean) : WebSocketListener() {
        private val record: AudioRecord
        private val track: AudioTrack

        init {
            val built = buildRecord()
            val played = try {
                buildTrack()
            } catch (thrown: Throwable) {
                runCatching { built.release() }
                throw thrown
            }
            record = built
            track = played
        }
        // Omejena vrsta: polna vrsta okvir zavrze, namesto da raste brez meje (N12-8).
        private val playbackQueue = LinkedBlockingQueue<ByteArray>(MediaStream.MAX_PLAYBACK_FRAMES)
        private val uplink = UplinkGate()
        private val uplinkPacer = UplinkPacer()

        @Volatile
        private var running = true

        @Volatile
        private var closed = false

        @Volatile
        private var confirmedAt = SystemClock.elapsedRealtime()

        @Volatile
        private var socket: WebSocket? = null

        /** Vticnica, za katero je prisel onOpen (lahko pred dodelitvijo [socket]: primerja se istovetnost). */
        @Volatile
        private var openedSocket: WebSocket? = null
        private val threads = mutableListOf<Thread>()
        private val faults = AudioWatchdog.FaultCounter()

        /** Klicateljeve besede za aplikacijo; tece samo, ko jo ta zahteva (Gemini in OpenAI klicatelja slisita sama). */
        private val razpoznava = RazpoznavaSeje(govor, lokalna, ::posljiBesedilo)

        fun confirm() {
            confirmedAt = SystemClock.elapsedRealtime()
        }

        fun start() {
            record.startRecording()
            track.play()
            Log.i(TAG, "audio started for ${target.callId}")
            thread("capture", ::captureLoop)
            thread("playback", ::playbackLoop)
            // Brez connect(): do ukaza open ni vticnice, zato ne gre noben okvir v nobeno smer.
        }

        fun open() {
            confirm()
            if (uplink.open()) connect()
        }

        fun close() {
            val self = Thread.currentThread()
            val toJoin: List<Thread>
            val current: WebSocket?
            synchronized(this) {
                if (closed) return
                closed = true
                running = false
                current = socket
                socket = null
                threads.forEach { if (it !== self) it.interrupt() }
                toJoin = threads.filter { it !== self }
            }
            razpoznava.zapri()
            current?.close(1000, "call_ended")
            runCatching { record.stop() }
            runCatching { track.stop() }
            toJoin.forEach { runCatching { it.join(500) } }
            runCatching { record.release() }
            runCatching { track.release() }
            Log.i(TAG, "audio stopped for ${target.callId}")
        }

        private fun connect() {
            if (!running || !uplink.isOpen) return
            val request = Request.Builder()
                .url(target.mediaUrl)
                .header("X-Device-Id", target.deviceId)
                .header("X-Device-Token", target.deviceToken)
                .build()
            socket = client.newWebSocket(request, this)
        }

        private fun captureLoop() {
            val frame = ByteArray(MediaStream.FRAME_BYTES)
            while (running) {
                if (ShellLease.expired(confirmedAt, SystemClock.elapsedRealtime())) {
                    Log.w(TAG, "ni potrditve aplikacije, zajem se ustavi")
                    dropSession(this)
                    return
                }
                var read = 0
                var dead = false
                while (read < frame.size && running) {
                    val n = record.read(frame, read, frame.size - read)
                    if (n <= 0) {
                        dead = true
                        break
                    }
                    read += n
                }
                if (!dead) {
                    if (running && read > 0) {
                        val okvir = frame.copyOf(read)
                        sendUplink(okvir)
                        razpoznava.zvok(okvir)
                    }
                    continue
                }
                val action = takeAction() ?: return
                if (AudioWatchdog.releasesSession(action)) {
                    Log.w(TAG, "zajetje ustavljeno po omejitvi poskusov")
                    dropSession(this)
                    return
                }
            }
        }

        /** Samo nit zajema. Ob zagati zavrze najstarejse okvirje; trajna zagata = nova povezava po obstojeci poti napake. */
        private fun sendUplink(bytes: ByteArray) {
            val current = socket
            val now = SystemClock.elapsedRealtime()
            val outcome = uplinkPacer.offer(current, bytes, now, opened = current != null && openedSocket === current)
            uplinkPacer.logDue(now)?.let {
                Log.w(TAG, "zvok proti strezniku: zavrzenih $it okvirjev (skupaj ${uplinkPacer.dropped}), vticnica ne sprejema")
            }
            // Ob koncu klica close() vticnico zapre in send() vrne false: to ni zagata.
            if (outcome == UplinkPacer.Outcome.STALLED && current != null && running) {
                Log.w(TAG, "vticnica zvoka v trajni zagati, nova povezava")
                uplinkPacer.reset()
                onSocketFault(current)
                current.cancel()
            }
        }

        /** Prepis za aplikacijo. Zvok gre na vticnico samo skozi [sendUplink]. */
        private fun posljiBesedilo(besedilo: String) { openedSocket?.send(besedilo) }

        private val tisina = ByteArray(MediaStream.FRAME_BYTES)

        private fun playbackLoop() {
            while (running) {
                val chunk = try {
                    playbackQueue.poll(20, TimeUnit.MILLISECONDS)
                } catch (_: InterruptedException) {
                    return
                }
                // Brez zvoka Line gre v klic tisina: izhod ostane odprt. Klic 22. 11. 2026 ob 10.39: po vsakem premoru je sistem zavrgel
                // AudioTrack (»dead IAudioTrack«, 9-krat v 50 s) in zacetek naslednjega stavka je bil popacen.
                if (chunk == null) {
                    track.write(tisina, 0, tisina.size)
                    continue
                }
                track.write(chunk, 0, chunk.size)
            }
        }

        override fun onOpen(webSocket: WebSocket, response: Response) {
            openedSocket = webSocket
            faults.onOpen(SystemClock.elapsedRealtime())
        }

        override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
            if (running) playbackQueue.offer(bytes.toByteArray())
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            GovorLupine.preberiUkaz(text)?.let { vklop ->
                razpoznava.ukaz(vklop)
                return
            }
            if (!MediaStream.isClearMessage(text)) return
            playbackQueue.clear()
            runCatching {
                track.pause()
                track.flush()
                track.play()
            }
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            Log.w(TAG, "media socket failed for ${target.callId} (http ${response?.code})", t)
            onSocketFault(webSocket)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
            if (running) onSocketFault(webSocket)
        }

        private fun takeAction(): AudioWatchdog.Action? = synchronized(this) {
            if (!running || closed) return null
            faults.onFault(SystemClock.elapsedRealtime())
        }

        private fun onSocketFault(failed: WebSocket) {
            val proceed = synchronized(this) {
                if (!running || closed || socket !== failed) false
                else {
                    socket = null
                    true
                }
            }
            if (!proceed) return
            val action = takeAction() ?: return
            if (AudioWatchdog.releasesSession(action)) {
                Log.w(TAG, "vticnica ustavljena po omejitvi poskusov")
                dropSession(this)
                return
            }
            val waiter = Thread {
                try {
                    Thread.sleep(1_000)
                } catch (_: InterruptedException) {
                    return@Thread
                }
                if (running) connect()
            }
            synchronized(this) { threads += waiter }
            waiter.start()
        }

        private fun thread(name: String, body: () -> Unit): Thread {
            val worker = Thread({
                runCatching(body).onFailure { Log.w(TAG, "$name loop ended", it) }
            }, "callaudio-$name")
            synchronized(this) { threads += worker }
            worker.start()
            return worker
        }

        @SuppressLint("MissingPermission")
        private fun buildRecord(): AudioRecord {
            val minBuf = AudioRecord.getMinBufferSize(
                MediaStream.SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            val builder = AudioRecord.Builder()
                .setAudioSource(MediaRecorder.AudioSource.VOICE_DOWNLINK)
                .setAudioFormat(pcmFormat(AudioFormat.CHANNEL_IN_MONO))
                .setBufferSizeInBytes(maxOf(minBuf, MediaStream.FRAME_BYTES) * 4)
            if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setContext(context)
            val built = builder.build()
            check(built.state == AudioRecord.STATE_INITIALIZED) {
                built.release()
                "VOICE_DOWNLINK capture unavailable"
            }
            return built
        }

        private fun buildTrack(): AudioTrack {
            val minBuf = AudioTrack.getMinBufferSize(
                MediaStream.SAMPLE_RATE,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            val builder = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                .setAudioFormat(pcmFormat(AudioFormat.CHANNEL_OUT_MONO))
                .setBufferSizeInBytes(maxOf(minBuf, MediaStream.FRAME_BYTES * 4))
                .setTransferMode(AudioTrack.MODE_STREAM)
            if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                builder.setContext(context)
            }
            val built = builder.build()
            val telephony = izhodVKlic() ?: run {
                built.release()
                throw IllegalStateException("TELEPHONY output device not found")
            }
            built.setPreferredDevice(telephony)
            return built
        }
    }

    private companion object {
        const val TAG = "CallAudioEngine"

        fun pcmFormat(channelMask: Int): AudioFormat = AudioFormat.Builder()
            .setSampleRate(MediaStream.SAMPLE_RATE)
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setChannelMask(channelMask)
            .build()

        /**
         * Lint (SoonBlockedPrivateApi): CallAudioEngine tece SAMO v lupini (ShellServerMain, app_process kot uid shell), ne v
         * procesu aplikacije - tam omejitve skritih API po targetSdk aplikacije ne veljajo. Javni getDevices izhoda TELEPHONY
         * ne vrne. Ce bi klic padel, pride IllegalStateException in zajem se ne zacne (klic ni tih: CaptureMachine).
         */
        @android.annotation.SuppressLint("SoonBlockedPrivateApi")
        fun telephonyOutput(): AudioDeviceInfo? {
            val getDevices = AudioManager::class.java
                .getDeclaredMethod("getDevicesStatic", Int::class.javaPrimitiveType)
                .apply { isAccessible = true }
            @Suppress("UNCHECKED_CAST")
            val devices = getDevices.invoke(null, AudioManager.GET_DEVICES_OUTPUTS) as Array<AudioDeviceInfo>
            return devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_TELEPHONY }
        }
    }
}
