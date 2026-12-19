package si.safeer.lina.asistent

import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/**
 * Glas odgovorov med neprekinjenim poslusanjem (lastnik 17. 12. 2026): Lina odgovor prebere na glas s sistemskim govornim motorjem.
 * Jezik [jezik] (klicatelj: sl-SI), ce ga motor ima, sicer privzeti jezik motorja; ce ima jezik glas brez omrezja, ima ta prednost.
 * [naKoncu] se poklice na glavni niti, ko je izgovorjeno vse v vrsti (ali motorja ni), da klicatelj spet vklopi mikrofon.
 * Vse metode na glavni niti.
 */
class GlasOdgovorov(c: Context, private val jezik: Locale, private val naKoncu: () -> Unit) {
    private val glavna = Handler(Looper.getMainLooper())
    /** null = motor se zaganja, true = pripravljen, false = ga ni. */
    private var pripravljen: Boolean? = null
    private val cakajoca = mutableListOf<String>()
    private var vTeku = 0
    private var stevec = 0
    private var zaprt = false

    private val tts: TextToSpeech = TextToSpeech(c.applicationContext) { stanje -> glavna.post { obZagonu(stanje == TextToSpeech.SUCCESS) } }

    /** Ali Lina ta hip govori ali ima kaj v vrsti (takrat mikrofon ne poslusa, da ne slisi sebe). */
    fun govori(): Boolean = vTeku > 0 || (pripravljen == null && cakajoca.isNotEmpty())

    fun povej(besedilo: String) {
        val b = besedilo.trim()
        if (b.isEmpty() || zaprt || pripravljen == false) return
        if (pripravljen == null) { cakajoca += b; return }
        izgovori(b)
    }

    /** Prekine govor in izprazni vrsto (konec poslusanja). [naKoncu] se ne poklice. */
    fun utihni() {
        cakajoca.clear()
        vTeku = 0
        stevec++ // zamujeni onDone starih izrekov se prezrejo
        runCatching { tts.stop() }
    }

    fun zapri() {
        zaprt = true
        utihni()
        runCatching { tts.shutdown() }
    }

    private fun obZagonu(uspeh: Boolean) {
        if (zaprt) return
        pripravljen = uspeh
        if (uspeh) {
            val r = tts.setLanguage(jezik)
            if (r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED) {
                runCatching {
                    tts.voices?.filter { it.locale.language == jezik.language && !it.isNetworkConnectionRequired &&
                        !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) }?.maxByOrNull { it.quality }?.let { tts.setVoice(it) }
                }
            }
            tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) { glavna.post { koncan(utteranceId) } }
                @Deprecated("API") override fun onError(utteranceId: String?) { glavna.post { koncan(utteranceId) } }
                override fun onError(utteranceId: String?, errorCode: Int) { glavna.post { koncan(utteranceId) } }
            })
        }
        val vrsta = cakajoca.toList()
        cakajoca.clear()
        if (uspeh) vrsta.forEach { izgovori(it) }
        if (vTeku == 0) naKoncu()
    }

    private fun izgovori(b: String) {
        val id = "lina-$stevec-${vTeku + 1}"
        val besedilo = b.take(TextToSpeech.getMaxSpeechInputLength() - 1)
        if (tts.speak(besedilo, TextToSpeech.QUEUE_ADD, Bundle(), id) == TextToSpeech.SUCCESS) vTeku++
    }

    private fun koncan(id: String?) {
        // izrek pred utihni(): ne steje vec
        if (id == null || !id.startsWith("lina-$stevec-") || vTeku == 0) return
        vTeku--
        if (vTeku == 0 && !zaprt) naKoncu()
    }
}
