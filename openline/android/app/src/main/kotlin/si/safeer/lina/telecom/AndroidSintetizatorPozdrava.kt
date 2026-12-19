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
 * pozdravi model kot prej. Klic je blokirajoc (ozadna nit med zvonjenjem).
 */
class AndroidSintetizatorPozdrava(private val context: Context) : SintetizatorPozdrava {
    private fun brez(razlog: String): ByteArray? { Log.i("LinaPozdrav", "lokalni pozdrav ni na voljo: $razlog"); return null }

    override fun sintetiziraj(besedilo: String): ByteArray? {
        val pripravljen = CountDownLatch(1)
        var uspeh = false
        val tts = TextToSpeech(context.applicationContext) { stanje -> uspeh = stanje == TextToSpeech.SUCCESS; pripravljen.countDown() }
        val datoteka = File.createTempFile("pozdrav", ".wav", context.cacheDir)
        try {
            if (!pripravljen.await(5, TimeUnit.SECONDS)) return brez("govorni motor se ni zagnal v 5 s")
            if (!uspeh) return brez("govorni motor ni na voljo")
            val sl = Locale("sl", "SI")
            val jezik = tts.setLanguage(sl)
            if (jezik == TextToSpeech.LANG_MISSING_DATA || jezik == TextToSpeech.LANG_NOT_SUPPORTED) return brez("motor nima slovenscine")
            val glas = tts.voices?.filter {
                it.locale.language == "sl" && !it.isNetworkConnectionRequired &&
                    !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) // brez omrezja in ze preneseno
            }?.maxByOrNull { it.quality } ?: return brez("ni slovenskega glasu, ki dela brez omrezja")
            if (tts.setVoice(glas) != TextToSpeech.SUCCESS) return brez("glasu ni bilo mogoce nastaviti")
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
            runCatching { tts.shutdown() }
            runCatching { datoteka.delete() }
        }
    }
}
