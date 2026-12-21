package si.safeer.lina.podpis

import java.security.MessageDigest

/**
 * Priponka (PDF/TXT/MD/ZIP) s telefona na racunalnik (E0f b, 12. 12. 2026): zgostitev, podpis (NiziLine.nizDatoteke) in POST /datoteka
 * prek izbrane poti (LAN, neposredno, rele). Vrne ime datoteke na racunalniku ali razlog neuspeha.
 */
object PosiljanjeDatoteke {
    sealed class Izid {
        /** [pot]: cela pot na racunalniku (orodja sprejmejo samo absolutno); null pri starejsi Lini ali poti z ubeznimi znaki. */
        data class Poslano(val imeNaRacunalniku: String, val pot: String? = null) : Izid()
        data class Zavrnjeno(val razlog: String) : Izid()
        object Nedosegljiv : Izid()
    }

    const val NAJVEC_BAJTOV = 20 * 1024 * 1024
    /** Enako kot NAJVEC_BAJTOV_ZIP na racunalniku (prejete-datoteke.server.ts). */
    const val NAJVEC_BAJTOV_ZIP = 50 * 1024 * 1024

    /** Vse ali nic: naloga gre naprej samo, ce so prispele vse priponke; sicer prvi neuspeh. */
    fun prviNeuspeh(izidi: List<Izid>): Izid? = izidi.firstOrNull { it !is Izid.Poslano }

    fun poslji(
        pov: PovezavaZLino, idNaprave: String, ime: String, bajti: ByteArray,
        podpisi: (zgostitev: String, ime: String, cas: Long, enkratni: String) -> String?,
        zdaj: () -> Long = System::currentTimeMillis,
    ): Izid {
        val meja = if (ime.endsWith(".zip", ignoreCase = true)) NAJVEC_BAJTOV_ZIP else NAJVEC_BAJTOV
        if (bajti.isEmpty() || bajti.size > meja) return Izid.Zavrnjeno("velikost")
        val zgostitev = MessageDigest.getInstance("SHA-256").digest(bajti).joinToString("") { "%02x".format(it) }
        val cas = zdaj()
        val enkratni = NalogaLine.nakljucno(32)
        val podpis = podpisi(zgostitev, ime, cas, enkratni) ?: return Izid.Zavrnjeno("podpis")
        val glave = mapOf(
            "x-lina-posiljatelj" to idNaprave, "x-lina-cas" to cas.toString(), "x-lina-enkratni" to enkratni,
            "x-lina-podpis" to podpis, "x-lina-zgostitev" to zgostitev,
            "x-lina-ime" to java.net.URLEncoder.encode(ime, "UTF-8").replace("+", "%20"),
        )
        return when (val o = pov.datoteka(glave, bajti)) {
            is OdgovorLine.Ok -> Regex("\"ime\"\\s*:\\s*\"([^\"]{1,200})\"").find(o.telo)?.groupValues?.get(1)
                ?.let { Izid.Poslano(it, Regex("\"pot\"\\s*:\\s*\"(/[^\"\\\\\\p{Cntrl}]{1,240})\"").find(o.telo)?.groupValues?.get(1)) } ?: Izid.Zavrnjeno("odgovor")
            is OdgovorLine.Napaka -> Izid.Zavrnjeno(o.koda ?: "http_${o.status}")
            OdgovorLine.Nedosegljiva -> Izid.Nedosegljiv
        }
    }
}
