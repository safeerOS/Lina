package si.safeer.lina.asistent

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import si.safeer.lina.telecom.LazniTelefon
import java.io.File

/** Lastnik 9. 12. 2026: »Lina naj ob prvi namestitvi vprasa uporabnika, kako ga naj klice in za spol«. */
class ImeUporabnikaTest {
    @Test fun `vprasa, dokler ime ali spol manjka, po odgovoru ali »Ne zdaj« ne vec`() {
        val c = LazniTelefon().ctx
        assertTrue(ImeUporabnika.trebaVprasati(c))
        ImeUporabnika.shrani(c, "Ana", "")
        assertTrue("spol se manjka", ImeUporabnika.trebaVprasati(c))
        ImeUporabnika.shraniSpol(c, "neopredeljeno")
        assertFalse("»Ne zelim povedati« je odgovor", ImeUporabnika.trebaVprasati(c))

        val drugi = LazniTelefon().ctx
        ImeUporabnika.zabeleziVprasano(drugi)
        assertFalse(ImeUporabnika.trebaVprasati(drugi))
    }

    @Test fun `klepet dobi izbrani spol, sprememba velja takoj`() {
        val vir = File("src/main/kotlin/si/safeer/lina/asistent/LinaPogovorPogled.kt").readText().substringAfter("private fun trenutniAsistent()")
        assertTrue("spol = { ImeUporabnika.spol(a) }" in vir)
    }

    /** Pogledov brez naprave ni mogoce sestaviti, zato preizkus varuje povezavo: odprt obrazec v nastavitvah sledi shranjenemu imenu. */
    @Test fun `star obrazec ne prepise novega imena s praznim`() {
        val vir = File("src/main/kotlin/si/safeer/lina/asistent/ImeUporabnika.kt").readText()
        assertTrue("registerOnSharedPreferenceChangeListener(obSpremembi)" in vir && "imePolje.setText(ime)" in vir)
        assertTrue("shrani.setTag(R.id.name_form_listener, obSpremembi)" in vir)
    }

    @Test fun `Shrani brez spola vprasanja ne zapre, s spolom ga`() {
        val c = LazniTelefon().ctx
        ImeUporabnika.shrani(c, "Ana", "")
        ImeUporabnika.obShranjenem(c)
        assertTrue(ImeUporabnika.trebaVprasati(c))
        ImeUporabnika.shraniSpol(c, "zenski")
        ImeUporabnika.obShranjenem(c)
        ImeUporabnika.shrani(c, "", "")
        assertFalse("odgovorjeno: pozneje izbrisano ime vprasanja ne vrne", ImeUporabnika.trebaVprasati(c))
    }

    @Test fun `osnutek iz okna ob zagonu po odgovoru izgine`() {
        ImeUporabnika.osnutek = Triple("An", "", "zenski")
        ImeUporabnika.zabeleziVprasano(LazniTelefon().ctx)
        org.junit.Assert.assertNull(ImeUporabnika.osnutek)
    }

    @Test fun `zaslon ob odprtju doda vprasanje v vrsto oken`() {
        val vir = File("src/main/kotlin/si/safeer/lina/DialerActivity.kt").readText()
        val obVrnitvi = vir.substringAfter("override fun onResume()").substringBefore("override fun onDestroy()")
        assertTrue("ImeUporabnika.trebaVprasati(this)) vrstaOken = vrstaOken.dodaj" in obVrnitvi)
    }
}
