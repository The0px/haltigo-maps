package com.nxtaigen.mytec

import android.app.LocaleManager
import android.content.Context
import android.content.res.Resources
import android.os.Build
import android.os.LocaleList
import androidx.core.content.edit
import org.json.JSONObject
import java.util.Locale

internal val languageNames = linkedMapOf("fr" to "Français", "nl" to "Nederlands", "de" to "Deutsch", "en" to "English")
internal val supportedLanguages = languageNames.keys

internal fun preferredLanguage(tags: List<String>): String = tags.firstNotNullOfOrNull {
    it.substringBefore('-').substringBefore('_').lowercase(Locale.ROOT).takeIf(supportedLanguages::contains)
} ?: "fr"

internal class RidePhrases(val language: String, private val phrases: Map<String, String> = emptyMap()) {
    private val argument = Regex("\\{(\\d+)\\}")
    val locale: Locale = Locale.forLanguageTag("$language-BE")

    fun format(key: String, vararg values: Any?): String {
        val template = phrases[key] ?: key
        if (values.isEmpty()) return template
        return argument.replace(template) { match ->
            values.getOrNull(match.groupValues[1].toInt())?.toString() ?: match.value
        }
    }

    companion object {
        fun read(language: String, json: String): RidePhrases {
            val column = when (language) {
                "nl" -> 0
                "de" -> 1
                "en" -> 2
                else -> return RidePhrases("fr")
            }
            val dictionary = JSONObject(json)
            return RidePhrases(language, dictionary.keys().asSequence().associateWith {
                dictionary.getJSONArray(it).getString(column)
            })
        }
    }
}

// One process owns both the WebView and the foreground trip. Resolve the
// language even when Android restarts a service before showing an activity.
internal object AppLanguages {
    @Volatile var phrases = RidePhrases("fr")
        private set
    var preference = "auto"
        private set
    var system = "fr"
        private set

    fun choose(context: Context, setting: String) {
        if (setting !in supportedLanguages && setting != "auto") return
        if (Build.VERSION.SDK_INT >= 33) {
            val manager = context.getSystemService(LocaleManager::class.java)
            val chosen = if (setting == "auto") LocaleList.getEmptyLocaleList()
                else LocaleList.forLanguageTags("$setting-BE")
            if (chosen != manager.applicationLocales) manager.applicationLocales = chosen
        } else {
            context.prefs.edit { putString("language", setting) }
        }
        sync(context)
    }

    fun sync(context: Context) {
        val tags: LocaleList
        if (Build.VERSION.SDK_INT >= 33) {
            val manager = context.getSystemService(LocaleManager::class.java)
            tags = manager.systemLocales
            preference = manager.applicationLocales.get(0)?.language?.takeIf(supportedLanguages::contains) ?: "auto"
        } else {
            tags = Resources.getSystem().configuration.locales
            preference = context.prefs.getString("language", null)?.takeIf(supportedLanguages::contains) ?: "auto"
        }
        system = preferredLanguage(tags.toLanguageTags().split(','))
        val chosen = if (preference == "auto") system else preference
        if (chosen == phrases.language) return
        phrases = if (chosen == "fr") RidePhrases("fr") else
            context.assets.open("languages.json").bufferedReader().use { RidePhrases.read(chosen, it.readText()) }
        TripSession.active?.onLanguageChanged()
    }
}

internal fun tr(key: String, vararg values: Any?) = AppLanguages.phrases.format(key, *values)
