package si.safeer.lina.samostojna.live

import org.junit.jupiter.api.Test
import si.safeer.lina.samostojna.DnevnikKlicev
import si.safeer.lina.samostojna.GoogleZeton
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.ShranjevalnikKljuca
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** Zunanji pregled 867517b9, 7: kljuc API ni v naslovu WSS (naslov gre v izjeme in dnevnike), ampak v glavi x-goog-api-key. */
class GeminiLive867517b9Test {
    @Test
    fun `kljuc ni v naslovu WSS, ampak v glavi`() {
        val kljuc = "AIzaMojKljuc000000000000000000000000000"
        var prejetUrl = ""
        var glave: Map<String, String> = emptyMap()
        val fabrika = object : WsFabrika {
            override fun odpri(url: String, glave2: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava {
                prejetUrl = url; glave = glave2
                return object : WsPovezava {
                    override fun posiljiBesedilo(besedilo: String) {}
                    override fun zapri(koda: Int, razlog: String) {}
                }
            }
        }
        val shramba = object : ShranjevalnikKljuca {
            override fun shrani(kljuc: KljucGemini) {}
            override fun preberi(): KljucGemini = KljucGemini(kljuc)
            override fun izbrisi() {}
        }
        val dnevnik = DnevnikKlicev(si.safeer.lina.samostojna.PomnilniskaShramba())
        val odj = GeminiLiveOdjemalec(
            osnovniUrlApi = "wss://generativelanguage.googleapis.com",
            apiKljuc = shramba,
            googleZeton = GoogleZeton { "z" },
            projekt = { "p" },
            dnevnik = dnevnik,
            izbiraPoti = IzbiraPotiLive(naVoljo = { it == PotLive.API_KLJUC }),
            wsFabrika = fabrika,
        )
        odj.vKlic(ByteArray(0))
        assertFalse(prejetUrl.contains(kljuc), prejetUrl)
        assertFalse(prejetUrl.contains("key="), prejetUrl)
        assertEquals(kljuc, glave["x-goog-api-key"])
    }
}
