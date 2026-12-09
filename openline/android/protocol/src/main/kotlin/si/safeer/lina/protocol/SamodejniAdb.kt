package si.safeer.lina.protocol

/**
 * Lastnik 9. 12. 2026 (»Da«): stikalo, s katerim Lina po ponovnem zagonu telefona na Wi-Fi sama vklopi brezzicno odpravljanje
 * napak in zazene zvocnega pomocnika. Dovoljenje WRITE_SECURE_SETTINGS si podeli enkrat prek lastne seznanitve ADB, ko uporabnik
 * stikalo vklopi. Privzeto izklopljeno (Lina si s tem sama odpre dostop lupine). Brez Wi-Fi Android brezzicnega ADB ne dovoli:
 * to ostaja meja brez korena. Android ga drzi vklopljenega samo v omrezju, ki ga je uporabnik ze potrdil.
 */
object SamodejniAdb {
    const val DOVOLJENJE = "android.permission.WRITE_SECURE_SETTINGS"
    const val NASTAVITEV = "adb_wifi_enabled"

    enum class Dejanje { NIC, VKLOPI_BREZZICNO, ZAZENI_POMOCNIKA }

    /** Pomocnik, ki ze tece (morda med klicem), se ne zaganja znova. */
    fun odloci(vklop: Boolean, imaDovoljenje: Boolean, naWifi: Boolean, brezzicno: Boolean, pomocnikTece: Boolean): Dejanje = when {
        !vklop || !imaDovoljenje || !naWifi || pomocnikTece -> Dejanje.NIC
        !brezzicno -> Dejanje.VKLOPI_BREZZICNO
        else -> Dejanje.ZAZENI_POMOCNIKA
    }

    private val PAKET = Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$")

    /** Ime paketa gre v ukaz lupine: samo veljavno ime, nic drugega. */
    fun ukazDovoljenja(paket: String, podeli: Boolean): String {
        require(PAKET.matches(paket)) { "neveljavno ime paketa" }
        return "pm ${if (podeli) "grant" else "revoke"} $paket $DOVOLJENJE"
    }
}
