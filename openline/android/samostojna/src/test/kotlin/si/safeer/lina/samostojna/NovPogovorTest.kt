package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.time.ZoneId
import java.time.ZonedDateTime

/** F3: »Nov pogovor« na telefonu: pogovor se zacne znova, stari obrati ostanejo (kot povzetek), meja prezivi ponovni zagon. */
class NovPogovorTest {
    private val cona = ZoneId.of("Europe/Ljubljana")
    private fun ura(h: Int) = ZonedDateTime.of(2026, 12, 13, h, 0, 0, 0, cona)

    private class Model(vararg odgovori: String) : PonudnikOdjemalec {
        val odgovori = ArrayDeque(odgovori.toList())
        val videno = mutableListOf<Pair<List<Sporocilo>, String>>()
        override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
            videno += zgodovina.toList() to sistemsko
            return Rezultat.Besedilo(odgovori.removeFirstOrNull() ?: "OK")
        }
    }

    @Test
    fun `nov pogovor - model ne vidi starih obratov, stari pridejo kot povzetek`() {
        val disk = PomnilniskaShramba()
        val m = Model("Odgovor ena.", "Odgovor dve.")
        val a = Asistent(m, "S", seja = ZgodovinaSeje(disk), zdaj = { ura(10) })
        a.povej("Prvo vprasanje o slonu")
        a.novPogovor()
        a.povej("Drugo vprasanje")
        val (sporocila, navodilo) = m.videno.last()
        assertEquals(listOf("user" to "Drugo vprasanje"), sporocila.map { it.vloga to it.besedilo })
        assertTrue(navodilo.contains("Uporabnik: Prvo vprasanje o slonu"), navodilo)
    }

    @Test
    fun `meja prezivi ponovni zagon, nic se ne izbrise`() {
        val disk = PomnilniskaShramba()
        val seja = ZgodovinaSeje(disk)
        val a = Asistent(Model("Ena."), "S", seja = seja, zdaj = { ura(10) })
        a.povej("Staro vprasanje")
        a.novPogovor()
        // nov proces brez novih obratov: pogovor je se vedno prazen
        val m = Model("Tri.")
        val b = Asistent(m, "S", seja = ZgodovinaSeje(disk), zdaj = { ura(11) })
        b.povej("Novo vprasanje")
        assertEquals(listOf("user" to "Novo vprasanje"), m.videno.single().first.map { it.vloga to it.besedilo })
        assertEquals(listOf("Staro vprasanje", "Ena.", "Novo vprasanje", "Tri.").sorted(), ZgodovinaSeje(disk).vsi().map { it.besedilo }.sorted())
    }

    @Test
    fun `nov pogovor ne pocisti oznake nezaupane vsebine`() {
        val a = Asistent(Model("OK"), "S", seja = ZgodovinaSeje(PomnilniskaShramba()), zdaj = { ura(10) })
        a.povej("Pozdravljena")
        val prej = a.zadnjiObratPoOrodjih
        a.novPogovor()
        assertEquals(prej, a.zadnjiObratPoOrodjih)
    }

    private fun p(vloga: String, besedilo: String, cas: String) = PogovorSinhron(vloga, besedilo, cas)

    @Test
    fun `PogovorShramba - nov pogovor skrije stara sporocila in jih sinhronizacija ne vrne, nova ostanejo`() {
        val disk = PomnilniskaShramba()
        val s = PogovorShramba(disk)
        s.zlij(listOf(p("lastnik", "staro", "2026-12-13T09:00:00Z"), p("lina", "staro odgovor", "2026-12-13T09:00:05Z")))
        s.novPogovor(java.time.Instant.parse("2026-12-13T10:00:00Z"))
        assertEquals(emptyList<String>(), s.vsa().map { it.besedilo })
        // racunalnik ponovno poslje staro: ne sme nazaj
        assertEquals(0, s.zlij(listOf(p("lastnik", "staro", "2026-12-13T09:00:00Z"))))
        // starejse sporocilo, ki ga telefon se ni imel (npr. po rezu na 200): tudi ne sme v pogovor
        assertEquals(0, s.zlij(listOf(p("lastnik", "se starejse", "2026-12-12T08:00:00Z"))))
        assertEquals(emptyList<String>(), s.vsa().map { it.besedilo })
        // novo sporocilo po meji ostane
        assertEquals(1, s.zlij(listOf(p("lastnik", "novo", "2026-12-13T10:30:00Z"))))
        assertEquals(listOf("novo"), s.vsa().map { it.besedilo })
        // meja prezivi ponovni zagon
        assertEquals(listOf("novo"), PogovorShramba(disk).vsa().map { it.besedilo })
    }
}

