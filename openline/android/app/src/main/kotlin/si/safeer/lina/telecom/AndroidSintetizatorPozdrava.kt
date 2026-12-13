package si.safeer.lina.telecom

import android.content.Context
import android.os.Bundle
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
    override fun sintetiziraj(besedilo: String): ByteArray? {
        val pripravljen = CountDownLatch(1)
        var uspeh = false
        val tts = TextToSpeech(context.applicationContext) { stanje -> uspeh = stanje == TextToSpeech.SUCCESS; pripravljen.countDown() }
        val datoteka = File.createTempFile("pozdrav", ".wav", context.cacheDir)
        try {
            if (!pripravljen.await(5, TimeUnit.SECONDS) || !uspeh) return null
            val sl = Locale("sl", "SI")
            val jezik = tts.setLanguage(sl)
            if (jezik == TextToSpeech.LANG_MISSING_DATA || jezik == TextToSpeech.LANG_NOT_SUPPORTED) return null
            val glas = tts.voices?.filter { it.locale.language == "sl" && !it.isNetworkConnectionRequired }
                ?.minByOrNull { it.quality.let { q -> -q } } ?: return null
            if (tts.setVoice(glas) != TextToSpeech.SUCCESS) return null
            val konec = CountDownLatch(1)
            var napaka = false
            tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) { konec.countDown() }
                @Deprecated("API") override fun onError(utteranceId: String?) { napaka = true; konec.countDown() }
                override fun onError(utteranceId: String?, errorCode: Int) { napaka = true; konec.countDown() }
            })
            if (tts.synthesizeToFile(besedilo, Bundle(), datoteka, "pozdrav") != TextToSpeech.SUCCESS) return null
            if (!konec.await(15, TimeUnit.SECONDS) || napaka) return null
            return wavVPcm16k(datoteka.readBytes())
        } catch (e: Exception) {
            return null
        } finally {
            runCatching { tts.shutdown() }
            runCatching { datoteka.delete() }
        }
    }
}
