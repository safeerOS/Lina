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
    private val en get() = a.resources.configuration.locales[0]?.language == "en"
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
        text = if (en) "Allow built-in local llama.cpp engine (runs downloaded .gguf on phone)" else "Dovoli vgrajeni lokalni motor llama.cpp (poganja prenesen .gguf na telefonu)"
        setOnCheckedChangeListener { _, vklop ->
            LokalniGgufShramba.nastaviVgrajeniMotorDovoljen(a, vklop)
            if (!vklop) VgrajeniLlamaMotor.sprosti()
        }
    }
    private val stikalo = CheckBox(a).apply {
        setTextAppearance(R.style.Gw_Body)
        isChecked = LokalniGgufShramba.samodejniPreklop(a)
        text = if (en) "Automatic offline fallback (when internet is unavailable)" else "Samodejni offline preklop (ob izpadu interneta)"
        setOnCheckedChangeListener { _, vklop -> LokalniGgufShramba.nastaviSamodejniPreklop(a, vklop) }
    }
    private val stikaloSodelovanje = CheckBox(a).apply {
        setTextAppearance(R.style.Gw_Body)
        isChecked = LokalniGgufShramba.samodejnoSodelovanje(a)
        text = if (en) "Multi-model collaboration online & local (API + GGUF)" else "Samodejno sodelovanje modelov (zunanji API + lokalni)"
        setOnCheckedChangeListener { _, vklop -> LokalniGgufShramba.nastaviSamodejnoSodelovanje(a, vklop) }
    }
    @Volatile private var prenasam = false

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
        kartica.addView(stikaloVgrajeni, vLp)
        kartica.addView(stikalo, vLp)
        kartica.addView(stikaloSodelovanje, vLp)
        kartica.addView(TextView(a, null, 0, R.style.Gw_Muted).apply {
            text = if (en) "Local on-device llama.cpp port (127.0.0.1 only; external llama-server uses the model it loaded, imported .gguf files are verified in Lina's private storage):"
            else "Lokalna vrata motorja llama.cpp na telefonu (samo 127.0.0.1; zunanji llama-server uporablja svoj naloženi model, uvožene .gguf datoteke pa se preverijo v zasebni shrambi Line):"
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
        val prenesiPriporocen = Button(a, null, 0, R.style.Gw_Button).apply {
            text = if (en) "Auto-download recommended .gguf" else "Samodejno prenesi priporočen .gguf"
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
        val trditve = UcniGrafShramba(a).trditve()
        val steviloRaz = trditve.count { it.status == si.safeer.lina.samostojna.StatusZnanja.RAZUMLJENO }
        val steviloZmed = trditve.count { it.status == si.safeer.lina.samostojna.StatusZnanja.ZMEDA }
        seznam.addView(TextView(a, null, 0, R.style.Gw_Muted).apply {
            text = if (en) "Learning knowledge graph: ${trditve.size} propositions ($steviloRaz understood, $steviloZmed to clarify)."
            else "Trajni graf znanja (učenje): ${trditve.size} trditev ($steviloRaz razumljenih, $steviloZmed za pojasnilo)."
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
    }

    private fun preveriMotor() {
        val v = vrataVnos.text.toString().trim().toIntOrNull()?.coerceIn(1024, 65535) ?: LokalniGgufShramba.PRIVZETA_VRATA
        LokalniGgufShramba.nastaviVrata(a, v)
        vrataVnos.setText(v.toString())
        val rod = preverbaRod.incrementAndGet()
        val jeEn = en
        if (LokalniGgufShramba.vgrajeniMotorDovoljen(a)) {
            stanjeMotorja.text = if (jeEn) "Checking built-in llama.cpp engine..." else "Preverjam vgrajeni motor llama.cpp ..."
            Thread({
                val (_, opis) = VgrajeniLlamaMotor.preveriStanje(a, jeEn)
                glavna.post {
                    if (preverbaRod.get() == rod && !a.isFinishing && !a.isDestroyed) {
                        stanjeMotorja.text = opis
                    }
                }
            }, "lina-gguf-health").start()
            return
        }
        stanjeMotorja.text = if (jeEn) "Checking 127.0.0.1:$v ..." else "Preverjam 127.0.0.1:$v ..."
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
                        if (jeEn) "Local offline engine is ready on 127.0.0.1:$v$opisModela."
                        else "Lokalni offline motor je pripravljen na 127.0.0.1:$v$opisModela."
                    } else {
                        if (jeEn) "No local engine responding on 127.0.0.1:$v (start llama-server / PocketPal on port $v)."
                        else "Na 127.0.0.1:$v ni odziva lokalnega motorja (zaženi llama-server na vratih $v)."
                    }
                }
            }
        }, "lina-gguf-health").start()
    }

    private fun prenesiPriporoceniModel() {
        if (prenasam) return
        val profil = LokalniGgufShramba.ramProfil(a)
        val model = KatalogGguf.priporoceniZa(profil).firstOrNull()
        val jeEn = en
        if (model == null) {
            stanjeMotorja.text = if (jeEn) "Not enough free RAM right now for a recommended .gguf download."
            else "Trenutno ni dovolj prostega RAM za prenos priporočenega .gguf modela."
            return
        }
        prenasam = true
        stanjeMotorja.text = if (jeEn) "Downloading ${model.ime} (~${model.velikostMb} MB)..."
        else "Prenašam ${model.ime} (~${model.velikostMb} MB) ..."
        Thread({
            val napaka = LokalniGgufShramba.prenesiModel(
                a,
                model,
                onNapredek = { mb, skupaj ->
                    glavna.post {
                        if (!a.isFinishing && !a.isDestroyed) {
                            stanjeMotorja.text = if (jeEn) "Downloading ${model.ime}: $mb / $skupaj MB ..."
                            else "Prenašam ${model.ime}: $mb / $skupaj MB ..."
                        }
                    }
                },
                en = jeEn,
            )
            prenasam = false
            glavna.post {
                if (!a.isFinishing && !a.isDestroyed) {
                    stanjeMotorja.text = napaka ?: (if (jeEn) "${model.ime} downloaded and verified." else "${model.ime} je prenesen in preverjen.")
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
