package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class Prevzorcevalnik16v24Test {
    private fun pcm(vararg s: Int): ByteArray = ByteArray(s.size * 2).also { b -> s.forEachIndexed { i, x -> b[2 * i] = x.toByte(); b[2 * i + 1] = (x shr 8).toByte() } }
    private fun vzorci(b: ByteArray): List<Int> = (0 until b.size / 2).map { (b[2 * it].toInt() and 0xFF) or (b[2 * it + 1].toInt() shl 8) }

    @Test
    fun `20 ms okvirji 16 kHz dajo 24 kHz, 3 izhodni na 2 vhodna`() {
        val p = Prevzorcevalnik16v24()
        var izhod = 0
        repeat(50) { izhod += p.obdelaj(ByteArray(640)).size / 2 } // 1 s
        assertTrue(izhod in 23_997..24_000, "1 s zvoka = 24000 vzorcev (razen zakasnitve enega vzorca), dobljeno $izhod")
    }

    @Test
    fun `rampa ostane rampa z vmesnimi vrednostmi, tudi negativne`() {
        val p = Prevzorcevalnik16v24()
        assertEquals(listOf(-300, -200, -100, 0, 100, 200), vzorci(p.obdelaj(pcm(-300, -150, 0, 150, 300))))
    }

    @Test
    fun `razrez na kose ne spremeni izhoda`() {
        val vhod = IntArray(640) { ((it * 37) % 2000) - 1000 }
        val cel = Prevzorcevalnik16v24().obdelaj(pcm(*vhod))
        val p = Prevzorcevalnik16v24()
        val kosi = listOf(0 until 7, 7 until 320, 320 until 321, 321 until 640).map { r -> p.obdelaj(pcm(*vhod.sliceArray(r))) }
        assertContentEquals(cel, kosi.reduce { a, b -> a + b })
    }
}
