/*
 * Lina 0.2.51 (pregled 0250, predlog 6): zaprti ukazi na telefonu brez modela. Napisano za Lino; pravilo »cel stavek ali nic« kot
 * src/lib/lina/lokalni-ukazi.ts na namizju.
 */
package si.safeer.lina.samostojna.mika

import java.text.Normalizer

/**
 * Zaprt ukaz: [lupina] je stalnica kode (nic iz besedila lastnika ali modela ne gre v ukaz), [drsi] = drsenje (rabi meje zaslona in gre
 * skozi [VrataDejanj]). Odpiranje gre prek namena sistema (privzeta aplikacija za kamero, koledar ...), ne prek imena paketa.
 * NEPREVERJENO na napravi: izhodna koda `am start` ob nerazresenem namenu.
 */
enum class ZaprtUkaz(val lupina: String?, val drsi: Smer? = null) {
    NAZAJ("input keyevent 4"),
    DOMOV("input keyevent 3"),
    NEDAVNE("input keyevent 187"),
    GOR(null, Smer.GOR),
    DOL(null, Smer.DOL),
    NASTAVITVE("am start -a android.settings.SETTINGS"),
    KAMERA("am start -a android.media.action.STILL_IMAGE_CAMERA"),
    KOLEDAR("am start -a android.intent.action.MAIN -c android.intent.category.APP_CALENDAR"),
    URA("am start -a android.intent.action.SHOW_ALARMS"),
    KALKULATOR("am start -a android.intent.action.MAIN -c android.intent.category.APP_CALCULATOR"),
}

/**
 * Razbiralnik lastnikovega KONCANEGA stavka: cel stavek se ujema z ukazom ali pa vrne null (gre modelu in vratom dejanj). Brez samostojnih
 * besed »nazaj«, »domov«: v klepetu pomenita kaj drugega. Neznana aplikacija, sporocila, placilo in geslo niso zaprti ukazi.
 */
object ZaprtiUkazi {
    private val FRAZE: Map<String, ZaprtUkaz> = buildMap {
        listOf("pojdi nazaj", "korak nazaj", "nazaj na prejsnji zaslon", "go back", "press back").forEach { put(it, ZaprtUkaz.NAZAJ) }
        listOf("pojdi domov", "domaci zaslon", "na domaci zaslon", "pojdi na domaci zaslon", "go home", "home screen", "go to the home screen")
            .forEach { put(it, ZaprtUkaz.DOMOV) }
        listOf("nedavne aplikacije", "pokazi nedavne aplikacije", "odpri nedavne aplikacije", "recent apps", "show recent apps", "open recent apps")
            .forEach { put(it, ZaprtUkaz.NEDAVNE) }
        for ((smer, u) in listOf("gor" to ZaprtUkaz.GOR, "dol" to ZaprtUkaz.DOL, "up" to ZaprtUkaz.GOR, "down" to ZaprtUkaz.DOL)) {
            listOf("pomakni", "pomakni se", "drsi", "scroll").forEach { put("$it $smer", u) }
        }
    }

    private val APLIKACIJE: Map<String, ZaprtUkaz> = mapOf(
        "nastavitve" to ZaprtUkaz.NASTAVITVE, "settings" to ZaprtUkaz.NASTAVITVE,
        "kamero" to ZaprtUkaz.KAMERA, "kamera" to ZaprtUkaz.KAMERA, "camera" to ZaprtUkaz.KAMERA,
        "koledar" to ZaprtUkaz.KOLEDAR, "calendar" to ZaprtUkaz.KOLEDAR,
        "uro" to ZaprtUkaz.URA, "ura" to ZaprtUkaz.URA, "budilko" to ZaprtUkaz.URA, "clock" to ZaprtUkaz.URA, "alarm" to ZaprtUkaz.URA, "alarms" to ZaprtUkaz.URA,
        "kalkulator" to ZaprtUkaz.KALKULATOR, "calculator" to ZaprtUkaz.KALKULATOR, "racunalo" to ZaprtUkaz.KALKULATOR,
    )
    private val ODPRI = Regex("^(?:odpri|open)(?: the)? (.+)$")

    fun razberi(vnos: String): ZaprtUkaz? {
        val t = Normalizer.normalize(vnos, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()
            .replace(Regex("\\s+"), " ").trim().trimEnd('.', '!', '?', '…', ' ').removePrefix("lina, ").removePrefix("lina ").trim()
        if (t.isEmpty() || t.length > 60) return null
        FRAZE[t]?.let { return it }
        return ODPRI.find(t)?.groupValues?.get(1)?.let { APLIKACIJE[it] }
    }
}
