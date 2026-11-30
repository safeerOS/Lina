package si.safeer.lina.seznanitev

import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.SecureRandom
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPrivateKeySpec
import java.security.spec.ECPublicKeySpec
import javax.crypto.KeyAgreement
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * NALOGA-98b: pomnozi z maskiranim skalarjem in fiksnim stevilom korakov mora dati iste tocke kot stara zanka (referenca
 * spodaj, vsebinsko kot Android-tv) in kot neodvisna izvedba (JCA ECDH vrne x koordinato k*P).
 */
class Spake2MnozenjeTest {
    private val p = BigInteger("FFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF", 16)
    private val n = BigInteger("FFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551", 16)
    private val a = p.subtract(BigInteger.valueOf(3))
    private val g = Spake2.dekodiraj(Spake2.hex("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"))
    private val m = Spake2.dekodiraj(Spake2.hex("02886e2f97ace46e55ba9dd7242579f2993b64e16ef3dcab95afd497333d8fa12f"))
    private val nn = Spake2.dekodiraj(Spake2.hex("03d8bbd6c639c62937b04d997f38c3770719c629d7014d49a24b4f98baa1292b49"))
    private val nakljucno = SecureRandom()

    // ---- referenca: stara afina zanka (vsebinsko enaka Android-tv Spake2.kt @6b1eaa8, skrajsan zapis)
    private fun inv(v: BigInteger) = v.mod(p).modPow(p.subtract(BigInteger.TWO), p)
    private fun sestej(p1: Spake2.Companion.Tocka?, p2: Spake2.Companion.Tocka?): Spake2.Companion.Tocka? {
        if (p1 == null) return p2
        if (p2 == null) return p1
        val lam = if (p1.x == p2.x) {
            if (p1.y.add(p2.y).mod(p).signum() == 0) return null
            BigInteger.valueOf(3).multiply(p1.x).multiply(p1.x).add(a).multiply(inv(BigInteger.TWO.multiply(p1.y))).mod(p)
        } else p2.y.subtract(p1.y).multiply(inv(p2.x.subtract(p1.x))).mod(p)
        val x3 = lam.multiply(lam).subtract(p1.x).subtract(p2.x).mod(p)
        return Spake2.Companion.Tocka(x3, lam.multiply(p1.x.subtract(x3)).subtract(p1.y).mod(p))
    }
    private fun staro(kIn: BigInteger, t: Spake2.Companion.Tocka?): Spake2.Companion.Tocka? {
        var k = kIn.mod(n); var r: Spake2.Companion.Tocka? = null; var o = t
        while (k.signum() > 0) { if (k.testBit(0)) r = sestej(r, o); o = sestej(o, o); k = k.shiftRight(1) }
        return r
    }

    private fun bajti(t: Spake2.Companion.Tocka?) = t?.let { Spake2.hex(Spake2.kodiraj(it)) }

    // ---- neodvisno: ECDH platforme (na namiznem JVM SunEC) da x(k*P)
    private val parametri: ECParameterSpec = AlgorithmParameters.getInstance("EC").run {
        init(ECGenParameterSpec("secp256r1")); getParameterSpec(ECParameterSpec::class.java)
    }
    private fun ecdhX(k: BigInteger, t: Spake2.Companion.Tocka): String {
        val kf = KeyFactory.getInstance("EC")
        val ka = KeyAgreement.getInstance("ECDH")
        ka.init(kf.generatePrivate(ECPrivateKeySpec(k, parametri)))
        ka.doPhase(kf.generatePublic(ECPublicKeySpec(ECPoint(t.x, t.y), parametri)), true)
        return Spake2.hex(ka.generateSecret())
    }

    @Test
    fun `nakljucni skalarji dajo iste bajte kot stara zanka in kot ECDH`() {
        for (t in listOf(g, m, nn)) repeat(40) {
            val k = BigInteger(256, nakljucno).mod(n.subtract(BigInteger.ONE)).add(BigInteger.ONE)
            val novo = Spake2.pomnozi(k, t)
            assertEquals(bajti(staro(k, t)), bajti(novo), "k=${k.toString(16)}")
            assertEquals(ecdhX(k, t), Spake2.hex(Spake2.kodiraj(novo)).substring(2, 66), "ECDH k=${k.toString(16)}")
        }
    }

    @Test
    fun `robni skalarji`() {
        val dva = BigInteger.TWO
        for (k in listOf(BigInteger.ONE, dva, BigInteger.valueOf(3), n.subtract(BigInteger.ONE), n.subtract(dva), n.add(BigInteger.ONE),
            BigInteger.ONE.shiftLeft(255), BigInteger.ONE.shiftLeft(256).subtract(BigInteger.ONE), n.shiftLeft(1).add(BigInteger.valueOf(5)))) {
            for (t in listOf(g, m, nn)) assertEquals(bajti(staro(k, t)), bajti(Spake2.pomnozi(k, t)), "k=${k.toString(16)}")
        }
        // n-1 = -1: nasprotna tocka
        assertEquals(bajti(Spake2.Companion.Tocka(g.x, g.y.negate().mod(p))), bajti(Spake2.pomnozi(n.subtract(BigInteger.ONE), g)))
        // 0, n, 2n in tocka v neskoncnosti: neskoncnost
        // negativen skalar: mod n ga prevede v [0, n)
        assertEquals(bajti(Spake2.pomnozi(n.subtract(BigInteger.ONE), g)), bajti(Spake2.pomnozi(BigInteger.ONE.negate(), g)))
        for (k in listOf(BigInteger.ZERO, n, n.shiftLeft(1))) assertNull(Spake2.pomnozi(k, g), "k=${k.toString(16)}")
        assertNull(Spake2.pomnozi(BigInteger.TEN, null))
    }

    /**
     * Rdeci preizkus lastnosti: stara zanka za k=1 naredi 1 podvojitev, za k=2^255-1 pa ~510 sestevanj (izmerjeno na
     * stari kodi 20 us proti 8159 us, ~1:400). Zdaj je korakov vedno enako; meritve so prepletene (kratek, dolg, kratek ...),
     * da obremenitev ali GC zadene oba enako; meja 1:2 je siroka, stara koda jo zgresi za dva reda velikosti.
     */
    @Test
    fun `cas ni odvisen od dolzine in stevila enic skalarja`() {
        val kratek = BigInteger.ONE
        val dolg = BigInteger.ONE.shiftLeft(255).subtract(BigInteger.ONE)
        fun ns(k: BigInteger): Long { val z = System.nanoTime(); Spake2.pomnozi(k, m); return System.nanoTime() - z }
        repeat(10) { ns(kratek); ns(dolg) } // ogrevanje JIT
        val casi = List(11) { ns(kratek) to ns(dolg) }
        val tk = casi.map { it.first }.sorted()[5]
        val td = casi.map { it.second }.sorted()[5]
        val razmerje = tk.toDouble() / td
        kotlin.test.assertTrue(razmerje in 0.5..2.0, "mediana k=1: ${tk / 1000} us, k=2^255-1: ${td / 1000} us, razmerje $razmerje")
    }

    @Test
    fun `isti skalar vec krat da isto tocko (maska je vsakic druga)`() {
        val k = BigInteger("43dd0fd7215bdcb482879fca3220c6a968e66d70b1356cac18bb26c84a78d729", 16)
        val prva = bajti(Spake2.pomnozi(k, m))
        repeat(20) { assertEquals(prva, bajti(Spake2.pomnozi(k, m))) }
    }
}
