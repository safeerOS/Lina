package si.safeer.lina.protocol

/**
 * 16. 12. 2026: pot zvoka klica (lokalno na telefonu ali racunalnik) se odloci enkrat ob prevzemu. Ce se glas racunalnika sredi
 * klica spremeni, zvok ne sme preklopiti na drugo pot (tam seje ni: tisina). Najvec [NAJVEC] klicev, najstarejsi izpade.
 */
class PotKlica {
    private val poti = object : LinkedHashMap<String, Boolean>() {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Boolean>?): Boolean = size > NAJVEC
    }

    @Synchronized fun zapomni(callId: String, lokalno: Boolean) { poti[callId] = lokalno }

    @Synchronized fun lokalno(callId: String): Boolean? = poti[callId]

    @Synchronized fun pozabi(callId: String) { poti.remove(callId) }

    private companion object { const val NAJVEC = 64 }
}
