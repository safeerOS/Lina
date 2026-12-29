package si.safeer.lina.audio

import android.annotation.TargetApi
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.media.AudioFormat
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import si.safeer.lina.protocol.MediaStream
import si.safeer.lina.samostojna.live.VodenjeRazpoznave

/**
 * Googlova razpoznava govora v telefonu za tretjo glasovno pot (lastnik jo je dovolil 28. 12. 2026). Tece v zvocni lupini, ker klicatelja slisi
 * samo ona; zvok dobi po cevi in mikrofona ne odpre. Vedno ta storitev: privzeta razpoznava telefona je lahko tuja.
 */
@TargetApi(Build.VERSION_CODES.TIRAMISU)
internal class GooglovaRazpoznava private constructor(private val context: Context) : VodenjeRazpoznave.Motor {
    // SpeechRecognizer sme klicati samo glavna nit; njena zanka tece v ShellServerMain
    private val nit = Handler(Looper.getMainLooper())

    override fun kasneje(ms: Long, opravilo: () -> Unit) { nit.postDelayed(opravilo, ms) }

    /** Storitve ni ali pa ni ne sistemska ne iz trgovine Play: samo ime paketa ne dokaze, komu gre klicateljev glas. */
    override fun manjka(): Boolean = runCatching {
        val pm = context.packageManager
        pm.getServiceInfo(STORITEV, 0).applicationInfo.flags and ApplicationInfo.FLAG_SYSTEM == 0 &&
            pm.getInstallSourceInfo(PAKET).installingPackageName != "com.android.vending"
    }.getOrDefault(true)

    override fun odpri(dogodki: VodenjeRazpoznave.Dogodki): VodenjeRazpoznave.Seja {
        val (bere, pise) = ParcelFileDescriptor.createPipe()
        val izhod = ParcelFileDescriptor.AutoCloseOutputStream(pise)
        var razpoznava: SpeechRecognizer? = null
        val seja = object : VodenjeRazpoznave.Seja {
            override val zvok = izhod
            override fun zapri() {
                runCatching { razpoznava?.destroy() }
                runCatching { izhod.close() }
                runCatching { bere.close() }
            }
        }
        try {
            val r = SpeechRecognizer.createSpeechRecognizer(context, STORITEV).also { razpoznava = it }
            r.setRecognitionListener(Poslusalec(dogodki))
            r.startListening(
                Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "sl-SI")
                    .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    // brez odsekov se seja konca po vsakem izreku
                    .putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE)
                    .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, bere)
                    .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
                    .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
                    .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, MediaStream.SAMPLE_RATE),
            )
        } catch (e: Exception) {
            seja.zapri()
            throw e
        }
        return seja
    }

    private class Poslusalec(private val dogodki: VodenjeRazpoznave.Dogodki) : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) = dogodki.pripravljena()
        override fun onPartialResults(partialResults: Bundle?) = prepis(partialResults, koncno = false)
        override fun onSegmentResults(segmentResults: Bundle) = prepis(segmentResults, koncno = true)
        override fun onEndOfSegmentedSession() = dogodki.konec("konec seje")
        override fun onResults(results: Bundle?) { prepis(results, koncno = true); dogodki.konec("konec seje") }
        override fun onError(error: Int) = dogodki.konec("napaka $error")
        override fun onBeginningOfSpeech() = Unit
        override fun onEndOfSpeech() = Unit
        override fun onRmsChanged(rmsdB: Float) = Unit
        override fun onBufferReceived(buffer: ByteArray?) = Unit
        override fun onEvent(eventType: Int, params: Bundle?) = Unit

        private fun prepis(b: Bundle?, koncno: Boolean) =
            dogodki.besedilo(b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty(), koncno)
    }

    companion object {
        private const val PAKET = "com.google.android.tts"
        private val STORITEV = ComponentName(PAKET, "com.google.android.apps.speech.tts.googletts.service.GoogleTTSRecognitionService")

        /** null = telefon zvoka iz programa ne zna razpoznati (Android do 12) ali lupina nima okolja. */
        fun motor(context: Context?): VodenjeRazpoznave.Motor? =
            if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) GooglovaRazpoznava(context) else null
    }
}
