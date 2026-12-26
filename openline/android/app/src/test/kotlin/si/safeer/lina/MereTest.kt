package si.safeer.lina

import android.view.View
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import java.io.File

class MereTest {
    /** Gostota 2,625 (411 dp): getDimensionPixelSize da za 20 dp 53 px in za 12 dp 32 px, odrezana mera pa 52 in 31. */
    @Test fun `mera iz kode je enaka meri iz postavitve`() {
        assertEquals(listOf(53, 32, 42, 0), listOf(20, 12, 16, 0).map { vPx(it, 2.625f) })
        assertEquals(20, vPx(20, 1f))
        for (f in listOf("DialerActivity", "InCallActivity", "asistent/DomovPogled", "asistent/LinaPogovorPogled", "asistent/NastavitveMeni", "asistent/LokalniGgufPogled")) {
            val dp = File("src/main/kotlin/si/safeer/lina/$f.kt").readLines().single { "private fun dp(" in it }
            assertTrue(dp, "vPx(" in dp)
        }
    }

    private var cakajoce = ArrayList<Runnable>()
    private fun tipke(): View = mock(View::class.java).also { t ->
        var v = View.GONE
        `when`(t.visibility).thenAnswer { v }
        doAnswer { v = it.getArgument(0); null }.`when`(t).visibility = anyInt()
        `when`(t.post(any())).thenAnswer { cakajoce += it.getArgument<Runnable>(0); true }
    }
    private fun narisi() = cakajoce.toList().also { cakajoce.clear() }.forEach { it.run() }

    @Test fun `ob odprtju se tipkovnica pomakne na vidno mesto, ob zaprtju ne`() {
        val t = tipke()
        preklopiTipkovnico(t); narisi()
        assertEquals(View.VISIBLE, t.visibility)
        verify(t).requestRectangleOnScreen(any())
        preklopiTipkovnico(t); narisi()
        assertEquals(View.GONE, t.visibility)
        verify(t).requestRectangleOnScreen(any())
    }

    @Test fun `hitro odprta in zaprta tipkovnica zaslona ne premakne`() {
        val t = tipke()
        preklopiTipkovnico(t); preklopiTipkovnico(t); narisi()
        verify(t, never()).requestRectangleOnScreen(any())
    }
}
