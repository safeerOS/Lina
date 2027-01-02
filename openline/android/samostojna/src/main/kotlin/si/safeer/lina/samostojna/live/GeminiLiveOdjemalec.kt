package si.safeer.lina.samostojna.live

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import si.safeer.lina.samostojna.PozdravPredpomnilnik
import si.safeer.lina.samostojna.razrezaviOkvirje
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.ImeTozilnik
import si.safeer.lina.samostojna.Paket
import si.safeer.lina.samostojna.SejaKlica
import si.safeer.lina.samostojna.ZapisKlica
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.SistemskoNavodilo
import si.safeer.lina.samostojna.sistemskiZapis
import java.nio.ByteBuffer
import java.time.ZonedDateTime
import java.util.Base64
import java.util.concurrent.atomic.AtomicBoolean

class GeminiLiveOdjemalec(
    val osnovniUrlApi: String = "wss://generativelanguage.googleapis.com",
    val osnovniUrlVertex: String = "wss://us-central1-aiplatform.googleapis.com",
    private val apiKljuc: ShranjevalnikKljuca,
    private val googleZeton: GoogleZeton,
    private val projekt: () -> String?,
    private val dnevnik: DnevnikKlicev,
    private val izbiraPoti: IzbiraPotiLive = IzbiraPotiLive(naVoljo = { true }, dostop = { pot ->
        when (pot) {
            PotLive.VERTEX -> odtisVertexa(googleZeton, projekt())
            PotLive.API_KLJUC -> apiKljuc.preberi()?.izpostavi()?.let(si.safeer.lina.samostojna.UsmerjanjeObrata::odtis)
        }
    }),
    private val model: String = "gemini-3.8-live",
    private val wsFabrika: WsFabrika,
    /** Ime uporabnika in rocni tozilnik za pozdrav osebne tajnice (lastnik 21. 11. 2026); prazno = »Dosegli ste glasovno tajnico.«. */
    private val imeUporabnika: () -> Pair<String, String> = { "" to "" },
    /** Spol uporabnika (»moski«, »zenski«, ...); velja samo, kadar klicatelj slisi ime. */
    private val spolUporabnika: () -> String = { "" },
    /** Ime iz imenika telefona za stevilko (null = ni v imeniku ali ni dovoljenja READ_CONTACTS); za pozdrav in zapis klica. */
    private val imeIzImenika: (String) -> String? = { null },
    /** Stevilka je med zaupanimi klicatelji (seznam izjem v nastavitvah prevzema). */
    private val zaupanKlicatelj: (String) -> Boolean = { false },
    /** Stikalo »Ime povej samo znanim klicateljem« (lastnik 23. 11. 2026, privzeto vklopljeno). Napaka = vklopljeno. */
    private val imeSamoZnanim: () -> Boolean = { true },
    /** Casovni zapis poteka pozdrava (brez vsebine klica): »dvig«, »seja nared«, »uvod poslan«, »prvi zvok Line«, »konec obrata«. */
    private val casovniZapis: (String) -> Unit = {},
    // Obdelava zvoka (lastnik 22. 11. 2026: privzeto vklopljena, z izklopom): filter suma klicatelja, omejevalnik Linine ravni, nizka obcutljivost zacetka govora.
    // Bere se sproti (stikalo »Zmanjsanje hrupa« v Nastavitvah, 24. 11. 2026): sprememba velja brez ponovnega zagona prehoda.
    private val obdelavaZvokaNastavitev: () -> Boolean = { true },
    /**
     * Dostava paketa (lastnik 23. in 24. 11. 2026, Paket.kt): stavek za dostavljalca (»Paket pričakujemo. Prosim, pustite ga pred hišo.«) ali
     * "" (izklopljeno). Prebere se sele, ko se klicatelj predstavi kot dostava; nikoli ni v sistemskem navodilu. Napaka = izklopljeno.
     */
    private val odgovorPaketa: () -> String = { "" },
    /** Najdaljsi klic (10 min); parameter samo zaradi preizkusa. */
    private val najdaljsiKlicMs: Long = 600_000L,
    /** Lokalni pozdrav (13. 12. 2026): predpomnilnik pozdravov, sintetiziranih na telefonu med zvonjenjem; null = pozdravi model. */
    private val lokalniPozdrav: PozdravPredpomnilnik? = null,
    /** Stikalo »Lokalni pozdrav« (privzeto vklopljeno); izklop = pozdravi model kot prej. Napaka = vklopljeno. */
    private val lokalniPozdravVklopljen: () -> Boolean = { true },
    /** Najdlje cakanje na model (5 s); parameter samo zaradi preizkusa. */
    private val rokOdzivaMs: Long = 5_000L,
) : GlasovniOdjemalec {
    private val obdelavaZvoka: Boolean get() = obdelavaZvokaNastavitev()

    companion object {
        const val ORODJE_SPOROCILO = "shrani_sporocilo"
        const val ORODJE_KONEC = "koncaj_klic"
        const val ORODJE_SLISNOST = "klicatelj_ne_slisi"
        /** Najdlje cakanje na konec Linega slovesa, preden se klic vseeno konca. */
        const val KONEC_VARNOSTNI_ROK_MS = 4000L
        /** Pocakamo, da se izgovor slovesa predvaja do konca (predvajalna vrsta), preden se klic prekine. */
        const val KONEC_PO_OBRATU_MS = 1500L
        const val UPORABI_CONFIG_NAMESTO_SETUP = false // uradna dokumentacija (get-started-websocket, 19. 11. 2026): vsi primeri uporabljajo "setup"
    }

    private enum class StanjePovezave {
        ZAPRT, POVEZUJE, SETUP_POSLAN, PRIPRAVLJEN
    }

    var naPrekinitev: (() -> Unit)? = null
    /** Lastnik 22. 11. 2026: ko se Lina poslovi, naj klic tudi prekine. Pokliče se po orodju koncaj_klic, ko je slovo izgovorjeno. */
    override var naKonecPogovora: (() -> Unit)? = null

    /**
     * Klicatelj pove, da Line ne slisi (22. 11. 2026): model poklice orodje klicatelj_ne_slisi, aplikacija tezavo zapise v dnevnik.
     * Mikrofona telefona se zaradi tega NE vklaplja (ukaz lastnika); Lina ponovi zadnji stavek.
     */
    override var naTezavoSlisnosti: (() -> Unit)? = null
    override var naBrezModela: ((PredajaKlica?) -> Boolean)? = null
    private val koncajCaka = java.util.concurrent.atomic.AtomicBoolean(false)
    /** Model je poklical koncaj_klic: po tem Lina ne govori vec (zvok se zavrze), klic se prekine po predvajanju slovesa. */
    @Volatile private var slovoKonec = false

    /** [s] = seja klica, ki je konec zahteval (NALOGA-113c): casovnik klica A se po spanju ne sprozi za klic B (skupna zastavica koncajCaka). */
    private fun sprozikKonec(cakaj: Long, s: SejaKlica) {
        // prekinitev klica te seje, zajeta ob zahtevi (kot T2b); polje naKonecPogovora je ob sprozitvi lahko ze od cakajocega klica
        val prekini = synchronized(vhodniMutex) { prekiniTaKlic }
        Thread({
            runCatching { Thread.sleep(cakaj) }
            val sprozi = synchronized(vhodniMutex) { seja === s && koncajCaka.compareAndSet(true, false) }
            if (sprozi) { casovniZapis("konec pogovora (Lina je klic prekinila)"); runCatching { prekini?.invoke() } }
        }, "lina-konec-klica").start()
    }
    var naNapako: ((String) -> Unit)? = null

    /**
     * T2b: prekinitev klica, zajeta ob zacetku klica (pripraviKlic, nastaviIzhod) pod vhodniMutex. Aplikacija (LokalniKrmilnik)
     * naKonecPogovora za naslednji klic prepise ze pred dvigom - branje polja ob sprozitvi bi prekinilo naslednji klic. Med predgretjem null:
     * klic se zvoni uporabniku, polje pa je se od prejsnjega klica, ki ga lahko medtem vodi druga pot.
     */
    private var prekiniTaKlic: (() -> Unit)? = null
    /** Kot [prekiniTaKlic], za drugo glasovno pot. */
    private var rezervaTaKlic: ((PredajaKlica?) -> Boolean)? = null
    @Volatile private var stKlica = 0L
    /** T2c: klic je ze prekinjen, ker modela ni (brez poti ali 5 s) - zapis, napaka in HANGUP samo enkrat na klic. */
    private var prekinjenBrezModela = false

    /** Pod vhodniMutex: nov klic dobi svojo prekinitev in stanje »se ni prekinjen«. */
    private fun zacniKlic() {
        stKlica++
        zadrzanOd = 0L
        prekiniTaKlic = if (predgretOd == 0L) naKonecPogovora else null
        rezervaTaKlic = if (predgretOd == 0L) naBrezModela else null
        prekinjenBrezModela = false
    }

    /** Pod vhodniMutex: klic [st], ce je se tekoci in se ni bil prekinjen zaradi modela; sicer null. */
    private fun prvaPrekinitevBrezModela(st: Long): BrezModela? {
        if (st != stKlica || prekinjenBrezModela) return null
        prekinjenBrezModela = true
        return BrezModela(st, prekiniTaKlic ?: {}, rezervaTaKlic)
    }

    /** Klicatelj je na zvezi, modela pa ni: klic prevzame druga glasovna pot, brez nje se prekine. */
    private inner class BrezModela(private val st: Long, private val prekini: () -> Unit, private val rezerva: ((PredajaKlica?) -> Boolean)?) {
        /**
         * Pozdrav, ki ga telefon ze predvaja, se izrece do konca: v njem klicatelj izve, da govori z umetno inteligenco. [napaka] gre v
         * naNapako, ko je odloceno, da klic ostane brez Gemini.
         */
        fun koncaj(napaka: String? = null) {
            val pozdrav = if (lokalniZacet) lokalniKonecMs - System.currentTimeMillis() else 0L
            if (pozdrav <= 0L) return predajAliPrekini(napaka)
            Thread({ runCatching { Thread.sleep(pozdrav) }; predajAliPrekini(napaka) }, "lina-predaja-klica").apply { isDaemon = true }.start()
        }

        private fun predajAliPrekini(napaka: String?) {
            val predaja = synchronized(vhodniMutex) {
                if (st != stKlica || isClosed.get()) return // klicatelj je medtem odlozil
                if (zadrzanOd > 0L) return znovaPoCakanju()
                if (modelPrihaja()) { prekinjenBrezModela = false; return } // odzval se je med pozdravom
                seja?.let { PredajaKlica(it, samoPozdrav = lokalniZacet && !it.jeKlicateljGovoril(), klicOd = klicOd) }
            }
            val predan = runCatching { rezerva?.invoke(predaja) }.getOrNull() == true
            if (!predan) synchronized(vhodniMutex) {
                if (st == stKlica && zadrzanOd > 0L) return znovaPoCakanju() // zadrzan sele med predajo
                if (st == stKlica && modelPrihaja()) { prekinjenBrezModela = false; return }
                // druge poti ni, Google pa z zetonom samo odlasa (ima svoj rok): klic ga pocaka, rok modela tece od povezave
                if (st == stKlica && cakaZeton()) { prekinjenBrezModela = false; startTimeMs = 0L; return }
            }
            napaka?.let { naNapako?.invoke(it) }
            val zaprta = zapriSejo(st) {
                if (predan) seja = null // isti klic zapise pot, ki ga je prevzela
                else {
                    // pot je odpovedala, se preden je bila zvocna pot odprta: dvignjen klic vseeno dobi zapis (prej je izginil brez sledi)
                    if (seja == null && rezerva != null) seja = SejaKlica(System.currentTimeMillis(), stevilkaNaslednjegaKlica)
                    seja?.brezGlasu()
                }
            }
            // T2: zapriSejo zapre samo sejo z modelom; brez prekinitve klica klicatelj ostane na zvezi v tisini
            if (zaprta && !predan) runCatching(prekini)
        }
    }

    /** T2d: ali ima Live vsaj eno pot zunaj premora (izberi nima stranskih ucinkov). Brez poti Lina klica ne dvigne. */
    fun imaPotLive(): Boolean = izbiraPoti.izberi() != null

    /** Kljuc, ki ga je uporabnik znova potrdil (npr. po dopolnjenem dobroimetju), konca premora ne caka. */
    fun koncajPremorKljuca() = izbiraPoti.uspeh(PotLive.API_KLJUC)

    /** Naloga 93: prijava Google ni dala zetona (potek, preklic, brez omrezja); klic gre na drugo pot, uporabnik pa mora izvedeti. */
    var naNeuspehMozganov: (() -> Unit)? = null
    /**
     * NALOGA-113: izid poti, kot ga je dal streznik (true = setupComplete, false = zavrnjena pred njim); zdravje tajnice ga shrani.
     * NALOGA-113b: tretji argument = odtis dostopa (kljuc; prijava in projekt), ki ga je ta povezava uporabila, ne tistega v shrambi ob izidu.
     */
    var naIzidPoti: ((PotLive, Boolean, String?) -> Unit)? = null
    /** Ob koncu klica: zapis (ime, stevilka, podjetje, sporocilo). Aplikacija ga zapise tudi v datoteko v mapi uporabnika. */
    var naKlicZakljucen: ((ZapisKlica) -> Unit)? = null
    /** Stevilka klicatelja za naslednji klic; nastavi jo aplikacija, preden se klic zacne. */
    @Volatile override var stevilkaNaslednjegaKlica: String = ""
    @Volatile private var seja: SejaKlica? = null

    private var izhodniCallback: ((ByteArray) -> Unit)? = null
    
    private var ws: WsPovezava? = null
    private val isClosed = AtomicBoolean(false)
    /**
     * NALOGA-113: stevec poskusov povezave; konec starejse vticnice ne sprozi ponovitve.
     * NALOGA-113c: stevec se spremeni SAMO pod vhodniMutex IN izhodMutex (vrstni red vhodni -> izhod). Preverba `poskus == poskusi.get()`
     * pod katero koli od obeh je zato atomarna z ucinkom v istem bloku: nov klic ne more zaceti med preverbo in ucinkom.
     */
    private val poskusi = java.util.concurrent.atomic.AtomicLong(0)

    /** NALOGA-113c (CodeRabbit 2): kazen poti samo, ce je poskus se tekoci - preverba in kazen pod isto kljucavnico (IzbiraPotiLive nima kljucavnic). */
    private fun kaznujPot(pot: PotLive, pricakovan: Long, dostop: String?): Boolean = synchronized(vhodniMutex) {
        if (poskusi.get() != pricakovan) false else { izbiraPoti.neuspeh(pot, dostop); true }
    }
    /** Zacetek cakanja na model (dvig ali nova povezava), za nadzornik 5 s; 0 = na model ne caka. */
    private var startTimeMs = 0L
    /** Pot in dostop poskusa, ki tece ([modelaNi]). Pod vhodniMutex, kot [zetonZa]. */
    private var tekocaPot: Pair<PotLive, String?>? = null
    /** Poskus (stevec poskusi), ki caka na zeton prijave Google. */
    private var zetonZa = -1L

    /** Pod vhodniMutex: poskus, ki tece, se nima povezave, ker prijavni streznik Google odlasa. */
    private fun cakaZeton() = stanje != StanjePovezave.ZAPRT && zetonZa == poskusi.get()

    /** Pod vhodniMutex: model je pripravljen ali pa rok za to povezavo se tece. */
    private fun modelPrihaja() = stanje == StanjePovezave.PRIPRAVLJEN ||
        stanje != StanjePovezave.ZAPRT && startTimeMs > 0L && System.currentTimeMillis() - startTimeMs <= rokOdzivaMs
    /** Zacetek pogovora s klicateljem brez cakanja v zadrzanem klicu, za rok klica; nova povezava ali druga pot ga ne zacne znova. */
    private var klicOd = 0L
    /** Klic tece brez zvocne poti (zvoni drug klic) od tega casa; 0 = ne caka. Pod vhodniMutex. */
    private var zadrzanOd = 0L

    private var stanje = StanjePovezave.ZAPRT
    private val vhodniMutex = Any()
    private val vhodnaVrsta = ArrayDeque<ByteArray>()
    private val MAKS_OKVIRJEV_V_VRSTI = 100 // max ~2 s pri 20ms

    @Volatile private var nepopolnOkvir = ByteArray(0)
    // Prevzorcenje glasu Line 24->16 kHz s stanjem med kosi (brez klikanja na mejah kosov).
    private val prevzorcevalnik = Prevzorcevalnik24v16()
    // Cistilnik zvoka klicatelja (visokopasovni 100 Hz + mehek ekspander); nov na vsak klic.
    @Volatile private var filterKlicatelja = FiltrKlicatelja()

    // Hiter in neprekinjen pozdrav (lastnik 22. 11. 2026 po klicu ob 10.39: »ko se telefon oglasi, se mora Lina takoj oglasiti«,
    // »na zacetku se je dvakrat oglasila«):
    //  - predpriprava: seja z modelom se odpre ze ob dvigu klica (pripraviKlic), ne sele ob prvem zvocnem okvirju;
    //  - uvod (»Lina se predstavi.«) gre modelu sele, ko je zvocna pot nared (nastaviIzhod), in samo enkrat na klic;
    //  - med pozdravom zvok klicatelja ne gre modelu (sum, »halo« ali odmev bi pozdrav prekinil in model bi zacel znova).
    @Volatile private var predpripravaOd = 0L
    /** T3: številka, za katero je pripravljena predpripravljena seja — predgretje za A se ne sme poslati B (preveri se ob prevzemu). */
    @Volatile private var predpripravaStevilka = ""
    @Volatile private var uvodPoslan = false
    @Volatile private var prviZvokLine = false
    @Volatile private var uvodDo = 0L
    /** Besedilo in zvok pozdrava, ki ga ta klic odigra lokalno (null = pozdravi model); odloci se ob pripravi klica. */
    @Volatile private var lokalniBesedilo: String? = null
    @Volatile private var lokalniPcm: ByteArray? = null
    @Volatile private var lokalniZacet = false
    @Volatile private var lokalniKonecMs = 0L
    // Zgodnji pozdrav (lastnik 22. 11. 2026: »takoj ko se javi, naj zacne govoriti«): od dviga do aktivnega klica mine ~2 s (Android/operater),
    // model pa potrebuje ~1 s do prvega zvoka. Uvod gre modelu takoj, ko je seja pripravljena; zvok se do zvocne poti shrani in se ob njej takoj preda.
    private val izhodMutex = Any()
    private val predpomnjenIzhod = java.util.ArrayDeque<ByteArray>()
    private val MAKS_PREDPOMNJENIH_OKVIRJEV = 750 // 15 s

    private fun oddajIzhod(okvir: ByteArray) {
        // Brez zajema izhodnega zvoka (slepi pregled 17t, N10; lastnik 22. 11. 2026: osebni nacin = samo prepis, NIKOLI posnetek zvoka).
        synchronized(izhodMutex) {
            val cb = izhodniCallback
            if (cb != null) cb(okvir) else if (predpomnjenIzhod.size < MAKS_PREDPOMNJENIH_OKVIRJEV) predpomnjenIzhod.addLast(okvir)
        }
    }
    private val NAJDLJE_POZDRAV_MS = 15_000L
    private val PREDPRIPRAVA_VELJA_MS = 30_000L

    /** Lastnik 13. 12. 2026: sejo odpremo 1 s PRED prevzemom, da je ob dvigu ze nared. 0 = ni predgretja. */
    @Volatile private var predgretOd = 0L
    /** Predgreta seja, ki je ob dvigu starejsa od tega, se ne uporabi (klic se ni prevzel): odpre se nova. */
    @Volatile internal var predgretjeVeljaMs = 10_000L

    /**
     * Predgretje med zvonjenjem (1 s pred prevzemom): odpre sejo z modelom, stevilko klicatelja pa nastavi PRED setupom, ker sistemsko
     * navodilo (ime lastnika samo znanim) nastane ob setupu. Ce klica Lina ne prevzame, se predgretje preklice (preklicPredgretja).
     */
    fun predgrej(stevilka: String) {
        // Zvonjenje drugega klica ne sme poseci v Linin zivi klic (seja, izhod, zapis, stevilka).
        if (klicJeZiv()) { casovniZapis("predgretje preskoceno (Lina ze vodi klic)"); return }
        stevilkaNaslednjegaKlica = stevilka
        predgretOd = System.currentTimeMillis()
        pripraviKlicNotranji()
        casovniZapis("seja predgreta med zvonjenjem")
        // Predgreta seja, ki je nihce ne prevzame, se zapre sama (podatki gredo Googlu samo za klic, ki ga Lina res prevzame).
        val moj = predgretOd
        Thread({
            runCatching { Thread.sleep(predgretjeVeljaMs) }
            if (predgretOd == moj && moj != 0L) preklicPredgretja()
        }, "lina-predgretje-rok").apply { isDaemon = true }.start()
    }

    /** Ali Lina ta trenutek vodi klic (seja zapisa klica obstaja in ni zakljucena). */
    private fun klicJeZiv(): Boolean = seja != null && !isClosed.get() && (stanje != StanjePovezave.ZAPRT || zadrzanOd > 0L)

    /** Klic ni bil prevzet (lastnik se je oglasil sam, klicatelj je odlozil, pot ni dovoljena): seja se zapre brez zapisa klica. */
    fun preklicPredgretja() {
        if (predgretOd == 0L) return
        predgretOd = 0L
        casovniZapis("predgretje preklicano (klic ni prevzet)")
        konecKlica()
    }

    /**
     * Ob dvigu klica: odpre sejo z modelom vnaprej, da je ob zacetku zvoka ze pripravljena. Napaka ni usodna (nastaviIzhod zacne znova).
     * [predaja] je vedno null: Gemini je prva pot klica ([naslednjaGlasovnaPot]).
     */
    override fun pripraviKlic(predaja: PredajaKlica?) {
        val od = predgretOd
        if (od != 0L) {
            predgretOd = 0L
            val sveze = System.currentTimeMillis() - od < predgretjeVeljaMs
            // T3: predgretjo uporabi samo za iste klicatelja; druga številka -> nova seja (predgretje za A ne sme B-ju).
            if (sveze && stevilkaNaslednjegaKlica == predpripravaStevilka && !isClosed.get() && stanje != StanjePovezave.ZAPRT) {
                // seja je ze odprta: samo osvezi prekinitev klica (LokalniKrmilnik jo nastavi sele po predgretju)
                synchronized(vhodniMutex) { prekiniTaKlic = naKonecPogovora; rezervaTaKlic = naBrezModela; prekinjenBrezModela = false }
                casovniZapis("dvig: seja je ze predgreta")
                return
            }
        }
        pripraviKlicNotranji()
    }

    /** Besedilo pozdrava za ta klic: isto pravilo imena kot sistemsko navodilo (ime samo znanim klicateljem). */
    private fun besediloPozdrava(stevilka: String = stevilkaNaslednjegaKlica): String {
        val (ime, tozilnik) = imeZaTaKlic(stevilka)
        return ImeTozilnik.pozdrav(ime, tozilnik, zdaj = ZonedDateTime.now())
    }

    /** Lokalna priprava med zvonjenjem: sintetizira pozdrav vnaprej (nic ne gre v oblak). Klice ga zvonjenje, ne glede na predgretje seje. */
    fun pripraviLokalniPozdrav(stevilka: String) {
        val p = lokalniPozdrav ?: return
        if (!runCatching(lokalniPozdravVklopljen).getOrDefault(true)) return
        // Stevilka je argument: polje stevilkaNaslednjegaKlica ostane Lininemu zivemu klicu.
        runCatching { p.pripravi(besediloPozdrava(stevilka)) }
    }

    private fun pripraviKlicNotranji() {
        val lokBes = if (lokalniPozdrav != null && runCatching(lokalniPozdravVklopljen).getOrDefault(true)) runCatching { besediloPozdrava() }.getOrNull() else null
        val lokPcm = lokBes?.let { lokalniPozdrav?.vzemi(it) }
        val rod = synchronized(vhodniMutex) {
            lokalniBesedilo = if (lokPcm != null) lokBes else null
            lokalniPcm = lokPcm
            lokalniZacet = false
            val r = synchronized(izhodMutex) { poskusi.incrementAndGet() } // zaprtje prejsnje seje ni napaka te poti
            // NALOGA-113d (CodeRabbit na 113c): zahteva za konec klica A ne sme preziveti do klica B - do nastaviIzhod `seja` se kaze na A
            koncajCaka.set(false)
            slovoKonec = false // sicer bi se zacetek pozdrava, ki pride pred zvocno potjo, po klicu s slovesom zavrgel
            zacniKlic()
            ws?.zapri(1000, "Nov klic")
            ws = null
            stanje = StanjePovezave.POVEZUJE
            vhodnaVrsta.clear()
            startTimeMs = System.currentTimeMillis() // rok 5 s tece tudi, ko Google z zetonom odlasa
            nepopolnOkvir = ByteArray(0)
            isClosed.set(false)
            synchronized(izhodMutex) { izhodniCallback = null; predpomnjenIzhod.clear() }
            uvodPoslan = false
            prviZvokLine = false
            uvodDo = 0L
            predpripravaOd = System.currentTimeMillis()
            predpripravaStevilka = stevilkaNaslednjegaKlica
            r
        }
        casovniZapis("dvig klica, priprava seje")
        povezi(rod)
    }

    /** Povezava na svoji niti: prijavni streznik Google sme odlasati do 30 s. */
    private fun povezi(rod: Long, pot: PotLive? = null) =
        Thread({ runCatching { poskusiPovezavo(pricakovan = rod, zelena = pot) } }, "lina-live-priprava").apply { start() }

    /** Ali klicatelj sme slisati ime lastnika (AGENTS.md »Pozdrav: ime lastnika samo znanim klicateljem«). Vsaka napaka = neznan = brez imena. */
    private fun imeZaTaKlic(stevilka: String = stevilkaNaslednjegaKlica): Pair<String, String> {
        val ime = runCatching(imeUporabnika).getOrDefault("" to "")
        val samoZnanim = runCatching(imeSamoZnanim).getOrDefault(true)
        // Prazno ime z rocnim tozilnikom se vedno izgovori ime (imeVTozilniku vrne rocni zapis), zato preskok samo, ce sta prazna oba.
        if (!samoZnanim || (ime.first.isBlank() && ime.second.isBlank())) return ime
        val t0 = System.nanoTime()
        val znan = stevilka.isNotBlank() &&
            (runCatching { imeIzImenika(stevilka) != null }.getOrDefault(false) || runCatching { zaupanKlicatelj(stevilka) }.getOrDefault(false))
        // Samo trajanje (brez stevilke in imena): zacetek klica se ne sme opazno upocasniti.
        casovniZapis("imenik preverjen v ${(System.nanoTime() - t0) / 1_000_000} ms")
        return ImeTozilnik.imeZaPozdrav(ime, samoZnanim, znan)
    }

    private fun posljiUvodCeNared() {
        // Lokalni pozdrav: model ne dobi uvoda (klicatelj je pozdrav ze slisal na telefonu); poslusa od konca predvajanja.
        if (lokalniBesedilo != null) { synchronized(vhodniMutex) { uvodPoslan = true }; return }
        val poslji = synchronized(vhodniMutex) {
            if (uvodPoslan || stanje != StanjePovezave.PRIPRAVLJEN || isClosed.get()) false
            else {
                uvodPoslan = true
                uvodDo = System.currentTimeMillis() + NAJDLJE_POZDRAV_MS
                true
            }
        }
        // gemini-3.8-live: besedilo gre prek realtimeInput.text (ai.google.dev, get-started-websocket)
        if (poslji) {
            casovniZapis("uvod poslan modelu")
            ws?.posiljiBesedilo("""{"realtimeInput":{"text":"Lina se predstavi."}}""")
        }
    }

    private fun maskirajSkrivnosti(besedilo: String): String {
        return besedilo.replace(Regex("key=[^&\\s]+"), "key=SKRITO").replace(Regex("Bearer\\s+[^&\\s]+"), "Bearer SKRITO")
    }

    /**
     * [pricakovan] (NALOGA-113b, CodeRabbit 2, slepi pregled 3): vrednost stevca poskusov, ko je bil poskus sprozen (pripraviKlic,
     * vKlic, ponovitev po koncu vticnice). Ce se je medtem zacel nov klic ali poskus (tudi med blokirajoco osvezitvijo zetona),
     * ta poskus ne spremeni nicesar: ne zapre stanja, ne kaznuje poti, ne odpre povezave. [zelena] = pot za ta poskus; null = prva na vrsti.
     */
    private fun poskusiPovezavo(zacasnaNapaka: Boolean = false, pricakovan: Long, zelena: PotLive? = null) {
        fun zastarel() = poskusi.get() != pricakovan
        if (isClosed.get() || zastarel()) return
        val pot = zelena ?: izbiraPoti.izberi()
        if (pot == null) {
            val brezModela = synchronized(vhodniMutex) {
                if (zastarel()) return
                stanje = StanjePovezave.ZAPRT
                prvaPrekinitevBrezModela(stKlica) ?: return
            }
            dnevnik.sistemskiZapis("Ni na voljo nobena pot za povezavo.")
            // ni poti: koncaj klic, sicer vsak okvir zvoka ponovi poskus in zapis
            naNapako?.invoke("Ni na voljo nobena pot")
            brezModela.koncaj()
            return
        }

        val url: String
        val modelPath: String
        var jeApiKljuc = false
        val glave = mutableMapOf<String, String>()
        // premor poti in zavrnitev v zdravju veljata dostopu, ki ga ta poskus uporabi, ne kasneje vnesenemu (NALOGA-113b, CodeRabbit 5)
        val dostop: String?

        when (pot) {
            PotLive.API_KLJUC -> {
                val kljuc = apiKljuc.preberi()?.izpostavi()
                dostop = kljuc?.let(si.safeer.lina.samostojna.UsmerjanjeObrata::odtis)
                // NALOGA-95: Googlu gre samo kljuc Google API (Gemini); kljuc drugega ponudnika (Claude, OpenAI ...) nikoli v naslov
                if (kljuc == null || !jeKljucGoogleApi(kljuc)) {
                    if (!kaznujPot(pot, pricakovan, dostop)) return
                    return poskusiPovezavo(zacasnaNapaka, pricakovan)
                }
                // kljuc v glavi kot Googlov SDK google-genai (live.py: x-goog-api-key), ne v naslovu: naslov gre v izjeme in dnevnike
                // (pregled 867517b9, 7)
                url = "${osnovniUrlApi}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
                glave["x-goog-api-key"] = kljuc
                modelPath = "models/$model"
                jeApiKljuc = true
            }
            PotLive.VERTEX -> {
                dostop = izbiraPoti.dostop(pot)
                synchronized(vhodniMutex) { if (zastarel()) return; tekocaPot = pot to dostop; zetonZa = pricakovan }
                val zeton = try { googleZeton.zeton() } catch (e: Exception) { null }
                val p = projekt()
                if (zeton == null || p == null) {
                    if (zastarel()) return
                    naNeuspehMozganov?.invoke()
                    if (!kaznujPot(pot, pricakovan, dostop)) return
                    return poskusiPovezavo(zacasnaNapaka, pricakovan)
                }
                val location = "us-central1"
                url = "wss://${location}-aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1beta1.LlmBidiService/BidiGenerateContent"
                glave["Authorization"] = "Bearer $zeton"
                modelPath = "projects/$p/locations/$location/publishers/google/models/$model"
            }
        }

        // CAS: med preverbo zgoraj in tu se lahko zacne nov klic; ponovitev starega takrat ne prevzame stevca. Zapoznel zeton klica, ki ga je
        // medtem prevzela druga pot ali je koncan, povezave ne odpre.
        val poskus = synchronized(vhodniMutex) {
            if (isClosed.get() || synchronized(izhodMutex) { !poskusi.compareAndSet(pricakovan, pricakovan + 1) }) return
            tekocaPot = pot to dostop
            startTimeMs = System.currentTimeMillis()
            pricakovan + 1
        }

        val listener = object : WsPoslusalec {
            private val koncana = AtomicBoolean(false)
            @Volatile private var sprejeta = false

            override fun onOpen(povezava: WsPovezava) {
                val sendSetup = synchronized(vhodniMutex) {
                    // NALOGA-113 (slepi pregled 7b): zastarela vticnica ne sme nadomestiti tekoce
                    if (isClosed.get() || stanje == StanjePovezave.ZAPRT || poskus != poskusi.get()) {
                        povezava.zapri(1000, "Konec klica")
                        false
                    } else {
                        ws = povezava
                        stanje = StanjePovezave.SETUP_POSLAN
                        true
                    }
                }
                if (!sendSetup) return
                izbiraPoti.uspeh(pot)
                val (ime, tozilnik) = imeZaTaKlic()
                val sysNav = SistemskoNavodilo.zgradiZaKlic(ZonedDateTime.now(), ime, tozilnik, lokalniPozdrav = lokalniBesedilo != null, spol = runCatching(spolUporabnika).getOrDefault(""))
                
                val keySetupStr = if (UPORABI_CONFIG_NAMESTO_SETUP && jeApiKljuc) "config" else "setup"
                val setup = buildJsonObject {
                    putJsonObject(keySetupStr) {
                        put("model", modelPath)
                        putJsonObject("systemInstruction") {
                            putJsonArray("parts") { add(buildJsonObject { put("text", sysNav) }) }
                        }
                        putJsonObject("generationConfig") {
                            putJsonArray("responseModalities") { add(JsonPrimitive("AUDIO")) }
                            // Izmerjeno 11. 11. 2026 (racunalniska pot, live/navodilo.ts): brez languageCode sl-SI model del izrekov razume kot hrvascino.
                            putJsonObject("speechConfig") {
                                put("languageCode", "sl-SI")
                                putJsonObject("voiceConfig") {
                                    putJsonObject("prebuiltVoiceConfig") { put("voiceName", "Kore") }
                                }
                            }
                        }
                        // Prepis govora klicatelja in Line: podlaga za dobesedni zapis klica.
                        // Nizja obcutljivost zacetka govora: sum v ozadju ne sproziva govora in prekinitev (privzeto je visoka). Vir: Live API, RealtimeInputConfig.
                        if (obdelavaZvoka) putJsonObject("realtimeInputConfig") {
                            putJsonObject("automaticActivityDetection") { put("startOfSpeechSensitivity", "START_SENSITIVITY_LOW") }
                        }
                        putJsonObject("inputAudioTranscription") {}
                        putJsonObject("outputAudioTranscription") {}
                        putJsonArray("tools") {
                            add(buildJsonObject {
                                putJsonArray("functionDeclarations") {
                                    add(buildJsonObject {
                                        put("name", ORODJE_SLISNOST)
                                        put("description", "Poklici ga takoj, ce klicatelj reče, da te ne slisi (»ne slisim«, »halo, je kdo tam«, »nic ne slisim«), ali ce vec kot enkrat zaporedoma samo reče »halo«. Nato ponovi zadnji stavek.")
                                        putJsonObject("parameters") { put("type", "OBJECT"); putJsonObject("properties") {} }
                                    })
                                    add(buildJsonObject {
                                        put("name", ORODJE_KONEC)
                                        put("description", "Konca klic. Poklici ga SAMO potem, ko si izrekla slovo in je klicatelj sporocilo zapisal ali ne zeli nic sporociti.")
                                        putJsonObject("parameters") { put("type", "OBJECT"); putJsonObject("properties") {} }
                                    })
                                    add(buildJsonObject {
                                        put("name", ORODJE_SPOROCILO)
                                        put("description", "Zapise sporocilo klicatelja. Poklici ga, ko klicatelj pove sporocilo, in ga pred koncem klica se enkrat dopolni z imenom, priimkom in podjetjem, ce so znani.")
                                        putJsonObject("parameters") {
                                            put("type", "OBJECT")
                                            putJsonObject("properties") {
                                                putJsonObject("ime") { put("type", "STRING"); put("description", "Ime klicatelja.") }
                                                putJsonObject("priimek") { put("type", "STRING"); put("description", "Priimek klicatelja.") }
                                                putJsonObject("podjetje") { put("type", "STRING"); put("description", "Podjetje klicatelja, samo ce ga je povedal.") }
                                                putJsonObject("sporocilo") { put("type", "STRING"); put("description", "Kratek povzetek sporocila, ki ga je klicatelj pustil.") }
                                            }
                                        }
                                    })
                                }
                            })
                        }
                    }
                }.toString()
                povezava.posiljiBesedilo(setup)
            }

            override fun onText(besedilo: String) {
                // slepi pregled 113b (2): zapirajoca se vticnica (close, ne cancel) lahko se dostavi sporocila - ne veljajo za nov klic
                if (poskus != poskusi.get()) return
                if (!sprejeta && besedilo.contains("\"setupComplete\"") && poskus == poskusi.get()) {
                    sprejeta = true
                    runCatching { naIzidPoti?.invoke(pot, true, dostop) }
                }
                obdelajSporocilo(besedilo, poskus)
            }

            override fun onError(napaka: Throwable) {
                val msg = napaka.message ?: napaka.javaClass.simpleName
                val varnoSporocilo = maskirajSkrivnosti(msg)
                dnevnik.sistemskiZapis("Napaka povezave: $varnoSporocilo")
                konecVticnice(zavrnitev = jeZavrnjenoRokovanje(napaka))
            }

            override fun onClose(koda: Int, razlog: String) {
                val maskiran = maskirajSkrivnosti(razlog)
                val textRazlog = if (maskiran.isBlank()) "brez razloga" else maskiran
                // Zaprtje, ki ga je sprozil klic sam (konec klica, Lina prekine klic), ni napaka: prej je nastal prazen zapis
                // »Zaprto (koda 1000)« poleg pravega zapisa klica (22. 11. 2026 ob 12.49 in 13.19).
                // zastarela vticnica (nov klic jo je zaprl) ne pise zapisa
                if (!isClosed.get() && poskus == poskusi.get()) dnevnik.sistemskiZapis("Zaprto (koda $koda): $textRazlog")
                // zaprtje s strani streznika pred setupComplete s 1007/1008 = pot zavrnjena (avtentikacija, projekt, model);
                // 1001/1011/1013 (izpad, preobremenitev) niso trajna zavrnitev. Kode Googla NEPREVERJENE (NALOGA-113).
                konecVticnice(zavrnitev = koda == 1007 || koda == 1008)
            }

            /**
             * NALOGA-113: prvi konec TE vticnice (napaka ali zaprtje; OkHttp poklice enega, lazne fabrike oba) kaznuje pot in enkrat ponovi
             * na naslednjo (pot v premoru -> brez zanke). Stanje POVEZUJE, ne ZAPRT: onOpen nove seje bi se sicer zaprl sam. Stara
             * vticnica (nov poskus ali nov klic je ze tekel) ne spremeni nicesar. Zavrnitev pred setupComplete gre v zdravje (naIzidPoti).
             */
            private fun konecVticnice(zavrnitev: Boolean) {
                if (!koncana.compareAndSet(false, true)) return
                val ponovi = synchronized(vhodniMutex) {
                    if (poskus != poskusi.get()) return // slepi pregled 7a: preverba in stanje pod isto kljucavnico
                    // po slovesu: klic konca casovnik (sprozikKonec), nova seja bi pogovor zacela znova
                    if (slovoKonec) { ws = null; stanje = StanjePovezave.ZAPRT; return }
                    if (zadrzanOd > 0L) return znovaPoCakanju()
                    val p = !isClosed.get()
                    stanje = if (p) StanjePovezave.POVEZUJE else StanjePovezave.ZAPRT
                    // slepi pregled 4: nadzornik 5 s v vKlic steje od zacetka ponovitve, ne od prve seje klica
                    if (p) startTimeMs = System.currentTimeMillis()
                    if (p) {
                        // NALOGA-113b (CodeRabbit 1): nova seja ne nadaljuje pozdrava stare - rok pozdrava ne sme dusiti klicatelja.
                        // Ce pozdrav se ni prisel do klicatelja (ni zvoka ali je samo v predpomnilniku pred zvocno potjo), ga nova seja
                        // poslje znova; odrezan zacetek iz predpomnilnika se zavrze. Ce je ze slisal del pozdrava: brez podvojenega.
                        uvodDo = 0L
                        nepopolnOkvir = ByteArray(0)
                        synchronized(izhodMutex) {
                            if (!prviZvokLine || izhodniCallback == null) {
                                uvodPoslan = false
                                prviZvokLine = false
                                predpomnjenIzhod.clear()
                            }
                        }
                    }
                    p
                }
                if (!ponovi) return
                if (zavrnitev && !sprejeta) runCatching { naIzidPoti?.invoke(pot, false, dostop) }
                // NALOGA-113b/113c (CodeRabbit 2): med sinhroniziranim blokom in tu se lahko zacne nov klic - ta vticnica nato ne kaznuje
                // poti (preverba in kazen atomarno, kaznujPot) in ne odpre povezave s stanjem novega klica (poskusiPovezavo: CAS)
                if (!kaznujPot(pot, poskus, dostop)) return
                // slepi pregled 7d: na niti OkHttp nobena izjema ne sme uiti
                runCatching { poskusiPovezavo(true, poskus) }
            }
        }

        try {
            val novaWs = wsFabrika.odpri(url, glave, listener)
            synchronized(vhodniMutex) {
                if (isClosed.get() || stanje == StanjePovezave.ZAPRT || poskus != poskusi.get()) {
                    novaWs.zapri(1000, "Konec klica")
                } else ws = novaWs
            }
        } catch (e: Exception) {
            if (!kaznujPot(pot, poskus, dostop)) return // NALOGA-113b/113c: nov klic ali poskus je ze tekel
            val msg = e.message ?: e.javaClass.simpleName
            val varnoSporocilo = maskirajSkrivnosti(msg)
            dnevnik.sistemskiZapis("Napaka pri vzpostavitvi: $varnoSporocilo")
            synchronized(vhodniMutex) {
                if (poskus != poskusi.get()) return // NALOGA-113b: nov klic ali poskus je ze tekel
                // NALOGA-113: ob ponovitvi POVEZUJE, sicer se onOpen nove seje zapre sam
                stanje = if (!zacasnaNapaka && !isClosed.get()) StanjePovezave.POVEZUJE else StanjePovezave.ZAPRT
            }
            if (!zacasnaNapaka) poskusiPovezavo(true, poskus) // ponovitev enkrat
            else dnevnik.sistemskiZapis("Povezava z modelom je padla")
        }
    }

    /**
     * Dostava paketa: koda presodi izrek klicatelja (Paket.jeDostava) in modelu poslje dobesedni stavek, najvec enkrat na klic. Telefon nima
     * govora iz kode, zato stavek izgovori model (kot uvod »Lina se predstavi.«). [celIzrek] = konec obrata (turnComplete); zvok ali prepis
     * modela NI meja (klicatelj lahko Lini skoci v besedo). Med odlomki prepisa velja samo vzorec, ki ga nadaljevanje izreka ne spremeni.
     */
    private fun preveriPaket(s: SejaKlica, celIzrek: Boolean, povezava: WsPovezava?) {
        if (slovoKonec || s.jePaketPovedan()) return
        val izrek = s.izrekObrata()
        if (izrek.isBlank() || !Paket.jeDostava(izrek, celIzrek)) return
        val stavek = runCatching(odgovorPaketa).getOrDefault("").trim()
        if (stavek.isEmpty() || !s.oznaciPaket()) return
        casovniZapis("dostava paketa zaznana, stavek poslan modelu")
        val navodilo = "Klicatelj je dostavljalec paketa. Povej mu dobesedno samo tole: »$stavek« Nato ga vprasaj, ali zeli pustiti sporocilo; ce ne, se vljudno poslovi."
        povezava?.posiljiBesedilo(buildJsonObject { putJsonObject("realtimeInput") { put("text", navodilo) } }.toString())
    }

    /**
     * Prepis govora (vhod = klicatelj, izhod = Lina) in klic orodja shrani_sporocilo; odgovor orodja gre modelu nazaj.
     * NALOGA-113c: [s] in [povezava] sta seja in vticnica, zajeti pod preverbo generacije [poskus] - prepis in odgovor nikoli v klic B.
     */
    private fun obdelajPrepisInOrodje(msg: String, s: SejaKlica?, povezava: WsPovezava?, poskus: Long) {
        if (!msg.contains("Transcription") && !msg.contains("toolCall") && !msg.contains("\"turnComplete\"")) return
        if (s == null) return
        try {
            val koren = Json.parseToJsonElement(msg).jsonObject
            koren["serverContent"]?.jsonObject?.let { sc ->
                sc["inputTranscription"]?.jsonObject?.get("text")?.jsonPrimitive?.contentOrNull?.let { s.dodajVhod(it); preveriPaket(s, celIzrek = false, povezava) }
                sc["outputTranscription"]?.jsonObject?.get("text")?.jsonPrimitive?.contentOrNull?.let { s.dodajIzhod(it) }
            }
            if (msg.contains("\"turnComplete\"")) { preveriPaket(s, celIzrek = true, povezava); s.konecObrata() }
            val klici = koren["toolCall"]?.jsonObject?.get("functionCalls")?.jsonArray ?: return
            val odgovori = klici.mapNotNull { k ->
                val f = k.jsonObject
                val ime = f["name"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val id = f["id"]?.jsonPrimitive?.contentOrNull
                if (ime == ORODJE_KONEC) {
                    // Lastnik 22. 11. 2026: po slovesu Lina ne reče nič več, klic se prekine. Modelu NE odgovorimo (sicer bi govoril naprej),
                    // zvok, ki bi prišel po slovesu, se zavrže, klic pa se prekine, ko je slovo predvajano.
                    // NALOGA-113c: zastavici klica samo, ce je poskus se tekoci (nastaviIzhod klica B ju ponastavi sele po spremembi stevca)
                    val zacni = synchronized(vhodniMutex) {
                        if (poskus != poskusi.get()) return@mapNotNull null
                        slovoKonec = true
                        koncajCaka.compareAndSet(false, true)
                    }
                    if (zacni) sprozikKonec(KONEC_VARNOSTNI_ROK_MS, s)
                    return@mapNotNull null
                }
                if (ime == ORODJE_SLISNOST && poskus == poskusi.get()) {
                    casovniZapis("klicatelj javlja, da Line ne slisi (mikrofon ostane utisan)")
                    runCatching { naTezavoSlisnosti?.invoke() }
                }
                if (ime == ORODJE_SPOROCILO) {
                    val a = f["args"]?.jsonObject
                    fun polje(n: String) = a?.get(n)?.jsonPrimitive?.contentOrNull
                    s.shraniSporocilo(polje("ime"), polje("priimek"), polje("podjetje"), polje("sporocilo"))
                }
                buildJsonObject {
                    if (id != null) put("id", id)
                    put("name", ime)
                    putJsonObject("response") { put("izid", when (ime) { ORODJE_SPOROCILO -> "zapisano"; ORODJE_KONEC -> "v redu"; ORODJE_SLISNOST -> "v redu, ponovi zadnji stavek"; else -> "neznano orodje" }) }
                }
            }
            if (odgovori.isNotEmpty()) {
                val odg = buildJsonObject {
                    putJsonObject("toolResponse") { putJsonArray("functionResponses") { odgovori.forEach { add(it) } } }
                }.toString()
                povezava?.posiljiBesedilo(odg)
            }
        } catch (e: Exception) { }
    }

    /** Zapis klica ob koncu: vedno nastane, tudi ce zvok ni deloval (takrat z razlogom). */
    private fun zakljuciKlic() {
        val s = synchronized(vhodniMutex) { seja.also { seja = null } } ?: return
        val zapis = s.zapisi(dnevnik, imeIzImenika)
        if (zapis == null) {
            naNapako?.invoke(ZAPIS_NI_SHRANJEN)
            return
        }
        try { naKlicZakljucen?.invoke(zapis) } catch (e: Exception) { }
    }

    /** [poskus] = poskus vticnice, ki je sporocilo dostavila (ponovni pregled 113b: preverba pod isto kljucavnico kot PRIPRAVLJEN). */
    private fun obdelajSporocilo(msg: String, poskus: Long) {
        fun velja() = poskus == poskusi.get()
        // NALOGA-113c (CodeRabbit 1): preverba na zacetku onText ni atomarna z ucinki - nit vticnice A lahko obstane, medtem ko se
        // zacne klic B. Zato vsak ucinek ponovi preverbo pod kljucavnico, pod katero se stevec spreminja (glej poskusi): stanje pod
        // vhodniMutex, zvok in prekinitev pod izhodMutex. Seja in vticnica sta zajeti tu, prepis in odgovori orodij gredo v A, ne v B.
        val (s, povezava) = synchronized(vhodniMutex) { if (!velja()) return; seja to ws }
        obdelajPrepisInOrodje(msg, s, povezava, poskus)
        if (msg.contains("\"setupComplete\"")) {
            val zaPosiljanje = mutableListOf<ByteArray>()
            val doSend = synchronized(vhodniMutex) {
                if (isClosed.get() || stanje == StanjePovezave.ZAPRT || poskus != poskusi.get()) {
                    false
                } else {
                    stanje = StanjePovezave.PRIPRAVLJEN
                    zaPosiljanje.addAll(vhodnaVrsta)
                    vhodnaVrsta.clear()
                    true
                }
            }
            if (doSend) {
                // Uvod samo enkrat in sele z zvocno potjo. Okvirji, zbrani pred pripravljeno sejo (sum pred pozdravom), se zavrzejo:
                // model bi jih vzel kot govor klicatelja in pozdrav prekinil (klic 22. 11. 2026 ob 10.39: dva pozdrava).
                posljiUvodCeNared()
            }
        }
        if (msg.contains("\"interrupted\"")) {
            synchronized(izhodMutex) {
                if (!velja()) return
                casovniZapis("model je prekinil Linin govor (interrupted)")
                s?.prekinjenObrat()
                nepopolnOkvir = ByteArray(0)
            }
            // slepi pregled 113c (2): povratni klic zunaj kljucavnic (klic v odjemalca na tej niti bi obrnil vrstni red izhod -> vhod)
            if (velja()) naPrekinitev?.invoke()
        }
        // Lokalni pozdrav tece: ce model kljub navodilu spregovori, njegovi okvirji ne smejo prekriti pozdrava.
        val zadrziModel = lokalniBesedilo != null && System.currentTimeMillis() < lokalniKonecMs
        val dataStrs = if (slovoKonec || zadrziModel) emptyList() else izlusciBase64Audio(msg)
        if (dataStrs.isNotEmpty()) synchronized(izhodMutex) {
            if (!velja()) return // zvok A ne gre v izhod B in ostanek okvirja A ne pred zvok B
            for (dataStr in dataStrs) {
                val decoded = Base64.getDecoder().decode(dataStr)
                val skupaj = nepopolnOkvir + prevzorcevalnik.obdelaj(decoded).let { if (obdelavaZvoka) IzhodniLimiter.obdelaj(it) else it }
                var offset = 0
                while (skupaj.size - offset >= 640) {
                    if (!prviZvokLine) { prviZvokLine = true; casovniZapis("prvi zvok Line klicatelju") }
                    val okvir = skupaj.copyOfRange(offset, offset + 640)
                    oddajIzhod(okvir)
                    offset += 640
                }
                nepopolnOkvir = skupaj.copyOfRange(offset, skupaj.size)
            }
        }
        // Ob koncu govora ostanek dopolnimo s tisino do polnega okvirja (20 ms = 640 B).
        if (msg.contains("\"turnComplete\"")) {
            synchronized(izhodMutex) { if (!velja()) return; izprazniOstanek() }
            // Pozdrav je izrecen: od zdaj model poslusa klicatelja. (Konec obrata A ne odpre zvoka klicatelja B med pozdravom B.)
            val konec = synchronized(vhodniMutex) { if (!velja()) return; uvodDo = 0L; koncajCaka.get() }
            casovniZapis("konec obrata Line")
            if (konec && s != null) { sprozikKonec(KONEC_PO_OBRATU_MS, s) }
        }
    }

    private fun izprazniOstanek() {
        if (nepopolnOkvir.isNotEmpty()) {
            val padded = ByteArray(640)
            System.arraycopy(nepopolnOkvir, 0, padded, 0, minOf(640, nepopolnOkvir.size))
            nepopolnOkvir = ByteArray(0)
            oddajIzhod(padded)
        }
    }

    private fun izlusciBase64Audio(msg: String): List<String> {
        val rezultati = mutableListOf<String>()
        try {
            val elem = Json.parseToJsonElement(msg)
            val serverContent = elem.jsonObject["serverContent"]?.jsonObject ?: return rezultati
            val modelTurn = serverContent["modelTurn"]?.jsonObject ?: return rezultati
            val parts = modelTurn["parts"]?.jsonArray ?: return rezultati
            for (p in parts) {
                val inlineData = p.jsonObject["inlineData"]?.jsonObject ?: continue
                val data = inlineData["data"]?.jsonPrimitive?.content
                if (data != null) rezultati.add(data)
            }
        } catch (e: Exception) { }
        return rezultati
    }

    override fun vKlic(okvir: ByteArray) {
        if (isClosed.get()) return
        val okvirCist = if (obdelavaZvoka) filterKlicatelja.obdelaj(okvir) else okvir
        var needsConnect = false
        var rod = 0L
        var isReady = false
        val st = synchronized(vhodniMutex) {
            // caka na konec pozdrava, nato klic prevzame druga pot ([BrezModela]); po slovesu nove povezave ni
            if (prekinjenBrezModela || (slovoKonec && stanje == StanjePovezave.ZAPRT)) return
            if (stanje == StanjePovezave.ZAPRT) {
                stanje = StanjePovezave.POVEZUJE
                startTimeMs = System.currentTimeMillis()
                needsConnect = true
                rod = poskusi.get()
            }
            if (stanje == StanjePovezave.PRIPRAVLJEN) {
                isReady = true
            } else {
                if (vhodnaVrsta.size >= MAKS_OKVIRJEV_V_VRSTI) {
                    vhodnaVrsta.removeFirst()
                }
                vhodnaVrsta.addLast(okvirCist)
            }
            stKlica
        }

        // zvocna nit na povezavo ne caka dlje od sekunde: sicer pri pocasnem Googlu rok modela ne bi tekel
        if (needsConnect) povezi(rod).join(1_000)
        
        // Med pozdravom (do prvega turnComplete, najvec 15 s) zvok klicatelja ne gre modelu.
        if (isReady && !(uvodDo > 0L && System.currentTimeMillis() < uvodDo)) {
            posljiOkvirModelu(okvirCist)
        }
        
        if (stanje != StanjePovezave.PRIPRAVLJEN && startTimeMs > 0 && System.currentTimeMillis() - startTimeMs > rokOdzivaMs) return modelaNi(st)

        // Rok klica (10 min): seja se zapre in klic prekine, enkrat (kot T2a)
        if (klicOd > 0 && System.currentTimeMillis() - klicOd > najdaljsiKlicMs) {
            val prekini = synchronized(vhodniMutex) {
                if (st != stKlica || prekinjenBrezModela) return
                prekinjenBrezModela = true
                prekiniTaKlic
            }
            casovniZapis("rok klica, Lina je klic prekinila")
            konecKlica()
            runCatching { prekini?.invoke() }
        }
    }

    /**
     * Klicatelj na model caka 5 s: klic gre na drugo pot Gemini, sicer na drugo glasovno pot. Pot, ki se ni odzvala, gre v premor, da se poti
     * ne izmenjujeta; Google, ki z zetonom samo odlasa, ne - njegov zeton lahko klic se resi, ce druga pot odpove.
     */
    private fun modelaNi(st: Long) {
        val brezModela = synchronized(vhodniMutex) {
            if (st != stKlica || prekinjenBrezModela || startTimeMs == 0L || stanje == StanjePovezave.ZAPRT || modelPrihaja()) return
            val druga = tekocaPot?.let { izbiraPoti.izberi(razen = it.first) }?.takeIf { it != PotLive.API_KLJUC || imaKljucGemini() }
            if (druga != null) {
                if (!cakaZeton()) tekocaPot?.let { (pot, dostop) -> izbiraPoti.neuspeh(pot, dostop) }
                val rod = synchronized(izhodMutex) { poskusi.incrementAndGet() }
                ws?.zapri(1000, "Model se ni odzval")
                ws = null
                stanje = StanjePovezave.POVEZUJE
                startTimeMs = System.currentTimeMillis()
                povezi(rod, druga)
                null
            } else prvaPrekinitevBrezModela(st)
        }
        dnevnik.sistemskiZapis("Povezava z modelom ni bila vzpostavljena v 5 s")
        brezModela?.koncaj("Model se ni odzval v 5 s")
    }

    private fun imaKljucGemini() = runCatching { apiKljuc.preberi()?.izpostavi() }.getOrNull()?.let(::jeKljucGoogleApi) == true

    private fun posljiOkvirModelu(okvir: ByteArray) {
        val encoded = Base64.getEncoder().encodeToString(okvir)
        val json = """
        {
            "realtimeInput": {
                "audio": {
                    "mimeType": "audio/pcm;rate=16000",
                    "data": "$encoded"
                }
            }
        }
        """.trimIndent()
        ws?.posiljiBesedilo(json)
    }

    /** Seja z modelom, zapis in stanje pozdrava ostanejo; kar Lina rece vmes, pocaka v predpomnilniku. */
    override fun zadrzi() {
        synchronized(vhodniMutex) {
            if (seja == null) return // klic se ni zacel (nastaviIzhod) ali je ze koncan
            zadrzanOd = System.currentTimeMillis()
            synchronized(izhodMutex) { izhodniCallback = null }
        }
    }

    override fun nadaljuj(posljiOkvir: (ByteArray) -> Unit): Boolean {
        synchronized(vhodniMutex) {
            if (zadrzanOd == 0L || isClosed.get()) return false
            val zdaj = System.currentTimeMillis()
            klicOd += zdaj - zadrzanOd // cakanje ne steje v rok klica
            // niti v rok modela; povezava, ki se je zacela sele med cakanjem, dobi cel rok, ne daljsega
            if (startTimeMs > 0L) startTimeMs += zdaj - maxOf(zadrzanOd, startTimeMs)
            zadrzanOd = 0L
        }
        predajIzhod(posljiOkvir)
        return true
    }

    override fun nastaviIzhod(posljiOkvir: (ByteArray) -> Unit) {
        // Prehod to pokliče ob vsaki novi medijski povezavi = začetek novega klica:
        // odjemalec se zato vrne v izhodiščno stanje in ga je mogoče uporabiti znova.
        // Sveza predpripravljena seja (pripraviKlic ob dvigu) se ohrani; sicer izhodiscno stanje kot prej.
        val (ohrani, zePrekinjen) = synchronized(vhodniMutex) {
            val istiKlic = predpripravaOd > 0L && System.currentTimeMillis() - predpripravaOd < PREDPRIPRAVA_VELJA_MS && stevilkaNaslednjegaKlica == predpripravaStevilka
            val sveza = istiKlic && stanje != StanjePovezave.ZAPRT && !isClosed.get()
            // T2c: klic, ki ga je pripraviKlic ze prekinil (ni modela), ostane zaprt - prvi okvir ne sme ponoviti zapisa in HANGUP;
            // dokler ga [BrezModela] se predaja drugi poti, ostane odprt, da ga nova pot dobi z zvocno potjo in zapisom
            val zePrekinjen = istiKlic && prekinjenBrezModela && isClosed.get()
            predpripravaOd = 0L
            if (!istiKlic) zacniKlic()
            if (!sveza) { brezSeje(); isClosed.set(zePrekinjen) }
            sveza to zePrekinjen
        }
        // Klic, ki je ostal odprt (brez konecKlica), se zapise, preden se zacne nov.
        zakljuciKlic()
        slovoKonec = false
        koncajCaka.set(false)
        // T2c: prekinjen klic brez modela nima seje (konecKlica je ze bil); sicer bi visela do naslednjega klica
        klicOd = System.currentTimeMillis()
        seja = if (zePrekinjen) null else SejaKlica(klicOd, stevilkaNaslednjegaKlica)
        filterKlicatelja = FiltrKlicatelja()
        if (!ohrani) synchronized(izhodMutex) { predpomnjenIzhod.clear() }
        predajIzhod(posljiOkvir)
        zacniLokalniPozdrav()
        if (ohrani) posljiUvodCeNared()
    }

    /** Pod vhodniMutex: klic ostane brez seje z modelom; sejo odpre naslednji okvir, pozdravi model. */
    private fun brezSeje() {
        synchronized(izhodMutex) { poskusi.incrementAndGet() } // NALOGA-113: namerno zaprtje stare seje ni napaka poti in ne odpre nove
        lokalniBesedilo = null; lokalniPcm = null; lokalniZacet = false
        ws?.zapri(1000, "Nov klic")
        ws = null
        stanje = StanjePovezave.ZAPRT
        vhodnaVrsta.clear()
        startTimeMs = 0L
        nepopolnOkvir = ByteArray(0)
        uvodPoslan = false
        prviZvokLine = false
        uvodDo = 0L
    }

    /**
     * Pod vhodniMutex: zadrzan klic je ostal brez modela. Klicatelj caka, zato ne kazen poti ne nova povezava ne prekinitev; ob nadaljevanju
     * se pogovor zacne znova s celim pozdravom. Klic je isti in ima en zapis: pozdrav, ki ga je drug klic odrezal, vanj ne gre.
     */
    private fun znovaPoCakanju() {
        stKlica++ // pozdrav s telefona, ki se tece, je del prejsnjega pogovora
        prekinjenBrezModela = false
        brezSeje()
        synchronized(izhodMutex) { predpomnjenIzhod.clear() }
        seja = seja?.let { if (it.jeKlicateljGovoril()) it else SejaKlica(it.casZacetka, it.stevilka) }
    }

    private fun predajIzhod(posljiOkvir: (ByteArray) -> Unit) = synchronized(izhodMutex) {
        izhodniCallback = posljiOkvir
        if (predpomnjenIzhod.isNotEmpty()) casovniZapis("zvok Line predan zvocni poti (predpomnjenih okvirjev: ${predpomnjenIzhod.size})")
        while (predpomnjenIzhod.isNotEmpty()) posljiOkvir(predpomnjenIzhod.removeFirst())
    }

    /** Predvaja lokalni pozdrav v realnem casu (20 ms/okvir) takoj, ko je zvocna pot odprta; model je do konca predvajanja (+0,4 s) gluh za klicatelja. */
    private fun zacniLokalniPozdrav() {
        val klic = stKlica // ne poskusi: povezava, ki uspe ali pade med pozdravom, pozdrava ne odreze
        val pcm = synchronized(vhodniMutex) {
            val p = lokalniPcm ?: return
            if (lokalniZacet || isClosed.get()) return
            lokalniZacet = true
            uvodPoslan = true
            lokalniKonecMs = System.currentTimeMillis() + (p.size / 32L) + 400L // 16 kHz * 2 B = 32 B/ms
            uvodDo = lokalniKonecMs
            p
        }
        casovniZapis("lokalni pozdrav se zacne")
        lokalniBesedilo?.let { b -> seja?.dodajIzhod(b) }
        Thread({
            val okvirji = razrezaviOkvirje(pcm)
            val t0 = System.nanoTime()
            for ((i, o) in okvirji.withIndex()) {
                if (isClosed.get() || klic != stKlica) return@Thread
                if (i == 0) { prviZvokLine = true; casovniZapis("prvi zvok Line klicatelju (lokalni pozdrav)") }
                oddajIzhod(o)
                val naslednji = t0 + (i + 1) * 20_000_000L
                val cakaj = (naslednji - System.nanoTime()) / 1_000_000L
                if (cakaj > 0) runCatching { Thread.sleep(cakaj) }
            }
            casovniZapis("lokalni pozdrav konec")
        }, "lina-lokalni-pozdrav").apply { isDaemon = true }.start()
    }

    override fun pocisti() {
        // Pusti pocisti() samo za izhodno vrsto, nobenega sporocila modelu.
    }

    /** Konec klica s strani aplikacije: predpriprava tega klica ne velja vec, naslednji klic prek nastaviIzhod ni »ze prekinjen« (T2c). */
    override fun konecKlica() {
        synchronized(vhodniMutex) { predpripravaOd = 0L }
        zapriSejo()
    }

    /**
     * Zapre sejo klica [st] z modelom in klic zapise ([predZapisom] pod isto kljucavnico); false = klic je ze koncan ali zamenjan. Notranja
     * zaprtja (brez poti) predpripravo ohranijo, da nastaviIzhod ve, da je klic prekinjen.
     */
    private fun zapriSejo(st: Long = stKlica, predZapisom: () -> Unit = {}): Boolean {
        synchronized(vhodniMutex) {
            if (st != stKlica || isClosed.getAndSet(true)) return false
            nepopolnOkvir = ByteArray(0)
            ws?.zapri(1000, "Konec klica")
            ws = null
            stanje = StanjePovezave.ZAPRT
            predZapisom()
        }
        zakljuciKlic()
        return true
    }
}

private val KLJUC_GOOGLE = Regex("AIza[0-9A-Za-z_-]{30,}|AQ\\.[0-9A-Za-z_-][0-9A-Za-z._-]{19,}")

/**
 * NALOGA-95: oblika kljuca Google API (Gemini): »AIza« + vsaj 30 znakov ali, od 28. 5. 2026, »AQ.« + vsaj 20 znakov (do
 * 28. 12. 2026 tiho zavrnjen). Drugi kljuci ne gredo na generativelanguage.
 */
fun jeKljucGoogleApi(kljuc: String): Boolean = KLJUC_GOOGLE.matches(kljuc)
