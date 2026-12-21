package si.safeer.lina.samostojna.mika

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.Asistent
import si.safeer.lina.samostojna.Odgovor
import si.safeer.lina.samostojna.mika.UpravljanjeAplikacijTest.LazenModel
import si.safeer.lina.samostojna.mika.UpravljanjeAplikacijTest.LazenZaslon

/** Lina 0.2.51 (predlogi 2, 4, 6, 10 iz pregleda 0250): zaprti ukazi, nov cilj med zanko, lepljiva ustavitev, vprasanje na polovici meje. */
class Naloga0251Test {

    private fun el(ref: Int, besedilo: String, paket: String) =
        ElementZaslona(ref, besedilo, "", "", "Button", paket, true, false, false, false, false, false, listOf(0, ref * 100, 1080, ref * 100 + 90), false)

    private fun zaslon(paket: String) = Zaslon(paket, listOf(el(1, "Zaslon", paket)), 1080, 2400)
    private val nastavitve = zaslon("com.android.settings")
    private val drsiModel get() = LazenModel { _, _ -> "[[dejanje: drsi dol]]" }

    // --- 6. zaprti ukazi brez modela ---

    @Test
    fun `6 - zaprti ukazi so cel stavek ali nic`() {
        assertEquals(ZaprtUkaz.DOMOV, ZaprtiUkazi.razberi("Pojdi domov."))
        assertEquals(ZaprtUkaz.DOMOV, ZaprtiUkazi.razberi("go home"))
        assertEquals(ZaprtUkaz.NAZAJ, ZaprtiUkazi.razberi("pojdi nazaj"))
        assertEquals(ZaprtUkaz.NAZAJ, ZaprtiUkazi.razberi("Go back!"))
        assertEquals(ZaprtUkaz.NEDAVNE, ZaprtiUkazi.razberi("nedavne aplikacije"))
        assertEquals(ZaprtUkaz.NEDAVNE, ZaprtiUkazi.razberi("recent apps"))
        assertEquals(ZaprtUkaz.NASTAVITVE, ZaprtiUkazi.razberi("Lina, odpri nastavitve"))
        assertEquals(ZaprtUkaz.KAMERA, ZaprtiUkazi.razberi("odpri kamero"))
        assertEquals(ZaprtUkaz.KOLEDAR, ZaprtiUkazi.razberi("open the calendar"))
        assertEquals(ZaprtUkaz.URA, ZaprtiUkazi.razberi("odpri uro"))
        assertEquals(ZaprtUkaz.KALKULATOR, ZaprtiUkazi.razberi("odpri kalkulator"))
        assertEquals(ZaprtUkaz.DOL, ZaprtiUkazi.razberi("pomakni dol"))
        assertEquals(ZaprtUkaz.GOR, ZaprtiUkazi.razberi("scroll up"))
        // samostojna beseda v klepetu pomeni kaj drugega; vec ukazov, neznane aplikacije, sporocila, placilo, geslo: model + vrata
        for (s in listOf("nazaj", "domov", "odpri nastavitve in izklopi wifi", "odpri whatsapp", "odpri sporočila", "pošlji sporočilo Ani",
            "plačaj račun", "vpiši geslo", "odpri nastavitve gesel", "pojdi domov in pokliči mamo", "")) {
            assertNull(ZaprtiUkazi.razberi(s), s)
        }
    }

    @Test
    fun `6 - zaprt ukaz se izvede brez modela`() {
        val vir = LazenZaslon(nastavitve)
        val m = drsiModel
        val p = ZankaUpravljanja(m, vir, { false }, sistemska = { true }, premor = {}).zazeni("pojdi domov", "pojdi domov")
        assertEquals(IzidUpravljanja.KONCANO, p.izid)
        assertEquals(0, p.obratiModela)
        assertEquals(0, m.poslano.size)
        assertEquals(listOf("input keyevent 3 >/dev/null 2>&1 && echo LINA-OK"), vir.ukazi)
        assertEquals(0, vir.branj, "tipka ne rabi branja zaslona (drevo ne zapusti naprave)")
    }

    @Test
    fun `6 - odpri kamero je namen sistema, ne paket iz besedila`() {
        val vir = LazenZaslon(nastavitve)
        ZankaUpravljanja(drsiModel, vir, { false }, sistemska = { true }, premor = {}).zazeni("odpri kamero", "odpri kamero")
        assertEquals(1, vir.ukazi.size)
        assertTrue(vir.ukazi[0].startsWith("am start -a android.media.action.STILL_IMAGE_CAMERA"), vir.ukazi[0])
        // pregled 0251 SREDNJE-2: izpis »Error« / »unable to resolve« ni uspeh (brez LINA-OK)
        assertTrue(vir.ukazi[0].contains("grep -qiE 'error|unable to resolve' || echo LINA-OK"), vir.ukazi[0])
    }

    @Test
    fun `6 - pomakni dol gre skozi vrata - Linin zaslon zavrne`() {
        val vir = LazenZaslon(zaslon("si.safeer.lina"))
        val p = ZankaUpravljanja(drsiModel, vir, { false }, sistemska = { true }, premor = {}).zazeni("pomakni dol", "pomakni dol")
        assertEquals(IzidUpravljanja.ZAVRNJENO, p.izid)
        assertEquals(0, vir.ukazi.size)
        val ok = LazenZaslon(nastavitve)
        assertEquals(IzidUpravljanja.KONCANO, ZankaUpravljanja(drsiModel, ok, { false }, sistemska = { true }, premor = {}).zazeni("pomakni dol", "pomakni dol").izid)
        assertTrue(ok.ukazi.single().startsWith("input swipe "))
    }

    @Test
    fun `6 - zaprt ukaz samo iz lastnikovega vnosa, ne iz naloge modela`() {
        val vir = LazenZaslon(nastavitve)
        val m = LazenModel { _, _ -> "[[dejanje: konec | ]]" }
        ZankaUpravljanja(m, vir, { false }, sistemska = { true }, premor = {}).zazeni("pojdi domov", "")
        assertEquals(1, m.poslano.size, "nezaupan obrat (prazen vnos lastnika) gre modelu")
        assertTrue(vir.ukazi.isEmpty())
    }

    @Test
    fun `6 - asistentka zaprt ukaz preda brez klica modela`() {
        val m = LazenModel { _, _ -> "V redu." }
        val o = Asistent(m, "Sistemsko", upravljanje = { true }).povej("pojdi domov")
        assertTrue(o is Odgovor.UpravljajAplikacijo, o.toString())
        assertEquals("pojdi domov", (o as Odgovor.UpravljajAplikacijo).vnosLastnika)
        assertEquals(0, m.poslano.size)
        Asistent(m, "Sistemsko", upravljanje = { false }).povej("pojdi domov")
        assertEquals(1, m.poslano.size, "izklopljeno stikalo: obicajen pogovor")
    }

    // --- 2. nov koncan ukaz zamenja preostali cilj ---

    @Test
    fun `2 - nov cilj zamenja nalogo pred naslednjim klicem modela, staro dejanje se zavrze`() {
        val vir = LazenZaslon(nastavitve)
        lateinit var zanka: ZankaUpravljanja
        val m = LazenModel { _, n ->
            when (n) {
                1 -> "[[dejanje: drsi dol]]"
                2 -> { assertTrue(zanka.zamenjajCilj("poisci svetlost", "poisci svetlost")); "[[dejanje: drsi dol]]" }
                else -> "[[dejanje: konec | ]]"
            }
        }
        zanka = ZankaUpravljanja(m, vir, { false }, sistemska = { true }, premor = {})
        val p = zanka.zazeni("poisci wifi", "poisci wifi")
        assertEquals(IzidUpravljanja.KONCANO, p.izid)
        assertEquals(1, vir.ukazi.size, "odlocitev za staro nalogo se ne izvede")
        assertTrue(m.poslano[2].contains("poisci svetlost"))
        assertFalse(m.poslano[2].contains("poisci wifi"))
    }

    @Test
    fun `2 - nov cilj znova odloci o zasebnih sporocilih`() {
        val vir = LazenZaslon(zaslon("com.whatsapp"))
        lateinit var zanka: ZankaUpravljanja
        val m = LazenModel { _, _ -> zanka.zamenjajCilj("poglej nastavitve", "poglej nastavitve"); "[[dejanje: drsi dol]]" }
        zanka = ZankaUpravljanja(m, vir, { false }, sistemska = { true }, premor = {})
        val p = zanka.zazeni("preberi WhatsApp", "preberi WhatsApp")
        assertEquals(IzidUpravljanja.ZASEBNO, p.izid)
        assertEquals(1, m.poslano.size)
    }

    @Test
    fun `2 - prazen ali nekoncan cilj se ne sprejme, zaprt ukaz med zanko se izvede brez modela`() {
        val zanka = ZankaUpravljanja(drsiModel, LazenZaslon(nastavitve), { false }, sistemska = { true }, premor = {})
        assertFalse(zanka.zamenjajCilj("  ", "  "))
        val vir = LazenZaslon(nastavitve)
        lateinit var z2: ZankaUpravljanja
        val m = LazenModel { _, _ -> z2.zamenjajCilj("pojdi domov", "pojdi domov"); "[[dejanje: drsi dol]]" }
        z2 = ZankaUpravljanja(m, vir, { false }, sistemska = { true }, premor = {})
        val p = z2.zazeni("poisci wifi", "poisci wifi")
        assertEquals(IzidUpravljanja.KONCANO, p.izid)
        assertEquals(1, p.obratiModela)
        assertEquals(listOf("input keyevent 3 >/dev/null 2>&1 && echo LINA-OK"), vir.ukazi)
    }

    @Test
    fun `2 - nov cilj med potrditvijo ali vprasanjem na polovici se ne izgubi`() {
        val vir = LazenZaslon(Zaslon("com.primer.app", listOf(el(1, "Pošlji", "com.primer.app")), 1080, 2400))
        lateinit var zanka: ZankaUpravljanja
        val m = LazenModel { _, n -> if (n == 1) "[[dejanje: tap 1]]" else "[[dejanje: konec | ]]" }
        zanka = ZankaUpravljanja(m, vir, { zanka.zamenjajCilj("poisci svetlost", "poisci svetlost"); false }, sistemska = { true }, premor = {})
        assertEquals(IzidUpravljanja.KONCANO, zanka.zazeni("poslji", "poslji").izid)
        assertEquals(0, vir.ukazi.size)
        assertTrue(m.poslano[1].contains("poisci svetlost"))

        val v2 = LazenZaslon(nastavitve)
        lateinit var z2: ZankaUpravljanja
        val m2 = LazenModel { _, n -> if (n <= 2) "[[dejanje: drsi dol]]" else "[[dejanje: konec | ]]" }
        z2 = ZankaUpravljanja(m2, v2, { false }, najvecKorakov = 4, sistemska = { true }, premor = {}, nadaljuj = { _, _ -> z2.zamenjajCilj("poisci svetlost", "poisci svetlost"); false })
        assertEquals(IzidUpravljanja.KONCANO, z2.zazeni("x", "x").izid)
        assertTrue(m2.poslano[2].contains("poisci svetlost"))
    }

    // --- 4. ustavitev ostane ---

    @Test
    fun `4 - po ustavitvi ni nadaljevanja - ne nov cilj ne zaprt ukaz`() {
        val vir = LazenZaslon(nastavitve)
        val m = drsiModel
        val zanka = ZankaUpravljanja(m, vir, { false }, sistemska = { true }, premor = {})
        zanka.ustavi()
        assertFalse(zanka.zamenjajCilj("poisci svetlost", "poisci svetlost"))
        assertEquals(IzidUpravljanja.USTAVLJENO, zanka.zazeni("pojdi domov", "pojdi domov").izid)
        assertEquals(IzidUpravljanja.USTAVLJENO, zanka.zazeni("poisci wifi", "poisci wifi").izid)
        assertTrue(vir.ukazi.isEmpty())
        assertEquals(0, m.poslano.size)
    }

    @Test
    fun `4 - ustavi med vprasanjem na polovici ostane ustavljeno tudi ob da`() {
        val vir = LazenZaslon(nastavitve)
        lateinit var zanka: ZankaUpravljanja
        zanka = ZankaUpravljanja(drsiModel, vir, { false }, najvecKorakov = 4, sistemska = { true }, premor = {}, nadaljuj = { _, _ -> zanka.ustavi(); true })
        assertEquals(IzidUpravljanja.USTAVLJENO, zanka.zazeni("x", "x").izid)
        assertEquals(2, vir.ukazi.size)
    }

    // --- 10. na polovici meje vprasaj ---

    @Test
    fun `10 - na polovici korakov se zanka ustavi in vprasa, tisina ni da`() {
        val vir = LazenZaslon(nastavitve)
        val vprasano = mutableListOf<Int>()
        val p = ZankaUpravljanja(drsiModel, vir, { false }, sistemska = { true }, premor = {}, nadaljuj = { k, _ -> vprasano += k; false }).zazeni("x", "x")
        assertEquals(listOf(12), vprasano)
        assertEquals(12, vir.ukazi.size)
        assertEquals(IzidUpravljanja.ZAVRNIL_LASTNIK, p.izid)
        // privzeto (aplikacija ne vprasa): ustavi se na polovici
        val v2 = LazenZaslon(nastavitve)
        ZankaUpravljanja(drsiModel, v2, { false }, sistemska = { true }, premor = {}).zazeni("x", "x")
        assertEquals(12, v2.ukazi.size)
    }

    @Test
    fun `10 - da nadaljuje do meje, vprasa samo enkrat`() {
        val vir = LazenZaslon(nastavitve)
        var vprasanj = 0
        val p = ZankaUpravljanja(drsiModel, vir, { false }, najvecKorakov = 10, sistemska = { true }, premor = {}, nadaljuj = { _, _ -> vprasanj++; true }).zazeni("x", "x")
        assertEquals(1, vprasanj)
        assertEquals(IzidUpravljanja.MEJA_KORAKOV, p.izid)
        assertEquals(10, vir.ukazi.size)
    }

    @Test
    fun `10 - polovica casa in potekel odgovor`() {
        var t = 0L
        val vir = LazenZaslon(nastavitve)
        val m = LazenModel { _, _ -> t += 35_000; "[[dejanje: drsi dol]]" }
        val p = ZankaUpravljanja(m, vir, { false }, najvecMs = 120_000, zdaj = { t }, sistemska = { true }, premor = {}, potekloCakanje = { true }).zazeni("x", "x")
        assertEquals(IzidUpravljanja.NI_ODGOVORA, p.izid)
        assertEquals(2, vir.ukazi.size)
    }

    // --- pregled 0251 ---

    @Test
    fun `pregled SREDNJE-1 - po koncu zanka ne sprejme cilja, cilj tik pred koncem gre v porocilo`() {
        val vir = LazenZaslon(nastavitve)
        lateinit var zanka: ZankaUpravljanja
        zanka = ZankaUpravljanja(drsiModel, vir, { false }, najvecKorakov = 1, sistemska = { true }, premor = { zanka.zamenjajCilj("nova", "nova") })
        val p = zanka.zazeni("x", "x")
        assertEquals(IzidUpravljanja.MEJA_KORAKOV, p.izid)
        assertEquals("nova" to "nova", p.novaNaloga, "sprejet cilj se ne izgubi: klicatelj zacne novo zanko")
        assertFalse(zanka.zamenjajCilj("tretja", "tretja"), "koncana zanka cilja ne sprejme")
    }

    @Test
    fun `pregled SREDNJE-3 - meja enega koraka ne vprasa pred prvim korakom`() {
        val vir = LazenZaslon(nastavitve)
        var vprasanj = 0
        val p = ZankaUpravljanja(drsiModel, vir, { false }, najvecKorakov = 1, sistemska = { true }, premor = {}, nadaljuj = { _, _ -> vprasanj++; false }).zazeni("x", "x")
        assertEquals(0, vprasanj)
        assertEquals(1, vir.ukazi.size)
        assertEquals(IzidUpravljanja.MEJA_KORAKOV, p.izid)
    }

    @Test
    fun `pregled NIZKO-3 - cakanje na lastnika se ne steje v polovico casa`() {
        var t = 0L
        val vir = LazenZaslon(Zaslon("com.primer.app", listOf(el(1, "Pošlji", "com.primer.app")), 1080, 2400))
        val m = LazenModel { _, n -> if (n == 1) "[[dejanje: tap 1]]" else "[[dejanje: konec | ]]" }
        var vprasanj = 0
        val p = ZankaUpravljanja(m, vir, { t += 70_000; true }, najvecMs = 120_000, zdaj = { t }, sistemska = { true }, premor = {},
            nadaljuj = { _, _ -> vprasanj++; false }).zazeni("x", "x")
        assertEquals(0, vprasanj)
        assertEquals(IzidUpravljanja.KONCANO, p.izid)
        assertEquals(1, vir.ukazi.size)
    }

    @Test
    fun `pregled - besedilo tretjih (nezaupano) ne sprozi zaprtega ukaza`() {
        val m = LazenModel { _, _ -> "V redu." }
        val a = Asistent(m, "Sistemsko", upravljanje = { true })
        for (s in listOf("pojdi domov", "odpri kamero")) {
            val o = a.povej(s, nezaupano = true)
            assertFalse(o is Odgovor.UpravljajAplikacijo && o.vnosLastnika.isNotEmpty(), s)
        }
        assertEquals(2, m.poslano.size, "nezaupano besedilo gre modelu, ne v zaprt ukaz")
    }

    // --- P-2.4 (0.2.63): tap brez vidne spremembe zaslona ---

    /** Zaslon, ki se zamenja sele po izvedenem ukazu ([po] = zaslon po dejanju); vsako potrditev lastnik dovoli. Vrne sporocila modelu. */
    private fun poTapu(pred: Zaslon, po: Zaslon, dejanje: String = "tap 1", uspe: Boolean = true): List<String> {
        var izvedeno = 0
        val vir = object : ZaslonVir {
            override fun preberi() = if (izvedeno > 0) po else pred
            override fun izvedi(ukaz: String): Boolean { izvedeno++; return uspe }
        }
        val m = LazenModel { _, n -> if (n == 1) "[[dejanje: $dejanje]]" else if (n == 2) "nesmisel" else "[[dejanje: konec | ]]" }
        assertEquals(IzidUpravljanja.KONCANO, ZankaUpravljanja(m, vir, { true }, premor = {}).zazeni("x", "x").izid)
        assertEquals(1, izvedeno)
        assertEquals(3, m.poslano.size)
        return m.poslano
    }

    private val brezSpremembe = "ni vidne spremembe"
    private val primer = zaslon("com.primer.app")

    @Test
    fun `P-2_4 - enak zaslon po tapu model izve enkrat`() {
        val s = poTapu(primer, primer.copy())
        assertTrue(s[1].contains("Izid zadnjega dejanja: izvedeno: tap"), s[1])
        assertTrue(s[1].contains(brezSpremembe), s[1])
        assertFalse(s[2].contains(brezSpremembe), s[2])
    }

    @Test
    fun `P-2_4 - spremenjen zaslon, stikalo, drsenje in neuspel tap so brez opozorila`() {
        val stikalo = Zaslon("com.primer.app", listOf(el(1, "Samodejno", "com.primer.app").copy(preklopljiv = true)), 1080, 2400)
        for (s in listOf(
            poTapu(primer, Zaslon("com.primer.app", listOf(el(1, "Zapri", "com.primer.app")), 1080, 2400)),
            poTapu(stikalo, stikalo),
            poTapu(primer, primer, dejanje = "drsi dol"),
            poTapu(primer, primer, uspe = false),
        )) assertFalse(s[1].contains(brezSpremembe), s[1])
    }

    @Test
    fun `P-2_4 - nov cilj po tapu nima izida stare naloge`() {
        lateinit var zanka: ZankaUpravljanja
        val m = LazenModel { _, n -> if (n == 1) "[[dejanje: tap 1]]" else "[[dejanje: konec | ]]" }
        zanka = ZankaUpravljanja(m, LazenZaslon(primer), { true }, premor = { zanka.zamenjajCilj("poisci svetlost", "poisci svetlost") })
        assertEquals(IzidUpravljanja.KONCANO, zanka.zazeni("x", "x").izid)
        assertTrue(m.poslano[1].contains("poisci svetlost"))
        assertFalse(m.poslano[1].contains(brezSpremembe), m.poslano[1])
    }
}
