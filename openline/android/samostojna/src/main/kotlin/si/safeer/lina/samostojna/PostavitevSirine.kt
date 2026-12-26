package si.safeer.lina.samostojna

/**
 * Postavitev za tablico in lezec telefon (lastnik 26. 12. 2026: vmesnik »mora biti prilagojen za uporabo na tablici«). Mere so v dp.
 * Racuna se iz trenutne sirine okna in ne iz virov (layout-w600dp): Activity se ob zasuku ne ustvari znova, zato bi viri ostali stari.
 */
object PostavitevSirine {
    /** Od te sirine (Androidov razred »srednje«) je navigacija ob strani, kot na racunalniku. */
    private const val STRANSKI_MENI_OD = 600
    const val SIRINA_MENIJA = 88
    /** Najsirsa vsebina za branje: pogovor, seznami, nastavitve. */
    const val BRANJE = 720
    /** Domov in nastavitve v dveh stolpcih. */
    const val DOMOV = 1040
    const val TIPKE = 360
    const val KLIC = 480

    /** Odmik levo in desno: vsebina najvec [najvec] siroka in na sredini, na ozkem zaslonu [osnovni]. */
    fun odmik(sirina: Int, najvec: Int, osnovni: Int): Int = maxOf(osnovni, (sirina - najvec + 1) / 2)

    /** [nizko]: lezec telefon, kjer ni visine za pozdrav in polne razmike. */
    data class Postavitev(val stranskiMeni: Boolean, val dvaStolpca: Boolean, val nizko: Boolean, val sirinaVsebine: Int) {
        fun odmik(najvec: Int, osnovni: Int): Int = PostavitevSirine.odmik(sirinaVsebine, najvec, osnovni)

        fun sirinaMehurcka(): Int = (minOf(sirinaVsebine, BRANJE) * 0.8f).toInt()
    }

    fun izracunaj(sirinaDp: Int, visinaDp: Int): Postavitev {
        val meni = sirinaDp >= STRANSKI_MENI_OD
        val vsebina = if (meni) sirinaDp - SIRINA_MENIJA else sirinaDp
        val nizko = visinaDp < 480
        // nizek zaslon (lezec telefon): Domov ne drsi, zato bi se v enem stolpcu dno odrezalo
        return Postavitev(meni, dvaStolpca = vsebina >= 840 || (meni && nizko), nizko = nizko, sirinaVsebine = vsebina)
    }
}
