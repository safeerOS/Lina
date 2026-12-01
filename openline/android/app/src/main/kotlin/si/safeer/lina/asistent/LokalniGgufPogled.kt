package si.safeer.lina.asistent

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import si.safeer.lina.R
import si.safeer.lina.samostojna.KatalogGguf
import si.safeer.lina.samostojna.OcenaVelikosti
import java.net.HttpURLConnection
import java.net.URL

/**
 * Nastavitve > Mozgani > Offline lokalni model (GGUF + RAM varovalo + lokalni motor na 127.0.0.1).
 * Navdih: off-grid-ai (OGAM, MIT) — prilagojeno za telefone z 6-12+ GB RAM (npr. Samsung S25: 3B-4B Q4_K_M).
 */
class LokalniGgufPogled(private val a: Activity, vsebnik: LinearLayout) {
    companion object {
        const val ZAHTEVA_GGUF = 7421
    }

    private val glavna = Handler(Looper.getMainLooper())
    private val en get() = a.resources.configuration.locales[0]?.language == "en"
    private val ramOpis = TextView(a, null, 0, R.style.Gw_Muted)
    private val stanjeMotorja = TextView(a, null, 0, R.style.Gw_Muted)
    private val seznam = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
    private val vrataVnos = EditText(a, null, 0, R.style.Gw_Field).apply {
        inputType = InputType.TYPE_CLASS_NUMBER
        setText(LokalniGgufShramba.vrata(a).toString())
    }
    private val stikalo = CheckBox(a).apply {
        setTextAppearance(R.style.Gw_Body)
        isChecked = LokalniGgufShramba.samodejniPreklop(a)
        text = if (en) "Automatic offline fallback (when internet is unavailable)" else "Samodejni offline preklop (ob izpadu interneta)"
        setOnCheckedChangeListener { _, vklop -> LokalniGgufShramba.nastaviSamodejniPreklop(a, vklop) }
    }

    private fun dp(v: Int) = (v * a.resources.displayMetrics.density).toInt()

    init {
        val kartica = LinearLayout(a).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bg_panel)
            setPadding(dp(14), dp(14), dp(14), dp(14))
        }
        val lp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(14) }
        val vLp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }

        kartica.addView(TextView(a, null, 0, R.style.Gw_Heading).apply {
            text = if (en) "Offline local brains (GGUF + RAM guard)" else "Offline lokalni možgani (GGUF + RAM varovalo)"
        })
        kartica.addView(ramOpis, vLp)
        kartica.addView(stikalo, vLp)
        kartica.addView(TextView(a, null, 0, R.style.Gw_Muted).apply {
            text = if (en) "Local on-device llama.cpp port (127.0.0.1 only):" else "Lokalna vrata motorja llama.cpp na telefonu (samo 127.0.0.1):"
        }, vLp)
        kartica.addView(vrataVnos, vLp)

        val gumbi = LinearLayout(a).apply { orientation = LinearLayout.HORIZONTAL }
        val shraniInPreveri = Button(a, null, 0, R.style.Gw_Button).apply {
            text = if (en) "Check local engine" else "Preveri lokalni motor"
            setOnClickListener { preveriMotor() }
        }
        val uvozi = Button(a, null, 0, R.style.Gw_Button).apply {
            text = if (en) "Import .gguf" else "Uvozi .gguf"
            setOnClickListener { izberiGguf() }
        }
        gumbi.addView(shraniInPreveri, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        gumbi.addView(uvozi, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(8) })
        kartica.addView(gumbi, vLp)
        kartica.addView(stanjeMotorja, vLp)
        kartica.addView(seznam, vLp)

        vsebnik.addView(kartica, lp)
        osvezi()
    }

    fun osvezi() {
        val profil = LokalniGgufShramba.ramProfil(a)
        ramOpis.text = if (en) {
            "Device RAM: ${profil.skupajMb / 1024} GB (free ~${profil.prostoMb / 1024} GB) · Safe GGUF limit: ${profil.varnaMejaModelaMb} MB\n" +
                "Recommended: ${profil.priporoceniRazred} · KV cache: ${profil.priporoceniKvCache} · Threads: ${profil.priporoceneNiti}"
        } else {
            "RAM naprave: ${profil.skupajMb / 1024} GB (prosto ~${profil.prostoMb / 1024} GB) · Varna meja GGUF: ${profil.varnaMejaModelaMb} MB\n" +
                "Priporočeno: ${profil.priporoceniRazred} · KV-cache: ${profil.priporoceniKvCache} · Niti: ${profil.priporoceneNiti}"
        }
        seznam.removeAllViews()
        val datoteke = LokalniGgufShramba.seznamDatotek(a)
        if (datoteke.isEmpty()) {
            val prip = KatalogGguf.priporoceniZa(profil).take(2).joinToString("\n") { "• ${it.ime} (~${it.velikostMb} MB)" }
            seznam.addView(TextView(a, null, 0, R.style.Gw_Muted).apply {
                text = if (en) "No imported .gguf models yet. Recommended for this device:\n$prip"
                else "Še ni uvoženih .gguf modelov. Priporočeni za ta telefon:\n$prip"
            })
        } else {
            for (d in datoteke) {
                val oznaka = when {
                    !d.veljavnaGlava -> if (en) "invalid header" else "neveljavna glava"
                    d.ocena == OcenaVelikosti.VARNO -> if (en) "safe RAM" else "varno za RAM"
                    d.ocena == OcenaVelikosti.OPOZORILO -> if (en) "tight RAM" else "na meji RAM"
                    else -> if (en) "too large" else "prevelik za RAM"
                }
                seznam.addView(TextView(a, null, 0, R.style.Gw_Body).apply {
                    text = "• ${d.ime} (${d.velikostMb} MB · $oznaka)"
                })
            }
        }
    }

    private fun preveriMotor() {
        val v = vrataVnos.text.toString().trim().toIntOrNull()?.coerceIn(1024, 65535) ?: LokalniGgufShramba.PRIVZETA_VRATA
        LokalniGgufShramba.nastaviVrata(a, v)
        vrataVnos.setText(v.toString())
        stanjeMotorja.text = if (en) "Checking 127.0.0.1:$v ..." else "Preverjam 127.0.0.1:$v ..."
        Thread({
            val ok = runCatching {
                val c = URL("http://127.0.0.1:$v/v1/models").openConnection() as HttpURLConnection
                c.connectTimeout = 2_000
                c.readTimeout = 2_000
                c.requestMethod = "GET"
                val koda = c.responseCode
                c.disconnect()
                koda in 200..299
            }.getOrDefault(false)
            glavna.post {
                if (!a.isFinishing && !a.isDestroyed) {
                    stanjeMotorja.text = if (ok) {
                        if (en) "Local offline engine is ready on 127.0.0.1:$v." else "Lokalni offline motor je pripravljen na 127.0.0.1:$v."
                    } else {
                        if (en) "No local engine responding on 127.0.0.1:$v (start llama-server / PocketPal on port $v)."
                        else "Na 127.0.0.1:$v ni odziva lokalnega motorja (zaženi llama-server na vratih $v)."
                    }
                }
            }
        }, "lina-gguf-health").start()
    }

    private fun izberiGguf() {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        runCatching { a.startActivityForResult(i, ZAHTEVA_GGUF) }
    }

    fun obdelajUvoz(uri: Uri) {
        stanjeMotorja.text = if (en) "Importing and verifying GGUF header..." else "Uvažam in preverjam glavo GGUF ..."
        val jeEn = en
        Thread({
            val napaka = LokalniGgufShramba.uvoziIzUri(a, uri, jeEn)
            glavna.post {
                if (!a.isFinishing && !a.isDestroyed) {
                    stanjeMotorja.text = napaka ?: (if (jeEn) "GGUF model imported and verified." else "GGUF model je uvožen in preverjen.")
                    osvezi()
                }
            }
        }, "lina-gguf-import").start()
    }
}
