package si.safeer.lina

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/** Jezik zaslonov: sistem, anglescina, slovenscina, nemscina, spanscina, francoscina ali italijanscina. Anglescina ostane. */
object AppLocale {
    const val PREFS = "app_locale"
    const val KEY = "mode"
    const val SYSTEM = "system"
    const val EN = "en"
    const val SL = "sl"
    const val DE = "de"
    const val ES = "es"
    const val FR = "fr"
    const val IT = "it"

    fun mode(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, SYSTEM) ?: SYSTEM

    fun save(context: Context, mode: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, mode).apply()
    }

    fun wrap(base: Context): Context {
        val chosen = mode(base)
        if (chosen == SYSTEM || chosen.isBlank()) return base
        val locale = Locale.forLanguageTag(chosen)
        Locale.setDefault(locale)
        // samo jezik: kopija cele konfiguracije bi po zasuku in ob drugi velikosti okna zadrzala stare mere
        val config = Configuration()
        config.setLocale(locale)
        config.setLayoutDirection(locale)
        return base.createConfigurationContext(config)
    }
}
