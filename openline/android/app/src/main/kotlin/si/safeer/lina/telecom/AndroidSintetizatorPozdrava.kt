package si.safeer.lina.telecom

import android.content.Context
import android.os.Bundle
import android.util.Log
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import si.safeer.lina.samostojna.SintetizatorPozdrava
import si.safeer.lina.samostojna.wavVPcm16k
import java.io.File
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Lokalna sinteza pozdrava s sistemskim glasom telefona (lastnik 13. 12. 2026). Uporabi SAMO glas, ki ne potrebuje omrezja
 * (isNetworkConnectionRequired = false): besedilo pozdrava ne zapusti telefona. Brez takega glasu za slovenscino vrne null in
 * pozdravi model kot prej. Klic je blokirajoc (ozadna nit med zvonjenjem ali klicem). Motor ostane odprt do [koncaj]: zagon traja, klicatelj
 * pa caka na vsako poved.
 */
class AndroidSintetizatorPozdrava(private val context: Context, private val rezerva: String? = null) : SintetizatorPozdrava {
    private var motor: TextToSpeech? = null
    private var motorJeRezerva = false
    /** Privzetemu motorju sinteza ni uspela: naslednji poskus zacne z [rezerva]. */
    private var najprejRezerva = false

    private fun <T> brez(razlog: String): T? { Log.i("LinaPozdrav", "lokalni pozdrav ni na voljo: $razlog"); return null }

    @Synchronized
    override fun koncaj() { runCatching { motor?.shutdown() }; motor = null }

    @Synchronized
    override fun sintetiziraj(besedilo: String): ByteArray? {
        val tts = motor ?: odpri()?.also { motor = it } ?: return null
        // motor, ki ni uspel, je lahko pokvarjen: naslednja poved dobi novega
        return izreci(tts, besedilo) ?: null.also { najprejRezerva = rezerva != null && !motorJeRezerva; koncaj() }
    }

    /** Privzeti motor telefona (null); ce nima slovenskega glasu brez omrezja ali mu sinteza ni uspela, se [rezerva] (samo tretja pot). */
    private fun odpri(): TextToSpeech? {
        val vrsta = if (rezerva == null) listOf(null) else if (najprejRezerva) listOf(rezerva, null) else listOf(null, rezerva)
        for (ime in vrsta) odpri(ime)?.let { motorJeRezerva = ime != null; return it }
        return null
    }

    private fun odpri(ime: String?): TextToSpeech? {
        val pripravljen = CountDownLatch(1)
        var uspeh = false
        val obZagonu = TextToSpeech.OnInitListener { stanje -> uspeh = stanje == TextToSpeech.SUCCESS; pripravljen.countDown() }
        val tts = if (ime == null) TextToSpeech(context.applicationContext, obZagonu) else TextToSpeech(context.applicationContext, obZagonu, ime)
        val razlog = try {
            if (!pripravljen.await(5, TimeUnit.SECONDS)) "govorni motor se ni zagnal v 5 s"
            else if (!uspeh) "govorni motor ni na voljo"
            else nastaviGlas(tts) ?: return tts
        } catch (e: Exception) {
            "izjema ${e.javaClass.simpleName}"
        }
        runCatching { tts.shutdown() }
        return brez(razlog)
    }

    /** null = slovenski glas je nastavljen, sicer razlog, zakaj ga ni. */
    private fun nastaviGlas(tts: TextToSpeech): String? {
        val jezik = tts.setLanguage(Locale("sl", "SI"))
        if (jezik == TextToSpeech.LANG_MISSING_DATA || jezik == TextToSpeech.LANG_NOT_SUPPORTED) return "motor nima slovenscine"
        val glas = tts.voices?.filter {
            it.locale.language == "sl" && !it.isNetworkConnectionRequired &&
                !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) // brez omrezja in ze preneseno
        }?.maxByOrNull { it.quality } ?: return "ni slovenskega glasu, ki dela brez omrezja"
        return if (tts.setVoice(glas) == TextToSpeech.SUCCESS) null else "glasu ni bilo mogoce nastaviti"
    }

    private fun izreci(tts: TextToSpeech, besedilo: String): ByteArray? {
        var datoteka: File? = null
        try {
            datoteka = File.createTempFile("pozdrav", ".wav", context.cacheDir)
            val konec = CountDownLatch(1)
            var napaka = false
            tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) { konec.countDown() }
                @Deprecated("API") override fun onError(utteranceId: String?) { napaka = true; konec.countDown() }
                override fun onError(utteranceId: String?, errorCode: Int) { napaka = true; konec.countDown() }
            })
            if (tts.synthesizeToFile(besedilo, Bundle(), datoteka, "pozdrav") != TextToSpeech.SUCCESS) return brez("sinteza ni stekla")
            if (!konec.await(15, TimeUnit.SECONDS) || napaka) return brez("sinteza ni uspela v 15 s")
            val pcm = wavVPcm16k(datoteka.readBytes()) ?: return brez("izhod sinteze ni berljiv WAV")
            Log.i("LinaPozdrav", "lokalni pozdrav pripravljen (${pcm.size / 32} ms zvoka)")
            return pcm
        } catch (e: Exception) {
            return brez("izjema ${e.javaClass.simpleName}")
        } finally {
            runCatching { datoteka?.delete() }
        }
    }

    companion object {
        /** Glas za tretjo pot in njen samopreizkus; pozdrav poti Gemini ostane pri privzetem motorju (lastnik 13. 12. 2026). */
        fun zaTretjoPot(context: Context) = AndroidSintetizatorPozdrava(context, "com.google.android.tts")
    }
}
