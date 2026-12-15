import CoreLocation
import CoreMotion
import Observation

@MainActor @Observable
final class LocationFeed: NSObject, @preconcurrency CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private let pedometer = CMPedometer()
    private(set) var permission: CLAuthorizationStatus = .notDetermined
    private(set) var reading: Reading?
    private(set) var heading: Double?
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
        manager.delegate = self
        manager.headingFilter = 0.5
        manager.activityType = .otherNavigation
        manager.showsBackgroundLocationIndicator = true
    }

    func request() {
        if permission == .notDetermined { manager.requestWhenInUseAuthorization() }
        else { sync() }
    }

    func setVisible(_ active: Bool) { visible = active; sync() }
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

    func direction(_ now: Int) -> Double? {
        if let reading, reading.valid(now, maximum: 30), Double(now) - reading.time < 4,
           reading.speed >= 1.15, (0...360).contains(reading.bearing) { return reading.bearing }
        return heading
    }
    private func sync() {
        let run = allowed && (visible || guiding)
        manager.allowsBackgroundLocationUpdates = run && guiding
        manager.pausesLocationUpdatesAutomatically = !guiding
        manager.desiredAccuracy = guiding ? kCLLocationAccuracyBestForNavigation : kCLLocationAccuracyBest
        manager.distanceFilter = guiding ? 1 : 3
        if run {
            manager.startUpdatingLocation()
        } else {
            manager.stopUpdatingLocation()
            reading = nil
        }
        if run && visible && headingEnabled && CLLocationManager.headingAvailable() {
            manager.startUpdatingHeading()
        } else {
            manager.stopUpdatingHeading()
            heading = nil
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
        permission = manager.authorizationStatus
        sync()
        onNewFix?()
    }
    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard allowed, visible || guiding, let p = locations.last else { return }
        let fix = Reading(point: Geo(p.coordinate.longitude, p.coordinate.latitude),
                          time: p.timestamp.timeIntervalSince1970, accuracy: p.horizontalAccuracy,
                          speed: p.speed, bearing: p.course)
        guard fix.valid(unixTime(), maximum: 200), fix.time >= (reading?.time ?? 0) else { return }
        reading = fix
        onNewFix?()
    }
    func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
        if (error as? CLError)?.code == .denied {
            permission = manager.authorizationStatus
            sync()
            onNewFix?()
        }
    }
    func locationManager(_ manager: CLLocationManager, didUpdateHeading next: CLHeading) {
        guard headingEnabled, visible, allowed, next.headingAccuracy >= 0, next.headingAccuracy < 40 else { return }
        let angle = next.trueHeading >= 0 ? next.trueHeading : next.magneticHeading
        if angle.isFinite { heading = angle }
    }
}
