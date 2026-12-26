package si.safeer.lina.asistent

import android.content.Context
import android.content.SharedPreferences
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyBoolean
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import si.safeer.lina.R
import si.safeer.lina.podpis.IzidSvetovalca
import si.safeer.lina.podpis.NalogaLine
import si.safeer.lina.podpis.OddanoVprasanje
import si.safeer.lina.podpis.SvetovalecVTeku
import si.safeer.lina.samostojna.NAPAKA_USTAVLJENO
import si.safeer.lina.samostojna.OdgovorSvetovalca
import si.safeer.lina.samostojna.PonudnikOdjemalec
import si.safeer.lina.samostojna.Rezultat
import si.safeer.lina.samostojna.Sporocilo
import si.safeer.lina.samostojna.VprasanjeSvetovalcu
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class SvetovalecTelefonTest {
    /** Nastavitve v pomnilniku; [AsistentShramba] v njih najde en seznanjen racunalnik. */
    private val nastavitve = mutableMapOf<String, Any?>("naslov" to "192.168.1.10", "vrata" to 47821, "odtis" to "a".repeat(64))
    private val a = mock(Context::class.java).also { c ->
        `when`(c.getString(anyInt())).thenAnswer { k -> "niz ${k.getArgument<Int>(0)}" }
        `when`(c.getString(anyInt(), any())).thenAnswer { k -> "niz ${k.getArgument<Int>(0)}: ${k.getArgument<Any>(1)}" }
        val urejanje = mock(SharedPreferences.Editor::class.java)
        `when`(urejanje.putString(anyString(), any())).thenAnswer { k -> nastavitve[k.getArgument(0)] = k.getArgument(1); urejanje }
        `when`(urejanje.putBoolean(anyString(), anyBoolean())).thenAnswer { k -> nastavitve[k.getArgument(0)] = k.getArgument(1); urejanje }
        `when`(urejanje.putInt(anyString(), anyInt())).thenReturn(urejanje)
        `when`(urejanje.remove(anyString())).thenReturn(urejanje)
        `when`(urejanje.commit()).thenReturn(true)
        val n = mock(SharedPreferences::class.java)
        `when`(n.getString(anyString(), any())).thenAnswer { k -> nastavitve[k.getArgument<String>(0)] ?: k.getArgument(1) }
        `when`(n.getInt(anyString(), anyInt())).thenAnswer { k -> nastavitve[k.getArgument<String>(0)] ?: k.getArgument(1) }
        `when`(n.getBoolean(anyString(), anyBoolean())).thenAnswer { k -> nastavitve[k.getArgument<String>(0)] ?: k.getArgument(1) }
        `when`(n.edit()).thenReturn(urejanje)
        `when`(c.getSharedPreferences(any(), anyInt())).thenReturn(n)
        `when`(c.applicationContext).thenReturn(c)
    }
    private val disk = object : SvetovalecVTeku.Zapis {
        var vsebina: String? = null
        override fun preberi() = vsebina
        override fun shrani(zapis: String) { vsebina = zapis }
        override fun izbrisi() { vsebina = null }
    }
    private val vprasanja = ArrayList<Pair<OddanoVprasanje, String?>>()
    private val risanja = ArrayList<Boolean>()
    private var nepotrjenih = 0

    /** [izid] tece na klicateljevi niti: odgovor je ze tu, ko ga ovoj zacne cakati. */
    private fun proces(ozadje: (() -> Unit) -> Unit = { it() }, izid: (ustavljeno: () -> Boolean) -> IzidSvetovalca) =
        SvetovalecVTeku(disk, { 1_000L }, { v, b, u -> vprasanja += v to b; izid(u) }, ozadje)
    private fun telefon(p: SvetovalecVTeku, ziv: () -> Boolean = { true }): SvetovalecTelefon {
        lateinit var t: SvetovalecTelefon
        t = SvetovalecTelefon(a, ziv, { nepotrjenih++ }, p) { risanja += t.caka }
        return t
    }
    private fun SvetovalecTelefon.vprasaj(vnos: String = "Kaj je bit?", glas: Boolean = false): OdgovorSvetovalca { zacni(obrat(vnos, glas)); return vprasaj("telo") }

    @Test fun `vsak izid ima svoje besedilo`() {
        fun ni(i: IzidSvetovalca) = telefon(proces { i }).let { t -> t.vprasaj().also { t.zakljuci("Kaj je bit?", napaka = false) } }
        fun niz(id: Int) = OdgovorSvetovalca.Ni("niz $id")
        assertEquals(OdgovorSvetovalca.Besedilo("Enota."), ni(IzidSvetovalca.Odgovor("Enota.")))
        assertEquals(OdgovorSvetovalca.Ustavljeno, ni(IzidSvetovalca.Ustavljen))
        assertEquals(OdgovorSvetovalca.Ustavljeno, ni(IzidSvetovalca.UstavitevNepotrjena))
        assertEquals(niz(R.string.advisor_none), ni(IzidSvetovalca.NiSvetovalca))
        assertEquals("503 in brez povezave: poskusi pozneje, ne »svetovalca ni«", niz(R.string.advisor_unreachable), ni(IzidSvetovalca.Nedosegljiv))
        assertEquals(niz(R.string.advisor_unreachable), telefon(proces { error("vrata") }).vprasaj())
        assertEquals(niz(R.string.advisor_refused), ni(IzidSvetovalca.Zavrnjen))
        assertEquals(niz(R.string.advisor_silent), ni(IzidSvetovalca.BrezOdgovora))
        assertEquals(niz(R.string.builds_need_warning), ni(IzidSvetovalca.NiPotrditve))
        assertEquals(niz(R.string.advisor_invalid), ni(IzidSvetovalca.Neveljaven))
        assertEquals(niz(R.string.advisor_interrupted), ni(IzidSvetovalca.Prekinjen))
        // znan razlog v jeziku telefona, neznan ali brez kode v jeziku racunalnika
        for ((koda, id) in mapOf("niPrislo" to R.string.advisor_lost, "predolgo" to R.string.advisor_too_long, "zaseden" to R.string.advisor_busy,
            "ustavljeno" to R.string.advisor_stopped_there, "ustavljenoVse" to R.string.advisor_stopped_there, "napaka" to R.string.advisor_silent))
            assertEquals(koda, niz(id), ni(IzidSvetovalca.Razlog("The advisor …", koda)))
        for (koda in listOf(null, "novaKoda")) assertEquals(OdgovorSvetovalca.Ni("Naročnina je porabljena."), ni(IzidSvetovalca.Razlog("Naročnina je porabljena.", koda)))
    }

    @Test fun `ustavi sprosti obrat takoj, naslednji gre spet na racunalnik`() {
        val racunalnik = ArrayList<() -> Unit>()
        var ustavljeno = false
        val t = telefon(proces({ racunalnik += it }) { u -> ustavljeno = u(); IzidSvetovalca.UstavitevNepotrjena })
        val odgovor = CompletableFuture<OdgovorSvetovalca>()
        thread { odgovor.complete(t.vprasaj()) }
        while (!t.caka) Thread.sleep(5)
        assertFalse(odgovor.isDone)
        t.ustavi()
        // nit, ki bere racunalnik, se ni niti zacela
        assertEquals(OdgovorSvetovalca.Ustavljeno, odgovor.get(5, TimeUnit.SECONDS))
        assertFalse(t.caka)
        assertEquals("»Ustavi« se pokaze in izgine", listOf(true, false, false), risanja.sortedDescending())
        racunalnik.single()()
        assertTrue(ustavljeno)
        assertEquals("lastnik izve, da racunalnik morda se dela", 1, nepotrjenih)
        val drugo = telefon(proces { IzidSvetovalca.Odgovor("Enota.") })
        drugo.ustavi()
        assertEquals(OdgovorSvetovalca.Besedilo("Enota."), drugo.vprasaj(glas = true))
        assertTrue(vprasanja.last().first.glas)
    }

    @Test fun `ustavi velja tudi za obrat, ki se caka v vrsti`() {
        val t = telefon(proces { IzidSvetovalca.Odgovor("Enota.") })
        val vVrsti = t.obrat("Kaj je bit?", false)
        t.ustavi()
        t.zacni(vVrsti)
        assertEquals(OdgovorSvetovalca.Ustavljeno, t.vprasaj("telo"))
        assertTrue("racunalnik vprasanja ne dobi", vprasanja.isEmpty())
        assertEquals("naslednji obrat ni ustavljen", OdgovorSvetovalca.Besedilo("Enota."), t.vprasaj())
    }

    @Test fun `nov zaslon prevzame vprasanje starega, stara nit pa se sprosti`() {
        val racunalnik = ArrayList<() -> Unit>()
        val p = proces({ racunalnik += it }) { IzidSvetovalca.Odgovor("Enota.") }
        val star = telefon(p)
        val odgovor = CompletableFuture<OdgovorSvetovalca>()
        thread { odgovor.complete(star.vprasaj(glas = true)) }
        while (!star.caka) Thread.sleep(5)
        assertNull("dokler zaslon caka", telefon(p).cakajoce())
        star.odklopi()
        assertEquals("brez odgovora: na unicenem zaslonu ga nihce ne bere", OdgovorSvetovalca.Ustavljeno, odgovor.get(5, TimeUnit.SECONDS))
        val nov = telefon(p)
        val v = nov.cakajoce()!!
        assertEquals("Kaj je bit?" to true, v.vnos to v.glas)
        racunalnik.single()()
        assertEquals(OdgovorSvetovalca.Besedilo("Enota."), nov.vprasaj(v.vnos, v.glas))
        assertEquals("oddano enkrat", listOf(v.id to "telo"), vprasanja.map { it.first.id to it.second })
        nov.zakljuci(v.vnos, napaka = false)
        assertNull(disk.vsebina)
    }

    @Test fun `zaslon svojega prekinjenega vprasanja ne ponavlja sam, lastnikova ponovitev ga prevzame`() {
        val t = telefon(proces { if (vprasanja.size == 1) IzidSvetovalca.Prekinjen else IzidSvetovalca.Odgovor("Enota.") })
        t.vprasaj()
        t.zakljuci("Kaj je bit?", napaka = true)
        assertNull(t.cakajoce())
        assertEquals(OdgovorSvetovalca.Besedilo("Enota."), t.vprasaj())
        assertEquals("isti id, brez ponovne oddaje", listOf("telo", null), vprasanja.map { it.second })
        assertEquals(1, vprasanja.map { it.first.id }.toSet().size)
    }

    /** Vrstni red mozganov, kot ga sestavi LinaPogovorPogled.trenutniAsistent. */
    @Test fun `lokalni model ima prednost pred rezervo, prevzeto vprasanje pred vsemi`() {
        nastavitve["samodejni_preklop"] = true
        fun model(r: Rezultat) = object : PonudnikOdjemalec { override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String) = r }
        val brezKljuca = Rezultat.Napaka(null, "Manjka kljuc")
        val p = proces { IzidSvetovalca.Odgovor("Enota.") }
        fun odgovori(t: SvetovalecTelefon, lokalni: Rezultat): Rezultat {
            t.zacni(t.obrat("Kaj je bit?", false))
            val m = t.ovij(zLokalnimModelom(a, model(brezKljuca), model(lokalni)))
            (m as si.safeer.lina.samostojna.NalogaObrata).nastaviNalogo(si.safeer.lina.samostojna.IzbiraMozganov.razvrsti("Kaj je bit?"))
            return m.poslji(listOf(Sporocilo("user", "Kaj je bit?")), "")
        }
        assertTrue(LokalniGgufShramba.samodejniPreklop(a))
        val lokalno = odgovori(telefon(p), Rezultat.Besedilo("Lokalno.")) as Rezultat.Besedilo
        assertTrue(lokalno.besedilo, lokalno.besedilo.startsWith("Lokalno.") && vprasanja.isEmpty())
        assertEquals("lokalni odpove", "Enota.", (odgovori(telefon(p), brezKljuca) as Rezultat.Besedilo).besedilo.substringBefore("\n"))
        // vprasanje je oddano, zaslon se je zamenjal: lokalni model ga ne prehiti
        assertEquals("Enota.", (odgovori(telefon(p), Rezultat.Besedilo("Lokalno.")) as Rezultat.Besedilo).besedilo.substringBefore("\n"))
        assertEquals(1, vprasanja.size)
    }

    @Test fun `rezerva je privzeto vklopljena, svetovalec prvi pa ne`() {
        assertTrue(AsistentkaShramba(a).svetovalecRezerva())
        assertFalse(AsistentkaShramba(a).svetovalecPrvi())
    }

    @Test fun `meja vprasanja je meja podpisanega sporocila`() = assertEquals(NalogaLine.NAJVEC_ZNAKOV, VprasanjeSvetovalcu.NAJVEC_ZNAKOV)

    /** Vsebina je zasebna: zunaj varnostne kopije in prenosa na drug telefon, brez sledi po prevzemu. */
    @Test fun `zapis je v mapi brez varnostne kopije in po prevzemu izgine`() {
        val brezKopije = java.nio.file.Files.createTempDirectory("brez-kopije").toFile()
        `when`(a.noBackupFilesDir).thenReturn(brezKopije)
        val z = SvetovalecSkupni.Datoteka(a)
        assertNull(z.preberi())
        z.shrani("Kaj je bit?")
        assertEquals(listOf("vprasanje_svetovalcu"), brezKopije.list()!!.toList())
        assertEquals("Kaj je bit?", z.preberi())
        z.izbrisi()
        assertEquals(emptyList<File>(), brezKopije.listFiles()!!.toList())
    }
}
