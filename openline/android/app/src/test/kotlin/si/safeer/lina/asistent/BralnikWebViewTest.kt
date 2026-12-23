package si.safeer.lina.asistent

import android.content.Context
import android.content.res.AssetManager
import android.os.Handler
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebMessage
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebViewRenderProcess
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.inOrder
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import java.io.File
import java.util.Base64
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Kaj sme stran bralnika, kaj pride vanjo in kdaj se unici (lazen WebView). Pravo izvajanje preveri emulator (emulator/preveri.py). */
class BralnikWebViewTest {
    private val vir = File("src/main/assets/bralnik.js").readText()
    private val aplikacija = mock(Context::class.java)
    private val okno = mock(Context::class.java).also { c ->
        val sredstva = mock(AssetManager::class.java)
        `when`(sredstva.open("bralnik.js")).thenAnswer { vir.byteInputStream() }
        `when`(c.assets).thenReturn(sredstva)
        `when`(c.applicationContext).thenReturn(aplikacija)
    }
    private val nastavitve = mock(WebSettings::class.java)
    private val proces = mock(WebViewRenderProcess::class.java)
    private val izidi = ArrayList<String?>()
    private val dokument = "PK vsebina".toByteArray()

    private inner class Stran(val pogled: WebView, val kontekst: Any?) {
        lateinit var odjemalec: WebViewClient
        val most = LinkedHashMap<String, Any>()
        var koda: String? = null
        lateinit var poKodi: ValueCallback<String>
        val sporocila = ArrayList<String>()
    }

    /** Branje do nalozene prazne strani; [nalaganje] = kaj naredi loadUrl. */
    private fun branje(nalaganje: () -> Unit = {}, preveri: (BralnikWebView, Stran) -> Unit) {
        val strani = ArrayList<Stran>()
        mockConstruction(Handler::class.java) { h, _ -> `when`(h.post(any())).thenAnswer { it.getArgument<Runnable>(0).run(); true } }.use {
            mockConstruction(WebMessage::class.java) { m, k -> val data = k.arguments()[0] as String; `when`(m.data).thenReturn(data) }.use {
                mockConstruction(WebView::class.java) { v, k ->
                    val s = Stran(v, k.arguments()[0]).also { strani += it }
                    `when`(v.settings).thenReturn(nastavitve)
                    `when`(v.webViewRenderProcess).thenReturn(proces)
                    doAnswer { s.odjemalec = it.getArgument(0); null }.`when`(v).webViewClient = any()
                    doAnswer { s.most[it.getArgument(1)] = it.getArgument(0); null }.`when`(v).addJavascriptInterface(any(), anyString())
                    doAnswer { s.koda = it.getArgument(0); s.poKodi = it.getArgument(1); null }.`when`(v).evaluateJavascript(anyString(), any())
                    doAnswer { s.sporocila += it.getArgument<WebMessage>(0).data; null }.`when`(v).postWebMessage(any(), any())
                    doAnswer { nalaganje(); null }.`when`(v).loadUrl(anyString())
                }.use {
                    val b = BralnikWebView(okno)
                    b.zacni("dopis.docx", dokument) { izidi += it }
                    preveri(b, strani.single())
                }
            }
        }
    }

    @Test fun `stran nima omrezja, datotek in navigacije, most samo dve funkciji`() = branje { _, s ->
        assertTrue(s.kontekst === aplikacija, "WebView ne drzi okna")
        verify(nastavitve).javaScriptEnabled = true
        verify(nastavitve).blockNetworkLoads = true
        verify(nastavitve).allowFileAccess = false
        verify(nastavitve).allowContentAccess = false
        verify(s.pogled).loadUrl("about:blank")
        assertTrue(s.odjemalec.shouldOverrideUrlLoading(s.pogled, mock(WebResourceRequest::class.java)), "vsaka navigacija je zavrnjena")
        assertEquals(setOf("most"), s.most.keys)
        assertEquals(listOf("napihni", "oddaj"), s.most.getValue("most").javaClass.methods.filter { it.isAnnotationPresent(JavascriptInterface::class.java) }.map { it.name }.sorted())
    }

    @Test fun `izvede se samo vir iz aplikacije, dokument pride kot podatek`() = branje { _, s ->
        assertEquals(null, s.koda, "pred nalozeno stranjo se nic ne izvede")
        repeat(2) { s.odjemalec.onPageFinished(s.pogled, "about:blank") } // WebView ga lahko poklice dvakrat
        verify(s.pogled).evaluateJavascript(anyString(), any())
        assertEquals(vir, s.koda)
        assertTrue(s.sporocila.isEmpty())
        s.poKodi.onReceiveValue("true")
        assertEquals(listOf("dopis.docx\n" + Base64.getEncoder().encodeToString(dokument)), s.sporocila)
        verify(s.pogled, never()).loadData(any(), any(), any())
        verify(s.pogled, never()).loadDataWithBaseURL(any(), any(), any(), any(), any())
        val most = s.most.getValue("most")
        fun klic(ime: String, vararg a: Any) = most.javaClass.methods.single { it.name == ime }.apply { isAccessible = true }.invoke(most, *a)
        assertEquals("!", klic("napihni", "S0xKBgA=", 2)) // »abc«
        assertEquals("YWJj", klic("napihni", "S0xKBgA=", 3))
        klic("oddaj", "{}")
        assertEquals(listOf<String?>("{}"), izidi)
    }

    @Test fun `vir, ki se ne izvede, sesutje strani in manjkajoci WebView pomenijo rezervo`() {
        branje { _, s ->
            s.odjemalec.onPageFinished(s.pogled, "about:blank")
            s.poKodi.onReceiveValue("null")
            assertTrue(s.sporocila.isEmpty())
            assertEquals(listOf<String?>(null), izidi)
            assertTrue(s.odjemalec.onRenderProcessGone(s.pogled, mock(RenderProcessGoneDetail::class.java)), "aplikacija se ne sesuje")
            assertEquals(listOf<String?>(null, null), izidi)
        }
        branje(nalaganje = { throw RuntimeException("Failed to load WebView provider") }) { _, _ -> assertEquals(3, izidi.size) }
    }

    @Test fun `po branju se WebView unici, stran, ki visi, se prej ustavi`() {
        branje { b, s ->
            b.ustavi(visi = false)
            b.ustavi(visi = false)
            verify(s.pogled).destroy()
            verify(proces, never()).terminate()
        }
        branje { b, s ->
            b.ustavi(visi = true)
            inOrder(proces, s.pogled).apply { verify(proces).terminate(); verify(s.pogled).destroy() }
        }
    }

    @Test fun `pogovor bere priponke z istim bralnikom in WebView je samo v enem procesu`() {
        val p = File("src/main/kotlin/si/safeer/lina/asistent/LinaPogovorPogled.kt").readText()
        assertTrue("IstiBralnik(BralnikWebView(a))" in p && "pripraviPriponko(ime, bajti, ponudnik, bralnikDokumentov)" in p)
        val manifest = File("src/main/AndroidManifest.xml").readText()
        // WebView v dveh procesih z isto mapo podatkov sesuje aplikacijo (API 28+)
        assertFalse("android:process" in manifest)
        assertTrue("""<meta-data android:name="android.webkit.WebView.MetricsOptOut" android:value="true" />""" in manifest, "WebView ne posilja statistike")
    }
}
