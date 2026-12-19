package si.safeer.lina.samostojna.mika

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.mika.UpravljanjeAplikacijTest.LazenModel
import si.safeer.lina.samostojna.mika.UpravljanjeAplikacijTest.LazenZaslon

/** Zunanji pregled 867517b9: 1 (dovoljenje za zasebne aplikacije po paketu) in 4 (navpično drsenje v neznani aplikaciji). */
class Pregled867517b9Test {
    private fun el(ref: Int, besedilo: String, paket: String) =
        ElementZaslona(ref, besedilo, "", "", "Button", paket, true, false, false, false, false, false, listOf(0, ref * 100, 1080, ref * 100 + 90), false)

    private fun zaslon(paket: String) = Zaslon(paket, listOf(el(1, "Klepet", paket)), 1080, 2400)

    /** Ali zanka pokaže zaslon [paket] modelu ob lastnikovem vnosu [vnos] (false = ZASEBNO, drevo ne gre modelu). */
    private fun vidiModel(paket: String, vnos: String): Boolean {
        val m = LazenModel { _, _ -> "[[dejanje: konec | ]]" }
        val p = ZankaUpravljanja(m, LazenZaslon(zaslon(paket)), { false }, premor = {}).zazeni(vnos, vnos)
        assertEquals(m.poslano.isEmpty(), p.izid == IzidUpravljanja.ZASEBNO, vnos)
        return m.poslano.isNotEmpty()
    }

    @Test
    fun `1 - ime ene aplikacije ne odpre drugih zasebnih aplikacij`() {
        assertTrue(!vidiModel("com.whatsapp", "preberi zadnje sporočilo na Gmailu"), "gmail ne odpre WhatsAppa")
        assertTrue(vidiModel("com.google.android.gm", "preberi zadnje sporočilo na Gmailu"))
        assertTrue(!vidiModel("org.thoughtcrime.securesms", "Preberi SMS od Ane"), "SMS ne odpre Signala")
        assertTrue(vidiModel("com.google.android.apps.messaging", "Preberi SMS od Ane"))
    }

    @Test
    fun `1 - splosne besede ne odprejo nobene zasebne aplikacije`() {
        for (v in listOf("preberi zadnje sporočilo od Ane", "read my latest messages", "is the signal strong", "preveri e-pošto", "send a message"))
            for (p in listOf("com.whatsapp", "com.google.android.apps.messaging", "org.thoughtcrime.securesms", "com.google.android.gm"))
                assertTrue(!vidiModel(p, v), "$v -> $p")
    }

    @Test
    fun `1 - zanikanje kjer koli v nalogi ne dovoli nobene zasebne aplikacije samodejno`() {
        // tretji krog pregleda: razclenjevanje stavkov je puscalo (fail-open); zanikanje kjer koli = nic samodejno, potrdi lastnik
        for ((paket, v) in listOf(
            "com.viber.voip" to "Ne želim, da odpreš: Viber", "com.viber.voip" to "Ne odpiraj (Viber)",
            "com.whatsapp" to "WhatsApp, tega ne odpiraj", "com.whatsapp" to "WhatsApp pa res ne odpiraj",
            "com.whatsapp" to "Ne odpiraj Gmaila, Vibra ali WhatsAppa", "com.viber.voip" to "Ne odpiraj Gmaila, Vibra ali WhatsAppa",
            "com.viber.voip" to "ne-odpiraj Viber", "com.viber.voip" to "Ne odpiraj zasebnih aplikacij. Viber.",
            "com.whatsapp" to "ne odpiraj Gmaila, preberi WhatsApp", "com.google.android.gm" to "ne odpiraj Gmaila, preberi WhatsApp",
            "com.whatsapp" to "ne whatsapp", "com.viber.voip" to "Nočem, da odpiraš Viber", "com.whatsapp" to "WhatsAppa ne odpiraj",
            "com.google.android.apps.messaging" to "Stay out of my SMS", "com.whatsapp" to "ne whatsapp. Preberi WhatsApp",
        )) assertTrue(!vidiModel(paket, v), "$v -> $paket")
        assertTrue(vidiModel("com.whatsapp", "odpri WhatsApp"))
        assertTrue(vidiModel("com.viber.voip", "preberi Viber sporočila"))
    }

    @Test
    fun `4 - navpicno drsenje v neznani aplikaciji potrdi lastnik, v znani ne`() {
        val znani = setOf("com.android.settings")
        val tuja = zaslon("com.primer.trgovina")
        for (s in listOf(Smer.GOR, Smer.DOL)) {
            val o = VrataDejanj.oceni(Dejanje.Drsi(s), tuja, false, znani)
            assertTrue(o is Odlocitev.Potrdi, "$s: $o")
            assertEquals(Odlocitev.Dovoli, VrataDejanj.oceni(Dejanje.Drsi(s), zaslon("com.android.settings"), false, znani))
        }
        // zanka: model drsi v neznani aplikaciji, lastnik ne potrdi -> nic se ne izvede
        val vir = LazenZaslon(tuja)
        val p = ZankaUpravljanja(LazenModel { _, _ -> "[[dejanje: drsi dol]]" }, vir, { false }, premor = {}).zazeni("najdi", "najdi")
        assertEquals(IzidUpravljanja.ZAVRNIL_LASTNIK, p.izid)
        assertEquals(0, vir.ukazi.size)
        // zaprt ukaz »pomakni dol« v Nastavitvah (aplikacija z znanjem) ostane brez potrditve
        val nast = LazenZaslon(zaslon("com.android.settings"))
        val z = ZankaUpravljanja(LazenModel { _, _ -> "" }, nast, { false }, sistemska = { true }, premor = {}).zazeni("pomakni dol", "pomakni dol")
        assertEquals(IzidUpravljanja.KONCANO, z.izid)
        assertEquals(1, nast.ukazi.size)
    }
}
