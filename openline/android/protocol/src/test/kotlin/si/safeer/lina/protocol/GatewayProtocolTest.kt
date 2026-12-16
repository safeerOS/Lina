package si.safeer.lina.protocol

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class GatewayProtocolTest {
    @Test
    fun `parses a call action command`() {
        val result = GatewayCommandParser.parse(
            """{"type":"command","commandId":"cmd-1","callId":"call-1","action":"answer","payload":{}}""",
        )

        val success = assertIs<CommandParseResult.Success>(result)
        assertEquals("cmd-1", success.command.commandId)
        assertEquals(CommandAction.ANSWER, success.command.action)
        assertEquals("call-1", success.command.callId)
    }

    @Test
    fun `dial requires a number in payload`() {
        val result = GatewayCommandParser.parse(
            """{"type":"command","commandId":"cmd-2","callId":"call-2","action":"dial","payload":{}}""",
        )

        assertEquals(CommandParseResult.Error("number_required"), result)
    }

    @Test
    fun `dtmf validates digits`() {
        val result = GatewayCommandParser.parse(
            """{"type":"command","commandId":"cmd-3","callId":"call-1","action":"dtmf","payload":{"digits":"12X#"}}""",
        )

        assertEquals(CommandParseResult.Error("invalid_dtmf_digits"), result)
    }

    @Test
    fun `rejects malformed scalar fields without throwing`() {
        val result = GatewayCommandParser.parse(
            """{"type":{"bad":true},"commandId":"cmd-4","callId":"call-1","action":"answer"}""",
        )

        assertEquals(CommandParseResult.Error("missing_message_type"), result)
    }

    @Test
    fun `maps android call states`() {
        assertEquals(GatewayCallState.RINGING, CallStateMapper.fromAndroidState(2))
        assertEquals(GatewayCallState.ACTIVE, CallStateMapper.fromAndroidState(4))
        assertEquals(GatewayCallState.DISCONNECTED, CallStateMapper.fromAndroidState(7))
        assertEquals(GatewayCallState.UNKNOWN, CallStateMapper.fromAndroidState(999))
    }

    @Test
    fun linaGlasSporociloInPokvarjenVhod() {
        // 16. 12. 2026: racunalnik javi, ali ima glas za klice s telefona; vse drugo (tudi ukaz) ni to sporocilo
        kotlin.test.assertEquals(true, LinaGlasSporocilo.razberi("""{"type":"lina.glas","glas":true}"""))
        kotlin.test.assertEquals(false, LinaGlasSporocilo.razberi("""{"type":"lina.glas","glas":false}"""))
        for (s in listOf("{", "", "[]", """{"type":"lina.glas"}""", """{"type":"lina.glas","glas":"true"}""", """{"type":"command","glas":true}""", """{"glas":true}""")) {
            kotlin.test.assertNull(LinaGlasSporocilo.razberi(s), s)
        }
    }

    @Test
    fun linaGlasSprejema() {
        // 16. 12. 2026 (lastnik): »Lina ne sprejema« - telefon zvoni uporabniku, tudi samostojna Lina se ne oglasi
        assertEquals(false, LinaGlasSporocilo.razberiSprejema("""{"type":"lina.glas","glas":true,"sprejema":false}"""))
        assertEquals(true, LinaGlasSporocilo.razberiSprejema("""{"type":"lina.glas","glas":true,"sprejema":true}"""))
        for (raw in listOf("""{"type":"lina.glas","glas":true}""", """{"type":"lina.glas","glas":true,"sprejema":"ne"}""", """{"type":"command","sprejema":false}""", "{")) {
            assertEquals<Boolean?>(null, LinaGlasSporocilo.razberiSprejema(raw), raw)
        }
    }
}
