package si.safeer.lina.protocol

import si.safeer.lina.protocol.AdbPairingRenewal.Decision
import si.safeer.lina.protocol.AdbPairingRenewal.Outcome
import java.security.SecureRandom
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AdbPairingRenewalTest {
    private val day = AdbPairingWatch.DAY_MS
    private val week = AdbPairingWatch.DEFAULT_ALLOWED_MS
    private val t0 = 1_800_000_000_000L

    private fun f(
        now: Long,
        on: Boolean = true,
        paired: Boolean = true,
        lost: Boolean = false,
        at: Long = t0,
        allowed: Long = week,
        wireless: Boolean = true,
        wifi: Boolean = true,
        shell: Boolean = true,
        busy: Boolean = false,
        failures: Int = 0,
        last: Long = 0L,
    ) = AdbPairingRenewal.Facts(on, paired, lost, at, allowed, wireless, wifi, shell, busy, failures, last, now)

    @Test
    fun `pri privzetih 7 dneh je naslednja obnova po 5 dneh`() {
        assertEquals(t0 + 5 * day, AdbPairingRenewal.nextAt(t0, week))
        assertEquals(t0 + 600_000L * 5 / 7, AdbPairingRenewal.nextAt(t0, 600_000L))
    }

    @Test
    fun `brez izteka ali z negativnim rokom ni obnove`() {
        assertNull(AdbPairingRenewal.nextAt(t0, 0L))
        assertNull(AdbPairingRenewal.nextAt(t0, -1L))
        assertEquals(Decision.OFF, AdbPairingRenewal.decide(f(t0 + 6 * day, allowed = 0L)))
        assertEquals(Decision.OFF, AdbPairingRenewal.decide(f(t0 + 6 * day, allowed = -1L)))
    }

    @Test
    fun `prevelik rok se ne prelije v takojsnjo obnovo`() {
        assertTrue(AdbPairingRenewal.nextAt(t0, Long.MAX_VALUE)!! > t0)
        assertEquals(Decision.WAIT, AdbPairingRenewal.decide(f(t0 + 6 * day, allowed = Long.MAX_VALUE)))
    }

    @Test
    fun `pred rokom caka, po roku obnovi`() {
        assertEquals(Decision.WAIT, AdbPairingRenewal.decide(f(t0 + 5 * day - 1)))
        assertEquals(Decision.RENEW, AdbPairingRenewal.decide(f(t0 + 5 * day)))
        // ura je ze cez rok, lupina pa tece: seznanitev ne potrebuje veljavnega kljuca, poskusi
        assertEquals(Decision.RENEW, AdbPairingRenewal.decide(f(t0 + 8 * day)))
    }

    @Test
    fun `neznana starost se obnovi takoj`() {
        assertEquals(Decision.RENEW, AdbPairingRenewal.decide(f(t0, at = 0L)))
    }

    @Test
    fun `stikalo, neseznanjena ali izgubljena seznanitev izklopi obnovo`() {
        val pozno = t0 + 6 * day
        assertEquals(Decision.OFF, AdbPairingRenewal.decide(f(pozno, on = false)))
        assertEquals(Decision.OFF, AdbPairingRenewal.decide(f(pozno, paired = false)))
        assertEquals(Decision.OFF, AdbPairingRenewal.decide(f(pozno, lost = true)))
    }

    @Test
    fun `samo na Wi-Fi z vklopljenim brezzicnim odpravljanjem napak`() {
        val pozno = t0 + 6 * day
        assertEquals(Decision.WAIT, AdbPairingRenewal.decide(f(pozno, wifi = false)))
        assertEquals(Decision.WAIT, AdbPairingRenewal.decide(f(pozno, wireless = false)))
    }

    @Test
    fun `brez lupine ni obnove`() {
        assertEquals(Decision.WAIT, AdbPairingRenewal.decide(f(t0 + 6 * day, shell = false)))
    }

    @Test
    fun `po MAX_FAILURES zaporednih neuspehih ne odpira vec`() {
        val pozno = t0 + 6 * day
        assertEquals(Decision.RENEW, AdbPairingRenewal.decide(f(pozno, failures = AdbPairingRenewal.MAX_FAILURES - 1)))
        assertEquals(Decision.OFF, AdbPairingRenewal.decide(f(pozno, failures = AdbPairingRenewal.MAX_FAILURES)))
        assertEquals(Decision.OFF, AdbPairingRenewal.decide(f(t0, at = 0L, failures = AdbPairingRenewal.MAX_FAILURES)))
    }

    @Test
    fun `lupina razume ukaza in ju ne zavrne kot skrivnost`() {
        val s = AdbPairingRenewal.newSecret(SecureRandom())
        val odpri = AdbPairingRenewal.openRequest(s)
        val zapri = """{"op":"${AdbPairingRenewal.OP_CLOSE}"}"""
        assertEquals(AdbPairingRenewal.OP_OPEN, ShellAuth.parseOp(odpri)?.get("op"))
        assertEquals(AdbPairingRenewal.OP_CLOSE, ShellAuth.parseOp(zapri)?.get("op"))
        assertFalse(ShellAuth.requestCarriesSecrets(odpri))
        assertFalse(ShellAuth.requestCarriesSecrets(zapri))
        assertTrue(odpri.toByteArray(Charsets.UTF_8).size < ShellAuth.MAX_LINE_BYTES)
        assertEquals(s, AdbPairingRenewal.parseOpen(odpri))
    }

    @Test
    fun `med klicem ali tujim seznanjanjem ne odpre`() {
        assertEquals(Decision.WAIT, AdbPairingRenewal.decide(f(t0 + 6 * day, busy = true)))
    }

    @Test
    fun `ponovni poskus je dovolj pogost za vec poskusov pred iztekom`() {
        assertTrue(AdbPairingRenewal.RETRY_MS <= 3_600_000L)
    }

    @Test
    fun `po poskusu pocaka RETRY_MS`() {
        val pozno = t0 + 6 * day
        assertEquals(Decision.WAIT, AdbPairingRenewal.decide(f(pozno, last = pozno - AdbPairingRenewal.RETRY_MS + 1)))
        assertEquals(Decision.RENEW, AdbPairingRenewal.decide(f(pozno, last = pozno - AdbPairingRenewal.RETRY_MS)))
        // ura nazaj (poskus »v prihodnosti«) ne sme za vedno ustaviti obnove
        assertEquals(Decision.RENEW, AdbPairingRenewal.decide(f(pozno, last = pozno + day)))
    }

    @Test
    fun `skrivnost je dolga, nakljucna in prestane lastno preverbo`() {
        val r = SecureRandom()
        val a = AdbPairingRenewal.newSecret(r)
        val b = AdbPairingRenewal.newSecret(r)
        assertTrue(AdbPairingRenewal.validName(a.name), a.name)
        assertTrue(AdbPairingRenewal.validPassword(a.password))
        assertEquals(AdbPairingRenewal.PASSWORD_LENGTH, a.password.length)
        assertTrue(AdbPairingRenewal.PASSWORD_LENGTH >= 20)
        assertNotEquals(a.password, b.password)
        assertNotEquals(a.name, b.name)
        assertFalse(a.toString().contains(a.password), "toString ne sme izdati gesla")
    }

    @Test
    fun `lupina zavrne tuje ime in geslo`() {
        assertFalse(AdbPairingRenewal.validName("adb-ABC123"))
        assertFalse(AdbPairingRenewal.validName("lina-abc"))
        assertFalse(AdbPairingRenewal.validName("lina-abcdefghij\""))
        assertFalse(AdbPairingRenewal.validPassword("123456"))
        assertFalse(AdbPairingRenewal.validPassword("a".repeat(AdbPairingRenewal.PASSWORD_LENGTH - 1) + "\""))
    }

    @Test
    fun `zahteva za odprtje se razcleni samo z veljavnimi polji`() {
        val s = AdbPairingRenewal.newSecret(SecureRandom())
        val raw = AdbPairingRenewal.openRequest(s)
        assertEquals(s, AdbPairingRenewal.parseOpen(raw))
        assertNull(AdbPairingRenewal.parseOpen("""{"op":"pair-open","ime":"x","geslo":"${s.password}"}"""))
        assertNull(AdbPairingRenewal.parseOpen("""{"op":"pair-open","ime":"${s.name}"}"""))
        assertNull(AdbPairingRenewal.parseOpen("""{"op":"ping","ime":"${s.name}","geslo":"${s.password}"}"""))
    }

    private class Lazni(
        val odpre: Boolean = true,
        val vrata: Int? = 41234,
        val seznani: Boolean = true,
        val napakaPriIskanju: Boolean = false,
    ) : AdbPairingRenewal.Steps {
        val dnevnik = mutableListOf<String>()
        override fun open(secret: AdbPairingRenewal.Secret): Boolean { dnevnik += "open"; return odpre }
        override fun findPort(secret: AdbPairingRenewal.Secret, timeoutMs: Long): Int? {
            dnevnik += "find"
            if (napakaPriIskanju) throw IllegalStateException("nsd")
            return vrata
        }
        override fun pair(port: Int, secret: AdbPairingRenewal.Secret): Boolean { dnevnik += "pair:$port"; return seznani }
        override fun close() { dnevnik += "close" }
    }

    private val s = AdbPairingRenewal.newSecret(SecureRandom())

    @Test
    fun `uspesna obnova zapre seznanjanje`() {
        val k = Lazni()
        assertEquals(Outcome.RENEWED, AdbPairingRenewal.run(k, s))
        assertEquals(listOf("open", "find", "pair:41234", "close"), k.dnevnik)
    }

    @Test
    fun `vsak neuspeh zapre seznanjanje`() {
        Lazni(odpre = false).let { assertEquals(Outcome.OPEN_FAILED, AdbPairingRenewal.run(it, s)); assertEquals("close", it.dnevnik.last()) }
        Lazni(vrata = null).let { assertEquals(Outcome.NOT_FOUND, AdbPairingRenewal.run(it, s)); assertEquals(listOf("open", "find", "close"), it.dnevnik) }
        Lazni(seznani = false).let { assertEquals(Outcome.PAIR_FAILED, AdbPairingRenewal.run(it, s)); assertEquals("close", it.dnevnik.last()) }
        Lazni(napakaPriIskanju = true).let {
            assertFailsWith<IllegalStateException> { AdbPairingRenewal.run(it, s) }
            assertEquals("close", it.dnevnik.last())
        }
    }

    @Test
    fun `neveljavna vrata se ne uporabijo`() {
        for (p in listOf(0, -1, 65_536)) {
            val k = Lazni(vrata = p)
            assertEquals(Outcome.NOT_FOUND, AdbPairingRenewal.run(k, s))
            assertFalse(k.dnevnik.any { it.startsWith("pair") })
        }
    }

    @Test
    fun `okno v lupini se odpre enkrat in ga cuvaj zapre`() {
        var now = 1_000L
        val w = AdbPairingRenewal.Window { now }
        assertTrue(w.tryOpen())
        assertFalse(w.tryOpen(), "drugo odprtje bi pustilo prvo nit seznanjanja brez preklica")
        assertFalse(w.overdue())
        now += AdbPairingRenewal.WINDOW_MS - 1
        assertFalse(w.overdue())
        now += 1
        assertTrue(w.overdue())
        // tudi pretecenega okna ni mogoce znova odpreti, dokler ga cuvaj ne zapre
        assertFalse(w.tryOpen())
        w.close()
        assertFalse(w.overdue())
        assertFalse(w.isOpen())
        assertTrue(w.tryOpen())
        assertTrue(w.isOpen())
    }

    @Test
    fun `ura nazaj ne pusti okna odprtega za vedno`() {
        var now = 1_000_000L
        val w = AdbPairingRenewal.Window { now }
        assertTrue(w.tryOpen())
        now -= 60_000L
        assertTrue(w.overdue())
    }

    @Test
    fun `okno je kratko`() {
        assertTrue(AdbPairingRenewal.WINDOW_MS <= 30_000L)
        assertTrue(AdbPairingRenewal.DISCOVER_MS < AdbPairingRenewal.WINDOW_MS)
    }
}
