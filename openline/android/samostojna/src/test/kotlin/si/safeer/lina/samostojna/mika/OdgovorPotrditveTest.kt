package si.safeer.lina.samostojna.mika

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** 0.2.44 V2: gumb »Dovoli« na obvestilu ni dovolj; odobritev tveganega dejanja velja samo z zaslona Line pri odklenjeni napravi. */
class OdgovorPotrditveTest {
    @Test
    fun `odobritev z obvestila nikoli ne velja, tudi ce je naprava odklenjena`() {
        for (t in Tveganje.values()) assertFalse(OdgovorPotrditve.smeOdobriti(OdgovorPotrditve.Vir.OBVESTILO, true, t), t.name)
    }

    @Test
    fun `odobritev z zaslona Line velja samo pri odklenjeni napravi`() {
        for (t in Tveganje.values()) {
            assertTrue(OdgovorPotrditve.smeOdobriti(OdgovorPotrditve.Vir.ZASLON_LINE, true, t), t.name)
            assertFalse(OdgovorPotrditve.smeOdobriti(OdgovorPotrditve.Vir.ZASLON_LINE, false, t), t.name)
        }
    }

    @Test
    fun `zavrnitev je dovoljena iz obeh virov in kadar je zaklenjeno`() {
        for (v in OdgovorPotrditve.Vir.values()) assertTrue(OdgovorPotrditve.smeZavrniti(v))
    }

    private fun el(napis: String) = ElementZaslona(1, napis, "", "", "Button", "com.android.settings", true, false, false, false, false, false, listOf(0, 100, 1080, 190), false)

    /** 0.2.44 Z8: model ne sme brez vprasanja ustaviti ali znova zagnati aplikacije (vkljucno z Lino). */
    @Test
    fun `prisilna ustavitev in ponovni zagon sta tvegani dejanji`() {
        for (napis in listOf("Prisilno ustavi", "Force stop", "Znova zaženi", "Restart", "Zaustavi", "Ponovni zagon", "Neu starten", "Forzar detención",
            // ECC 0.2.44 A3: napisi Androida v nemscini, francoscini in italijanscini
            "Beenden erzwingen", "Forcer l'arrêt", "Forcer l'arret", "Arresto forzato", "Force quit", "Detener",
            // pregled opomb 0.2.45: ponovni zagon v francoscini in italijanscini
            "Redémarrer", "Redemarrer", "Riavvia",
            // odprto 0.2.45: nemski »Neustart« (Samsung, sistemski meni)
            "Neustart", "Neustarten")) {
            val z = Zaslon("com.android.settings", listOf(el(napis)), 1080, 2400)
            val o = VrataDejanj.oceni(Dejanje.Tap(1), z, false, setOf("com.android.settings"))
            assertTrue(o is Odlocitev.Potrdi, "$napis: $o")
        }
    }

    /** 0.2.44 Z7: brez odgovora v roku ni »lastnik zavrnil«; izid pove, da odgovora ni bilo. */
    @Test
    fun `potekel rok potrditve je izid ni odgovora in ne zavrnitev lastnika`() {
        val z = Zaslon("com.primer.trgovina", listOf(ElementZaslona(1, "Kupi", "", "", "Button", "com.primer.trgovina", true, false, false, false, false, false, listOf(0, 100, 1080, 190), false)), 1080, 2400)
        val m = UpravljanjeAplikacijTest.LazenModel { _, _ -> "[[dejanje: tap 1]]" }
        val p = ZankaUpravljanja(m, UpravljanjeAplikacijTest.LazenZaslon(z), { false }, potekloCakanje = { true }, premor = {}).zazeni("x", "x")
        assertEquals(IzidUpravljanja.NI_ODGOVORA, p.izid)
        val p2 = ZankaUpravljanja(m, UpravljanjeAplikacijTest.LazenZaslon(z), { false }, potekloCakanje = { false }, premor = {}).zazeni("x", "x")
        assertEquals(IzidUpravljanja.ZAVRNIL_LASTNIK, p2.izid)
    }

    /** 0.2.44 Z9: pred zagonom povemo pravi razlog, ne splosnega »screen could not be read«. */
    @Test
    fun `razlog zaslona pove, zakaj branje ni mogoce`() {
        assertEquals(RazlogZaslona.NI_PARJENO, RazlogZaslona.razlog(parjeno = false, vKlicu = false, naWifi = true))
        assertEquals(RazlogZaslona.KLIC, RazlogZaslona.razlog(parjeno = true, vKlicu = true, naWifi = true))
        assertEquals(RazlogZaslona.BREZ_WIFI, RazlogZaslona.razlog(parjeno = true, vKlicu = false, naWifi = false))
        assertEquals(null, RazlogZaslona.razlog(parjeno = true, vKlicu = false, naWifi = true))
    }

    /** 0.2.44 Z5: opomnik se izbrise samo, ce je obvestilo res prikazano; sicer ostane in se poskusi znova. */
    @Test
    fun `opomnik ostane, ce obvestila niso dovoljena`() {
        assertEquals(OpomnikPostopek.Po.ODSTRANI, OpomnikPostopek.poSprozitvi(obvestilaDovoljena = true))
        assertEquals(OpomnikPostopek.Po.POSKUSI_ZNOVA, OpomnikPostopek.poSprozitvi(obvestilaDovoljena = false))
    }

    /** 0.2.44 S2: zunaj domacega omrezja korak 2 ne trdi »ni dosegljiv«, ampak da klici prek racunalnika delujejo samo doma. */
    @Test
    fun `korak strezniku zunaj doma ni napaka`() {
        assertEquals(KorakStrezniku.NEPARJENO, KorakStrezniku.stanje(parjeno = false, povezan = false, naWifi = true))
        assertEquals(KorakStrezniku.POVEZAN, KorakStrezniku.stanje(parjeno = true, povezan = true, naWifi = false))
        assertEquals(KorakStrezniku.DOMA_SAMO, KorakStrezniku.stanje(parjeno = true, povezan = false, naWifi = false))
        assertEquals(KorakStrezniku.NEDOSEGLJIV, KorakStrezniku.stanje(parjeno = true, povezan = false, naWifi = true))
        // samo doma je korak opravljen (ni zahtevan); doma brez povezave ostane odprt
        assertEquals(true, KorakStrezniku.DOMA_SAMO.opravljen)
        assertEquals(false, KorakStrezniku.NEDOSEGLJIV.opravljen)
    }

    /** ECC 0.2.44 A4: namen z zastarelim zetonom ne zapre okna, ki kaze se veljavno vprasanje. */
    @Test
    fun `zastarel zeton ne zapre veljavnega okna`() {
        assertEquals(OdgovorPotrditve.Prikaz.POKAZI, OdgovorPotrditve.prikazNamena(zetonVeljaven = true, prikazanoVeljavno = true))
        assertEquals(OdgovorPotrditve.Prikaz.POKAZI, OdgovorPotrditve.prikazNamena(zetonVeljaven = true, prikazanoVeljavno = false))
        assertEquals(OdgovorPotrditve.Prikaz.PUSTI, OdgovorPotrditve.prikazNamena(zetonVeljaven = false, prikazanoVeljavno = true))
        assertEquals(OdgovorPotrditve.Prikaz.ZAPRI, OdgovorPotrditve.prikazNamena(zetonVeljaven = false, prikazanoVeljavno = false))
    }

    /** ECC 0.2.44 A2: potrditev vnosa pokaze besedilo v eni vrstici, skrajsano z oznako in s stevilom znakov. */
    @Test
    fun `prikaz vnosa pokaze besedilo`() {
        assertEquals("ana@primer.si", OdgovorPotrditve.prikazVnosa("ana@primer.si"))
        assertEquals("a b", OdgovorPotrditve.prikazVnosa("a\nb"))
        val dolgo = OdgovorPotrditve.prikazVnosa("x".repeat(500))
        assertTrue(dolgo.startsWith("x".repeat(200)) && dolgo.endsWith("… (500)"), dolgo)
    }
}
