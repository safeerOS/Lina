package si.safeer.lina.telecom

import android.content.Context
import si.safeer.lina.asistent.SkupniKljuci
import si.safeer.lina.samostojna.Ponudnik

object SamostojnaPripravljenost {
    /**
     * NALOGA-95: tajnica na telefonu (Gemini Live) dela s prijavo Google (Vertex) ALI s kljucem Gemini, ne glede na aktivnega ponudnika
     * asistentke; kljuc drugega ponudnika (Claude, OpenAI ...) za klic ne zadostuje.
     */
    fun imaNastavljenKljuc(context: Context): Boolean {
        val gemini = SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.GEMINI).preberi()?.izpostavi()
        if (gemini != null && si.safeer.lina.samostojna.live.jeKljucGoogleApi(gemini)) return true
        return SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.VERTEX).preberi() != null
    }

    fun jePripravljena(context: Context): Boolean {
        if (!si.safeer.lina.telecom.LokalniPrehodUpravljalnik.tece()) return false
        return imaNastavljenKljuc(context)
    }
}
