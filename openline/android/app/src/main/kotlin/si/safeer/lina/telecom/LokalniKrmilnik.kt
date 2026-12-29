package si.safeer.lina.telecom

import android.content.Context
import android.telecom.Call
import android.util.Log
import si.safeer.lina.protocol.CommandAction
import si.safeer.lina.protocol.GatewayCommand
import si.safeer.lina.samostojna.live.GlasovnaPot
import si.safeer.lina.samostojna.live.VodenjeGlasu
import si.safeer.lina.samostojna.live.naslednjaGlasovnaPot

class LokalniKrmilnik(private val context: Context) : CallEventSink {
    override fun emitCallAdded(callId: String, call: Call) {
        emitCallAdded(callId, call, SamostojnaPripravljenost.glasovnaPot(context) ?: return)
    }

    /** [glasovnaPot] izracuna onRingTimeout enkrat PRED najavo klica (razsodba 5): vmes izbrisan kljuc ne pomeni dviga in takojsnjega HANGUP. */
    fun emitCallAdded(callId: String, call: Call, glasovnaPot: GlasovnaPot) {
        // Ob prejemu klica za SAMOSTOJNO pot naredimo to, kar bi naredil racunalnik (prehod):
        // 1. Dvignemo klic (ANSWER)
        // Usmeritev zvoka in ostalo se zgodi v CallAudioBridge po uspesnem dvigu, ko preide v ACTIVE.
        // Stevilka klicatelja za zapis klica (skrita stevilka = prazno).
        val stevilka = call.details?.handle?.schemeSpecificPart.orEmpty()
        val controller = CallCommandController(context)
        // Ko se Lina poslovi, klic tudi prekine (lastnik 22. 11. 2026): model pokliče koncaj_klic, odjemalec sprozi prekinitev.
        val prekini: () -> Unit = {
            controller.handle(GatewayCommand(commandId = "loc_end_$callId", callId = callId, action = CommandAction.HANGUP, digits = null)) { r ->
                Log.i("LokalniKrmilnik", "Call $callId ended by Lina: ok=${r.ok}")
            }
        }
        // Lastnik 22. 11. 2026: mikrofon telefona se zaradi tezave s slisnostjo NE vklopi nazaj (Lina je program in ne potrebuje mikrofona telefona).
        // Orodje klicatelj_ne_slisi samo zapise tezavo v dnevnik; Lina ponovi zadnji stavek. Vzrok (utisanje) se odpravi v kodi, ne z vklopom mikrofona.
        val slisnost: () -> Unit = { Log.w("LokalniKrmilnik", "klicatelj javlja, da Line ne slisi (mikrofon ostane utisan)") }
        // Lastnik 8. 12. 2026: Gemini, nato OpenAI Realtime (rezerva), nato drug ponudnik z glasom telefona; brez poti onRingTimeout klica
        // sploh ne preda sem. Ko pot odpove pri klicatelju, ki je ze na zvezi, isti klic prevzame naslednja (lastnik 28. 12. 2026).
        val pripravi = LokalniPrehodUpravljalnik.most?.let { most ->
            VodenjeGlasu(
                most,
                odjemalec = { pot ->
                    when (pot) {
                        GlasovnaPot.GEMINI -> LokalniPrehodUpravljalnik.gemini
                        GlasovnaPot.OPENAI -> LokalniPrehodUpravljalnik.openai
                        GlasovnaPot.BESEDILO -> LokalniPrehodUpravljalnik.besedilo
                    }
                },
                naslednja = { po ->
                    naslednjaGlasovnaPot(po, openAi = LokalniPrehodUpravljalnik.openai?.imaPot() == true, besedilo = SamostojnaPripravljenost.imaBesedilnoPot(context))
                },
            ).zacni(glasovnaPot, VodenjeGlasu.Klic(stevilka, prekini, slisnost))
        }
        // brez odjemalca Lina ne dvigne: telefon zvoni naprej uporabniku
        if (pripravi == null) { Log.w("LokalniKrmilnik", "Call $callId: no voice client, not answering"); return }
        val answerCmd = GatewayCommand(
            commandId = "loc_ans_$callId",
            callId = callId,
            action = CommandAction.ANSWER,
            digits = null
        )
        // Casovni zapis pozdrava (brez stevilke in imena): isti znacka in oblika kot v GeminiLiveOdjemalec, da en logcat pokaze celo verigo.
        Log.i("LinaPozdrav", "${System.currentTimeMillis() % 100000} ms: ukaz za dvig poslan Telecomu")
        controller.handle(answerCmd) { result ->
            if (result.ok) {
                Log.i("LinaPozdrav", "${System.currentTimeMillis() % 100000} ms: Telecom je potrdil dvig")
                Log.i("LokalniKrmilnik", "Call $callId answered locally")
                // Seja z modelom se odpre ze zdaj (ob dvigu), da Lina spregovori takoj, ko zvok klica stece (lastnik 22. 11. 2026).
                runCatching { pripravi() }
            } else {
                Log.w("LokalniKrmilnik", "Failed to answer locally: ${result.error}")
                runCatching { LokalniPrehodUpravljalnik.gemini?.preklicPredgretja() } // dvig ni uspel: predgreta seja se zapre
            }
        }
    }

    override fun emitCallRemoved(callId: String, call: Call) {
        // Preklic klica / konec
        // Lokalni prehod moramo pocistiti. Kdo obvesti Asistenta?
        LokalniPrehodUpravljalnik.prehod?.pocisti()
        // Konec klica zapise zapis klica tudi, ce se zvocna povezava ni zaprla sama (glasovna pot, izbrana za ta klic).
        LokalniPrehodUpravljalnik.most?.konecKlica()
    }

    override fun emitCallState(callId: String, call: Call) {
        // Povemo asistentu, ce se stanje spremeni
    }
}
