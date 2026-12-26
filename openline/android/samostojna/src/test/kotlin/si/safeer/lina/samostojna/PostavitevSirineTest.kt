package si.safeer.lina.samostojna

import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private const val ANDROID = "http://schemas.android.com/apk/res/android"

/** Tablica in lezec telefon (lastnik 26. 12. 2026: »prilagojen za uporabo na tablici«). */
class PostavitevSirineTest {
    private fun datoteka(pot: String) = listOf("../app/src/main/$pot", "app/src/main/$pot").map(::File).first { it.isFile }
    private val zaslon = datoteka("kotlin/si/safeer/lina/DialerActivity.kt").readText()

    @Test fun `telefon pokonci ostane, kot je bil`() {
        for (sirina in listOf(320, 360, 411, 480, 599)) {
            val p = PostavitevSirine.izracunaj(sirina, 800)
            assertEquals(PostavitevSirine.Postavitev(stranskiMeni = false, dvaStolpca = false, nizko = false, sirinaVsebine = sirina), p)
            assertEquals(20, p.odmik(PostavitevSirine.BRANJE, 20), "$sirina")
            assertEquals((sirina * 0.8f).toInt(), p.sirinaMehurcka(), "$sirina")
        }
    }

    @Test fun `tablica pokonci ima stranski meni in en stolpec, lezece dva`() {
        val pokonci = PostavitevSirine.izracunaj(800, 1280)
        assertEquals(true to false, pokonci.stranskiMeni to pokonci.dvaStolpca)
        val lezece = PostavitevSirine.izracunaj(1280, 800)
        assertEquals(true to true, lezece.stranskiMeni to lezece.dvaStolpca)
    }

    @Test fun `lezec telefon je nizek, zato Domov v dveh stolpcih namesto odrezanega dna`() {
        assertTrue(PostavitevSirine.izracunaj(800, 360).dvaStolpca)
        assertTrue(PostavitevSirine.izracunaj(640, 360).dvaStolpca)
    }

    @Test fun `vsebina ni nikoli sirsa od meje in je na sredini`() {
        for (sirina in 600..2000 step 7) for (meja in listOf(PostavitevSirine.BRANJE, PostavitevSirine.DOMOV)) {
            val p = PostavitevSirine.izracunaj(sirina, 800)
            val odmik = p.odmik(meja, 20)
            assertTrue(odmik >= 20 && p.sirinaVsebine - 2 * odmik <= meja + 1, "$sirina $meja $odmik")
            assertTrue(p.sirinaMehurcka() <= meja, "mehurcek $sirina")
        }
    }

    @Test fun `zadnjih klicev je 3 do 5, v dveh stolpcih po prosti visini vsaj 1`() {
        assertEquals(3, vrsticZadnjihKlicev(800, 1f))
        assertEquals(5, vrsticZadnjihKlicev(800, 1f, dvaStolpca = true))
        assertEquals(2, vrsticZadnjihKlicev(360, 1f, dvaStolpca = true))
        assertEquals(1, vrsticZadnjihKlicev(360, 1.5f, dvaStolpca = true))
    }

    /** Okno se ob zasuku ne ustvari znova (configChanges), zato ena sama pot ob zagonu in ob spremembi; navigacija ni v vsebini. */
    @Test fun `postavitev se uporabi ob zagonu in ob spremembi sirine`() {
        assertTrue("        prilagodiSirini(resources.configuration)\n" in zaslon.substringAfter("private fun bindViews()").substringBefore("private fun bindViewsNaprej"))
        assertTrue("        prilagodiSirini(newConfig)\n" in zaslon.substringAfter("override fun onConfigurationChanged").substringBefore("private fun preracunajOdmike"))
        val okno = xml("res/layout/activity_dialer.xml")
        assertEquals(listOf("@+id/vsebina", "@+id/navBar"), otroci(okno).map(::id))
        // gumb »odprta vprasanja« je tik pod zgornjo vrstico (mesto 1 v vsebini); v oknu bi na tablici vsebini vzel vso sirino
        assertEquals("@+id/topBar", id(otroci(otroci(okno).first()).first()))
        assertTrue("OdprtaVprasanjaPogled(this, findViewById(R.id.vsebina), " in zaslon)
    }

    /** Jezik ne sme zapeti sirine okna: kopija cele konfiguracije je po zasuku vracala stare mere (vsi zasloni berejo resources.configuration). */
    @Test fun `izbran jezik prekrije samo jezik`() {
        val jezik = datoteka("kotlin/si/safeer/lina/AppLocale.kt").readText()
        assertTrue("val config = Configuration()\n" in jezik)
    }

    /** Lezec telefon: odprta tipkovnica DTMF je visja od zaslona, zato se drsi samo vsebina; gumbi klica so vedno vidni. */
    @Test fun `gumbi klica niso v drsnem delu`() {
        val deli = otroci(xml("res/layout/activity_in_call.xml"))
        val drsni = deli.first()
        assertEquals("ScrollView" to "true", drsni.tagName to drsni.getAttributeNS(ANDROID, "fillViewport"))
        assertEquals("0dp" to "1", drsni.getAttributeNS(ANDROID, "layout_height") to drsni.getAttributeNS(ANDROID, "layout_weight"))
        assertEquals("@+id/keypad", id(otroci(otroci(drsni).single()).last()))
        assertEquals(listOf("callPicker", "takeBackButton", "blockButton", "ringingRow", "activeRow", "endButton").map { "@+id/$it" }, deli.drop(1).map(::id))
    }

    private fun xml(pot: String): Element = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }.newDocumentBuilder().parse(datoteka(pot)).documentElement
    private fun otroci(e: Element) = (0 until e.childNodes.length).map { e.childNodes.item(it) }.filterIsInstance<Element>()
    private fun id(e: Element): String = e.getAttributeNS(ANDROID, "id")

    /** Tablica brez telefonije: vloga za klice tam ne obstaja, zato ne sme biti rdeca napaka brez resitve. */
    @Test fun `naprava brez klicev nima napake in zavihka Klici`() {
        val zdravje = datoteka("kotlin/si/safeer/lina/shell/TajnicaZdravje.kt").readText()
        val meritev = zdravje.substringAfter("val klici = imaKlice(c)").substringBefore("val tezave =")
        for (polje in listOf("privzetaZaKlice", "dovoljenjaKlicev")) assertTrue(Regex("""$polje = !klici \|\| """).containsMatchIn(meritev), polje)
        assertTrue("zvokPotreben = klici && " in meritev)
        assertTrue("adb = if (klici) " in meritev)
        assertTrue("isRoleAvailable(RoleManager.ROLE_DIALER)" in zdravje)
        assertTrue(Regex("""!s\.klici -> .*R\.string\.device_no_calls""").containsMatchIn(zaslon))
        for (jezik in listOf("values", "values-sl", "values-de", "values-es", "values-fr", "values-it")) {
            assertTrue("name=\"device_no_calls\"" in datoteka("res/$jezik/strings.xml").readText(), jezik)
        }
    }
}
