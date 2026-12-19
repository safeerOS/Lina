package si.safeer.lina.samostojna

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Pregled 867517b9, 6: tuja povezava (napacen state) se prezre; nasa z napako Googla je nas odgovor (pokaze se napaka). */
class GoogleOAuthPovezava867517b9Test {
    private val pot = GoogleOAuth.SHEMA + ":/oauth2redirect"

    @Test
    fun `nas odgovor samo z ujemajocim state, tudi ob napaki Googla`() {
        assertTrue(GoogleOAuth.jeNasOdgovor("$pot?state=abc&error=access_denied", "abc"))
        assertNull(GoogleOAuth.kodaIzPovezave("$pot?state=abc&error=access_denied", "abc"))
        assertFalse(GoogleOAuth.jeNasOdgovor("$pot?state=tuj&code=x", "abc"))
        assertFalse(GoogleOAuth.jeNasOdgovor("${GoogleOAuth.SHEMA}:/drugo?state=abc&code=x", "abc"))
        assertEquals("x", GoogleOAuth.kodaIzPovezave("$pot?state=abc&code=x", "abc"))
    }
}
