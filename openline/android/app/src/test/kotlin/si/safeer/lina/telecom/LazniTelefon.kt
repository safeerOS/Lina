package si.safeer.lina.telecom

import android.app.role.RoleManager
import android.content.ContentResolver
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.Uri
import android.telecom.Call
import android.telephony.TelephonyManager
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.`when`

/** SharedPreferences v pomnilniku; [disk] = false: commit ne uspe in ne zapise nicesar (poln disk). */
class LaznePrefs : SharedPreferences {
    val vse = HashMap<String, Any?>()
    var disk = true

    override fun getAll(): Map<String, *> = HashMap(vse)
    override fun getString(k: String, d: String?): String? = vse[k] as String? ?: d
    @Suppress("UNCHECKED_CAST")
    override fun getStringSet(k: String, d: Set<String>?): Set<String>? = vse[k] as Set<String>? ?: d
    override fun getInt(k: String, d: Int): Int = vse[k] as Int? ?: d
    override fun getLong(k: String, d: Long): Long = vse[k] as Long? ?: d
    override fun getFloat(k: String, d: Float): Float = vse[k] as Float? ?: d
    override fun getBoolean(k: String, d: Boolean): Boolean = vse[k] as Boolean? ?: d
    override fun contains(k: String): Boolean = k in vse
    override fun registerOnSharedPreferenceChangeListener(l: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun unregisterOnSharedPreferenceChangeListener(l: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit

    override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
        private val novo = HashMap<String, Any?>()
        private var brisi = false
        private fun daj(k: String, v: Any?) = apply { novo[k] = v }
        override fun putString(k: String, v: String?) = daj(k, v)
        override fun putStringSet(k: String, v: Set<String>?) = daj(k, v)
        override fun putInt(k: String, v: Int) = daj(k, v)
        override fun putLong(k: String, v: Long) = daj(k, v)
        override fun putFloat(k: String, v: Float) = daj(k, v)
        override fun putBoolean(k: String, v: Boolean) = daj(k, v)
        override fun remove(k: String) = daj(k, null)
        override fun clear() = apply { brisi = true }
        override fun commit(): Boolean {
            if (!disk) return false
            if (brisi) vse.clear()
            for ((k, v) in novo) if (v == null) vse.remove(k) else vse[k] = v
            return true
        }
        override fun apply() { commit() }
    }
}

/**
 * Context telefona za preizkuse brez Robolectrica: shrambe v pomnilniku, imenik po izbiri. Vse se nastavi ob nastanku (sprememba seznama
 * zazene izmenjavo v ozadju, Mockito pa med rabo iz druge niti novih odgovorov ne prenese); odgovori berejo spremenljivke.
 */
class LazniTelefon {
    private val shrambe = HashMap<String, LaznePrefs>()
    /** Ali je klicatelj v imeniku; null = brez dovoljenja za imenik. */
    @Volatile private var stik: Boolean? = null
    /** Dovoljenje je, branje imenika pa vrze izjemo. */
    @Volatile var napakaImenika = false
    /** Vloge, ki jih ima Lina, in stevilke v sili po podatkih omrezja. */
    @Volatile var vloge: Set<String> = emptySet()
    @Volatile var vSili: Set<String> = emptySet()
    /** Telefon ne pove, ali je stevilka v sili. */
    @Volatile var napakaTelefonije = false
    /** Drzave omrezij po karticah SIM (»« = brez omrezja); [android10]: sistem pove samo za privzeto (prvo) kartico. */
    @Volatile var omrezja: List<String> = listOf("si")
    @Volatile var android10 = false
    val ctx: Context = mock(Context::class.java)

    init {
        val zadetki = mock(Cursor::class.java)
        `when`(zadetki.count).thenAnswer { if (stik == true) 1 else 0 }
        val imenik = mock(ContentResolver::class.java)
        `when`(imenik.query(any(), any(), any(), any(), any())).thenAnswer { if (napakaImenika) throw SecurityException("imenik") else zadetki }
        val upravljalecVlog = mock(RoleManager::class.java)
        `when`(upravljalecVlog.isRoleHeld(anyString())).thenAnswer { it.getArgument<String>(0) in vloge }
        val telefonija = mock(TelephonyManager::class.java)
        `when`(telefonija.isEmergencyNumber(anyString())).thenAnswer { if (napakaTelefonije) throw IllegalStateException("telefonija") else it.getArgument<String>(0) in vSili }
        `when`(telefonija.activeModemCount).thenAnswer { if (android10) throw NoSuchMethodError("getActiveModemCount") else omrezja.size }
        `when`(telefonija.getNetworkCountryIso(anyInt())).thenAnswer { omrezja[it.getArgument(0)] }
        `when`(telefonija.networkCountryIso).thenAnswer { omrezja.first() }
        `when`(ctx.getSystemService(RoleManager::class.java)).thenReturn(upravljalecVlog)
        `when`(ctx.getSystemService(TelephonyManager::class.java)).thenReturn(telefonija)
        `when`(ctx.contentResolver).thenReturn(imenik)
        `when`(ctx.applicationContext).thenReturn(ctx)
        `when`(ctx.getSharedPreferences(anyString(), anyInt())).thenAnswer { prefs(it.getArgument(0)) }
        `when`(ctx.checkSelfPermission(anyString())).thenAnswer { if (stik != null) PackageManager.PERMISSION_GRANTED else PackageManager.PERMISSION_DENIED }
    }

    @Synchronized
    fun prefs(ime: String): LaznePrefs = shrambe.getOrPut(ime) { LaznePrefs() }

    fun <T> zImenikom(stik: Boolean?, delo: () -> T): T {
        this.stik = stik
        return mockStatic(Uri::class.java).use { delo() }
    }
}

/** Podrobnosti dohodnega klica z oznakami omrezja (Call.Details.PROPERTY_*). */
fun podrobnosti(vararg oznake: Int): Call.Details = mock(Call.Details::class.java).also { d ->
    `when`(d.hasProperty(anyInt())).thenAnswer { it.getArgument<Int>(0) in oznake }
}
