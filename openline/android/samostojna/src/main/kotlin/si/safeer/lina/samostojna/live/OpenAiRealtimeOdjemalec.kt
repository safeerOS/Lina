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
import si.safeer.lina.samostojna.ZapisKlica
import si.safeer.lina.samostojna.prehod.ZvocniMost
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
) : ZvocniMost {
    var naKonecPogovora: (() -> Unit)? = null
    var naNapako: ((String) -> Unit)? = null
    var naTezavoSlisnosti: (() -> Unit)? = null
    var naKlicZakljucen: ((ZapisKlica) -> Unit)? = null
    @Volatile var stevilkaNaslednjegaKlica: String = ""

    private val zaklep = Any()
    private var stKlica = 0L
    private var prekiniTaKlic: (() -> Unit)? = null
    private var prekinjen = false
    private var zaprt = true
    private var klicKoncan = true
    private var ws: WsPovezava? = null
    private var pripravljen = false
    private var zacetek = 0L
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
    // Premor poti kot IzbiraPotiLive (300-1800 s): zavrnjena seja (kljuc, kvota, model) sicer dvigne in takoj prekine vsak naslednji klic.
    private var zaporedniNeuspehi = 0
    private var premorDo = 0L

    /** Pot je mozna, ce je shranjen kljuc OpenAI in pot ni v premoru po neuspehu (preverba kljuca je sele pri povezavi). */
    fun imaPot(): Boolean {
        if (synchronized(zaklep) { ura() < premorDo }) return false
        return runCatching { !kljuc.preberi()?.izpostavi().isNullOrBlank() }.getOrDefault(false)
    }

    /** Ob dvigu klica: nova seja klica in povezava z modelom. */
    fun pripraviKlic() {
        val (st, staraWs) = synchronized(zaklep) {
            val stara = ws
            stKlica++
            prekiniTaKlic = naKonecPogovora
            prekinjen = false; zaprt = false; klicKoncan = false
            ws = null; pripravljen = false; zacetek = System.currentTimeMillis()
            medPozdravom = true; slovoKonec = false; koncajCaka = false; odgovorPoObratu = false; zvokLinePrisel = false; pripravljenOd = 0L; zadrzanOd = 0L
            seja = SejaKlica(zacetek, stevilkaNaslednjegaKlica)
            izhod = null; predpomnilnik.clear(); nepopolnOkvir = ByteArray(0)
            navzdol = Prevzorcevalnik24v16(); navzgor = Prevzorcevalnik16v24()
            stKlica to stara
        }
        staraWs?.zapri(1000, "Nov klic")
        Thread({ runCatching { odpri(st) } }, "lina-openai-priprava").start()
    }

    private fun odpri(st: Long) {
        val k = runCatching { kljuc.preberi()?.izpostavi() }.getOrNull()
        if (k.isNullOrBlank()) return prekiniBrezModela(st, "Ni kljuca OpenAI", "OpenAI Realtime: ni kljuca.")
        try {
            val pov = wsFabrika.odpri("$osnovniUrl?model=$model", mapOf("Authorization" to "Bearer $k"), Poslusalec(st))
            val zapri = synchronized(zaklep) { if (st != stKlica || zaprt) true else { if (ws == null) ws = pov; false } }
            if (zapri) pov.zapri(1000, "Konec klica")
        } catch (e: Exception) {
            prekiniBrezModela(st, "Povezava z OpenAI ni uspela", "OpenAI Realtime: napaka pri vzpostavitvi: ${maskiraj(e.message ?: e.javaClass.simpleName)}")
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
                "session.updated" -> {
                    val pozdrav = synchronized(zaklep) { if (st != stKlica || pripravljen) false else { pripravljen = true; pripravljenOd = System.currentTimeMillis(); true } }
                    if (pozdrav) poslji(st, """{"type":"conversation.item.create","item":{"type":"message","role":"user","content":[{"type":"input_text","text":"Lina se predstavi."}]}}""", """{"type":"response.create"}""")
                }
                "response.output_audio.delta" -> polje("delta")?.let { zvokLine(st, it) }
                "response.output_audio_transcript.done" -> polje("transcript")?.let { t -> sejaKlica(st)?.dodajIzhod(t) }
                "conversation.item.input_audio_transcription.completed" -> polje("transcript")?.let { t -> sejaKlica(st)?.dodajVhod(t) }
                "response.done" -> konecObrata(st, o["response"]?.jsonObject?.get("status")?.jsonPrimitive?.contentOrNull)
                "response.function_call_arguments.done" -> orodje(st, polje("name"), polje("call_id"), polje("arguments"))
                "error" -> {
                    val sporocilo = o["error"]?.jsonObject?.get("message")?.jsonPrimitive?.contentOrNull ?: "neznana napaka"
                    // strezniski VAD je odgovor ze zacel sam: nas response.create je odvec, klic tece naprej (slepi pregled delte, najdba 3)
                    if (o["error"]?.jsonObject?.get("code")?.jsonPrimitive?.contentOrNull == "conversation_already_has_active_response") return
                    val brezModela = synchronized(zaklep) { st == stKlica && !zvokLinePrisel }
                    if (brezModela) prekiniBrezModela(st, "OpenAI je sejo zavrnil", "OpenAI Realtime: ${maskiraj(sporocilo)}")
                    else if (velja()) dnevnik.dodaj(ZapisKlica(id = "sys-openai-${System.currentTimeMillis()}-$st", casZacetka = System.currentTimeMillis(), stevilka = "Sistem", trajanjeS = 0, povzetek = "OpenAI Realtime: ${maskiraj(sporocilo)}", prepis = ""))
                }
            }
        }

        override fun onError(napaka: Throwable) =
            prekiniBrezModela(st, "Povezava z OpenAI je padla", "OpenAI Realtime: napaka povezave: ${maskiraj(napaka.message ?: napaka.javaClass.simpleName)}")

        override fun onClose(koda: Int, razlog: String) =
            prekiniBrezModela(st, "Povezava z OpenAI je zaprta", "OpenAI Realtime: zaprto (koda $koda): ${maskiraj(razlog)}")
    }

    private fun nastavitevSeje(): String {
        val (ime, tozilnik) = imeZaTaKlic()
        val navodilo = SistemskoNavodilo.zgradiZaKlic(ZonedDateTime.now(), ime, tozilnik, spol = runCatching(spolUporabnika).getOrDefault(""))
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
        synchronized(zaklep) {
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
            zvokLinePrisel = true
            zaporedniNeuspehi = 0; premorDo = 0L
        }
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
    private fun prekiniBrezModela(st: Long, napaka: String, povzetek: String) {
        val prekini = synchronized(zaklep) {
            if (st != stKlica || prekinjen || zaprt) return
            // zadrzan klic: klicatelj caka, zato ne premor poti ne prekinitev; pogovor se ob nadaljevanju zacne znova (nastaviIzhod)
            if (zadrzanOd > 0L) { zadrzanOd = 0L; klicKoncan = true; ws = null; return }
            prekinjen = true
            // pot ni delovala (Lina ni spregovorila): premor 300 s, podvojen do 1800 s; naslednji klic zvoni uporabniku
            if (!zvokLinePrisel) {
                zaporedniNeuspehi++
                premorDo = ura() + (300_000L shl (zaporedniNeuspehi - 1).coerceAtMost(3)).coerceAtMost(1_800_000L)
            }
            prekiniTaKlic ?: {}
        }
        dnevnik.dodaj(ZapisKlica(id = "sys-openai-${System.currentTimeMillis()}-$st", casZacetka = System.currentTimeMillis(), stevilka = "Sistem", trajanjeS = 0, povzetek = povzetek, prepis = ""))
        runCatching { naNapako?.invoke(napaka) }
        zapriSejo(st)
        runCatching { prekini() }
    }

    override fun vKlic(okvir: ByteArray) {
        val (st, za) = synchronized(zaklep) {
            if (zaprt) return
            val zdaj = System.currentTimeMillis()
            when {
                !pripravljen && zdaj - zacetek > rokOdzivaMs -> stKlica to "rok"
                zdaj - zacetek > najdaljsiKlicMs -> stKlica to "konec"
                // seja sprejeta, Lina pa ne spregovori: klicatelj ne ostane v tisini
                pripravljen && !zvokLinePrisel && zdaj - pripravljenOd > rokPozdravaMs -> stKlica to "pozdrav"
                // med pozdravom zvok klicatelja ne gre modelu (sum ali »halo« bi pozdrav prekinil)
                !pripravljen || medPozdravom -> return
                else -> stKlica to null
            }
        }
        when (za) {
            "rok" -> return prekiniBrezModela(st, "Model se ni odzval v 5 s", "OpenAI Realtime: povezava ni bila vzpostavljena v 5 s")
            "konec" -> return prekiniBrezModela(st, "Rok klica", "OpenAI Realtime: rok klica")
            "pozdrav" -> return prekiniBrezModela(st, "Model ni spregovoril", "OpenAI Realtime: Lina ni spregovorila v roku")
        }
        val pcm24 = synchronized(zaklep) { navzgor.obdelaj(okvir) }
        poslji(st, """{"type":"input_audio_buffer.append","audio":"${Base64.getEncoder().encodeToString(pcm24)}"}""")
    }

    /** Seja z modelom in zapis ostaneta; kar Lina rece vmes, pocaka v predpomnilniku. */
    override fun zadrzi() {
        synchronized(zaklep) {
            zadrzanOd = System.currentTimeMillis()
            izhod = null
        }
    }

    override fun nadaljuj(posljiOkvir: (ByteArray) -> Unit): Boolean {
        synchronized(zaklep) {
            if (zadrzanOd == 0L || zaprt) return false
            zacetek += System.currentTimeMillis() - zadrzanOd // cakanje ne steje v rok klica
            zadrzanOd = 0L
        }
        nastaviIzhod(posljiOkvir)
        return true
    }

    override fun nastaviIzhod(posljiOkvir: (ByteArray) -> Unit) {
        // klic brez pripraviKlic (ali po koncu prejsnjega) zacne svojo sejo, odprto pa prej zapise; ze prekinjen klic ostane zaprt (en HANGUP)
        synchronized(zaklep) { if (klicKoncan) stKlica else null }?.let { zapriSejo(it); pripraviKlic() }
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
        runCatching { pov?.zapri(1000, "Konec klica") }
        if (s != null) {
            val zapis = s.zakljuci(System.currentTimeMillis())
            if (dnevnik.dodaj(zapis)) runCatching { naKlicZakljucen?.invoke(zapis) } else runCatching { naNapako?.invoke("Zapisa klica ni bilo mogoče shraniti") }
        }
    }

    private fun maskiraj(s: String) = s.replace(Regex("Bearer\\s+\\S+"), "Bearer SKRITO").replace(Regex("sk-[A-Za-z0-9_-]+"), "sk-SKRITO")
}
