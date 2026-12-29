package si.safeer.lina.telecom

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import java.security.KeyPairGenerator
import si.safeer.lina.OkHttpWsFabrika
import si.safeer.lina.asistent.AndroidPrenos
import si.safeer.lina.asistent.GoogleShramba
import si.safeer.lina.asistent.SkupniKljuci
import si.safeer.lina.samostojna.GoogleZetonOsvezevalnik
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.SintetizatorPozdrava
import si.safeer.lina.samostojna.live.BesedilniPogovor
import si.safeer.lina.samostojna.live.GeminiLiveOdjemalec
import si.safeer.lina.samostojna.live.OpenAiRealtimeOdjemalec
import si.safeer.lina.samostojna.live.PotLive
import si.safeer.lina.samostojna.live.PrepisLupine
import si.safeer.lina.samostojna.live.WsFabrika
import si.safeer.lina.samostojna.live.ZAPIS_NI_SHRANJEN
import si.safeer.lina.protocol.ZdravjeTajnice.Pot
import si.safeer.lina.samostojna.prehod.LokalniPrehod
import java.security.cert.X509Certificate

object LokalniPrehodUpravljalnik {
    /** Volatile: tece() bere tudi nit vrstice stanja (NALOGA-98c), pise pa sinhronizirani start/ustavi. */
    @Volatile var prehod: LokalniPrehod? = null
    @Volatile var most: si.safeer.lina.samostojna.live.PreklopniMost? = null
    @Volatile var gemini: GeminiLiveOdjemalec? = null
    @Volatile var openai: OpenAiRealtimeOdjemalec? = null
    /** Ponudnik brez govora: razpoznava govora in glas telefona ([BesedilnaPot]). */
    @Volatile var besedilo: OpenAiRealtimeOdjemalec? = null

    fun tece(): Boolean = prehod?.getPort()?.let { it > 0 } ?: false

    @Synchronized
    fun start(context: Context) {
        if (prehod != null) return

        // TLS kljuc lokalnega prehoda je PROGRAMSKI (lastnik 22. 11. 2026, klica brez zvoka na Samsungu ob 9.51 in 10.09): Conscrypt
        // podpisuje surov povzetek (NONEwithECDSA), KeyMint na Samsungu pa ga za kljuc v AndroidKeyStore zavrne (»Incompatible digest«),
        // tudi pri kljucu z DIGEST_NONE. Zasebni kljuc je na disku samo ovit z AES-GCM kljucem iz AndroidKeyStore (isti vzorec kot ADB).
        val material = kljucPrehoda(context)
        odtis = material.odtis
        val geslo = CharArray(0)
        val ks = KeyStore.getInstance("PKCS12").apply {
            load(null, null)
            setKeyEntry("prehod", material.zasebni, geslo, arrayOf(material.cert))
        }
        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
        kmf.init(ks, geslo)
        // Protokole omeji LokalniPrehod (samoTls12Plus: TLS 1.2/1.3); preizkus: SuricodeL2PrehodTlsTest.kt
        val sslContext = SSLContext.getInstance("TLSv1.3") // TLS 1.3 in 1.2 (minSdk 29); brez starih protokolov (Suricode)
        sslContext.init(kmf.keyManagers, null, SecureRandom())
        // Star kljuc v AndroidKeyStore ni vec v rabi.
        runCatching {
            val star = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            if (star.containsAlias("LokalniPrehodCert")) star.deleteEntry("LokalniPrehodCert")
        }

        val prefs = context.getSharedPreferences("lokalni_prehod", Context.MODE_PRIVATE)
        var zeton = prefs.getString("zeton", null)
        if (zeton == null) {
            val bytes = ByteArray(32)
            SecureRandom().nextBytes(bytes)
            zeton = Base64.getEncoder().encodeToString(bytes)
            prefs.edit().putString("zeton", zeton).apply()
        }

        // NALOGA-95: Gemini Live dobi samo kljuc Gemini (ne kljuca aktivnega ponudnika, ki je lahko Claude ali OpenAI)
        val apiKljuc = SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.GEMINI)
        val googleZeton = GoogleZetonOsvezevalnik(SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.VERTEX), AndroidPrenos())
        val shramba = GoogleShramba(context)
        val projekt = { shramba.projekt() }
        val dnevnik = si.safeer.lina.asistent.DnevnikKlicevSkupni.dobi(context)

        val zvocniMost = GeminiLiveOdjemalec(
            apiKljuc = apiKljuc,
            googleZeton = googleZeton,
            projekt = projekt,
            dnevnik = dnevnik,
            wsFabrika = OkHttpWsFabrika(),
            imeUporabnika = { si.safeer.lina.asistent.ImeUporabnika.preberi(context) },
            spolUporabnika = { si.safeer.lina.asistent.ImeUporabnika.spol(context) },
            // Lastnik 23. 11. 2026: ime iz imenika v zapisu klica; ime lastnika v pozdravu samo znanim (imenik ali zaupani, kot GatewayInCallService).
            imeIzImenika = { st -> si.safeer.lina.ContactSearch(context).nameOf(st) },
            zaupanKlicatelj = { st -> si.safeer.lina.protocol.TakeoverPolicy.onAllowlist(st, si.safeer.lina.config.LinaSettingsStore(context).load().allowlist) },
            imeSamoZnanim = { si.safeer.lina.asistent.ImeUporabnika.samoZnanim(context) },
            // Lokalni pozdrav (13. 12. 2026): sintetiziran na telefonu med zvonjenjem, brez oblaka.
            lokalniPozdrav = si.safeer.lina.samostojna.PozdravPredpomnilnik(AndroidSintetizatorPozdrava(context)),
            lokalniPozdravVklopljen = { si.safeer.lina.asistent.LokalniPozdravStikalo.vklopljeno(context) },
            casovniZapis = { android.util.Log.i("LinaPozdrav", "${System.currentTimeMillis() % 100000} ms: $it") },
            obdelavaZvokaNastavitev = { si.safeer.lina.asistent.ZmanjsanjeHrupa.vklopljeno(context) },
            // Dostava paketa (lastnik 23. in 24. 11. 2026): nastavitev se prebere sele, ko se klicatelj predstavi kot dostava.
            odgovorPaketa = { si.safeer.lina.asistent.PaketDostave.odgovorZaKlic(context) },
        ).apply {
            // Naloga 93: neuspel klic sprozi preverbo zdravja (npr. potekla prijava Google), da vzrok ni tih.
            naNeuspehMozganov = { si.safeer.lina.shell.TajnicaZdravje.poNeuspelemKlicu(context) }
            // NALOGA-113: zdravje pove, kar klic res dozivi (zavrnjen kljuc Gemini ali Vertex), ne izlocitev asistentke
            naIzidPoti = { pot, sprejeta, dostop ->
                si.safeer.lina.shell.TajnicaZdravje.poIzidu(context, if (pot == PotLive.VERTEX) Pot.VERTEX else Pot.KLJUC_GEMINI, sprejeta, dostop)
            }
            naNapako = { razlog -> obNapaki(context, razlog) }
        }
        gemini = zvocniMost
        // Zapis klica: ob koncu klica gre v datoteko v mapi uporabnika (z ozadne niti; neuspeh zapisa ne izgubi zapisa v dnevniku).
        zvocniMost.naKlicZakljucen = { zapis ->
            Thread({
                runCatching { ObvestiloKlicaLine.pokazi(context, zapis) }
                runCatching { si.safeer.lina.asistent.KlicIzvoz(context).zapisi(zapis) }
                si.safeer.lina.asistent.SinhronizacijaZLino.zazeni(context, takoj = true)
            }, "klic-izvoz").start()
        }
        fun realtime(kljuc: ShranjevalnikKljuca, fabrika: WsFabrika, ime: String, rokOdzivaMs: Long, glasTelefona: Boolean) = OpenAiRealtimeOdjemalec(
            kljuc = kljuc,
            dnevnik = dnevnik,
            wsFabrika = fabrika,
            ime = ime,
            rokOdzivaMs = rokOdzivaMs,
            glasTelefona = glasTelefona,
            imeUporabnika = { si.safeer.lina.asistent.ImeUporabnika.preberi(context) },
            spolUporabnika = { si.safeer.lina.asistent.ImeUporabnika.spol(context) },
            imeIzImenika = { st -> si.safeer.lina.ContactSearch(context).nameOf(st) },
            zaupanKlicatelj = { st -> si.safeer.lina.protocol.TakeoverPolicy.onAllowlist(st, si.safeer.lina.config.LinaSettingsStore(context).load().allowlist) },
            imeSamoZnanim = { si.safeer.lina.asistent.ImeUporabnika.samoZnanim(context) },
        ).apply {
            naNapako = { razlog -> obNapaki(context, razlog) }
            naKlicZakljucen = zvocniMost.naKlicZakljucen
        }
        // Rezervna glasovna pot (lastnik 8. 12. 2026): samo kljuc ponudnika OpenAI, nikoli kljuc asistentke ali OpenRouter.
        openai = realtime(SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.OPENAI), OkHttpWsFabrika(), "OpenAI Realtime", rokOdzivaMs = 5_000L, glasTelefona = false).apply {
            naIzidPoti = { sprejeta, odtis -> si.safeer.lina.shell.TajnicaZdravje.poIzidu(context, Pot.KLJUC_OPENAI, sprejeta, odtis) }
        }
        // Tretja glasovna pot (lastnik 28. 12. 2026). Sejo sprejme sele, ko razpoznava v lupini slisi klicatelja, zato daljsi rok.
        val prepis = PrepisLupine(naOdpoved = { razlog ->
            android.util.Log.w("BesedilnaPot", "razpoznava govora: $razlog")
            preizkusZnova(context)
        })
        val pogovor = besedilniPogovor(context, prepis)
        besedilo = realtime(BesedilnaPot.odtisi(context), pogovor, "Glas telefona", rokOdzivaMs = 8_000L, glasTelefona = true).apply {
            naNapako = { razlog ->
                if (razlog != ZAPIS_NI_SHRANJEN) BesedilnaPot.pozabiPreizkus(context)
                obNapaki(context, razlog)
            }
        }
        val preklopni = si.safeer.lina.samostojna.live.PreklopniMost(zvocniMost)
        most = preklopni

        val novPrehod = LokalniPrehod(sslContext, zeton, preklopni, klicTece = CallLine::linaVodi, besedila = prepis)
        novPrehod.start()
        prehod = novPrehod
    }

    /** Pogovor tretje poti; ko noben ponudnik, razpoznava ali glas ne dela, izid samopreizkusa ne velja vec. */
    internal fun besedilniPogovor(
        context: Context, prepis: PrepisLupine, glas: SintetizatorPozdrava = AndroidSintetizatorPozdrava.zaTretjoPot(context),
    ) = BesedilniPogovor(prepis, { BesedilnaPot.ponudniki(context) }, glas, naOdpoved = { preizkusZnova(context) }, zadrzanKlic = { klicZadrzan() })

    /** Linin klic, ki mu je zajem prepovedan (na cakanju, drug klic). Brez Lininega klica velja za zadrzanega: raje cakamo. */
    private fun klicZadrzan(): Boolean {
        val linin = CallLine.snapshot().firstOrNull { it.ownedByLina } ?: return true
        return !CallLine.permitsCapture(linin.callId)
    }

    private fun preizkusZnova(context: Context) {
        BesedilnaPot.pozabiPreizkus(context)
        si.safeer.lina.shell.TajnicaZdravje.izmeri(context)
    }

    /** Klic brez glasu: vzrok in popravek pove zdravje (izmerjeno znova), klic pa njegov zapis. Zapis, ki ga ni bilo mogoce shraniti, pove samo to obvestilo. */
    internal fun obNapaki(context: Context, razlog: String) {
        if (razlog != ZAPIS_NI_SHRANJEN) return si.safeer.lina.shell.TajnicaZdravje.izmeri(context)
        si.safeer.lina.shell.TajnicaZdravje.objavi(
            context, ID_NESHRANJENEGA, context.getString(si.safeer.lina.R.string.call_record_not_saved),
            android.content.Intent(context, si.safeer.lina.DialerActivity::class.java), napaka = false,
        )
    }

    private const val ID_NESHRANJENEGA = 7008

    @Synchronized
    fun ustavi() {
        prehod?.stop()
        prehod = null
    }

    @Volatile private var odtis: String = ""

    /** SHA-256 odtis certifikata lokalnega prehoda (lupina ga pripne); prazno, dokler prehod ni zagnan. */
    fun getCertFingerprint(): String = odtis

    private class MaterialPrehoda(val zasebni: java.security.PrivateKey, val cert: X509Certificate, val odtis: String)

    private const val OVOJ_ALIAS = "LokalniPrehodOvoj"

    /** Kljuc in certifikat prehoda: prebere ovitega z diska ali ustvari novega (EC P-256, samopodpisan, 30 let). */
    private fun kljucPrehoda(context: Context): MaterialPrehoda {
        val mapa = java.io.File(context.noBackupFilesDir, "prehod").apply { mkdirs() }
        val kljucDat = java.io.File(mapa, "kljuc.enc")
        val certDat = java.io.File(mapa, "cert.der")
        val ovoj = ovojniKljuc()
        if (kljucDat.isFile && certDat.isFile) {
            runCatching {
                val pkcs8 = si.safeer.lina.protocol.AdbKeyBlob.open(ovoj, kljucDat.readBytes())
                val zasebni = java.security.KeyFactory.getInstance("EC").generatePrivate(java.security.spec.PKCS8EncodedKeySpec(pkcs8))
                pkcs8.fill(0)
                val cert = java.security.cert.CertificateFactory.getInstance("X.509")
                    .generateCertificate(certDat.inputStream().use { it.readBytes() }.inputStream()) as X509Certificate
                return MaterialPrehoda(zasebni, cert, odtisCert(cert))
            }
        }
        val par = KeyPairGenerator.getInstance("EC").apply { initialize(java.security.spec.ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        val ime = org.bouncycastle.asn1.x500.X500Name("CN=LokalniPrehod")
        val zdaj = System.currentTimeMillis()
        val holder = org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder(
            ime,
            java.math.BigInteger.valueOf(zdaj),
            java.util.Date(zdaj - 86_400_000L),
            java.util.Date(zdaj + 86_400_000L * 365L * 30L),
            ime,
            par.public,
        ).build(org.bouncycastle.operator.jcajce.JcaContentSignerBuilder("SHA256withECDSA").build(par.private))
        val cert = org.bouncycastle.cert.jcajce.JcaX509CertificateConverter().getCertificate(holder)
        kljucDat.writeBytes(si.safeer.lina.protocol.AdbKeyBlob.seal(ovoj, par.private.encoded))
        certDat.writeBytes(cert.encoded)
        return MaterialPrehoda(par.private, cert, odtisCert(cert))
    }

    private fun odtisCert(cert: X509Certificate): String =
        MessageDigest.getInstance("SHA-256").digest(cert.encoded).joinToString("") { "%02x".format(it) }

    private fun ovojniKljuc(): javax.crypto.SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(OVOJ_ALIAS, null) as? javax.crypto.SecretKey)?.let { return it }
        val gen = javax.crypto.KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(OVOJ_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }
}
