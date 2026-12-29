package si.safeer.lina.telecom

import android.app.role.RoleManager
import android.content.ContentResolver
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.Uri
import android.telecom.Call
import android.telecom.TelecomManager
import android.telephony.TelephonyManager
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.`when`
import org.mockito.invocation.InvocationOnMock
import si.safeer.lina.R
import si.safeer.lina.audio.CallAudioBridge
import si.safeer.lina.protocol.CaptureDriver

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
    /** Telefon (vloga za klice obstaja); sicer tablica brez telefonije. */
    @Volatile var imaKlice = false
    /** Pogovor na telefonu tece (tudi v drugi aplikaciji); privzeto kot telefon, ki tega ne pove. */
    @Volatile var klicTece = true
    val ctx: Context = mock(Context::class.java)

    private companion object {
        /** Zvocni most si gonilnik ustvari ob prvi rabi, enkrat za vse razrede preizkusov: pravi bi iz svoje niti posegal v klice naslednjih. */
        init { mockConstruction(CaptureDriver::class.java).use { CallAudioBridge.hashCode() } }
    }

    init {
        val paketi = mock(PackageManager::class.java)
        `when`(paketi.getPackageInfo(any<String>(), anyInt())).thenReturn(PackageInfo())
        `when`(ctx.packageManager).thenReturn(paketi)
        val zadetki = mock(Cursor::class.java)
        `when`(zadetki.count).thenAnswer { if (stik == true) 1 else 0 }
        val imenik = mock(ContentResolver::class.java)
        `when`(imenik.query(any(), any(), any(), any(), any())).thenAnswer { if (napakaImenika) throw SecurityException("imenik") else zadetki }
        val upravljalecVlog = mock(RoleManager::class.java)
        `when`(upravljalecVlog.isRoleHeld(anyString())).thenAnswer { it.getArgument<String>(0) in vloge }
        `when`(upravljalecVlog.isRoleAvailable(anyString())).thenAnswer { imaKlice }
        val telefonija = mock(TelephonyManager::class.java)
        `when`(telefonija.isEmergencyNumber(anyString())).thenAnswer { if (napakaTelefonije) throw IllegalStateException("telefonija") else it.getArgument<String>(0) in vSili }
        `when`(telefonija.activeModemCount).thenAnswer { if (android10) throw NoSuchMethodError("getActiveModemCount") else omrezja.size }
        `when`(telefonija.getNetworkCountryIso(anyInt())).thenAnswer { omrezja[it.getArgument(0)] }
        `when`(telefonija.networkCountryIso).thenAnswer { omrezja.first() }
        `when`(ctx.getSystemService(RoleManager::class.java)).thenReturn(upravljalecVlog)
        `when`(ctx.getSystemService(TelephonyManager::class.java)).thenReturn(telefonija)
        val klici = mock(TelecomManager::class.java)
        `when`(klici.isInCall).thenAnswer { klicTece }
        `when`(ctx.getSystemService(TelecomManager::class.java)).thenReturn(klici)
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

/** Prava besedila aplikacije (res/values<jezik>): preizkus vidi, kar bere uporabnik, in vsako mesto %1$s je napolnjeno. */
fun praviNizi(c: Context, jezik: String = "-sl") {
    val d = javax.xml.parsers.DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(java.io.File("src/main/res/values$jezik/strings.xml")).getElementsByTagName("string")
    val vsi = (0 until d.length).map { d.item(it) as org.w3c.dom.Element }.associate { it.getAttribute("name") to it.textContent.replace("\\'", "'") }
    val imena = R.string::class.java.fields.associate { it.getInt(null) to it.name }
    fun niz(k: InvocationOnMock) = vsi.getValue(imena.getValue(k.getArgument(0))).let { if (k.arguments.size > 1) it.format(*k.arguments.drop(1).toTypedArray()) else it }
    `when`(c.getString(anyInt())).thenAnswer(::niz)
    `when`(c.getString(anyInt(), any())).thenAnswer(::niz)
    `when`(c.getString(anyInt(), any(), any())).thenAnswer(::niz)
}

/** Podrobnosti dohodnega klica z oznakami omrezja (Call.Details.PROPERTY_*). */
fun podrobnosti(vararg oznake: Int): Call.Details = mock(Call.Details::class.java).also { d ->
    `when`(d.hasProperty(anyInt())).thenAnswer { it.getArgument<Int>(0) in oznake }
}
