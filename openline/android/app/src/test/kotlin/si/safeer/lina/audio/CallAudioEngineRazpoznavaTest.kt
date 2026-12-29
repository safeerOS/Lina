package si.safeer.lina.audio

import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.Response
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.verify
import org.mockito.Mockito.withSettings
import org.mockito.Mockito.`when`
import si.safeer.lina.samostojna.live.GovorLupine
import si.safeer.lina.samostojna.live.VodenjeRazpoznave
import java.io.ByteArrayOutputStream
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Prava zvocna seja lupine: razpoznavo dobi samo, ce je cilj telefonov lastni prehod (odtis, lokalni zeton in naprava skupaj). */
class CallAudioEngineRazpoznavaTest {
    private val pin = "ab".repeat(32)

    private val prejeto = ByteArrayOutputStream()
    @Volatile private var zaprta = false

    private fun seja(zeton: String, naprava: String): Pair<Int, WebSocket> {
        var odprtih = 0
        val motor = object : VodenjeRazpoznave.Motor {
            override fun manjka() = false
            override fun odpri(dogodki: VodenjeRazpoznave.Dogodki): VodenjeRazpoznave.Seja {
                odprtih++
                return object : VodenjeRazpoznave.Seja {
                    override val zvok = prejeto
                    override fun zapri() { zaprta = true }
                }
            }
            override fun kasneje(ms: Long, opravilo: () -> Unit) { if (ms == 0L) opravilo() }
        }
        val vticnica = mock(WebSocket::class.java)
        val sebe = withSettings().defaultAnswer(RETURNS_SELF)
        val posnetek = mock(AudioRecord::class.java).also { r ->
            `when`(r.state).thenReturn(AudioRecord.STATE_INITIALIZED)
            `when`(r.read(any(ByteArray::class.java), anyInt(), anyInt())).thenAnswer { it.getArgument<ByteArray>(0).fill(7); Thread.sleep(5); it.getArgument<Int>(2) }
        }
        val izhod = mock(AudioTrack::class.java)
        mockConstruction(AudioRecord.Builder::class.java, sebe) { b, _ -> `when`(b.build()).thenReturn(posnetek) }.use {
            mockConstruction(AudioTrack.Builder::class.java, sebe) { b, _ -> `when`(b.build()).thenReturn(izhod) }.use {
                mockConstruction(AudioFormat.Builder::class.java, sebe) { b, _ -> `when`(b.build()).thenReturn(mock(AudioFormat::class.java)) }.use {
                    mockConstruction(AudioAttributes.Builder::class.java, sebe) { b, _ -> `when`(b.build()).thenReturn(mock(AudioAttributes::class.java)) }.use {
                        val engine = CallAudioEngine(null, motor) { mock(AudioDeviceInfo::class.java) }
                        engine.arm("wss://127.0.0.1:1/m", pin, "racunalnik", "zeton-r", localCertSha256 = pin, localDeviceToken = "zeton-t")
                        assertTrue(engine.start(CallAudioEngine.Target("klic", "wss://127.0.0.1:1/m", naprava, zeton, pin)))
                        try {
                            val s = CallAudioEngine::class.java.getDeclaredField("session").apply { isAccessible = true }.get(engine) as WebSocketListener
                            s.onOpen(vticnica, mock(Response::class.java))
                            s.onMessage(vticnica, GovorLupine.ukaz(true))
                            val rok = System.currentTimeMillis() + if (odprtih > 0) 3_000 else 100
                            while (prejeto.size() == 0 && System.currentTimeMillis() < rok) Thread.sleep(5)
                            assertEquals(false, zaprta, "seja razpoznave tece do konca zvocne seje")
                        } finally {
                            engine.stop()
                        }
                    }
                }
            }
        }
        return odprtih to vticnica
    }

    @Test fun `seja telefonovega prehoda razpoznavo zazene, ji da klicateljev zvok in jo ob koncu zapre`() {
        assertEquals(1, seja("zeton-t", "local").first)
        assertTrue(prejeto.size() > 0 && prejeto.toByteArray().all { it == 7.toByte() }, "${prejeto.size()}")
        assertTrue(zaprta)
    }

    @Test fun `seja racunalnika je ne, ne glede na ukaz z njegove strani`() {
        val (odprtih, vticnica) = seja("zeton-r", "racunalnik")
        assertEquals(0 to 0, odprtih to prejeto.size())
        verify(vticnica).send(GovorLupine.sporocilo(GovorLupine.Stanje.ODPOVED, GovorLupine.MANJKA))
    }
}
