package si.safeer.lina.asistent

import android.app.Activity
import android.app.AlertDialog
import android.app.KeyguardManager
import android.os.Bundle
import si.safeer.lina.R
import si.safeer.lina.pokaziVarno

/**
 * 0.2.44 V2: zaslon potrditve tveganega dejanja. Neizvozena aktivnost brez showWhenLocked: odpre se samo pri odklenjeni napravi, gumba
 * Dovoli in Zavrni sta na zaslonu Line, ne na obvestilu (obvestilo lahko sprozi vsaka aplikacija z dostopom do obvestil).
 * Besedilo sestavi koda (vrsta dejanja, aplikacija, cilj); zeton mora ustrezati cakajoci potrditvi.
 */
class PotrditevDejanjaActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val zeton = intent.getStringExtra(ObvestiloUpravljanja.ZETON_NAMEN)
        val ob = ObvestiloUpravljanja.aktivna.get()
        if (zeton == null || ob == null || ob.cakajocOpis.isEmpty()) { finish(); return }
        val odklenjena = !(getSystemService(KeyguardManager::class.java)?.isKeyguardLocked ?: true)
        AlertDialog.Builder(this)
            .setTitle(R.string.app_ctrl_confirm_screen_title)
            .setMessage(ob.cakajocOpis)
            .setCancelable(false)
            .setPositiveButton(R.string.app_ctrl_allow) { _, _ -> ob.odgovoriIzZaslona(zeton, true, odklenjena); finish() }
            .setNegativeButton(R.string.app_ctrl_deny) { _, _ -> ob.odgovoriIzZaslona(zeton, false, odklenjena); finish() }
            .pokaziVarno()
    }
}
