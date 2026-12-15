import CoreLocation
import CoreMotion
import Observation

enum LocationStatus: Equatable {
    case unrequested, denied, searching, unavailable, outside, approximate, lastKnown, ready

    static func resolve(_ fix: Reading?, precise: Bool, now: Int, failed: Bool,
                        maximum: Double = Reading.planningAccuracy) -> Self {
        guard let fix, fix.displayable(at: now) else { return failed ? .unavailable : .searching }
        guard fix.point.inRegion else { return .outside }
        if !fix.valid(now, maximum: 25_000) { return .lastKnown }
        return precise && fix.accuracy <= maximum ? .ready : .approximate
    }

    var message: String {
        switch self {
        case .unrequested: "Autoriser la localisation"
        case .denied: "Localisation désactivée"
        case .searching: "Recherche du signal GPS…"
        case .unavailable: "Position introuvable pour le moment"
        case .outside: "Ta position est hors de la zone desservie."
        case .approximate: "Position approximative"
        case .lastKnown: "Dernière position connue"
        case .ready: "Localisation activée"
        }
    }
}

@MainActor @Observable
final class LocationFeed: NSObject, @preconcurrency CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private let pedometer = CMPedometer()
    private(set) var permission: CLAuthorizationStatus = .notDetermined
    private var lastFix: Reading?
    private(set) var precise = false
    private var started: Int?
    private var failed = false
    private var requestingAccuracy = false
    private(set) var precisionDeclined = false
    var reading: Reading? { precise && allowed ? lastFix : nil }
    func mapFix(at now: Int) -> Reading? {
        guard allowed, let lastFix, lastFix.displayable(at: now), lastFix.point.inRegion else { return nil }
        return lastFix
    }
    func status(at now: Int, maximum: Double = Reading.planningAccuracy) -> LocationStatus {
        if denied { return .denied }
        if !allowed { return .unrequested }
        let timedOut = started.map { now - $0 >= 12 } ?? false
        return .resolve(lastFix, precise: precise, now: now, failed: failed || timedOut, maximum: maximum)
    }

    private(set) var heading: Double?
    private var byCourse = false
    private var lastHeadingTime = Date.distantPast
    private var lastStep = 0
    private var stepCount = 0
    private var visible = false
    private var guiding = false
    private var moving = false
    private var headingEnabled = false
    var onNewFix: (() -> Void)?

    var allowed: Bool { permission == .authorizedWhenInUse || permission == .authorizedAlways }
    var denied: Bool { permission == .denied || permission == .restricted }
    var stepping: Bool { unixTime() - lastStep < 5 }

    override init() {
        super.init()
        permission = manager.authorizationStatus
        precise = manager.accuracyAuthorization == .fullAccuracy
        manager.delegate = self
        manager.headingFilter = 0.25
        manager.activityType = .otherNavigation
        manager.showsBackgroundLocationIndicator = true
    }

    func request(preciseIfNeeded: Bool = false) {
        refreshAuthorization()
        if permission == .notDetermined {
            manager.requestWhenInUseAuthorization()
            return
        }
        guard allowed else { return }
        sync(restart: preciseIfNeeded || status(at: unixTime()) != .ready)
        if preciseIfNeeded && visible && !precise && !requestingAccuracy && !precisionDeclined {
            requestingAccuracy = true
            manager.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "Navigation") { [weak self] _ in
                Task { @MainActor in
                    guard let self else { return }
                    self.requestingAccuracy = false
                    self.locationManagerDidChangeAuthorization(self.manager)
                    self.precisionDeclined = self.allowed && !self.precise
                }
            }
        }
    }

    private func refreshAuthorization() {
        permission = manager.authorizationStatus
        let nowPrecise = manager.accuracyAuthorization == .fullAccuracy
        if precise != nowPrecise || !allowed { lastFix = nil }
        if nowPrecise || !allowed { precisionDeclined = false }
        precise = nowPrecise
    }

    func setVisible(_ active: Bool) {
        visible = active
        refreshAuthorization()
        sync()
    }

    func guide(_ active: Bool) {
        guard guiding != active else { return }
        guiding = active
        sync()
    }

    func compass(_ enabled: Bool) {
        guard enabled != headingEnabled else { return }
        headingEnabled = enabled
        sync()
    }

    func orient(_ direction: CLDeviceOrientation) {
        guard direction != manager.headingOrientation else { return }
        manager.headingOrientation = direction
        heading = nil
    }
    func direction(_ now: Int) -> Double? {
        if !byCourse, let heading { return heading }
        if let reading, reading.valid(now, maximum: 30), Double(now) - reading.time < 4,
           reading.speed >= 1.15, (0...360).contains(reading.bearing) { return reading.bearing }
        return heading
    }
    private func sync(restart: Bool = false) {
        let run = allowed && (visible || guiding)
        manager.allowsBackgroundLocationUpdates = run && guiding
        manager.pausesLocationUpdatesAutomatically = false
        manager.desiredAccuracy = guiding ? kCLLocationAccuracyBestForNavigation : kCLLocationAccuracyBest
        // A distance filter can starve an idle passenger of fresh fixes.
        manager.distanceFilter = kCLDistanceFilterNone
        if run {
            if started == nil || restart {
                if restart { manager.stopUpdatingLocation() }
                started = unixTime()
                failed = false
                manager.startUpdatingLocation()
                if let cached = manager.location, cached.timestamp.timeIntervalSinceNow > -15 { accept([cached]) }
            }
        } else {
            if started != nil { manager.stopUpdatingLocation() }
            started = nil
            lastFix = nil
            failed = false
        }
        if run && visible && headingEnabled && CLLocationManager.headingAvailable() {
            manager.startUpdatingHeading()
        } else {
            manager.stopUpdatingHeading()
            heading = nil
            byCourse = false
        }
        let count = run && guiding && CMPedometer.isStepCountingAvailable()
        if count == moving { return }
        moving = count
        if count {
            stepCount = 0
            pedometer.startUpdates(from: .now) { [weak self] data, _ in
                guard let steps = data?.numberOfSteps.intValue else { return }
                Task { @MainActor in
                    guard let self, self.moving else { return }
                    if steps > self.stepCount { self.lastStep = unixTime() }
                    self.stepCount = steps
                }
            }
        } else {
            pedometer.stopUpdates()
            lastStep = 0
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        refreshAuthorization()
        sync()
        onNewFix?()
    }
    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard allowed, visible || guiding else { return }
        accept(locations)
    }
    private func accept(_ locations: [CLLocation]) {
        let now = unixTime()
        for p in locations.reversed() {
            let fix = Reading(point: Geo(p.coordinate.longitude, p.coordinate.latitude),
                              time: p.timestamp.timeIntervalSince1970, accuracy: p.horizontalAccuracy,
                              speed: p.speed, bearing: p.course)
            guard fix.displayable(at: now), fix.time >= (lastFix?.time ?? 0) else { continue }
            if let lastFix, fix.time == lastFix.time && lastFix.accuracy <= fix.accuracy { continue }
            byCourse = travelCourse(wasDriving: byCourse, speed: fix.speed)
            lastFix = fix
            failed = false
            onNewFix?()
            break
        }
    }
    func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
        if (error as? CLError)?.code == .denied {
            refreshAuthorization()
            sync()
        }
        failed = (error as? CLError)?.code != .locationUnknown
        onNewFix?()
    }
    func locationManager(_ manager: CLLocationManager, didUpdateHeading next: CLHeading) {
        guard headingEnabled, visible, allowed, next.headingAccuracy >= 0, next.headingAccuracy < 40 else { return }
        guard next.timestamp > lastHeadingTime, next.timestamp.timeIntervalSinceNow > -1 else { return }
        lastHeadingTime = next.timestamp
        let angle = next.trueHeading >= 0 ? next.trueHeading : next.magneticHeading
        if angle.isFinite { heading = angle }
    }
}
