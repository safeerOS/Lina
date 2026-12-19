package si.safeer.lina.telecom

import android.content.Context
import si.safeer.lina.asistent.SkupniKljuci
import si.safeer.lina.samostojna.Ponudnik

object SamostojnaPripravljenost {
    /**
     * NALOGA-95: tajnica na telefonu dela s prijavo Google (Vertex) ALI s kljucem Gemini, ne glede na aktivnega ponudnika asistentke.
     * Lastnik 8. 12. 2026 (»ce ima uporabnik vnesen drugi api lahko uporabi model drugega api«): tudi s kljucem ponudnika OpenAI
     * (OpenAI Realtime). Kljuc Claude, Grok ali OpenRouter za klic ne zadostuje.
     */
    fun imaNastavljenKljuc(context: Context): Boolean = imaKljucGemini(context) || imaKljucOpenAi(context)

    fun imaKljucGemini(context: Context): Boolean {
        val gemini = SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.GEMINI).preberi()?.izpostavi()
        if (gemini != null && si.safeer.lina.samostojna.live.jeKljucGoogleApi(gemini)) return true
        return SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.VERTEX).preberi() != null
    }

    fun imaKljucOpenAi(context: Context): Boolean =
        !SkupniKljuci.shrambaZaPonudnika(context, Ponudnik.OPENAI).preberi()?.izpostavi().isNullOrBlank()

    /** Glasovna pot za ta klic: Gemini (kljuc in pot zunaj premora) -> OpenAI Realtime (kljuc in pot zunaj premora) -> null (Lina ne dvigne). */
    fun glasovnaPot(context: Context): si.safeer.lina.samostojna.live.GlasovnaPot? = si.safeer.lina.samostojna.live.izberiGlasovnoPot(
        gemini = runCatching { imaKljucGemini(context) && LokalniPrehodUpravljalnik.gemini?.imaPotLive() == true }.getOrDefault(false),
        // imaPot() bere isto shrambo OPENAI in vrne false med premorom po zavrnjeni seji
        openAi = runCatching { LokalniPrehodUpravljalnik.openai?.imaPot() == true }.getOrDefault(false),
    )

    /**
     * T2d (lastnik: »Naj zvoni«): racunalnik ima prednost; samostojno samo, ce ima Live pot zunaj premora (IzbiraPotiLive).
     * Sicer NI: Lina klica ne dvigne, telefon zvoni uporabniku. jePripravljena ostane brez premora (usmerja zvok ze dvignjenega klica).
     */
    fun potPrevzema(
        racunalnik: Boolean,
        samostojnaPripravljena: Boolean,
        potLive: Boolean,
        /** 16. 12. 2026: racunalnik je javil, da glasu nima (false) - klic bi dobil samo opravicilo; null = ni javil (kot doslej). */
        glasRacunalnika: Boolean? = null,
        /**
         * false = Lina na racunalniku klicev ne sprejema (linija zaprta, ure, nacin). Lastnik 20. 12. 2026 (nadomesti 16. 12.): »Lina more
         * sprejemati klice tudi neodvisno od racunalnika« - takrat klic dobi Lina na telefonu, ce je pripravljena, sicer zvoni uporabniku.
         */
        sprejemaRacunalnik: Boolean? = null,
    ): si.safeer.lina.protocol.PotPrevzema = when {
        racunalnik && sprejemaRacunalnik != false && glasRacunalnika != false -> si.safeer.lina.protocol.PotPrevzema.RACUNALNIK
        samostojnaPripravljena && potLive -> si.safeer.lina.protocol.PotPrevzema.SAMOSTOJNO
        else -> si.safeer.lina.protocol.PotPrevzema.NI
    }

    /** Razlog za zapis neprevzetega klica: med premorom modela NI_POTI (»samostojni nacin ni pripravljen«) ne drzi, zato [modelNedosegljiv]. */
    fun razlogNeprevzema(razlog: String?, racunalnik: Boolean, samostojnaPripravljena: Boolean, potLive: Boolean, modelNedosegljiv: String, glasRacunalnika: Boolean? = null, sprejemaRacunalnik: Boolean? = null): String? =
        // telefon je nastavljen, a model ne tece: vzrok je model (tudi ko racunalnik ne sprejema ali nima glasu)
        if (razlog == si.safeer.lina.protocol.RingTimeoutGate.NI_POTI && (!racunalnik || glasRacunalnika == false || sprejemaRacunalnik == false) && samostojnaPripravljena && !potLive) modelNedosegljiv
        // 20. 12. 2026: »Lina ne sprejema« samo, ce tudi Lina na telefonu ne more
        else if (razlog == si.safeer.lina.protocol.RingTimeoutGate.NI_POTI && racunalnik && sprejemaRacunalnik == false) si.safeer.lina.protocol.RingTimeoutGate.LINA_NE_SPREJEMA
        else if (razlog == si.safeer.lina.protocol.RingTimeoutGate.NI_POTI && racunalnik && glasRacunalnika == false) si.safeer.lina.protocol.RingTimeoutGate.NI_GLASU_RACUNALNIKA
        else razlog

    fun jePripravljena(context: Context): Boolean {
        if (!si.safeer.lina.telecom.LokalniPrehodUpravljalnik.tece()) return false
        return imaNastavljenKljuc(context)
    }
}
