package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * Pregled 867517b9, 3: slot telefona hrani prijavo racunalnika brez client_secret. Uskladitev jo mora videti kot zapis, iz katerega je
 * nastala: nic se ne objavi kot nova prijava, zamenjava z racunalnika pride na telefon, odjava (grob) mesto izprazni.
 */
class KljuciVertex867517b9Test {
    private val odjemalec = "123456-abcdefghijklmnop.apps.googleusercontent.com"
    private val polna = KljuciMozganov.sestaviVertex("projekt-b", "1//0gTESTzeton-prijava-B-0123456789|$odjemalec|skrivnost-x1")!!
    private val slot = "1//0gTESTzeton-prijava-B-0123456789|$odjemalec"
    private val zapis = ZapisKljuca(KljuciMozganov.idVertex(polna), "vertex", "Google", 1000, "racunalnik", false, "", polna)

    @Test
    fun `slot brez skrivnosti je isti zapis - nic se ne objavi in nic se ne prepise`() {
        assertNull(KljuciMozganov.sestaviVertex("projekt-b", slot), "brez skrivnosti ni veljavna vrednost zapisa (nikoli objavljena)")
        val v = KljuciMozganov.vertexBrezSkrivnosti(listOf(zapis), "projekt-b", slot)
        assertEquals(polna, v)
        assertNull(KljuciMozganov.vertexBrezSkrivnosti(listOf(zapis), "drug-projekt-1", slot))
        val akt = mapOf("vertex" to zapis.id)
        val l = KljuciMozganov.lokalneSpremembe(listOf(zapis), akt, mapOf("vertex" to v!!), "telefon", 2000, false, { "x" })
        assertTrue(l.spremenjeni.isEmpty(), "telefon ne objavi nove prijave")
        assertFalse("vertex" in KljuciMozganov.zaUporabo(listOf(zapis), akt, mapOf("vertex" to v)).sloti, "mesto se ne prepise")
    }

    @Test
    fun `odjava zapisa na racunalniku izprazni mesto brez skrivnosti`() {
        val grob = zapis.copy(izbrisan = true, vrednost = "", cas = 3000)
        assertTrue(KljuciMozganov.vertexBrezSkrivnostiOdjavljen(listOf(grob), mapOf("vertex" to zapis.id), slot))
        assertFalse(KljuciMozganov.vertexBrezSkrivnostiOdjavljen(listOf(zapis), mapOf("vertex" to zapis.id), slot))
        assertFalse(KljuciMozganov.vertexBrezSkrivnostiOdjavljen(listOf(grob), mapOf("vertex" to zapis.id), "1//lastna-prijava-telefona"))
        // prazno mesto ob grobu: uskladitev ga ne napolni znova
        val u = KljuciMozganov.zaUporabo(listOf(grob), mapOf("vertex" to zapis.id), emptyMap())
        assertFalse("vertex" in u.sloti)
        assertEquals(KljuciMozganov.BREZ, u.aktivni["vertex"])
    }
}
