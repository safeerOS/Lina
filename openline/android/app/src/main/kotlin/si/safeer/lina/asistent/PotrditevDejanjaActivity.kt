package si.safeer.lina.asistent

import android.app.Activity
import android.app.AlertDialog
import android.app.KeyguardManager
import android.content.Intent
import android.os.Bundle
import si.safeer.lina.R
import si.safeer.lina.pokaziVarno
import si.safeer.lina.samostojna.mika.OdgovorPotrditve

/**
 * 0.2.44 V2: zaslon potrditve tveganega dejanja. Neizvozena aktivnost brez showWhenLocked: odpre se samo pri odklenjeni napravi, gumba
 * Dovoli in Zavrni sta na zaslonu Line, ne na obvestilu (obvestilo lahko sprozi vsaka aplikacija z dostopom do obvestil).
 * Besedilo sestavi koda (vrsta dejanja, aplikacija, cilj); zeton mora ustrezati cakajoci potrditvi.
 * Slepi pregled: singleTop prejme novo vprasanje v onNewIntent (okno se zgradi znova z novim opisom in zetonom), odklenjenost se
 * prebere ob kliku (ne ob ustvaritvi), neveljavno ali poteklo vprasanje zapre okno.
 */
class PotrditevDejanjaActivity : Activity() {
    private var okno: AlertDialog? = null
    private var prikazanZeton: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        odprta = this
        pokazi(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        pokazi(intent)
    }

    override fun onDestroy() {
        runCatching { okno?.dismiss() }
        okno = null
        if (odprta === this) odprta = null
        super.onDestroy()
    }

    companion object {
        @Volatile private var odprta: PotrditevDejanjaActivity? = null
        private const val ZAMIK_GUMBA_MS = 500L

        /** Vprasanje je poteklo ali je bilo ustavljeno: staro okno ne sme ostati odprto z opisom preteklega dejanja. */
        fun zapri() { odprta?.let { a -> a.runOnUiThread { a.finish() } } }
    }

    private fun odklenjena(): Boolean = !(getSystemService(KeyguardManager::class.java)?.isKeyguardLocked ?: true)

    private fun pokazi(namen: Intent) {
        val zeton = namen.getStringExtra(ObvestiloUpravljanja.ZETON_NAMEN)
        val ob = ObvestiloUpravljanja.aktivna.get()
        val veljaven = zeton != null && ob != null && ob.cakajocOpis.isNotEmpty() && ob.zetonVeljaven(zeton)
        val prikazanoVeljavno = okno?.isShowing == true && ob != null && prikazanZeton?.let { ob.zetonVeljaven(it) } == true
        when (OdgovorPotrditve.prikazNamena(veljaven, prikazanoVeljavno)) {
            OdgovorPotrditve.Prikaz.PUSTI -> return // ECC A4: zastarel namen ne zapre veljavnega vprasanja
            OdgovorPotrditve.Prikaz.ZAPRI -> { runCatching { okno?.dismiss() }; okno = null; finish(); return }
            OdgovorPotrditve.Prikaz.POKAZI -> { runCatching { okno?.dismiss() }; okno = null }
        }
        if (zeton == null || ob == null) return
        prikazanZeton = zeton
        okno = AlertDialog.Builder(this)
            .setTitle(R.string.app_ctrl_confirm_screen_title)
            .setMessage(ob.cakajocOpis)
            .setCancelable(false)
            .setPositiveButton(R.string.app_ctrl_allow) { _, _ ->
                // pregled delte: zaklenjen telefon ni »ni odgovora«; dejanje se ne izvede, uporabnik izve pravi vzrok (N4)
                val izid = ob.odgovoriIzZaslona(zeton, true, odklenjena())
                if (izid != IzidOdgovora.SPREJET) {
                    android.widget.Toast.makeText(this, if (izid == IzidOdgovora.ZAKLENJENO) R.string.app_ctrl_res_locked else R.string.app_ctrl_res_noanswer, android.widget.Toast.LENGTH_LONG).show()
                }
                finish()
            }
            .setNegativeButton(R.string.app_ctrl_deny) { _, _ ->
                // ECC A7: tudi zavrnitev poteklega vprasanja pove, da odgovor ni bil sprejet (enako kot Dovoli)
                if (ob.odgovoriIzZaslona(zeton, false, odklenjena()) != IzidOdgovora.SPREJET) {
                    android.widget.Toast.makeText(this, R.string.app_ctrl_res_noanswer, android.widget.Toast.LENGTH_LONG).show()
                }
                finish()
            }
            .pokaziVarno()
            .also { d ->
                // ECC A6: okno se lahko pokaze pod prstom; Dovoli se odzove sele po kratkem zamiku
                d.getButton(AlertDialog.BUTTON_POSITIVE)?.let { g -> g.isEnabled = false; g.postDelayed({ g.isEnabled = true }, ZAMIK_GUMBA_MS) }
            }
    }
}
