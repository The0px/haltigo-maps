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

    func testWelcomeMapAndPlannerWithoutPermissions() throws {
        try launch()
        try tap("Où vas-tu ?")
        XCTAssertTrue(app.buttons["Calculer l’itinéraire"].waitForExistence(timeout: 4))
        capture("Itinéraire")
        try tap("Retour")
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
        toggle.tap()
        verify("0")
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
        XCTAssertLessThan(locate.frame.maxY, app.frame.height * 0.5)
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
            if app.frame.width > app.frame.height && overview.frame.midX < app.frame.midX { break }
        }
        XCTAssertGreaterThan(app.frame.width, app.frame.height)
        XCTAssertTrue(overview.wait(for: \.isHittable, toEqual: true, timeout: 5))
        let settled = app.frame
        XCTAssertLessThan(overview.frame.midX, settled.midX)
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

    func testArriveByTrainJourney() throws {
        try launch()
        try tap("Où vas-tu ?")
        try station("plan.from", "Charleroi-Central")
        try station("plan.to", "Bruxelles-Midi")
        try tap("plan.arrive")
        try tap("Appliquer")
        capture("Arrivee")
        try tap("Calculer l’itinéraire")
        let journey = app.buttons.matching(identifier: "journey.choice").firstMatch
        XCTAssertTrue(journey.waitForExistence(timeout: 12))
        capture("Trajets")
        journey.tap()
        XCTAssertTrue(app.buttons["Démarrer"].firstMatch.waitForExistence(timeout: 5))
        capture("Correspondance")
    }
}
