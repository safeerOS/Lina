package si.safeer.lina.podpis

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CakanjeOdgovoraTest {
    @Test
    fun `star uspesen odgovor ne pobrise novejsega vprasanja`() {
        val c = CakanjeOdgovora()
        c.vprasanje()
        val ob = c.posnetek() // odgovor oddan
        c.vprasanje() // med oddajo pride novo vprasanje
        c.odgovorjeno(ob)
        assertTrue(c.caka)
    }

    @Test
    fun `uspesen odgovor brez novega vprasanja pobrise cakanje`() {
        val c = CakanjeOdgovora()
        c.vprasanje()
        val ob = c.posnetek()
        c.odgovorjeno(ob)
        assertFalse(c.caka)
    }

    @Test
    fun `izrek ob cakajocem vprasanju ostane nejasen, tudi ce je vprasanje med odlogom odgovorjeno`() {
        val c = CakanjeOdgovora()
        c.vprasanje()
        val obIzreku = c.posnetek()
        c.odgovorjeno(c.posnetek()) // lastnik se dotakne izbire med 3 s odlogom
        assertFalse(c.caka)
        assertTrue(c.cakaloOd(obIzreku))
    }

    @Test
    fun `sprememba med odlogom je nejasna, mirno usmerjanje ni`() {
        val c = CakanjeOdgovora()
        val obIzreku = c.posnetek()
        assertFalse(c.cakaloOd(obIzreku))
        c.vprasanje(); c.ponastavi()
        assertTrue(c.cakaloOd(obIzreku))
    }

    @Test
    fun `vmesno porocilo med odlogom ne naredi mirnega usmerjanja nejasnega, izrek ob vprasanju pa ostane nejasen`() {
        val c = CakanjeOdgovora()
        val mirno = c.posnetek()
        c.odgovorPrejet()
        assertFalse(c.cakaloOd(mirno))
        c.vprasanje()
        val obVprasanju = c.posnetek()
        c.odgovorPrejet()
        assertFalse(c.caka)
        assertTrue(c.cakaloOd(obVprasanju))
    }

    @Test
    fun `izrek ob cakajocem vprasanju brez najdene naloge je odgovor, ne nova naloga`() {
        val c = CakanjeOdgovora()
        assertFalse(CakanjeOdgovora.odgovorBrezNaloge(c.posnetek(), c.caka)) // mirno: sme kot nova naloga
        c.vprasanje()
        val obVprasanju = c.posnetek()
        assertTrue(CakanjeOdgovora.odgovorBrezNaloge(obVprasanju, c.caka))
        c.ponastavi() // naloga se je vmes koncala: izrek ob vprasanju ostane odgovor
        assertTrue(CakanjeOdgovora.odgovorBrezNaloge(obVprasanju, c.caka))
        assertTrue(CakanjeOdgovora.odgovorBrezNaloge(0, true)) // caka zdaj
    }
}
