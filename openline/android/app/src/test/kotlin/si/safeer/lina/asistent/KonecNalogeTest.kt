package si.safeer.lina.asistent

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.content.res.Resources
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.verifyNoInteractions
import org.mockito.Mockito.withSettings
import org.mockito.Mockito.`when`
import si.safeer.lina.R
import si.safeer.lina.podpis.TekocaNaloga
import si.safeer.lina.podpis.VprasanjaLine
import si.safeer.lina.samostojna.Racunalnik
import java.util.Collections
import kotlin.concurrent.thread

/** Obvestilo o koncu naloge na racunalniku: kdaj gre ven in kdaj ne. */
class KonecNalogeTest {
    private val r = Racunalnik("a".repeat(64), "192.168.1.10", 47821, "Namizni")
    private fun konec(stanje: String = "koncano") = VprasanjaLine.razcleni("""{"teki":[{"naloga":"o-1","stanje":"$stanje","vrstice":["zaupna vrstica"]}],"vprasanja":[]}""")!!
    private val potek = Collections.synchronizedList(mutableListOf<String>())

    @Suppress("UNCHECKED_CAST")
    private val tekoce = VprasanjaRacunalnika::class.java.getDeclaredField("tekoce").apply { isAccessible = true }.get(VprasanjaRacunalnika) as HashMap<String, Map<String, TekocaNaloga>>

    @After fun pocisti() = tekoce.clear()

    /** Kar je koda nastavila na obvestilu, z vrednostmi; oznaka je zraven v [potek]. */
    private var nastavljeno: List<String> = emptyList()
    private val namen = mock(Intent::class.java)

    /** [stopnja] = stopnja procesa; [vmes] tece, ko je konec ze izracunan, obvestilo pa se ni slo. */
    private fun poKoncu(stopnja: Int, stanje: String = "koncano", vmes: () -> Unit = {}) {
        tekoce[r.odtis] = mapOf("o-1" to TekocaNaloga(0, 90_000))
        val obvestilo = mock(Notification::class.java)
        val obvestila = mock(NotificationManager::class.java)
        `when`(obvestila.notify(anyString(), anyInt(), any())).thenAnswer { potek += "obvestilo"; null }
        val app = mock(Context::class.java)
        `when`(app.applicationContext).thenReturn(app)
        `when`(app.getSystemService(NotificationManager::class.java)).thenReturn(obvestila)
        val paketi = mock(PackageManager::class.java)
        `when`(paketi.getLaunchIntentForPackage(any())).thenReturn(namen)
        `when`(app.packageManager).thenReturn(paketi)
        `when`(app.getString(anyInt())).thenAnswer { "niz ${it.arguments.toList()}" }
        `when`(app.getString(anyInt(), any())).thenAnswer { "niz ${it.arguments.toList()}" }
        val nastavitve = mock(SharedPreferences::class.java)
        `when`(nastavitve.getString(anyString(), any())).thenAnswer { it.getArgument(1) }
        `when`(app.getSharedPreferences(anyString(), anyInt())).thenReturn(nastavitve)
        val viri = mock(Resources::class.java)
        `when`(viri.configuration).thenReturn(Configuration())
        `when`(app.resources).thenReturn(viri)
        `when`(app.createConfigurationContext(any())).thenReturn(app)
        mockStatic(ActivityManager::class.java).use { sistem ->
            sistem.`when`<Unit> { ActivityManager.getMyMemoryState(any()) }.thenAnswer { it.getArgument<ActivityManager.RunningAppProcessInfo>(0).importance = stopnja; vmes(); null }
            mockConstruction(Notification.Builder::class.java, withSettings().defaultAnswer(RETURNS_SELF)) { b, _ -> `when`(b.build()).thenReturn(obvestilo) }.use { o ->
                VprasanjaRacunalnika.uporabiKonce(app, r, konec(stanje))
                nastavljeno = o.constructed().flatMap { mockingDetails(it).invocations }.map { "${it.method.name}${it.arguments.toList()}" }.filter { !it.startsWith("build[") }
            }
        }
    }

    @Test fun `po ustavitvi obvestila ni, tudi ce je bil konec ze prebran`() {
        lateinit var lastnik: Thread
        poKoncu(ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE) {
            lastnik = thread { VprasanjaRacunalnika.lastnikUstavlja(r.odtis, "o-1"); potek += "ustavljeno" }
            lastnik.join(300)
        }
        lastnik.join()
        assertEquals("obvestilo gre ven pred ustavitvijo ali nikoli", listOf("obvestilo", "ustavljeno"), potek)
    }

    /** Obvestilo bere tudi zaklenjen zaslon in vsaka aplikacija z dostopom: zaprt seznam vsega, kar je na njem. */
    @Test fun `obvestilo pove samo izid in racunalnik, brez imena naloge, vsebine in gumbov`() {
        for ((stanje, naslov) in listOf("koncano" to R.string.zas_task_done, "napaka" to R.string.zas_task_not_done)) {
            poKoncu(ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE, stanje)
            assertEquals(
                listOf(
                    "setSmallIcon[${R.drawable.ic_stat_lina}]", "setContentTitle[niz [$naslov]]", "setContentText[niz [${R.string.pcq_computer}, Namizni]]",
                    "setVisibility[${Notification.VISIBILITY_PRIVATE}]", "setAutoCancel[true]", "setContentIntent[null]",
                ),
                nastavljeno,
            )
        }
        verifyNoInteractions(namen) // brez dodatkov v namenu
    }

    @Test fun `v odprti Lini obvestila ni, ob sami storitvi v ospredju je`() {
        poKoncu(ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND)
        assertEquals(emptyList<String>(), potek)
        poKoncu(ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE)
        assertEquals("Lina ni vidna, tece samo stalna storitev", listOf("obvestilo"), potek)
    }
}
