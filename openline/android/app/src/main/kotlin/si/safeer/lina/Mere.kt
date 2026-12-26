package si.safeer.lina

/** dp v piksle kot XML (getDimensionPixelSize): zaokrozeno. Odrezana mera iz kode je bila 1 px ozja od iste mere v postavitvi. */
internal fun vPx(dp: Int, gostota: Float): Int = Math.round(dp * gostota)
