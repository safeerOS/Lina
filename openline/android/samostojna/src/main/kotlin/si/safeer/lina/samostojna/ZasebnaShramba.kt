package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonArray
import java.io.File
import java.io.IOException
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Zapis je prebran, a ga s tem ključem ni mogoče odkleniti nikoli (drug ključ ali poškodba). */
class NeberljivZapis : IOException("zapisa ni mogoce odkleniti")

/**
 * Šifriranje zasebnih zapisov na telefonu (AES-256-GCM). Podatkovni ključ [kljuc] je zaklenjen v Android Keystore in se prebere enkrat
 * na proces; izjema pomeni »ključ ta hip ni na voljo« in se ob naslednjem klicu poskusi znova.
 */
class SifraZapisov(kljuc: () -> ByteArray) {
    private val aes by lazy { SecretKeySpec(kljuc().also { require(it.size == 32) }, "AES") }

    fun naVoljo(): Boolean = runCatching { aes }.isSuccess

    fun zakleni(besedilo: String): String {
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, aes, GCMParameterSpec(128, iv)) }
        return PREDPONA + Base64.getEncoder().encodeToString(iv + c.doFinal(besedilo.toByteArray(Charsets.UTF_8)))
    }

    fun odkleni(zapis: String): String {
        val k = aes
        try {
            val vse = Base64.getDecoder().decode(zapis.trim().removePrefix(PREDPONA))
            if (vse.size < 28) throw NeberljivZapis()
            val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, k, GCMParameterSpec(128, vse, 0, 12)) }
            return String(c.doFinal(vse, 12, vse.size - 12), Charsets.UTF_8)
        } catch (_: AEADBadTagException) {
            throw NeberljivZapis()
        } catch (_: IllegalArgumentException) {
            throw NeberljivZapis()
        }
    }

    companion object {
        private const val PREDPONA = "LINA1:"
        fun jeSifrirano(s: String) = s.startsWith(PREDPONA)
    }
}

/**
 * Šifrirana ovojnica shrambe. Star nešifriran zapis se ob prvem branju zaklene (šele ko se preverjeno odklene nazaj). Dokler zapisa ni
 * mogoče prebrati, je pisanje zaprto: [PogovorShramba] in [ZgodovinaSeje] napako branja razumeta kot prazen pogovor in bi ga prepisala.
 * Trajno neberljiv zapis gre najprej v [kopija]. [sifra] null = Keystore na tem telefonu ne deluje: zapis ostane nešifriran kot prej.
 */
class SifriranaShramba(
    private val notranja: Shramba,
    private val sifra: SifraZapisov?,
    private val kopija: (String) -> Unit,
) : Shramba {
    /** null = v tem primerku se ni bilo branja. */
    private var zaprta: Boolean? = null

    @Synchronized
    override fun preberi(): String? {
        zaprta = true
        val s = notranja.preberi()
        val cisto = when {
            s.isNullOrBlank() -> s
            SifraZapisov.jeSifrirano(s) -> try {
                (sifra ?: throw IOException("kljuc ni na voljo")).odkleni(s)
            } catch (_: NeberljivZapis) {
                kopija(s)
                null
            }
            else -> s.also { zakleniStaro(it) }
        }
        zaprta = false
        return cisto
    }

    /** Do uspesne kopije je pisanje zaprto, kot po neuspelem branju. */
    @Synchronized
    override fun odlozi() {
        zaprta = true
        notranja.preberi()?.let(kopija)
        zaprta = false
    }

    private fun zakleniStaro(s: String) {
        val k = sifra ?: return
        // neuspeh ni izguba: stari zapis ostane na mestu in se zaklene ob naslednjem branju ali pisanju
        runCatching { k.zakleni(s).also { check(k.odkleni(it) == s) } }.onSuccess { runCatching { notranja.shrani(it) } }
    }

    @Synchronized
    override fun shrani(vsebina: String) {
        if (zaprta == null) preberi()
        if (zaprta == true) throw IOException("zapis ni prebran, pisanje je zaprto")
        notranja.shrani(sifra?.zakleni(vsebina) ?: vsebina)
    }
}

/**
 * Seznam zapisov v JSON, vsak zapis posebej: zaradi enega neberljivega bi naslednji zapis prepisal vse druge. Kar odpade, ker ni berljivo
 * ali bralec tega ne [razume] (zapis druge razlicice), ostane v kopiji. Berljive, a neveljavne zapise izloci klicatelj, brez kopije.
 */
internal inline fun <reified T : Any> Shramba.preberiZapise(json: Json, razume: (T) -> Boolean): List<T> {
    val s = preberi()
    if (s.isNullOrBlank()) return emptyList()
    val seznam = runCatching { json.parseToJsonElement(s).jsonArray }.getOrNull()
    val zapisi = seznam.orEmpty().mapNotNull { z -> runCatching { json.decodeFromJsonElement<T>(z) }.getOrNull()?.takeIf(razume) }
    if (zapisi.size != seznam?.size) odlozi()
    return zapisi
}

/** Kopija trajno neberljive datoteke; ime je iz vsebine, zato ista vsebina ob vsakem zagonu ne dobi nove kopije. */
fun kopirajNeberljivo(f: File) {
    val odtis = java.security.MessageDigest.getInstance("SHA-256").digest(f.readBytes()).take(8).joinToString("") { "%02x".format(it) }
    val kopija = File(f.parentFile, "${f.name}.neberljivo.$odtis")
    if (kopija.exists()) return
    // natancni bajti in sele nato koncno ime: prekinjena kopija ne sme veljati za celo
    val zacasna = f.copyTo(File(f.parentFile, "${kopija.name}.tmp"), overwrite = true)
    if (!zacasna.renameTo(kopija)) throw IOException("kopije ni mogoce shraniti")
}

/** Uporabnikov izbris: datoteka [ime] in njene kopije (»ime.*«), tudi ko ključ ni na voljo. true = nič od tega ni ostalo. */
fun izbrisiZapis(mapa: File, ime: String): Boolean {
    val vse = { mapa.listFiles { f -> f.name == ime || f.name.startsWith("$ime.") }.orEmpty() }
    vse().forEach { it.delete() }
    return vse().isEmpty()
}
