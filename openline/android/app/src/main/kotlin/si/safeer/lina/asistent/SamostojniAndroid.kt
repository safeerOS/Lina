package si.safeer.lina.asistent

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import si.safeer.lina.samostojna.KandidatMozganov
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.ModelShramba
import si.safeer.lina.samostojna.OdgovorHttp
import si.safeer.lina.samostojna.PomnilniskiShranjevalnik
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.PonudnikOdjemalec
import si.safeer.lina.samostojna.Prenos
import si.safeer.lina.samostojna.SamodejniOdjemalec
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.Shramba
import si.safeer.lina.samostojna.SifriranaShramba
import si.safeer.lina.samostojna.UsmerjanjeObrata
import si.safeer.lina.samostojna.Zapisek
import si.safeer.lina.samostojna.zapiskiIzJsona
import si.safeer.lina.samostojna.zapiskiVJson
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Prenos za samostojno asistentko: samo https, brez preusmeritev (kljuc je v glavi zahteve), odgovor omejen na [meja] (1 MB) + 1 bajt. */
class AndroidPrenos(private val meja: Int = MEJA_ODGOVORA) : Prenos {
    override fun get(url: String, glave: Map<String, String>, casMs: Long): OdgovorHttp = zahteva("GET", url, glave, null, casMs)

    override fun post(url: String, glave: Map<String, String>, telo: String, casMs: Long): OdgovorHttp = zahteva("POST", url, glave, telo, casMs)

    private fun zahteva(metoda: String, url: String, glave: Map<String, String>, telo: String?, casMs: Long): OdgovorHttp {
        if (!url.startsWith("https://")) throw IOException("samo https")
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = metoda
            c.instanceFollowRedirects = false
            c.connectTimeout = 10_000
            c.readTimeout = casMs.toInt()
            if (telo != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
            }
            glave.forEach { (k, v) -> c.setRequestProperty(k, v) }
            if (telo != null) c.outputStream.use { it.write(telo.toByteArray(Charsets.UTF_8)) }
            val koda = c.responseCode
            val tok = if (koda in 200..299) c.inputStream else c.errorStream
            val bajti = tok?.use { omejenoBranje(it, meja + 1) } ?: ByteArray(0)
            return OdgovorHttp(koda, String(bajti, Charsets.UTF_8))
        } finally {
            c.disconnect()
        }
    }

    private fun omejenoBranje(vhod: java.io.InputStream, meja: Int): ByteArray {
        val izhod = java.io.ByteArrayOutputStream()
        val medpomnilnik = ByteArray(8192)
        while (izhod.size() < meja) {
            val n = vhod.read(medpomnilnik, 0, minOf(medpomnilnik.size, meja - izhod.size()))
            if (n < 0) break
            izhod.write(medpomnilnik, 0, n)
        }
        return izhod.toByteArray()
    }

    companion object { const val MEJA_ODGOVORA = 1024 * 1024 }
}

private const val SHRAMBA = "lina_asistent"
/** Naloga 52: en zaklep za branje-spremembo-zapis potrjenih odtisov (vec primerkov AsistentkaShramba, vec niti). */
private val ZAKLEP_POTRDITEV = Any()

/** Kljuc Gemini je v shrambi samo kot AES-GCM tajnopis; AES kljuc ne zapusti AndroidKeyStore. Kljuca ne zapisemo nikamor drugam. */
class KeystoreShranjevalnik private constructor(
    private val context: Context,
    private val ALIAS: String,
    private val KLJUC: String,
) : ShranjevalnikKljuca {
    // Gemini ohrani stara imena, da ze shranjen kljuc ostane veljaven po nadgradnji; vsak drug ponudnik ima svoj AES kljuc in zapis.
    constructor(context: Context, ponudnik: Ponudnik = Ponudnik.GEMINI) : this(
        context,
        if (ponudnik == Ponudnik.GEMINI) "lina_asistent_gemini" else "lina_asistent_${ponudnik.id}",
        if (ponudnik == Ponudnik.GEMINI) "gemini_kljuc" else "${ponudnik.id}_kljuc",
    )

    /** Spletna orodja in Twilio (lastnik 18. 11. 2026): vsak svoj AES kljuc in zapis, loceno od kljucev ponudnikov. */
    constructor(context: Context, orodje: VrstaOrodja) : this(context, "lina_orodje_${orodje.id}", "orodje_${orodje.id}_kljuc")

    private fun prefs() = context.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)

    companion object {
        /** NALOGA-35: stanje uskladitve kljucev za mozgane (z vrednostmi in kljucem para) - svoj AES kljuc in zapis. */
        fun zaKljuceMozganov(context: Context) = KeystoreShranjevalnik(context, "lina_kljuci_mozganov", "kljuci_mozganov_stanje")

        /** Podatkovni kljuc zasebnih zapisov ([ZasebniZapisi]): svoj AES kljuc in zapis. */
        fun zaZasebneZapise(context: Context) = KeystoreShranjevalnik(context, "lina_zasebni_zapisi", "zasebni_zapisi_kljuc")

        /** Zacetek prijave Google (PKCE preverjalnik in state): svoj AES kljuc in zapis (pregled 867517b9, 5). */
        fun zaZacetekPrijave(context: Context) = KeystoreShranjevalnik(context, "lina_google_zacetek", "google_zacetek")
    }

    private fun kljucAes(ustvari: Boolean): SecretKey? {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        if (!ustvari) return null
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return g.generateKey()
    }

    override fun preberi(): KljucGemini? = try {
        val zapis = prefs().getString(KLJUC, null) ?: return null
        val vse = Base64.decode(zapis, Base64.NO_WRAP)
        if (vse.size <= 12) return null
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, kljucAes(false) ?: return null, GCMParameterSpec(128, vse, 0, 12))
        KljucGemini(String(c.doFinal(vse, 12, vse.size - 12), Charsets.UTF_8))
    } catch (_: Exception) { null }

    override fun shrani(k: KljucGemini) = zapisi(k).apply()

    /** Kot [shrani], a vrne sele, ko je zapis na disku. */
    fun shraniTrajno(k: KljucGemini): Boolean = zapisi(k).commit()

    private fun zapisi(k: KljucGemini): android.content.SharedPreferences.Editor {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, kljucAes(true)!!)
        val tajnopis = c.doFinal(k.izpostavi().toByteArray(Charsets.UTF_8))
        return prefs().edit().putString(KLJUC, Base64.encodeToString(c.iv + tajnopis, Base64.NO_WRAP))
    }

    /** Zapis obstaja (tudi ce ga Keystore ta hip ne odpre) - loci »ni kljuca« od »neberljiv« (NALOGA-35, slepi S4). */
    fun imaZapis(): Boolean = prefs().contains(KLJUC)

    override fun izbrisi() {
        prefs().edit().remove(KLJUC).apply()
        try { KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(ALIAS) } catch (_: Exception) {}
    }

}

/**
 * Google Cloud: izbran projekt (ni skrivnost) in zacetek prijave (PKCE preverjalnik + state, veljata 10 min, po uporabi se
 * pobriseta). Osvezitveni zeton NI tu, ampak v KeystoreShranjevalnik(Ponudnik.VERTEX). Zacetek je AES-GCM tajnopis v Keystore
 * kot osvezitveni zeton (pregled 867517b9, 5), zapisan s commit(); potekel ali porabljen se pobrise.
 */
class GoogleShramba(
    private val context: Context,
    private val zacetek: ShranjevalnikKljuca = KeystoreShranjevalnik.zaZacetekPrijave(context),
) {
    private fun prefs() = context.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)
    fun projekt(): String? = prefs().getString("google_projekt", null)
    fun shraniProjekt(id: String?) { prefs().edit().apply { if (id == null) remove("google_projekt") else putString("google_projekt", id) }.apply() }

    /** false = zapis ni na disku (brez njega se prijava ne zacne). */
    fun shraniZacetek(preverjalnik: String, stanje: String, doMs: Long): Boolean {
        pobrisiStareKljuce()
        val k = KljucGemini("$doMs|$preverjalnik|$stanje")
        return (zacetek as? KeystoreShranjevalnik)?.shraniTrajno(k) ?: run { zacetek.shrani(k); true }
    }

    /** Vrne (preverjalnik, stanje), dokler ne potece; potekel zacetek pobrise. Tuja povratna povezava (napacen state) ga ne pobrise. */
    fun preberiZacetek(zdaj: Long): Pair<String, String>? {
        val d = zacetek.preberi()?.izpostavi()?.split('|') ?: return null
        val doMs = d.getOrNull(0)?.toLongOrNull()
        if (d.size != 3 || doMs == null || zdaj >= doMs) { pozabiZacetek(); return null }
        return d[1] to d[2]
    }

    /** Po povratku s pravim stanjem: zacetek velja samo enkrat. */
    fun pozabiZacetek() { zacetek.izbrisi(); pobrisiStareKljuce() }

    /** Do 0.2.55 sta bila preverjalnik in state v navadnem SharedPreferences: pobrisi ju. */
    private fun pobrisiStareKljuce() {
        val p = prefs()
        if (p.contains("google_preverjalnik") || p.contains("google_stanje") || p.contains("google_do"))
            p.edit().remove("google_preverjalnik").remove("google_stanje").remove("google_do").commit()
    }
}

/** Orodja s kljucem, ki niso ponudniki AI. */
enum class VrstaOrodja(val id: String) {
    BRAVE("brave"), TINYFISH("tinyfish"), TWILIO_ZETON("twilio_zeton"),
    /** Kljuc OpenRouter SAMO za asistentko (lastnik 24. 11. 2026): svoj AES kljuc in zapis, nikoli mesto ponudnika za klice. */
    OPENROUTER_ASISTENTKA("openrouter_asistentka"),
}

/** Model asistentke in stikalo brezplacnih modelov (ni skrivnost). Brez kljuca asistentke se ne uporabi (A6: isti kot klici). */
class AsistentkaShramba(private val context: Context) {
    private fun prefs() = context.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)
    fun model(): String? = prefs().getString("asistentka_model", null)
    fun shraniModel(m: String) { prefs().edit().putString("asistentka_model", m).apply() }
    fun brezplacni(): Boolean = prefs().getBoolean("asistentka_brezplacni", false)
    fun nastaviBrezplacne(v: Boolean) { prefs().edit().putBoolean("asistentka_brezplacni", v).apply() }

    /** Naloga 52: samodejna izbira mozganov po zahtevnosti (lastnik 29. 11. 2026: privzeto vklopljena). */
    fun samodejnaIzbira(): Boolean = prefs().getBoolean("samodejna_izbira_mozganov", true)
    fun nastaviSamodejnoIzbiro(v: Boolean) { prefs().edit().putBoolean("samodejna_izbira_mozganov", v).apply() }

    /** Lastnik 26. 12. 2026: brez delujocega kljuca ali prijave odgovori svetovalec z racunalnika (privzeto vklopljeno). */
    fun svetovalecRezerva(): Boolean = prefs().getBoolean("svetovalec_rezerva", true)
    fun nastaviSvetovalcaRezervo(v: Boolean) { prefs().edit().putBoolean("svetovalec_rezerva", v).apply() }
    /** Lastnikova izbira v Nastavitve > Mozgani: svetovalec odgovarja pred mozgani telefona. */
    fun svetovalecPrvi(): Boolean = prefs().getBoolean("svetovalec_prvi", false)
    fun nastaviSvetovalcaPrvega(v: Boolean) { prefs().edit().putBoolean("svetovalec_prvi", v).apply() }

    /**
     * Naloga 52: ponudnik -> odtis vrednosti kljuca, ki jo je lastnik potrdil NA TEM telefonu (vpis kljuca, »Uporabi« na seznamu).
     * Kandidat samodejne izbire je samo ponudnik, katerega trenutni kljuc ima ta odtis (UsmerjanjeObrata.kandidati); kljuc, ki ga
     * vpise ali zamenja uskladitev z racunalnikom, ni kandidat, dokler ga lastnik ne potrdi.
     * Seme (prvi klic, GatewayApplication.onCreate): samo trenutni kljuc ponudnika za klice - temu je asistentka ze dosedaj posiljala
     * pogovor; ostale kljuce lastnik potrdi tako, da jih vpise ali izbere na tem telefonu.
     */
    fun potrjeniOdtisi(): Map<String, String> = synchronized(ZAKLEP_POTRDITEV) {
        val shranjeno = prefs().getStringSet(POTRJENI, null)
        if (shranjeno != null) return@synchronized shranjeno.mapNotNull { v -> v.split('=', limit = 2).takeIf { it.size == 2 }?.let { it[0] to it[1] } }.toMap()
        val aktivni = SkupniKljuci.aktivniPonudnik(context)
        val vrednost = if (aktivni == Ponudnik.VERTEX) null else runCatching { SkupniKljuci.shrambaZaPonudnika(context, aktivni).preberi()?.izpostavi() }.getOrNull()
        val seme = if (vrednost != null) mapOf(aktivni.id to si.safeer.lina.samostojna.UsmerjanjeObrata.odtis(vrednost)) else emptyMap()
        shrani(seme)
        seme
    }

    /** Lastnik je na tem telefonu vpisal ali izbral [vrednost] za ponudnika [id]. */
    fun potrdiKljuc(id: String, vrednost: String) {
        if (id == Ponudnik.VERTEX.id || Ponudnik.entries.none { it.id == id } || vrednost.isEmpty()) return
        synchronized(ZAKLEP_POTRDITEV) { shrani(potrjeniOdtisi() + (id to si.safeer.lina.samostojna.UsmerjanjeObrata.odtis(vrednost))) }
    }

    /** Lastnik je kljuc ponudnika [id] na tem telefonu pozabil ali odstranil: ista vrednost iz uskladitve ni vec kandidat. */
    fun prekliciKljuc(id: String) = synchronized(ZAKLEP_POTRDITEV) { shrani(potrjeniOdtisi() - id) }

    private fun shrani(m: Map<String, String>) { prefs().edit().putStringSet(POTRJENI, m.map { "${it.key}=${it.value}" }.toSet()).apply() }

    private companion object { const val POTRJENI = "potrjeni_odtisi_mozganov" }
}

/** Twilio Account SID ni skrivnost (zeton je v Keystore), zato navadne nastavitve. */
class TwilioShramba(private val context: Context) {
    private fun prefs() = context.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)
    fun sid(): String? = prefs().getString("twilio_sid", null)
    fun ime(): String? = prefs().getString("twilio_ime", null)
    fun shrani(sid: String, ime: String) { prefs().edit().putString("twilio_sid", sid).putString("twilio_ime", ime).apply() }
    fun izbrisi() { prefs().edit().remove("twilio_sid").remove("twilio_ime").apply() }
}

/** Samodejno izbran model za ponudnika (lastnik 24. 11. 2026); ni skrivnost, zato navadne nastavitve. */
class ModelShrambaAndroid(private val context: Context) : ModelShramba {
    private fun prefs() = context.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)
    override fun beri(p: Ponudnik): String? = prefs().getString("model_${p.id}", null)
    override fun shrani(p: Ponudnik, model: String) { prefs().edit().putString("model_${p.id}", model).apply() }
}

/** Izbran ponudnik (ni skrivnost, zato navadne nastavitve). */
class PonudnikShramba(private val context: Context) {
    private fun prefs() = context.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)
    fun beri(): Ponudnik = Ponudnik.izId(prefs().getString("ponudnik", null))
    fun shrani(p: Ponudnik) { prefs().edit().putString("ponudnik", p.id).apply() }
}

object SkupniKljuci {
    var aktivniPonudnikTest: Ponudnik? = null
    var shrambaZaPonudnikaTest: ((Ponudnik) -> ShranjevalnikKljuca)? = null

    fun aktivniPonudnik(context: Context): Ponudnik = aktivniPonudnikTest ?: PonudnikShramba(context).beri()
    fun nastaviAktivnegaPonudnika(context: Context, p: Ponudnik) {
        if (aktivniPonudnikTest != null) aktivniPonudnikTest = p
        else PonudnikShramba(context).shrani(p)
    }

    fun shrambaZaPonudnika(context: Context, p: Ponudnik): ShranjevalnikKljuca = 
        shrambaZaPonudnikaTest?.invoke(p) ?: KeystoreShranjevalnik(context, p)
    
    fun shrambaZaOrodje(context: Context, o: VrstaOrodja): ShranjevalnikKljuca = KeystoreShranjevalnik(context, o)

    var shrambaAsistentkeTest: ShranjevalnikKljuca? = null
    /** Kljuc samo za asistentko; klici (aktivniPonudnik, Gemini Live) tega mesta nikoli ne berejo. */
    fun shrambaAsistentke(context: Context): ShranjevalnikKljuca = shrambaAsistentkeTest ?: KeystoreShranjevalnik(context, VrstaOrodja.OPENROUTER_ASISTENTKA)
    
    fun preberiKljucAktivnegaPonudnika(context: Context): KljucGemini? {
        return shrambaZaPonudnika(context, aktivniPonudnik(context)).preberi()
    }
}

/**
 * Ponudniki, katerih trenutni kljuc je lastnik potrdil na tem telefonu ([AsistentkaShramba.potrjeniOdtisi]); kljuca samo za asistentko in
 * prijave Google ni med njimi. [zaKlic]: tudi izbrani ponudnik s kljucem, ki je prisel z uskladitvijo (Lina mu pogovor ze posilja), kljuci,
 * ki jih je ponudnik zavrnil, in hitrejsi odgovor.
 */
internal fun potrjeniPonudniki(c: Context, prenos: Prenos, zaKlic: Boolean = false): List<Pair<KandidatMozganov, PonudnikOdjemalec>> {
    val modeli = ModelShrambaAndroid(c)
    fun kljuc(p: Ponudnik) = runCatching { SkupniKljuci.shrambaZaPonudnika(c, p).preberi()?.izpostavi() }.getOrNull()
    val izbrani = SkupniKljuci.aktivniPonudnik(c).takeIf { zaKlic }?.let { p -> kljuc(p)?.let { p.id to UsmerjanjeObrata.odtis(it) } }
    return UsmerjanjeObrata.kandidati(
        AsistentkaShramba(c).potrjeniOdtisi() + listOfNotNull(izbrani),
        ::kljuc,
        { p -> modeli.beri(p) ?: p.model },
        tudiIzloceni = zaKlic,
    ).map { (k, kljuc) ->
        // preverjena vrednost v pomnilniku (ne zivo mesto Keystore): uporabi se natanko kljuc, ki je imel potrjen odtis
        k to SamodejniOdjemalec(Ponudnik.izId(k.ponudnik), PomnilniskiShranjevalnik().also { it.shrani(kljuc) }, prenos, modeli, hitro = zaKlic)
    }
}

/** Zapiski na telefonu. Poskodovan zapis se pred prvim novim zapisom shrani kot varnostna kopija, nikoli ne izgine tiho. */
class ZapiskiShramba(private val context: Context) {
    private fun prefs() = context.getSharedPreferences(SHRAMBA, Context.MODE_PRIVATE)
    private val shramba by lazy {
        SifriranaShramba(object : Shramba {
            override fun preberi(): String? = prefs().getString(ZAPISKI, null)
            override fun shrani(vsebina: String) { prefs().edit().putString(ZAPISKI, vsebina).apply() }
        }, ZasebniZapisi.sifra(context), ::shraniPoskodovano)
    }

    /** Ob nedosegljivem kljucu prazen seznam; [shrani] je do uspesnega branja zaprt, zato se nic ne prepise. */
    fun beri(): List<Zapisek> = synchronized(zaklep) {
        val cisto = try { shramba.preberi() } catch (_: java.io.IOException) { null } ?: return emptyList()
        zapiskiIzJsona(cisto)?.let { return it }
        shraniPoskodovano(prefs().getString(ZAPISKI, null) ?: return emptyList())
        return emptyList()
    }

    private fun shraniPoskodovano(surovo: String) {
        // vsak razlicen poskodovan zapis dobi svojo kopijo
        val kopija = if (prefs().getString(ZAPISKI_POSKODOVANI, surovo) == surovo) ZAPISKI_POSKODOVANI else ZAPISKI_POSKODOVANI + "_" + surovo.hashCode()
        if (!prefs().contains(kopija)) prefs().edit().putString(kopija, surovo).apply()
    }

    /** false = zapisek NI shranjen (kljuc ta hip ni na voljo). */
    fun shrani(zapiski: List<Zapisek>): Boolean = synchronized(zaklep) { runCatching { shramba.shrani(zapiskiVJson(zapiski)) }.isSuccess }

    private companion object {
        const val ZAPISKI = "zapiski"; const val ZAPISKI_POSKODOVANI = "zapiski_poskodovani"
        /** Skupen vsem primerkom: prehod starih zapisov ob zagonu ne sme povoziti pravkar shranjenega zapiska. */
        val zaklep = Any()
    }
}
