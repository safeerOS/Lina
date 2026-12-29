package si.safeer.lina.protocol

import okhttp3.Request
import okhttp3.WebSocket
import okio.ByteString
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * NALOGA-98a: zvok proti strezniku ob zagati omrezja. Lazna vticnica ima vrsto, ki jo preizkus prazni rocno
 * (kot OkHttp: queueSize() v bajtih, send() doda v vrsto).
 */
class Naloga98aUplinkPacerTest {
    private class LaznaVticnica(var sprejme: Boolean = true) : WebSocket {
        val vrsta = ArrayDeque<ByteString>()
        override fun queueSize(): Long = vrsta.sumOf { it.size.toLong() }
        override fun send(bytes: ByteString): Boolean {
            if (!sprejme) return false
            vrsta.addLast(bytes)
            return true
        }
        override fun send(text: String): Boolean = error("besedila ne posiljamo")
        override fun request(): Request = error("ni v uporabi")
        override fun close(code: Int, reason: String?): Boolean = true
        override fun cancel() {}
        /** Omrezje odda vse, kar je v vrsti. */
        fun izprazni(): List<Int> = vrsta.map { it[0].toInt() }.also { vrsta.clear() }
    }

    private fun okvir(oznaka: Int) = ByteArray(MediaStream.FRAME_BYTES).also { it[0] = oznaka.toByte() }

    @Test
    fun `ob zagati vrsta vticnice ne raste cez mejo`() {
        val v = LaznaVticnica()
        val p = UplinkPacer()
        repeat(500) { p.offer(v, okvir(it), it * 20L) }
        // Brez popravka bi bilo v vrsti OkHttp 500 okvirjev (10 s zamika).
        assertTrue(v.queueSize() <= UplinkPacer.MAX_SOCKET_BYTES, "v vrsti ${v.queueSize()} B")
        assertEquals(500L - 10 - UplinkPacer.MAX_PENDING_FRAMES, p.dropped)
    }

    @Test
    fun `zavrze najstarejse, ob sprostitvi odidejo najnovejsi`() {
        val v = LaznaVticnica()
        val p = UplinkPacer(stallMs = Long.MAX_VALUE)
        repeat(40) { p.offer(v, okvir(it), 0) }
        assertEquals((0 until 10).toList(), v.izprazni()) // prvih 10 je ze v vrsti OkHttp
        p.offer(v, okvir(40), 0)
        // Cakalo je 30..39 (10..29 zavrzenih kot najstarejsi), 30 je padel ob prihodu 40.
        assertEquals((31..40).toList(), v.izprazni())
        assertEquals(21L, p.dropped)
    }

    @Test
    fun `brez zagate gre vsak okvir takoj in nic ni zavrzeno`() {
        val v = LaznaVticnica()
        val p = UplinkPacer()
        repeat(100) {
            assertEquals(UplinkPacer.Outcome.OK, p.offer(v, okvir(it), it * 20L))
            assertEquals(listOf(it), v.izprazni())
        }
        assertEquals(0L, p.dropped)
        assertNull(p.logDue(10_000))
    }

    @Test
    fun `trajna zagata je STALL_MS brez napredka`() {
        val v = LaznaVticnica()
        val p = UplinkPacer()
        repeat(10) { p.offer(v, okvir(it), 0) } // zadnji napredek ob 0, vrsta vticnice polna
        assertEquals(UplinkPacer.Outcome.OK, p.offer(v, okvir(10), 5_000)) // kratek izpad (predaja omrezja) ni zagata
        assertEquals(UplinkPacer.Outcome.OK, p.offer(v, okvir(11), UplinkPacer.STALL_MS - 1))
        assertEquals(UplinkPacer.Outcome.STALLED, p.offer(v, okvir(12), UplinkPacer.STALL_MS))
    }

    @Test
    fun `prvi okvir ob polni vrsti zacne steti, zagata sele po STALL_MS`() {
        val v = LaznaVticnica()
        repeat(10) { v.send(ByteString.of(*okvir(0))) } // vrsta polna ze ob prvem okviru
        val p = UplinkPacer()
        assertEquals(UplinkPacer.Outcome.OK, p.offer(v, okvir(1), 5_000))
        assertEquals(UplinkPacer.Outcome.OK, p.offer(v, okvir(2), 5_000 + UplinkPacer.STALL_MS - 1))
        assertEquals(UplinkPacer.Outcome.STALLED, p.offer(v, okvir(3), 5_000 + UplinkPacer.STALL_MS))
    }

    @Test
    fun `pocasna a ziva povezava ni zagata, zavrze pa najstarejse`() {
        val v = LaznaVticnica()
        val p = UplinkPacer()
        var t = 0L
        val okvirjev = (3 * UplinkPacer.STALL_MS / 20).toInt() // 3x meja zagate: omrezje odda samo vsak drugi okvir
        repeat(okvirjev) { i ->
            if (i % 2 == 0 && v.vrsta.isNotEmpty()) v.vrsta.removeFirst()
            assertEquals(UplinkPacer.Outcome.OK, p.offer(v, okvir(i), t), "ob $t ms")
            t += 20
        }
        assertTrue(p.dropped > 0)
        assertTrue(v.queueSize() <= UplinkPacer.MAX_SOCKET_BYTES)
    }

    @Test
    fun `med rokovanjem se zagata ne meri, po odprtju gredo najnovejsi okvirji`() {
        val v = LaznaVticnica()
        val p = UplinkPacer()
        for (i in 0 until 250) assertEquals(UplinkPacer.Outcome.OK, p.offer(v, okvir(i), i * 20L, opened = false))
        assertEquals(0L, v.queueSize())
        p.offer(v, okvir(250), 5_020, opened = true)
        assertEquals((241..250).map { it.toByte().toInt() }, v.izprazni())
        // Po odprtju se zagata meri od prvega napredka, ne od zacetka rokovanja.
        assertEquals(UplinkPacer.Outcome.OK, p.offer(v, okvir(251), 5_040))
    }

    @Test
    fun `zaprta vticnica OkHttp takoj zahteva obnovo`() {
        val p = UplinkPacer()
        assertEquals(UplinkPacer.Outcome.STALLED, p.offer(LaznaVticnica(sprejme = false), okvir(1), 0))
    }

    @Test
    fun `brez vticnice nic ne caka za kasneje`() {
        val p = UplinkPacer(stallMs = Long.MAX_VALUE)
        val polna = LaznaVticnica()
        repeat(15) { p.offer(polna, okvir(it), 0) } // 10 v vrsti, 5 caka
        repeat(5) { p.offer(null, okvir(100 + it), 0) } // obnova ali pred open: zvok se ne hrani
        val nova = LaznaVticnica()
        p.offer(nova, okvir(200), 0)
        assertEquals(listOf(200 - 256), nova.izprazni())
    }

    @Test
    fun `po reset nova povezava ne dobi okvirjev stare`() {
        val p = UplinkPacer(stallMs = Long.MAX_VALUE)
        repeat(15) { p.offer(LaznaVticnica().also { v -> repeat(10) { v.send(ByteString.of(*okvir(0))) } }, okvir(it), 0) }
        p.reset()
        val nova = LaznaVticnica()
        p.offer(nova, okvir(7), 0)
        assertEquals(listOf(7), nova.izprazni())
    }

    @Test
    fun `menjava vticnice brez vmesnega null zavrze okvirje stare`() {
        val p = UplinkPacer(stallMs = Long.MAX_VALUE)
        val stara = LaznaVticnica().also { v -> repeat(10) { v.send(ByteString.of(*okvir(0))) } }
        repeat(5) { p.offer(stara, okvir(50 + it), 0) } // 5 caka na staro
        val nova = LaznaVticnica()
        p.offer(nova, okvir(9), 20)
        assertEquals(listOf(9), nova.izprazni())
    }

    @Test
    fun `meja trajne zagate je daljsa od kratkega izpada omrezja`() {
        assertTrue(UplinkPacer.STALL_MS >= 10_000L)
    }

    @Test
    fun `dnevnik zavrzenih najvec enkrat na pet sekund`() {
        val v = LaznaVticnica()
        val p = UplinkPacer(stallMs = Long.MAX_VALUE)
        repeat(25) { p.offer(v, okvir(it), 0) }
        assertEquals(5L, p.logDue(0))
        repeat(3) { p.offer(v, okvir(it), 0) }
        assertNull(p.logDue(UplinkPacer.LOG_EVERY_MS - 1))
        assertEquals(3L, p.logDue(UplinkPacer.LOG_EVERY_MS))
        assertNull(p.logDue(UplinkPacer.LOG_EVERY_MS * 3)) // ni novih
    }

    @Test
    fun `CallAudioEngine posilja zajem samo skozi UplinkPacer`() {
        val koda = java.io.File("../app/src/main/kotlin/si/safeer/lina/audio/CallAudioEngine.kt").readText()
        // brez vrste gre samo besedilo (prepis klicatelja, 28. 12. 2026), nikoli zvok
        assertEquals(listOf("private fun posljiBesedilo(besedilo: String) { openedSocket?.send(besedilo) }"), koda.lines().filter { ".send(" in it }.map { it.trim() })
        assertTrue(koda.contains("uplinkPacer.offer(current, bytes, now, opened = current != null && openedSocket === current)"))
        assertTrue(Regex("""override fun onOpen\(webSocket: WebSocket, response: Response\) \{\s*openedSocket = webSocket""").containsMatchIn(koda))
        // Ob koncu klica (running=false) zaprta vticnica ni zagata.
        assertTrue(koda.contains("outcome == UplinkPacer.Outcome.STALLED && current != null && running"))
        assertTrue(Regex("""val okvir = frame\.copyOf\(read\)\s*sendUplink\(okvir\)""").containsMatchIn(koda), "okvir zajema se ponovno uporablja: kopija je obvezna")
        // Trajna zagata gre po obstojeci poti napake (stevec AudioWatchdog), nato prekine staro vticnico.
        val zagata = koda.substringAfter("UplinkPacer.Outcome.STALLED").substringBefore("private val tisina")
        assertTrue(zagata.indexOf("onSocketFault(current)") in 0 until zagata.indexOf("current.cancel()"), zagata)
    }
}
