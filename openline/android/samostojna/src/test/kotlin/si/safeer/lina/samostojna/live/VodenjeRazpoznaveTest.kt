package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.IOException
import java.io.OutputStream
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Razpoznava govora v zvocni lupini (lastnik 28. 12. 2026: Lina se oglasi z vsakim delujocim ponudnikom); Android je tu lazen. */
class VodenjeRazpoznaveTest {
    private class LaznaSeja(val dogodki: VodenjeRazpoznave.Dogodki) : VodenjeRazpoznave.Seja {
        val prejeto = CopyOnWriteArrayList<Byte>()
        @Volatile var zaprta = false
        override val zvok = object : OutputStream() {
            override fun write(b: Int) = error("samo celi okvirji")
            override fun write(b: ByteArray) { if (zaprta) throw IOException("cev je zaprta"); prejeto += b[0] }
        }
        override fun zapri() { zaprta = true }
    }

    /** Ena nit kot glavna nit lupine; cas zamud je skrajsan 10-krat. */
    private inner class LazniMotor(val manjkajo: Boolean = false, val obOdprtju: (LaznaSeja) -> Unit = { it.dogodki.pripravljena() }) : VodenjeRazpoznave.Motor {
        val nit = Executors.newSingleThreadScheduledExecutor().also { niti += it }
        val seje = CopyOnWriteArrayList<LaznaSeja>()
        val zamude = CopyOnWriteArrayList<Long>()
        /** Opravila, ki pridejo na vrsto sele po minutah: sprozi jih preizkus. */
        val poMinutah = CopyOnWriteArrayList<() -> Unit>()
        override fun manjka() = manjkajo
        override fun odpri(dogodki: VodenjeRazpoznave.Dogodki) = LaznaSeja(dogodki).also { s -> seje += s; nit.execute { obOdprtju(s) } }
        override fun kasneje(ms: Long, opravilo: () -> Unit) { zamude += ms; if (ms >= 60_000) poMinutah += opravilo else nit.schedule(opravilo, ms / 10, TimeUnit.MILLISECONDS) }
        /** Dogodek Googlove storitve pride na niti lupine. */
        fun dogodek(i: Int, d: VodenjeRazpoznave.Dogodki.() -> Unit) = nit.submit { seje[i].dogodki.d() }.get()
    }

    private val niti = CopyOnWriteArrayList<java.util.concurrent.ExecutorService>()
    private val poslano = CopyOnWriteArrayList<String>()
    @Volatile private var ura = 0L

    @AfterEach fun pospravi() = niti.forEach { it.shutdownNow() }

    private fun vodenje(m: LazniMotor) = VodenjeRazpoznave(m, { s ->
        val p = checkNotNull(GovorLupine.preberi(s)) { s }
        poslano += p.stanje.name + (if (p.besedilo.isEmpty()) "" else " " + p.besedilo) + (if (p.koncno) "." else "")
    }, { ura })

    private fun pocakaj(kaj: String, pogoj: () -> Boolean) {
        val konec = System.nanoTime() + 5_000_000_000
        while (!pogoj()) { assertTrue(System.nanoTime() < konec, "$kaj: $poslano"); Thread.sleep(5) }
    }

    private fun okvir(n: Int) = ByteArray(640) { n.toByte() }

    @Test
    fun `besede klicatelja pred vklopom razpoznave se ne izgubijo, starejse od petih sekund pa ne pridejo`() {
        val m = LazniMotor(); val v = vodenje(m)
        for (n in 1..300) v.zvok(okvir(n % 100))
        v.vklopi()
        pocakaj("zvok pride v sejo") { m.seje.size == 1 && m.seje[0].prejeto.size == 250 }
        assertEquals((51..300).map { (it % 100).toByte() }, m.seje[0].prejeto.toList())
        v.zvok(okvir(7))
        pocakaj("nadaljevanje tece sproti") { m.seje[0].prejeto.last() == 7.toByte() && m.seje[0].prejeto.size == 251 }
    }

    @Test
    fun `prepis gre v aplikacijo, po izklopu pa nic vec`() {
        val m = LazniMotor(); val v = vodenje(m)
        v.vklopi()
        pocakaj("pripravljena") { poslano == listOf("PRIPRAVLJENA") }
        m.dogodek(0) { besedilo("dober dan", false) }
        m.dogodek(0) { besedilo("dober dan novak", true) }
        assertEquals(listOf("PRIPRAVLJENA", "BESEDILO dober dan", "BESEDILO dober dan novak."), poslano.toList())
        v.izklopi()
        pocakaj("seja zaprta") { m.seje[0].zaprta }
        m.dogodek(0) { besedilo("se nekaj", true); konec("napaka 2") }
        Thread.sleep(80)
        assertEquals(3, poslano.size, "$poslano"); assertEquals(1, m.seje.size)
    }

    @Test
    fun `po napaki se razpoznava sama zazene znova, slisane besede pa ostanejo koncne`() {
        val m = LazniMotor(); val v = vodenje(m)
        v.vklopi()
        pocakaj("prva seja") { poslano.size == 1 }
        m.dogodek(0) { besedilo("rad bi", false); konec("napaka 2") }
        pocakaj("druga seja") { poslano.size == 4 }
        assertEquals(listOf("PRIPRAVLJENA", "BESEDILO rad bi", "BESEDILO.", "PRIPRAVLJENA"), poslano.toList())
        assertTrue(m.seje[0].zaprta); assertFalse(m.seje[1].zaprta)
        assertTrue(300L in m.zamude, "takojsnji zagon razpoznava zavrne: ${m.zamude}")
        v.zvok(okvir(9))
        pocakaj("zvok gre v novo sejo") { m.seje[1].prejeto.lastOrNull() == 9.toByte() }
        // zapoznel dogodek prve seje ne pokvari druge
        m.dogodek(0) { konec("napaka 11"); besedilo("staro", true) }
        assertEquals(4, poslano.size); assertFalse(m.seje[1].zaprta)
    }

    @Test
    fun `izklop med cakanjem na ponovni zagon ne odpre nove seje`() {
        val m = LazniMotor(); val v = vodenje(m)
        v.vklopi()
        pocakaj("prva seja") { poslano.size == 1 }
        m.nit.submit { m.seje[0].dogodki.konec("napaka 2"); v.izklopi() }.get()
        Thread.sleep(120)
        assertEquals(1, m.seje.size)
    }

    @Test
    fun `trajna odpoved se pove enkrat, besede vmes stetje zacnejo znova`() {
        val m = LazniMotor { it.dogodki.pripravljena(); it.dogodki.konec("napaka 2") }
        val v = vodenje(m)
        v.vklopi()
        pocakaj("odpoved") { poslano.any { it.startsWith("ODPOVED") } }
        assertEquals(6, m.seje.size); assertTrue(m.seje.all { it.zaprta })
        assertEquals("ODPOVED napaka 2", poslano.last())
        Thread.sleep(120)
        assertEquals(6, m.seje.size, "po odpovedi se ne zaganja vec"); assertEquals(1, poslano.count { it.startsWith("ODPOVED") })

        poslano.clear()
        val b = LazniMotor { it.dogodki.pripravljena(); it.dogodki.besedilo("ja", false); it.dogodki.konec("napaka 2") }
        vodenje(b).vklopi()
        pocakaj("razpoznava, ki kaj slisi, ne odpove") { b.seje.size > 12 }
        assertFalse(poslano.any { it.startsWith("ODPOVED") })
    }

    @Test
    fun `seja, ki se ne odzove ali je ni mogoce odpreti, steje kot napaka`() {
        val m = LazniMotor { }
        vodenje(m).vklopi()
        pocakaj("odpoved brez odziva") { poslano.any { it.startsWith("ODPOVED") } }
        assertEquals("ODPOVED ni pripravljena", poslano.last()); assertEquals(6, m.seje.size)

        poslano.clear()
        val nit = Executors.newSingleThreadScheduledExecutor().also { niti += it }
        val pokvarjen = object : VodenjeRazpoznave.Motor {
            override fun manjka() = false
            override fun odpri(dogodki: VodenjeRazpoznave.Dogodki) = throw SecurityException("ni dovoljenja")
            override fun kasneje(ms: Long, opravilo: () -> Unit) { nit.schedule(opravilo, ms / 10, TimeUnit.MILLISECONDS) }
        }
        VodenjeRazpoznave(pokvarjen, { poslano += it }).vklopi()
        pocakaj("odpoved brez seje") { poslano.lastOrNull()?.contains("ODPOVED") == true }
        assertTrue("SecurityException" in poslano.last(), poslano.last())
    }

    @Test
    fun `brez Googlovih govornih storitev razpoznava takoj pove, da manjka`() {
        val m = LazniMotor(manjkajo = true)
        vodenje(m).vklopi()
        pocakaj("odpoved") { poslano.isNotEmpty() }
        assertEquals(listOf("ODPOVED ${GovorLupine.MANJKA}"), poslano.toList()); assertTrue(m.seje.isEmpty())
    }

    private fun glas() = ByteArray(640) { if (it % 2 == 0) 0 else 12 }

    @Test
    fun `sejo zamenja sele, ko klicatelj molci, da se nobena beseda ne izgubi`() {
        val m = LazniMotor(); val v = vodenje(m)
        repeat(3) { v.zvok(okvir(0)) }
        v.vklopi()
        pocakaj("prva seja") { poslano.size == 1 }
        ura = 59_000; v.zvok(glas()); m.dogodek(0) { besedilo("rad bi", false) }
        ura = 61_000; m.nit.submit(m.poMinutah.single()).get()
        Thread.sleep(150)
        assertEquals(1, m.seje.size, "prepis lahko se zamuja")
        ura = 61_500; v.zvok(glas())
        ura = 64_000; Thread.sleep(150)
        assertEquals(1, m.seje.size, "klicatelj je spet govoril")
        ura = 64_600
        pocakaj("nova seja") { m.seje.size == 2 && poslano.last() == "PRIPRAVLJENA" }
        assertEquals(listOf("PRIPRAVLJENA", "BESEDILO rad bi", "BESEDILO.", "PRIPRAVLJENA"), poslano.toList(), "besede prejsnje seje so koncne, nova jih ne ponovi")
        assertTrue(m.seje[0].zaprta)
        ura = 70_000; m.nit.submit(m.poMinutah.first()).get()
        // menjava bi novo sejo odprla sele po premoru
        Thread.sleep(150)
        assertEquals(2, m.seje.size, "rok prejsnje seje nove ne prekine")
        assertFalse(m.seje[1].zaprta)
    }

    @Test
    fun `ob stalnem hrupu sejo zamenja, preden jo prekine Google`() {
        val m = LazniMotor(); val v = vodenje(m)
        v.zvok(okvir(0)); v.vklopi()
        pocakaj("prva seja") { poslano.size == 1 }
        ura = 279_000; v.zvok(glas()); m.nit.submit(m.poMinutah.single()).get()
        Thread.sleep(150)
        assertEquals(1, m.seje.size)
        ura = 281_000; v.zvok(glas())
        pocakaj("nova seja") { m.seje.size == 2 }
    }

    @Test
    fun `nova povezava z aplikacijo zacne novo sejo, da se prejsnje besede ne ponovijo`() {
        val m = LazniMotor(); val v = vodenje(m)
        v.vklopi(); pocakaj("prva seja") { poslano.size == 1 }
        v.vklopi(); pocakaj("druga seja") { poslano.size == 2 }
        assertTrue(m.seje[0].zaprta); assertFalse(m.seje[1].zaprta)
    }

    // ---- samopreizkus ----

    private fun preizkus(m: LazniMotor, prekinjen: () -> Boolean = { false }, rokMs: Long = 3_000) =
        PreizkusRazpoznave.pozeni(m, ByteArray(6_400) { 5 }, prekinjen, okvirMs = 1, rokMs = rokMs)

    @Test
    fun `samopreizkus poslje tisino, stavek in spet tisino, izid pa je prvo besedilo`() {
        val m = LazniMotor()
        val izid = Executors.newSingleThreadExecutor().also { niti += it }.submit<PreizkusRazpoznave.Izid> { preizkus(m) }
        // 0,5 s tisine = 25 okvirjev, 0,2 s stavka = 10 okvirjev, nato tisina
        pocakaj("zvok") { m.seje.size == 1 && m.seje[0].prejeto.size > 45 }
        assertEquals(List(25) { 0.toByte() } + List(10) { 5.toByte() } + List(10) { 0.toByte() }, m.seje[0].prejeto.take(45))
        m.dogodek(0) { besedilo("", true) }
        Thread.sleep(50); assertFalse(izid.isDone, "prazen prepis ni dokaz")
        // po 2,5 s tisine se stavek ponovi: razpoznava ga vcasih preslisi
        pocakaj("ponovitev") { m.seje[0].prejeto.size > 200 }
        assertEquals(List(125 + 25) { 0.toByte() } + List(10) { 5.toByte() }, m.seje[0].prejeto.subList(35, 195))
        m.dogodek(0) { besedilo("dober dan", false) }
        assertEquals(PreizkusRazpoznave.Izid.DELA, izid.get(3, TimeUnit.SECONDS))
        pocakaj("razpoznava je po preizkusu ugasnjena") { m.seje[0].zaprta }
    }

    @Test
    fun `samopreizkus loci manjkajoco razpoznavo, razpoznavo brez izida in klic`() {
        assertEquals(PreizkusRazpoznave.Izid.MANJKA, preizkus(LazniMotor(manjkajo = true)))
        assertEquals(PreizkusRazpoznave.Izid.NE_SLISI, preizkus(LazniMotor { it.dogodki.konec("napaka 2") }))
        val tih = LazniMotor()
        assertEquals(PreizkusRazpoznave.Izid.NE_SLISI, preizkus(tih, rokMs = 300))
        pocakaj("tudi po izteku roka ugasnjena") { tih.seje.all { it.zaprta } }
        assertEquals(PreizkusRazpoznave.Izid.PREKINJEN, preizkus(LazniMotor(), prekinjen = { true }))
    }

    @Test
    fun `stavek samopreizkusa je v programu in je dolg priblizno dve sekundi`() {
        val s = PreizkusRazpoznave.stavek()
        assertTrue(s.size in 56_000..70_000 && s.size % 2 == 0, "${s.size}")
        assertTrue(ZaznavaGovora().let { z -> si.safeer.lina.samostojna.razrezaviOkvirje(s).count { z.govor(it) } } > 15, "v posnetku je govor")
    }
}
