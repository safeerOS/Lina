package si.safeer.lina.telecom

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.service.notification.StatusBarNotification
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoInteractions
import org.mockito.Mockito.withSettings
import org.mockito.Mockito.`when`
import si.safeer.lina.R
import si.safeer.lina.asistent.DnevnikKlicevSkupni
import si.safeer.lina.asistent.SkupniKljuci
import si.safeer.lina.protocol.RingTimeoutGate
import si.safeer.lina.protocol.ZdravjeTajnice.Pot
import si.safeer.lina.protocol.ZdravjeTajnice.Vzrok
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.IzlocitveKljucev
import si.safeer.lina.samostojna.PomnilniskaShramba
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.Shramba
import si.safeer.lina.samostojna.UsmerjanjeObrata
import si.safeer.lina.samostojna.ZapisKlica
import si.safeer.lina.samostojna.live.PreizkusRazpoznave
import si.safeer.lina.shell.Dostopi
import si.safeer.lina.shell.OdgovorGoogla
import si.safeer.lina.shell.ShellClient
import si.safeer.lina.shell.TajnicaZdravje
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Lastnik 28. 12. 2026: klica ob 15:56 in 15:58 Lina ni prevzela, ker prijava Google ni delovala; obvestilo je napotilo na seznam klicev, tam pa
 * je pisalo samo, da model ni dosegljiv. Obvestilo in zapis prideta takoj, po meritvi povesta pravi razlog, dotik odpre popravek. Stevilka je
 * izmisljena.
 */
class NeprevzetKlic2812Test {
    private val t = LazniTelefon().also { praviNizi(it.ctx) }
    private val stevilka = "+38640000002"
    private val primerek = DnevnikKlicevSkupni::class.java.getDeclaredField("primerek").apply { isAccessible = true }
    private lateinit var d: Dostopi
    private val obvestila = mock(NotificationManager::class.java)
    private lateinit var dnevnik: DnevnikKlicev
    /** Oznake obvestil, ki so zdaj v vrstici stanja; uporabnik jih lahko zavrze. */
    private val vidna = LinkedHashSet<String>()

    @Before fun pripravi() {
        d = Dostopi(t)
        t.imaKlice = true
        doAnswer { vidna += it.getArgument<String>(0); null }.`when`(obvestila).notify(anyString(), anyInt(), any())
        `when`(obvestila.activeNotifications).thenAnswer {
            vidna.map { v -> mock(StatusBarNotification::class.java).also { s -> `when`(s.tag).thenReturn(v); `when`(s.id).thenReturn(7005) } }.toTypedArray()
        }
        SkupniKljuci.aktivniPonudnikTest = Ponudnik.CLAUDE
        d.kljuc(Ponudnik.CLAUDE, d.drugi)
        `when`(obvestila.areNotificationsEnabled()).thenReturn(true)
        `when`(t.ctx.getSystemService(NotificationManager::class.java)).thenReturn(obvestila)
        nov()
    }
    @After fun pospravi() { d.close(); primerek.set(null, null); IzlocitveKljucev.pocisti() }
    private fun nov(s: Shramba = PomnilniskaShramba()) { dnevnik = DnevnikKlicev(s); primerek.set(null, dnevnik) }

    /** Besedilo obvestila in kaj odpre dotik (dejanje, vzrok popravka). */
    private data class Obvestilo(val besedilo: String, val dejanje: String, val vzrok: String?, val zeton: Boolean)

    /** Vsa obvestila za klic po vrsti: prvo pride takoj, drugo ga po meritvi dopolni. */
    private fun neprevzet(razlog: String): List<Obvestilo> {
        val cilji = ArrayList<Intent>(); val glavna = ArrayList<Notification.Builder>()
        fun klici(o: Any, ime: String) = mockingDetails(o).invocations.filter { it.method.name == ime }.map { it.arguments.toList() }
        return mockConstruction(Intent::class.java, withSettings().defaultAnswer(RETURNS_SELF)).use {
            mockConstruction(Notification.BigTextStyle::class.java, withSettings().defaultAnswer(RETURNS_SELF)).use { slogi ->
                mockConstruction(Notification.Builder::class.java, withSettings().defaultAnswer(RETURNS_SELF)) { b, _ ->
                    `when`(b.build()).thenReturn(mock(Notification::class.java)); glavna += b
                }.use {
                    mockStatic(PendingIntent::class.java).use { p ->
                        p.`when`<PendingIntent?> { PendingIntent.getActivity(any(), anyInt(), any(), anyInt()) }.thenAnswer { cilji += it.getArgument<Intent>(2); mock(PendingIntent::class.java) }
                        MissedCallNotice.neprevzet(t.ctx, "k1", stevilka, ZapisKlica("neprevzet-1-k1", 1, stevilka, trajanjeS = 0, povzetek = razlog, brezSporocilaRazlog = razlog))
                        // vsako drugo je javna razlicica za zaklenjen zaslon, brez besedila
                        glavna.filter { klici(it, "setContentText").isNotEmpty() }.mapIndexed { n, b ->
                            val besedilo = klici(b, "setContentText").single().single() as String
                            assertEquals(besedilo, klici(slogi.constructed()[n], "bigText").single().single(), "dolg razlog se bere do konca")
                            assertEquals(1, klici(b, "setContentIntent").size, "dotik odpre Lino")
                            assertEquals(listOf(listOf<Any?>(true)), klici(b, "setOnlyAlertOnce"), "dopolnitev ne piska znova")
                            val dodatki = klici(cilji[n], "putExtra").associate { it[0] to it[1] }
                            Obvestilo(besedilo, klici(cilji[n], "setAction").single().single() as String, dodatki[TajnicaZdravje.EXTRA_VZROK] as String?, si.safeer.lina.shell.AdbKeyWatch.EXTRA_ZETON in dodatki)
                        }
                    }
                }
            }
        }
    }

    /** Preverba v ozadju, ki jo sprozi [delo], tece sele po njem: vmes bi sama spremenila, kar preizkus nastavlja. */
    private fun preverbaPotem(delo: () -> Unit) {
        val nit = TajnicaZdravje.vNiti; val preverbe = ArrayList<() -> Unit>()
        TajnicaZdravje.vNiti = { preverbe += it }
        try { delo() } finally {
            TajnicaZdravje.vNiti = nit
            mockConstruction(ShellClient::class.java).use { mockConstruction(Intent::class.java, withSettings().defaultAnswer(RETURNS_SELF)).use { preverbe.forEach { it() } } }
        }
    }

    private fun besediloObvestila(razlog: String) = "$stevilka je klical. " + t.ctx.getString(si.safeer.lina.asistent.RAZLOGI_KLICA.getValue(razlog))

    /** [razlog] pride takoj; [pravi] in [vzrok] pove meritev (null = razlog ostane, dotik odpre seznam klicev). */
    private fun preveri(opis: String, razlog: String, pravi: String = razlog, vzrok: Vzrok? = null, meritev: Boolean = true) {
        nov(); vidna.clear()
        val o = neprevzet(razlog)
        val z = dnevnik.seznam().single()
        assertEquals(listOf(stevilka, pravi, pravi), listOf(z.stevilka, z.povzetek, z.brezSporocilaRazlog), "$opis: zapis")
        fun pricakovano(r: String, v: Vzrok?) = Obvestilo(besediloObvestila(r), if (v == null) ObvestiloKlicaLine.ODPRI_KLICE else TajnicaZdravje.ODPRI, v?.name, v != null)
        assertEquals(if (meritev && vzrok != null) listOf(pricakovano(razlog, null), pricakovano(pravi, vzrok)) else listOf(pricakovano(razlog, vzrok)), o, "$opis: obvestila")
        assertFalse(o.any { "%" in it.besedilo }, "$o")
    }

    @Test fun `prijava Google ne dela - zapis in obvestilo to povesta pri vsakem izbranem ponudniku`() {
        d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        for (p in Ponudnik.entries) for (razlog in listOf(RingTimeoutGate.MODEL_NEDOSEGLJIV, RingTimeoutGate.NI_POTI, RingTimeoutGate.NI_GLASU_RACUNALNIKA)) {
            SkupniKljuci.aktivniPonudnikTest = p
            preveri("$p, $razlog", razlog, RingTimeoutGate.GOOGLE_NE_DELUJE, Vzrok.PRIJAVA_GOOGLE_POTEKLA)
        }
    }

    /** Google odgovori drugace ali ga ni: vzrok ni dokazan, zato razlog ostane splosen, dotik pa vseeno odpre stanje prijave. */
    @Test fun `prijave ni mogoce preveriti - splosni razlog, dotik odpre Mozgane in kljuce`() {
        d.prijava()
        for (o in OdgovorGoogla.entries.filter { it.prijava == si.safeer.lina.protocol.ZdravjeTajnice.Google.NEZNANO }) {
            d.google = o
            preveri("$o", RingTimeoutGate.MODEL_NEDOSEGLJIV, vzrok = Vzrok.MOZGANI_NEIZMERJENI)
        }
    }

    @Test fun `vsak drug vzrok ima svoj razlog in svoj popravek`() {
        preveri("samo Claude", RingTimeoutGate.NI_POTI, RingTimeoutGate.NI_GLASU_TELEFONA, Vzrok.MOZGANI_NISO_NASTAVLJENI)
        d.kljuc(Ponudnik.GEMINI, "neznana-oblika-kljuca")
        preveri("neznan kljuc Gemini", RingTimeoutGate.NI_POTI, RingTimeoutGate.GEMINI_NE_DELUJE, Vzrok.KLJUC_GEMINI_NEPREPOZNAN)
        d.kljuc(Ponudnik.GEMINI, d.gemini)
        TajnicaZdravje.poIzidu(t.ctx, Pot.KLJUC_GEMINI, false, UsmerjanjeObrata.odtis(d.gemini)); d.pocakajMeritve()
        preveri("zavrnjen kljuc Gemini", RingTimeoutGate.MODEL_NEDOSEGLJIV, RingTimeoutGate.GEMINI_NE_DELUJE, Vzrok.KLJUC_GEMINI_NE_DELUJE)
        d.kljuc(Ponudnik.GEMINI, null); d.kljuc(Ponudnik.OPENAI, d.drugi)
        TajnicaZdravje.poIzidu(t.ctx, Pot.KLJUC_OPENAI, false, UsmerjanjeObrata.odtis(d.drugi)); d.pocakajMeritve()
        preveri("zavrnjen kljuc OpenAI", RingTimeoutGate.MODEL_NEDOSEGLJIV, RingTimeoutGate.OPENAI_NE_ODGOVARJA, Vzrok.OPENAI_NE_ODGOVARJA)
        d.prijava(); d.google = OdgovorGoogla.VELJA
        preveri("prijava spet dela", RingTimeoutGate.MODEL_NEDOSEGLJIV)
        TajnicaZdravje.poIzidu(t.ctx, Pot.VERTEX, false, d.odtisPrijave()); d.pocakajMeritve()
        preveri("Google zavraca klic, ne prijave", RingTimeoutGate.MODEL_NEDOSEGLJIV, RingTimeoutGate.GOOGLE_ZAVRACA, Vzrok.KLIC_GOOGLE_ZAVRNJEN)
    }

    @Test fun `klic, ki ga ne more prevzeti niti drug ponudnik, pove, ali ne dela kljuc ali telefon`() {
        t.klicTece = false
        d.govorTelefona()
        preverbaPotem {
            preveri("razpoznava ni preizkusena", RingTimeoutGate.NI_POTI, RingTimeoutGate.GOVOR_NEIZMERJEN, Vzrok.GOVOR_NEIZMERJEN)
            d.govorTelefona(PreizkusRazpoznave.Izid.NE_SLISI); assertTrue(BesedilnaPot.preizkusi(t.ctx))
            preveri("razpoznava ne dela", RingTimeoutGate.MODEL_NEDOSEGLJIV, RingTimeoutGate.GOVOR_NE_DELUJE, Vzrok.GOVOR_TELEFONA_NE_DELA)
            d.govorTelefona(); assertTrue(BesedilnaPot.preizkusi(t.ctx))
            IzlocitveKljucev.izloci(Ponudnik.CLAUDE.id, UsmerjanjeObrata.odtis(d.drugi), 401)
            preveri("ponudnik je kljuc zavrnil", RingTimeoutGate.MODEL_NEDOSEGLJIV, RingTimeoutGate.PONUDNIKI_NE_ODGOVARJAJO, Vzrok.PONUDNIKI_NE_ODGOVARJAJO)
            d.prijava(); d.google = OdgovorGoogla.PREKLICANA
            preveri("prvi vzrok je prijava Google", RingTimeoutGate.MODEL_NEDOSEGLJIV, RingTimeoutGate.GOOGLE_NE_DELUJE, Vzrok.PRIJAVA_GOOGLE_POTEKLA)
        }
    }

    @Test fun `kadar vzrok ni glas, Google ni vprasan`() {
        d.prijava(); d.obZahtevi = { error("ni potrebno") }
        preveri("pomocnik", RingTimeoutGate.NI_POMOCNIKA, vzrok = Vzrok.ZVOK_KLICA_NE_TECE, meritev = false)
        for (r in listOf(RingTimeoutGate.LINA_NE_SPREJEMA, RingTimeoutGate.DRUGA_APLIKACIJA, RingTimeoutGate.PO_KLICU_V_SILI)) preveri(r, r)
    }

    /** Uporabnik obvestilo zavrze, preden Google odgovori (do 20 s): dopolnitev ga ne sme vrniti, zapis pa pravi razlog vseeno dobi. */
    @Test fun `zavrzeno obvestilo se po meritvi ne vrne`() {
        d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        d.obZahtevi = { vidna.clear() }
        assertEquals(listOf(besediloObvestila(RingTimeoutGate.MODEL_NEDOSEGLJIV)), neprevzet(RingTimeoutGate.MODEL_NEDOSEGLJIV).map { it.besedilo })
        assertEquals(RingTimeoutGate.GOOGLE_NE_DELUJE, dnevnik.seznam().single().brezSporocilaRazlog)
    }

    /** Uporabnik klic izbrise, preden Google odgovori: dopolnitev ga ne vrne ne na seznam ne racunalniku. */
    @Test fun `klic, izbrisan med meritvijo, se ne vrne`() {
        d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        d.obZahtevi = { dnevnik.izbrisi("neprevzet-1-k1", potrditevUporabnika = true) }
        neprevzet(RingTimeoutGate.MODEL_NEDOSEGLJIV)
        assertEquals(emptyList(), dnevnik.seznam())
        assertEquals(emptyList(), dnevnik.cakajociZaSinhronizacijo())
    }

    /** Brez dovoljenja za obvestila Lina zgresene klice steje in to pove ob odprtju: en klic je en klic. */
    @Test fun `brez dovoljenja za obvestila je klic stet enkrat`() {
        d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        `when`(obvestila.areNotificationsEnabled()).thenReturn(false)
        assertEquals(emptyList(), neprevzet(RingTimeoutGate.MODEL_NEDOSEGLJIV))
        assertEquals(1, MissedCallNotice.takeUnseen(t.ctx))
        assertEquals(RingTimeoutGate.GOOGLE_NE_DELUJE, dnevnik.seznam().single().brezSporocilaRazlog)
    }

    @Test fun `neprevzet klic pove vzrok tudi prvemu zaslonu`() {
        d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        preverbaPotem { neprevzet(RingTimeoutGate.MODEL_NEDOSEGLJIV) }
        assertEquals(Vzrok.PRIJAVA_GOOGLE_POTEKLA, TajnicaZdravje.prvaNapaka(t.ctx))
    }

    /** Klic, ki ga ni bilo mogoce zapisati na seznam, pove samo obvestilo; klic brez glasu ga ze ima, zato se le izmeri, kaj ne dela. */
    @Test fun `neshranjen zapis pove obvestilo, klic brez glasu sprozi meritev`() {
        d.prijava()
        var meritev = 0
        d.obZahtevi = { meritev++ }
        LokalniPrehodUpravljalnik.obNapaki(t.ctx, "Model se ni odzval v 5 s"); d.pocakajMeritve()
        assertEquals(1, meritev)
        verifyNoInteractions(obvestila)
        mockConstruction(Intent::class.java, withSettings().defaultAnswer(RETURNS_SELF)).use {
            mockConstruction(Notification.BigTextStyle::class.java, withSettings().defaultAnswer(RETURNS_SELF)).use {
                mockConstruction(Notification.Builder::class.java, withSettings().defaultAnswer(RETURNS_SELF)) { b, _ -> `when`(b.build()).thenReturn(mock(Notification::class.java)) }.use { graditelji ->
                    LokalniPrehodUpravljalnik.obNapaki(t.ctx, si.safeer.lina.samostojna.live.ZAPIS_NI_SHRANJEN)
                    verify(graditelji.constructed().single()).setContentText(t.ctx.getString(R.string.call_record_not_saved))
                }
            }
        }
        verify(obvestila).notify(anyInt(), any())
        assertEquals(1, meritev)
    }

    @Test fun `zapis, ki prvic ne uspe, se ponovi - klic ne izgine s seznama`() {
        var pisanj = 0
        nov(object : Shramba {
            private var vsebina: String? = null
            override fun preberi() = vsebina
            override fun shrani(vsebina: String) { if (pisanj++ == 0) throw java.io.IOException("poln disk"); this.vsebina = vsebina }
        })
        neprevzet(RingTimeoutGate.NI_POMOCNIKA)
        assertEquals(1, dnevnik.seznam().size)
    }

    /** Meritev lahko traja do 20 s ali pa se aplikacija vmes zapre: klic mora biti na seznamu ze prej. */
    @Test fun `klic je na seznamu in v obvestilu ze pred meritvijo, tudi brez shrambe pa pride obvestilo`() {
        d.prijava(); d.google = OdgovorGoogla.PREKLICANA
        var prej: List<String>? = null; var pokazano = false
        d.obZahtevi = { if (prej == null) { prej = dnevnik.seznam().map { it.brezSporocilaRazlog }; pokazano = "k1" in vidna } }
        neprevzet(RingTimeoutGate.MODEL_NEDOSEGLJIV)
        assertEquals(listOf(RingTimeoutGate.MODEL_NEDOSEGLJIV), prej)
        assertTrue(pokazano, "obvestilo na odgovor Googla ne caka")
        nov(object : Shramba { override fun preberi(): String? = null; override fun shrani(vsebina: String) = throw java.io.IOException("poln disk") })
        assertTrue("prijava Google ne deluje" in neprevzet(RingTimeoutGate.MODEL_NEDOSEGLJIV).last().besedilo)
    }
}
