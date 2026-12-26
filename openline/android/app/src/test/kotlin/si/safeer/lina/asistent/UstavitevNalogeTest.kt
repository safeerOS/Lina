package si.safeer.lina.asistent

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import okhttp3.ResponseBody.Companion.toResponseBody
import si.safeer.lina.podpis.AsistentProtokol
import si.safeer.lina.podpis.TekocaNaloga
import si.safeer.lina.podpis.VprasanjaLine
import si.safeer.lina.seznanitev.AsistentNaslov
import java.net.ServerSocket

/** Lastnik ustavi eno nalogo: konec druge, ki pride kmalu za njo, se vseeno javi (najdba prejsnjega kroga telefona). */
class UstavitevNalogeTest {
    private val racunalnik = "a".repeat(64)
    private val drugi = "b".repeat(64)
    private val teki = listOf("zaslon-N-0012", "o-0123456789abcdef", AGENT).associateWith { TekocaNaloga(0, 90_000) }

    @Suppress("UNCHECKED_CAST")
    private val tekoce = VprasanjaRacunalnika::class.java.getDeclaredField("tekoce").apply { isAccessible = true }.get(VprasanjaRacunalnika) as HashMap<String, Map<String, TekocaNaloga>>

    @After fun pocisti() = tekoce.clear()

    /** Ukaz gre na zaprta vrata: spremljanje se uredi pred oddajo. Vrne naloge, katerih konec se se javi na [racunalnik]. */
    private fun po(ukaz: HttpPovezavaZLino.() -> Unit): Set<String> {
        tekoce[racunalnik] = teki
        tekoce[drugi] = teki
        val vrata = ServerSocket(0).use { it.localPort }
        HttpPovezavaZLino(AsistentNaslov("127.0.0.1", vrata, racunalnik)).use { it.ukaz() }
        assertEquals("drug racunalnik", teki, tekoce[drugi])
        val konec = VprasanjaLine.razcleni("""{"teki":[${teki.keys.joinToString(",") { """{"naloga":"$it","stanje":"koncano","vrstice":[]}""" }}],"vprasanja":[]}""")!!
        return VprasanjaLine.koncane(tekoce[racunalnik].orEmpty(), konec).keys
    }
    private fun telo(id: String) = AsistentProtokol.teloUstavitve(id, "n-0123456789abcdef", 1, "e".repeat(22), "p")

    @Test fun `ustavitev Lininega zaslona pusti obvestili o drugih nalogah`() =
        assertEquals(teki.keys - "zaslon-N-0012", po { ustavi(telo("zaslon-N-0012-22efdab53ae8dd3aefb8d8ae")) })

    @Test fun `preklic naloge agenta pusti obvestili o drugih nalogah`() =
        assertEquals(teki.keys - AGENT, po { prekliciAgentNalogo(telo(AGENT)) })

    @Test fun `ustavljeno vprasanje svetovalcu ali naloga z neznanim tekom ne utisa nobene`() {
        assertEquals(teki.keys, po { ustavi(telo("svet-" + "x".repeat(32))) })
        assertEquals(teki.keys, po { ustavi(telo("Ab3_" + "x".repeat(28))) })
    }

    /** Ime teka pride v dogodkih naloge; isto ime na drugem racunalniku je druga naloga. */
    @Test fun `ustavitev naloge s telefona izpusti njen tek in nobenega drugega`() {
        val naloga = "Cd4_" + "y".repeat(28)
        fun poDogodkih(polje: String): Set<String> {
            val odgovor = okhttp3.OkHttpClient.Builder().addInterceptor { v ->
                okhttp3.Response.Builder().request(v.request()).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("")
                    .body("""{"dogodki":[{"st":1,"vrsta":"stanje","besedilo":"Sprejeto."$polje},{"st":2,"vrsta":"stanje","besedilo":"Delam."}],"koncano":false}""".toResponseBody()).build()
            }.build()
            HttpPovezavaZLino(AsistentNaslov("127.0.0.1", 1, racunalnik), odgovor).use { it.dogodki(naloga, "n-0123456789abcdef", 1, "e".repeat(22), "p", 0, 0) }
            return po { ustavi(telo(naloga)) }
        }
        assertEquals("starejsa Lina", teki.keys, poDogodkih(""))
        assertEquals("neveljavno ime", teki.keys, poDogodkih(""","tek":"o 1""""))
        assertEquals(teki.keys - "o-0123456789abcdef", poDogodkih(""","tek":"o-0123456789abcdef""""))
        assertEquals("druga naloga", teki.keys, po { ustavi(telo("Ef5_" + "z".repeat(28))) })
    }

    @Test fun `ustavi vse velja za ta racunalnik`() = assertEquals(emptySet<String>(), po { ustaviVse("""{"posiljatelj":"n","cas":1}""") })

    /** Naloga agenta tece pod svojim id-jem (claude-naloge.server.ts: vLini(root, z.id, ...)). */
    private companion object { const val AGENT = "fedcba9876543210" }
}
