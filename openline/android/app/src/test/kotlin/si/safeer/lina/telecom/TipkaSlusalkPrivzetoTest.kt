package si.safeer.lina.telecom

import android.content.SharedPreferences
import android.view.KeyEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.mockito.ArgumentMatchers.anyBoolean
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`

/** Pregled 867517b9, 8: brez zapisa (ni stikala v vmesniku) je prevzem s tipko vklopljen; porabi se samo HEADSETHOOK. */
class TipkaSlusalkPrivzetoTest {
    @Test fun privzetoVklopljenoInSamoKavelj() {
        val prazne = mock(SharedPreferences::class.java)
        `when`(prazne.getBoolean(anyString(), anyBoolean())).thenAnswer { it.getArgument<Boolean>(1) }
        assertTrue(TipkaSlusalkStoritev.vklopljena(prazne))
        val izklop = mock(SharedPreferences::class.java)
        `when`(izklop.getBoolean(anyString(), anyBoolean())).thenReturn(false)
        assertFalse(TipkaSlusalkStoritev.vklopljena(izklop))
        assertEquals(setOf(KeyEvent.KEYCODE_HEADSETHOOK), TipkaSlusalkStoritev.TIPKE)
    }
}
