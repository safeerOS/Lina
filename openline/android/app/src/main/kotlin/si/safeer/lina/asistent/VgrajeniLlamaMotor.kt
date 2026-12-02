package si.safeer.lina.asistent

import android.content.Context
import dev.ffmpegkit.llama.Llama
import dev.ffmpegkit.llama.LlamaConfig
import dev.ffmpegkit.llama.LlamaModel
import kotlinx.coroutines.runBlocking
import si.safeer.lina.samostojna.PonudnikOdjemalec
import si.safeer.lina.samostojna.Rezultat
import si.safeer.lina.samostojna.Sporocilo
import java.io.File

/**
 * Vgrajeni nativni lokalni motor llama.cpp (arm64-v8a, MIT) za samostojno poganjanje .gguf datotek v zasebni mapi Line.
 * - Tece SAMO, ce uporabnik izrecno vklopi stikalo [LokalniGgufShramba.vgrajeniMotorDovoljen].
 * - Ob izklopu stikala takoj sprosti model iz RAM ([sprosti]).
 * - Strogo samo za asistentko (nikoli dostopno tajnici / klicem); brez priponk.
 */
object VgrajeniLlamaMotor {
    private val zaklep = Any()
    private var nalozenModel: LlamaModel? = null
    private var nalozenaPot: String? = null

    fun sprosti() = synchronized(zaklep) {
        nalozenModel?.let { m -> runCatching { Llama.releaseModel(m) } }
        nalozenModel = null
        nalozenaPot = null
    }

    /** Preveri, ali je nativna knjiznica nalozena in ali obstaja veljavna .gguf datoteka znotraj RAM varovala. */
    fun preveriStanje(c: Context, en: Boolean = false): Pair<Boolean, String> {
        if (!LokalniGgufShramba.vgrajeniMotorDovoljen(c)) {
            return false to (if (en) "Built-in local llama.cpp engine is disabled (turn on the toggle above)."
            else "Vgrajeni lokalni motor llama.cpp je izklopljen (vklopi zgornje stikalo).")
        }
        val datoteka = LokalniGgufShramba.aktivnaDatotekaGguf(c)
            ?: return false to (if (en) "No valid .gguf file within safe RAM limit found in storage."
            else "V shrambi ni veljavne .gguf datoteke znotraj varne meje RAM.")
        val infoOk = runCatching { Llama.getSystemInfo().isNotBlank() }.getOrDefault(false)
        if (!infoOk) {
            return false to (if (en) "Native llama.cpp library is not available on this device ABI."
            else "Nativna knjižnica llama.cpp ni na voljo za arhitekturo te naprave.")
        }
        val mb = (datoteka.length() / (1024L * 1024L)).coerceAtLeast(1L)
        return true to (if (en) "Built-in llama.cpp engine ready: ${datoteka.name} ($mb MB, on-device ARM64)."
        else "Vgrajeni motor llama.cpp je pripravljen: ${datoteka.name} ($mb MB, lokalno ARM64).")
    }

    fun odjemalec(c: Context): PonudnikOdjemalec = object : PonudnikOdjemalec {
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
            if (!LokalniGgufShramba.vgrajeniMotorDovoljen(c)) {
                sprosti()
                return Rezultat.Napaka(null, "Vgrajeni lokalni motor je izklopljen.")
            }
            if (zgodovina.any { it.priponke.isNotEmpty() }) {
                return Rezultat.Napaka(null, "Lokalni offline model ne podpira priponk (slike/PDF).")
            }
            val datoteka = LokalniGgufShramba.aktivnaDatotekaGguf(c)
                ?: return Rezultat.Napaka(null, "Ni prenesenega veljavnega .gguf modela znotraj varne meje RAM.")
            return izvedi(c, datoteka, zgodovina, sistemsko)
        }
    }

    /** Dinamicni lokalni odjemalec: ce je vgrajeni llama.cpp vklopljen, uporabi njega, sicer loopback rezervo. */
    fun izbirniOdjemalec(c: Context, rezervni: PonudnikOdjemalec): PonudnikOdjemalec {
        val vgrajeni = odjemalec(c)
        return object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat =
                if (LokalniGgufShramba.vgrajeniMotorDovoljen(c)) vgrajeni.poslji(zgodovina, sistemsko)
                else rezervni.poslji(zgodovina, sistemsko)
        }
    }

    private fun izvedi(c: Context, datoteka: File, zgodovina: List<Sporocilo>, sistemsko: String): Rezultat = synchronized(zaklep) {
        if (!LokalniGgufShramba.vgrajeniMotorDovoljen(c)) {
            sprosti()
            return Rezultat.Napaka(null, "Vgrajeni lokalni motor je izklopljen.")
        }
        val pot = datoteka.absolutePath
        val profil = LokalniGgufShramba.ramProfil(c)
        val model = try {
            if (nalozenModel != null && nalozenaPot == pot && nalozenModel?.isLoaded == true) {
                nalozenModel!!
            } else {
                sprosti()
                val cfg = LlamaConfig(
                    contextSize = 2048,
                    threads = profil.priporoceneNiti.coerceIn(2, 6),
                    gpuLayers = 0,
                    temperature = 0.25f,
                    topP = 0.9f,
                    topK = 40,
                    seed = -1,
                )
                runBlocking { Llama.loadModel(pot, cfg) }.also {
                    nalozenModel = it
                    nalozenaPot = pot
                }
            }
        } catch (t: Throwable) {
            sprosti()
            return Rezultat.Napaka(null, "Nalaganje lokalnega modela ni uspelo (${t.javaClass.simpleName}).")
        }

        val poziv = zgodovina.takeLast(8).joinToString("\n") { s ->
            val vloga = if (s.vloga == "model") "Asistentka" else "Uporabnik"
            "$vloga: ${s.besedilo.take(1_500)}"
        }
        val skrajsanoSistemsko = sistemsko.take(1_200)
        return try {
            val res = runBlocking { Llama.complete(model, skrajsanoSistemsko, poziv, 512) }
            val besedilo = res.text.trim()
            if (besedilo.isEmpty()) Rezultat.Napaka(null, "Lokalni model je vrnil prazen odgovor.")
            else Rezultat.Besedilo(besedilo, odrezano = false)
        } catch (t: Throwable) {
            Rezultat.Napaka(null, "Napaka lokalnega motorja (${t.javaClass.simpleName}).")
        }
    }
}
