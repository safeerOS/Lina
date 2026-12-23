package si.safeer.lina.asistent

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebMessage
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import si.safeer.lina.samostojna.OkoljeBralnika
import si.safeer.lina.samostojna.napihniZaBralnik
import java.util.Base64

/**
 * Bralnik racunalnika (assets/bralnik.js) v WebView brez omrezja, datotek in navigacije. Izvede se samo nas vir; dokument pride vanj kot podatek
 * (postWebMessage), nikoli kot HTML ali koda. Po vsakem dokumentu se WebView unici.
 */
class BralnikWebView(private val c: Context) : OkoljeBralnika {
    private val glavna = Handler(Looper.getMainLooper())
    private var pogled: WebView? = null // samo na glavni niti

    @SuppressLint("SetJavaScriptEnabled")
    override fun zacni(ime: String, bajti: ByteArray, oddaj: (String?) -> Unit) {
        val vir = c.assets.open("bralnik.js").bufferedReader().use { it.readText() }
        val dokument = WebMessage("$ime\n${Base64.getEncoder().encodeToString(bajti)}")
        glavna.post {
            // brez WebView (izklopljen, se posodablja) konstruktor vrze napako
            runCatching {
                pogled = WebView(c.applicationContext).apply {
                    settings.javaScriptEnabled = true
                    settings.blockNetworkLoads = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    addJavascriptInterface(Most(oddaj), "most")
                    webViewClient = object : WebViewClient() {
                        private var nalozen = false
                        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                        override fun onPageFinished(view: WebView, url: String?) {
                            if (nalozen) return else nalozen = true // WebView ga lahko poklice dvakrat
                            view.evaluateJavascript(vir) {
                                // »*«: prazna stran nima izvora, druga pa se v ta WebView ne more naloziti
                                if (it == "true") view.postWebMessage(dokument, Uri.parse("*")) else oddaj(null)
                            }
                        }
                        /** true: sesutje strani ne sesuje aplikacije. */
                        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail?): Boolean { oddaj(null); return true }
                    }
                    loadUrl("about:blank")
                }
            }.onFailure { oddaj(null) }
        }
    }

    override fun ustavi(visi: Boolean) {
        glavna.post {
            if (visi) pogled?.webViewRenderProcess?.terminate() // destroy() sam ne ustavi zanke, ki se ne konca
            pogled?.destroy()
            pogled = null
        }
    }

    /** Edino, kar stran doseze: razpakiranje z mejo in oddaja izida. */
    private class Most(private val izid: (String?) -> Unit) {
        @JavascriptInterface
        fun napihni(stisnjeno: String, meja: Int): String? =
            try { napihniZaBralnik(stisnjeno, meja) } catch (e: OutOfMemoryError) { izid(null); null }

        @JavascriptInterface
        fun oddaj(json: String) = izid(json)
    }
}
