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
 * `queueSize()` so bajti vsebine (izmerjeno na OkHttp 4.12.0: 640 B na okvir 20 ms).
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
    private var congestedSince = -1L
    private var droppedAtLog = 0L
    private var lastLogAt = 0L
    private var logged = false

    /** Vseh zavrzenih okvirjev v tej seji. */
    var dropped = 0L
        private set

    /**
     * En okvir zajema. Brez vticnice (pred open ali med obnovo) se okvir zavrze in nic se ne hrani za kasneje:
     * zvok pred ukazom open ne sme nikoli oditi na streznik.
     * STALLED: vrsta vticnice je polna ze [stallMs] ali pa jo je OkHttp zaprl; klicatelj naj povezavo obnovi.
     */
    fun offer(socket: WebSocket?, frame: ByteArray, nowMs: Long): Outcome {
        if (socket == null) {
            reset()
            return Outcome.OK
        }
        pending.addLast(frame)
        while (pending.size > maxPending) {
            pending.removeFirst()
            dropped++
        }
        while (pending.isNotEmpty() && socket.queueSize() < maxSocketBytes) {
            if (!socket.send(pending.removeFirst().toByteString())) return Outcome.STALLED
        }
        if (pending.isEmpty()) {
            congestedSince = -1L
            return Outcome.OK
        }
        if (congestedSince < 0) congestedSince = nowMs
        return if (nowMs - congestedSince >= stallMs) Outcome.STALLED else Outcome.OK
    }

    /** Nova povezava zacne prazna: okvirji, ki so cakali na staro, se ne posljejo. */
    fun reset() {
        pending.clear()
        congestedSince = -1L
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

        /** Se 10 okvirjev = 200 ms v lastni vrsti; skupaj najvec ~400 ms zamika namesto minut. */
        const val MAX_PENDING_FRAMES = 10

        /** Vticnica, ki 2 s ne sprejme nicesar, je v trajni zagati. */
        const val STALL_MS = 2_000L

        const val LOG_EVERY_MS = 5_000L
    }
}
