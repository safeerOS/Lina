package si.safeer.lina.asistent

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Lastnik 20. 12. 2026: »ko kliknem poslušaj neprekinjeno lina dolgo govori ko ze jaz želim dati ukaz« in »glas kot tajnica«.
 * Preizkus bere vir (v naboru ni Robolectrica), kot Pregled867517b9VirTest; logika vrste je v GlasTajniceTest (samostojna).
 */
class GlasMedPoslusanjemVirTest {
    private fun vir(pot: String): String = File("src/main/$pot").readText()
    private val pogled get() = vir("kotlin/si/safeer/lina/asistent/LinaPogovorPogled.kt")
    private fun funkcija(s: String, ime: String) = s.substringAfter("fun $ime(").substringBefore("\n    }\n")

    @Test fun `na glas gre samo kratek odgovor`() {
        assertTrue(funkcija(pogled, "povejNaGlas").contains("kratkoZaGovor("))
    }

    @Test fun `gumb poslusanja in mikrofon med govorom utisata in takoj poslusata`() {
        val p = pogled
        val prekini = funkcija(p, "prekiniGovor")
        assertTrue("zaGovor se izprazni", prekini.contains("zaGovor.clear()"))
        assertTrue(prekini.contains("glas?.utihni()"))
        assertTrue("mikrofon takoj (utihni ne poklice naKoncu)", prekini.contains("poslusajNaprej()"))
        assertTrue(p.substringAfter("private fun preklopiNeprekinjeno()").substringBefore("\n\n").contains("prekiniGovor()"))
        assertTrue(funkcija(p, "govori").contains("prekiniGovor()"))
        // med govorom gumb pove, da utisa (TalkBack prebere besedilo gumba)
        assertTrue(funkcija(p, "poslusajNaprej").contains("R.string.chat_listen_interrupt"))
    }

    /** Lastnik 20. 12. 2026: »lina govori samo če odgovarja ali sprašuje uporabnika«. */
    @Test fun `ob vklopu in ob sprejeti nalogi Lina ne govori`() {
        val p = pogled
        assertFalse("vklop poslusanja brez govora", funkcija(p, "zacniNeprekinjeno").contains("zaGovor +="))
        assertTrue(p.contains("obvestilo(sporocilo, naGlas = !sprejeta)"))
        assertTrue(p.contains("racunalnikDela = true; obvestilo(a.getString(kljuc), naGlas = false)"))
        assertTrue(funkcija(p, "obvestilo").contains("if (naGlas) povejNaGlas(besedilo)"))
        val d = funkcija(p, "dodajObvestiloRacunalnika")
        assertTrue(d.contains("naGlasObvestilo(besedilo)") && d.contains("if (naGlas) povejNaGlas(c)"))
    }

    @Test fun `dotik pogovora med govorom utisa`() {
        assertTrue(funkcija(pogled, "dotikPogovora").contains("prekiniGovor()"))
        assertTrue(vir("kotlin/si/safeer/lina/DialerActivity.kt").contains("samostojniPogled.dotikPogovora("))
    }

    @Test fun `glas Kore z AudioTrack, rezerva sistemski glas, kljuc ni v naslovu`() {
        val g = vir("kotlin/si/safeer/lina/asistent/GlasOdgovorov.kt")
        assertTrue(g.contains("VrstaGovora("))
        assertTrue(g.contains("AudioTrack"))
        assertTrue(g.contains("TextToSpeech"))
        assertTrue(g.contains("zahtevaGlasuKljuc(") && g.contains("zahtevaGlasuVertex("))
        assertFalse(g.contains("key="))
        assertFalse("brez dnevnika (kljuc, zeton)", g.contains("Log."))
    }

    @Test fun `besedilo gumba Utisaj v vseh jezikih`() {
        for (j in listOf("", "-sl", "-de", "-es", "-fr", "-it")) {
            assertTrue("values$j", vir("res/values$j/strings.xml").contains("name=\"chat_listen_interrupt\""))
        }
    }
}
