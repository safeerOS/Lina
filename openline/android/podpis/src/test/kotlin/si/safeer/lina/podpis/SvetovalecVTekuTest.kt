package si.safeer.lina.podpis

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

/** Vprasanje svetovalcu prezivi nov zaslon in smrt procesa, lastnikove ustavitve pa ne. */
class SvetovalecVTekuTest {
    private class Disk(var vsebina: String? = null) : SvetovalecVTeku.Zapis {
        override fun preberi() = vsebina
        override fun shrani(zapis: String) { vsebina = zapis }
        override fun izbrisi() { vsebina = null }
    }
    private class Zaslon(var ziv: Boolean = true) : SvetovalecVTeku.Zaslon { override fun ziv() = ziv }

    private val disk = Disk()
    private val zaslon = Zaslon()
    private var ura = 1_000_000L
    private var izid: IzidSvetovalca = IzidSvetovalca.Odgovor("Bit je enota.")
    /** (id, oddano besedilo; null = prevzem, zapis na disku ob klicu). */
    private val klici = mutableListOf<Triple<String, String?, String?>>()
    private val vOzadju = mutableListOf<() -> Unit>()
    private var ustavljeno: () -> Boolean = { false }

    private fun proces() = SvetovalecVTeku(disk, { ura }, { v, b, u -> klici += Triple(v.id, b, disk.vsebina); ustavljeno = u; izid }) { vOzadju += it }
    private fun SvetovalecVTeku.vprasaj(vnos: String = "Kaj je bit?", kdo: SvetovalecVTeku.Zaslon = zaslon) = zacni(kdo, "a".repeat(64), vnos, true, "telo $vnos")
    private fun ozadje() = vOzadju.toList().also { vOzadju.clear() }.forEach { it() }

    @Test
    fun `nov zaslon prevzame isto vprasanje in isti odgovor`() {
        val p = proces()
        val prvi = p.vprasaj()
        assertNull(p.cakajoce(), "dokler zaslon caka, vprasanje ni prosto")
        p.opusti(zaslon)
        val v = p.cakajoce()!!
        assertEquals(Triple("Kaj je bit?", true, "a".repeat(64)), Triple(v.vnos, v.glas, v.odtis))
        assertTrue(p.jeOddano("Kaj je bit?") && !p.jeOddano("Kaj je zlog?"))
        val nov = Zaslon()
        assertSame(prvi, p.vprasaj(kdo = nov))
        assertNull(p.cakajoce())
        ozadje()
        assertEquals(izid, prvi.izid.getNow(null))
        assertEquals(1, klici.size, "eno vprasanje, ena oddaja")
        // odgovor, ki je prisel, ko zaslona ni bilo, pocaka
        nov.ziv = false
        assertEquals(v, p.cakajoce(), "zaslon v zapiranju")
        assertEquals(izid, p.vprasaj().izid.getNow(null))
        p.zakljuci("Kaj je bit?", napaka = false)
        assertNull(p.cakajoce()); assertNull(disk.vsebina)
        p.vprasaj(); ozadje()
        assertNotEquals(klici[0].first, klici[1].first, "po prevzemu je isto besedilo novo vprasanje")
    }

    @Test
    fun `po smrti procesa se isti id samo prebere, en dan`() {
        proces().vprasaj()
        ozadje()
        val (id, telo, obKlicu) = klici.single()
        assertEquals("telo Kaj je bit?", telo)
        assertTrue(id in obKlicu!!, "zapis je na disku pred oddajo")
        ura += 23 * 3_600_000L
        val nov = proces()
        assertEquals(id, nov.cakajoce()?.id)
        nov.vprasaj(); ozadje()
        assertEquals(id to null, klici.last().let { it.first to it.second }, "brez ponovne oddaje")
        ura += 2 * 3_600_000L
        proces().let { assertNull(it.cakajoce()); assertNull(disk.vsebina, "izteklo se izbrise") }
        disk.vsebina = "ni json"
        assertNull(proces().cakajoce())
        val zaprt = SvetovalecVTeku(object : SvetovalecVTeku.Zapis {
            override fun preberi() = error("Keystore"); override fun shrani(zapis: String) = error("Keystore"); override fun izbrisi() = error("Keystore")
        }, { ura }, { _, _, _ -> izid }) { it() }
        assertEquals(izid, zaprt.vprasaj().izid.getNow(null), "brez shrambe vprasanje se vedno dela")
    }

    @Test
    fun `ustavitev sprosti zaslon takoj in izbrise zapis`() {
        val p = proces()
        var nepotrjenih = 0
        p.obNepotrjeni = { nepotrjenih++ }
        val c = p.vprasaj()
        p.ustavi()
        assertEquals(IzidSvetovalca.Ustavljen, c.izid.getNow(null), "brez cakanja na racunalnik")
        assertNull(disk.vsebina); assertNull(p.cakajoce())
        izid = IzidSvetovalca.UstavitevNepotrjena
        ozadje()
        assertTrue(ustavljeno(), "nit na racunalnik poslje ustavitev")
        assertEquals(1, nepotrjenih, "lastnik izve pozneje")
        izid = IzidSvetovalca.Ustavljen
        p.vprasaj(); p.ustavi(); ozadje()
        assertEquals(1, nepotrjenih)
    }

    @Test
    fun `ustavitev izbrise tudi prekinjeno vprasanje, na katero ne caka nihce`() {
        izid = IzidSvetovalca.Prekinjen
        val p = proces()
        p.vprasaj(); ozadje(); p.zakljuci("Kaj je bit?", napaka = true)
        assertEquals("Kaj je bit?", p.cakajoce()?.vnos, "za ponovitev")
        p.ustavi()
        assertNull(p.cakajoce()); assertNull(disk.vsebina)
    }

    @Test
    fun `novo vprasanje ustavi staro`() {
        val p = proces()
        val staro = p.vprasaj()
        val novo = p.vprasaj("Kaj je zlog?")
        assertEquals(IzidSvetovalca.Ustavljen, staro.izid.getNow(null))
        assertFalse(novo.izid.isDone)
        assertEquals("Kaj je zlog?", proces().cakajoce()?.vnos)
    }

    @Test
    fun `samo prekinjeno vprasanje brez odgovora ostane za ponovitev`() {
        fun poObratu(i: IzidSvetovalca, napaka: Boolean): Boolean {
            izid = i
            val p = proces()
            p.vprasaj(); ozadje()
            p.zakljuci("Kaj je bit?", napaka)
            return p.jeOddano("Kaj je bit?").also { p.zakljuci("Kaj je bit?", false) }
        }
        assertTrue(poObratu(IzidSvetovalca.Prekinjen, napaka = true))
        assertFalse(poObratu(IzidSvetovalca.Prekinjen, napaka = false), "odgovorili so mozgani na telefonu")
        for (i in listOf(IzidSvetovalca.Nedosegljiv, IzidSvetovalca.Razlog("x"), IzidSvetovalca.BrezOdgovora)) assertFalse(poObratu(i, napaka = true), "$i")
        // prevzet obrat, ki do svetovalca ni prisel, se ob naslednjem zagonu ne ponovi
        proces().vprasaj()
        proces().let { it.cakajoce(); it.zakljuci("Kaj je zlog?", false); assertTrue(it.jeOddano("Kaj je bit?"), "tuj obrat"); it.zakljuci("Kaj je bit?", true) }
        assertNull(disk.vsebina)
    }

    @Test
    fun `sesutje poti je nedosegljiv racunalnik`() {
        val p = SvetovalecVTeku(disk, { ura }, { _, _, _ -> error("Keystore") }) { it() }
        assertEquals(IzidSvetovalca.Nedosegljiv, p.vprasaj().izid.getNow(null))
    }
}
