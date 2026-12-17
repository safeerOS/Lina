package si.safeer.lina.asistent

import android.content.Context
import si.safeer.lina.samostojna.DatotecnaShramba
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.SifraZapisov
import si.safeer.lina.samostojna.SifriranaShramba
import si.safeer.lina.samostojna.kopirajNeberljivo
import java.io.File
import java.io.IOException
import java.security.SecureRandom
import java.util.Base64

/**
 * Pogovori, dnevnik klicev, spomin, graf znanja in zapiski so na disku telefona zaklenjeni (AES-256-GCM). Nakljucni podatkovni kljuc je
 * shranjen samo zaklenjen s kljucem iz Android Keystore. Naprava z root in odklenjeno Lino jih se vedno lahko prebere.
 * shortcut: ce Keystore svoj kljuc trajno izgubi, zapisi ostanejo zaprti in nedotaknjeni; ponastavitev dodaj, ko se to kje zgodi.
 */
object ZasebniZapisi {
    @Volatile private var pripravljena = false
    private var sifra: SifraZapisov? = null

    /** null samo, kadar Keystore na tej napravi se nikoli ni naredil kljuca (zapisi ostanejo kot pred sifriranjem). */
    fun sifra(context: Context): SifraZapisov? = if (pripravljena) sifra else synchronized(this) {
        if (!pripravljena) {
            val shramba = KeystoreShranjevalnik.zaZasebneZapise(context.applicationContext)
            if (shramba.imaZapis() || ustvari(shramba)) {
                sifra = SifraZapisov { Base64.getDecoder().decode((shramba.preberi() ?: throw IOException("Keystore ni odklenil kljuca")).izpostavi()) }
            }
            pripravljena = true
        }
        sifra
    }

    private fun ustvari(shramba: KeystoreShranjevalnik): Boolean = runCatching {
        val nov = KljucGemini(Base64.getEncoder().encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) }))
        // kljuc mora biti na disku, preden se z njim kar koli zaklene
        shramba.shraniTrajno(nov) && shramba.preberi()?.izpostavi() == nov.izpostavi()
    }.getOrDefault(false).also { if (!it) shramba.izbrisi() }

    /**
     * Ob zagonu, ne na glavni niti: prvo branje zaklene stare nesifrirane zapise, tudi ce lastnik po posodobitvi ne zacne pogovora
     * (17. 12. 2026, WP28 S: spomin je ostal nesifriran). Samo prek skupnih primerkov, da se zapis ne prekriva s pisanjem.
     */
    fun zakleniStare(context: Context) {
        val c = context.applicationContext
        runCatching { SpominPogovorovPogled.spomin(c).zakleniStare() }
        runCatching { SpominPogovorovPogled.seja(c) ?: datoteka(c, "zgodovina_seje.json").preberi() }
        runCatching { UcniGrafShramba(c).trditve() }
        runCatching { ZapiskiShramba(c).beri() }
        runCatching { DnevnikKlicevSkupni.dobi(c) }
        runCatching { PogovorSkupni.dobi(c) }
    }

    fun datoteka(context: Context, ime: String): SifriranaShramba {
        val f = File(context.applicationContext.filesDir, ime)
        return SifriranaShramba(DatotecnaShramba(f), sifra(context)) { kopirajNeberljivo(f) }
    }
}
