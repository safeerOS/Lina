package si.safeer.lina.asistent

import si.safeer.lina.R
import si.safeer.lina.protocol.RingTimeoutGate
import si.safeer.lina.samostojna.RazlogBrezSporocila
import si.safeer.lina.samostojna.ZapisKlica

/** Vnaprej napisani razlogi so v dnevniku slovenski (berejo ga tudi datoteke klicev in racunalnik), zato se prevedejo sele ob prikazu. */
internal val RAZLOGI_KLICA = mapOf(
    RingTimeoutGate.NI_POMOCNIKA to R.string.call_not_taken_no_helper,
    RingTimeoutGate.NI_POTI to R.string.call_not_taken_no_route,
    RingTimeoutGate.LINA_NE_SPREJEMA to R.string.call_not_taken_off,
    RingTimeoutGate.NI_GLASU_RACUNALNIKA to R.string.call_not_taken_no_voice,
    RingTimeoutGate.MODEL_NEDOSEGLJIV to R.string.call_not_taken_model_unavailable,
    RingTimeoutGate.DRUGA_APLIKACIJA to R.string.call_not_taken_other_app,
    RingTimeoutGate.PO_KLICU_V_SILI to R.string.call_not_taken_emergency,
    RingTimeoutGate.GOOGLE_NE_DELUJE to R.string.call_not_taken_google,
    RingTimeoutGate.GOOGLE_ZAVRACA to R.string.call_not_taken_google_call,
    RingTimeoutGate.GEMINI_NE_DELUJE to R.string.call_not_taken_gemini_key,
    RingTimeoutGate.OPENAI_NE_ODGOVARJA to R.string.call_not_taken_openai,
    RingTimeoutGate.PONUDNIKI_NE_ODGOVARJAJO to R.string.call_not_taken_providers,
    RingTimeoutGate.GOVOR_NE_DELUJE to R.string.call_not_taken_speech,
    RingTimeoutGate.GOVOR_NEIZMERJEN to R.string.call_not_taken_speech_unknown,
    RingTimeoutGate.NI_GLASU_TELEFONA to R.string.call_not_taken_no_voice_key,
    RazlogBrezSporocila.DOSTAVA to R.string.call_no_message_parcel,
    RazlogBrezSporocila.BREZ_GLASU to R.string.call_no_message_voice_lost,
    RazlogBrezSporocila.BREZ_ZVOKA to R.string.call_no_message_silent,
    RazlogBrezSporocila.DOBESEDNO to R.string.call_no_message_verbatim,
)

/** Zapis za prikaz: vnaprej napisan razlog v jeziku telefona, klicateljeve besede in Linin povzetek ostanejo. */
fun razlogVJeziku(z: ZapisKlica, niz: (Int) -> String): ZapisKlica {
    val besedilo = niz(RAZLOGI_KLICA[z.brezSporocilaRazlog] ?: return z)
    return z.copy(brezSporocilaRazlog = besedilo, povzetek = if (z.povzetek == z.brezSporocilaRazlog) besedilo else z.povzetek)
}
