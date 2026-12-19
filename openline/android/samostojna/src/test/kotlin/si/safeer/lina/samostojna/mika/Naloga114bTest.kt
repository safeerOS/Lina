package si.safeer.lina.samostojna.mika

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.mika.UpravljanjeAplikacijTest.LazenModel
import si.safeer.lina.samostojna.mika.UpravljanjeAplikacijTest.LazenZaslon

/** NALOGA-114b: najdbe CodeRabbit na 114a (7, 9, 6, 10, 8). */
class Naloga114bTest {
    private fun el(ref: Int, besedilo: String, paket: String = "com.primer.app", razred: String = "Button", stikalo: Boolean = false,
                   meje: List<Int> = listOf(0, ref * 100, 1080, ref * 100 + 90), klik: Boolean = true) =
        ElementZaslona(ref, besedilo, "", "", razred, paket, klik, false, stikalo, false, false, false, meje, false)

    private fun zaslon(paket: String, vararg e: ElementZaslona) = Zaslon(paket, e.toList(), 1080, 2400)
    private val NAST = "com.android.settings"

    @Test
    fun `7 - dolgo zanikanje ni dovoljenje za zasebna sporocila`() {
        // pregled 867517b9, 1: dovoljenje samo za imenovano aplikacijo; zanikanje ob imenu
        assertTrue(VrataDejanj.zasebniDovoljeni("Do not read any of my personal or work messages on WhatsApp; open Calendar instead.").isEmpty())
        assertTrue(VrataDejanj.zasebniDovoljeni("Ne beri prosim nobenih mojih sporočil na WhatsAppu, odpri koledar.").isEmpty())
        // slepi pregled 114b: zanikanja brez besede »not/ne«
        for (t in listOf("Avoid my WhatsApp, open Calendar", "Open Calendar instead of Gmail", "Stay out of my SMS", "Leave my Gmail alone",
                "You shouldn\u2019t read my WhatsApp", "I cannot let you read WhatsApp", "Nikoli odpiraj WhatsAppa", "Nočem, da odpiraš Viber",
                "Prepovedujem branje Gmaila", "Ni dovoljeno brati Viberja", "Lies keinen WhatsApp, öffne den Kalender"))
            assertTrue(VrataDejanj.zasebniDovoljeni(t).isEmpty(), t)
        // splošne besede ne odprejo ničesar (prej so odprle vse)
        assertTrue(VrataDejanj.zasebniDovoljeni("preberi zadnje sporočilo od Ane").isEmpty())
        assertTrue(VrataDejanj.zasebniDovoljeni("read my latest messages from Ana").isEmpty())
        // svetovalec 114b: besede na -nt in slovenski »sin« niso zanikanje
        assertEquals(setOf("com.whatsapp", "com.whatsapp.w4b"), VrataDejanj.zasebniDovoljeni("I want you to read my latest WhatsApp messages"))
        assertEquals(setOf("com.google.android.gm"), VrataDejanj.zasebniDovoljeni("Read the Gmail Ana sent me, it is important"))
        assertTrue("com.google.android.apps.messaging" in VrataDejanj.zasebniDovoljeni("Preberi SMS, ki mi ga je poslal sin"))
    }

    @Test
    fun `9 - po sklepanju modela se pojavi okno cez cilj - tap se ne izvede`() {
        val prej = zaslon("com.primer.app", el(1, "Dalje"))
        // isti element 1, a čez njega je zdaj pogovorno okno z gumbom na istih koordinatah
        val potem = zaslon("com.primer.app", el(1, "Dalje"), el(2, "Izbriši vse", meje = listOf(0, 100, 1080, 190)))
        val vir = LazenZaslon(prej, potem)
        val vprasano = mutableListOf<Potrditev>()
        val m = LazenModel { _, n -> if (n == 1) "[[dejanje: tap 1]]" else "[[dejanje: konec | ]]" }
        ZankaUpravljanja(m, vir, { vprasano += it; true }, premor = {}).zazeni("x", "x")
        assertEquals(0, vir.ukazi.size, "tap na koordinate, ki jih zdaj pokriva drug element")
        assertEquals(0, vprasano.size, "spremenjen zaslon se zavrne, ne potrjuje")
    }

    @Test
    fun `9 - spremenjeno besedilo neklikljive oznake (ura) ne ustavi tapa`() {
        val prej = zaslon("com.primer.app", el(1, "Dalje"), el(2, "12:05", klik = false))
        val potem = zaslon("com.primer.app", el(1, "Dalje"), el(2, "12:06", klik = false))
        val vir = LazenZaslon(prej, potem)
        val m = LazenModel { _, n -> if (n == 1) "[[dejanje: tap 1]]" else "[[dejanje: konec | ]]" }
        ZankaUpravljanja(m, vir, { true }, premor = {}).zazeni("x", "x")
        assertEquals(1, vir.ukazi.size)
    }

    @Test
    fun `6 - upravljalniki gesel so zasceiteni`() {
        val domov = zaslon("com.android.launcher", el(1, "Domov", paket = "com.android.launcher"))
        for (p in listOf("com.onepassword.android", "com.x8bit.bitwarden", "proton.android.pass", "com.dashlane",
                "com.callpod.android_apps.keeper", "com.lastpass.lpandroid", "com.samsung.android.samsungpass",
                "com.x8bit.bitwarden.beta", "com.onepassword.android.beta", "com.twofasapp")) {
            assertTrue(VrataDejanj.oceni(Dejanje.Odpri(p), domov, false) is Odlocitev.Zavrni, p)
        }
    }

    private fun xml(predElementov: Int, vrstica: String): String = buildString {
        append("<?xml version='1.0'?><hierarchy><node class='android.widget.FrameLayout' package='$NAST' bounds='[0,0][1080,2400]'>")
        repeat(predElementov) { append("<node text='e$it' class='android.widget.TextView' package='$NAST' bounds='[0,0][100,10]'/>") }
        append(vrstica)
        append("</node></hierarchy>")
    }

    @Test
    fun `10 - meja elementov ne izgubi stikala vrstice`() {
        val vrstica = "<node text='Wi-Fi' class='android.widget.LinearLayout' package='$NAST' clickable='true' bounds='[0,1000][1080,1100]'>" +
            "<node class='android.widget.Switch' package='$NAST' checkable='true' clickable='false' bounds='[900,1020][1060,1080]'/></node>"
        val z = DrevoZaslona.razclenji(xml(DrevoZaslona.NAJVEC_ELEMENTOV - 1, vrstica))!!
        val ref = z.elementi.first { it.besedilo == "Wi-Fi" }.ref
        assertEquals(DrevoZaslona.NAJVEC_ELEMENTOV, ref)
        val o = VrataDejanj.oceni(Dejanje.Tap(ref), z, false, setOf(NAST))
        assertEquals(Tveganje.NASTAVITEV, (o as? Odlocitev.Potrdi)?.tveganje, "vrstica s stikalom: $o")
        // element, ki ga model ni videl (za mejo), se ne tapne
        assertTrue(VrataDejanj.oceni(Dejanje.Tap(ref + 1), z, false, setOf(NAST)) is Odlocitev.Zavrni)
        val m = LazenModel { _, _ -> "[[dejanje: konec | ]]" }
        ZankaUpravljanja(m, LazenZaslon(z), { false }, premor = {}).zazeni("x", "x")
        assertFalse(m.poslano.single().contains("[${ref + 1}]"), "modelu gre največ ${DrevoZaslona.NAJVEC_ELEMENTOV} elementov")
    }

    @Test
    fun `10b - drsnik brez napisa v vrstici nastavitev vprasa`() {
        val vrstica = "<node text='Zvok' class='android.widget.LinearLayout' package='$NAST' clickable='true' bounds='[0,1000][1080,1100]'>" +
            "<node class='android.widget.SeekBar' package='$NAST' clickable='false' checkable='false' scrollable='false' bounds='[100,1020][900,1080]'/></node>"
        val z = DrevoZaslona.razclenji(xml(3, vrstica))!!
        assertTrue(z.elementi.any { it.drsnik }, "drsnik brez napisa je izgubljen v razclenitvi")
        val ref = z.elementi.first { it.besedilo == "Zvok" }.ref
        val o = VrataDejanj.oceni(Dejanje.Tap(ref), z, false, setOf(NAST))
        assertEquals(Tveganje.NASTAVITEV, (o as? Odlocitev.Potrdi)?.tveganje, "vrstica z drsnikom: $o")
    }

    @Test
    fun `10 - zasceiteno okno za mejo elementov se zazna`() {
        val sistem = "<node text='Koda 123456' class='android.widget.TextView' package='com.android.systemui' bounds='[0,0][1080,200]'/>"
        val z = DrevoZaslona.razclenji(xml(DrevoZaslona.NAJVEC_ELEMENTOV + 5, sistem))!!
        assertTrue("com.android.systemui" in z.paketi)
    }

    @Test
    fun `8 - drsnik v nastavitvah vprasa`() {
        val vrstica = "<node text='Glasnost predstavnosti' class='android.widget.SeekBar' package='$NAST' clickable='true' bounds='[0,1000][1080,1100]'/>"
        val z = DrevoZaslona.razclenji(xml(3, vrstica))!!
        val ref = z.elementi.first { it.razred == "SeekBar" }.ref
        assertEquals(Tveganje.NASTAVITEV, (VrataDejanj.oceni(Dejanje.Tap(ref), z, false, setOf(NAST)) as? Odlocitev.Potrdi)?.tveganje)
        // vrstica z napisom, v kateri je drsnik
        val z2 = zaslon(NAST, el(1, "Glasnost zvonjenja", paket = NAST, meje = listOf(0, 1000, 1080, 1200)),
            el(2, "", paket = NAST, razred = "SeekBar", klik = false, meje = listOf(40, 1120, 1040, 1180)))
        assertEquals(Tveganje.NASTAVITEV, (VrataDejanj.oceni(Dejanje.Tap(1), z2, false, setOf(NAST)) as? Odlocitev.Potrdi)?.tveganje)
    }
}
