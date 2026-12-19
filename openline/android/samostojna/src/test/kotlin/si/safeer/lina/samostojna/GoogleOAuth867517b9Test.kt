package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.GoogleOAuthTest.Lazen

/** Zunanji pregled 867517b9, 3: telefon je javni odjemalec - client_secret racunalnika s telefona nikoli ne gre in se ne shranjuje. */
class GoogleOAuth867517b9Test {
    private val odjemalec = "123-abc.apps.googleusercontent.com"

    @Test
    fun `osvezitev prijave z racunalnika ne poslje client_secret`() {
        for (s in listOf("1//racunalnik|$odjemalec|skrivnost-x", "1//racunalnik|$odjemalec")) {
            val telo = GoogleOAuth.teloOsvezitve(s)
            assertFalse(telo.contains("client_secret"), telo)
            assertFalse(telo.contains("skrivnost"), telo)
            assertTrue(telo.startsWith("client_id=$odjemalec&refresh_token=1%2F%2Fracunalnik"), telo)
        }
    }

    @Test
    fun `zamenjan zeton ne prenese skrivnosti starega zapisa`() {
        var cas = 1_000_000L
        val shramba = PomnilniskiShranjevalnik()
        shramba.shrani(KljucGemini("1//racunalnik|$odjemalec|skrivnost-x"))
        val p = Lazen(listOf(OdgovorHttp(200, """{"access_token":"ya29.b","refresh_token":"1//nov","expires_in":3600}""")))
        assertEquals("ya29.b", GoogleZetonOsvezevalnik(shramba, p) { cas }.zeton())
        assertEquals("1//nov|$odjemalec", shramba.preberi()!!.izpostavi())
    }

    @Test
    fun `zavrnjena osvezitev prijave z racunalnika vodi v novo prijavo na telefonu, ne v napako omrezja`() {
        for (odg in listOf(OdgovorHttp(400, """{"error":"invalid_request","error_description":"client_secret is missing."}"""),
                OdgovorHttp(401, """{"error":"invalid_client"}"""))) {
            val shramba = PomnilniskiShranjevalnik()
            shramba.shrani(KljucGemini("1//racunalnik|$odjemalec"))
            val p = Lazen(listOf(odg))
            assertNull(GoogleZetonOsvezevalnik(shramba, p).zeton(), odg.telo)
            assertEquals(GoogleOAuth.IzidPreverbe.ZAVRNJENO, GoogleOAuth.preveriPrijavo(p, "1//racunalnik|$odjemalec").first)
            // VertexOdjemalec: null zeton -> »Prijava poteka« (aplikacija: odjava na telefonu + »prijavi se znova«)
            val v = VertexOdjemalec(GoogleZetonOsvezevalnik(shramba, p), { "my-first-project-12345" }, prenos = p).poslji(emptyList(), "")
            assertEquals("Prijava poteka", (v as Rezultat.Napaka).sporocilo)
        }
        // lastna prijava telefona: invalid_request ostane prehodna napaka (ni odjave)
        val p = Lazen(listOf(OdgovorHttp(400, """{"error":"invalid_request"}""")))
        assertEquals(GoogleOAuth.IzidPreverbe.NEZNANO, GoogleOAuth.preveriPrijavo(p, "1//telefon").first)
    }
}
