package si.safeer.lina.podpis

/**
 * Ze dodan telefon, ki poti klicev nima, jo prevzame pozneje. Najvec en odgovorjen poskus na zagon; kadar racunalnik ni
 * dosegljiv (zunaj doma gre ta pot samo po domacem omrezju), poskus ne velja za porabljenega. Ne takoj po seznanitvi, ki je
 * vabilo ze prinesla, sicer bi uporabnik dvakrat potrjeval.
 */
class KliciPozneje {
    private val porabljeno = java.util.concurrent.atomic.AtomicBoolean(false)
    /** true samo enemu klicatelju; poskus je s tem zaseden, dokler ga obOdgovoru ne sprosti. */
    fun vzemi(stanjeUspelo: Boolean, zetonKlicev: String): Boolean =
        stanjeUspelo && zetonKlicev.isEmpty() && porabljeno.compareAndSet(false, true)
    fun obOdgovoru(odgovor: OdgovorLine) { if (odgovor is OdgovorLine.Nedosegljiva) porabljeno.set(false) }
    fun vabiloZePrineseno() { porabljeno.set(true) }
}
