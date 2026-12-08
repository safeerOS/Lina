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

    /**
     * T2d (lastnik: »Naj zvoni«): racunalnik ima prednost; samostojno samo, ce ima Live pot zunaj premora (IzbiraPotiLive).
     * Sicer NI: Lina klica ne dvigne, telefon zvoni uporabniku. jePripravljena ostane brez premora (usmerja zvok ze dvignjenega klica).
     */
    fun potPrevzema(racunalnik: Boolean, samostojnaPripravljena: Boolean, potLive: Boolean): si.safeer.lina.protocol.PotPrevzema = when {
        racunalnik -> si.safeer.lina.protocol.PotPrevzema.RACUNALNIK
        samostojnaPripravljena && potLive -> si.safeer.lina.protocol.PotPrevzema.SAMOSTOJNO
        else -> si.safeer.lina.protocol.PotPrevzema.NI
    }

    /** Razlog za zapis neprevzetega klica: med premorom modela NI_POTI (»samostojni nacin ni pripravljen«) ne drzi, zato [modelNedosegljiv]. */
    fun razlogNeprevzema(razlog: String?, racunalnik: Boolean, samostojnaPripravljena: Boolean, potLive: Boolean, modelNedosegljiv: String): String? =
        if (razlog == si.safeer.lina.protocol.RingTimeoutGate.NI_POTI && !racunalnik && samostojnaPripravljena && !potLive) modelNedosegljiv
        else razlog

    fun jePripravljena(context: Context): Boolean {
        if (!si.safeer.lina.telecom.LokalniPrehodUpravljalnik.tece()) return false
        return imaNastavljenKljuc(context)
    }
}
