package si.safeer.lina.telecom

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import si.safeer.lina.DialerActivity
import si.safeer.lina.R
import si.safeer.lina.asistent.razlogVJeziku
import si.safeer.lina.protocol.NoticePermission
import si.safeer.lina.protocol.RingTimeoutGate
import si.safeer.lina.protocol.ZdravjeTajnice
import si.safeer.lina.protocol.ZdravjeTajnice.Vzrok
import si.safeer.lina.samostojna.ZapisKlica
import si.safeer.lina.shell.TajnicaZdravje

/**
 * Obvestilo o klicu, ki je dobil zaseden znak, ker je Lina govorila z drugim klicateljem, ali ga Lina ni mogla prevzeti ([neprevzet]).
 * Telecom zavrnjen klic zapise po svoje (na nekaterih napravah kot zavrnjen, ne zgresen) in zanj
 * ne pokaze obvestila; dnevnika klicev aplikacija ne pise (nima WRITE_CALL_LOG). Zato lastno obvestilo.
 * Stevilka gre samo v obvestilo uporabniku, nikoli v dnevnik.
 */
object MissedCallNotice {
    private const val CHANNEL = "missed"
    private const val PREFS = "missed_notice"
    private const val KEY_UNSEEN = "unseen"
    private const val ID = 7005

    /**
     * N13-5: brez dovoljenja za obvestila (API 33+) obvestilo ni vidno. Zgresen klic zato STEJEMO (brez
     * stevilke) in ob odprtju aplikacije uporabniku povemo, da jih je bilo, in zaprosimo za dovoljenje.
     */
    fun canShow(context: Context): Boolean {
        val granted = Build.VERSION.SDK_INT < NoticePermission.API_NOTIFICATION_PERMISSION ||
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        val enabled = context.getSystemService(NotificationManager::class.java)?.areNotificationsEnabled() ?: false
        return NoticePermission.canShow(Build.VERSION.SDK_INT, granted, enabled)
    }

    /** Stevilo zgresenih klicev brez vidnega obvestila; prebere ga in ponastavi DialerActivity. */
    fun takeUnseen(context: Context): Int {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val count = prefs.getInt(KEY_UNSEEN, 0)
        if (count != 0) prefs.edit().putInt(KEY_UNSEEN, 0).apply()
        return count
    }

    /**
     * Klic, ki ga Lina ni mogla prevzeti: zapis in obvestilo prideta takoj, sele nato meritev glasu (omrezje, do 20 s), ki v obeh splosni
     * razlog zamenja s pravim. Dotik odpre popravek (lastnik 28. 12. 2026: prijava Google ni delovala, uporabnik pa tega ni izvedel nikjer).
     * Blokira.
     */
    internal fun neprevzet(context: Context, callId: String, number: String, zapis: ZapisKlica) {
        fun zapisi(z: ZapisKlica) = runCatching { si.safeer.lina.asistent.DnevnikKlicevSkupni.dobi(context).dodaj(z) }.getOrDefault(false)
        // En ponovni poskus: zapis na disk lahko pade prehodno, klic pa ne sme izginiti s seznama.
        if (!zapisi(zapis)) {
            Thread.sleep(1_000)
            if (!zapisi(zapis)) Log.w("MissedCallNotice", "neprevzet klic ni zapisan v dnevnik klicev")
        }
        fun obvesti(z: ZapisKlica, vzrok: Vzrok?, dopolnitev: Boolean) = runCatching {
            show(context, callId, number, razlogVJeziku(z) { context.getString(it) }.brezSporocilaRazlog, vzrok, dopolnitev)
        }.onFailure { Log.w("MissedCallNotice", "obvestilo o neprevzetem klicu", it) }
        obvesti(zapis, if (zapis.brezSporocilaRazlog == RingTimeoutGate.NI_POMOCNIKA) Vzrok.ZVOK_KLICA_NE_TECE else null, dopolnitev = false)
        if (zapis.brezSporocilaRazlog !in GLAS_NEZNAN) return
        val vzrok = runCatching { ZdravjeTajnice.vzrokGlasu(TajnicaZdravje.izmeriGlas(context)) }.getOrNull() ?: return
        val pravi = razlogGlasu(vzrok)?.let { zapis.copy(povzetek = it, brezSporocilaRazlog = it) }
        if (pravi != null) zapisi(pravi)
        obvesti(pravi ?: zapis, vzrok, dopolnitev = true)
    }

    /** Razlogi, pri katerih Lina na telefonu ni imela glasu: zakaj, pove sele meritev. */
    private val GLAS_NEZNAN = setOf(RingTimeoutGate.MODEL_NEDOSEGLJIV, RingTimeoutGate.NI_POTI, RingTimeoutGate.NI_GLASU_RACUNALNIKA)

    /** Kaj naj uporabnik popravi, da bo Lina spet imela glas; null = splosni razlog ostane (glasu ni mogoce izmeriti). */
    private fun razlogGlasu(v: Vzrok): String? = when (v) {
        Vzrok.PRIJAVA_GOOGLE_POTEKLA -> RingTimeoutGate.GOOGLE_NE_DELUJE
        Vzrok.KLIC_GOOGLE_ZAVRNJEN -> RingTimeoutGate.GOOGLE_ZAVRACA
        Vzrok.KLJUC_GEMINI_NE_DELUJE, Vzrok.KLJUC_GEMINI_NEPREPOZNAN -> RingTimeoutGate.GEMINI_NE_DELUJE
        Vzrok.OPENAI_NE_ODGOVARJA -> RingTimeoutGate.OPENAI_NE_ODGOVARJA
        Vzrok.PONUDNIKI_NE_ODGOVARJAJO -> RingTimeoutGate.PONUDNIKI_NE_ODGOVARJAJO
        Vzrok.GOVOR_TELEFONA_NE_DELA -> RingTimeoutGate.GOVOR_NE_DELUJE
        Vzrok.GOVOR_NEIZMERJEN -> RingTimeoutGate.GOVOR_NEIZMERJEN
        Vzrok.MOZGANI_NISO_NASTAVLJENI -> RingTimeoutGate.NI_GLASU_TELEFONA
        else -> null
    }

    /**
     * [razlog] = zakaj Lina klica ni prevzela (null = govorila je z drugim klicateljem); dotik odpre [popravek], sicer seznam klicev.
     * [dopolnitev] = pravi razlog za ze pokazano obvestilo: brez zvoka, brez novega stetja, zavrzenega obvestila pa ne vrne.
     */
    fun show(context: Context, callId: String, number: String, razlog: String? = null, popravek: Vzrok? = null, dopolnitev: Boolean = false) {
        if (dopolnitev && !(canShow(context) && jePokazano(context, callId))) return
        if (!canShow(context)) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            prefs.edit().putInt(KEY_UNSEEN, NoticePermission.nextUnseen(prefs.getInt(KEY_UNSEEN, 0), shown = false)).apply()
            // Samo dejstvo, brez stevilke (stevilka gre samo v obvestilo uporabniku).
            Log.w("MissedCallNotice", "obvestilo ni dovoljeno; zgresen klic steje samo stevec")
            return
        }
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, context.getString(R.string.missed_channel), NotificationManager.IMPORTANCE_DEFAULT).apply {
                // N14-1: stevilka klicatelja ne sme biti vidna na zaklenjenem zaslonu.
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
        )
        val who = si.safeer.lina.ContactSearch(context).nameOf(number)?.let { "$it \u00b7 $number" } ?: number.ifBlank { context.getString(R.string.unknown_number) }
        val besedilo = if (razlog == null) context.getString(R.string.missed_while_lina, who) else context.getString(R.string.missed_lina_reason, who, razlog)
        val odpri = popravek?.let { TajnicaZdravje.namenPopravka(context, it) } ?: Intent(context, DialerActivity::class.java)
            .setAction(ObvestiloKlicaLine.ODPRI_KLICE).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_lina)
            .setContentTitle(context.getString(R.string.missed_title))
            .setContentText(besedilo)
            .setStyle(Notification.BigTextStyle().bigText(besedilo))
            .setContentIntent(PendingIntent.getActivity(context, callId.hashCode(), odpri, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            // Javna razlicica (zaklenjen zaslon): samo dejstvo, brez stevilke.
            .setPublicVersion(
                Notification.Builder(context, CHANNEL)
                    .setSmallIcon(R.drawable.ic_stat_lina)
                    .setContentTitle(context.getString(R.string.missed_title))
                    .build(),
            )
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(true)
            .build()
        // Vsak klic svoje obvestilo: drugi zgreseni klic prvega ne prepise.
        manager.notify(callId, ID, notification)
    }

    private fun jePokazano(context: Context, callId: String): Boolean =
        context.getSystemService(NotificationManager::class.java)?.activeNotifications?.any { it.tag == callId && it.id == ID } == true
}
