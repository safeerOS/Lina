package si.safeer.lina.asistent

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element
import si.safeer.lina.R
import si.safeer.lina.protocol.RingTimeoutGate
import si.safeer.lina.samostojna.RazlogBrezSporocila
import si.safeer.lina.samostojna.ZapisKlica

/** WP28 S, 24. 12. 2026: seznam klicev je v angleskem telefonu pokazal »Lina klica ni prevzela: zvočni pomočnik ...« po slovensko. */
class RazlogKlicaTest {
    private val mape = mapOf("sl" to "values-sl", "en" to "values", "de" to "values-de", "es" to "values-es", "fr" to "values-fr", "it" to "values-it")
    private val imena = R.string::class.java.fields.associate { it.getInt(null) to it.name }
    private fun nizi(jezik: String): (Int) -> String {
        val d = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File("src/main/res/${mape[jezik]}/strings.xml")).getElementsByTagName("string")
        val vsi = (0 until d.length).map { d.item(it) as Element }.associate { it.getAttribute("name") to it.textContent }
        return { id -> vsi.getValue(imena.getValue(id)) }
    }
    private fun zapis(razlog: String, povzetek: String = razlog) =
        ZapisKlica(id = "k1", casZacetka = 1, stevilka = "+447700900456", trajanjeS = 0, povzetek = povzetek, brezSporocilaRazlog = razlog)

    /** Vsi vnaprej napisani razlogi iz kode; nov razlog brez prevoda preizkus ujame. */
    private val razlogi = listOf(RingTimeoutGate::class.java, RazlogBrezSporocila::class.java).flatMap { r ->
        r.declaredFields.filter { it.type == String::class.java }.map { it.isAccessible = true; it.get(null) as String }
    }

    @Test fun `vsak razlog je v seznamu klicev v jeziku telefona`() {
        assertEquals("razlogov je devetnajst", 19, razlogi.size)
        for (jezik in mape.keys - "sl") {
            val izpisi = razlogi.map { razlogVJeziku(zapis(it), nizi(jezik)) }
            for ((razlog, z) in razlogi.zip(izpisi)) {
                assertTrue("$jezik: ostalo je po slovensko: ${z.povzetek}", z.povzetek != razlog && z.brezSporocilaRazlog == z.povzetek)
            }
            assertEquals("$jezik: vsak razlog ima svoje besedilo", razlogi.size, izpisi.map { it.povzetek }.toSet().size)
        }
    }

    @Test fun `povzetek, sporocilo in neznan razlog ostanejo`() {
        val en = nizi("en")
        assertEquals("Ana prosi za klic.", razlogVJeziku(zapis(RazlogBrezSporocila.DOBESEDNO, "Ana prosi za klic."), en).povzetek)
        for (z in listOf(zapis("", "Dostava jutri ob 9."), zapis("Razlog z racunalnika."))) assertSame(z, razlogVJeziku(z, en))
    }

    /** Dnevnik ostane slovenski (berejo ga tudi racunalnik in datoteke klicev), zato mora vsak prikaz skozi isto pot. */
    @Test fun `vsi pogledi klicev in obvestilo gredo skozi prevod`() {
        fun koda(pot: String) = File("src/main/kotlin/si/safeer/lina/$pot").readText()
        for (pot in listOf("asistent/DomovPogled.kt", "asistent/PovzetekKlicevPogled.kt", "asistent/LinaKlicPogled.kt")) {
            assertEquals(pot, 1, koda(pot).split("ContactSearch(a).zaPrikaz(").size - 1)
        }
        assertTrue(koda("ContactSearch.kt").contains("dopolniImena(zapisi.map { si.safeer.lina.asistent.razlogVJeziku(it, context::getString) })"))
        assertTrue(koda("telecom/ObvestiloKlicaLine.kt").contains("ifBlank { si.safeer.lina.asistent.razlogVJeziku(zapis, context::getString).povzetek }"))
    }
}
