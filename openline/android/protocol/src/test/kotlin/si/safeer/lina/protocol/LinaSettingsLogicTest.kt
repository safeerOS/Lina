package si.safeer.lina.protocol

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Krog 17: preizkus za N2 (pregled 15) - shranjevanje nastavitev ne sme izbrisati izbrane linije. */
class LinaSettingsLogicTest {
    /** Shramba v pomnilniku z enako semantiko kot SharedPreferences.commit (null odstrani). */
    private class MemKv : SettingsKv {
        val map = HashMap<String, Any>()
        var commits = 0
        var odpove = false
        override fun getInt(key: String) = map[key] as? Int
        override fun getString(key: String) = map[key] as? String
        override fun getBoolean(key: String) = map[key] as? Boolean
        override fun commit(changes: Map<String, Any?>): Boolean {
            commits++
            if (odpove) return false
            for ((k, v) in changes) if (v == null) map.remove(k) else map[k] = v
            return true
        }
    }

    private fun fixedRandom(b: ByteArray) { for (i in b.indices) b[i] = (i + 1).toByte() }

    @Test
    fun `N2 save ne izbrise izbrane linije`() {
        val kv = MemKv()
        val s = LinaSettingsLogic(kv)
        s.saveSelectedLine("linija-a")
        s.save(30, "+99955501001\n +99955501002 \n", allowlistEnabled = false)
        val loaded = s.load()
        assertEquals("linija-a", loaded.selectedLineId)
        assertEquals(30, loaded.ringTimeoutSec)
        assertEquals(listOf("+99955501001", "+99955501002"), loaded.allowlist)
        assertFalse(loaded.allowlistEnabled)
        // Tudi privzeti argument (kot klic iz DialerActivity s tremi argumenti) linije ne brise.
        s.save(25, "")
        assertEquals("linija-a", s.load().selectedLineId)
        assertTrue(kv.map.containsKey(LinaSettingsLogic.KEY_SELECTED_LINE_ID))
    }

    @Test
    fun `saveSelectedLine null izbrise samo izbiro`() {
        val s = LinaSettingsLogic(MemKv())
        s.save(40, "+99955501001", true)
        s.saveSelectedLine("linija-b")
        s.saveSelectedLine(null)
        val loaded = s.load()
        assertNull(loaded.selectedLineId)
        assertEquals(40, loaded.ringTimeoutSec)
        assertEquals(listOf("+99955501001"), loaded.allowlist)
    }

    @Test
    fun `privzete vrednosti in meje casa zvonjenja`() {
        val kv = MemKv()
        val s = LinaSettingsLogic(kv)
        val empty = s.load()
        assertEquals(LinaSettingsLogic.DEFAULT_RING_SEC, empty.ringTimeoutSec)
        assertEquals(25, empty.ringTimeoutSec, "lastnik 18. 11. 2026: Lina se oglasi po 25 s")
        assertTrue(empty.allowlistEnabled, "seznam je privzeto vklopljen (prazen = noben klic)")
        assertTrue(empty.allowlist.isEmpty())
        s.save(1, "")
        assertEquals(LinaSettingsLogic.MIN_RING_SEC, s.load().ringTimeoutSec)
        kv.map[LinaSettingsLogic.KEY_RING] = 10_000
        assertEquals(LinaSettingsLogic.MAX_RING_SEC, s.load().ringTimeoutSec)
    }

    @Test
    fun `kljuc linije ostane enak in izbira ostane veljavna`() {
        val kv = MemKv()
        val s = LinaSettingsLogic(kv, ::fixedRandom)
        val k1 = s.lineIdKey()!!
        s.saveSelectedLine("linija-a")
        val k2 = s.lineIdKey()!!
        assertContentEquals(k1, k2)
        assertEquals(LineIdCodec.KEY_BYTES, k1.size)
        assertEquals("linija-a", s.load().selectedLineId)
    }

    @Test
    fun `nov kljuc linije izbrise staro izbiro v istem zapisu`() {
        val kv = MemKv()
        kv.map[LinaSettingsLogic.KEY_SELECTED_LINE_ID] = "stara"
        kv.map[LinaSettingsLogic.KEY_LINE_ID_KEY] = "kratek"   // neveljaven base64 / prekratek kljuc
        val s = LinaSettingsLogic(kv, ::fixedRandom)
        val before = kv.commits
        val k = s.lineIdKey()!!
        assertEquals(LineIdCodec.KEY_BYTES, k.size)
        assertNull(s.load().selectedLineId)
        assertEquals(before + 1, kv.commits, "kljuc in izbris izbire v enem zapisu")
        // Shranjen kljuc je standardni base64 (enako kot android.util.Base64.NO_WRAP).
        assertContentEquals(k, java.util.Base64.getDecoder().decode(kv.map[LinaSettingsLogic.KEY_LINE_ID_KEY] as String))
    }

    @Test
    fun `CR1 neshranjen kljuc linije se ne vrne`() {
        val kv = MemKv()
        kv.map[LinaSettingsLogic.KEY_SELECTED_LINE_ID] = "stara"
        kv.odpove = true
        val s = LinaSettingsLogic(kv, ::fixedRandom)
        assertNull(s.lineIdKey(), "kljuc, ki ga ni na disku, bi ob naslednjem zagonu dal druge id-je")
        assertFalse(kv.map.containsKey(LinaSettingsLogic.KEY_LINE_ID_KEY))
        kv.odpove = false
        assertEquals(LineIdCodec.KEY_BYTES, s.lineIdKey()!!.size)
    }

    @Test
    fun `sprejem klicev je privzeto vklopljen in ga save ne spremeni`() {
        val kv = MemKv()
        val s = LinaSettingsLogic(kv)
        assertTrue(s.load().sprejemKlicev, "manjkajoc kljuc = vklopljeno")
        assertEquals("call_pickup_off", FailureMessages.resourceName("calls_disabled"), "zavrnjen dvig pove pravi razlog")
        s.saveSelectedLine("linija-a")
        s.save(40, "+99955501001", allowlistEnabled = true)
        assertTrue(s.saveSprejemKlicev(false))
        val izklopljen = s.load()
        assertFalse(izklopljen.sprejemKlicev)
        assertEquals(LinaSettings(40, listOf("+99955501001"), true, "linija-a", sprejemKlicev = false), izklopljen)
        s.save(30, "+99955501002")
        assertFalse(s.load().sprejemKlicev, "shranjen cas zvonjenja stikala ne vklopi")
        assertTrue(s.saveSprejemKlicev(true))
        assertTrue(s.load().sprejemKlicev)
    }

    private fun ura(h: Int, m: Int = 0) = h * 60 + m

    @Test
    fun `nocni nacin brez nastavitve - klici potekajo kot doslej ob vsaki uri`() {
        val s = LinaSettingsLogic(MemKv())
        s.save(40, "")
        val n = s.load()
        assertNull(n.nocOd); assertNull(n.nocDo)
        for (m in 0 until 24 * 60) assertEquals(40_000L, n.casZvonjenjaMs(m), "minuta $m")
        // nepopoln ali pokvarjen zapis = izklopljeno
        for ((od, konec) in listOf(ura(22) to null, null to ura(6), -1 to ura(6), ura(22) to 1440)) {
            val kv = MemKv()
            od?.let { kv.map[LinaSettingsLogic.KEY_NOC_OD] = it }
            konec?.let { kv.map[LinaSettingsLogic.KEY_NOC_DO] = it }
            assertEquals(25_000L, LinaSettingsLogic(kv).load().casZvonjenjaMs(ura(23)), "$od-$konec")
        }
    }

    @Test
    fun `nocni nacin cez polnoc in cez dan skrajsa samo cas zvonjenja`() {
        val s = LinaSettingsLogic(MemKv())
        s.save(30, "+99955501001")
        assertTrue(s.saveNoc(ura(22) to ura(6)))
        val n = s.load()
        for (m in listOf(ura(22), ura(23, 30), 0, ura(5, 59))) assertEquals(5_000L, n.casZvonjenjaMs(m), "minuta $m")
        for (m in listOf(ura(6), ura(12), ura(21, 59))) assertEquals(30_000L, n.casZvonjenjaMs(m), "minuta $m")
        s.save(35, "+99955501001")
        assertEquals(ura(22), s.load().nocOd, "shranjen cas zvonjenja nocnega nacina ne izklopi")
        s.saveNoc(ura(13) to ura(15))
        assertEquals(5_000L, s.load().casZvonjenjaMs(ura(14)))
        assertEquals(35_000L, s.load().casZvonjenjaMs(ura(15)))
        s.saveNoc(ura(8) to ura(8))
        assertEquals(35_000L, s.load().casZvonjenjaMs(ura(8)), "enaki uri = brez noci")
        s.saveNoc(null)
        assertNull(s.load().nocOd)
    }

    @Test
    fun `nocni nacin klica v sili ne prevzame, dovoljene stevilke ne zavrne`() {
        val s = LinaSettingsLogic(MemKv()).apply { save(30, "+99955501001"); saveNoc(ura(22) to ura(6)) }.load()
        fun razsodba(stevilka: String, zvoniMs: Long, minuta: Int) = TakeoverPolicy.evaluate(
            TakeoverFacts(TakeoverDirection.INCOMING, TakeoverPhase.RINGING, false, zvoniMs, s.casZvonjenjaMs(minuta), stevilka, s.allowlist, lineAllowed = true),
        )
        for (sila in listOf("112", "113", "+386112")) for (m in listOf(ura(23), ura(12))) assertEquals(TakeoverVerdict.REFUSE, razsodba(sila, 60_000, m), "Lina klica v sili nikoli ne prevzame")
        assertEquals(TakeoverVerdict.WAIT, razsodba("+99955501001", 4_999, ura(23)))
        assertEquals(TakeoverVerdict.TAKE, razsodba("+99955501001", 5_000, ura(23)))
        assertEquals(TakeoverVerdict.WAIT, razsodba("+99955501001", 5_000, ura(12)))
    }
}
