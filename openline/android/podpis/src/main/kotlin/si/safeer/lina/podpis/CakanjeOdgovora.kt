package si.safeer.lina.podpis

/**
 * Ali racunalnik caka na lastnikov odgovor (pregled 20. 12. 2026, nizke najdbe krogov 3-5).
 * Vsaka sprememba (novo vprasanje, odgovor, nova naloga) poveca stevec; [posnetek] ga zapomni skupaj s stanjem.
 * - star uspesen odgovor ne pobrise novejsega vprasanja ([odgovorjeno]);
 * - izrek, pri katerem je racunalnik cakal ob izreku ALI se je stanje med odlogom spremenilo, je nejasen ([cakaloOd]).
 */
class CakanjeOdgovora {
    var caka = false; private set
    private var stevec = 0

    /** Stanje ob trenutku (izrek, oddaja): stevec in ali je cakal. */
    fun posnetek(): Int = (stevec shl 1) or (if (caka) 1 else 0)

    fun vprasanje() { caka = true; stevec++ }

    fun ponastavi() { caka = false; stevec++ }

    /** Racunalnik je odgovor prejel ali porocal vmes (vmesno porocilo): ne caka vec, stevca pa ne poveca - mirno usmerjanje ostane glas. */
    fun odgovorPrejet() { caka = false }

    /** Uspesen odgovor, oddan ob [ob]: pobrise cakanje samo, ce od takrat ni bilo nove spremembe. */
    fun odgovorjeno(ob: Int) { if (ob ushr 1 == stevec) ponastavi() }

    companion object {
        /**
         * Izrek, ki ga telefon ni mogel poslati v nalogo (naloge za odgovor ne najde): ce je racunalnik cakal odgovor ob izreku
         * ([ob]) ali caka zdaj, je izrek odgovor - ostane v polju, nikoli kot nova naloga (pregled 20. 12. 2026, nizka najdba).
         */
        fun odgovorBrezNaloge(ob: Int, cakaZdaj: Boolean): Boolean = (ob and 1) == 1 || cakaZdaj
    }

    /** true, ce je racunalnik cakal ob [ob], caka zdaj ali se je stanje vmes spremenilo (fail-closed). */
    fun cakaloOd(ob: Int): Boolean = (ob and 1) == 1 || caka || ob ushr 1 != stevec
}
