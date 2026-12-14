package com.nxtaigen.mytec

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class LanguagesTest {
    private val catalog = File(System.getProperty("assets"), "languages.json").readText()

    @Test fun followsSupportedLanguagesAndFallsBackToBelgianFrench() {
        assertEquals("nl", preferredLanguage(listOf("en", "nl-BE", "fr")))
        assertEquals("de", preferredLanguage(listOf("de_DE", "fr-BE")))
        assertEquals("fr", preferredLanguage(listOf("es")))
        assertEquals("fr", preferredLanguage(emptyList()))
    }

    @Test fun localizedTripWorksWithoutWebViewAndPreservesStationNames() {
        val nl = RidePhrases.read("nl", catalog)
        val de = RidePhrases.read("de", catalog)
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
