package si.safeer.lina.podpis

/**
 * Ze dodan telefon, ki poti klicev nima, jo prevzame pozneje. Najvec en odgovorjen poskus na zagon; kadar racunalnik ni
 * dosegljiv (zunaj doma gre ta pot samo po domacem omrezju), poskus ne velja za porabljenega. Ne takoj po seznanitvi, ki je
 * vabilo ze prinesla, sicer bi uporabnik dvakrat potrjeval.
 */
class KliciPozneje {
    @Volatile private var porabljeno = false
    fun smeVprasati(stanjeUspelo: Boolean, zetonKlicev: String): Boolean = stanjeUspelo && zetonKlicev.isEmpty() && !porabljeno
    fun obOdgovoru(odgovor: OdgovorLine) { if (odgovor !is OdgovorLine.Nedosegljiva) porabljeno = true }
    fun vabiloZePrineseno() { porabljeno = true }
}
