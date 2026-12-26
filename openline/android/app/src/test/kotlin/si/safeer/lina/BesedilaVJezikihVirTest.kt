package si.safeer.lina

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Izbira »ce anglesko, sicer slovensko« v kodi pokaze slovenscino uporabniku v nemscini, spanscini, francoscini in italijanscini:
 * besedila sodijo v res/values*. Da ima vsak niz vseh sest jezikov z enakimi ostevilcenimi mesti, preverja tests/test_prevodi.py.
 */
class BesedilaVJezikihVirTest {
    private val izbira = Regex("""\blanguage\s*==\s*"en"|\bif\s*\(\s*!?\s*(en|jeEn)\s*[)&|]""")

    // jezik navodil drugemu modelu (samostojna), ne besedila v pogledu
    private val navodiloModelu = """en = { a.resources.configuration.locales[0]?.language == "en" },"""

    @Test fun `koda ne izbira besedila po jeziku`() {
        val zadetki = File("src/main/kotlin").walk().filter { it.extension == "kt" }.flatMap { f ->
            f.readLines().mapIndexedNotNull { i, v -> if (izbira.containsMatchIn(v) && v.trim() != navodiloModelu) "${f.name}:${i + 1}" else null }
        }.toList()
        assertEquals("izbira besedila po jeziku (${zadetki.size}): $zadetki", 0, zadetki.size)
        val pogovor = File("src/main/kotlin/si/safeer/lina/asistent/LinaPogovorPogled.kt").readText()
        assertEquals("samo jezik navodila pregledovalcu", 1, pogovor.split(navodiloModelu).size - 1)
        val mozgani = pogovor + File("src/main/kotlin/si/safeer/lina/asistent/SvetovalecTelefon.kt").readText()
        for (niz in listOf("local_answered_offline_fmt", "local_models_together_fmt")) {
            assertTrue(niz, Regex("""oznaka = \{ (\w+, \w+ -> )?a\.getString\(R\.string\.$niz, """).containsMatchIn(mozgani))
        }
    }

    /** Dnevnik hrani »skrita številka« v slovenscini (berejo ga tudi datoteke klicev in racunalnik); prevede se sele ob prikazu. */
    @Test fun `pogledi klicev skrito stevilko pokazejo v jeziku uporabnika`() {
        for (pot in listOf("asistent/PovzetekKlicevPogled.kt", "asistent/LinaKlicPogled.kt", "telecom/ObvestiloKlicaLine.kt")) {
            val k = File("src/main/kotlin/si/safeer/lina/$pot").readText()
            assertTrue(pot, Regex("""stevilkaZaPrikaz\(\w+\.stevilka, \w+\.getString\(R\.string\.home_hidden_number\)\)""").containsMatchIn(k))
            assertTrue("$pot: surova stevilka v besedilu", !Regex("""\$\{\w+\.stevilka|\+ \w+\.stevilka|\.stevilka\.ifBlank""").containsMatchIn(k))
        }
        assertTrue("zapis ostane", File("src/main/kotlin/si/safeer/lina/telecom/GatewayInCallService.kt").readText().contains("numberOf(call).ifBlank { \"skrita številka\" }"))
    }
}
