package si.safeer.lina.podpis

/**
 * Edina vrata do kljuca naprave (pregled 17, A2). Sprejme samo polja, niz sestavi sam (NiziLine) - zato kljuc podpise samo
 * nize s predpono safeer-lina-..., nikoli vnosa v krog (safeer-krog-clan-v1), umika ali drugih bajtov. Funkcija, ki podpise
 * bajte, je zasebna v NapravaKljuc in pride sem kot [podpisi]; javne metode tega razreda ne sprejmejo ByteArray.
 */
/** Podpisan zahtevek za seznanitev: id in javni kljuc naprave ter podpis niza seznanitve. */
data class PodpisSeznanitve(val id: String, val kljuc: String, val podpis: String)

class Podpisnik(
    private val podpisi: (ByteArray) -> String,
    private val idNaprave: () -> String,
    private val javniKljuc: () -> String = { "" },
    /**
     * Opozorilo ob prvem zagonu (24. 11. 2026): brez »Razumem« (trenutna razlicica) se naloge, nadaljevanja in gradnje NE podpisejo.
     * Branje stanja, dogodkov, ustavitev in odobritev ostanejo (lastnik mora videti in ustaviti). Izjema = zaprto.
     */
    private val smeDelati: () -> Boolean = { true },
) {
    private fun sme(): Boolean = runCatching { smeDelati() }.getOrDefault(false)

    fun podpisiSeznanitev(koda: String, ime: String, cas: Long, enkratni: String): PodpisSeznanitve? {
        val id = idNaprave(); val kljuc = javniKljuc()
        val niz = NiziLine.nizSeznanitve(koda, id, kljuc, ime, cas, enkratni) ?: return null
        return PodpisSeznanitve(id, kljuc, podpisi(niz.toByteArray(Charsets.UTF_8)))
    }

    fun podpisiStanje(cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizStanja(idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiDogodke(id: String, cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizDogodkov(id, idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiKlice(koda: String, cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizKlici(koda, idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    /** Sinhronizacija: podpis pokriva SHA-256 niza [vsebina], ki ga telefon poslje v telesu. */
    fun podpisiSinhron(vsebina: String, cas: Long, enkratni: String): String? {
        if (!NiziLine.praviUnicode(vsebina)) return null
        val niz = NiziLine.nizSinhron(idNaprave(), cas, enkratni, NiziLine.zgostitevSinhron(vsebina)) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    /** Priponka (PDF/TXT/MD) na racunalnik: podpis pokriva [zgostitev] bajtov in [ime]. */
    fun podpisiDatoteko(zgostitev: String, ime: String, cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizDatoteke(idNaprave(), cas, enkratni, zgostitev, ime) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    /** NALOGA-35: izmenjava kljucev za mozgane; kot sinhronizacija (brez »Razumem«: samo uskladitev, nic se ne zazene). */
    fun podpisiKljuce(vsebina: String, cas: Long, enkratni: String): String? {
        if (!NiziLine.praviUnicode(vsebina)) return null
        val niz = NiziLine.nizKljucev(idNaprave(), cas, enkratni, NiziLine.zgostitevSinhron(vsebina)) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiStanjeDodatkov(cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizStanjaDodatkov(idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiDodatek(dodatek: String, vklop: Boolean, cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizDodatka(idNaprave(), dodatek, vklop, cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiNalogo(id: String, vnos: String, cas: Long, enkratni: String): PodpisanaNaloga? =
        if (!sme()) null else NalogaLine.podpisi(id, idNaprave(), vnos, cas, enkratni, podpisi)

    fun podpisiNadaljevanje(id: String, vnos: String, cas: Long, enkratni: String, vir: String? = null): PodpisanaNaloga? =
        if (!sme()) null else NalogaLine.podpisiNadaljevanje(id, idNaprave(), vnos, cas, enkratni, vir, podpisi)

    fun podpisiOdobritev(
        zahtevaId: String, dovoli: Boolean, cas: Long, enkratni: String, chatId: String, orodje: String, predogled: String, opis: String,
    ): String? {
        val niz = NiziLine.nizOdobritve(zahtevaId, dovoli, idNaprave(), cas, enkratni, chatId, NiziLine.zgostitevPrikaza(orodje, predogled, opis))
            ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiUstavitev(id: String, cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizUstavitve(id, idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiStanjeGradenj(cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizStanjaGradenj(idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiPredlogGradnje(tok: String, veja: String, cas: Long, enkratni: String): String? {
        if (!sme()) return null
        val niz = NiziLine.nizPredlogaGradnje(idNaprave(), tok, veja, cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiPotrditevGradnje(id: String, zgostitev: String, cas: Long, enkratni: String): String? {
        if (!sme()) return null
        val niz = NiziLine.nizPotrditveGradnje(idNaprave(), id, zgostitev, cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    /** Agenti in naloge (24. 11. 2026): branje in preklic brez »Razumem« (kot ustavitev), dodelitev samo po njem. */
    fun podpisiStanjeAgentNalog(cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizStanjaAgentNalog(idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiDodelitevAgentNaloge(zgostitev: String, cas: Long, enkratni: String): String? {
        if (!sme()) return null
        val niz = NiziLine.nizDodelitveAgentNaloge(idNaprave(), zgostitev, cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiPreklicAgentNaloge(id: String, cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizPreklicaAgentNaloge(idNaprave(), id, cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    /** Ustavitev ne potrebuje »Razumem«: nicesar ne zazene. */
    fun podpisiUstaviVse(cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizUstaviVse(idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiStanjeVprasanj(cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizStanjaVprasanj(idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    /** L1b: slika okna je branje kot stanje vprasanj. */
    fun podpisiSlikoVprasanja(id: String, cas: Long, enkratni: String): String? {
        val niz = NiziLine.nizSlikeVprasanja(idNaprave(), id, cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    /** Vprasanje naloge na racunalniku: »dovoli« nekaj izvede, zato samo po »Razumem«; zavrnitev vedno. */
    fun podpisiOdgovorVprasanja(id: String, dovoli: Boolean, zgostitev: String, cas: Long, enkratni: String): String? {
        if (dovoli && !sme()) return null
        val niz = NiziLine.nizOdgovoraVprasanja(idNaprave(), id, dovoli, zgostitev, cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }

    fun podpisiApkGradnje(cas: Long, enkratni: String): String? {
        if (!sme()) return null
        val niz = NiziLine.nizApkGradnje(idNaprave(), cas, enkratni) ?: return null
        return podpisi(niz.toByteArray(Charsets.UTF_8))
    }
}
