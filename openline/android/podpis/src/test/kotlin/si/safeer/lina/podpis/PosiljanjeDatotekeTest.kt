package si.safeer.lina.podpis

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class PosiljanjeDatotekeTest {
    private class Lazna(val odg: OdgovorLine) : PovezavaZLino by (java.lang.reflect.Proxy.newProxyInstance(
        PovezavaZLino::class.java.classLoader, arrayOf(PovezavaZLino::class.java),
    ) { _, m, _ -> if (m.name == "datoteka") error("ne sme priti sem") else error("ni uporabljeno") } as PovezavaZLino) {
        var glave: Map<String, String>? = null
        var bajti: ByteArray? = null
        override fun datoteka(glave: Map<String, String>, bajti: ByteArray): OdgovorLine { this.glave = glave; this.bajti = bajti; return odg }
    }

    private val id = "n-5ef0fcb562008e97"
    private val podpisi = { z: String, ime: String, cas: Long, e: String -> "podpis:" + (NiziLine.nizDatoteke(id, cas, e, z, ime) ?: "null").length }

    @Test fun poslePodpisanoInVrneImeNaRacunalniku() {
        val p = Lazna(OdgovorLine.Ok("{\"sprejeto\":true,\"ime\":\"abc-123-knjiga.pdf\"}"))
        val b = "%PDF-1.7 test".toByteArray()
        val r = PosiljanjeDatoteke.poslji(p, id, "Čšž knjiga.pdf", b, podpisi, zdaj = { 1763120000000L })
        assertEquals(PosiljanjeDatoteke.Izid.Poslano("abc-123-knjiga.pdf"), r)
        assertTrue(p.bajti!!.contentEquals(b))
        assertEquals(id, p.glave!!["x-lina-posiljatelj"])
        assertEquals("%C4%8C%C5%A1%C5%BE%20knjiga.pdf", p.glave!!["x-lina-ime"])
        assertEquals(64, p.glave!!["x-lina-zgostitev"]!!.length)
    }

    @Test fun napakeInNedosegljivost() {
        assertEquals(PosiljanjeDatoteke.Izid.Zavrnjeno("vsebina"), PosiljanjeDatoteke.poslji(Lazna(OdgovorLine.Napaka(415, "vsebina")), id, "a.pdf", byteArrayOf(1), podpisi))
        assertEquals(PosiljanjeDatoteke.Izid.Nedosegljiv, PosiljanjeDatoteke.poslji(Lazna(OdgovorLine.Nedosegljiva), id, "a.pdf", byteArrayOf(1), podpisi))
        assertEquals(PosiljanjeDatoteke.Izid.Zavrnjeno("velikost"), PosiljanjeDatoteke.poslji(Lazna(OdgovorLine.Nedosegljiva), id, "a.pdf", ByteArray(0), podpisi))
        assertEquals(PosiljanjeDatoteke.Izid.Zavrnjeno("podpis"), PosiljanjeDatoteke.poslji(Lazna(OdgovorLine.Nedosegljiva), id, "a.pdf", byteArrayOf(1), { _, _, _, _ -> null }))
    }

    @Test fun zipDo50MbInCelaPot() {
        val ok = OdgovorLine.Ok("{\"sprejeto\":true,\"ime\":\"a-1-p.zip\",\"pot\":\"/srv/lina/prejete-datoteke/a-1-p.zip\"}")
        val b = ByteArray(PosiljanjeDatoteke.NAJVEC_BAJTOV + 1)
        assertEquals(PosiljanjeDatoteke.Izid.Poslano("a-1-p.zip", "/srv/lina/prejete-datoteke/a-1-p.zip"), PosiljanjeDatoteke.poslji(Lazna(ok), id, "p.ZIP", b, podpisi))
        assertEquals(PosiljanjeDatoteke.Izid.Zavrnjeno("velikost"), PosiljanjeDatoteke.poslji(Lazna(ok), id, "p.pdf", b, podpisi))
        assertEquals(PosiljanjeDatoteke.Izid.Zavrnjeno("velikost"), PosiljanjeDatoteke.poslji(Lazna(ok), id, "p.zip", ByteArray(PosiljanjeDatoteke.NAJVEC_BAJTOV_ZIP + 1), podpisi))
    }

    /** Lina v Windowsu: v JSON sta povratni posevnici ubezani; brez cele poti orodje ZIP-a ne odpre. */
    @Test fun celaPotIzWindowsa() {
        fun pot(json: String) = (PosiljanjeDatoteke.poslji(Lazna(OdgovorLine.Ok("{\"sprejeto\":true,\"ime\":\"ab-1-koda.zip\",\"pot\":$json}")), id, "koda.zip", byteArrayOf(1), podpisi) as PosiljanjeDatoteke.Izid.Poslano).pot
        assertEquals("C:\\Users\\Žiga\\AppData\\Local\\Lina\\prejete-datoteke\\ab-1-koda.zip",
            pot("\"C:\\\\Users\\\\Žiga\\\\AppData\\\\Local\\\\Lina\\\\prejete-datoteke\\\\ab-1-koda.zip\""))
        assertEquals("/srv/lina/prejete-datoteke/ab-1-koda.zip", pot("\"/srv/lina/prejete-datoteke/ab-1-koda.zip\""))
        // kar ni absolutna pot ali bi pokvarilo besedilo naloge, ostane samo ime
        for (slaba in listOf("null", "5", "\"\"", "\"koda.zip\"", "\"C:koda.zip\"", "\"/a\\nb.zip\"", "\"/a\\\"b.zip\"", "\"C:\\\\a\\u0000b\"", "\"/${"p".repeat(PosiljanjeDatoteke.NAJVEC_POTI)}\""))
            assertEquals(null, pot(slaba), slaba)
        assertEquals(PosiljanjeDatoteke.Izid.Zavrnjeno("odgovor"), PosiljanjeDatoteke.poslji(Lazna(OdgovorLine.Ok("ni json")), id, "a.pdf", byteArrayOf(1), podpisi))
    }

    @Test fun enNeuspehUstaviNalogo() {
        val p = PosiljanjeDatoteke.Izid.Poslano("a"); val z = PosiljanjeDatoteke.Izid.Zavrnjeno("vsebina")
        assertEquals(null, PosiljanjeDatoteke.prviNeuspeh(emptyList()))
        assertEquals(null, PosiljanjeDatoteke.prviNeuspeh(listOf(p, p)))
        assertEquals(z, PosiljanjeDatoteke.prviNeuspeh(listOf(p, z, PosiljanjeDatoteke.Izid.Nedosegljiv)))
    }
}
