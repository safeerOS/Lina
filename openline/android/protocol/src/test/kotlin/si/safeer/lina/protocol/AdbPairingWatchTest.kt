package si.safeer.lina.protocol

import si.safeer.lina.protocol.AdbPairingWatch.Verdict
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AdbPairingWatchTest {
    private val day = AdbPairingWatch.DAY_MS
    private val week = AdbPairingWatch.DEFAULT_ALLOWED_MS
    private val t0 = 1_800_000_000_000L

    private fun f(
        now: Long,
        on: Boolean = true,
        paired: Boolean = true,
        at: Long = t0,
        allowed: Long = week,
        wireless: Boolean = true,
        wifi: Boolean = true,
    ) = AdbPairingWatch.Facts(on, paired, at, allowed, wireless, now, wifi)

    @Test
    fun `nastavitev brez vrednosti je 7 dni kot v AOSP`() {
        assertEquals(week, AdbPairingWatch.allowedMs(null))
        assertEquals(week, AdbPairingWatch.allowedMs("ni stevilo"))
        assertEquals(600_000L, AdbPairingWatch.allowedMs(" 600000 "))
        assertEquals(0L, AdbPairingWatch.allowedMs("0"))
    }

    @Test
    fun `stikalo izklopljeno ali ni seznanjeno - tiho`() {
        assertEquals(Verdict.QUIET, AdbPairingWatch.verdict(f(t0 + 8 * day, on = false)))
        assertEquals(Verdict.QUIET, AdbPairingWatch.verdict(f(t0 + 8 * day, paired = false)))
    }

    @Test
    fun `razpored - opomnik dan pred iztekom, izguba ob izteku`() {
        assertEquals(Verdict.QUIET, AdbPairingWatch.verdict(f(t0 + 5 * day)))
        assertEquals(Verdict.QUIET, AdbPairingWatch.verdict(f(t0 + 6 * day - 1)))
        assertEquals(Verdict.EXPIRES_SOON, AdbPairingWatch.verdict(f(t0 + 6 * day)))
        assertEquals(Verdict.EXPIRES_SOON, AdbPairingWatch.verdict(f(t0 + week - 1)))
        // isKeyAuthorized: now < zadnja + dovoljeno; ob meji kljuc ne velja vec
        assertEquals(Verdict.EXPIRED, AdbPairingWatch.verdict(f(t0 + week)))
    }

    @Test
    fun `brez Wi-Fi ni opozorila o izklopu - Android ga izklopi sam`() {
        assertEquals(Verdict.QUIET, AdbPairingWatch.verdict(f(t0 + day, wireless = false, wifi = false)))
        // iztek velja tudi brez Wi-Fi: rok tece neodvisno od omrezja
        assertEquals(Verdict.EXPIRES_SOON, AdbPairingWatch.verdict(f(t0 + 6 * day, wireless = false, wifi = false)))
    }

    @Test
    fun `neznana starost ne skrije izklopa za vedno`() {
        assertEquals(Verdict.WIRELESS_OFF, AdbPairingWatch.verdict(f(t0, at = 0, wireless = false)))
        assertEquals(Verdict.QUIET, AdbPairingWatch.verdict(f(t0, at = 0, wireless = false, wifi = false)))
    }

    @Test
    fun `naloga tece na 12 h - opomnik ne zgresi okna`() {
        assertTrue(AdbPairingWatch.PERIOD_MS < AdbPairingWatch.WARN_BEFORE_MS)
    }

    @Test
    fun `0 pomeni brez izteka - ostane le preverba brezzicnega`() {
        assertEquals(Verdict.QUIET, AdbPairingWatch.verdict(f(t0 + 400 * day, allowed = 0)))
        assertEquals(Verdict.WIRELESS_OFF, AdbPairingWatch.verdict(f(t0 + 400 * day, allowed = 0, wireless = false)))
        assertEquals(Verdict.QUIET, AdbPairingWatch.verdict(f(t0, at = 0, allowed = 0)))
    }

    @Test
    fun `kratka preizkusna vrednost - 10 min`() {
        val ten = 600_000L
        assertEquals(Verdict.EXPIRES_SOON, AdbPairingWatch.verdict(f(t0 + 1, allowed = ten)))
        assertEquals(Verdict.EXPIRED, AdbPairingWatch.verdict(f(t0 + ten, allowed = ten)))
    }

    @Test
    fun `negativna vrednost - kljuc takoj potece kot v filterOutOldKeys`() {
        assertEquals(Verdict.EXPIRED, AdbPairingWatch.verdict(f(t0, allowed = -1)))
    }

    @Test
    fun `seznanitev pred to razlicico - neznana starost`() {
        assertEquals(Verdict.UNKNOWN_AGE, AdbPairingWatch.verdict(f(t0, at = 0)))
    }

    @Test
    fun `izklopljeno brezzicno odpravljanje - obvestilo`() {
        assertEquals(Verdict.WIRELESS_OFF, AdbPairingWatch.verdict(f(t0 + day, wireless = false)))
        // iztek je pomembnejsi od izklopa: brez nove seznanitve vklop ne pomaga
        assertEquals(Verdict.EXPIRED, AdbPairingWatch.verdict(f(t0 + week, wireless = false)))
    }

    @Test
    fun `zaznava - isto stanje iste seznanitve obvesti enkrat`() {
        val k = AdbPairingWatch.noticeKey(Verdict.WIRELESS_OFF, t0)
        assertTrue(AdbPairingWatch.shouldNotify(Verdict.WIRELESS_OFF, t0, null))
        assertFalse(AdbPairingWatch.shouldNotify(Verdict.WIRELESS_OFF, t0, k))
        assertTrue(AdbPairingWatch.shouldNotify(Verdict.EXPIRES_SOON, t0, k))
        assertTrue(AdbPairingWatch.shouldNotify(Verdict.WIRELESS_OFF, t0 + 1, k))
        assertFalse(AdbPairingWatch.shouldNotify(Verdict.QUIET, t0, k))
        assertNull(AdbPairingWatch.noticeKey(Verdict.QUIET, t0))
    }

    @Test
    fun `zaznava ob zagonu - izguba prej seznanjene Line ni tiha`() {
        assertTrue(AdbPairingWatch.notifyOnPairingRequired(wasPaired = true, pairedAtMs = t0, nowMs = t0 + day))
        assertTrue(AdbPairingWatch.notifyOnPairingRequired(wasPaired = true, pairedAtMs = 0, nowMs = t0))
        assertFalse(AdbPairingWatch.notifyOnPairingRequired(wasPaired = false, pairedAtMs = t0, nowMs = t0 + day))
    }

    @Test
    fun `tik po seznanitvi ni obvestila o odstranitvi`() {
        val g = AdbPairingWatch.PAIRING_GRACE_MS
        assertFalse(AdbPairingWatch.notifyOnPairingRequired(true, t0, t0))
        assertFalse(AdbPairingWatch.notifyOnPairingRequired(true, t0, t0 + g - 1))
        assertTrue(AdbPairingWatch.notifyOnPairingRequired(true, t0, t0 + g))
        // ura nazaj (pairedAt v prihodnosti) ne utisa izgube
        assertTrue(AdbPairingWatch.notifyOnPairingRequired(true, t0, t0 - 1))
    }

    @Test
    fun `tuja aplikacija brez zetona ne sprozi seznanitve`() {
        val z = "4f2c-zeton"
        assertFalse(AdbPairingWatch.acceptsNoticeIntent(null, z))
        assertFalse(AdbPairingWatch.acceptsNoticeIntent("", z))
        assertFalse(AdbPairingWatch.acceptsNoticeIntent("ugibano", z))
        assertFalse(AdbPairingWatch.acceptsNoticeIntent("", ""))
        assertTrue(AdbPairingWatch.acceptsNoticeIntent(z, z))
        val prej = SecretCompare.compares.get()
        AdbPairingWatch.acceptsNoticeIntent("ugibano", z)
        assertTrue(SecretCompare.compares.get() > prej, "primerjava zetona mora iti skozi SecretCompare")
    }

    @Test
    fun `stavek ob seznanitvi - dnevi iz nastavitve`() {
        assertEquals(7L, AdbPairingWatch.daysForNote(week))
        assertEquals(1L, AdbPairingWatch.daysForNote(day))
        assertNull(AdbPairingWatch.daysForNote(600_000L))
        assertNull(AdbPairingWatch.daysForNote(0L))
    }
}
