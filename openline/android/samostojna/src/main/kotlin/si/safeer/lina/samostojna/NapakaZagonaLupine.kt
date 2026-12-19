package si.safeer.lina.samostojna

/**
 * Razvrstitev napake pri zagonu lupine (ShellLauncher.launch). Iskanje naslova brezzicnega odpravljanja napak, ki preteče
 * (InterruptedException »Timed out while trying to find a valid host address and port«), je PRICAKOVANO stanje (naslov ni
 * dosegljiv), ne napaka programa: prej je bilo zapisano z E/ in sledjo sklada ter javljeno kot »shell_did_not_start«
 * (dnevnik S25 12. 12. 2026 19:28, E0g tocka 1).
 */
object NapakaZagonaLupine {
    const val NEDOSEGLJIV = "wireless_unreachable"
    const val NI_ZAGNALA = "shell_did_not_start"

    fun jePotekIskanja(e: Throwable): Boolean =
        e is InterruptedException && e.message.orEmpty().contains("Timed out", ignoreCase = true)

    fun oznaka(e: Throwable): String = if (jePotekIskanja(e)) NEDOSEGLJIV else NI_ZAGNALA
}
