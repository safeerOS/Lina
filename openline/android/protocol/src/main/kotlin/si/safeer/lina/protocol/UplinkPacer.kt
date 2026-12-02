package si.safeer.lina.protocol

import okhttp3.WebSocket
import okio.ByteString.Companion.toByteString

/**
 * Zvok klica od telefona proti strezniku (NALOGA-98a).
 *
 * OkHttp `send()` okvir vedno sprejme, dokler vrsta ne preseze 16 MiB (~26 000 okvirjev po 20 ms = ~8,7 min zakasnitve),
 * sele nato vticnico zapre. Ob zagati omrezja bi Lina slisala klicatelja z minutami zamika. Okvirja, ki je ze v vrsti
 * OkHttp, ni mogoce umakniti, zato je pred vticnico majhna lastna vrsta: ko vticnica ne sprejme vec, okvirji cakajo tu,
 * ob prelivu se zavrze NAJSTAREJSI (pogovor ostane sproten, ne kopici se).
 * `queueSize()` so bajti vsebine (izmerjeno na OkHttp 4.12.0: 640 B na okvir 20 ms). Ne vidi medpomnilnika jedra:
 * zamik je najvec ~400 ms (OkHttp + lastna vrsta) plus to, kar sprejme jedro, preden se vticnica ustavi.
 * Zagata = 10 s brez napredka (noben okvir ni sel v vrsto OkHttp, ker se ni sprostila). Pocasna, a ziva povezava
 * ni zagata: okvirji se zavrzejo, povezava ostane.
 *
 * Uporablja samo nit zajema; ni varno za vec niti.
 */
class UplinkPacer(
    private val maxSocketBytes: Long = MAX_SOCKET_BYTES,
    private val maxPending: Int = MAX_PENDING_FRAMES,
    private val stallMs: Long = STALL_MS,
    private val logEveryMs: Long = LOG_EVERY_MS,
) {
    enum class Outcome { OK, STALLED }

    private val pending = ArrayDeque<ByteArray>()
    private var lastProgressAt = -1L
    private var lastSocket: WebSocket? = null
    private var droppedAtLog = 0L
    private var lastLogAt = 0L
    private var logged = false

    /** Vseh zavrzenih okvirjev v tej seji. */
    var dropped = 0L
        private set

    /**
     * En okvir zajema. Brez vticnice (pred open ali med obnovo) se okvir zavrze in nic se ne hrani za kasneje:
     * zvok pred ukazom open ne sme nikoli oditi na streznik.
     * [opened] = false: rokovanje se tece; okvirji cakajo v lastni vrsti (najnovejsi), zagata se ne meri
     * (rok rokovanja je stvar OkHttp). STALLED: [stallMs] brez napredka ali pa je OkHttp vticnico zaprl.
     */
    fun offer(socket: WebSocket?, frame: ByteArray, nowMs: Long, opened: Boolean = true): Outcome {
        if (socket == null) {
            reset()
            return Outcome.OK
        }
        if (socket !== lastSocket) reset() // nova povezava ne dobi okvirjev, ki so cakali na staro
        lastSocket = socket
        pending.addLast(frame)
        while (pending.size > maxPending) {
            pending.removeFirst()
            dropped++
        }
        if (!opened) {
            lastProgressAt = -1L
            return Outcome.OK
        }
        var sent = false
        while (pending.isNotEmpty() && socket.queueSize() < maxSocketBytes) {
            if (!socket.send(pending.removeFirst().toByteString())) return Outcome.STALLED
            sent = true
        }
        // Prvi okvir po odprtju ali obnovi zacne steti tudi, ce ni sel naprej.
        if (sent || lastProgressAt < 0) lastProgressAt = nowMs
        return if (nowMs - lastProgressAt >= stallMs) Outcome.STALLED else Outcome.OK
    }

    /** Nova povezava zacne prazna: okvirji, ki so cakali na staro, se ne posljejo. */
    fun reset() {
        pending.clear()
        lastProgressAt = -1L
        lastSocket = null
    }

    /** Novi zavrzeni okvirji od zadnjega zapisa, najvec enkrat na [logEveryMs]; sicer null. */
    fun logDue(nowMs: Long): Long? {
        if (dropped == droppedAtLog) return null
        if (logged && nowMs - lastLogAt < logEveryMs) return null
        val fresh = dropped - droppedAtLog
        droppedAtLog = dropped
        lastLogAt = nowMs
        logged = true
        return fresh
    }

    companion object {
        /** 10 okvirjev = 200 ms zvoka sme cakati v OkHttp. */
        const val MAX_SOCKET_BYTES = MediaStream.FRAME_BYTES * 10L

        /** Se 10 okvirjev = 200 ms v lastni vrsti; skupaj ~400 ms (+ medpomnilnik jedra) namesto minut. */
        const val MAX_PENDING_FRAMES = 10

        /**
         * Vticnica, ki 10 s ne odda nicesar, je v trajni zagati. Obnova na strezniku ustavi most do Line
         * (media-relay: device_media_closed -> stop), zato kratek izpad (predaja celica/Wi-Fi, nekaj s) ne sme sprozit
         * obnove; brez te meje bi mrtvo povezavo zaznal sele ping OkHttp (20 s + 20 s).
         */
        const val STALL_MS = 10_000L

        const val LOG_EVERY_MS = 5_000L
    }
}
