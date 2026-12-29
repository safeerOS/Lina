package si.safeer.lina.samostojna.live

/**
 * Razpoznava govora ene zvocne seje lupine. Vklopi jo SAMO telefonov lastni prehod: seja racunalnika mimo stikala v telefonu klicateljevega
 * glasu ne sme poslati Googlu. Po [zapri] se ne zazene vec (okvir z vticnice lahko pride pozno).
 */
class RazpoznavaSeje(motor: VodenjeRazpoznave.Motor?, lokalna: Boolean, private val poslji: (String) -> Unit) {
    private val vodenje = motor?.takeIf { lokalna }?.let { VodenjeRazpoznave(it, poslji) }
    private var zaprta = false

    @Synchronized
    fun zvok(okvir: ByteArray) { vodenje?.zvok(okvir) }

    @Synchronized
    fun ukaz(vklop: Boolean) {
        when {
            !vklop -> vodenje?.izklopi()
            vodenje != null && !zaprta -> vodenje.vklopi()
            else -> poslji(GovorLupine.sporocilo(GovorLupine.Stanje.ODPOVED, GovorLupine.MANJKA))
        }
    }

    @Synchronized
    fun zapri() {
        zaprta = true
        vodenje?.izklopi()
    }
}
