package si.safeer.lina.protocol

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Ista oblika kot io.github.muntashirakon.adb.SslUtils 3.1.1: koncni razred, zasebno staticno polje sslContext, prvi zmaga. */
class LazniSslUtils {
    companion object {
        private var sslContext: String? = null

        fun getSslContext(key: String): String = sslContext ?: "tls:$key".also { sslContext = it }
    }
}

/** Seznanitev kot PairingConnectionCtx: PeerInfo nosi TRENUTNI kljuc, TLS pa kontekst iz predpomnilnika. */
private class LazniAdbd {
    val vpisani = mutableSetOf<String>()
    fun seznani(trenutni: String) { LazniSslUtils.getSslContext(trenutni); vpisani += trenutni }
    fun poveze(trenutni: String): Boolean = LazniSslUtils.getSslContext(trenutni).removePrefix("tls:") in vpisani
}

class AdbTlsIdentityTest {
    private val nalagalnik = javaClass.classLoader
    private fun ponastavi() = AdbTlsIdentity.resetCachedContext(nalagalnik, LazniSslUtils::class.java.name)

    @Test
    fun brezPonastavitveNovKljucPoForgetPade() {
        assertTrue(ponastavi())
        val adbd = LazniAdbd()
        LazniSslUtils.getSslContext("K1") // 22:44:19: prva povezava s starim (preklicanim) kljucem
        adbd.seznani("K2") // forget() -> nov kljuc, seznanitev uspe
        assertFalse(adbd.poveze("K2"), "vzorec napake Samsung 29. 11.: CERTIFICATE_UNKNOWN")
    }

    @Test
    fun sPonastavitvijoSeznanitevInPovezavaUporabitaIstiKljuc() {
        assertTrue(ponastavi())
        val adbd = LazniAdbd()
        LazniSslUtils.getSslContext("K1")
        assertTrue(ponastavi(), "nov primerek GatewayAdbManager ponastavi predpomnilnik")
        adbd.seznani("K2")
        assertTrue(adbd.poveze("K2"))
    }

    @Test
    fun manjkajociRazredAliPoljeVrneFalse() {
        assertFalse(AdbTlsIdentity.resetCachedContext(nalagalnik, "ni.tak.Razred"))
        assertFalse(AdbTlsIdentity.resetCachedContext(nalagalnik, LazniSslUtils::class.java.name, "drugo"))
    }

    @Test
    fun zamenjanKljucBrezPonastavitveZahtevaZapiranjeLine() {
        assertTrue(AdbTlsIdentity.mustRestartBeforePairing(keyRotatedInProcess = true, cacheReset = false))
        assertFalse(AdbTlsIdentity.mustRestartBeforePairing(keyRotatedInProcess = true, cacheReset = true))
        assertFalse(AdbTlsIdentity.mustRestartBeforePairing(keyRotatedInProcess = false, cacheReset = false))
    }

    @Test
    fun poSeznanitviZavrnitevPonoviZZamiki() {
        val zamiki = mutableListOf<Long>()
        var poskus = 0
        val izid = AdbTlsIdentity.launchAfterPair({ ++poskus }, { it < 3 }, { zamiki += it })
        assertEquals(3, izid)
        assertEquals(listOf(500L, 1_000L), zamiki)
    }

    @Test
    fun poSeznanitviTrajnaZavrnitevPoStirihZamikihNehaInNiNiSprejeto() {
        val zamiki = mutableListOf<Long>()
        val izid = AdbTlsIdentity.launchAfterPair({ "PairingRequired" }, { true }, { zamiki += it })
        assertEquals("PairingRequired", izid)
        assertEquals(listOf(500L, 1_000L, 2_000L, 4_000L), zamiki)
        assertEquals(AdbTlsIdentity.PairMessage.ACCEPTED_BUT_REFUSED, AdbTlsIdentity.messageAfterPair(false, false, true, false))
        assertTrue(AdbTlsIdentity.keepPairedOnRefusal(justPaired = true))
        assertFalse(AdbTlsIdentity.keepPairedOnRefusal(justPaired = false))
    }

    @Test
    fun drugIzidNePonavlja() {
        var poskus = 0
        AdbTlsIdentity.launchAfterPair({ ++poskus; "Running" }, { it == "PairingRequired" }, { error("brez cakanja") })
        assertEquals(1, poskus)
    }

    /** Ozicenje v app (ne prevaja se lokalno): brez teh klicev popravek ne deluje. */
    @Test
    fun appUporabljaPonastavitevInPravoSporocilo() {
        val mgr = File("../app/src/main/kotlin/si/safeer/lina/shell/GatewayAdbManager.kt").readText()
        assertTrue("AdbTlsIdentity.resetCachedContext(" in mgr, "GatewayAdbManager mora ponastaviti SSLContext")
        assertTrue("mustRestartBeforePairing(" in mgr)
        val svc = File("../app/src/main/kotlin/si/safeer/lina/shell/PairingService.kt").readText()
        assertTrue("AdbTlsIdentity.launchAfterPair(" in svc)
        assertFalse("R.string.pair_rejected" in svc, "po uspesni seznanitvi nikoli \"ni bilo sprejeto\"")
        val sh = File("../app/src/main/kotlin/si/safeer/lina/shell/ShellLauncher.kt").readText()
        assertTrue("keepPairedOnRefusal(" in sh)
    }

    @Test
    fun imenaKnjizniceSoTaKotVLibadb311() {
        assertEquals("io.github.muntashirakon.adb.SslUtils", AdbTlsIdentity.SSL_UTILS)
        assertEquals("sslContext", AdbTlsIdentity.FIELD)
    }
}
