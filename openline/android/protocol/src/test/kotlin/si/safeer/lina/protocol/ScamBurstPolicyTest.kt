package si.safeer.lina.protocol

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ScamBurstPolicyTest {
    private val prosto = emptyList<String>()

    @Test
    fun `tri razlicne stevilke v 10 s so val prevar - blokirati je treba vse, nato se steje znova`() {
        val p = ScamBurstPolicy()
        assertEquals(prosto, p.onIncoming("+38670000001", 0, false))
        assertEquals(prosto, p.onIncoming("+38570000002", 3_000, false))
        assertEquals(listOf("+38670000001", "+38570000002", "+38640000003"), p.onIncoming("+38640000003", 7_000, false))
        assertEquals(prosto, p.onIncoming("+38640000004", 8_000, false))
    }

    @Test
    fun `dve stevilki ali pocasno zaporedje nista val`() {
        val p = ScamBurstPolicy()
        assertEquals(prosto, p.onIncoming("+38670000001", 0, false))
        assertEquals(prosto, p.onIncoming("+38570000002", 3_000, false))
        assertEquals(prosto, p.onIncoming("+38640000003", 60_000, false))
    }

    @Test
    fun `ista stevilka ob ponovnem zvonenju ni val, tudi drugace zapisana ne`() {
        val p = ScamBurstPolicy()
        repeat(5) { assertEquals(prosto, p.onIncoming(if (it % 2 == 0) "+38670000001" else "+386 70 000 001", it * 1_000L, false)) }
    }

    @Test
    fun `stik, seznam dovoljenih in klic v sili se ne stejejo`() {
        val p = ScamBurstPolicy()
        repeat(6) { assertEquals(prosto, p.onIncoming("+3864000000$it", it * 1_000L, exempt = true)) }
        assertEquals(prosto, p.onIncoming("112", 7_000, false))
        assertEquals(prosto, p.onIncoming("", 8_000, false))
        assertEquals(prosto, p.onIncoming("+38670000001", 9_000, false))
        assertEquals(prosto, p.onIncoming("+38670000002", 9_500, false), "izvzeti niso del vala")
    }

    @Test
    fun `nepravilna stevilka takoj in sama, pravilna ne`() {
        val p = ScamBurstPolicy()
        for (s in listOf("+3860701599", "+386 70 159 9999", "+1234567")) assertEquals(listOf(s), p.onIncoming(s, 0, false))
        assertEquals(prosto, p.onIncoming("+386 70 159 999", 0, false))
        assertEquals(prosto, p.onIncoming("+3860701599", 0, exempt = true))
    }

    @Test
    fun `wangiri - kratko zvonjenje tuje neznane stevilke, slovenska, dolga, izvzeta in zavrnjena rocno ne`() {
        fun w(stevilka: String, ms: Long, exempt: Boolean = false, zavrnil: Boolean = false) = ScamBurstPolicy.isWangiri(stevilka, ms, exempt, zavrnil)
        assertTrue(w("+21600000001", 2_000))
        assertFalse(w("+38631000000", 2_000))
        assertFalse(w("+4900000010", 5_000))
        assertFalse(w("+4900000010", 2_000, exempt = true))
        assertFalse(w("+4300000010", 3_000, zavrnil = true), "klic je bil kratek, ker ga je zavrnil uporabnik")
        assertFalse(w("", 2_000))
    }
}
