package si.safeer.lina.samostojna.mika

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Pregled 867517b9, 1: preizkusi novega API (zasebniDovoljeni); »pade brez« dokazuje Pregled867517b9Test na starem API. */
class Pregled867517b9NovoTest {
    @Test
    fun `vsak paket iz imen je na seznamu zasebnih (enak strezniku)`() {
        for ((_, paketi) in VrataDejanj.IMENA_ZASEBNIH) for (p in paketi) assertTrue(p in VrataDejanj.ZASEBNI_PAKETI, p)
    }

    @Test
    fun `dovoljenje je samo za imenovano aplikacijo`() {
        assertEquals(setOf("com.whatsapp", "com.whatsapp.w4b"), VrataDejanj.zasebniDovoljeni("odpri WhatsApp in preberi zadnje sporočilo"))
        assertEquals(setOf("org.thoughtcrime.securesms"), VrataDejanj.zasebniDovoljeni("preberi sporočilo na Signalu"))
        assertEquals(setOf("org.thoughtcrime.securesms"), VrataDejanj.zasebniDovoljeni("open Signal Messenger"))
        assertEquals(emptySet<String>(), VrataDejanj.zasebniDovoljeni("open signal settings, message Ana"))
        assertEquals(setOf("com.facebook.orca"), VrataDejanj.zasebniDovoljeni("open Messenger"))
        assertEquals(emptySet<String>(), VrataDejanj.zasebniDovoljeni("nastavi budilko"))
        // ime je cela beseda s kratko koncnico, ne del daljse besede
        assertEquals(emptySet<String>(), VrataDejanj.zasebniDovoljeni("install slackware and discordance"))
        assertEquals(setOf("com.viber.voip"), VrataDejanj.zasebniDovoljeni("preberi zadnje sporočilo na Viberju"))
    }

    @Test
    fun `predolga naloga ne dovoli nicesar (brez rezanja in dovoljenja)`() {
        // pred popravkom se je besedilo odrezalo na 2000 znakov: zanikanje za mejo se ni videlo
        val dolga = "odpri WhatsApp " + "a ".repeat(1100) + "ne odpiraj ga"
        assertEquals(emptySet<String>(), VrataDejanj.zasebniDovoljeni(dolga))
        assertEquals(emptySet<String>(), VrataDejanj.zasebniDovoljeni("odpri WhatsApp " + "a ".repeat(1100)))
    }

    @Test
    fun `vse oblike apostrofa so zanikanje`() {
        for (a in listOf('\u2018', '\u2019', '\u02BC', '\u00B4', '\u0060', '\u2032', '\''))
            assertEquals(emptySet<String>(), VrataDejanj.zasebniDovoljeni("don${a}t read WhatsApp"), "U+%04X".format(a.code))
    }
}
