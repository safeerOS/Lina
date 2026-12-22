package si.safeer.lina.podpis

/**
 * Lega slike ([s] x [v]) na povrsini ([zs] x [zv]): [merilo] 1 = cela slika, [x] in [y] = njen levi zgornji kot. Povecava ohrani mesto pod
 * prstoma; slika ne more s povrsine, manjsa od nje je na sredini.
 */
data class LegaSlike(val zs: Float, val zv: Float, val s: Float, val v: Float, val merilo: Float = 1f, val x: Float = 0f, val y: Float = 0f) {
    /** Koliko pik povrsine je ena pika slike. */
    val faktor: Float get() = minOf(zs / s, zv / v) * merilo

    fun naSredino(): LegaSlike = copy(x = vMeje(x, zs, s * faktor), y = vMeje(y, zv, v * faktor))

    fun premakni(dx: Float, dy: Float): LegaSlike = copy(x = x + dx, y = y + dy).naSredino()

    fun povecaj(novo: Float, naX: Float = zs / 2, naY: Float = zv / 2): LegaSlike {
        val m = novo.coerceIn(1f, NAJVEC)
        val r = m / merilo
        return copy(merilo = m, x = naX - (naX - x) * r, y = naY - (naY - y) * r).naSredino()
    }

    private fun vMeje(z: Float, povrsina: Float, slika: Float): Float = if (slika <= povrsina) (povrsina - slika) / 2 else z.coerceIn(povrsina - slika, 0f)

    companion object { const val NAJVEC = 8f }
}
