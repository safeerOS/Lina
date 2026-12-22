package si.safeer.lina.asistent

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import si.safeer.lina.podpis.LegaSlike

/**
 * L1b: slika okna cez ves zaslon: najprej cela, nato povecava (dva prsta, dvojni dotik, klik s tipkovnico ali bralnikom) in pomik. Slika je
 * samo v pomnilniku; racun lege je v LegaSlike.
 */
@SuppressLint("ViewConstructor")
class SlikaOknaPogled(context: Context, private val slika: Bitmap) : View(context) {
    private var lega = LegaSlike(1f, 1f, slika.width.toFloat(), slika.height.toFloat())
    private val matrika = Matrix()
    private val barva = Paint(Paint.FILTER_BITMAP_FLAG)
    private val prsta = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScale(d: ScaleGestureDetector): Boolean { nova(lega.povecaj(lega.merilo * d.scaleFactor, d.focusX, d.focusY)); return true }
    })
    private val prst = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent) = true
        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, dx: Float, dy: Float): Boolean { nova(lega.premakni(-dx, -dy)); return true }
        override fun onDoubleTap(e: MotionEvent): Boolean { preklopi(e.x, e.y); return true }
    })

    init {
        isFocusable = true
        // brez dveh prstov: tipkovnica in bralnik zaslona povecata sredino
        setOnClickListener { preklopi(width / 2f, height / 2f) }
    }

    private fun preklopi(x: Float, y: Float) = nova(lega.povecaj(if (lega.merilo > 1f) 1f else 3f, x, y))
    private fun nova(l: LegaSlike) { lega = l; invalidate() }

    override fun onSizeChanged(w: Int, h: Int, prejW: Int, prejH: Int) { if (w > 0 && h > 0) nova(lega.copy(zs = w.toFloat(), zv = h.toFloat(), merilo = 1f).naSredino()) }

    override fun onDraw(canvas: Canvas) {
        matrika.setScale(lega.faktor, lega.faktor)
        matrika.postTranslate(lega.x, lega.y)
        canvas.drawBitmap(slika, matrika, barva)
    }

    @SuppressLint("ClickableViewAccessibility") // klik (performClick) je za tipkovnico in bralnik, dotik obdelata zaznavali
    override fun onTouchEvent(e: MotionEvent): Boolean { prsta.onTouchEvent(e); if (!prsta.isInProgress) prst.onTouchEvent(e); return true }
}
