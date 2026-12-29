package si.safeer.lina.protocol

/**
 * Vrstni red iz aplikacije, izvlecen sem, da ga preizkus zazene.
 * Brez tega modul app nima preizkusov in mutacija v njem ne pade.
 */

/** Pred start mora najem ze videti id. Sicer tick(null, id) ustavi pravkar zagnan zajem. */
object CaptureOrder {
    data class Armed(val expected: String?, val startInFlight: Boolean)

    fun beforeStart(callId: String): Armed = Armed(callId, startInFlight = true)

    fun afterStart(callId: String, keep: Boolean): Armed =
        if (keep) Armed(callId, startInFlight = false) else Armed(null, startInFlight = false)

    data class StartDecision(val writeArm: Boolean, val immediateStop: Boolean)

    /** Izid starta velja samo v generaciji, v kateri je bil narocen (N10-1). */
    fun evaluateStart(epochBefore: Long, epochNow: Long): StartDecision {
        if (epochBefore != epochNow) {
            return StartDecision(writeArm = false, immediateStop = true)
        }
        return StartDecision(writeArm = true, immediateStop = false)
    }

    fun lease(expected: String?, reported: String?, startInFlight: Boolean): AudioPing.Tick {
        // Med startom se polja ne smejo raziti: tudi ce je expected se null, ne ustavljamo.
        if (startInFlight) {
            return AudioPing.Tick(
                confirmCallId = null,
                stop = false,
                clearExpected = false,
                notifyDropped = false,
            )
        }
        return AudioPing.tick(expected, reported)
    }
}

/**
 * Ping, ki ni uspel, ni tuja seja. giveBack sele po dveh zaporednih neuspehih
 * (najem lupine je 8 s, krog je 3 s). Tuja seja, ki jo lupina res javi, pade takoj.
 */
object LeaseRound {
    const val MISSES_BEFORE_GIVE_BACK = 2

    data class Result(
        val misses: Int,
        val giveBackSilence: Boolean,
        val plan: AudioPing.Tick,
    )

    fun evaluate(viewBefore: CaptureOrder.Armed, viewAfter: CaptureOrder.Armed, pingOk: Boolean, reported: String?, misses: Int): Result {
        if (viewBefore != viewAfter) {
            return Result(misses, false, quiet())
        }
        val view = viewAfter
        if (view.startInFlight) {
            return Result(misses = if (pingOk) 0 else misses, giveBackSilence = false, plan = quiet())
        }
        if (!pingOk) {
            if (view.expected.isNullOrEmpty()) return Result(0, false, quiet())
            val next = misses + 1
            return if (next >= MISSES_BEFORE_GIVE_BACK) {
                Result(0, true, quiet())
            } else {
                Result(next, false, quiet())
            }
        }
        return Result(0, false, CaptureOrder.lease(view.expected, reported, startInFlight = false))
    }

    private fun quiet(): AudioPing.Tick = AudioPing.Tick(
        confirmCallId = null,
        stop = false,
        clearExpected = false,
        notifyDropped = false,
    )
}

/**
 * Start sme zaceti in ostati samo, ce je klic Linin in linija prosta pred klicem in po njem.
 * Pogoj je isti kot CallAudioPolicy START; zanko poskusov vodi CaptureMachine.
 */
object CapturePermit {
    fun allowed(ownedByLina: Boolean, state: AudioCallState?, otherLiveNotLina: Boolean): Boolean =
        state != null && CallAudioPolicy.action(ownedByLina, state, otherLiveNotLina) == CallAudioAction.START
}

/**
 * Odlocitev N6: ob padcu zvoka se klic vrne na slusalko in uporabnik dobi obvestilo.
 * exitBackgroundAudioProcessing(true) bi sredi pogovora zavrtel simulirano zvonjenje.
 * Tega ne naredimo. Zajem se ustavi, da klicatelj ne poslusa tisine.
 */
object AudioDrop {
    data class Plan(val stopCapture: Boolean, val returnToHandset: Boolean, val warn: Boolean)

    fun plan(dropped: Boolean): Plan = if (!dropped) {
        Plan(stopCapture = false, returnToHandset = false, warn = false)
    } else {
        Plan(stopCapture = true, returnToHandset = true, warn = true)
    }

    enum class Step { MARK_MANUAL, NOTIFY_SERVER, EXIT_BACKGROUND_AUDIO, STOP_CAPTURE }

    fun giveBackOrder(): List<Step> = listOf(
        Step.MARK_MANUAL,
        Step.NOTIFY_SERVER,
        Step.STOP_CAPTURE,
        Step.EXIT_BACKGROUND_AUDIO
    )

    fun simulatedRinging(): Boolean = false

    data class Outcome(val warn: Boolean, val message: String)

    /** audible: klic je ACTIVE in slisen na slusalki, ceprav izhoda iz ozadja ni bilo (API 29). */
    fun outcome(
        callPresent: Boolean,
        exitOk: Boolean,
        disconnected: Boolean = false,
        audible: Boolean = false,
    ): Outcome = when {
        disconnected -> Outcome(warn = true, message = "call_disconnected")
        // Klica ni vec: ni tih klic, ki bi ga uporabnik lahko dvignil.
        !callPresent -> Outcome(warn = true, message = "call_disconnected")
        exitOk || audible -> Outcome(warn = true, message = "audio_returned")
        else -> Outcome(warn = true, message = "audio_not_returned")
    }

    enum class DisconnectDecision { DISCONNECT, KEEP }

    fun shouldDisconnect(callState: Int, exitOk: Boolean): DisconnectDecision {
        return if (callState == TelecomPhase.STATE_AUDIO_PROCESSING && !exitOk) DisconnectDecision.DISCONNECT else DisconnectDecision.KEEP
    }
}

/** Ob poteku casa se TAKE ponovi s svezim pingom in s se vedno zvonecim klicem. */
object RingTimeoutGate {
    fun admit(
        evaluated: TakeoverVerdict,
        freshPing: Boolean,
        pot: PotPrevzema,
        still: TakeoverVerdict,
    ): Boolean {
        if (evaluated != TakeoverVerdict.TAKE || still != TakeoverVerdict.TAKE) return false
        return TakeoverPolicy.allowTake(TakeoverVerdict.TAKE, freshPing, pot) == TakeoverVerdict.TAKE
    }

    /**
     * Lina bi klic prevzela, pa ne more (pomocnik ne tece ali ni poti): razlog za zapis v dnevnik klicev.
     * null = klic je prevzet ali ga Lina sploh ne bi vzela (takrat zapisa ni).
     */
    fun razlogNeprevzema(
        evaluated: TakeoverVerdict,
        freshPing: Boolean,
        pot: PotPrevzema,
        still: TakeoverVerdict,
    ): String? {
        if (evaluated != TakeoverVerdict.TAKE || still != TakeoverVerdict.TAKE) return null
        return when {
            !freshPing -> NI_POMOCNIKA
            pot == PotPrevzema.NI -> NI_POTI
            else -> null
        }
    }

    /** Razlog ostane samo, ce klic nikoli ni bil aktiven (sprejel ga ni ne uporabnik ne Lina). */
    fun zapisNeprevzetega(razlog: String?, bilAktiven: Boolean): String? = razlog.takeIf { !bilAktiven }

    const val NI_POMOCNIKA = "Lina klica ni prevzela: zvočni pomočnik v telefonu ni tekel. Odpri Lino, ko je telefon na Wi-Fi, da se pomočnik znova zažene."
    const val NI_POTI = "Lina klica ni prevzela: ni povezave z računalnikom in samostojni način ni pripravljen."
    const val LINA_NE_SPREJEMA = "Lina klica ni prevzela: v Lini je nastavljeno, da klicev zdaj ne sprejema (linija zaprta, potrditev opozorila, ure ali način prevzema). Klic je zvonil vam."
    const val NI_GLASU_RACUNALNIKA = "Lina klica ni prevzela: računalnik je povezan, a Lina na njem nima glasu za klic, samostojni način pa ni pripravljen."
    const val MODEL_NEDOSEGLJIV = "Lina klica ni prevzela: glasovni model trenutno ni dosegljiv, klici zvonijo tebi."
    const val DRUGA_APLIKACIJA = "Lina klica ni prevzela: v drugi aplikaciji je tekel pogovor, zato je klic zvonil tebi."
    const val PO_KLICU_V_SILI = "Lina klica ni prevzela: 24 ur po klicu v sili ne prevzema neznanih številk, prvih 5 minut pa nobene."
    // Zakaj Lina na telefonu nima glasu: izmerjeno po neprevzetem klicu (MissedCallNotice).
    const val GOOGLE_NE_DELUJE = "Lina klica ni prevzela: prijava Google ne deluje. Popravek: Nastavitve > Možgani in ključi."
    const val GOOGLE_ZAVRACA = "Lina klica ni prevzela: Google je prejšnji klic zavrnil (projekt, obračun ali model). Popravek: Nastavitve > Možgani in ključi."
    const val GEMINI_NE_DELUJE = "Lina klica ni prevzela: ključ Gemini ne deluje. Popravek: Nastavitve > Možgani in ključi."
    const val OPENAI_NE_ODGOVARJA = "Lina klica ni prevzela: OpenAI ob prejšnjem klicu ni odgovoril (ključ, dobroimetje ali povezava). Popravek: Nastavitve > Možgani in ključi."
    const val PONUDNIKI_NE_ODGOVARJAJO = "Lina klica ni prevzela: noben ključ za možgane ne odgovarja (ključ, dobroimetje ali povezava). Popravek: Nastavitve > Možgani in ključi."
    const val GOVOR_NE_DELUJE = "Lina klica ni prevzela: razpoznava govora ali slovenski glas na telefonu ne deluje. Popravek: Nastavitve > Možgani in ključi."
    const val GOVOR_NEIZMERJEN = "Lina klica ni prevzela: razpoznave govora na telefonu še ni mogla preizkusiti. Preizkusi jo sama, ko teče zvok klica."
    const val NI_GLASU_TELEFONA = "Lina klica ni prevzela: računalnik ga ni mogel prevzeti, na telefonu pa nima glasu za klice (prijava Google, ključ Gemini ali OpenAI ali drug ključ z razpoznavo govora v telefonu). Popravek: Nastavitve > Možgani in ključi."
}

/** Naslov prehoda. Predpona wss:// ni dovolj: prazen, presledek ali odprt oklepaj sesuje OkHttp. */
object GatewayUrl {
    fun accept(raw: String, token: String): Boolean {
        val url = raw.trim()
        if (!url.startsWith("wss://")) return false
        if (url.any { it.isWhitespace() }) return false
        if (token.any { it.code !in 32..126 }) return false
        val uri = runCatching { java.net.URI(url) }.getOrNull() ?: return false
        if (uri.scheme != "wss") return false
        val host = uri.host ?: return false
        if (host.isBlank()) return false
        val port = uri.port
        if (port != -1 && port !in 1..65535) return false
        val authority = uri.authority ?: return false
        return true
    }
}

object GatewayDeviceId {
    enum class Problem { NONE, EMPTY, NOT_ASCII }

    fun check(deviceId: String): Problem {
        if (deviceId.isBlank()) return Problem.EMPTY
        if (deviceId.any { it.code !in 32..126 }) return Problem.NOT_ASCII
        return Problem.NONE
    }

    /** Ime niza za zaslon. Tudi parjenje pokaze vzrok, ne splosnega »ni se povezalo«. */
    fun resourceName(problem: Problem): String? = when (problem) {
        Problem.NONE -> null
        Problem.EMPTY -> "empty_device_id"
        Problem.NOT_ASCII -> "need_ascii_device_id"
    }
}

/**
 * Obvestilo »lupina ne dela« se objavi samo ob prehodu v to stanje.
 * Sto krogov molka je ena objava, ne sto piskov.
 */
object ShellNotice {
    data class State(val armed: Boolean, val misses: Int)
    data class Post(val publish: Boolean, val cancel: Boolean, val state: State)

    fun next(paired: Boolean, up: Boolean, state: State): Post {
        val show = ShellLoss.showWhileDown(paired, up)
        if (!show) {
            return Post(publish = false, cancel = state.armed, state = State(false, 0))
        }
        val nextMisses = state.misses + 1
        if (nextMisses >= 2 && !state.armed) {
            return Post(publish = true, cancel = false, state = State(true, nextMisses))
        }
        return Post(publish = false, cancel = false, state = State(state.armed, nextMisses))
    }
}
object ConfigPrivacy {
    fun gateway(deviceId: String): String = "GatewayConfig(deviceId=$deviceId)"
}

/** Obvestilo uporabniku je koda vira, ne besedilo izjeme. */
object ShownError {
    fun resource(name: String, exceptionMessage: String?): String = name
}

/**
 * Vrstni red v ShellLauncher.launch.
 * BUSY in OURS ne ubijeta lupine. Zasedeno in zastarelo jo ubijeta, preden tece nova.
 * Samostojni poskus brez vrat si zapomni HOLD in posebej pobrise cevi.
 */
object LaunchSteps {
    enum class Step { PROBE, USE, EXIT_AND_FORGET, DETACHED, REMEMBER_HOLD, CLEAN_FIFOS, HELD }

    fun sequence(probe: ShellHandshake.Probe, paired: Boolean, detachedPort: Int?, busySeen: Int = 0): List<Step> {
        val decision = BusyStreak.decide(busySeen, probe)
        val out = mutableListOf(Step.PROBE)
        if (decision.action == ShellProbe.Next.USE) {
            out += Step.USE
            return out
        }
        if (probe == ShellHandshake.Probe.OCCUPIED ||
            probe == ShellHandshake.Probe.STALE ||
            probe == ShellHandshake.Probe.BUSY
        ) {
            out += Step.EXIT_AND_FORGET
        }
        if (!paired) return out
        out += Step.DETACHED
        if (detachedPort == null) {
            out += Step.REMEMBER_HOLD
            out += Step.CLEAN_FIFOS
        }
        out += Step.HELD
        return out
    }
}
