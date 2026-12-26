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
import org.json.JSONObject
import si.safeer.lina.R
import si.safeer.lina.samostojna.KatalogGguf
import si.safeer.lina.samostojna.OcenaVelikosti
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicInteger

/**
 * Nastavitve > Mozgani > Offline lokalni model (GGUF + RAM varovalo + lokalni motor na 127.0.0.1).
 * Navdih: off-grid-ai (OGAM, MIT) — prilagojeno za telefone z 6-12+ GB RAM (npr. Samsung S25: 3B-4B Q4_K_M).
 */
class LokalniGgufPogled(private val a: Activity, vsebnik: LinearLayout) {
    companion object {
        const val ZAHTEVA_GGUF = 7421
    }

    private val glavna = Handler(Looper.getMainLooper())
    private val preverbaRod = AtomicInteger(0)
    private val ramOpis = TextView(a, null, 0, R.style.Gw_Muted)
    private val stanjeMotorja = TextView(a, null, 0, R.style.Gw_Muted)
    private val seznam = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
    private val vrataVnos = EditText(a, null, 0, R.style.Gw_Field).apply {
        isFocusableInTouchMode = true
        inputType = InputType.TYPE_CLASS_NUMBER
        setText(LokalniGgufShramba.vrata(a).toString())
    }
    private val stikaloVgrajeni = CheckBox(a).apply {
        setTextAppearance(R.style.Gw_Body)
        isChecked = LokalniGgufShramba.vgrajeniMotorDovoljen(a)
        text = a.getString(R.string.gguf_builtin_allow)
        setOnCheckedChangeListener { _, vklop ->
            LokalniGgufShramba.nastaviVgrajeniMotorDovoljen(a, vklop)
            if (!vklop) VgrajeniLlamaMotor.sprosti()
        }
    }
    private val stikalo = CheckBox(a).apply {
        setTextAppearance(R.style.Gw_Body)
        isChecked = LokalniGgufShramba.samodejniPreklop(a)
        text = a.getString(R.string.gguf_fallback)
        setOnCheckedChangeListener { _, vklop -> LokalniGgufShramba.nastaviSamodejniPreklop(a, vklop) }
    }
    private val stikaloSodelovanje = CheckBox(a).apply {
        setTextAppearance(R.style.Gw_Body)
        isChecked = LokalniGgufShramba.samodejnoSodelovanje(a)
        text = a.getString(R.string.gguf_collaboration)
        setOnCheckedChangeListener { _, vklop -> LokalniGgufShramba.nastaviSamodejnoSodelovanje(a, vklop) }
    }
    @Volatile private var prenasam = false

    private fun dp(v: Int) = si.safeer.lina.vPx(v, a.resources.displayMetrics.density)

    init {
        val kartica = LinearLayout(a).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bg_panel)
            setPadding(dp(14), dp(14), dp(14), dp(14))
        }
        val lp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(14) }
        val vLp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }

        kartica.addView(TextView(a, null, 0, R.style.Gw_Heading).apply {
            text = a.getString(R.string.gguf_title)
        })
        kartica.addView(ramOpis, vLp)
        kartica.addView(stikaloVgrajeni, vLp)
        kartica.addView(stikalo, vLp)
        kartica.addView(stikaloSodelovanje, vLp)
        kartica.addView(TextView(a, null, 0, R.style.Gw_Muted).apply {
            text = a.getString(R.string.gguf_port_note)
        }, vLp)
        kartica.addView(vrataVnos, vLp)

        val gumbi = LinearLayout(a).apply { orientation = LinearLayout.HORIZONTAL }
        val shraniInPreveri = Button(a, null, 0, R.style.Gw_Button).apply {
            text = a.getString(R.string.gguf_check)
            setOnClickListener { preveriMotor() }
        }
        val uvozi = Button(a, null, 0, R.style.Gw_Button).apply {
            text = a.getString(R.string.gguf_import)
            setOnClickListener { izberiGguf() }
        }
        gumbi.addView(shraniInPreveri, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        gumbi.addView(uvozi, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(8) })
        kartica.addView(gumbi, vLp)
        val prenesiPriporocen = Button(a, null, 0, R.style.Gw_Button).apply {
            text = a.getString(R.string.gguf_download)
            setOnClickListener { prenesiPriporoceniModel() }
        }
        kartica.addView(prenesiPriporocen, vLp)
        kartica.addView(stanjeMotorja, vLp)
        kartica.addView(seznam, vLp)

        vsebnik.addView(kartica, lp)
        osvezi()
    }

    fun osvezi() {
        val profil = LokalniGgufShramba.ramProfil(a)
        ramOpis.text = a.getString(
            R.string.gguf_ram_fmt, profil.skupajMb / 1024, profil.prostoMb / 1024, profil.varnaMejaModelaMb,
            profil.priporoceniRazred, profil.priporoceniKvCache, profil.priporoceneNiti,
        )
        seznam.removeAllViews()
        val datoteke = LokalniGgufShramba.seznamDatotek(a)
        if (datoteke.isEmpty()) {
            val prip = KatalogGguf.priporoceniZa(profil).take(2).joinToString("\n") { "• ${it.ime} (~${a.getString(R.string.gguf_size_fmt, it.velikostMb)})" }
            seznam.addView(TextView(a, null, 0, R.style.Gw_Muted).apply {
                text = a.getString(R.string.gguf_empty_fmt, prip)
            })
        } else {
            for (d in datoteke) {
                val oznaka = a.getString(when {
                    !d.veljavnaGlava -> R.string.gguf_mark_header
                    d.ocena == OcenaVelikosti.VARNO -> R.string.gguf_mark_safe
                    d.ocena == OcenaVelikosti.OPOZORILO -> R.string.gguf_mark_tight
                    else -> R.string.gguf_mark_large
                })
                seznam.addView(TextView(a, null, 0, R.style.Gw_Body).apply {
                    text = "• ${d.ime} (${a.getString(R.string.gguf_size_fmt, d.velikostMb)} · $oznaka)"
                })
            }
        }
        val trditve = UcniGrafShramba(a).trditve()
        val steviloRaz = trditve.count { it.status == si.safeer.lina.samostojna.StatusZnanja.RAZUMLJENO }
        val steviloZmed = trditve.count { it.status == si.safeer.lina.samostojna.StatusZnanja.ZMEDA }
        seznam.addView(TextView(a, null, 0, R.style.Gw_Muted).apply {
            text = a.getString(R.string.gguf_graph_fmt, trditve.size, steviloRaz, steviloZmed)
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
    }

    private fun preveriMotor() {
        val v = vrataVnos.text.toString().trim().toIntOrNull()?.coerceIn(1024, 65535) ?: LokalniGgufShramba.PRIVZETA_VRATA
        LokalniGgufShramba.nastaviVrata(a, v)
        vrataVnos.setText(v.toString())
        val rod = preverbaRod.incrementAndGet()
        if (LokalniGgufShramba.vgrajeniMotorDovoljen(a)) {
            stanjeMotorja.text = a.getString(R.string.gguf_checking_builtin)
            Thread({
                val (_, opis) = VgrajeniLlamaMotor.preveriStanje(a)
                glavna.post {
                    if (preverbaRod.get() == rod && !a.isFinishing && !a.isDestroyed) {
                        stanjeMotorja.text = opis
                    }
                }
            }, "lina-gguf-health").start()
            return
        }
        stanjeMotorja.text = a.getString(R.string.gguf_checking_port_fmt, v)
        Thread({
            val (ok, zaznanModel) = runCatching {
                var c: HttpURLConnection? = null
                try {
                    c = (URL("http://127.0.0.1:$v/v1/models").openConnection() as HttpURLConnection).apply {
                        connectTimeout = 2_000
                        readTimeout = 2_000
                        requestMethod = "GET"
                    }
                    val koda = c.responseCode
                    if (koda !in 200..299) return@runCatching false to null
                    val telo = runCatching {
                        c.inputStream.bufferedReader().use { r ->
                            val sb = StringBuilder()
                            val buf = CharArray(4 * 1024)
                            while (sb.length < 16 * 1024) {
                                val n = r.read(buf, 0, minOf(buf.size, 16 * 1024 - sb.length))
                                if (n < 0) break
                                sb.append(buf, 0, n)
                            }
                            sb.toString()
                        }
                    }.getOrDefault("")
                    val modelId = runCatching {
                        JSONObject(telo).optJSONArray("data")?.optJSONObject(0)?.optString("id")?.trim()?.takeIf { it.isNotEmpty() }
                    }.getOrNull()
                    true to modelId
                } finally {
                    c?.disconnect()
                }
            }.getOrDefault(false to null)
            glavna.post {
                if (preverbaRod.get() == rod && !a.isFinishing && !a.isDestroyed) {
                    if (ok && zaznanModel != null) LokalniGgufShramba.nastaviIzbraniModel(a, zaznanModel)
                    stanjeMotorja.text = if (ok) {
                        val opisModela = zaznanModel?.let { " ($it)" } ?: ""
                        a.getString(R.string.gguf_ready_fmt, v, opisModela)
                    } else {
                        a.getString(R.string.gguf_no_response_fmt, v)
                    }
                }
            }
        }, "lina-gguf-health").start()
    }

    private fun prenesiPriporoceniModel() {
        if (prenasam) return
        val profil = LokalniGgufShramba.ramProfil(a)
        val model = KatalogGguf.priporoceniZa(profil).firstOrNull()
        if (model == null) {
            stanjeMotorja.text = a.getString(R.string.gguf_download_no_ram)
            return
        }
        prenasam = true
        stanjeMotorja.text = a.getString(R.string.gguf_downloading_fmt, model.ime, model.velikostMb)
        Thread({
            val napaka = LokalniGgufShramba.prenesiModel(
                a,
                model,
                onNapredek = { mb, skupaj ->
                    glavna.post {
                        if (!a.isFinishing && !a.isDestroyed) {
                            stanjeMotorja.text = a.getString(R.string.gguf_progress_fmt, model.ime, mb, skupaj)
                        }
                    }
                },
            )
            prenasam = false
            glavna.post {
                if (!a.isFinishing && !a.isDestroyed) {
                    stanjeMotorja.text = napaka ?: a.getString(R.string.gguf_downloaded_fmt, model.ime)
                    osvezi()
                }
            }
        }, "lina-gguf-download").start()
    }

    private fun izberiGguf() {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        runCatching { a.startActivityForResult(i, ZAHTEVA_GGUF) }
    }

    fun obdelajUvoz(uri: Uri) {
        stanjeMotorja.text = a.getString(R.string.gguf_importing)
        Thread({
            val napaka = LokalniGgufShramba.uvoziIzUri(a, uri)
            glavna.post {
                if (!a.isFinishing && !a.isDestroyed) {
                    stanjeMotorja.text = napaka ?: a.getString(R.string.gguf_imported)
                    osvezi()
                }
            }
        }, "lina-gguf-import").start()
    }
}
