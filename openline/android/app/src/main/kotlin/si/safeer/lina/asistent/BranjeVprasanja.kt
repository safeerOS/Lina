package si.safeer.lina.asistent

import android.content.Context
import android.view.View
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.widget.ScrollView

/* Pravilo branja za vsa okna z »Dovoli« in predogledom: vprasanje z racunalnika (VprasanjeRacunalnikaActivity) in lastna naloga (DialerActivity). */

/** Okno se lahko pokaze pod prstom, zato se »Dovoli« odzove sele po kratkem zamiku. */
internal const val ZAMIK_GUMBA_MS = 500L
private const val NIZKO_DP = 48

internal fun bralnik(c: Context): Boolean = c.getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true

/**
 * Enkrat [potem], ko je lastnik prisel do konca besedila: konec je na zaslonu, z bralnikom zaslona pa je njegov fokus na oznaki [konec]
 * (vidnost zanj ni dokaz, da je besedilo slisal). Do takrat [namig] pove, zakaj gumba ne delata.
 */
internal fun koJePrebrano(besedilo: ScrollView, konec: View, namig: View, potem: () -> Unit) {
    fun bralnik() = bralnik(besedilo.context)
    if (!besedilo.isLaidOut) { besedilo.postDelayed({ koJePrebrano(besedilo, konec, namig, potem) }, ZAMIK_GUMBA_MS); return }
    var caka = true
    fun prebrano() {
        if (!caka) return
        caka = false
        namig.visibility = View.GONE
        potem()
    }
    fun viden() = !bralnik() && !besedilo.canScrollVertically(1)
    fun preveri() {
        if (viden()) prebrano()
        else if (bralnik()) konec.visibility = View.VISIBLE // bralnik je bil vklopljen sele ob odprtem oknu
        // nizko (lezece) okno z veliko pisavo: prostor raje dobi besedilo, sicer se ne bi dalo pomakniti
        if (besedilo.height < NIZKO_DP * besedilo.resources.displayMetrics.density) namig.visibility = View.GONE
    }
    if (viden() || bralnik() && konec.isAccessibilityFocused) { prebrano(); return }
    namig.visibility = View.VISIBLE
    besedilo.setOnScrollChangeListener { _, _, _, _, _ -> preveri() }
    // po obratu ali v vecjem oknu gre besedilo na zaslon brez pomika (DialerActivity se ob obratu ne zgradi znova)
    besedilo.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> besedilo.post { preveri() } }
    konec.accessibilityDelegate = object : View.AccessibilityDelegate() {
        override fun sendAccessibilityEvent(host: View, eventType: Int) {
            super.sendAccessibilityEvent(host, eventType)
            if (eventType == AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED) prebrano()
        }
    }
}
