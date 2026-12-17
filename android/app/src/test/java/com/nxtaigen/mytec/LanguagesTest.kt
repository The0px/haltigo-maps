package com.nxtaigen.mytec

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class LanguagesTest {
    private val catalog = File(System.getProperty("assets"), "languages.json").readText()

    @Test fun followsSupportedLanguagesAndFallsBackToBelgianFrench() {
        assertEquals("en", preferredLanguage(listOf("en", "nl-BE", "fr")))
        assertEquals("nl", preferredLanguage(listOf("it", "nl-BE", "fr")))
        assertEquals("de", preferredLanguage(listOf("de_DE", "fr-BE")))
        assertEquals("fr", preferredLanguage(listOf("es")))
        assertEquals("fr", preferredLanguage(emptyList()))
    }

    @Test fun allPromptsAndContactsWorkOfflineBeforeLocationPermission() {
        val guide = RiderGuide(org.json.JSONObject(File(System.getProperty("assets"), "guide.json").readText()))
        val greeting = requireNotNull(guide.greeting)
        assertEquals(supportedLanguages.toList(), greeting.words.map { it.code })
        for (word in greeting.words) {
            val language = RidePhrases.read(word.code, catalog)
            assertEquals(language.format("Choisis ta langue"), word.prompt)
            assertTrue(word.strokes.all { (it.points.size - 2) % 6 == 0 && it.start < it.end })
            val info = guide.information.getValue(word.code)
            assertEquals(language.format("Politique de confidentialité"), info.privacy.title)
            assertEquals(language.format("Mentions légales"), info.legal.title)
            assertTrue(info.contact.startsWith("mailto:contact@haltigo.app?"))
            assertTrue(info.support.startsWith("mailto:support@haltigo.app?"))
            assertEquals("https://buymeacoffee.com/scorpion7slayer", info.coffee)
        }
    }

    @Test fun localizedTripWorksWithoutWebViewAndPreservesStationNames() {
        val nl = RidePhrases.read("nl", catalog)
        val de = RidePhrases.read("de", catalog)
        val en = RidePhrases.read("en", catalog)
        assertEquals("Next stop · Leernes", en.format("Prochain arrêt · {0}", "Leernes"))
        assertEquals("Volgende halte · Leernes", nl.format("Prochain arrêt · {0}", "Leernes"))
        assertEquals("Bei Fontaine aussteigen", de.format("Descends à {0}", "Fontaine"))
        assertEquals("Noch 2 Haltestellen", de.format("{0} arrêts restants", 2))
        assertEquals("Nächste Haltestelle · {1}!", de.format("Prochain arrêt · {0}{1}", "{1}", "!"))
        assertEquals("Je gebruikt de nieuwste versie.", nl.format("Tu utilises la dernière version."))
        assertEquals("Richting Gent. Controleer de lijn.",nl.format("Direction {0}. Vérifie la ligne.", "Gent"))
        assertEquals("Gehe zur Haltestelle Richtung Eupen",de.format("Rejoins l’arrêt en direction de {0}", "Eupen"))
        assertEquals("fr-BE", RidePhrases.read("fr", catalog).locale.toLanguageTag())
    }
}
