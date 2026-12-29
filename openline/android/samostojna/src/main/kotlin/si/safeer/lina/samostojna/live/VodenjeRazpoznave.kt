package si.safeer.lina.samostojna.live

import si.safeer.lina.samostojna.razrezaviOkvirje
import java.io.IOException
import java.io.OutputStream
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Razpoznava govora klicatelja v procesu zvocne lupine (tretja glasovna pot, lastnik 28. 12. 2026): ponovni zagon po napaki, menjava seje, preden
 * jo prekine Google, in konec, ko razpoznave ni. Android je v [Motor], besedila za aplikacijo so [GovorLupine].
 */
class VodenjeRazpoznave(
    private val motor: Motor,
    private val poslji: (String) -> Unit,
    private val ura: () -> Long = { System.nanoTime() / 1_000_000 },
) {
    interface Motor {
        /** Razpoznave, ki jo je lastnik odobril, na telefonu ni. */
        fun manjka(): Boolean
        /** Nova seja; [dogodki] pridejo na niti [kasneje], po vrnitvi te funkcije. */
        fun odpri(dogodki: Dogodki): Seja
        /** Vse vodenje tece na eni niti. */
        fun kasneje(ms: Long, opravilo: () -> Unit)
    }

    interface Seja {
        /** PCM16 16 kHz mono. Pisanje sme cakati; po [zapri] odpove. */
        val zvok: OutputStream
        fun zapri()
    }

    interface Dogodki {
        fun pripravljena()
        fun besedilo(besedilo: String, koncno: Boolean)
        /** Seja se je koncala sama. */
        fun konec(razlog: String)
    }

    /** Zadnjih 5 s klicatelja: besede pred preklopom na to pot in med menjavo seje se ne izgubijo. */
    private val vrsta = ArrayBlockingQueue<ByteArray>(250)
    @Volatile private var tekoca: Tek? = null
    private var vklopljena = false
    private var napak = 0

    private val zaznava = ZaznavaGovora()
    @Volatile private var zadnjiGlas = 0L

    /** Nit zajema zvoka klica: nikoli ne caka. */
    fun zvok(okvir: ByteArray) {
        if (zaznava.govor(okvir)) zadnjiGlas = ura()
        while (!vrsta.offer(okvir)) vrsta.poll()
    }

    /** Tudi ob ze vklopljeni (nova povezava z aplikacijo): nova seja, da se besede prejsnje ne ponovijo. */
    fun vklopi() = motor.kasneje(0) { vklopljena = true; napak = 0; nova() }

    fun izklopi() = motor.kasneje(0) { vklopljena = false; zapri() }

    private fun zapri() = synchronized(vrsta) { tekoca.also { tekoca = null } }?.seja?.zapri()

    private fun nova() {
        zapri()
        if (motor.manjka()) odpovej(GovorLupine.MANJKA) else Tek().also { tekoca = it }.zacni()
    }

    private fun odpovej(razlog: String) {
        vklopljena = false
        zapri()
        poslji(GovorLupine.sporocilo(GovorLupine.Stanje.ODPOVED, razlog))
    }

    private inner class Tek : Dogodki {
        var seja: Seja? = null
        private val od = ura()
        private var slisi = false

        fun zacni() {
            val s = try { motor.odpri(this) } catch (e: Exception) { return konec(e.javaClass.simpleName) }
            seja = s
            Thread({ pisi(s.zvok) }, "lina-razpoznava").start()
            motor.kasneje(ROK_PRIPRAVE_MS) { if (!slisi) konec("ni pripravljena") }
            motor.kasneje(MENJAVA_MS, ::zamenjaj)
        }

        /**
         * Googlova seja umre po ~300 s, prepis pa z njenim trajanjem vse bolj zamuja (z 1,3 s na 2,4 s v 200 s; izmerjeno 29. 12. 2026).
         * Zamenja se, ko klicatelj molci toliko, da so vse njegove besede ze prepisane; koncnega prepisa v popolni tisini na liniji ni.
         */
        private fun zamenjaj() {
            if (tekoca !== this) return
            if (ura() - zadnjiGlas < MIR_MS && ura() - od < NAJDLJE_MS) return motor.kasneje(500, ::zamenjaj)
            znova()
        }

        /** Kar je bilo slisano do zdaj, je koncno: nova seja teh besed ne ponovi. */
        private fun znova() {
            zapri()
            poslji(GovorLupine.sporocilo(GovorLupine.Stanje.BESEDILO, "", koncno = true))
            motor.kasneje(PREMOR_MS) { if (vklopljena && tekoca == null) nova() }
        }

        private fun pisi(izhod: OutputStream) {
            try {
                while (true) {
                    // pod zaklepom: okvirja, ki pride po menjavi seje, prejsnja ne vzame
                    val okvir = synchronized(vrsta) { if (tekoca !== this) return; vrsta.poll() }
                    if (okvir == null) Thread.sleep(10) else izhod.write(okvir)
                }
            } catch (_: IOException) {
                // seja se je koncala; kaj sledi, doloci [konec]
            }
        }

        override fun pripravljena() {
            if (tekoca !== this) return
            slisi = true
            poslji(GovorLupine.sporocilo(GovorLupine.Stanje.PRIPRAVLJENA))
        }

        override fun besedilo(besedilo: String, koncno: Boolean) {
            if (tekoca !== this) return
            if (besedilo.isNotBlank()) napak = 0
            poslji(GovorLupine.sporocilo(GovorLupine.Stanje.BESEDILO, besedilo, koncno))
        }

        override fun konec(razlog: String) {
            if (tekoca !== this) return
            znova()
            if (++napak > NAJVEC_NAPAK) odpovej(razlog)
        }
    }

    private companion object {
        const val MENJAVA_MS = 60_000L
        const val NAJDLJE_MS = 280_000L
        const val MIR_MS = 3_000L
        const val ROK_PRIPRAVE_MS = 3_000L
        /** Takojsnji ponovni zagon razpoznava zavrne z napako 12. */
        const val PREMOR_MS = 300L
        const val NAJVEC_NAPAK = 5
    }
}

/** Samopreizkus razpoznave: stalen stavek gre v realnem casu po isti poti kot glas klicatelja. */
object PreizkusRazpoznave {
    enum class Izid {
        DELA,
        /** Googlovih govornih storitev na telefonu ni. */
        MANJKA,
        /** So, a stavka niso razumele (npr. brez interneta). */
        NE_SLISI,
        /** Preizkusa ni bilo ali ga je prekinil klic. */
        PREKINJEN,
    }

    /** »Dober dan, Lina.« z glasom eSpeak NG (PCM16 16 kHz mono), brez posnetka cloveka ali Googlovega glasu. */
    fun stavek(): ByteArray = checkNotNull(javaClass.getResourceAsStream("/govor-preizkus.pcm")).use { it.readBytes() }

    /** Blokira do [rokMs]; ne na niti [motor]ja. */
    fun pozeni(motor: VodenjeRazpoznave.Motor, stavek: ByteArray, prekinjen: () -> Boolean, okvirMs: Long = 20, rokMs: Long = 10_000): Izid {
        val sporocila = LinkedBlockingQueue<GovorLupine.Sporocilo>()
        val razpoznava = VodenjeRazpoznave(motor, { GovorLupine.preberi(it)?.let(sporocila::offer) })
        // stavek se ponavlja: razpoznava ga vcasih preslisi
        val okvirji = razrezaviOkvirje(ByteArray(TISINA_B) + stavek + ByteArray(PREMOR_B))
        var i = 0
        val konec = System.nanoTime() + rokMs * 1_000_000
        var slisi = false
        razpoznava.vklopi()
        try {
            while (System.nanoTime() < konec) {
                if (prekinjen()) return Izid.PREKINJEN
                val s = sporocila.poll(okvirMs, TimeUnit.MILLISECONDS)
                when (s?.stanje) {
                    GovorLupine.Stanje.ODPOVED -> return if (s.besedilo == GovorLupine.MANJKA) Izid.MANJKA else Izid.NE_SLISI
                    GovorLupine.Stanje.PRIPRAVLJENA -> slisi = true
                    GovorLupine.Stanje.BESEDILO -> if (s.besedilo.isNotBlank()) return Izid.DELA
                    null -> if (slisi) razpoznava.zvok(okvirji[i++ % okvirji.size])
                }
            }
            return Izid.NE_SLISI
        } finally {
            razpoznava.izklopi()
        }
    }

    /** 0,5 s tisine pred stavkom: brez nje razpoznava prvo besedo zgresi. */
    private const val TISINA_B = 16_000
    /** 2,5 s: toliko najvec zamuja prepis. */
    private const val PREMOR_B = 80_000
}
