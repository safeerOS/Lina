package si.safeer.lina.samostojna.live

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.ImeTozilnik
import si.safeer.lina.samostojna.SejaKlica
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import si.safeer.lina.samostojna.SistemskoNavodilo
import si.safeer.lina.samostojna.UsmerjanjeObrata
import si.safeer.lina.samostojna.sistemskiZapis
import si.safeer.lina.samostojna.ZapisKlica
import java.time.ZonedDateTime
import java.util.Base64

/**
 * Rezervna glasovna pot (lastnik 8. 12. 2026: »ce ima uporabnik vnesen drugi api lahko uporabi model drugega api«): OpenAI Realtime, ko
 * Gemini Live (Vertex, kljuc) ni na voljo. En klic = ena povezava, brez ponovitve. Pravila kot pri GeminiLiveOdjemalec: ime lastnika samo
 * znanim klicateljem, koncaj_klic prekine klic po slovesu, zapis klica s prepisom, brez modela (napaka, 5 s, rok klica) se klic prekine
 * enkrat in samo ta klic. Kljuc je samo v glavi Authorization; v dnevnik nikoli.
 * Dogodki po dokumentaciji (developers.openai.com, Realtime, 8. 12. 2026); s pravim streznikom NEPREVERJENO.
 */
class OpenAiRealtimeOdjemalec(
    /** Samo shrambaZaPonudnika(OPENAI); nikoli kljuc asistentke ali OpenRouter. */
    private val kljuc: ShranjevalnikKljuca,
    private val dnevnik: DnevnikKlicev,
    private val wsFabrika: WsFabrika,
    private val osnovniUrl: String = "wss://api.openai.com/v1/realtime",
    private val model: String = "gpt-realtime-2.1",
    private val imeUporabnika: () -> Pair<String, String> = { "" to "" },
    /** Spol uporabnika (»moski«, »zenski«, ...); velja samo, kadar klicatelj slisi ime. */
    private val spolUporabnika: () -> String = { "" },
    private val imeIzImenika: (String) -> String? = { null },
    private val zaupanKlicatelj: (String) -> Boolean = { false },
    private val imeSamoZnanim: () -> Boolean = { true },
    private val rokOdzivaMs: Long = 5000L,
    private val najdaljsiKlicMs: Long = 600_000L,
    /** Do prvega zvoka Line po sprejeti seji (kot NAJDLJE_POZDRAV_MS pri Gemini). */
    private val rokPozdravaMs: Long = 15_000L,
    /** Ura premora poti (preizkus jo zamakne). */
    private val ura: () -> Long = System::currentTimeMillis,
    /** Ime poti v dnevniku. */
    private val ime: String = "OpenAI Realtime",
    /**
     * Pot z glasom telefona ([BesedilniPogovor]): prva Linina poved gre v uvod dobesedno (modelu z glasom jo pove navodilo), rok odziva pa
     * tece sele od prvega okvirja klica (lupina se lahko zaganja dlje).
     */
    private val glasTelefona: Boolean = false,
) : GlasovniOdjemalec {
    override var naKonecPogovora: (() -> Unit)? = null
    override var naTezavoSlisnosti: (() -> Unit)? = null
    override var naBrezModela: ((PredajaKlica?) -> Boolean)? = null
    var naNapako: ((String) -> Unit)? = null
    /**
     * Izid poti za zdravje tajnice, z odtisom kljuca te povezave (kot naIzidPoti pri Gemini): true = Lina je spregovorila, false = streznik
     * je kljuc ali racun zavrnil. Zavrnitev velja do novega kljuca ali do uspeha; izpad povezave je ni.
     */
    var naIzidPoti: ((Boolean, String?) -> Unit)? = null
    var naKlicZakljucen: ((ZapisKlica) -> Unit)? = null
    @Volatile override var stevilkaNaslednjegaKlica: String = ""

    private val zaklep = Any()
    private var stKlica = 0L
    private var prekiniTaKlic: (() -> Unit)? = null
    private var rezervaTaKlic: ((PredajaKlica?) -> Boolean)? = null
    /** Kar Lina rece prva; null = klicatelj je pozdrav ze slisal in je na vrsti. */
    private var uvod: String? = null
    /** Klicatelj po pozdravu, ki ga je slisal na prejsnji poti, se ni spregovoril: rok za Linin glas se ne tece. */
    private var cakaKlicatelja = false
    /** Klicateljeve besede po takem pozdravu, preden je seja sprejeta (najvec 5 s). */
    private val cakajoci = ArrayDeque<ByteArray>()
    private var prekinjen = false
    private var zaprt = true
    private var klicKoncan = true
    private var ws: WsPovezava? = null
    private var pripravljen = false
    /** Zacetek te seje z modelom, za rok odziva. */
    private var zacetek = 0L
    private var slisanOkvir = false
    /** Zacetek pogovora s klicateljem, tudi na prejsnji poti, za rok klica. */
    private var klicOd = 0L
    private var medPozdravom = false
    private var slovoKonec = false
    private var koncajCaka = false
    /** Izid orodja je poslan; response.create sele po response.done (OpenAI dovoli en tekoci odgovor naenkrat). */
    private var odgovorPoObratu = false
    private var seja: SejaKlica? = null
    private var izhod: ((ByteArray) -> Unit)? = null
    private val predpomnilnik = ArrayDeque<ByteArray>()
    private var nepopolnOkvir = ByteArray(0)
    private var navzdol = Prevzorcevalnik24v16()
    private var navzgor = Prevzorcevalnik16v24()
    /** Lina je v tem klicu ze spregovorila (prvi zvok): pot deluje, poznejsi izpad ni zavrnitev poti. */
    private var zvokLinePrisel = false
    private var pripravljenOd = 0L
    /** Klic tece brez zvocne poti (zvoni drug klic) od tega casa; 0 = ne caka. */
    private var zadrzanOd = 0L
    /** Seja z modelom je padla, medtem ko je klic cakal; [nadaljuj] odpre novo. */
    private var izgubljena = false
    // Premor poti kot IzbiraPotiLive (300-1800 s): zavrnjena seja (kljuc, kvota, model) sicer dvigne in takoj prekine vsak naslednji klic.
    private var zaporedniNeuspehi = 0
    private var premorDo = 0L
    /** Odtis kljuca zadnjega klica in kljuca, za katerega velja premor: nov kljuc premor konca. */
    private var odtisKljuca: String? = null
    private var premorZa: String? = null

    /** Pot je mozna, ce je shranjen kljuc OpenAI in z njim pot ni v premoru po neuspehu (preverba kljuca je sele pri povezavi). */
    fun imaPot(): Boolean = shranjenKljuc() != null && premorMs() == 0L

    private fun shranjenKljuc() = runCatching { kljuc.preberi()?.izpostavi() }.getOrNull()?.takeIf { it.isNotBlank() }

    /** Koliko premora je se ostalo poti s shranjenim kljucem; 0 = ni v premoru. */
    fun premorMs(): Long {
        val k = shranjenKljuc() ?: return 0L
        return synchronized(zaklep) { if (UsmerjanjeObrata.odtis(k) != premorZa) 0L else (premorDo - ura()).coerceAtLeast(0L) }
    }

    /** Kljuc, ki ga je uporabnik znova potrdil (npr. po dopolnjenem dobroimetju), konca premora ne caka. */
    fun koncajPremor() = synchronized(zaklep) { zaporedniNeuspehi = 0; premorDo = 0L }

    /** Ob dvigu klica: nova seja klica in povezava z modelom. */
    override fun pripraviKlic(predaja: PredajaKlica?) {
        // klic, ki je ostal odprt (brez konecKlica), se zapise, preden se zacne nov (kot Gemini)
        zapriSejo(synchronized(zaklep) { stKlica })
        val st = synchronized(zaklep) {
            stKlica++
            prekiniTaKlic = naKonecPogovora
            rezervaTaKlic = naBrezModela
            uvod = uvodZa(predaja); cakaKlicatelja = uvod == null; cakajoci.clear()
            prekinjen = false; zaprt = false; klicKoncan = false
            pripravljen = false; slisanOkvir = false; zacetek = System.currentTimeMillis(); klicOd = predaja?.klicOd ?: zacetek
            medPozdravom = uvod != null; slovoKonec = false; koncajCaka = false; odgovorPoObratu = false; zvokLinePrisel = false; pripravljenOd = 0L; zadrzanOd = 0L; izgubljena = false
            seja = predaja?.seja ?: SejaKlica(zacetek, stevilkaNaslednjegaKlica)
            izhod = null; predpomnilnik.clear(); nepopolnOkvir = ByteArray(0)
            navzdol = Prevzorcevalnik24v16(); navzgor = Prevzorcevalnik16v24()
            stKlica
        }
        Thread({ runCatching { odpri(st) } }, "lina-openai-priprava").start()
    }

    private fun odpri(st: Long) {
        val k = runCatching { kljuc.preberi()?.izpostavi() }.getOrNull()
        if (k.isNullOrBlank()) return prekiniBrezModela(st, "Ni kljuca OpenAI", "$ime: ni kljuca.")
        synchronized(zaklep) { if (st == stKlica) odtisKljuca = UsmerjanjeObrata.odtis(k) }
        try {
            val pov = wsFabrika.odpri("$osnovniUrl?model=$model", mapOf("Authorization" to "Bearer $k"), Poslusalec(st))
            val zapri = synchronized(zaklep) { if (st != stKlica || zaprt) true else { if (ws == null) ws = pov; false } }
            if (zapri) pov.zapri(1000, "Konec klica")
        } catch (e: Exception) {
            prekiniBrezModela(st, "Povezava z OpenAI ni uspela", "$ime: napaka pri vzpostavitvi: ${maskiraj(e.message ?: e.javaClass.simpleName)}")
        }
    }

    private inner class Poslusalec(private val st: Long) : WsPoslusalec {
        private fun velja() = synchronized(zaklep) { st == stKlica && !zaprt }

        override fun onOpen(povezava: WsPovezava) {
            val ok = synchronized(zaklep) { if (st != stKlica || zaprt) false else { ws = povezava; true } }
            if (!ok) { povezava.zapri(1000, "Konec klica"); return }
            povezava.posiljiBesedilo(nastavitevSeje())
        }

        override fun onText(besedilo: String) {
            if (!velja()) return
            val o = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(besedilo).jsonObject }.getOrNull() ?: return
            fun polje(n: String) = o[n]?.jsonPrimitive?.contentOrNull
            when (polje("type")) {
                "session.updated" -> sejaSprejeta(st)
                "response.output_audio.delta" -> polje("delta")?.let { zvokLine(st, it) }
                "response.output_audio_transcript.done" -> polje("transcript")?.let { t -> sejaKlica(st)?.dodajIzhod(t) }
                "conversation.item.input_audio_transcription.completed" -> polje("transcript")?.let { t ->
                    synchronized(zaklep) { if (st == stKlica && cakaKlicatelja && t.isNotBlank()) { cakaKlicatelja = false; pripravljenOd = System.currentTimeMillis() } }
                    sejaKlica(st)?.dodajVhod(t)
                }
                "response.done" -> konecObrata(st, o["response"]?.jsonObject?.get("status")?.jsonPrimitive?.contentOrNull)
                "response.function_call_arguments.done" -> orodje(st, polje("name"), polje("call_id"), polje("arguments"))
                "error" -> {
                    fun napaka(n: String) = o["error"]?.jsonObject?.get(n)?.jsonPrimitive?.contentOrNull
                    val sporocilo = napaka("message") ?: "neznana napaka"
                    // strezniski VAD je odgovor ze zacel sam: nas response.create je odvec, klic tece naprej (slepi pregled delte, najdba 3)
                    if (napaka("code") == "conversation_already_has_active_response") return
                    val brezModela = synchronized(zaklep) { st == stKlica && !zvokLinePrisel }
                    if (brezModela) {
                        // omejitev hitrosti in napaka streznika mineta sami; drugo (kljuc, dobroimetje, model) ne
                        if (napaka("code") != "rate_limit_exceeded" && napaka("type") != "server_error") zavrnjen()
                        prekiniBrezModela(st, "OpenAI je sejo zavrnil", "$ime: ${maskiraj(sporocilo)}")
                    }
                    else if (velja()) dnevnik.sistemskiZapis("$ime: ${maskiraj(sporocilo)}")
                }
            }
        }

        override fun onError(napaka: Throwable) {
            if (jeZavrnjenoRokovanje(napaka)) zavrnjen()
            prekiniBrezModela(st, "Povezava z OpenAI je padla", "$ime: napaka povezave: ${maskiraj(napaka.message ?: napaka.javaClass.simpleName)}")
        }

        private fun zavrnjen() {
            val odtis = synchronized(zaklep) { if (st == stKlica && !zaprt && !prekinjen) odtisKljuca else null } ?: return
            runCatching { naIzidPoti?.invoke(false, odtis) }
        }

        override fun onClose(koda: Int, razlog: String) =
            prekiniBrezModela(st, "Povezava z OpenAI je zaprta", "$ime: zaprto (koda $koda): ${maskiraj(razlog)}")
    }

    private fun uvodZa(predaja: PredajaKlica?): String? {
        val doslej = predaja?.seja?.dosedanjiPogovor().orEmpty()
        return when {
            doslej.isEmpty() -> UVOD_POZDRAV
            predaja!!.samoPozdrav -> null
            else -> "$UVOD_PREKINITVE Do zdaj je bilo povedano:\n$doslej\n(konec zapisa) " +
                "Najprej reci: »$OPRAVICILO_PREKINITVE« Nato nadaljuj tam, kjer je pogovor ostal: " +
                "ne sprasuj po tem, kar je klicatelj ze povedal; ce njegov zadnji stavek ni cel, ga prosi, naj ponovi samo tega."
        }
    }

    private fun sejaSprejeta(st: Long) {
        while (true) {
            val okvir = synchronized(zaklep) {
                if (st != stKlica || zaprt || pripravljen) return
                cakajoci.removeFirstOrNull() ?: run { pripravljen = true; pripravljenOd = System.currentTimeMillis(); null }
            } ?: break
            posljiZvok(st, okvir)
        }
        val besedilo = (synchronized(zaklep) { uvod } ?: return).let {
            if (glasTelefona && it == UVOD_POZDRAV) imeZaTaKlic().let { (ime, tozilnik) -> ImeTozilnik.pozdrav(ime, tozilnik, zdaj = ZonedDateTime.now()) } else it
        }
        val sporocilo = buildJsonObject {
            put("type", "conversation.item.create")
            putJsonObject("item") {
                put("type", "message"); put("role", "user")
                putJsonArray("content") { add(buildJsonObject { put("type", "input_text"); put("text", besedilo) }) }
            }
        }.toString()
        poslji(st, sporocilo, """{"type":"response.create"}""")
    }

    private fun posljiZvok(st: Long, okvir: ByteArray) {
        val pcm24 = synchronized(zaklep) { navzgor.obdelaj(okvir) }
        poslji(st, """{"type":"input_audio_buffer.append","audio":"${Base64.getEncoder().encodeToString(pcm24)}"}""")
    }

    private fun nastavitevSeje(): String {
        val (ime, tozilnik) = imeZaTaKlic()
        val navodilo = SistemskoNavodilo.zgradiZaKlic(ZonedDateTime.now(), ime, tozilnik,
            lokalniPozdrav = glasTelefona || synchronized(zaklep) { uvod == null }, spol = runCatching(spolUporabnika).getOrDefault(""))
        return buildJsonObject {
            put("type", "session.update")
            putJsonObject("session") {
                put("type", "realtime")
                put("instructions", navodilo)
                putJsonObject("audio") {
                    putJsonObject("input") {
                        putJsonObject("format") { put("type", "audio/pcm"); put("rate", 24000) }
                        putJsonObject("transcription") { put("model", "gpt-4o-transcribe"); put("language", "sl") }
                    }
                    putJsonObject("output") { putJsonObject("format") { put("type", "audio/pcm"); put("rate", 24000) } }
                }
                putJsonArray("tools") {
                    add(orodjeJson(GeminiLiveOdjemalec.ORODJE_SLISNOST, "Poklici ga takoj, ce klicatelj reče, da te ne slisi, ali ce vec kot enkrat zaporedoma samo reče »halo«. Nato ponovi zadnji stavek.") {})
                    add(orodjeJson(GeminiLiveOdjemalec.ORODJE_KONEC, "Konca klic. Poklici ga SAMO potem, ko si izrekla slovo in je klicatelj sporocilo zapisal ali ne zeli nic sporociti.") {})
                    add(orodjeJson(GeminiLiveOdjemalec.ORODJE_SPOROCILO, "Zapise sporocilo klicatelja. Poklici ga, ko klicatelj pove sporocilo, in ga pred koncem klica se enkrat dopolni z imenom, priimkom in podjetjem, ce so znani.") {
                        for ((n, opis) in listOf("ime" to "Ime klicatelja.", "priimek" to "Priimek klicatelja.", "podjetje" to "Podjetje klicatelja, samo ce ga je povedal.", "sporocilo" to "Kratek povzetek sporocila, ki ga je klicatelj pustil."))
                            putJsonObject(n) { put("type", "string"); put("description", opis) }
                    })
                }
            }
        }.toString()
    }

    private fun orodjeJson(ime: String, opis: String, lastnosti: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit) = buildJsonObject {
        put("type", "function"); put("name", ime); put("description", opis)
        putJsonObject("parameters") { put("type", "object"); putJsonObject("properties", lastnosti) }
    }

    /** Ime lastnika samo znanemu klicatelju (AGENTS.md); vsaka napaka = neznan = brez imena. */
    private fun imeZaTaKlic(): Pair<String, String> {
        val ime = runCatching(imeUporabnika).getOrDefault("" to "")
        val samoZnanim = runCatching(imeSamoZnanim).getOrDefault(true)
        if (!samoZnanim || (ime.first.isBlank() && ime.second.isBlank())) return ime
        val stevilka = synchronized(zaklep) { seja?.stevilka.orEmpty() }
        val znan = stevilka.isNotBlank() &&
            (runCatching { imeIzImenika(stevilka) != null }.getOrDefault(false) || runCatching { zaupanKlicatelj(stevilka) }.getOrDefault(false))
        return ImeTozilnik.imeZaPozdrav(ime, samoZnanim, znan)
    }

    private fun sejaKlica(st: Long): SejaKlica? = synchronized(zaklep) { if (st == stKlica) seja else null }

    private fun poslji(st: Long, vararg sporocila: String) {
        val pov = synchronized(zaklep) { if (st == stKlica && !zaprt) ws else null } ?: return
        sporocila.forEach { pov.posiljiBesedilo(it) }
    }

    private fun zvokLine(st: Long, b64: String) {
        val prvic = synchronized(zaklep) {
            if (st != stKlica || zaprt || slovoKonec) return
            val skupaj = nepopolnOkvir + navzdol.obdelaj(Base64.getDecoder().decode(b64))
            var i = 0
            val cb = izhod
            // pod zaklepom (kot izhodMutex pri Gemini): zvok in predaja predpomnilnika v nastaviIzhod se ne pomesata
            while (skupaj.size - i >= 640) {
                val okvir = skupaj.copyOfRange(i, i + 640)
                if (cb != null) cb(okvir) else if (predpomnilnik.size < 750) predpomnilnik.addLast(okvir)
                i += 640
            }
            nepopolnOkvir = skupaj.copyOfRange(i, skupaj.size)
            // Lina je spregovorila: pot deluje, premor po prejsnjih neuspehih se pocisti
            zaporedniNeuspehi = 0; premorDo = 0L
            if (zvokLinePrisel) null else { zvokLinePrisel = true; odtisKljuca }
        }
        if (prvic != null) runCatching { naIzidPoti?.invoke(true, prvic) }
    }

    private fun konecObrata(st: Long, status: String? = null) {
        val (s, konec) = synchronized(zaklep) {
            if (st != stKlica) return
            medPozdravom = false
            // ostanek pod 20 ms dopolnjen odda zdaj, ne na zacetku naslednjega odgovora (kot Gemini izprazniOstanek, razsodba 9)
            if (nepopolnOkvir.isNotEmpty()) {
                val okvir = nepopolnOkvir.copyOf(640)
                nepopolnOkvir = ByteArray(0)
                val cb = izhod
                if (cb != null) cb(okvir) else if (predpomnilnik.size < 750) predpomnilnik.addLast(okvir)
            }
            seja to koncajCaka
        }
        // preklican obrat (klicatelj je spregovoril): strezniski VAD sam zacne nov odgovor, ki ze vidi izid orodja (najdba 3)
        val odgovori = synchronized(zaklep) { odgovorPoObratu.also { odgovorPoObratu = false } && !slovoKonec && status != "cancelled" }
        if (odgovori) poslji(st, """{"type":"response.create"}""")
        s?.konecObrata()
        if (konec) sproziKonec(st, GeminiLiveOdjemalec.KONEC_PO_OBRATU_MS)
    }

    private fun orodje(st: Long, ime: String?, id: String?, argumenti: String?) {
        val s = synchronized(zaklep) { if (st != stKlica) return; seja } ?: return
        when (ime) {
            GeminiLiveOdjemalec.ORODJE_KONEC -> {
                // po slovesu Lina ne govori vec in modelu ne odgovorimo; klic se prekine po koncu obrata ali najkasneje po varnostnem roku
                val zacni = synchronized(zaklep) { slovoKonec = true; if (koncajCaka) false else { koncajCaka = true; true } }
                if (zacni) sproziKonec(st, GeminiLiveOdjemalec.KONEC_VARNOSTNI_ROK_MS)
                return
            }
            GeminiLiveOdjemalec.ORODJE_SPOROCILO -> {
                val a = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(argumenti ?: "{}").jsonObject }.getOrNull()
                fun polje(n: String) = a?.get(n)?.jsonPrimitive?.contentOrNull
                s.shraniSporocilo(polje("ime"), polje("priimek"), polje("podjetje"), polje("sporocilo"))
            }
            GeminiLiveOdjemalec.ORODJE_SLISNOST -> runCatching { naTezavoSlisnosti?.invoke() }
            else -> {}
        }
        if (id == null) return
        val izid = when (ime) { GeminiLiveOdjemalec.ORODJE_SPOROCILO -> "zapisano"; GeminiLiveOdjemalec.ORODJE_SLISNOST -> "v redu, ponovi zadnji stavek"; else -> "neznano orodje" }
        val odgovor = buildJsonObject {
            put("type", "conversation.item.create")
            putJsonObject("item") { put("type", "function_call_output"); put("call_id", id); put("output", buildJsonObject { put("izid", izid) }.toString()) }
        }.toString()
        synchronized(zaklep) { odgovorPoObratu = true }
        poslji(st, odgovor)
    }

    /** Prekinitev klica [st] po koncaj_klic: samo, ce je klic se tekoci in se ni bil prekinjen (enkrat). */
    private fun sproziKonec(st: Long, cakaj: Long) {
        Thread({
            runCatching { Thread.sleep(cakaj) }
            val prekini = synchronized(zaklep) {
                if (st != stKlica || !koncajCaka || prekinjen) null else { koncajCaka = false; prekinjen = true; prekiniTaKlic }
            }
            if (prekini != null) { zapriSejo(st); runCatching { prekini() } }
        }, "lina-openai-konec").start()
    }

    /** Brez modela (napaka, 5 s, rok klica): sistemski zapis, napaka in HANGUP enkrat in samo za klic [st]. */
    private fun prekiniBrezModela(st: Long, napaka: String, povzetek: String, smeDrugaPot: Boolean = true) {
        val (prekini, rezerva, predaja) = synchronized(zaklep) {
            if (st != stKlica || prekinjen || zaprt || slovoKonec) return // po slovesu klic konca casovnik (sproziKonec)
            // zadrzan klic: klicatelj caka, zato ne premor poti ne prekinitev
            if (zadrzanOd > 0L) { izgubljena = true; ws = null; return }
            prekinjen = true
            // pot ni delovala (Lina ni spregovorila): premor 300 s, podvojen do 1800 s; naslednji klic zvoni uporabniku
            if (!zvokLinePrisel) {
                if (premorZa != odtisKljuca) { premorZa = odtisKljuca; zaporedniNeuspehi = 0 }
                zaporedniNeuspehi++
                premorDo = ura() + (300_000L shl (zaporedniNeuspehi - 1).coerceAtMost(3)).coerceAtMost(1_800_000L)
            }
            // predaja v istem zaklepu kot povratna klica: nov klic med zapisom spodaj ne sme podtakniti svoje seje
            Triple(prekiniTaKlic ?: {}, rezervaTaKlic.takeIf { smeDrugaPot }, seja?.let { PredajaKlica(it, samoPozdrav = cakaKlicatelja, klicOd = klicOd) })
        }
        dnevnik.sistemskiZapis(povzetek)
        runCatching { naNapako?.invoke(napaka) }
        val predan = runCatching { rezerva?.invoke(predaja) }.getOrNull() == true
        if (predan) synchronized(zaklep) { if (st == stKlica) seja = null } // isti klic zapise pot, ki ga je prevzela
        else if (smeDrugaPot) predaja?.seja?.brezGlasu()
        zapriSejo(st)
        if (!predan) runCatching { prekini() }
    }

    override fun vKlic(okvir: ByteArray) {
        val (st, za) = synchronized(zaklep) {
            if (zaprt) return
            val zdaj = System.currentTimeMillis()
            if (glasTelefona && !slisanOkvir) { slisanOkvir = true; zacetek = zdaj }
            when {
                !pripravljen && zdaj - zacetek > rokOdzivaMs -> stKlica to "rok"
                zdaj - klicOd > najdaljsiKlicMs -> stKlica to "konec"
                // seja sprejeta, Lina pa ne spregovori: klicatelj ne ostane v tisini
                pripravljen && !zvokLinePrisel && !cakaKlicatelja && zdaj - pripravljenOd > rokPozdravaMs -> stKlica to "pozdrav"
                !pripravljen && cakaKlicatelja -> { if (cakajoci.size < 250) cakajoci.addLast(okvir); return }
                // med pozdravom zvok klicatelja ne gre modelu (sum ali »halo« bi pozdrav prekinil)
                !pripravljen || medPozdravom -> return
                else -> stKlica to null
            }
        }
        when (za) {
            "rok" -> return prekiniBrezModela(st, "Model se ni odzval v 5 s", "$ime: povezava ni bila vzpostavljena v ${rokOdzivaMs / 1000} s")
            "konec" -> return prekiniBrezModela(st, "Rok klica", "$ime: rok klica", smeDrugaPot = false)
            "pozdrav" -> return prekiniBrezModela(st, "Model ni spregovoril", "$ime: Lina ni spregovorila v roku")
        }
        posljiZvok(st, okvir)
    }

    /** Seja z modelom in zapis ostaneta; kar Lina rece vmes, pocaka v predpomnilniku. */
    override fun zadrzi() {
        synchronized(zaklep) {
            zadrzanOd = System.currentTimeMillis()
            izhod = null
        }
    }

    override fun nadaljuj(posljiOkvir: (ByteArray) -> Unit): Boolean {
        val isti = synchronized(zaklep) {
            if (zadrzanOd == 0L || zaprt) return false
            val zdaj = System.currentTimeMillis()
            val cakal = zdaj - zadrzanOd // ne steje v rok klica
            zacetek += cakal; klicOd += cakal
            // zadrzan klic tudi roka pozdrava ne porabi; seja, sprejeta sele med zadrzanjem, steje od vrnitve
            if (pripravljenOd > 0L) pripravljenOd += zdaj - maxOf(zadrzanOd, pripravljenOd)
            zadrzanOd = 0L
            if (izgubljena) seja?.let { PredajaKlica(it, samoPozdrav = false, klicOd = klicOd) }.also { seja = null } else null
        }
        isti?.let(::pripraviKlic) // nova seja istega klica: ve, kaj je bilo povedano, zapis ostane en
        nastaviIzhod(posljiOkvir)
        return true
    }

    override fun nastaviIzhod(posljiOkvir: (ByteArray) -> Unit) {
        // klic brez pripraviKlic (ali po koncu prejsnjega) zacne svojo sejo, odprto pa prej zapise; ze prekinjen klic ostane zaprt (en HANGUP)
        if (synchronized(zaklep) { klicKoncan }) pripraviKlic()
        // predaja pod zaklepom: zvokLine med predajo ne vrine novejsega okvirja pred starejse
        synchronized(zaklep) {
            izhod = posljiOkvir
            predpomnilnik.forEach(posljiOkvir); predpomnilnik.clear()
        }
    }

    override fun pocisti() {}

    /** Konec klica s strani aplikacije. */
    override fun konecKlica() {
        val st = synchronized(zaklep) { klicKoncan = true; stKlica }
        zapriSejo(st)
    }

    private fun zapriSejo(st: Long) {
        val (pov, s) = synchronized(zaklep) {
            if (st != stKlica || zaprt) return
            zaprt = true
            val p = ws; ws = null
            val sj = seja; seja = null
            p to sj
        }
        val zadnje = runCatching { pov?.zadnjeBesede() }.getOrNull().orEmpty()
        runCatching { pov?.zapri(1000, "Konec klica") }
        if (s != null) {
            s.dodajVhod(zadnje)
            val zapis = s.zapisi(dnevnik, imeIzImenika)
            if (zapis != null) runCatching { naKlicZakljucen?.invoke(zapis) } else runCatching { naNapako?.invoke(ZAPIS_NI_SHRANJEN) }
        }
    }

    private fun maskiraj(s: String) = s.replace(Regex("Bearer\\s+\\S+"), "Bearer SKRITO").replace(Regex("sk-[A-Za-z0-9_-]+"), "sk-SKRITO")
}
