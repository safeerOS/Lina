package si.safeer.lina.telecom

import android.annotation.SuppressLint
import android.os.Build
import android.telecom.Call
import si.safeer.lina.protocol.CallStateMapper
import java.util.ArrayDeque
import java.util.IdentityHashMap
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet

object CallRegistry {
    data class Entry(val callId: String, val call: Call)

    private data class PendingOutgoing(val callId: String, val number: String)

    fun interface Listener {
        fun onCallsChanged()
    }

    private val callsById = LinkedHashMap<String, Call>()
    private val idsByCall = IdentityHashMap<Call, String>()
    private val pendingOutgoing = ArrayDeque<PendingOutgoing>()
    private val rejectedCallIds = mutableSetOf<String>()
    private val busyRejectedIds = mutableSetOf<String>()
    private val listeners = CopyOnWriteArraySet<Listener>()

    @Synchronized
    fun reserveOutgoing(callId: String, number: String) {
        pendingOutgoing.removeAll { it.callId == callId }
        pendingOutgoing.addLast(PendingOutgoing(callId, normalize(number)))
    }

    @Synchronized
    fun cancelOutgoingReservation(callId: String) {
        pendingOutgoing.removeAll { it.callId == callId }
    }

    /** Zaslona ne obvesti: storitev klic najprej presodi (zaseden znak, blokirana stevilka) in obvesti sama, sicer bi zavrnjen klic za hip ponudil Sprejmi. */
    @Synchronized
    fun register(call: Call): Entry {
        idsByCall[call]?.let { return Entry(it, call) }

        val number = normalize(call.details.handle?.schemeSpecificPart.orEmpty())
        val direction = call.details.callDirection
        val reserved = if (direction == Call.Details.DIRECTION_OUTGOING) {
            claimOutgoing(number)
        } else {
            null
        }
        val callId = reserved ?: "call_${UUID.randomUUID()}"

        callsById[callId] = call
        idsByCall[call] = callId
        return Entry(callId, call)
    }

    @Synchronized
    fun remove(call: Call): String? {
        val callId = idsByCall.remove(call) ?: return null
        callsById.remove(callId)
        rejectedCallIds.remove(callId)
        busyRejectedIds.remove(callId)
        notifyListeners()
        return callId
    }

    @Synchronized
    fun markRejected(callId: String) {
        rejectedCallIds.add(callId)
    }

    /** Storitev je klic zavrnila z zasedenim znakom (Lina govori); do odstranitve ne zaseda linije (N13-2). */
    @Synchronized
    fun markBusyRejected(callId: String) {
        busyRejectedIds.add(callId)
    }

    @Synchronized
    fun wasBusyRejected(callId: String): Boolean = busyRejectedIds.contains(callId)

    @Synchronized
    fun clearRejected(callId: String) {
        rejectedCallIds.remove(callId)
    }

    @Synchronized
    fun wasRejected(callId: String): Boolean = rejectedCallIds.contains(callId)

    @Synchronized
    fun callIdFor(call: Call): String? = idsByCall[call]

    @Synchronized
    fun get(callId: String): Call? = callsById[callId]

    @Synchronized
    fun snapshot(): List<Entry> = callsById.map { Entry(it.key, it.value) }

    fun stateWireName(call: Call): String = CallStateMapper.fromAndroidState(androidState(call)).wireName

    /** Od Androida 12 je stanje v podrobnostih klica. [sdk] je parameter zaradi preizkusa: tam je SDK_INT 0. */
    @SuppressLint("NewApi")
    fun androidState(call: Call, sdk: Int = Build.VERSION.SDK_INT): Int = if (sdk >= Build.VERSION_CODES.S) {
        call.details.state
    } else {
        @Suppress("DEPRECATION")
        call.state
    }

    fun addListener(listener: Listener) {
        listeners.add(listener)
    }

    fun removeListener(listener: Listener) {
        listeners.remove(listener)
    }

    fun notifyChanged() = notifyListeners()

    private fun claimOutgoing(number: String): String? {
        if (pendingOutgoing.isEmpty()) return null

        // rezervacijo vzamemo le ob ujemanju stevilke; brez stevilke le edino rezervacijo
        val match = pendingOutgoing.firstOrNull { numbersEquivalent(it.number, number) }
            ?: pendingOutgoing.singleOrNull()?.takeIf { number.isBlank() }
            ?: return null
        pendingOutgoing.remove(match)
        return match.callId
    }

    private fun notifyListeners() {
        listeners.forEach { it.onCallsChanged() }
    }

    private fun normalize(value: String): String = value.filter { it.isDigit() || it == '+' }

    private fun numbersEquivalent(a: String, b: String): Boolean {
        if (a.isBlank() || b.isBlank()) return false
        val aDigits = a.filter(Char::isDigit)
        val bDigits = b.filter(Char::isDigit)
        return aDigits == bDigits || aDigits.takeLast(10) == bDigits.takeLast(10)
    }
}
