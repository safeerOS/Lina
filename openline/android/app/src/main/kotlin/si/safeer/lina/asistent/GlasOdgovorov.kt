package si.safeer.lina.asistent

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import si.safeer.lina.samostojna.GLAS_MODEL
import si.safeer.lina.samostojna.GLAS_MODEL_PREDOGLED
import si.safeer.lina.samostojna.GoogleZetonOsvezevalnik
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.VrstaGovora
import si.safeer.lina.samostojna.pcmIzOdgovoraGlasu
import si.safeer.lina.samostojna.zahtevaGlasuKljuc
import si.safeer.lina.samostojna.zahtevaGlasuVertex

/**
 * Glas odgovorov med neprekinjenim poslusanjem (lastnik 17. 12. 2026). Od 20. 12. 2026 (»glas kot tajnica«) govori z Gemini TTS Kore
 * kot tajnica na racunalniku: prijava Google (Vertex, kot glas.ts), sicer kljuc Gemini; ob vsaki napaki (ni kljuca, omrezje, rok 6 s,
 * napacna oblika, predvajanje) ta odgovor pove sistemski govorni motor ([jezik], klicatelj: sl-SI).
 * [naKoncu] se poklice na glavni niti, ko je izgovorjeno vse v vrsti, da klicatelj spet vklopi mikrofon. Vse metode na glavni niti.
 */
class GlasOdgovorov(c: Context, jezik: Locale, naKoncu: () -> Unit) {
    private val ctx = c.applicationContext
    private val glavna = Handler(Looper.getMainLooper())
    /** Konec odgovora, ki ga ta hip govori sistemski motor (rezerva); naKoncu motorja brez tega (npr. ob zagonu) se prezre. */
    private var koncajRezervo: (() -> Unit)? = null
    private val sistemski = SistemskiGlas(ctx, jezik) { koncajRezervo?.also { koncajRezervo = null }?.invoke() }
    @Volatile private var sled: AudioTrack? = null
    private val google by lazy { GoogleZetonOsvezevalnik(SkupniKljuci.shrambaZaPonudnika(ctx, Ponudnik.VERTEX), AndroidPrenos()) }
    // ~16 s PCM v base64 je ze 1 MB: odgovor glasu ima vecjo mejo, da daljsa poved ne konca v rezervi
    private val prenos = AndroidPrenos(meja = 4 * 1024 * 1024)

    private val vrsta = VrstaGovora(
        sinteza = ::sintetiziraj,
        vOzadju = { delo, naprej -> Thread({ val pcm = delo(); glavna.post { naprej(pcm) } }, "lina-glas").start() },
        zakasni = { ms, f -> glavna.postDelayed(f, ms) },
        predvajaj = ::predvajaj,
        rezerva = { b, konec ->
            koncajRezervo = konec
            if (!sistemski.povej(b)) { koncajRezervo = null; konec() }
        },
        naKoncu = naKoncu,
    )

    /** Ali Lina ta hip govori ali ima kaj v vrsti (takrat mikrofon ne poslusa, da ne slisi sebe); tudi med pripravo glasu. */
    fun govori(): Boolean = vrsta.govori()

    fun povej(besedilo: String) = vrsta.povej(besedilo)

    /** Takoj tiho (Kore in sistemski motor), vrsta prazna. [naKoncu] se ne poklice. */
    fun utihni() {
        vrsta.utihni()
        koncajRezervo = null
        ustaviSled()
        sistemski.utihni()
    }

    fun zapri() {
        vrsta.zapri()
        koncajRezervo = null
        ustaviSled()
        sistemski.zapri()
    }

    /** Delovna nit: PCM za eno poved ali null. Kljuc in zeton samo v glavi; nic se ne zapise v dnevnik. */
    private fun sintetiziraj(besedilo: String): ByteArray? {
        // najprej kljuc Gemini (oba imena modela), prijava Google (Vertex, kot glas.ts) sele, ce kljuca ni ali ne odgovori
        val zahteve = sequence {
            val k = runCatching { SkupniKljuci.shrambaZaPonudnika(ctx, Ponudnik.GEMINI).preberi()?.izpostavi() }.getOrNull()
            if (k != null) for (m in listOf(GLAS_MODEL, GLAS_MODEL_PREDOGLED)) zahtevaGlasuKljuc(k, besedilo, m)?.let { yield(it) }
            val projekt = runCatching { GoogleShramba(ctx).projekt() }.getOrNull()
            if (projekt != null) runCatching { google.zeton() }.getOrNull()?.let { z -> zahtevaGlasuVertex(projekt, z, besedilo)?.let { yield(it) } }
        }
        // shortcut: neuspela pot se poskusi pri vsaki povedi znova; ce bo pogosto, si zapomni mrtvo pot za sejo
        for (z in zahteve) {
            val o = runCatching { prenos.post(z.url, z.glave, z.telo, ROK_MS) }.getOrNull() ?: continue
            if (o.koda in 200..299) pcmIzOdgovoraGlasu(o.telo)?.let { return it }
        }
        return null
    }

    /** Glavna nit: predvajanje PCM 16-bit mono 24 kHz; [konec] na glavni niti, ko je zvok odigran (ne ob koncu pisanja).
     *  false (rezerva s sistemskim glasom) samo, ce sledi ni mogoce zgraditi; napaka med play/write samo konca poved. */
    private fun predvajaj(pcm: ByteArray, konec: () -> Unit): Boolean {
        ustaviSled()
        val t = runCatching {
            AudioTrack.Builder()
                // ista uporaba kot sistemski govorni motor (glasnost predstavnosti)
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setAudioFormat(AudioFormat.Builder().setSampleRate(HZ).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setBufferSizeInBytes(maxOf(AudioTrack.getMinBufferSize(HZ, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), HZ))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        }.getOrNull() ?: return false
        if (t.state != AudioTrack.STATE_INITIALIZED) { t.release(); return false }
        sled = t
        Thread({
            try {
                t.play()
                var i = 0
                // po kosih: utihni (pause + flush) ustavi zanko pri naslednjem kosu
                while (i < pcm.size && sled === t) {
                    val n = t.write(pcm, i, minOf(KOS, pcm.size - i))
                    if (n <= 0) break
                    i += n
                }
                val okvirjev = pcm.size / 2
                val rok = System.currentTimeMillis() + 2_000
                while (sled === t && t.playbackHeadPosition < okvirjev && System.currentTimeMillis() < rok) Thread.sleep(30)
            } catch (_: Exception) {
                // shortcut: napaka med predvajanjem poved izpusti (mikrofon se odpre), brez rezerve; ce bo pogosto, poklici rezervo
            } finally {
                runCatching { t.release() }
            }
            glavna.post { if (sled === t) { sled = null; konec() } }
        }, "lina-glas-predvajanje").start()
        return true
    }

    /** Takoj tiho; sled sprosti nit predvajanja. */
    private fun ustaviSled() {
        val t = sled ?: return
        sled = null
        runCatching { t.pause(); t.flush() }
    }

    private companion object {
        const val HZ = 24_000
        const val KOS = 4_800
        const val ROK_MS = 6_000L
    }
}

/**
 * Sistemski govorni motor (rezerva glasu Kore). Jezik [jezik], ce ga motor ima, sicer privzeti; ce ima jezik glas brez omrezja, ima ta prednost.
 * [naKoncu] se poklice na glavni niti, ko je izgovorjeno vse v vrsti (ali motorja ni). Vse metode na glavni niti.
 */
private class SistemskiGlas(c: Context, private val jezik: Locale, private val naKoncu: () -> Unit) {
    private val glavna = Handler(Looper.getMainLooper())
    /** null = motor se zaganja, true = pripravljen, false = ga ni. */
    private var pripravljen: Boolean? = null
    private val cakajoca = mutableListOf<String>()
    private var vTeku = 0
    private var stevec = 0
    private var zaprt = false

    private val tts: TextToSpeech = TextToSpeech(c.applicationContext) { stanje -> glavna.post { obZagonu(stanje == TextToSpeech.SUCCESS) } }

    /** false: besedilo ne bo izgovorjeno in [naKoncu] zanj ne pride (klicatelj nadaljuje sam). */
    fun povej(besedilo: String): Boolean {
        val b = besedilo.trim()
        if (b.isEmpty() || zaprt || pripravljen == false) return false
        if (pripravljen == null) { cakajoca += b; return true }
        return izgovori(b)
    }

    /** Prekine govor in izprazni vrsto. [naKoncu] se ne poklice. */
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

    private fun izgovori(b: String): Boolean {
        val id = "lina-$stevec-${vTeku + 1}"
        val besedilo = b.take(TextToSpeech.getMaxSpeechInputLength() - 1)
        if (tts.speak(besedilo, TextToSpeech.QUEUE_ADD, Bundle(), id) != TextToSpeech.SUCCESS) return false
        vTeku++
        return true
    }

    private fun koncan(id: String?) {
        // izrek pred utihni(): ne steje vec
        if (id == null || !id.startsWith("lina-$stevec-") || vTeku == 0) return
        vTeku--
        if (vTeku == 0 && !zaprt) naKoncu()
    }
}
