package si.safeer.lina.protocol

import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.Test
import si.safeer.lina.protocol.SamodejniAdb.Dejanje

class SamodejniAdbTest {
    private fun o(vklop: Boolean = true, dov: Boolean = true, wifi: Boolean = true, brez: Boolean = false, tece: Boolean = false) =
        SamodejniAdb.odloci(vklop, dov, wifi, brez, tece)

    @Test fun `izklopljeno stikalo ali brez dovoljenja ne naredi nicesar`() {
        assertEquals(Dejanje.NIC, o(vklop = false))
        assertEquals(Dejanje.NIC, o(dov = false))
    }

    @Test fun `brez Wi-Fi nic - Android brezzicnega ADB ne dovoli`() = assertEquals(Dejanje.NIC, o(wifi = false))

    @Test fun `pomocnik ki tece se ne zaganja znova`() {
        assertEquals(Dejanje.NIC, o(tece = true))
        assertEquals(Dejanje.NIC, o(brez = true, tece = true))
    }

    @Test fun `po zagonu na Wi-Fi najprej vklop brezzicnega nato zagon pomocnika`() {
        assertEquals(Dejanje.VKLOPI_BREZZICNO, o())
        assertEquals(Dejanje.ZAZENI_POMOCNIKA, o(brez = true))
    }

    @Test fun `ukaz dovoljenja samo z veljavnim imenom paketa`() {
        assertEquals("pm grant si.safeer.lina android.permission.WRITE_SECURE_SETTINGS", SamodejniAdb.ukazDovoljenja("si.safeer.lina", true))
        assertEquals("pm revoke si.safeer.lina android.permission.WRITE_SECURE_SETTINGS", SamodejniAdb.ukazDovoljenja("si.safeer.lina", false))
        for (slabo in listOf("si.safeer.lina; reboot", "lina", "si.safeer.lina android.permission.X", "", "si..lina"))
            assertFailsWith<IllegalArgumentException> { SamodejniAdb.ukazDovoljenja(slabo, true) }
    }
}
