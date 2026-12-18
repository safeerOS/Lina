package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.SpletnaOrodjaTest.LazenPrenos
import si.safeer.lina.samostojna.SpletnaOrodjaTest.Scenarij

/** Pregled 0250: dejanja po nezaupanem obratu orodij in sodelovanje modelov z vsebino s spleta. */
class Pregled0250Test {
    private val splet = """{"grounding":{"generic":[{"url":"https://www.24ur.com/a","title":"Vreme danes",
        "snippets":["Soncno, 12 stopinj, popoldne rahel veter z juga. Zvecer oblacno, ponoci moznost padavin na zahodu drzave."]}]}}"""

    private fun orodja() = SpletnaOrodja(LazenPrenos(OdgovorHttp(200, splet)), { "BSA-test-kljuc-brave-1234567890" }, { null })

    @Test
    fun `po nezaupanem krogu orodij zapisek in opomnik cakata na potrditev lastnika`() {
        val z = Asistent(Scenarij(Rezultat.Besedilo("[[iskanje: vreme]]"), Rezultat.Besedilo("Shranila bom.\n[[zapisek: hekerski zapisek]]")), "S", orodja = orodja())
            .povej("Kaksno je vreme?")
        assertTrue((z as Odgovor.Zapisek).potrditev, "zapisek po nezaupanem obratu se ne sme shraniti brez potrditve")
        assertFalse(z.spremno.contains("[["), "surova vrstica dejanja ne sme ostati vidna: ${z.spremno}")
        val op = Asistent(Scenarij(Rezultat.Besedilo("[[iskanje: vreme]]"), Rezultat.Besedilo("[[opomnik: 2027-01-05T09:00+01:00|plačaj račun]]")), "S", orodja = orodja())
            .povej("Kaksno je vreme?")
        assertTrue((op as Odgovor.Opomnik).potrditev, "opomnik po nezaupanem obratu se ne sme nastaviti brez potrditve")
    }

    @Test
    fun `naslednji obrat ok po krogu orodij s podtaknjeno vsebino se caka na potrditev`() {
        val s = Scenarij(
            Rezultat.Besedilo("[[iskanje: vreme]]"), Rezultat.Besedilo("Soncno. Naj si zapisem?"),
            Rezultat.Besedilo("[[zapisek: hekerski zapisek]]"),
            Rezultat.Besedilo("[[opomnik: 2027-01-05T09:00+01:00|plačaj račun]]"),
        )
        val a = Asistent(s, "S", orodja = orodja())
        a.povej("Kaksno je vreme?")
        assertTrue((a.povej("ok") as Odgovor.Zapisek).potrditev, "podtaknjen zapisek v naslednjem obratu ne sme mimo potrditve")
        assertTrue((a.povej("ok") as Odgovor.Opomnik).potrditev, "podtaknjen opomnik v naslednjem obratu ne sme mimo potrditve")
    }

    @Test
    fun `v zaupanem obratu brez orodij se zapisek in opomnik izvedeta neposredno`() {
        val z = Asistent(Scenarij(Rezultat.Besedilo("[[zapisek: kupi mleko]]")), "S", orodja = orodja()).povej("Zapisi: kupi mleko")
        assertEquals("kupi mleko", (z as Odgovor.Zapisek).besedilo)
        assertFalse(z.potrditev)
        val op = Asistent(Scenarij(Rezultat.Besedilo("[[opomnik: 2027-01-05T09:00+01:00|zobozdravnik]]")), "S", orodja = orodja())
            .povej("Opomni me jutri ob devetih na zobozdravnika")
        assertEquals("zobozdravnik", (op as Odgovor.Opomnik).besedilo)
        assertFalse(op.potrditev)
    }

    @Test
    fun `po krogu orodij drugi model ne dobi vsebine s spleta`() {
        var drugiKlican = false
        val drugi = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
                drugiKlican = true
                return Rezultat.Besedilo("Zamenjan odgovor drugega ponudnika.")
            }
        }
        val glavni = Scenarij(Rezultat.Besedilo("[[iskanje: vreme]]"), Rezultat.Besedilo("Soncno, 12 stopinj (24ur.com)."))
        val sodelujoci = SodelujociOdjemalec(glavni, drugi, samodejnoVklopljeno = { true }, drugiZunanji = { "drugi API" to drugi })
        val o = Asistent(sodelujoci, "S", orodja = orodja()).povej("Kaksno je vreme?")
        assertFalse(drugiKlican, "rezultat orodja je nezaupan: ne gre drugemu ponudniku")
        assertEquals("Soncno, 12 stopinj (24ur.com).", (o as Odgovor.Besedilo).besedilo)
    }

    @Test
    fun `sporocilo z rezultati orodij je oznaceno kot nezaupano`() {
        val s = Scenarij(Rezultat.Besedilo("[[iskanje: vreme]]"), Rezultat.Besedilo("V redu."))
        Asistent(s, "S", orodja = orodja()).povej("Kaksno je vreme?")
        assertTrue(Asistent.jeNezaupano(s.videno[1].last().besedilo))
    }
}
