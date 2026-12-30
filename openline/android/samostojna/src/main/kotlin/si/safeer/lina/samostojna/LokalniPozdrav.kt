package si.safeer.lina.samostojna

import java.util.concurrent.ConcurrentHashMap

/**
 * Lokalni pozdrav (lastnik 13. 12. 2026: »lokalni pozdrav in lokalna priprava med zvonjenjem, ZAHTEVAM«): ob dvigu klicatelj takoj
 * zasliši pozdrav, sintetiziran NA TELEFONU med zvonjenjem, ne da bi cakali na oblak. Sinteza ne poslje nicesar ven.
 * Zvok: PCM 16 bit, 16 kHz, mono (kot okvirji klica, 640 B = 20 ms).
 */
interface SintetizatorPozdrava {
    /** Blokirajoce; PCM16 16 kHz mono ali null, ce naprava nima glasu za slovenscino. Poklice se z ozadne niti. */
    fun sintetiziraj(besedilo: String): ByteArray?

    /** Glasu nekaj casa ne bo treba: govorni motor, ki med povedmi ostane odprt, se zapre. */
    fun koncaj() = Unit
}

const val OKVIR_POZDRAVA_B = 640

/** Pripravi pozdrav vnaprej (med zvonjenjem) in ga odda ob dvigu; brez priprave ali ob neuspehu je [vzemi] null in pozdravi model. */
class PozdravPredpomnilnik(
    private val sintetizator: SintetizatorPozdrava,
    private val zazeni: (Runnable) -> Unit = { Thread(it, "lina-pozdrav-sinteza").apply { isDaemon = true }.start() },
) {
    private val pripravljeno = ConcurrentHashMap<String, ByteArray>()
    private val vTeku = ConcurrentHashMap.newKeySet<String>()

    /** Zacne sintezo, ce besedila se ni (idempotentno: dvojni klic ne sintetizira dvakrat). */
    fun pripravi(besedilo: String) {
        if (besedilo.isBlank() || pripravljeno.containsKey(besedilo) || !vTeku.add(besedilo)) return
        zazeni(Runnable {
            try {
                val pcm = runCatching { sintetizator.sintetiziraj(besedilo) }.getOrNull()
                if (pcm != null && pcm.size >= OKVIR_POZDRAVA_B) {
                    if (pripravljeno.size >= 4) pripravljeno.clear() // pozdravi se menjajo le z ugotovljenim imenom in uro dneva
                    pripravljeno[besedilo] = pcm
                }
            } finally {
                vTeku.remove(besedilo)
                sintetizator.koncaj()
            }
        })
    }

    fun vzemi(besedilo: String): ByteArray? = pripravljeno[besedilo]
}

/** Razreze PCM na okvirje po 640 B; zadnji se dopolni s tisino. */
fun razrezaviOkvirje(pcm: ByteArray): List<ByteArray> {
    val rez = ArrayList<ByteArray>((pcm.size + OKVIR_POZDRAVA_B - 1) / OKVIR_POZDRAVA_B)
    var i = 0
    while (i < pcm.size) {
        val okvir = ByteArray(OKVIR_POZDRAVA_B)
        System.arraycopy(pcm, i, okvir, 0, minOf(OKVIR_POZDRAVA_B, pcm.size - i))
        rez.add(okvir)
        i += OKVIR_POZDRAVA_B
    }
    return rez
}

/**
 * WAV (PCM 16 bit, poljubno stevilo kanalov in frekvenca; izhod TextToSpeech.synthesizeToFile) -> PCM16 16 kHz mono.
 * Vrne null za karkoli drugega (druga oblika, okrnjena datoteka, brez podatkov).
 */
fun wavVPcm16k(wav: ByteArray): ByteArray? {
    fun u16(o: Int) = (wav[o].toInt() and 0xFF) or ((wav[o + 1].toInt() and 0xFF) shl 8)
    fun u32(o: Int) = u16(o).toLong() or (u16(o + 2).toLong() shl 16)
    if (wav.size < 44 || String(wav, 0, 4, Charsets.US_ASCII) != "RIFF" || String(wav, 8, 4, Charsets.US_ASCII) != "WAVE") return null
    var kanali = 0; var hitrost = 0; var biti = 0; var oblika = 0
    var o = 12
    var podatki: IntRange? = null
    while (o + 8 <= wav.size) {
        val id = String(wav, o, 4, Charsets.US_ASCII)
        val dolzina = u32(o + 4)
        val zacetek = o + 8
        if (id == "fmt " && zacetek + 16 <= wav.size) {
            oblika = u16(zacetek); kanali = u16(zacetek + 2); hitrost = u32(zacetek + 4).toInt(); biti = u16(zacetek + 14)
        } else if (id == "data") {
            // ob pretakanju je dolzina lahko 0 ali 0xFFFFFFFF: vzemi do konca datoteke
            val konec = if (dolzina == 0L || zacetek + dolzina > wav.size) wav.size.toLong() else zacetek + dolzina
            podatki = zacetek until konec.toInt()
            break
        }
        o = zacetek + dolzina.toInt() + (dolzina.toInt() and 1)
        if (o < 0) return null
    }
    if (podatki == null || (oblika != 1) || biti != 16 || kanali !in 1..2 || hitrost < 4000) return null
    val vzorci = (podatki.last - podatki.first + 1) / (2 * kanali)
    if (vzorci < 1) return null
    val mono = DoubleArray(vzorci) { i ->
        var vsota = 0
        for (k in 0 until kanali) { val p = podatki.first + (i * kanali + k) * 2; vsota += (u16(p) shl 16 shr 16) }
        vsota.toDouble() / kanali
    }
    val izhodVzorci = (vzorci.toLong() * 16000 / hitrost).toInt()
    if (izhodVzorci < 1) return null
    val izhod = ByteArray(izhodVzorci * 2)
    for (i in 0 until izhodVzorci) {
        val x = i.toDouble() * hitrost / 16000
        val a = x.toInt().coerceAtMost(vzorci - 1)
        val b = (a + 1).coerceAtMost(vzorci - 1)
        val v = (mono[a] + (mono[b] - mono[a]) * (x - a)).toInt().coerceIn(-32768, 32767)
        izhod[i * 2] = (v and 0xFF).toByte(); izhod[i * 2 + 1] = ((v shr 8) and 0xFF).toByte()
    }
    return izhod
}
