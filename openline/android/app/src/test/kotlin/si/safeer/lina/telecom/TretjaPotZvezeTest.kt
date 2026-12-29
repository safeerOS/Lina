package si.safeer.lina.telecom

import android.content.Intent
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.withSettings
import org.mockito.Mockito.`when`
import si.safeer.lina.protocol.ZdravjeTajnice.Besedilo
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.SintetizatorPozdrava
import si.safeer.lina.samostojna.live.GovorLupine
import si.safeer.lina.samostojna.live.PrepisLupine
import si.safeer.lina.samostojna.live.WsPoslusalec
import si.safeer.lina.samostojna.live.WsPovezava
import si.safeer.lina.shell.Dostopi
import si.safeer.lina.shell.ShellClient
import si.safeer.lina.shell.TajnicaZdravje
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/** Tretja pot, kot jo sestavi aplikacija: kateri glas odpre in kaj stori, ko pogovor javi odpoved. */
class TretjaPotZvezeTest {
    private val t = LazniTelefon()
    private val c = t.ctx
    private lateinit var d: Dostopi
    /** Prebrano, preden ga [Dostopi.govorTelefona] zamenja z laznim. */
    private val praviGlas = BesedilnaPot.glas
    @Before fun pripravi() { d = Dostopi(t); t.klicTece = false; d.govorTelefona() }
    @After fun pospravi() = d.close()

    /** Motorji, odprti med [delo]: null = privzeti telefonov. Slovenski glas brez omrezja imajo samo [sSlovenscino]. */
    private fun motorji(vararg sSlovenscino: String?, pokvarjeni: Set<String?> = emptySet(), delo: () -> Unit): List<String?> {
        val odprti = ArrayList<String?>()
        `when`(c.cacheDir).thenReturn(File(System.getProperty("java.io.tmpdir")))
        mockConstruction(TextToSpeech::class.java) { tts, ctx ->
            val ime = ctx.arguments().getOrNull(2) as String?
            odprti += ime
            (ctx.arguments()[1] as TextToSpeech.OnInitListener).onInit(TextToSpeech.SUCCESS)
            val glas = mock(Voice::class.java)
            `when`(glas.locale).thenReturn(java.util.Locale("sl", "SI"))
            `when`(glas.features).thenReturn(emptySet())
            `when`(tts.voices).thenReturn(if (ime in sSlovenscino) setOf(glas) else emptySet())
            var poslusalec: UtteranceProgressListener? = null
            `when`(tts.setOnUtteranceProgressListener(any())).thenAnswer { poslusalec = it.getArgument(0); TextToSpeech.SUCCESS }
            `when`(tts.synthesizeToFile(any<CharSequence>(), any(), any<File>(), anyString())).thenAnswer {
                if (ime in pokvarjeni) return@thenAnswer TextToSpeech.ERROR
                it.getArgument<File>(2).writeBytes(wav()); poslusalec!!.onDone("pozdrav"); TextToSpeech.SUCCESS
            }
        }.use { delo() }
        return odprti
    }

    private fun wav() = ByteBuffer.allocate(44 + 640).order(ByteOrder.LITTLE_ENDIAN).apply {
        put("RIFF".toByteArray()); putInt(36 + 640); put("WAVEfmt ".toByteArray()); putInt(16); putShort(1); putShort(1)
        putInt(16_000); putInt(32_000); putShort(2); putShort(16); put("data".toByteArray()); putInt(640)
    }.array()

    private val google = "com.google.android.tts"

    @Test fun `tretja pot brez slovenskega glasu v privzetem motorju odpre Googlovega, pozdrav Gemini ne`() {
        fun govori(s: SintetizatorPozdrava) = s.sintetiziraj("Dober dan.")
        assertEquals(listOf(null, google), motorji(google) { assertNotNull(govori(AndroidSintetizatorPozdrava.zaTretjoPot(c))) })
        assertEquals(listOf<String?>(null), motorji(null, google) { assertNotNull(govori(AndroidSintetizatorPozdrava.zaTretjoPot(c))) })
        assertEquals(listOf<String?>(null), motorji(google) { assertNull(govori(AndroidSintetizatorPozdrava(c))) })
    }

    @Test fun `po neuspeli sintezi naslednji poskus zacne z rezervnim motorjem`() {
        val g = AndroidSintetizatorPozdrava.zaTretjoPot(c)
        assertEquals(listOf(null, google), motorji(null, google, pokvarjeni = setOf(null)) {
            assertNull(g.sintetiziraj("Dober dan."))
            assertNotNull(g.sintetiziraj("Dober dan."))
        })
        // pokvarjen rezervni: naslednjic spet privzeti
        val drugi = AndroidSintetizatorPozdrava.zaTretjoPot(c)
        assertEquals(listOf(null, google, null), motorji(null, google, pokvarjeni = setOf(null, google)) {
            repeat(3) { drugi.sintetiziraj("Dober dan.") }
        })
    }

    @Test fun `samopreizkus poskusi dvakrat, kot klic`() {
        assertEquals(listOf(null, google), motorji(null, google, pokvarjeni = setOf(null)) { assertEquals(true, praviGlas(c)) })
    }

    @Test fun `zacasne datoteke ni mogoce narediti - glasu ni, izjeme pa tudi ne`() {
        motorji(null) {
            `when`(c.cacheDir).thenReturn(File("/ni/take/mape"))
            assertNull(AndroidSintetizatorPozdrava(c).sintetiziraj("Dober dan."))
        }
    }

    @Test fun `pogovor aplikacije ima glas tretje poti`() {
        fun polje(o: Any, ime: String) = o.javaClass.getDeclaredField(ime).apply { isAccessible = true }.get(o)
        val glas = polje(LokalniPrehodUpravljalnik.besedilniPogovor(c, PrepisLupine()), "glas")!!
        assertEquals(google, polje(glas, "rezerva"))
    }

    @Test fun `padla povezava ni zadrzan klic - brez Lininega klica v registru pa raje cakamo`() {
        val zadrzan = LokalniPrehodUpravljalnik.besedilniPogovor(c, PrepisLupine()).let {
            @Suppress("UNCHECKED_CAST")
            (it.javaClass.getDeclaredField("zadrzanKlic").apply { isAccessible = true }.get(it) as () -> Boolean)
        }
        assertEquals(true, zadrzan())
    }

    @Test fun `samopreizkus preveri isti glas kot klic`() {
        assertEquals(listOf(null, google), motorji(google) { assertEquals(true, praviGlas(c)) })
    }

    @Test fun `odpoved v pogovoru aplikacije pozabi samopreizkus in sprozi meritev`() {
        si.safeer.lina.asistent.SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        d.kljuc(Ponudnik.CLAUDE, d.drugi); BesedilnaPot.preizkusi(c)
        assertEquals(Besedilo.VELJA, BesedilnaPot.stanje(c))
        val nit = TajnicaZdravje.vNiti; val preverbe = java.util.concurrent.CopyOnWriteArrayList<() -> Unit>()
        TajnicaZdravje.vNiti = { preverbe += it }
        try {
            val prepis = PrepisLupine()
            val glas = object : SintetizatorPozdrava { override fun sintetiziraj(besedilo: String) = ByteArray(640) }
            val pov: WsPovezava = LokalniPrehodUpravljalnik.besedilniPogovor(c, prepis, glas).odpri("", emptyMap(), mock(WsPoslusalec::class.java))
            prepis.odprto { if (GovorLupine.preberiUkaz(it) == true) prepis.sporocilo(GovorLupine.sporocilo(GovorLupine.Stanje.ODPOVED, "izmisljeno")) }
            pov.posiljiBesedilo("""{"type":"session.update"}""")
            val rok = System.currentTimeMillis() + 5_000
            while (preverbe.isEmpty() && System.currentTimeMillis() < rok) Thread.sleep(10)
            assertEquals(Besedilo.NEZNANO, BesedilnaPot.stanje(c))
            assertEquals(1, preverbe.size)
            pov.zapri(1000, "konec")
        } finally {
            TajnicaZdravje.vNiti = nit
            mockConstruction(ShellClient::class.java).use { mockConstruction(Intent::class.java, withSettings().defaultAnswer(RETURNS_SELF)).use { preverbe.forEach { it() } } }
        }
    }
}
