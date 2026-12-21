package si.safeer.lina.samostojna

import java.time.ZoneOffset
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Klic, ki ga je telefon zavrnil pred dvigom, in izmenjava seznama blokiranih. Stevilke so izmisljene. */
class ZavrnjeniKliciTest {
    private val zdaj = 1_800_000_000_000L
    private fun klic(id: String, zavrnjen: String = "", cas: Long = zdaj) = ZapisKlica(
        id = id, casZacetka = cas, stevilka = "+4900000010", trajanjeS = 0, povzetek = "Zavrnjen: tujina", brezSporocilaRazlog = "Zavrnjen: tujina", zavrnjen = zavrnjen,
    )
    private fun dnevnik() = DnevnikKlicev(PomnilniskaShramba(), ura = { zdaj })

    @Test fun `razlog gre na racunalnik, prezivi zapis in pride nazaj, neznan razlog je navaden klic`() {
        val s = PomnilniskaShramba()
        val d = DnevnikKlicev(s, ura = { zdaj })
        d.dodaj(klic("a", "tujina"))
        assertEquals("tujina", DnevnikKlicev(s, ura = { zdaj }).seznam().single().zavrnjen)
        val poslan = d.cakajociZaSinhronizacijo().single()
        assertEquals("tujina", poslan.zavrnjen)
        val drugi = dnevnik()
        drugi.sprejmiIzRacunalnika(listOf(poslan, poslan.copy(id = "b", zavrnjen = "<b>"), poslan.copy(id = "c", zavrnjen = "blokirana")))
        assertEquals(mapOf("a" to "tujina", "b" to "", "c" to "blokirana"), drugi.seznam().associate { it.id to it.zavrnjen })
    }

    @Test fun `zavrnjen klic ni sprejet klic - brez skupin, stevca in kartice na Domov`() {
        val vsi = listOf(klic("a", "blokirana"), klic("b"))
        assertTrue(vsi.all(::jeKlicZapis), "v seznamu klicev je viden")
        assertEquals(listOf("b"), skupineKlicateljev(vsi).flatMap { it.klici }.map { it.id })
        assertEquals(1, steviloDanes(vsi, zdaj, ZoneOffset.UTC))
        assertEquals(listOf("b"), zadnjiKlici(vsi, 5).map { it.id })
        assertEquals(listOf("b"), obvestilaDanes(vsi, zdaj, ZoneOffset.UTC).map { it.id })
    }

    @Test fun `vztrajen blokiran klicatelj ne izrine pravih klicev`() {
        val d = dnevnik()
        d.dodaj(klic("pravi", cas = zdaj - 1_000_000))
        repeat(NAJVEC_ZAVRNJENIH + 30) { d.dodaj(klic("z$it", "blokirana", zdaj + it)) }
        assertEquals(NAJVEC_ZAVRNJENIH, d.seznam().count { it.zavrnjen.isNotEmpty() })
        assertTrue(d.seznam().any { it.id == "pravi" })
        assertFalse(d.seznam().any { it.id == "z0" })
        assertTrue(d.cakajociZaSinhronizacijo().size <= NAJVEC_ZAVRNJENIH + 1)
    }

    @Test fun `seznam blokiranih gre v zahtevo in se bere iz odgovora, ob nadaljevanju se poslje znova`() {
        val telesa = mutableListOf<String>()
        val prejeto = mutableListOf<String>()
        val odgovori = ArrayDeque(listOf(
            """{"rev":1,"nezeleni":{"stevilke":[],"se":true}}""", """{"rev":1,"nezeleni":{"stevilke":[{"s":"+4900000010","b":true,"cas":5}]}}""",
        ))
        var stanje = 0
        assertTrue(SinhronLine.izmenjaj(dnevnik(), PomnilniskaShramba(), nezeleni = { """{"stevilke":[],"n":${stanje++}}""" }, prejetiNezeleni = { prejeto += it }, poslji = { telesa += it; odgovori.removeFirst() }))
        assertEquals(2, telesa.size)
        assertEquals(listOf("0", "1"), telesa.map { Json.parseToJsonElement(it).jsonObject["nezeleni"]!!.jsonObject["n"].toString() })
        assertTrue(prejeto.last().contains("+4900000010"))
    }

    @Test fun `racunalnik, ki vedno zahteva ponovitev, izmenjave ne vrti v nedogled`() {
        var krogi = 0
        SinhronLine.izmenjaj(dnevnik(), PomnilniskaShramba(), nezeleni = { "{}" }, poslji = { krogi++; """{"rev":1,"nezeleni":{"se":true}}""" })
        assertEquals(20, krogi)
    }

    @Test fun `star racunalnik ali cuden odgovor ne ustavi izmenjave`() {
        for (o in listOf("""{"rev":1}""", """{"rev":1,"nezeleni":5}""", """{"rev":1,"nezeleni":null}""")) {
            val prejeto = mutableListOf<String>()
            var krogi = 0
            assertTrue(SinhronLine.izmenjaj(dnevnik(), PomnilniskaShramba(), nezeleni = { "{}" }, prejetiNezeleni = { prejeto += it }, poslji = { krogi++; o }), o)
            assertEquals(1, krogi)
            assertTrue(prejeto.isEmpty(), o)
        }
        var telo = ""
        SinhronLine.izmenjaj(dnevnik(), PomnilniskaShramba(), poslji = { telo = it; """{"rev":1}""" })
        assertEquals(JsonNull, Json.parseToJsonElement(telo).jsonObject["nezeleni"])
    }
}
