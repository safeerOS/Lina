package si.safeer.lina

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.telecom.Call
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.GridLayout
import android.widget.TextView
import android.widget.Toast
import si.safeer.lina.audio.CallAudioBridge
import si.safeer.lina.telecom.CallBackgroundAudio
import si.safeer.lina.telecom.CallCommandController
import si.safeer.lina.telecom.CallRegistry
import si.safeer.lina.telecom.IncomingCallNotice
import si.safeer.lina.telecom.LinaCallGate
import si.safeer.lina.transport.GatewayRuntime
import si.safeer.lina.protocol.AudioReturn
import si.safeer.lina.protocol.CallScreen
import si.safeer.lina.protocol.CommandAction
import si.safeer.lina.protocol.FailureMessages
import si.safeer.lina.protocol.GatewayCommand
import si.safeer.lina.protocol.IncomingCallAlert
import si.safeer.lina.protocol.TakeoverDirection
import si.safeer.lina.protocol.TelecomPhase
import si.safeer.lina.samostojna.PostavitevSirine
import java.util.UUID

class InCallActivity : Activity(), CallRegistry.Listener {
    companion object {
        /** N14-4: klic, ki ga ob odprtju vmesnika takoj dvignemo (dejanje v obvestilu). */
        const val EXTRA_ANSWER_CALL_ID = "answer_call_id"

        /** Vmesnik je viden: obvestilo dohodnega klica se umakne. */
        @Volatile
        var visible = false
            private set
    }

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(AppLocale.wrap(newBase))
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        findViewById<View>(R.id.root)?.requestApplyInsets()
    }

    private lateinit var stateDot: View
    private lateinit var stateText: TextView
    private lateinit var nameText: TextView
    private lateinit var numberText: TextView
    private lateinit var endButton: Button
    private val contactLookup by lazy { ContactSearch(this) }
    private val imena = HashMap<String, String?>()
    private lateinit var timerText: TextView
    private lateinit var routedText: TextView
    private lateinit var ringingRow: View
    private lateinit var activeRow: View
    private lateinit var holdButton: Button
    private lateinit var keypad: GridLayout
    private lateinit var callPicker: Button
    private lateinit var takeBackButton: Button
    private lateinit var controller: CallCommandController
    private val handler = Handler(Looper.getMainLooper())
    private var selectedCallId: String? = null
    /** Klici, ki so ze bili na zaslonu: klic, ki zazvoni, se pokaze sam samo enkrat. */
    private val pokazani = HashSet<String>()

    private val ticker = object : Runnable {
        override fun run() {
            renderTimer()
            handler.postDelayed(this, 500)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
            )
        }
        controller = CallCommandController(this)
        setContentView(R.layout.activity_in_call)
        findViewById<View>(R.id.root).setOnApplyWindowInsetsListener { view, insets ->
            val b = SistemskeVrstice.odmiki(insets)
            // Tablica: gumbi za klic niso raztegnjeni cez ves zaslon; lezec telefon: gumb Koncaj ne sme pasti cez rob.
            val cfg = resources.configuration
            val rob = dp(PostavitevSirine.odmik(cfg.screenWidthDp, PostavitevSirine.KLIC, 24))
            val nizko = cfg.screenHeightDp < 480
            view.setPadding(rob + b[0], dp(if (nizko) 8 else 40) + b[1], rob + b[2], dp(if (nizko) 8 else 28) + b[3])
            insets
        }
        stateDot = findViewById(R.id.stateDot)
        stateText = findViewById(R.id.stateText)
        nameText = findViewById(R.id.nameText)
        numberText = findViewById(R.id.numberText)
        endButton = findViewById(R.id.endButton)
        timerText = findViewById(R.id.timerText)
        routedText = findViewById(R.id.routedText)
        ringingRow = findViewById(R.id.ringingRow)
        activeRow = findViewById(R.id.activeRow)
        holdButton = findViewById(R.id.holdButton)
        keypad = findViewById(R.id.keypad)
        callPicker = findViewById(R.id.callPicker)
        takeBackButton = findViewById(R.id.takeBackButton)

        findViewById<Button>(R.id.answerButton).setOnClickListener { execute(CommandAction.ANSWER) }
        findViewById<Button>(R.id.declineButton).setOnClickListener { execute(CommandAction.REJECT) }
        findViewById<Button>(R.id.blockButton).setOnClickListener {
            // zavrni ta klic in blokiraj naslednje; odblokira se v Nastavitve > Klici ali v seznamu klicev
            val broj = currentCall()?.details?.handle?.schemeSpecificPart.orEmpty()
            val uspelo = si.safeer.lina.telecom.NezeleniTelefon.spremeni(this) { it.blokiraj(broj, true, System.currentTimeMillis()) }
            execute(CommandAction.REJECT)
            Toast.makeText(this, if (uspelo) R.string.unwanted_blocked else R.string.didnt_work, Toast.LENGTH_LONG).show()
        }
        endButton.setOnClickListener { execute(CommandAction.HANGUP) }
        callPicker.setOnClickListener {
            val ids = CallRegistry.snapshot().map { it.callId }
            selectedCallId = CallScreen.nextId(ids, selectedCallId)
            render()
        }
        takeBackButton.setOnClickListener { takeBack() }
        holdButton.setOnClickListener {
            val held = currentCall()?.let(CallRegistry::androidState) == Call.STATE_HOLDING
            execute(if (held) CommandAction.UNHOLD else CommandAction.HOLD)
        }
        findViewById<Button>(R.id.keypadButton).setOnClickListener { preklopiTipkovnico(keypad) }
        buildKeypad()
        handleAnswerIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAnswerIntent(intent)
    }

    /** N14-4: »Sprejmi« iz obvestila dohodnega klica: odgovor gre skozi isto pot kot gumb v vmesniku. */
    private fun handleAnswerIntent(intent: Intent?) {
        val callId = intent?.getStringExtra(EXTRA_ANSWER_CALL_ID) ?: return
        intent.removeExtra(EXTRA_ANSWER_CALL_ID)
        selectedCallId = callId
        controller.performLocal(
            GatewayCommand(commandId = "local_ui_${UUID.randomUUID()}", callId = callId, action = CommandAction.ANSWER),
        ) { result ->
            if (!result.ok) runOnUiThread { Toast.makeText(this, textFor(result.error), Toast.LENGTH_SHORT).show() }
        }
    }

    override fun onStart() {
        super.onStart()
        visible = true
        // Vmesnik je odprt: obvestilo dohodnega klica ni vec potrebno.
        IncomingCallNotice.cancelAll(this)
        CallRegistry.addListener(this)
        render()
        handler.post(ticker)
    }

    override fun onStop() {
        visible = false
        handler.removeCallbacks(ticker)
        CallRegistry.removeListener(this)
        super.onStop()
    }

    override fun onCallsChanged() {
        runOnUiThread(::render)
    }

    private fun buildKeypad() {
        listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#").forEach { digit ->
            keypad.addView(
                Button(this, null, 0, R.style.Gw_Button).apply {
                    text = digit
                    textSize = 20f
                    setOnClickListener { execute(CommandAction.DTMF, digit) }
                },
                GridLayout.LayoutParams().apply {
                    width = dp(72)
                    height = dp(56)
                    setMargins(dp(6), dp(6), dp(6), dp(6))
                },
            )
        }
    }

    private fun displayed(): CallRegistry.Entry? {
        val entries = CallRegistry.snapshot()
        val id = CallScreen.displayedId(entries.map { it.callId }, selectedCallId)
        selectedCallId = id
        return entries.firstOrNull { it.callId == id }
    }

    private fun currentCall(): Call? = displayed()?.call

    /** Klic zvoni uporabniku: isto pravilo kot za obvestilo dohodnega klica. */
    private fun zvoniUporabniku(e: CallRegistry.Entry): Boolean = IncomingCallAlert.decide(
        phase = TelecomPhase.phase(CallRegistry.androidState(e.call)),
        direction = if (e.call.details.callDirection == Call.Details.DIRECTION_INCOMING) TakeoverDirection.INCOMING else TakeoverDirection.OUTGOING,
        busyRejected = CallRegistry.wasBusyRejected(e.callId),
        ownedByLina = LinaCallGate.isOwned(e.callId),
        manual = LinaCallGate.isManual(e.callId),
        uiVisible = false,
    ) == IncomingCallAlert.Action.SHOW

    private fun render() {
        selectedCallId = CallScreen.selectRinging(displayed()?.callId, CallRegistry.snapshot().filter(::zvoniUporabniku).map { it.callId }, pokazani)
        val entry = displayed() ?: return finish()
        pokazani += entry.callId
        val call = entry.call
        val state = CallRegistry.androidState(call)
        val incoming = call.details.callDirection == Call.Details.DIRECTION_INCOMING
        val canHold = (call.details.callCapabilities and Call.Details.CAPABILITY_HOLD) != 0
        val ids = CallRegistry.snapshot().map { it.callId }

        // Lastnik 19. 11. 2026: pri klicu ni bilo imena iz imenika. Ime nad stevilko; brez imena stevilka kot prej.
        val broj = call.details.handle?.schemeSpecificPart?.takeIf { it.isNotBlank() }
        val ime = broj?.let { b -> if (!imena.containsKey(b)) imena[b] = contactLookup.nameOf(b); imena[b] }
        nameText.text = ime.orEmpty()
        nameText.visibility = if (ime != null) View.VISIBLE else View.GONE
        numberText.text = broj ?: getString(R.string.unknown_number)
        numberText.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, if (ime != null) 20f else 38f)
        val (color, label) = when (state) {
            Call.STATE_RINGING -> R.color.ring to getString(R.string.incoming_call)
            Call.STATE_DIALING, Call.STATE_CONNECTING -> R.color.ring to getString(R.string.calling)
            Call.STATE_ACTIVE, Call.STATE_AUDIO_PROCESSING -> R.color.live to getString(R.string.on_call)
            Call.STATE_HOLDING -> R.color.muted to getString(R.string.on_hold)
            Call.STATE_DISCONNECTING, Call.STATE_DISCONNECTED -> R.color.muted to getString(R.string.call_ended)
            else -> R.color.muted to (if (incoming) getString(R.string.incoming_call) else getString(R.string.calling))
        }
        stateDot.backgroundTintList = ColorStateList.valueOf(getColor(color))
        val index = ids.indexOf(entry.callId).coerceAtLeast(0) + 1
        val stanje = if (ids.size > 1) "$label · $index/${ids.size}" else label
        // ziva regija: samo ob spremembi, sicer bi bralnik zaslona isto ponavljal; opis pove tudi, za koga veljata Sprejmi in Zavrni
        if (stateText.text.toString() != stanje) stateText.text = stanje
        stateText.contentDescription = "$stanje, ${ime ?: broj ?: getString(R.string.unknown_number)}"

        val connected = state == Call.STATE_ACTIVE || state == Call.STATE_AUDIO_PROCESSING || state == Call.STATE_HOLDING
        routedText.visibility = if (state == Call.STATE_AUDIO_PROCESSING) View.VISIBLE else View.GONE
        ringingRow.visibility = if (state == Call.STATE_RINGING) View.VISIBLE else View.GONE
        findViewById<View>(R.id.blockButton).visibility =
            if (state == Call.STATE_RINGING && si.safeer.lina.protocol.FilterKlicev.jeBlokirljiva(broj.orEmpty())) View.VISIBLE else View.GONE
        // Lastnik 19. 11. 2026: med zvonjenjem sta bila hkrati Zavrni in Koncaj klic; Koncaj je samo, ko klic ne zvoni.
        endButton.visibility = if (state == Call.STATE_RINGING) View.GONE else View.VISIBLE
        activeRow.visibility = if (connected) View.VISIBLE else View.GONE
        holdButton.visibility = if (canHold || state == Call.STATE_HOLDING) View.VISIBLE else View.GONE
        holdButton.text = if (state == Call.STATE_HOLDING) getString(R.string.resume) else getString(R.string.hold)
        callPicker.visibility = if (ids.size > 1) View.VISIBLE else View.GONE
        callPicker.text = getString(R.string.next_call, index, ids.size)
        takeBackButton.visibility = if (CallScreen.showTakeBack(LinaCallGate.isOwned(entry.callId))) View.VISIBLE else View.GONE
        if (!connected) keypad.visibility = View.GONE
        renderTimer()
    }

    private fun renderTimer() {
        val call = currentCall() ?: return
        val since = call.details.connectTimeMillis
        if (since <= 0) {
            timerText.text = ""
            return
        }
        val seconds = ((System.currentTimeMillis() - since) / 1000).coerceAtLeast(0)
        timerText.text = "%d:%02d".format(seconds / 60, seconds % 60)
    }

    private fun execute(action: CommandAction, digits: String? = null) {
        val entry = displayed() ?: return
        controller.performLocal(
            GatewayCommand(
                commandId = "local_ui_${UUID.randomUUID()}",
                callId = entry.callId,
                action = action,
                digits = digits,
            ),
        ) { result ->
            if (!result.ok) runOnUiThread { Toast.makeText(this, textFor(result.error), Toast.LENGTH_SHORT).show() }
        }
    }

    /** Uporabnik vzame Linin klic nazaj: oznaka, ustavitev zajema, izhod iz ozadja. */
    private fun takeBack() {
        val entry = displayed() ?: return
        si.safeer.lina.telecom.PrevzemKlica.ustavi(entry.callId)
        val returned = CallBackgroundAudio.exit(entry.call)
        // API 29 izhoda nima: klic je ACTIVE in slisen, opozorilo »tih« bi bilo napacno (N11-5).
        val audible = CallRegistry.androidState(entry.call) == Call.STATE_ACTIVE
        if (AudioReturn.shouldWarn(exitFailed = !returned, audible = audible)) {
            Toast.makeText(this, getString(R.string.audio_not_returned), Toast.LENGTH_LONG).show()
        }
        render()
    }

    private fun textFor(code: String?): String {
        val key = FailureMessages.resourceName(code)
        val id = resources.getIdentifier(key, "string", packageName)
        return if (id != 0) getString(id) else getString(R.string.didnt_work)
    }

    private fun dp(value: Int): Int = vPx(value, resources.displayMetrics.density)
}

/** Lezec telefon: tipkovnica je pod imenom in stevilko, zato jo ob odprtju pomakne na vidno mesto; skrita ima stare mere in bi ime skrila. */
internal fun preklopiTipkovnico(tipke: View) {
    tipke.visibility = if (tipke.visibility == View.VISIBLE) View.GONE else View.VISIBLE
    tipke.post { if (tipke.visibility == View.VISIBLE) tipke.requestRectangleOnScreen(android.graphics.Rect(0, 0, tipke.width, tipke.height)) }
}
