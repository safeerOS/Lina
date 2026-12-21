package si.safeer.lina.samostojna

import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals

/** Sporocila z racunalnika gredo v spomin telefona enkrat, z izvirnim casom (22. 11. 2026). Podatki izmisljeni. */
class SpominUvozTest {
    private class Pomnilnik : Shramba {
        var v: String? = null
        override fun preberi() = v
        override fun shrani(vsebina: String) { v = vsebina }
    }

    @Test
    fun `nova sporocila z racunalnika enkrat, ponovljena in lastna ne`() {
        val pogovor = PogovorShramba(Pomnilnik())
        pogovor.dodaj("lastnik", "Na telefonu vpisano", java.time.Instant.parse("2026-11-20T08:00:00Z"))
        val prejeta = listOf(
            PogovorSinhron("lastnik", "Na telefonu vpisano", "2026-11-20T08:00:00Z"),
            PogovorSinhron("lastnik", "Racunalnik: rok za mizarja je petek", "2026-11-20T10:00:00Z"),
            PogovorSinhron("lina", "Zapisala sem rok.", "2026-11-20T10:00:05Z"),
        )
        val nova = pogovor.zlijInVrni(prejeta)
        assertEquals(2, nova.size)
        assertEquals(0, pogovor.zlijInVrni(prejeta).size)

        val spomin = SpominPogovorov(Files.createTempDirectory("spomin-uvoz").toFile())
        val obrati = nova.map { SpominPogovorov.Obrat(java.time.Instant.parse(it.cas).toEpochMilli(), if (it.vloga == "lina") "lina" else "uporabnik", it.besedilo) }
        assertEquals(2, spomin.zapisiUvozene(obrati))
        assertEquals(0, spomin.zapisiUvozene(obrati), "ponovna sinhronizacija ne podvoji")
        assertEquals(listOf("uporabnik", "lina"), spomin.vsi().map { it.vloga })
        assertEquals(java.time.Instant.parse("2026-11-20T10:00:00Z").toEpochMilli(), spomin.vsi()[0].cas)
        assertEquals(0, spomin.zapisiUvozene(listOf(SpominPogovorov.Obrat(1L, "uporabnik", "geslo je Skrivno123"))), "skrivnost ne gre v spomin")
    }

    @Test
    fun `oznaka podatek pride z racunalnika, ostane v shrambi in ne gre v spomin`() {
        val odg = SinhronLine.odgovor("""{"rev":1,"pogovor":[{"vloga":"lina","besedilo":"V datoteki je TAJNO.","cas":"2026-12-21T10:00:00Z","podatek":true},{"vloga":"lina","besedilo":"Zivjo.","cas":"2026-12-21T10:00:01Z"}]}""")!!
        assertEquals(listOf(true, false), odg.pogovor.map { it.podatek }, "star racunalnik brez polja = false")
        val m = Pomnilnik()
        PogovorShramba(m).zlij(odg.pogovor)
        PogovorShramba(m).dodaj("lina", "Odgovor na priponko: TAJNO2", java.time.Instant.parse("2026-12-21T10:00:02Z"), podatek = true)
        val znova = PogovorShramba(m).vsa()
        assertEquals(listOf(true, false, true), znova.map { it.podatek }, "oznaka ostane po ponovnem branju")
        assertEquals(listOf("Zasebna vsebina (ni v spominu).", "Zivjo.", "Zasebna vsebina (ni v spominu)."), znova.map { it.zaSpomin() })
        // nazaj na racunalnik gre oznaka v zahtevi
        assert(SinhronLine.zahteva(ZahtevaSinhron(0, emptyList(), znova)).contains("\"podatek\":true"))
    }

    @Test
    fun `zmoznost podatek gre v zahtevo, pravi zapis zamenja nadomestek starega telefona`() {
        assertEquals("Zasebna vsebina ostane na računalniku. Za prikaz posodobite Lino na telefonu. / Private content stays on the computer. Update Lina on the phone to see it.", NADOMESTEK_PODATKA)
        assert(SinhronLine.zahteva(ZahtevaSinhron(0, emptyList())).contains("\"zmoznosti\":[\"podatek-v1\"]"))
        val m = Pomnilnik()
        val s = PogovorShramba(m)
        s.zlij(listOf(PogovorSinhron("lina", NADOMESTEK_PODATKA, "2026-12-21T10:00:00Z"), PogovorSinhron("lina", "Zivjo.", "2026-12-21T10:00:01Z")))
        val nova = s.zlijInVrni(listOf(PogovorSinhron("lina", "V datoteki je TAJNO.", "2026-12-21T10:00:00Z", podatek = true)))
        assertEquals(listOf("Zasebna vsebina (ni v spominu)."), nova.map { it.zaSpomin() })
        assertEquals(listOf("V datoteki je TAJNO.", "Zivjo."), PogovorShramba(m).vsa().map { it.besedilo }, "nadomestek zamenjan, ne podvojen, tudi na disku")
        // nadomestek brez pravega zapisa ali drug cas ostane
        s.zlij(listOf(PogovorSinhron("lina", NADOMESTEK_PODATKA, "2026-12-21T10:00:02Z"), PogovorSinhron("lina", "Drugo.", "2026-12-21T10:00:03Z", podatek = true)))
        assertEquals(4, s.vsa().size)
    }

    /** Lazni model: zapise, kar dobi (sistemsko navodilo s priklicem spomina in zgodovino). */
    private class Model : PonudnikOdjemalec {
        val telesa = mutableListOf<String>()
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
            telesa += sistemsko + "\n" + zgodovina.joinToString("\n") { it.toString() }
            return Rezultat.Besedilo("V redu.")
        }
    }

    @Test
    fun `sporocilo z oznako podatek z racunalnika ne pride v oblacni poziv telefona prek spomina`() {
        fun poziv(podatek: Boolean): String {
            val s = PogovorShramba(Pomnilnik())
            // kot SinhronizacijaZLino: nova sporocila iz zlijInVrni gredo v spomin z zaSpomin()
            val nova = s.zlijInVrni(listOf(
                PogovorSinhron("lastnik", "Kaj pise o zlaganju majic?", "2026-12-21T10:00:00Z"),
                PogovorSinhron("lina", "O zlaganju majic: TAJNA-VRSTICA.", "2026-12-21T10:00:01Z", podatek),
            ))
            val spomin = SpominPogovorov(Files.createTempDirectory("spomin-podatek").toFile())
            spomin.zapisiUvozene(nova.map { SpominPogovorov.Obrat(java.time.Instant.parse(it.cas).toEpochMilli(), if (it.vloga == "lina") "lina" else "uporabnik", it.zaSpomin()) })
            val m = Model()
            Asistent(m, "S", spomin = spomin).povej("Kako poteka zlaganje majic?")
            assert(m.telesa.isNotEmpty())
            return m.telesa.joinToString("\n")
        }
        assert(poziv(false).contains("TAJNA-VRSTICA")) { "brez oznake priklic prinese vsebino (preizkus meri pravo pot)" }
        assert(!poziv(true).contains("TAJNA-VRSTICA"))
    }
}
