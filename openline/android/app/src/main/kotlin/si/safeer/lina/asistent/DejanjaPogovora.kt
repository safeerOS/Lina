package si.safeer.lina.asistent

import android.content.Context
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import si.safeer.lina.R
import si.safeer.lina.vPx

/** Dejanje pod mehurckom Pogovora: za bralnik zaslona gumb, visok 48 dp, z vidnim fokusom. */
internal fun gumbPogovora(a: Context, besedilo: String, klik: () -> Unit) = Button(a, null, 0, R.style.Gw_Muted).apply {
    fun dp(v: Int) = vPx(v, a.resources.displayMetrics.density)
    text = besedilo
    minHeight = dp(48)
    gravity = Gravity.CENTER_VERTICAL
    setPadding(dp(14), 0, dp(14), 0)
    setBackgroundResource(R.drawable.bg_chat_action)
    isClickable = true
    isFocusable = true
    setOnClickListener { klik() }
}

/** [sporocilo] = oznaka mehurcka (tag), [dejanje] = napis gumba pod njim; null = mehurcek. */
private class Mesto(val sporocilo: Any?, val dejanje: String?, val pogled: View)

private fun mesta(dnevnik: ViewGroup): List<Mesto> {
    var sporocilo: Any? = null
    fun gumb(v: View) = (v as? Button)?.let { Mesto(sporocilo, it.text.toString(), it) }
    return (0 until dnevnik.childCount).flatMap { i ->
        when (val v = dnevnik.getChildAt(i)) {
            is Button -> listOfNotNull(gumb(v))
            is ViewGroup -> (0 until v.childCount).mapNotNull { gumb(v.getChildAt(it)) }
            else -> { sporocilo = v.tag; listOf(Mesto(sporocilo, null, v)) }
        }
    }
}

/**
 * Pogovor se narise znova v celoti, fokus tipkovnice in bralnika zaslona pa bi se s starimi pogledi izgubil. Poklici pred brisanjem, vrnjeno po
 * risanju: fokus gre na isto mesto ali, ce ga ni vec (»Ustavi«, »Razmisljam«), na zadnje sporocilo.
 */
internal fun zapomniFokus(dnevnik: ViewGroup): () -> Unit {
    val prej = mesta(dnevnik)
    val tipkovnica = prej.firstOrNull { it.pogled.isFocused }
    val bralnik = prej.firstOrNull { it.pogled.isAccessibilityFocused }
    if (tipkovnica == null && bralnik == null) return {}
    return {
        val zdaj = mesta(dnevnik)
        fun isto(m: Mesto) = zdaj.firstOrNull { it.sporocilo === m.sporocilo && it.dejanje == m.dejanje }
        tipkovnica?.let { isto(it) ?: zdaj.lastOrNull { m -> m.dejanje != null } }?.pogled?.requestFocus()
        // po postavitvi: bralnik prebere pogled na pravem mestu
        bralnik?.let { isto(it) ?: zdaj.lastOrNull { m -> m.dejanje == null } }?.pogled?.let { v ->
            dnevnik.post { v.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null) }
        }
    }
}
