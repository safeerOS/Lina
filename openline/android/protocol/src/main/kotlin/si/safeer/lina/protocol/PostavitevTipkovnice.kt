package si.safeer.lina.protocol

/**
 * Naloga 93 (A): postavitev DialerActivity izhaja SAMO iz dejanskih insetov ime + navigationBars (en vir resnice).
 * Lastnik 29. 11. 2026 (Samsung, Android 17): po skritju tipkovnice je vrstica za vnos ostala dvignjena, spodnji meni skrit.
 * Prej se je postavitev racunala le ob dostavi insetov; ce zadnja dostava (konec animacije skrivanja, izguba fokusa, vrnitev
 * okna) ni prisla, je ostalo staro stanje. Zdaj se isti izracun ponovi iz rootWindowInsets ob teh dogodkih.
 */
object PostavitevTipkovnice {
    /** Od Androida 15 (targetSdk 35, rob do roba) zaslona ne zmanjsa adjustResize; prej ga, zato tam odmik 0. */
    const val SDK_ROB_DO_ROBA = 35

    data class Postavitev(val spodnjiOdmik: Int, val navViden: Boolean)

    fun izInsetov(sdk: Int, imeVidna: Boolean, imeSpodaj: Int, navSpodaj: Int): Postavitev {
        val ime = if (sdk >= SDK_ROB_DO_ROBA && imeVidna) imeSpodaj.coerceAtLeast(0) else 0
        // Inset ime, ki ni visji od navigacijske vrstice (plavajoca ali razdeljena tipkovnica, tipkovnica med skrivanjem pri 0),
        // ni tipkovnica na dnu: meni Line ostane viden, vnos na dnu.
        val tipkovnica = if (ime > navSpodaj.coerceAtLeast(0)) ime else 0
        return Postavitev(spodnjiOdmik = tipkovnica, navViden = tipkovnica == 0)
    }
}
