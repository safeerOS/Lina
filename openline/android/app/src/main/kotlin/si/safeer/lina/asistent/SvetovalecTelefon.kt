package si.safeer.lina.asistent

import android.app.Activity
import android.content.Context
import android.view.View
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.TextView
import si.safeer.lina.R
import si.safeer.lina.podpis.IzidSvetovalca
import si.safeer.lina.podpis.OddanoVprasanje
import si.safeer.lina.podpis.SvetovalecVTeku
import si.safeer.lina.samostojna.DatotecnaShramba
import si.safeer.lina.samostojna.OdgovorSvetovalca
import si.safeer.lina.samostojna.OfflineRezervaOdjemalec
import si.safeer.lina.samostojna.PonudnikOdjemalec
import si.safeer.lina.samostojna.SifriranaShramba
import si.safeer.lina.samostojna.SvetovalecOdjemalec
import si.safeer.lina.vPx
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.atomic.AtomicInteger

/** Vprasanje svetovalcu v tem procesu; zapis je zasebna, zaklenjena datoteka zunaj varnostne kopije in prenosa na drug telefon. */
object SvetovalecSkupni {
    private var vTeku: SvetovalecVTeku? = null

    @Synchronized
    fun dobi(context: Context): SvetovalecVTeku = vTeku ?: context.applicationContext.let { c ->
        SvetovalecVTeku(Datoteka(c), System::currentTimeMillis, { v, b, ustavljeno -> VprasanjaRacunalnika.vprasajSvetovalca(c, v, b, ustavljeno) })
    }.also { vTeku = it }

    internal class Datoteka(private val c: Context) : SvetovalecVTeku.Zapis {
        private val f by lazy { File(c.noBackupFilesDir, "vprasanje_svetovalcu") }
        // neberljiv zapis se ne kopira na stran: vprasanje velja en dan
        private val shramba by lazy { SifriranaShramba(DatotecnaShramba(f), ZasebniZapisi.sifra(c)) {} }
        override fun preberi() = shramba.preberi()
        override fun shrani(zapis: String) = shramba.shrani(zapis)
        override fun izbrisi() { f.delete() }
    }
}

/** Svetovalec z racunalnika kot mozgani Pogovora ([SvetovalecOdjemalec]) enega zaslona: besedila, »Ustavi« in prevzem ([SvetovalecVTeku]). */
class SvetovalecTelefon(
    private val a: Context,
    private val ziv: () -> Boolean,
    /** Racunalnik ustavitve ni potrdil. Klic iz ozadja, kot [obSpremembi]. */
    private val obNepotrjeni: () -> Unit,
    private val vTeku: SvetovalecVTeku = SvetovalecSkupni.dobi(a),
    private val obSpremembi: () -> Unit,
) : SvetovalecVTeku.Zaslon {
    /** Obrat v vrsti; [ustavitev] = stevec ob uvrstitvi, da »Ustavi« velja tudi zanj, ceprav se ni na vrsti. */
    class Obrat(val vnos: String, val glas: Boolean, internal val ustavitev: Int)

    /** Vprasanje je pri svetovalcu: pogled ponudi »Ustavi«. */
    @Volatile
    var caka = false
        private set
    private val ustavitve = AtomicInteger()
    @Volatile private var obrat = Obrat("", false, 0)
    /** Zadnje vprasanje tega zaslona: ce je ostalo brez odgovora, ga ponovi lastnik, ne zaslon sam. */
    @Volatile private var zadnje: String? = null
    private val odklop = CompletableFuture<IzidSvetovalca?>()

    init { vTeku.obNepotrjeni = obNepotrjeni }

    override fun ziv() = ziv.invoke()

    /** Na glavni niti ob uvrstitvi v vrsto. */
    fun obrat(vnos: String, glas: Boolean) = Obrat(vnos, glas, ustavitve.get())

    /** Na niti asistentke, tik pred obratom. */
    fun zacni(o: Obrat) { obrat = o }

    fun ustavi() {
        ustavitve.incrementAndGet()
        vTeku.ustavi()
        caka = false
        obSpremembi()
    }

    /** Zaslona ni vec: nit asistentke se sprosti, vprasanje pocaka naslednjega. */
    fun odklopi() {
        vTeku.opusti(this)
        if (vTeku.obNepotrjeni === obNepotrjeni) vTeku.obNepotrjeni = null
        odklop.complete(null)
    }

    /** Vprasanje prejsnjega zaslona ali procesa. Bere z diska. */
    fun cakajoce(): OddanoVprasanje? = vTeku.cakajoce()?.takeIf { it.id != zadnje }

    /** Obrat je na zaslonu ([SvetovalecVTeku.zakljuci]). */
    fun zakljuci(vnos: String, napaka: Boolean) = vTeku.zakljuci(vnos, napaka)

    fun ovij(glavni: PonudnikOdjemalec): PonudnikOdjemalec {
        val n = AsistentkaShramba(a)
        return SvetovalecOdjemalec(
            glavni, naVoljo = { AsistentShramba.izbrani(a) != null }, vprasaj = ::vprasaj, rezerva = n::svetovalecRezerva,
            // ze oddanega vprasanja ne prehitijo drugi mozgani
            prvi = { n.svetovalecPrvi() || vTeku.jeOddano(obrat.vnos) },
            oznaka = { a.getString(R.string.advisor_answered) }, niOdgovoril = { a.getString(R.string.advisor_failed_fmt, it) },
            predolgo = { a.getString(R.string.advisor_too_long) }, nezaupano = { a.getString(R.string.advisor_mixed) },
        )
    }

    internal fun vprasaj(besedilo: String): OdgovorSvetovalca {
        val o = obrat
        if (o.ustavitev != ustavitve.get()) return OdgovorSvetovalca.Ustavljeno
        val odtis = AsistentShramba.izbrani(a)?.odtis ?: return OdgovorSvetovalca.Ni(a.getString(R.string.advisor_unreachable))
        val c = vTeku.zacni(this, odtis, o.vnos, o.glas, besedilo)
        zadnje = c.vprasanje.id
        caka = true
        // »Ustavi« med preverjanjem in oddajo
        if (o.ustavitev != ustavitve.get()) vTeku.ustavi()
        obSpremembi()
        val izid = CompletableFuture.anyOf(c.izid, odklop).join() as IzidSvetovalca?
        caka = false
        obSpremembi()
        return OdgovorSvetovalca.Ni(a.getString(when (izid) {
            is IzidSvetovalca.Odgovor -> return OdgovorSvetovalca.Besedilo(izid.besedilo)
            is IzidSvetovalca.Razlog -> RAZLOGI[izid.koda] ?: return OdgovorSvetovalca.Ni(izid.besedilo)
            // null: zaslona ni vec, nihce ne bere
            IzidSvetovalca.Ustavljen, IzidSvetovalca.UstavitevNepotrjena, null -> return OdgovorSvetovalca.Ustavljeno
            IzidSvetovalca.NiSvetovalca -> R.string.advisor_none
            IzidSvetovalca.Zavrnjen -> R.string.advisor_refused
            IzidSvetovalca.NiPotrditve -> R.string.builds_need_warning
            IzidSvetovalca.BrezOdgovora -> R.string.advisor_silent
            IzidSvetovalca.Neveljaven -> R.string.advisor_invalid
            IzidSvetovalca.Prekinjen -> R.string.advisor_interrupted
            IzidSvetovalca.Nedosegljiv -> R.string.advisor_unreachable
        }))
    }

    private companion object {
        /** Kode razlogov racunalnika (svetovalec-telefon.server.ts BESEDILA); neznano pove racunalnik v svojem jeziku. */
        val RAZLOGI = mapOf(
            "niPrislo" to R.string.advisor_lost, "predolgo" to R.string.advisor_too_long, "zaseden" to R.string.advisor_busy,
            "ustavljeno" to R.string.advisor_stopped_there, "ustavljenoVse" to R.string.advisor_stopped_there, "napaka" to R.string.advisor_silent,
        )
    }
}

/** Mozgani, ki jih svetovalec ovije: lokalni model ima prednost pred njegovo rezervo, da vprasanje ne gre v oblak brez potrebe. */
internal fun zLokalnimModelom(a: Context, osnovni: PonudnikOdjemalec, lokalni: PonudnikOdjemalec) = OfflineRezervaOdjemalec(
    glavni = osnovni,
    lokalni = lokalni,
    vklopljen = { LokalniGgufShramba.samodejniPreklop(a) },
    imeLokalnega = { LokalniGgufShramba.izbraniModel(a) },
    oznaka = { a.getString(R.string.local_answered_offline_fmt, it) },
)

/** Kartica v Nastavitve > Mozgani: rezerva (privzeto vklopljena) in izbira, da svetovalec odgovarja prvi. */
fun karticaSvetovalca(a: Activity): View = LinearLayout(a).apply {
    val n = AsistentkaShramba(a)
    fun dp(v: Int) = vPx(v, a.resources.displayMetrics.density)
    fun dodaj(v: View, zgoraj: Int) = addView(v, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(zgoraj) })
    fun stikalo(besedilo: Int, vklopljeno: Boolean, shrani: (Boolean) -> Unit) = CheckBox(a).apply {
        setTextAppearance(R.style.Gw_Body)
        setText(besedilo)
        minimumHeight = dp(48)
        isChecked = vklopljeno
        setOnCheckedChangeListener { _, vklop -> shrani(vklop) }
    }
    orientation = LinearLayout.VERTICAL
    setBackgroundResource(R.drawable.bg_panel)
    setPadding(dp(14), dp(14), dp(14), dp(14))
    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(14) }
    addView(TextView(a, null, 0, R.style.Gw_Heading).apply { setText(R.string.advisor_title); isAccessibilityHeading = true })
    dodaj(TextView(a, null, 0, R.style.Gw_Muted).apply { setText(R.string.advisor_note) }, 4)
    dodaj(stikalo(R.string.advisor_fallback, n.svetovalecRezerva(), n::nastaviSvetovalcaRezervo), 8)
    dodaj(stikalo(R.string.advisor_first, n.svetovalecPrvi(), n::nastaviSvetovalcaPrvega), 8)
    dodaj(TextView(a, null, 0, R.style.Gw_Muted).apply { setText(R.string.advisor_first_note) }, 4)
}
