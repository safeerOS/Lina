package si.safeer.lina.podpis

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Naloga 73: odgovor /agent-naloge racunalnika 0.2.15 (naloga 59: agent grok-ozadje, grok preimenovan) telefon sprejme. */
class Naloga73AgentiTest {
    private fun agent(id: String, ime: String) =
        """{"id":"$id","ime":"$ime","stanje":"pripravljen","vklopljen":true,"zacetniPoziv":true,"kanal":${id == "claude"}}"""

    // imena dobesedno iz racunalnika claude-naloge.ts OPIS_AGENTOV (veja lina-0215, zdruzitev 72)
    private val racunalnik0215 = listOf(
        "claude" to "Claude Code", "agy" to "Antigravity", "opencode" to "opencode (Gemini)", "kimi" to "Kimi", "pi" to "Pi",
        "grok" to "Grok Build (terminal)", "grok-ozadje" to "Grok Build (v ozadju)",
    )

    @Test
    fun `sedem agentov racunalnika 0215 - odgovor ni zavrzen in grok-ozadje je za izbiro`() {
        val s = AgentiLine.razcleni("""{"agenti":[${racunalnik0215.joinToString(",") { agent(it.first, it.second) }}],"naloge":[]}""")
        assertNotNull(s, "pred naloga 73 je telefon zavrgel ves odgovor (neznan agent, 7 > 6)")
        assertEquals(racunalnik0215.map { it.first }, s!!.agenti.map { it.id })
        assertTrue(s.agenti.filter { it.zaIzbiro && AgentiLine.imeUjema(it.id, it.ime) }.any { it.id == "grok-ozadje" })
        assertTrue(s.agenti.filter { it.zaIzbiro && AgentiLine.imeUjema(it.id, it.ime) }.any { it.id == "grok" })
    }

    @Test
    fun `ime grok - novo in prejsnje se ujemata, tuje ime ne`() {
        assertTrue(AgentiLine.imeUjema("grok", "Grok Build (terminal)"))
        assertTrue(AgentiLine.imeUjema("grok", "Grok Build"), "racunalnik pred 0.2.15")
        assertFalse(AgentiLine.imeUjema("grok-ozadje", "Grok Build"))
        assertFalse(AgentiLine.imeUjema("grok-ozadje", "Grok Build (terminal)"))
        assertEquals("grok-ozadje (Grok Build (v ozadju))", AgentiLine.prikazAgenta("grok-ozadje"))
    }
}
