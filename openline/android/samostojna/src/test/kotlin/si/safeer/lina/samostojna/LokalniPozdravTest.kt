package si.safeer.lina.samostojna

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LokalniPozdravTest {
    @Test
    fun `razrez na okvirje po 640 B, zadnji dopolnjen s tisino`() {
        val r = razrezaviOkvirje(ByteArray(1500) { 7 })
        assertEquals(3, r.size)
        assertTrue(r.all { it.size == 640 })
        assertEquals(7, r[2][1500 - 1280 - 1].toInt())
        assertEquals(0, r[2][1500 - 1280].toInt())
        assertEquals(0, razrezaviOkvirje(ByteArray(0)).size)
    }

    @Test
    fun `predpomnilnik sintetizira enkrat, vzemi vrne zvok sele po sintezi, neuspeh da null`() {
        var klici = 0
        val cakajoci = mutableListOf<Runnable>()
        val p = PozdravPredpomnilnik(object : SintetizatorPozdrava {
            override fun sintetiziraj(besedilo: String): ByteArray? { klici++; return if (besedilo == "ok") ByteArray(1280) else null }
        }, zazeni = { cakajoci.add(it) })
        p.pripravi("ok"); p.pripravi("ok") // dvojni klic ne sintetizira dvakrat
        assertNull(p.vzemi("ok"), "pred koncem sinteze ni zvoka")
        cakajoci.forEach { it.run() }
        assertEquals(1, klici)
        assertEquals(1280, p.vzemi("ok")?.size)
        cakajoci.clear(); p.pripravi("slab"); cakajoci.forEach { it.run() }
        assertNull(p.vzemi("slab"))
        p.pripravi("   ")
        assertEquals(2, klici, "prazno besedilo se ne sintetizira")
    }

    /** Odprt govorni motor drzi vezo do sistemske storitve: med klici ga ne sme biti, tudi po neuspeli sintezi ne. */
    @Test
    fun `po pripravi pozdrava se glas zapre`() {
        val potek = mutableListOf<String>()
        val p = PozdravPredpomnilnik(object : SintetizatorPozdrava {
            override fun sintetiziraj(besedilo: String): ByteArray? { potek += besedilo; return if (besedilo == "ok") ByteArray(1280) else error("motor") }
            override fun koncaj() { potek += "zaprt" }
        }, zazeni = { it.run() })
        p.pripravi("ok"); p.pripravi("slab"); p.pripravi("ok")
        assertEquals(listOf("ok", "zaprt", "slab", "zaprt"), potek)
    }

    private fun wav(hitrost: Int, kanali: Int, vzorci: ShortArray, oblika: Int = 1): ByteArray {
        val b = java.io.ByteArrayOutputStream()
        fun w16(v: Int) { b.write(v and 0xFF); b.write((v shr 8) and 0xFF) }
        fun w32(v: Int) { w16(v and 0xFFFF); w16((v shr 16) and 0xFFFF) }
        b.write("RIFF".toByteArray()); w32(36 + vzorci.size * 2); b.write("WAVE".toByteArray())
        b.write("fmt ".toByteArray()); w32(16); w16(oblika); w16(kanali); w32(hitrost); w32(hitrost * kanali * 2); w16(kanali * 2); w16(16)
        b.write("data".toByteArray()); w32(vzorci.size * 2); for (v in vzorci) w16(v.toInt())
        return b.toByteArray()
    }

    @Test
    fun `WAV 22,05 kHz mono se pretvori v 16 kHz, dolzina sorazmerna, vrh ohranjen`() {
        val vz = ShortArray(22050) { (10000 * Math.sin(it * 2 * Math.PI * 440 / 22050)).toInt().toShort() }
        val pcm = wavVPcm16k(wav(22050, 1, vz))!!
        assertEquals(16000 * 2, pcm.size)
        val vrh = (0 until 16000).maxOf { Math.abs(((pcm[it * 2].toInt() and 0xFF) or (pcm[it * 2 + 1].toInt() shl 8)).toShort().toInt()) }
        assertTrue(vrh in 9000..10100, "vrh $vrh")
    }

    @Test
    fun `stereo se zmeša v mono, druge oblike in smeti dajo null`() {
        val st = ShortArray(3200) { if (it % 2 == 0) 1000 else 3000 } // L=1000, R=3000 -> 2000
        val pcm = wavVPcm16k(wav(16000, 2, st))!!
        assertEquals(1600 * 2, pcm.size)
        assertEquals(2000, (pcm[10].toInt() and 0xFF) or (pcm[11].toInt() shl 8))
        assertNull(wavVPcm16k(wav(16000, 1, ShortArray(100), oblika = 3)))
        assertNull(wavVPcm16k(ByteArray(10)))
        assertNull(wavVPcm16k("RIFFxxxxWAVEjunkjunkjunkjunkjunkjunkjunkjunkjunk".toByteArray()))
    }
}
