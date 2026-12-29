package si.safeer.lina.samostojna

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import java.io.IOException
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/**
 * Prijava z Google racunom po OAuth 2.0 + PKCE (RFC 7636, RFC 8252) brez knjiznic Play storitev: dela tudi na telefonu brez
 * Googlovih storitev. Odjemalec Android nima skrivnosti; ID odjemalca je javen. Naslovi so vgrajeni; vrnjena povezava mora
 * imeti nasa shemo in ujemajoc »state«, sicer je zavrnjena (napadalska aplikacija ne more podtakniti kode).
 */
object GoogleOAuth {
    const val ID_ODJEMALCA = "292650165087-vqd78tu81h2o55i9vfa3uobs64m58hv4.apps.googleusercontent.com"
    val SHEMA = "com.googleusercontent.apps." + ID_ODJEMALCA.removeSuffix(".apps.googleusercontent.com")
    const val PRESMERITEV = "com.googleusercontent.apps.292650165087-vqd78tu81h2o55i9vfa3uobs64m58hv4:/oauth2redirect"
    const val OBSEG = "https://www.googleapis.com/auth/cloud-platform"
    const val NASLOV_PRIJAVE = "https://accounts.google.com/o/oauth2/v2/auth"
    const val NASLOV_ZETONA = "https://oauth2.googleapis.com/token"

    class Zacetek(val naslov: String, val preverjalnik: String, val stanje: String)

    private fun b64(b: ByteArray) = Base64.getUrlEncoder().withoutPadding().encodeToString(b)
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    fun izzivIzPreverjalnika(preverjalnik: String): String =
        b64(MessageDigest.getInstance("SHA-256").digest(preverjalnik.toByteArray(Charsets.US_ASCII)))

    fun zacni(nakljucje: SecureRandom = SecureRandom()): Zacetek {
        fun nakljucno(n: Int) = b64(ByteArray(n).also { nakljucje.nextBytes(it) })
        val preverjalnik = nakljucno(48) // 64 znakov, v mejah 43-128
        val stanje = nakljucno(24)
        val naslov = NASLOV_PRIJAVE + "?client_id=" + enc(ID_ODJEMALCA) +
            "&redirect_uri=" + enc(PRESMERITEV) + "&response_type=code&scope=" + enc(OBSEG) +
            "&code_challenge=" + izzivIzPreverjalnika(preverjalnik) + "&code_challenge_method=S256" +
            "&state=" + stanje + "&access_type=offline&prompt=consent"
        return Zacetek(naslov, preverjalnik, stanje)
    }

    /** Koda iz vrnjene povezave; null, ce shema/pot/state ne ustrezajo ali je Google vrnil napako. */
    fun kodaIzPovezave(povezava: String, stanje: String): String? {
        val parametri = parametriNase(povezava, stanje) ?: return null
        if (parametri["error"] != null) return null
        return parametri["code"]?.takeIf { it.isNotEmpty() }
    }

    /** Povezava je odgovor na NASO zahtevo (shema, pot in state se ujemajo), tudi ce Google vrne napako (preklic soglasja). */
    fun jeNasOdgovor(povezava: String, stanje: String): Boolean = parametriNase(povezava, stanje) != null

    private fun parametriNase(povezava: String, stanje: String): Map<String, String>? {
        if (!povezava.startsWith("$SHEMA:")) return null
        val iz = povezava.indexOf('?')
        if (iz < 0) return null
        val pot = povezava.substring(SHEMA.length + 1, iz)
        if (pot != "/oauth2redirect") return null
        // pokvarjen %-zapis (npr. %zz) vrze IllegalArgumentException; vrnemo null, ne sesujemo
        val parametri = try {
            povezava.substring(iz + 1).substringBefore('#').split('&').mapNotNull {
                val i = it.indexOf('=')
                if (i <= 0) null else URLDecoder.decode(it.substring(0, i), "UTF-8") to URLDecoder.decode(it.substring(i + 1), "UTF-8")
            }.toMap()
        } catch (e: IllegalArgumentException) { return null }
        val vracano = parametri["state"] ?: return null
        // Stalen cas: state nikoli ni skrivnost kljuca, a je dokaz, da odgovor pripada nasi zahtevi.
        if (!MessageDigest.isEqual(vracano.toByteArray(), stanje.toByteArray())) return null
        return parametri
    }

    /** osvezitveniPotecePoS: Google refresh_token_expires_in (casovno omejena prijava, npr. aplikacija v nacinu Testing); null = brez roka. */
    class Zetona(val dostop: String, val osvezitveni: String?, val potecePoS: Long, val osvezitveniPotecePoS: Long? = null)

    private val json = Json { ignoreUnknownKeys = true }
    private val obrazec = mapOf("Content-Type" to "application/x-www-form-urlencoded")

    private fun razberi(telo: String): Zetona? {
        val o = try { json.parseToJsonElement(telo) as? JsonObject } catch (e: Exception) { null } ?: return null
        val dostop = (o["access_token"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() } ?: return null
        return Zetona(
            dostop,
            // G4: prazen refresh_token ni zeton - ne sme prepisati veljavnega
            (o["refresh_token"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() },
            (o["expires_in"] as? JsonPrimitive)?.longOrNull ?: 3600L,
            (o["refresh_token_expires_in"] as? JsonPrimitive)?.longOrNull?.takeIf { it > 0 },
        )
    }

    enum class IzidPreverbe { VELJA, ZAVRNJENO, NEZNANO }

    private fun jeInvalidGrant(telo: String): Boolean =
        ((try { json.parseToJsonElement(telo) as? JsonObject } catch (e: Exception) { null })?.get("error") as? JsonPrimitive)?.contentOrNull == "invalid_grant"

    /**
     * [shranjeno] je osvezitveni zeton prijave na tem telefonu ali »zeton|client_id« (prijava, prejeta z uskladitvijo z racunalnika:
     * zeton velja samo z odjemalcem, ki ga je izdal). Zeton nima znaka »|« (KljuciMozganov.razberiVertex). Telefon je javni odjemalec:
     * client_secret racunalnika s telefona nikoli ne gre, tudi iz starega zapisa »zeton|client_id|client_secret« ne (pregled 867517b9, 3).
     */
    internal fun teloOsvezitve(shranjeno: String): String {
        val d = shranjeno.split('|')
        return if (d.size >= 2) "client_id=${enc(d[1])}&refresh_token=${enc(d[0])}&grant_type=refresh_token"
        else "client_id=${enc(ID_ODJEMALCA)}&refresh_token=${enc(shranjeno)}&grant_type=refresh_token"
    }

    /** Prijava z racunalnika brez client_secret: telefon hrani samo »zeton|client_id« (pregled 867517b9, 3). */
    fun brezSkrivnosti(shranjeno: String): String = shranjeno.split('|').take(2).joinToString("|")

    /**
     * Google je prijavo zavrnil: invalid_grant (potek, preklic) ali, pri prijavi z racunalnika, katera koli zavrnitev odjemalca (brez
     * client_secret je Google lahko ne sprejme) - pot »prijavi se na telefonu«, ne lazna napaka omrezja.
     */
    private fun zavrnjeno(shranjeno: String, o: OdgovorHttp): Boolean =
        (o.koda == 400 && jeInvalidGrant(o.telo)) || ('|' in shranjeno && (o.koda == 400 || o.koda == 401))

    /**
     * Naloga 93: zdravje tajnice brez porabe denarja - samo osvezitev zetona (ne klic modela). 400/401 = Google je prijavo
     * zavrnil (potek, preklic) -> nova prijava; drugo (5xx, 429, brez omrezja) = NEZNANO, nikoli lazna napaka ali lazna zelena.
     */
    fun preveriPrijavo(prenos: Prenos, osvezitveni: String): Pair<IzidPreverbe, Zetona?> = try {
        val o = prenos.post(NASLOV_ZETONA, obrazec, teloOsvezitve(osvezitveni), 20000L)
        when {
            o.koda == 200 -> razberi(o.telo)?.let { IzidPreverbe.VELJA to it } ?: (IzidPreverbe.NEZNANO to null)
            // Samo invalid_grant pomeni potek/preklic prijave (RFC 6749 5.2); invalid_client/invalid_request ni stvar uporabnika.
            zavrnjeno(osvezitveni, o) -> IzidPreverbe.ZAVRNJENO to null
            else -> IzidPreverbe.NEZNANO to null
        }
    } catch (e: IOException) { IzidPreverbe.NEZNANO to null }

    fun zamenjajKodo(prenos: Prenos, koda: String, preverjalnik: String): Zetona? = try {
        val telo = "client_id=${enc(ID_ODJEMALCA)}&code=${enc(koda)}&code_verifier=${enc(preverjalnik)}&grant_type=authorization_code&redirect_uri=${enc(PRESMERITEV)}"
        prenos.post(NASLOV_ZETONA, obrazec, telo, 20000L).takeIf { it.koda == 200 }?.let { razberi(it.telo) }
            ?.takeIf { it.osvezitveni != null } // G3: prijava brez osvezitvenega zetona bi po uri tiho potekla
    } catch (e: IOException) { null }

    /**
     * Osvezitev po izteku (okoli ure). null = Google je zavrnil (preklic, potek): potrebna je nova prijava.
     * IOException (brez povezave) se NE ujame: brez omrezja uporabnik ne sme biti odjavljen.
     */
    fun osvezi(prenos: Prenos, osvezitveni: String): Zetona? {
        val o = prenos.post(NASLOV_ZETONA, obrazec, teloOsvezitve(osvezitveni), 20000L)
        // NALOGA-101c (slepi pregled zdravja H4): samo invalid_grant je potekla prijava; 5xx/429/neberljiv odgovor je prehodna napaka
        // (IOException kot brez povezave), sicer bi preklop in odjava izbrisala osvezitveni zeton zaradi motnje Googlovega streznika.
        return when {
            o.koda == 200 -> razberi(o.telo) ?: throw IOException("streznik zetonov: neberljiv odgovor")
            zavrnjeno(osvezitveni, o) -> null
            else -> throw IOException("streznik zetonov ${o.koda}")
        }
    }
}

/** Dostopni zeton v pomnilniku, osvezitveni v shrambi (Keystore); pred iztekom (60 s) ga osvezi. */
class GoogleZetonOsvezevalnik(
    private val shramba: ShranjevalnikKljuca,
    private val prenos: Prenos,
    private val zdaj: () -> Long = { System.currentTimeMillis() },
) : GoogleZeton {
    private var dostop: String? = null
    private var pretece = 0L
    /** Shranjena prijava, iz katere je nastal [dostop]: uskladitev kljucev jo lahko zamenja ali odjavi mimo tega primerka. */
    private var dostopZa: String? = null

    /** [odjemalec] = client_id prijave z racunalnika: zamenjan osvezitveni zeton ga obdrzi; nova prijava na telefonu ga nima. */
    /** [za] = shranjena prijava, za katero je bil odgovor pridobljen (osvezitev); brez nje velja, kar je ta hip shranjeno (nova prijava). */
    @Synchronized fun nastavi(z: GoogleOAuth.Zetona, odjemalec: String = "", za: String? = null) {
        dostop = z.dostop; pretece = zdaj() + z.potecePoS * 1000
        // samo client_id: skrivnost starega zapisa se ob zamenjavi zetona ne prenese (pregled 867517b9, 3)
        val novo = z.osvezitveni?.let { if (odjemalec.isEmpty()) it else "$it|${odjemalec.substringBefore('|')}" }
        novo?.let { shramba.shrani(KljucGemini(it)) }
        // dostopni zeton velja samo za prijavo, iz katere je nastal - ne za tisto, ki jo je uskladitev vpisala tik zatem
        dostopZa = novo ?: za ?: shramba.preberi()?.izpostavi()
    }

    /**
     * Nova prijava na telefonu: [predZapisom] (izpraznitev projekta) in zapis zetona tecejo pod zaklepom uskladitve kljucev, da izmenjava
     * (SinhronKljucev, faza 3) med njima ne vpise prijave racunalnika cez svezo prijavo (slepi pregled delte c0f435e9, najdba 2).
     * Vrstni red zaklepov kot v zeton(): primerek, nato zaklep uskladitve.
     */
    @Synchronized fun novaPrijava(z: GoogleOAuth.Zetona, predZapisom: () -> Unit) = synchronized(SinhronKljucev.zaklep) { predZapisom(); nastavi(z) }

    /** G10: izbris pod zaklepom uskladitve (kot novaPrijava), da ga uskladitev kljucev ne prepise sredi izmenjave. */
    @Synchronized fun odjava() { dostop = null; dostopZa = null; pretece = 0; synchronized(SinhronKljucev.zaklep) { shramba.izbrisi() } }

    fun prijavljen(): Boolean = shramba.preberi() != null

    // Omrezje tece zunaj zaklepa primerka: obticala zahteva (do 30 s) ne sme zadrzati naslednjega klica, ki bi zeton morda dobil takoj.
    override fun odtisPrijave(): String? = shramba.preberi()?.izpostavi()?.let(UsmerjanjeObrata::odtis)

    /** Naloga 93: preverba prijave za zdravje tajnice; veljaven odgovor ostane kot dostopni zeton (prihrani naslednjo osvezitev). */
    fun preveri(): GoogleOAuth.IzidPreverbe {
        val os = shramba.preberi()?.izpostavi() ?: return GoogleOAuth.IzidPreverbe.NEZNANO
        val (izid, z) = GoogleOAuth.preveriPrijavo(prenos, os)
        // uskladitev kljucev je prijavo med zahtevo zamenjala ali odjavila: odgovor stare prijave ne velja za novo
        // primerjava in zapis pod zaklepom uskladitve (razsodba 6): uskladitev ne vpise prijave med njima; omrezje ni pod zaklepom
        synchronized(this) {
            synchronized(SinhronKljucev.zaklep) {
                if (shramba.preberi()?.izpostavi() != os) return GoogleOAuth.IzidPreverbe.NEZNANO
                z?.let { nastavi(it, os.substringAfter('|', ""), os) }
            }
        }
        return izid
    }

    override fun zeton(): String? {
        repeat(2) {
            val os = shramba.preberi()?.izpostavi() ?: return null
            // predpomnjen zeton velja samo za prijavo, iz katere je nastal (po usklajeni odjavi ali zamenjavi racuna ne sme vec veljati)
            synchronized(this) { if (os == dostopZa) dostop?.takeIf { zdaj() < pretece - 60_000 }?.let { return it } }
            val nov = GoogleOAuth.osvezi(prenos, os) // IOException gre naprej: brez povezave
            // uskladitev kljucev je prijavo med zahtevo zamenjala ali odjavila: odgovor stare prijave se ne shrani cez novo in ne
            // pomeni, da je nova zavrnjena - poskusi z novo
            // primerjava in zapis pod zaklepom uskladitve (razsodba 6), omrezje (osvezi) zunaj njega
            synchronized(this) {
                synchronized(SinhronKljucev.zaklep) {
                    if (shramba.preberi()?.izpostavi() == os) {
                        if (nov == null) return null
                        // Nov osvezitveni zeton (redko) zamenja starega; sicer ostane star.
                        nastavi(nov, os.substringAfter('|', ""), os)
                        return dostop
                    }
                }
            }
        }
        throw IOException("prijava se je med osvezitvijo zamenjala")
    }
}
