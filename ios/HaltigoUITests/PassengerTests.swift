import CoreLocation
import XCTest

@MainActor
final class PassengerTests: XCTestCase {
    let app = XCUIApplication()

    private func capture(_ name: String) {
        let photo = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        photo.name = name
        photo.lifetime = .keepAlways
        add(photo)
    }

    private func tap(_ text: String) throws {
        let button = app.buttons[text].firstMatch
        guard button.waitForExistence(timeout: 5), button.isHittable else {
            capture("Missing \(text)")
            XCTFail("No accessible button \(text)")
            throw CocoaError(.userCancelled)
        }
        button.tap()
    }

    private func launch() throws {
        continueAfterFailure = false
        app.launchArguments = ["-LocalAPI", "-FreshProfile", "-AppleLanguages", "(fr)", "-AppleLocale", "fr_BE"]
        app.launch()
        try tap("Français")
        capture("Langues")
        try tap("Suivant")
        try tap("Charleroi")
        try tap("Suivant")
        capture("Permissions")
        try tap("Continuer")
        XCTAssertTrue(app.staticTexts["Les arrêts près de toi"].waitForExistence(timeout: 5))
        try tap("Favoris")
        for _ in 0..<3 { try tap("Suivant") }
        try tap("Ouvrir la carte")
        XCTAssertTrue(app.buttons["Horaires"].firstMatch.waitForExistence(timeout: 12))
        let stops = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'CHARLEROI'"))
        _ = stops.firstMatch.waitForExistence(timeout: 4)
        capture("Carte")
    }

    private func openMap(extra: [String] = [], language: String = "fr") throws {
        continueAfterFailure = false
        app.launchArguments = ["-LocalAPI", "-welcomed", "YES", "-language", language, "-home", "charleroi",
                               "-AppleLanguages", "(\(language))", "-AppleLocale", "\(language)_BE"] + extra
        app.launch()
        let tab = language == "de" ? "Karte" : language == "nl" ? "Kaart" : "Carte"
        XCTAssertTrue(app.buttons[tab].firstMatch.waitForExistence(timeout: 10))
    }

    private func tapExample(_ name: String, result: String? = nil) throws {
        let control = app.buttons[name].firstMatch
        XCTAssertTrue(control.wait(for: \.isHittable, toEqual: true, timeout: 5))
        let y = control.frame.midY
        control.tap()
        let after = app.buttons[result ?? name].firstMatch
        XCTAssertTrue(after.waitForExistence(timeout: 3))
        XCTAssertEqual(after.frame.midY, y, accuracy: 3, name)
    }

    func testTutorialControlsAreSafeToTry() throws {
        app.launchArguments = ["-LocalAPI", "-FreshProfile", "-AppleLanguages", "(fr)", "-AppleLocale", "fr_BE"]
        app.launch()
        try tap("Français")
        try tap("Suivant")
        capture("Choix de la ville")
        try tap("Charleroi")
        try tap("Suivant")
        try tap("Continuer")
        try tapExample("example.stop")
        try tapExample("Favoris")
        XCTAssertTrue(app.staticTexts["Ajouté aux favoris"].waitForExistence(timeout: 3))
        capture("Guide – Arrêt")
        try tap("Suivant")
        try tapExample("plan.arrive")
        XCTAssertTrue(app.buttons["plan.arrive"].firstMatch.isSelected)
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS[c] '08:15'")).firstMatch.waitForExistence(timeout: 3))
        capture("Guide – Heure")
        try tap("Suivant")
        try tapExample("M2")
        XCTAssertTrue(app.buttons["M2"].firstMatch.isSelected)
        capture("Guide – Ligne")
        try tap("Suivant")
        try tapExample("Je suis à bord", result: "Recommencer")
        XCTAssertTrue(app.buttons["Recommencer"].firstMatch.waitForExistence(timeout: 4))
        capture("Guide – Trajet")
        try tap("Ouvrir la carte")
        try tap("Favoris")
        XCTAssertTrue(app.staticTexts["Ajoute un arrêt à tes favoris avec l’étoile."].waitForExistence(timeout: 5))
        capture("Favoris vides")
        let star = app.buttons["Ajouter aux favoris"].firstMatch
        XCTAssertTrue(star.waitForExistence(timeout: 8))
        for _ in 0..<2 where !star.isHittable { app.scrollViews.firstMatch.swipeUp() }
        XCTAssertTrue(star.isHittable)
        let origin = star.frame.midY
        star.tap()
        let undo = app.buttons["Retirer des favoris"].firstMatch
        XCTAssertTrue(undo.wait(for: \.isHittable, toEqual: true, timeout: 4))
        XCTAssertEqual(undo.frame.midY, origin, accuracy: 1.5)
        XCTAssertTrue(app.staticTexts["Ajouté aux favoris"].exists)
        capture("Favori sans décalage")
        undo.tap()
        XCTAssertTrue(star.waitForExistence(timeout: 3))
        XCTAssertTrue(app.staticTexts["Ajoute un arrêt à tes favoris avec l’étoile."].exists)
    }

    func testAppearanceChangesTheSheetAndMap() throws {
        try openMap()
        try tap("Paramètres")
        let dark = app.buttons["Sombre"].firstMatch
        XCTAssertTrue(dark.wait(for: \.isHittable, toEqual: true, timeout: 4))
        dark.tap()
        XCTAssertTrue(dark.wait(for: \.isSelected, toEqual: true, timeout: 4))
        capture("Thème sombre")
        try tap("Retour")
        try tap("Carte")
        capture("Accueil de nuit")
        try tap("Transports")
        try tap("M2")
        capture("Métro de nuit")
        try tap("Appliquer")
        try tap("Paramètres")
        try tap("Clair")
        XCTAssertTrue(app.buttons["Clair"].firstMatch.wait(for: \.isSelected, toEqual: true, timeout: 4))
        capture("Thème clair")
        try tap("Système")
        XCTAssertTrue(app.buttons["Système"].firstMatch.isSelected)
    }

    func testFloatingDockAndLineSwitchesStayInPlace() throws {
        try openMap()
        capture("Accueil")
        let mapTab = app.buttons["Carte"].firstMatch
        let filterTab = app.buttons["Transports"].firstMatch
        for button in [mapTab, app.buttons["Horaires"].firstMatch, app.buttons["Favoris"].firstMatch, filterTab] {
            XCTAssertTrue(button.wait(for: \.isHittable, toEqual: true, timeout: 4))
            XCTAssertEqual(button.frame.midY, mapTab.frame.midY, accuracy: 3)
        }
        mapTab.press(forDuration: 0.13, thenDragTo: filterTab)
        let m2 = app.buttons["M2"].firstMatch
        XCTAssertTrue(m2.wait(for: \.isHittable, toEqual: true, timeout: 6))
        let initial = m2.frame
        for line in ["M2", "M3", "M4", "M2"] {
            try tap(line)
            let option = app.buttons[line].firstMatch
            XCTAssertTrue(option.wait(for: \.isSelected, toEqual: true, timeout: 5))
            XCTAssertEqual(m2.frame.midY, initial.midY, accuracy: 1.5)
            XCTAssertEqual(m2.frame.midX, initial.midX, accuracy: 1.5)
        }
        capture("Métro")
        try tap("Favoris")
        XCTAssertTrue(app.buttons["Retour"].waitForExistence(timeout: 4))
        try tap("Carte")
        try tap("Horaires")
        let search = app.textFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 5))
        search.tap()
        search.typeText("Sam")
        capture("Recherche")
        try tap("Retour")
        try tap("Paramètres")
        let last = app.buttons["Revoir le tutoriel"].firstMatch
        for _ in 0..<5 where !last.isHittable { app.scrollViews.firstMatch.swipeUp() }
        XCTAssertTrue(last.isHittable)
        capture("Réglages")
        last.tap()
        try tap("Passer le tutoriel")
    }

    #if targetEnvironment(simulator)
    func testLocationAuthorizationAndReturn() throws {
        defer { XCUIDevice.shared.location = nil }
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let locate = app.buttons["Ma position"].firstMatch
        for authorized in [false, true] {
            app.terminate()
            app.resetAuthorizationStatus(for: .location)
            XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: 50.40396, longitude: 4.43903))
            try openMap()
            try tap("Ma position")
            let alert = system.alerts.firstMatch
            XCTAssertTrue(alert.waitForExistence(timeout: 5))
            let labels = authorized ? ["While Using", "lorsque", "utilisation", "quand l’app"] : ["Don’t Allow", "Don't Allow", "Ne pas autoriser"]
            let match = NSCompoundPredicate(orPredicateWithSubpredicates: labels.map { NSPredicate(format: "label CONTAINS[c] %@", $0) })
            let choice = alert.buttons.matching(match).firstMatch
            guard choice.exists else {
                capture("Choix de localisation")
                XCTFail("No matching permission option")
                return
            }
            choice.tap()
            if !authorized {
                let help = app.buttons["location.status"].firstMatch
                XCTAssertTrue(help.wait(for: \.isHittable, toEqual: true, timeout: 5))
                XCTAssertTrue(help.label.contains("Ouvrir les réglages"))
                capture("Accès refusé")
                try tap("Transports")
                try tap("Appliquer")
                continue
            }
            XCTAssertTrue(locate.wait(for: \.isSelected, toEqual: true, timeout: 9))
            XCTAssertEqual(locate.value as? String, "Localisation activée")
            capture("Position accordée")
            XCUIDevice.shared.press(.home)
            XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: 50.4107, longitude: 4.4446))
            app.activate()
            XCTAssertTrue(locate.wait(for: \.isSelected, toEqual: true, timeout: 9))
            let fresh = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "Localisation activée"), object: locate)
            wait(for: [fresh], timeout: 10)
            capture("Retour GPS")
        }
    }

    #if compiler(>=6.4)
    func testDuoLearnsInBothPostures() async throws {
        guard let hinge = XCUIDevice.shared.hinge else { throw XCTSkip("Requires a foldable simulator.") }
        defer {
            hinge.angle = .pi
            XCUIDevice.shared.orientation = .portrait
        }
        hinge.angle = .pi / 2
        app.launchArguments = ["-LocalAPI", "-FreshProfile", "-AppleLanguages", "(fr)", "-AppleLocale", "fr_BE"]
        app.launch()
        try tap("Français")
        let next = app.buttons["Suivant"].firstMatch
        XCTAssertGreaterThan(next.frame.minX, app.frame.midX, "Keep the whole action on the task pane.")
        capture("Langue – livre")
        try tap("Suivant")
        try tap("Charleroi")
        capture("Ville – livre")
        try tap("Suivant")
        XCUIDevice.shared.orientation = .landscapeLeft
        try await Task.sleep(for: .milliseconds(850))
        XCTAssertGreaterThan(app.buttons["Continuer"].firstMatch.frame.minY, app.frame.midY)
        capture("Autorisations – chevalet")
        try tap("Continuer")
        try tap("Favoris")
        let added = app.staticTexts["Ajouté aux favoris"].firstMatch
        XCTAssertTrue(added.waitForExistence(timeout: 5))
        capture("Favori – chevalet")
        XCUIDevice.shared.orientation = .portrait
        try await Task.sleep(for: .milliseconds(850))
        XCTAssertTrue(added.exists)
        capture("Favori – livre")
        try tap("Suivant")
        try tap("plan.arrive")
        XCTAssertTrue(app.buttons["plan.arrive"].firstMatch.isSelected)
        capture("Heure – livre")
        hinge.angle = .pi
        try await Task.sleep(for: .milliseconds(850))
        XCTAssertTrue(app.buttons["plan.arrive"].firstMatch.isSelected, "Keep the example when the hinge opens.")
        capture("Heure – à plat")
        try tap("Suivant")
        try tap("M2")
        XCTAssertTrue(app.buttons["M2"].firstMatch.isSelected)
        try tap("Suivant")
        try tap("Je suis à bord")
        try tap("Ouvrir la carte")
        XCTAssertTrue(app.buttons["Horaires"].firstMatch.waitForExistence(timeout: 8))
    }

    func testDuoChangesDisplayWithoutLosingSelection() async throws {
        guard let hinge = XCUIDevice.shared.hinge else { throw XCTSkip("Requires a foldable simulator.") }
        defer { hinge.angle = .pi }
        hinge.angle = 0
        try openMap()
        try tap("Transports")
        try tap("M2")
        let m2 = app.buttons["M2"].firstMatch
        XCTAssertTrue(m2.wait(for: \.isSelected, toEqual: true, timeout: 6))
        let closedWidth = app.frame.width
        capture("Écran extérieur")
        for open in [true, false] {
            hinge.angle = open ? .pi : 0
            for _ in 0..<18 {
                try await Task.sleep(for: .milliseconds(260))
                if (app.frame.width > closedWidth + 40) == open && m2.isHittable { break }
            }
            XCTAssertEqual(app.frame.width > closedWidth + 40, open)
            XCTAssertTrue(m2.wait(for: \.isHittable, toEqual: true, timeout: 8))
            XCTAssertTrue(m2.isSelected)
            capture(open ? "Écran intérieur" : "Retour écran extérieur")
            try tap("M4")
            try tap("M2")
            if open {
                defer { XCUIDevice.shared.orientation = .portrait }
                hinge.angle = .pi / 2
                for orientation in [UIDeviceOrientation.landscapeLeft, .portrait] {
                    XCUIDevice.shared.orientation = orientation
                    try await Task.sleep(for: .milliseconds(850))
                    // No prior swipe should be needed to uncover the shortcuts.
                    if !m2.isHittable { capture("Accès aux lignes") }
                    XCTAssertTrue(m2.wait(for: \.isHittable, toEqual: true, timeout: 5))
                    XCTAssertTrue(m2.isSelected)
                    capture(orientation == .portrait ? "Duo plié – portrait" : "Duo plié – paysage")
                    try tap("M4")
                    try tap("M2")
                }
            }
        }
        try tap("Appliquer")
        try tap("Horaires")
        XCTAssertTrue(app.textFields.firstMatch.waitForExistence(timeout: 5))
    }
    #endif
    #endif

    func testLargerTextAndTranslatedControls() throws {
        for (locale, title, apply, settings, category) in [
            ("nl", "Vervoer", "Toepassen", "Instellingen", "UICTContentSizeCategoryXL"),
            ("de", "Verkehrsmittel", "Anwenden", "Einstellungen", "UICTContentSizeCategoryAccessibilityL")
        ] {
            try openMap(extra: ["-UIPreferredContentSizeCategoryName", category], language: locale)
            let dockButton = app.buttons[title].firstMatch
            XCTAssertTrue(dockButton.isHittable)
            XCTAssertLessThanOrEqual(dockButton.frame.maxX, app.frame.maxX)
            capture(locale + " – Carte")
            try tap(title)
            try tap("TEC")
            let m3 = app.buttons["M3"].firstMatch
            for _ in 0..<4 where !m3.isHittable { app.scrollViews.firstMatch.swipeUp() }
            XCTAssertTrue(m3.isHittable)
            try tap("M3")
            XCTAssertTrue(m3.wait(for: \.isSelected, toEqual: true, timeout: 5))
            capture(locale + " – Lignes")
            try tap(apply)
            try tap(settings)
            let toggle = app.switches["assistance.enable"].firstMatch
            XCTAssertTrue(toggle.waitForExistence(timeout: 5))
            capture(locale + " – Apparence")
            let panel = app.scrollViews.firstMatch
            for _ in 0..<4 where !toggle.isHittable {
                let start = panel.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.68))
                let end = panel.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.42))
                start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.1)
            }
            XCTAssertTrue(toggle.isHittable)
            capture(locale + " – Préférences")
        }
    }

    func testSearchResultsStayReachableWithKeyboard() async throws {
        try openMap()
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        let tab = app.buttons["Horaires"].firstMatch
        for _ in 0..<18 {
            try await Task.sleep(for: .milliseconds(210))
            if app.frame.width > app.frame.height && tab.isHittable { break }
        }
        try tap("Horaires")
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.wait(for: \.isHittable, toEqual: true, timeout: 5))
        field.tap()
        field.typeText("Charleroi-Central")
        let item = app.buttons["station.sncb.Charleroi-Central"].firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 9))
        capture("Clavier en paysage")
        let keyboard = app.keyboards.firstMatch
        if keyboard.exists {
            XCTAssertLessThan(item.frame.midY, keyboard.frame.minY)
        }
        XCTAssertTrue(item.wait(for: \.isHittable, toEqual: true, timeout: 5))
        item.tap()
        XCTAssertTrue(app.buttons.matching(identifier: "departure.sncb").firstMatch.waitForExistence(timeout: 10))
        capture("Gare en paysage")
    }

    func testWelcomeMapAndPlannerWithoutPermissions() throws {
        try launch()
        try tap("plan.to")
        XCTAssertTrue(app.textFields.firstMatch.waitForExistence(timeout: 4))
        try tap("Retour")
        try tap("Carte")
        XCTAssertTrue(app.buttons["Calculer l’itinéraire"].waitForExistence(timeout: 4))
        capture("Itinéraire")
        try tap("Transports")
        try tap("TEC")
        try tap("Métro")
        capture("Filtres")
        try tap("M2")
        let m2 = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'M2'"))
        _ = m2.firstMatch.waitForExistence(timeout: 4)
        try tap("Appliquer")
        capture("M2")
    }
    func testOptionalRiderAssistanceIsVisibleBeforeBoarding() throws {
        try launch()
        try tap("Paramètres")
        let toggle = app.switches["assistance.enable"].firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 4))
        XCTAssertTrue(toggle.isHittable)
        XCTAssertEqual(toggle.value as? String, "0")
        capture("Partage")
        let label = toggle.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5))
            .withOffset(CGVector(dx: -105, dy: 0))
        func verify(_ value: String) {
            let state = NSPredicate(format: "value == %@", value)
            let changed = XCTNSPredicateExpectation(predicate: state, object: toggle)
            wait(for: [changed], timeout: 3)
        }
        label.tap()
        verify("1")
        capture("Participation")
        let instructions = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'Tester avec deux téléphones'")).firstMatch
        XCTAssertTrue(instructions.wait(for: \.isHittable, toEqual: true, timeout: 4))
        instructions.tap()
        let tip = app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] 'Message Bluetooth reçu'")).firstMatch
        XCTAssertTrue(tip.waitForExistence(timeout: 4))
        capture("Test Bluetooth")
        XCTAssertEqual(toggle.value as? String, "1")
        toggle.tap()
        verify("0")
    }

    // Uses the local national timetable. At night, an upcoming bus may not
    // have a position yet. Never force it onto the map just to run the test.
    func testFollowingABusRespectsPanningAndTraffic() async throws {
        try openMap()
        try tap("Transports")
        try tap("STIB")
        try tap("Bus")
        try tap("Appliquer")
        try tap("Horaires")
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.wait(for: \.isHittable, toEqual: true, timeout: 5))
        field.tap()
        field.typeText("Porte de Namur")
        try tap("station.stib.Porte de Namur")

        let rows = app.buttons.matching(identifier: "departure.stib")
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 10))
        capture("Départs des bus")
        let follow = app.buttons["vehicle.follow"].firstMatch
        let traffic = app.descendants(matching: .any)["vehicle.traffic"].firstMatch
        var ready = false
        for index in 0..<4 {
            let item = rows.element(boundBy: index)
            guard item.waitForExistence(timeout: 8) else { break }
            for _ in 0..<2 where !item.isHittable { app.scrollViews.firstMatch.swipeUp() }
            guard item.isHittable else { break }
            item.tap()
            XCTAssertTrue(traffic.waitForExistence(timeout: 8))
            if follow.exists && follow.isEnabled && follow.label.contains("Plein écran") {
                ready = true
                break
            }
            try tap("Retour")
        }
        guard ready else { throw XCTSkip("No active bus at this stop has a position.") }
        try await Task.sleep(for: .seconds(1))
        let badge = app.descendants(matching: .any)["vehicle.badge"].firstMatch
        XCTAssertTrue(badge.waitForExistence(timeout: 3))
        XCTAssertGreaterThan(badge.frame.width, 28, "Keep room for the line number beside the destination.")
        XCTAssertTrue(badge.label.hasPrefix("Ligne "))
        let board = app.buttons["vehicle.board"].firstMatch
        if board.exists {
            XCTAssertTrue(board.isHittable)
            XCTAssertLessThanOrEqual(board.frame.maxY, app.frame.maxY - 18)
        }
        capture("Bus suivi")
        if !traffic.isHittable { app.scrollViews.firstMatch.swipeUp() }
        XCTAssertTrue(traffic.isHittable)
        traffic.tap()
        // Stay clear of the Google Maps attribution's hit area on short
        // phones and of the map controls on the right on larger ones.
        let top = app.buttons["Paramètres"].firstMatch.frame.maxY
        let bottom = badge.frame.minY - 30
        XCTAssertGreaterThan(bottom - top, 44)
        let map = app.coordinate(withNormalizedOffset: .init(dx: 0.37, dy: (top + bottom) / (2 * app.frame.height)))
        map.press(forDuration: 0.1, thenDragTo: map.withOffset(.init(dx: 85, dy: 10)))
        XCTAssertTrue(follow.wait(for: \.label, toEqual: "Suivre", timeout: 4))
        try await Task.sleep(for: .seconds(6))
        XCTAssertEqual(follow.label, "Suivre")
        capture("Déplacement manuel")
        if !follow.isHittable { app.scrollViews.firstMatch.swipeDown() }
        follow.tap()
        let lock = app.buttons["Suivre sur la carte"].firstMatch
        XCTAssertTrue(lock.wait(for: \.isSelected, toEqual: true, timeout: 6))
        try await Task.sleep(for: .seconds(1))
        capture("Carte recentrée")
        XCTAssertTrue(follow.isHittable)
        XCTAssertLessThanOrEqual(follow.frame.maxY, app.frame.maxY - 20, "Keep the whole action above the bottom edge.")
        try await Task.sleep(for: .seconds(5))
        XCTAssertTrue(lock.isSelected)
        capture("Actualisation du suivi")
        let tilt = app.buttons["2D"].firstMatch
        if tilt.isHittable {
            tilt.tap()
            try tap("3D")
            XCTAssertTrue(lock.isSelected)
        }
        let pivot = app.coordinate(withNormalizedOffset: .init(dx: 0.45, dy: 0.31))
        pivot.doubleTap()
        try await Task.sleep(for: .seconds(1))
        capture("Zoom pendant le suivi")
        XCTAssertTrue(lock.isSelected)
        if follow.label == "Détails" {
            follow.tap()
            XCTAssertTrue(traffic.wait(for: \.isHittable, toEqual: true, timeout: 5))
            capture("Retour aux détails")
        }
        try tap("Retour")
    }

    func testStationAndTrain() async throws {
        try launch()
        try tap("Horaires")
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText("Charleroi-Central")
        try tap("station.sncb.Charleroi-Central")
        let first = app.buttons.matching(identifier: "departure.sncb").firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 12))
        try tap("Ajouter aux favoris")
        let locate = app.buttons["Ma position"].firstMatch
        XCTAssertTrue(locate.wait(for: \.isHittable, toEqual: true, timeout: 5))
        let header = app.buttons["Paramètres"].firstMatch
        if header.frame.maxX < locate.frame.minX {
            // In a sidebar layout, map controls sit to the right of the panel.
            XCTAssertGreaterThan(locate.frame.minX, app.buttons["Retirer des favoris"].firstMatch.frame.maxX)
        } else {
            XCTAssertLessThan(locate.frame.maxY, app.frame.height * 0.5)
        }
        capture("Charleroi")
        try tap("Retirer des favoris")
        if !first.isHittable { app.scrollViews.firstMatch.swipeUp() }
        first.tap()
        XCTAssertTrue(app.buttons["Tout le trajet"].firstMatch.waitForExistence(timeout: 10))
        capture("Train")
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        let overview = app.buttons["Tout le trajet"].firstMatch
        XCTAssertTrue(overview.waitForExistence(timeout: 5))
        for _ in 0..<20 {
            try await Task.sleep(for: .milliseconds(200))
            if header.isHittable && locate.isHittable && header.frame.maxX < locate.frame.minX && overview.isHittable { break }
        }
        XCTAssertTrue(overview.wait(for: \.isHittable, toEqual: true, timeout: 5))
        XCTAssertLessThan(header.frame.maxX, locate.frame.minX)
        XCTAssertLessThan(overview.frame.maxX, locate.frame.minX)
        try await Task.sleep(for: .milliseconds(500))
        capture("Paysage")
    }

    private func station(_ target: String, _ label: String) throws {
        try tap(target)
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText(label)
        try tap("station.sncb." + label)
    }

    func testInlineLineAndTimeSurviveSearch() throws {
        try openMap()
        try tap("Carte")
        let m2 = app.buttons["M2"].firstMatch
        XCTAssertTrue(m2.wait(for: \.isHittable, toEqual: true, timeout: 5))
        try tap("M2")
        XCTAssertTrue(m2.wait(for: \.isSelected, toEqual: true, timeout: 5))
        capture("Accueil ouvert")
        try tap("plan.arrive")
        try tap("Appliquer")
        try tap("plan.from")
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText("Waterloo")
        try tap("station.tec.CHARLEROI Waterloo")
        XCTAssertTrue(app.buttons["plan.arrive"].firstMatch.wait(for: \.isSelected, toEqual: true, timeout: 5))
        XCTAssertTrue(m2.isSelected)
        capture("Départ Waterloo")
    }

    func testSingleLineAndWalkingToAnotherStop() async throws {
        try openMap()
        try tap("Carte")
        let m2 = app.buttons["M2"].firstMatch
        for _ in 0..<2 where !m2.isHittable { app.scrollViews.firstMatch.swipeUp() }
        try tap("M2")
        XCTAssertTrue(m2.wait(for: \.isSelected, toEqual: true, timeout: 5))
        for (target, input, name) in [
            ("plan.from", "Waterloo", "CHARLEROI Waterloo"),
            ("plan.to", "Leernes Rue Pastur", "LEERNES Rue Pastur")
        ] {
            let item = app.buttons[target].firstMatch
            if !item.isHittable { app.scrollViews.firstMatch.swipeDown() }
            try tap(target)
            let field = app.textFields.firstMatch
            XCTAssertTrue(field.wait(for: \.isHittable, toEqual: true, timeout: 5))
            field.tap()
            field.typeText(input)
            try tap("station.tec." + name)
        }
        let calculate = app.buttons["Calculer l’itinéraire"].firstMatch
        for _ in 0..<2 where !calculate.isHittable { app.scrollViews.firstMatch.swipeUp() }
        capture("M2 et marche")
        try tap("Calculer l’itinéraire")
        let option = app.buttons["journey.choice"].firstMatch
        XCTAssertTrue(option.waitForExistence(timeout: 12))
        capture("Départs directs")
        option.tap()
        let foot = app.buttons["walk.link.1"].firstMatch
        XCTAssertTrue(foot.waitForExistence(timeout: 6))
        #if targetEnvironment(simulator) && compiler(>=6.4)
        if let hinge = XCUIDevice.shared.hinge {
            defer { hinge.angle = .pi }
            let start = app.buttons["Démarrer"].firstMatch
            for angle: CGFloat in [0, .pi] {
                hinge.angle = angle
                XCTAssertTrue(start.wait(for: \.isHittable, toEqual: true, timeout: 5))
                try await Task.sleep(for: .milliseconds(1300))
                XCTAssertTrue(foot.exists)
                capture(angle == 0 ? "M2 sur écran extérieur" : "M2 sur écran intérieur")
            }
        }
        #endif
        for _ in 0..<3 where !foot.isHittable { app.scrollViews.firstMatch.swipeUp() }
        capture("Sortie à pied")
        try tap("walk.link.1")
        XCTAssertTrue(app.buttons["Démarrer la marche"].firstMatch.waitForExistence(timeout: 8))
        try await Task.sleep(for: .milliseconds(850))
        capture("Chemin à pied")
    }

    func testArriveByTrainJourney() async throws {
        try launch()
        try await checkTrainJourney(from: "Charleroi-Central", to: "Bruxelles-Midi")
    }

    func testCrossCountryOverviewOnANarrowMap() async throws {
        try openMap()
        try await checkTrainJourney(from: "Ostende", to: "Liège-Guillemins")
    }

    private func checkTrainJourney(from: String, to: String) async throws {
        try station("plan.from", from)
        try station("plan.to", to)
        try tap("plan.arrive")
        // The default deadline can fall after the last train. Choose a future
        // daytime service using the same wheels a passenger would use.
        let wheels = app.pickerWheels
        let date = wheels.element(boundBy: 0)
        XCTAssertTrue(date.waitForExistence(timeout: 5))
        let initialDay = try XCTUnwrap(date.value as? String)
        date.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.68)).tap()
        let advanced = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value != %@", initialDay), object: date)
        XCTAssertEqual(XCTWaiter.wait(for: [advanced], timeout: 4), .completed)
        wheels.element(boundBy: 1).adjust(toPickerWheelValue: "12")
        capture("Heure d’arrivée")
        try tap("Appliquer")
        capture("Arrivee")
        try tap("Calculer l’itinéraire")
        let journey = app.buttons.matching(identifier: "journey.choice").firstMatch
        XCTAssertTrue(journey.waitForExistence(timeout: 12))
        capture("Trajets")
        journey.tap()
        XCTAssertTrue(app.buttons["Démarrer"].firstMatch.waitForExistence(timeout: 5))
        try await Task.sleep(for: .milliseconds(850))
        capture("Trajet de \(from) à \(to)")
    }
}
