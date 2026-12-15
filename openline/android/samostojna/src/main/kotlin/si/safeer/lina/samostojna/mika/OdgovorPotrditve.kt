package si.safeer.lina.samostojna.mika

/**
 * 0.2.44 V2: kdo sme odobriti tvegano dejanje. Gumb na obvestilu ga sprozi vsaka aplikacija z dostopom do obvestil, zato z obvestila
 * odobritev nikoli ne velja; velja samo odgovor na zaslonu Line pri odklenjeni napravi. Zavrnitev je vedno dovoljena.
 */
object OdgovorPotrditve {
    enum class Vir { OBVESTILO, ZASLON_LINE }

    fun smeOdobriti(vir: Vir, odklenjena: Boolean, @Suppress("UNUSED_PARAMETER") tveganje: Tveganje): Boolean =
        vir == Vir.ZASLON_LINE && odklenjena

    fun smeZavrniti(@Suppress("UNUSED_PARAMETER") vir: Vir): Boolean = true

    enum class Prikaz { POKAZI, PUSTI, ZAPRI }

    /** ECC 0.2.44 A4: namen z zastarelim zetonom (star gumb, dvojni dotik) ne zapre okna, ki kaze se veljavno vprasanje. */
    fun prikazNamena(zetonVeljaven: Boolean, prikazanoVeljavno: Boolean): Prikaz = when {
        zetonVeljaven -> Prikaz.POKAZI
        prikazanoVeljavno -> Prikaz.PUSTI
        else -> Prikaz.ZAPRI
    }

    private const val NAJVEC_ZNAKOV_VNOSA = 200

    /** ECC 0.2.44 A2: besedilo vnosa za potrditev (lastnik vidi, kaj se bo vpisalo); ena vrstica, dolgo skrajsano s skupnim stevilom znakov. */
    fun prikazVnosa(besedilo: String): String {
        val ena = besedilo.replace(Regex("\\s+"), " ")
        return if (ena.length <= NAJVEC_ZNAKOV_VNOSA) ena else ena.take(NAJVEC_ZNAKOV_VNOSA) + "… (${besedilo.length})"
    }
}

/** 0.2.44 Z9: razlog, zakaj zaslona ni mogoce brati (za jasno sporocilo in zgodnjo zavrnitev naloge). */
enum class RazlogZaslona {
    NI_PARJENO, KLIC, BREZ_WIFI;

    companion object {
        fun razlog(parjeno: Boolean, vKlicu: Boolean, naWifi: Boolean): RazlogZaslona? = when {
            !parjeno -> NI_PARJENO
            vKlicu -> KLIC
            !naWifi -> BREZ_WIFI
            else -> null
        }
    }
}

/** 0.2.44 Z5: po sprozitvi alarma se opomnik odstrani samo, ce je obvestilo lahko prikazano. */
object OpomnikPostopek {
    enum class Po { ODSTRANI, POSKUSI_ZNOVA }

    fun poSprozitvi(obvestilaDovoljena: Boolean): Po = if (obvestilaDovoljena) Po.ODSTRANI else Po.POSKUSI_ZNOVA
}

/** 0.2.44 S2: stanje koraka 2 »Povezava s streznikom«. Zunaj domacega omrezja (mobilni podatki) klici prek racunalnika ne delujejo, pogovor gre prek Global Linka. */
enum class KorakStrezniku(val opravljen: Boolean) {
    NEPARJENO(true), POVEZAN(true), DOMA_SAMO(true), NEDOSEGLJIV(false);

    companion object {
        fun stanje(parjeno: Boolean, povezan: Boolean, naWifi: Boolean): KorakStrezniku = when {
            !parjeno -> NEPARJENO
            povezan -> POVEZAN
            !naWifi -> DOMA_SAMO
            else -> NEDOSEGLJIV
        }
    }
}
