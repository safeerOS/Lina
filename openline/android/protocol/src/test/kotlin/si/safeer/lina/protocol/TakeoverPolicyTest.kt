package si.safeer.lina.protocol

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class TakeoverPolicyTest {
    private val list = listOf("+99955501999")

    @Test
    fun `neodgovorjen dohodni klic po casu in na seznamu se prevzame`() {
        val verdict = TakeoverPolicy.evaluate(
            facts(ringingForMs = 20_000, allowlist = list),
        )
        assertEquals(TakeoverVerdict.TAKE, verdict)
    }

    @Test
    fun `pred potekom casa se se caka`() {
        val verdict = TakeoverPolicy.evaluate(
            facts(ringingForMs = 19_999, allowlist = list),
        )
        assertEquals(TakeoverVerdict.WAIT, verdict)
    }

    @Test
    fun `odhodni klic se ne prevzame`() {
        val verdict = TakeoverPolicy.evaluate(
            facts(direction = TakeoverDirection.OUTGOING, phase = TakeoverPhase.OTHER, allowlist = list),
        )
        assertEquals(TakeoverVerdict.REFUSE, verdict)
    }

    @Test
    fun `rocno sprejet klic se ne prevzame`() {
        val verdict = TakeoverPolicy.evaluate(
            facts(manuallyAnswered = true, phase = TakeoverPhase.ACTIVE, ringingForMs = 30_000, allowlist = list),
        )
        assertEquals(TakeoverVerdict.REFUSE, verdict)
    }

    @Test
    fun `stevilka ni na seznamu`() {
        val verdict = TakeoverPolicy.evaluate(
            facts(number = "+99955501000", ringingForMs = 30_000, allowlist = list),
        )
        assertEquals(TakeoverVerdict.REFUSE, verdict)
    }

    @Test
    fun `prazen seznam ne dovoli nobene`() {
        val verdict = TakeoverPolicy.evaluate(
            facts(ringingForMs = 30_000, allowlist = emptyList()),
        )
        assertEquals(TakeoverVerdict.REFUSE, verdict)
        assertFalse(TakeoverPolicy.onAllowlist("+99955501999", emptyList()))
    }

    @Test
    fun `klic v sili 112 se ne prevzame tudi ce je na seznamu`() {
        val verdict = TakeoverPolicy.evaluate(
            facts(number = "112", ringingForMs = 30_000, allowlist = listOf("112", "+99955501999")),
        )
        assertEquals(TakeoverVerdict.REFUSE, verdict)
        assertTrue(TakeoverPolicy.isEmergency("112"))
        assertFalse(TakeoverPolicy.isEmergency("+911111111111"))
    }

    @Test
    fun `lokalni in mednarodni zapis se ujemata`() {
        assertTrue(TakeoverPolicy.onAllowlist("055501999", listOf("+99955501999")))
    }

    @Test
    fun `cakajoci klic ne da uporabnikovega na cakanje`() {
        val verdict = TakeoverPolicy.evaluate(
            facts(ringingForMs = 30_000, allowlist = list, userCallActive = true),
        )
        assertEquals(TakeoverVerdict.REFUSE, verdict)
        val swap = CallCommandPolicy.displacesUserCall(
            CommandAction.ANSWER,
            targetIsUserCall = false,
            userOwnsOtherActiveCall = true,
        )
        assertFalse(swap.allowed)
        assertEquals("would_hold_user_call", swap.reason)
        assertTrue(
            CallCommandPolicy.isUserControlled(
                ownedByLina = false,
                manuallyAnswered = true,
                outgoing = false,
                phase = TakeoverPhase.ACTIVE,
                announced = false,
            ),
        )
        assertTrue(
            CallCommandPolicy.isUserControlled(
                ownedByLina = false,
                manuallyAnswered = false,
                outgoing = true,
                phase = TakeoverPhase.ACTIVE,
                announced = false,
            ),
        )
        assertFalse(
            CallCommandPolicy.isUserControlled(
                ownedByLina = true,
                manuallyAnswered = false,
                outgoing = false,
                phase = TakeoverPhase.ACTIVE,
                announced = true,
            ),
        )
        assertFalse(
            CallCommandPolicy.isUserControlled(
                ownedByLina = false,
                manuallyAnswered = false,
                outgoing = false,
                phase = TakeoverPhase.RINGING,
                announced = true,
            ),
        )
    }

    @Test
    fun `dovoljenje za prevzem po poti prevzema in svezem pingu`() {
        assertEquals(TakeoverVerdict.TAKE, TakeoverPolicy.allowTake(TakeoverVerdict.TAKE, freshPingOk = true, pot = PotPrevzema.RACUNALNIK))
        assertEquals(TakeoverVerdict.TAKE, TakeoverPolicy.allowTake(TakeoverVerdict.TAKE, freshPingOk = true, pot = PotPrevzema.SAMOSTOJNO))
        assertEquals(TakeoverVerdict.REFUSE, TakeoverPolicy.allowTake(TakeoverVerdict.TAKE, freshPingOk = true, pot = PotPrevzema.NI))
        assertEquals(TakeoverVerdict.REFUSE, TakeoverPolicy.allowTake(TakeoverVerdict.TAKE, freshPingOk = false, pot = PotPrevzema.SAMOSTOJNO))
        assertEquals(TakeoverVerdict.WAIT, TakeoverPolicy.allowTake(TakeoverVerdict.WAIT, freshPingOk = true, pot = PotPrevzema.SAMOSTOJNO))
    }

    @Test
    fun `onRingTimeout z lazno potjo SAMOSTOJNO prevzame po 25 s`() {
        // Tabela potPrevzema x verdict x sveza lupina za samostojno pot (25 s = privzeto)
        val f = facts(ringingForMs = 25_000, allowlist = list)
        val eval = TakeoverPolicy.evaluate(f)
        assertEquals(TakeoverVerdict.TAKE, eval)
        val koncni = TakeoverPolicy.allowTake(eval, freshPingOk = true, pot = PotPrevzema.SAMOSTOJNO)
        assertEquals(TakeoverVerdict.TAKE, koncni)
        
        // Ob rocno dvignjenem klicu NE
        val rocno = TakeoverPolicy.evaluate(facts(ringingForMs = 25_000, manuallyAnswered = true, phase = TakeoverPhase.ACTIVE))
        assertEquals(TakeoverVerdict.REFUSE, rocno)
        
        // Nujna stevilka NE
        val nujna = TakeoverPolicy.evaluate(facts(ringingForMs = 25_000, number = "112"))
        assertEquals(TakeoverVerdict.REFUSE, nujna)
    }

    @Test
    fun `po klicu v sili 24 ur ni zavrnjen noben klic in ni prevzeta neznana stevilka, znana pa samo 5 minut`() {
        val klic = 1_800_000_000_000L
        val minuta = 60_000L
        val ura = 60 * minuta
        for (d in listOf(0L, 8 * 60_000L, 24 * ura - 1, -2 * 60_000L)) assertEquals(true, TakeoverPolicy.mayBeEmergencyCallback(klic, klic + d), "$d ms")
        for (d in listOf(24 * ura, -24 * ura)) assertEquals(false, TakeoverPolicy.mayBeEmergencyCallback(klic, klic + d), "$d ms")
        assertEquals(false, TakeoverPolicy.mayBeEmergencyCallback(null, klic))
        fun caka(d: Long, znana: Boolean) = TakeoverPolicy.inEmergencyCooldown(klic, klic + d) { znana }
        for (d in listOf(0L, 5 * minuta - 1, -2 * minuta)) assertEquals(true to true, caka(d, znana = false) to caka(d, znana = true), "$d ms")
        for (d in listOf(5 * minuta, 6 * minuta, 23 * ura, 24 * ura - 1, -6 * minuta)) assertEquals(true to false, caka(d, znana = false) to caka(d, znana = true), "$d ms")
        for (d in listOf(24 * ura, -24 * ura)) assertEquals(false, caka(d, znana = false), "$d ms")
        assertEquals(false, TakeoverPolicy.inEmergencyCooldown(null, klic) { error("imenik se zunaj okna ne bere") })
    }

    /**
     * Pregled 22. 12. 2026: zasedenega znaka po klicu v sili 24 ur ni, prevzem znane stevilke pa je ustavljen samo 5 minut. Brez tega Lina med
     * svojim pogovorom dvigne drugi klic in prvi klicatelj ostane na cakanju.
     */
    @Test
    fun `8 minut po klicu v sili drugi klic zvoni do izteka, Lina ga med svojim klicem ne dvigne`() {
        val vSili = 1_800_000_000_000L
        val zdaj = vSili + 8 * 60_000L
        val drugi = LineCall("B", ownedByLina = false, androidState = TelecomPhase.STATE_RINGING)
        fun poIzteku(prvi: LineCall): TakeoverVerdict {
            val linija = listOf(prvi, drugi)
            assertFalse(SecondCallPolicy.rejectAsBusy(drugi, true, TakeoverPolicy.mayBeEmergencyCallback(vSili, zdaj), linija), "24 ur ni zavrnjen noben klic")
            return TakeoverPolicy.evaluate(
                facts(ringingForMs = 20_000, userCallActive = CallLineFacts.otherLive(linija, "B"))
                    .copy(emergencyCooldown = TakeoverPolicy.inEmergencyCooldown(vSili, zdaj) { true }),
            )
        }
        for (stanje in listOf(TelecomPhase.STATE_ACTIVE, TelecomPhase.STATE_AUDIO_PROCESSING, TelecomPhase.STATE_HOLDING)) {
            assertEquals(TakeoverVerdict.REFUSE, poIzteku(LineCall("A", ownedByLina = true, androidState = stanje)), "$stanje")
        }
        assertEquals(TakeoverVerdict.TAKE, poIzteku(LineCall("A", ownedByLina = true, androidState = TelecomPhase.STATE_DISCONNECTED)), "prvi klic je koncan")
    }

    private fun facts(
        direction: TakeoverDirection = TakeoverDirection.INCOMING,
        phase: TakeoverPhase = TakeoverPhase.RINGING,
        manuallyAnswered: Boolean = false,
        ringingForMs: Long = 0,
        number: String = "+99955501999",
        allowlist: Collection<String> = list,
        userCallActive: Boolean = false,
    ) = TakeoverFacts(
        direction = direction,
        phase = phase,
        manuallyAnswered = manuallyAnswered,
        ringingForMs = ringingForMs,
        ringTimeoutMs = 20_000,
        number = number,
        allowlist = allowlist,
        userCallActive = userCallActive,
        lineAllowed = true,
    )
}
