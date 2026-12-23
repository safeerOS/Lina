package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue

class LokalniGgufTest {
    @Test
    fun ramVarovaloZaSamsungS25Priporoci3B4BInZavrnePrevelikModel() {
        val s25 = RamVarovalo.izracunaj(skupajRamMb = 12_288L, prostoRamMb = 7_000L, jedraCpu = 8)
        assertEquals("3B–4B Q4_K_M", s25.priporoceniRazred)
        assertEquals("q8_0", s25.priporoceniKvCache)
        assertEquals(4, s25.priporoceneNiti)
        assertEquals(OcenaVelikosti.VARNO, RamVarovalo.oceniModel(2_550L, s25))
        assertEquals(OcenaVelikosti.PREVELIKO, RamVarovalo.oceniModel(6_000L, s25))
        assertTrue(KatalogGguf.priporoceniZa(s25).any { it.id == "gemma-3-4b-it-q4_k_m" })
    }

    @Test
    fun ramVarovaloZaManjRamPriporociLaksiModel() {
        val mali = RamVarovalo.izracunaj(skupajRamMb = 6_144L, prostoRamMb = 2_500L, jedraCpu = 8)
        assertEquals("1B–1.5B Q4_K_M", mali.priporoceniRazred)
        assertEquals("q4_0", mali.priporoceniKvCache)
        assertEquals(OcenaVelikosti.PREVELIKO, RamVarovalo.oceniModel(2_550L, mali))
    }

    @Test
    fun preveriMagicnoGlavoGguf() {
        assertTrue(RamVarovalo.jeVeljavnaGlavaGguf(byteArrayOf(0x47, 0x47, 0x55, 0x46, 0x03)))
        assertFalse(RamVarovalo.jeVeljavnaGlavaGguf(byteArrayOf(0x50, 0x4B, 0x03, 0x04)))
        assertFalse(RamVarovalo.jeVeljavnaGlavaGguf(byteArrayOf(0x47, 0x47)))
    }

    @Test
    fun offlineRezervaPreklopiSamoObIzpaduOmrezjaNeOb401() {
        val lokalni = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat =
                Rezultat.Besedilo("Lokalni odgovor.")
        }
        val brezInterneta = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat =
                Rezultat.Napaka(null, "UnknownHostException")
        }
        val napakaKljuca = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat =
                Rezultat.Napaka(401, "Neveljaven kljuc")
        }

        val r1 = OfflineRezervaOdjemalec(brezInterneta, lokalni, vklopljen = { true }, imeLokalnega = { "Gemma 3 4B" })
            .poslji(listOf(Sporocilo("user", "Zdravo")), "")
        assertIs<Rezultat.Besedilo>(r1)
        assertTrue(r1.besedilo.contains("Lokalni odgovor."))
        assertTrue(r1.besedilo.contains("Gemma 3 4B"))

        val rJezik = OfflineRezervaOdjemalec(brezInterneta, lokalni, vklopljen = { true }, imeLokalnega = { "Gemma" }, oznaka = { "[$it]" }).poslji(listOf(Sporocilo("user", "Test")), "")
        assertTrue(rJezik is Rezultat.Besedilo && rJezik.besedilo.endsWith("\n\n[Gemma]"), "oznako v jeziku uporabnika poda pogled: $rJezik")

        val r2 = OfflineRezervaOdjemalec(napakaKljuca, lokalni, vklopljen = { true })
            .poslji(listOf(Sporocilo("user", "Zdravo")), "")
        assertIs<Rezultat.Napaka>(r2)
        assertEquals(401, r2.koda)

        val r3 = OfflineRezervaOdjemalec(brezInterneta, lokalni, vklopljen = { false })
            .poslji(listOf(Sporocilo("user", "Zdravo")), "")
        assertIs<Rezultat.Napaka>(r3)
    }

    @Test
    fun ramVarovaloStrogoOmejiZProstimRamTudiNa12GbNapravi() {
        val zasedenS25 = RamVarovalo.izracunaj(skupajRamMb = 12_288L, prostoRamMb = 2_500L, jedraCpu = 8)
        assertEquals(452L, zasedenS25.varnaMejaModelaMb)
        assertEquals(OcenaVelikosti.PREVELIKO, RamVarovalo.oceniModel(2_550L, zasedenS25))

        val kriticnoMalo = RamVarovalo.izracunaj(skupajRamMb = 12_288L, prostoRamMb = 1_500L, jedraCpu = 8)
        assertEquals(0L, kriticnoMalo.varnaMejaModelaMb)
        assertEquals(OcenaVelikosti.PREVELIKO, RamVarovalo.oceniModel(1_050L, kriticnoMalo))
    }

    @Test
    fun offlinePreklopNeZavrziPriponkInNeDodaNogePredNadaljevanjem() {
        val slika = Priponka("test.jpg", "image/jpeg", "AAAA", VrstaPriponke.SLIKA)
        val lokalniDirekt = LokalniMotorOdjemalec(vrata = { 8080 })
        val napakaPriponka = lokalniDirekt.poslji(listOf(Sporocilo("user", "Kaj je na sliki?", listOf(slika))), "")
        assertIs<Rezultat.Napaka>(napakaPriponka)

        var lokalniKlican = false
        val lokalni = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
                lokalniKlican = true
                return Rezultat.Besedilo("Prvi del odgovora", odrezano = true)
            }
        }
        val brezInterneta = object : PonudnikOdjemalec {
            override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat =
                Rezultat.Napaka(null, "UnknownHostException")
        }

        val rPriponka = OfflineRezervaOdjemalec(brezInterneta, lokalni, vklopljen = { true })
            .poslji(listOf(Sporocilo("user", "Preberi sliko", listOf(slika))), "")
        assertIs<Rezultat.Napaka>(rPriponka)
        assertFalse(lokalniKlican)

        val rOdrezano = OfflineRezervaOdjemalec(brezInterneta, lokalni, vklopljen = { true }, imeLokalnega = { "Gemma 3 4B" })
            .poslji(listOf(Sporocilo("user", "Dolg odgovor")), "")
        assertIs<Rezultat.Besedilo>(rOdrezano)
        assertTrue(rOdrezano.odrezano)
        assertEquals("Prvi del odgovora", rOdrezano.besedilo)
    }

    @Test
    fun e7KatalogJePripetNaReviziJoInVsoto() {
        for (m in KatalogGguf.MODELI) {
            assertFalse(m.prenosUrl.contains("/resolve/main/"), "${m.id}: veja main ni pripeta")
            assertTrue(Regex("/resolve/[a-f0-9]{40}/").containsMatchIn(m.prenosUrl), "${m.id}: revizija ni 40-mestni commit")
            assertTrue(Regex("^[a-f0-9]{64}$").matches(m.sha256), "${m.id}: manjka SHA-256")
        }
    }

    @Test
    fun e7VsotaUjemaSamoPriPravilniPripetiVsoti() {
        val v = "a".repeat(64)
        assertTrue(KatalogGguf.vsotaUjema(v, v.uppercase()))
        assertFalse(KatalogGguf.vsotaUjema(v, "b".repeat(64)))
        assertFalse(KatalogGguf.vsotaUjema(v, ""), "prazna pripeta vsota nikoli ne ujema")
        assertFalse(KatalogGguf.vsotaUjema("", ""))
    }
}
