package si.safeer.lina.protocol

/**
 * Odlocitev, ali Lina prevzame klic.
 * Prevzem je dovoljen samo za se neodgovorjen dohodni klic, ko potece cas zvonjenja
 * in je stevilka na seznamu. Prazen seznam ne dovoli nobene. Klici v sili nikoli.
 */
enum class TakeoverDirection { INCOMING, OUTGOING, UNKNOWN }

enum class TakeoverPhase { RINGING, DIALING, ACTIVE, ENDED, OTHER }

enum class TakeoverVerdict { TAKE, WAIT, REFUSE }

enum class PotPrevzema { RACUNALNIK, SAMOSTOJNO, NI }

data class TakeoverFacts(
    val direction: TakeoverDirection,
    val phase: TakeoverPhase,
    /** Uporabnik je slusalko ze dvignil, preden je Lina prevzela klic. */
    val manuallyAnswered: Boolean,
    val ringingForMs: Long,
    val ringTimeoutMs: Long,
    val number: String,
    val allowlist: Collection<String>,
    /** Operaterjev seznam stevilk v sili (TelephonyManager), ce je na voljo. */
    val carrierEmergency: Boolean = false,
    /**
     * Na liniji je ze drug klic, uporabnikov ali Linin (CallLineFacts.otherLive).
     * Prevzem cakajocega bi ta klic dal na cakanje, zato je zavrnjen.
     */
    val userCallActive: Boolean = false,
    /** Seznam je stikalo. Privzeto vklopljen. Ob izklopu se prevzame tudi prazna in neznana stevilka. */
    val allowlistEnabled: Boolean = true,
    /** PROPERTY_EMERGENCY_CALLBACK_MODE. */
    val emergencyCallback: Boolean = false,
    /** Uporabnik je pred kratkim klical v sili; klic morda vraca center (TakeoverPolicy.inEmergencyCooldown). */
    val emergencyCooldown: Boolean = false,
    /** Prikljucena slusalka, zica ali avtomobilski nacin. */
    val externalPickup: Boolean = false,
    /**
     * Pregled 16 (N1): klic je na liniji, ki jo uporabnik dovoli Lini (LineGate.allows). Brez privzete vrednosti:
     * vsak klicatelj mora odlociti, sicer bi Lina prevzemala klice na drugi SIM/eSIM.
     */
    val lineAllowed: Boolean,
    /** Uporabnikovo stikalo »Sprejem klicev«; izklopljeno = Lina ne dvigne nobenega klica, telefon zvoni uporabniku. */
    val sprejemKlicev: Boolean = true,
)

object TakeoverPolicy {
    /** Toliko casa po klicu v sili Lina ne prevzame nobenega klica, tudi znane stevilke ne. */
    const val EMERGENCY_COOLDOWN_MS = 5 * 60 * 1000L
    /**
     * Toliko casa po klicu v sili telefon zavrne samo stevilke, ki jih je blokiral uporabnik (Android takrat ustavi svoje blokade), in Lina ne
     * prevzame neznane stevilke: center lahko poklice nazaj s katere koli, tudi tuje ali skrite, in mora dobiti uporabnika.
     */
    const val EMERGENCY_CALLBACK_MS = 24 * 60 * 60 * 1000L

    /** Razlika v obe smeri: popravek ure telefona okna ne sme zapreti. */
    private fun within(windowMs: Long, sinceMs: Long?, nowMs: Long): Boolean = sinceMs != null && kotlin.math.abs(nowMs - sinceMs) < windowMs

    /** [known]: klicatelj je na seznamu dovoljenih ali v imeniku; vprasamo samo znotraj okna. */
    fun inEmergencyCooldown(lastEmergencyDialAtMs: Long?, nowMs: Long, known: () -> Boolean = { false }): Boolean =
        within(EMERGENCY_COOLDOWN_MS, lastEmergencyDialAtMs, nowMs) || (mayBeEmergencyCallback(lastEmergencyDialAtMs, nowMs) && !known())

    fun mayBeEmergencyCallback(lastEmergencyDialAtMs: Long?, nowMs: Long): Boolean = within(EMERGENCY_CALLBACK_MS, lastEmergencyDialAtMs, nowMs)

    fun evaluate(facts: TakeoverFacts): TakeoverVerdict {
        if (facts.carrierEmergency || isEmergency(facts.number)) return TakeoverVerdict.REFUSE
        if (facts.emergencyCallback || facts.emergencyCooldown) return TakeoverVerdict.REFUSE
        // Cakajoci klic ne sme dati uporabnikovega ali Lininega klica na cakanje.
        if (facts.userCallActive) return TakeoverVerdict.REFUSE
        if (facts.direction != TakeoverDirection.INCOMING) return TakeoverVerdict.REFUSE
        if (facts.manuallyAnswered || facts.phase == TakeoverPhase.ACTIVE || facts.phase == TakeoverPhase.ENDED) {
            return TakeoverVerdict.REFUSE
        }
        if (facts.phase != TakeoverPhase.RINGING) return TakeoverVerdict.REFUSE
        if (facts.externalPickup) return TakeoverVerdict.REFUSE
        // Pred WAIT: ob izklopu se ne zazenejo niti casovnik, predgretje in lokalni pozdrav.
        if (!facts.sprejemKlicev) return TakeoverVerdict.REFUSE
        // Klic na drugi liniji (SIM/eSIM, ki je uporabnik ni izbral) ostane samo na telefonu.
        if (!facts.lineAllowed) return TakeoverVerdict.REFUSE
        // Stikalo je za preizkus. Pred njim ostanejo sila, smer, rocni dvig in drug klic.
        if (!mayTakeOver(facts.number, facts.allowlist, facts.allowlistEnabled)) return TakeoverVerdict.REFUSE
        if (facts.ringingForMs < facts.ringTimeoutMs) return TakeoverVerdict.WAIT
        return TakeoverVerdict.TAKE
    }

    fun allowTake(verdict: TakeoverVerdict, freshPingOk: Boolean, pot: PotPrevzema): TakeoverVerdict {
        if (verdict != TakeoverVerdict.TAKE) return verdict
        if (!freshPingOk || pot == PotPrevzema.NI) return TakeoverVerdict.REFUSE
        return TakeoverVerdict.TAKE
    }

    /**
     * TAKE brez sveze lupine in brez povezave na prehod pomeni tisino.
     * Brez pinga ali brez povezave je odgovor REFUSE.
     */
    fun allowTake(verdict: TakeoverVerdict, freshPingOk: Boolean, gatewayConnected: Boolean): TakeoverVerdict {
        if (verdict != TakeoverVerdict.TAKE) return verdict
        if (!freshPingOk || !gatewayConnected) return TakeoverVerdict.REFUSE
        return TakeoverVerdict.TAKE
    }

    /**
     * Ena odlocitev za seznam. Ob izklopu velja tudi prazna in neznana stevilka.
     * Stevilka v sili ne velja nikoli, tudi ko je stikalo izklopljeno.
     */
    fun mayTakeOver(number: String, allowlist: Collection<String>, allowlistEnabled: Boolean): Boolean {
        if (isEmergency(number)) return false
        if (!allowlistEnabled) return true
        return onAllowlist(number, allowlist)
    }

    fun onAllowlist(number: String, allowlist: Collection<String>): Boolean {
        if (isEmergency(number)) return false
        val mine = digits(number)
        if (mine.isEmpty() || allowlist.isEmpty()) return false
        return allowlist.any { sameNumber(mine, digits(it)) }
    }

    fun isEmergency(number: String): Boolean {
        val raw = digits(number)
        if (raw.isEmpty()) return false
        if (raw in EMERGENCY) return true
        val stripped = raw.trimStart('0')
        if (stripped != raw && stripped in EMERGENCY) return true
        // pregled 0.2.37 #9: +386112 / 00386112 (klicna koda drzave pred kratko stevilko)
        return stripped.startsWith(KODA_SI) && stripped.removePrefix(KODA_SI) in EMERGENCY
    }

    private const val KODA_SI = "386"

    fun digits(value: String): String = value.filter(Char::isDigit)

    private fun sameNumber(a: String, b: String): Boolean {
        if (a.isEmpty() || b.isEmpty()) return false
        if (a == b) return true
        // Zadnjih 8 stevk pokrije lokalni zapis in E.164, kratkih stevilk pa ne.
        return a.length >= 8 && b.length >= 8 && a.takeLast(8) == b.takeLast(8)
    }

    private val EMERGENCY = setOf(
        "112", "911", "999", "000", "110", "113", "114", "118", "119",
        "100", "101", "102", "103", "108", "122", "133", "144", "155",
    )
}
