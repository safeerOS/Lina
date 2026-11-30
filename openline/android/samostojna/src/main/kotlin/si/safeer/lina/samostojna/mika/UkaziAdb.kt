/*
 * Lina: upravljanje aplikacij na telefonu (NALOGA-114a). Ukazi lupine ADB (uid shell) za dejanja; napisano za Lino.
 */
package si.safeer.lina.samostojna.mika

/**
 * Sestavi ukaz lupine za dejanje. V ukaz gredo samo: paket (strog regex), cela števila (meje iz branja) in vneseno besedilo v
 * enojnih narekovajih. Vrne null, ce dejanja ni mogoce varno izvesti (element manjka, ne-ASCII besedilo).
 */
object UkaziAdb {
    /** Datoteka izpisa zaslona: v /data/local/tmp (ni berljiva drugim aplikacijam), naključno ime na branje. */
    fun branje(ime: String): String {
        require(Regex("^[a-z0-9]{8,40}$").matches(ime)) { "ime" }
        val pot = "/data/local/tmp/lina-zaslon-$ime.xml"
        // izpis uspeha uiautomatorja gre stran; datoteka se izpise in takoj izbrise (tudi ob napaki)
        return "uiautomator dump $pot >/dev/null 2>&1 && cat $pot; rm -f $pot"
    }

    /** Zapre vrstico obvestil po potrditvi (ukaz kode, ne modela). NEPREVERJENO na napravi. */
    const val ZAPRI_VRSTICO = "cmd statusbar collapse && echo LINA-OK"

    /** Okno v ospredju po sistemu (WindowManager), ne po izpisu zaslona. */
    const val OKNO_V_OSPREDJU = "dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' | head -2"

    /** Paket iz vrstice `mCurrentFocus=Window{... u0 com.primer/com.primer.Aktivnost}`; null, ce ga ni. */
    fun paketIzDumpsys(izpis: String): String? =
        Regex("mCurrentFocus=Window\\{[^}]*\\su\\d+\\s([A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*)+)/").find(izpis)?.groupValues?.get(1)

    /** `input text` sprejme samo ASCII; presledek je %s. NEPREVERJENO na napravi: šumniki (č, š, ž) zato niso dovoljeni. */
    fun jeVnosMogoc(besedilo: String): Boolean = besedilo.isNotEmpty() && besedilo.all { it.code in 0x20..0x7e } && !besedilo.contains('%')

    private fun narekovaji(s: String) = "'" + s.replace("'", "'\\''") + "'"

    fun za(d: Dejanje, z: Zaslon): String? = when (d) {
        is Dejanje.Odpri -> if (Dejanje.PAKET.matches(d.paket)) "monkey -p ${d.paket} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 && echo LINA-OK" else null
        is Dejanje.Tap -> z.element(d.ref)?.sredina?.let { (x, y) -> "input tap $x $y && echo LINA-OK" }
        is Dejanje.Vnos -> {
            val el = z.element(d.ref)
            if (el == null || !jeVnosMogoc(d.besedilo)) null
            else {
                val (x, y) = el.sredina
                // najprej fokus na polje, nato besedilo (presledki kot %s)
                "input tap $x $y && input text ${narekovaji(d.besedilo.replace(" ", "%s"))} && echo LINA-OK"
            }
        }
        is Dejanje.Drsi -> {
            val w = z.sirina.coerceAtLeast(1); val h = z.visina.coerceAtLeast(1)
            val cx = w / 2; val cy = h / 2; val dx = w / 3; val dy = h / 4
            // DOL = pokaži, kar je nižje na strani (prst od spodaj navzgor), GOR obratno
            val (x1, y1, x2, y2) = when (d.smer) {
                Smer.DOL -> listOf(cx, cy + dy, cx, cy - dy)
                Smer.GOR -> listOf(cx, cy - dy, cx, cy + dy)
                Smer.LEVO -> listOf(cx + dx, cy, cx - dx, cy)
                Smer.DESNO -> listOf(cx - dx, cy, cx + dx, cy)
            }
            "input swipe $x1 $y1 $x2 $y2 300 && echo LINA-OK"
        }
        Dejanje.Nazaj -> "input keyevent 4 && echo LINA-OK"
        is Dejanje.Konec -> null
    }
}
