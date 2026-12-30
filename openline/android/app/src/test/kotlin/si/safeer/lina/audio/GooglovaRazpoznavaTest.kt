package si.safeer.lina.audio

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.InstallSourceInfo
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.ParcelFileDescriptor
import android.speech.SpeechRecognizer
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import si.safeer.lina.samostojna.live.VodenjeRazpoznave
import kotlin.test.assertEquals
import kotlin.test.assertFails

class GooglovaRazpoznavaTest {
    private val pm = mock(PackageManager::class.java)
    private val ctx = mock(Context::class.java).also { `when`(it.packageManager).thenReturn(pm) }
    private val motor = GooglovaRazpoznava::class.java.getDeclaredConstructor(Context::class.java).apply { isAccessible = true }.newInstance(ctx)

    @Test fun `ce razpoznave ni mogoce ustvariti, sta oba konca cevi zaprta`() {
        val bere = mock(ParcelFileDescriptor::class.java); val pise = mock(ParcelFileDescriptor::class.java)
        mockStatic(ParcelFileDescriptor::class.java).use { cevi ->
            cevi.`when`<Array<ParcelFileDescriptor>> { ParcelFileDescriptor.createPipe() }.thenReturn(arrayOf(bere, pise))
            mockConstruction(ParcelFileDescriptor.AutoCloseOutputStream::class.java).use { izhodi ->
                mockStatic(SpeechRecognizer::class.java).use { r ->
                    r.`when`<SpeechRecognizer> { SpeechRecognizer.createSpeechRecognizer(any(), any()) }.thenThrow(SecurityException("izmisljeno"))
                    assertFails { motor.odpri(mock(VodenjeRazpoznave.Dogodki::class.java)) }
                }
                verify(izhodi.constructed().single()).close()
                verify(bere).close()
            }
        }
    }

    @Test fun `samo sistemska storitev ali namestitev iz trgovine Play`() {
        fun manjka(sistemska: Boolean, vir: String?): Boolean {
            val storitev = ServiceInfo().apply { applicationInfo = ApplicationInfo().apply { flags = if (sistemska) ApplicationInfo.FLAG_SYSTEM else 0 } }
            val izvor = mock(InstallSourceInfo::class.java).also { `when`(it.installingPackageName).thenReturn(vir) }
            `when`(pm.getServiceInfo(any(), anyInt())).thenReturn(storitev)
            `when`(pm.getInstallSourceInfo(any())).thenReturn(izvor)
            return motor.manjka()
        }
        assertEquals(false, manjka(sistemska = true, vir = null))
        assertEquals(false, manjka(sistemska = false, vir = "com.android.vending"))
        assertEquals(true, manjka(sistemska = false, vir = "com.example.tuj"))
        assertEquals(true, manjka(sistemska = false, vir = null))
    }
}
