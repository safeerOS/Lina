package si.safeer.lina

import android.content.Context
import android.content.SharedPreferences
import android.content.res.Configuration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import java.util.Locale

/** Jezik ne sme zapeti sirine okna: kopija cele konfiguracije je po zasuku vracala stare mere (vsi zasloni berejo resources.configuration). */
class AppLocaleTest {
    private val privzeti = Locale.getDefault()
    private val zaslon = mock(Context::class.java)
    private val vJeziku = mock(Context::class.java)

    @After fun vrni() = Locale.setDefault(privzeti)

    private fun izbran(jezik: String) {
        val n = mock(SharedPreferences::class.java)
        `when`(n.getString(anyString(), any())).thenReturn(jezik)
        `when`(zaslon.getSharedPreferences(anyString(), anyInt())).thenReturn(n)
        `when`(zaslon.createConfigurationContext(any())).thenReturn(vJeziku)
    }

    @Test fun `izbran jezik prekrije samo jezik, mere ostanejo od zaslona`() {
        izbran(AppLocale.SL)
        val iz = ArrayList<List<Any?>>()
        mockConstruction(Configuration::class.java) { _, c -> iz += c.arguments() }.use { nove ->
            assertSame(vJeziku, AppLocale.wrap(zaslon))
            assertEquals("prazna konfiguracija", listOf(emptyList<Any?>()), iz)
            val c = nove.constructed().single()
            verify(c).setLocale(Locale.forLanguageTag("sl"))
            verify(c).setLayoutDirection(Locale.forLanguageTag("sl"))
            verify(zaslon).createConfigurationContext(c)
        }
        verify(zaslon, never()).resources // tekocih mer niti ne prebere
        assertEquals("sl", Locale.getDefault().language)
    }

    @Test fun `jezik sistema pusti zaslon tak, kot je`() {
        izbran(AppLocale.SYSTEM)
        assertSame(zaslon, AppLocale.wrap(zaslon))
        verify(zaslon, never()).createConfigurationContext(any())
    }
}
