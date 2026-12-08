package si.safeer.lina.samostojna.live

/**
 * Zvok klicatelja 16 kHz -> 24 kHz (PCM 16 bit LE, mono) za OpenAI Realtime, ki sprejme samo 24 kHz.
 * Linearna interpolacija s stanjem med kosi: razrez na kose ne spremeni izhoda (brez klikov na mejah 20 ms okvirjev).
 * shortcut: linearna interpolacija brez nizkoprepustnega filtra; za govor v telefonskem pasu zadosca, polifazni filter ob slisnih napakah.
 */
internal class Prevzorcevalnik16v24 {
    private var prejsnji: Int? = null
    // polozaj naslednjega izhodnega vzorca v tretjinah vhodnega vzorca, glede na prvi neporabljeni vzorec
    private var polozaj = 0L

    fun obdelaj(vhod: ByteArray): ByteArray {
        val novi = vhod.size / 2
        if (novi == 0) return ByteArray(0)
        val zacetek = if (prejsnji != null) 1 else 0
        val n = zacetek + novi
        val v = IntArray(n)
        prejsnji?.let { v[0] = it }
        for (i in 0 until novi) v[zacetek + i] = (vhod[2 * i].toInt() and 0xFF) or (vhod[2 * i + 1].toInt() shl 8)
        val izhod = java.io.ByteArrayOutputStream(novi * 3 + 4)
        while (polozaj / 3 < n - 1) {
            val i = (polozaj / 3).toInt()
            val f = (polozaj % 3).toInt()
            val s = (v[i] * (3 - f) + v[i + 1] * f) / 3
            izhod.write(s and 0xFF); izhod.write((s shr 8) and 0xFF)
            polozaj += 2
        }
        prejsnji = v[n - 1]
        polozaj -= (n - 1) * 3L
        return izhod.toByteArray()
    }
}
