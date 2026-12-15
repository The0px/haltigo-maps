import Observation
import SwiftUI

enum Page: Equatable {
    case home, planner, search, filters, favorites, board, line, journeys, itinerary, vehicle, walking, ride, alerts, settings
}
enum Selection { case departure, arrival, timetable, line }
enum Focus { case free, rider, vehicle, driver, pedestrian }
enum Viewport {
    case point(Geo, Float)
    case fit([Geo])
    case north
}
enum Level { case small, middle, large }

struct UserPrefs {
    var voice: Bool { didSet { defaults.set(voice, forKey: "voice") } }
    var alerts: Bool { didSet { defaults.set(alerts, forKey: "alerts") } }
    var pitch: Bool { didSet { defaults.set(pitch, forKey: "pitch") } }
    var models: Bool { didSet { defaults.set(models, forKey: "models") } }
    var pace: String { didSet { defaults.set(pace, forKey: "pace") } }
    var margin: Int { didSet { defaults.set(margin, forKey: "margin") } }
    private let defaults: UserDefaults
    init(_ defaults: UserDefaults) {
        self.defaults = defaults
        voice = defaults.bool(forKey: "voice")
        alerts = defaults.bool(forKey: "alerts")
        pitch = defaults.object(forKey: "pitch") as? Bool ?? true
        models = defaults.object(forKey: "models") as? Bool ?? true
        pace = defaults.string(forKey: "pace") ?? "normal"
        margin = defaults.object(forKey: "margin") as? Int ?? 60
    }
    var speed: Double { pace == "relaxed" ? 1.06 : pace == "brisk" ? 1.55 : 1.32 }
}

@MainActor @Observable
final class Dashboard {
    let defaults: UserDefaults
    let gps = LocationFeed()
    let guide = LiveGuide()
    var preferences: UserPrefs
    var language: Language
    var city: City
    var welcomed: Bool
    var readEdition: String?
    var hasNews: Bool { welcomed && !active && Handbook.current.edition != readEdition }
    var favorites: [Stop]
    var page: Page = .home
    var level: Level = .small
    var history = [Page]()
    var selection: Selection = .arrival
    var filter = Filter()
    var searchText = ""
    var search = SearchResult.empty
    var places = [Place]()
    var origin: Place?
    var destination: Place?
    var useLocation = false
    var at = Date.now
    var scheduled = false
    var arriveBy = false
    var vehicleChoices: [Vehicle] = []
    var timePicker = false
    var pickerArrival = false
    var boardAt: Date?
    var boardTimestamp: Int { boardAt.map { Int($0.timeIntervalSince1970) } ?? unixTime() }
    var plans = [Journey]()
    var itinerary: Journey?
    var itineraryIndex = 0
    var board: Board?
    var line: LineDetail?
    var trip: Trip?
    var tripStart = 0
    var tripEnd = 1
    var suggestions = [Stop]()
    var area = Area.empty
    var offline = false
    var storedBoard = false
    var busy = false
    var problem: String?
    var notificationError = false
    var center: Geo
    var zoom: Float = 15.8
    var mapVersion = 0
    var routeVersion = 0
    var fleetVersion = 0
    var cameraVersion = 0
    var viewport: Viewport?
    var focus: Focus = .free {
        didSet {
            if oldValue == .rider && focus != .rider && !walkStarted { compass = false }
        }
    }
    var compass = false {
        didSet { gps.compass(compass) }
    }
    var headingUp: Bool { focus == .rider && compass }
    var visible = false
    var now = unixTime()
    var ride: RideRoute?
    var progress: ProgressReading?
    var walking: WalkProgress?
    var walkTarget: Place?
    var walkNext: Leg?
    var walkStarted = false
    var upcoming: String?
    var shareNextRide = false
    var sharing: Assistance?
    var peerHint: Assistance.Sample?
    var shareError = false
    var markedStop = -1
    var notice: String?
    var guidanceSince = 0

    @ObservationIgnored var contentTask: Task<Void, Never>?
    @ObservationIgnored var searchTask: Task<Void, Never>?
    @ObservationIgnored var areaTask: Task<Void, Never>?
    @ObservationIgnored var tripTask: Task<Void, Never>?
    @ObservationIgnored var boardTask: Task<Void, Never>?
    @ObservationIgnored var sharingTask: Task<Void, Never>?
    private(set) var lastQuery: Geo?
    @ObservationIgnored var lastRadius = 0
    @ObservationIgnored var lastArea = 0
    @ObservationIgnored var lastTrip = 0
    @ObservationIgnored var lastBoard = 0
    @ObservationIgnored var lastShare = 0
    @ObservationIgnored var waitingForPosition = false
    @ObservationIgnored var pendingGuidance: (() -> Void)?

    init(defaults: UserDefaults = .standard) {
        #if DEBUG && targetEnvironment(simulator)
        let defaults = ProcessInfo.processInfo.arguments.contains("-FreshProfile")
            ? UserDefaults(suiteName: "app.haltigo.test." + UUID().uuidString) ?? defaults : defaults
        #endif
        self.defaults = defaults
        let lang = defaults.string(forKey: "language").flatMap(Language.init(rawValue:)) ?? .system
        language = lang
        let home = City.home(lang, id: defaults.string(forKey: "home"))
        city = home
        center = home.coord
        preferences = UserPrefs(defaults)
        welcomed = defaults.bool(forKey: "welcomed")
        readEdition = defaults.string(forKey: "news.edition")
        favorites = defaults.data(forKey: "stars").flatMap { try? JSONDecoder().decode([Stop].self, from: $0) } ?? []
        gps.onNewFix = { [weak self] in self?.newFix() }
        expireBoards()
    }

    var active: Bool { ride != nil || walkStarted }
    var timestamp: Int { scheduled ? Int(at.timeIntervalSince1970) : unixTime() }
    var position: Geo? {
        guard let reading = gps.reading, reading.valid(now, maximum: 100), reading.point.inRegion else { return nil }
        return reading.point
    }
    var direction: Double? { compass ? gps.heading : nil }
    var underground: Bool {
        guard let trip, page == .ride || page == .vehicle else { return false }
        if let progress, progress.source != .stale { return trip.underground(progress.offset) }
        guard let display = trip.display, display.current(at: now), let offset = display.offset,
              display.done != true, display.waiting != true else { return false }
        return trip.underground(offset)
    }

    var trackedPosition: VehiclePosition? {
        if let ride, let progress, ride.run == trip?.run, progress.source != .stale {
            return VehiclePosition(coord: ride.course.point(progress.offset), track: ride.course, offset: progress.offset)
        }
        return trip?.display?.position(at: Double(now))
    }
    var alerts: [Warning] {
        var seen = Set<Warning>()
        let list = (trip?.alerts ?? []) + (board?.alerts ?? []) + (itinerary?.alerts ?? []) + area.traffic.flatMap(\.alerts)
        return list.filter { seen.insert($0).inserted }
    }
    func selectLanguage(_ value: Language) {
        language = value
        defaults.set(value.rawValue, forKey: "language")
        if !welcomed { city = City.home(value, id: nil) }
        invalidateArea()
    }
    func selectCity(_ value: City) {
        city = value
        defaults.set(value.id, forKey: "home")
        center = value.coord
        invalidateArea()
        if welcomed {
            filter = Filter()
            home()
            move(.point(center, 15.8))
        }
    }
    func markNewsRead() {
        readEdition = Handbook.current.edition
        defaults.set(readEdition, forKey: "news.edition")
    }

    func enter() {
        markNewsRead()
        welcomed = true
        defaults.set(true, forKey: "welcomed")
        defaults.set(language.rawValue, forKey: "language")
        selectCity(city)
        gps.setVisible(visible)
    }
    func setVisible(_ active: Bool) {
        visible = active
        gps.setVisible(active && welcomed)
        if active {
            lastArea = 0
            lastTrip = 0
            pulse()
        } else {
            areaTask?.cancel()
            areaTask = nil
            boardTask?.cancel()
            boardTask = nil
            if !self.active { tripTask?.cancel(); tripTask = nil }
        }
    }
    func pulse() {
        now = unixTime()
        guard welcomed, visible || active else { return }
        if visible && now - lastArea >= 5 { refreshArea() }
        if (page == .vehicle || ride != nil), now - lastTrip >= 5 { refreshTrip() }
        if visible, page == .board, now - lastBoard >= 15, boardAt == nil { refreshBoard() }
        if active { navigate() }
    }
    func newFix() {
        now = unixTime()
        if gps.denied {
            compass = false
            waitingForPosition = false
            pendingGuidance = nil
            if active { stopGuidance() }
        }
        if gps.allowed, let start = pendingGuidance {
            pendingGuidance = nil
            start()
        }
        if waitingForPosition, let position {
            waitingForPosition = false
            move(.point(position, 16.8), following: .rider)
        }
        if active { navigate() }
    }
    func toggleBearing() {
        if headingUp {
            compass = false
            move(.north, following: .rider)
        } else {
            guard !gps.denied else { problem = "Localisation désactivée"; return }
            compass = true
            if focus != .rider || position == nil { locate() }
        }
    }
    func locate() {
        if let position { move(.point(position, max(zoom, 16.6)), following: .rider) }
        else {
            waitingForPosition = true
            gps.request()
            if gps.denied { problem = "Localisation désactivée" }
        }
    }
    func move(_ action: Viewport, following: Focus = .free) {
        viewport = action
        focus = following
        cameraVersion += 1
    }
    func changeViewport(_ point: Geo, _ zoom: Float) {
        center = point
        self.zoom = zoom
        if let lastQuery, matchesViewport(lastQuery, radius: lastRadius) { return }
        refreshArea()
    }
    var queryRadius: Int { zoom < 11 ? 14000 : zoom < 13 ? 6500 : zoom < 15 ? 3200 : 1400 }
    func matchesViewport(_ point: Geo, radius: Int) -> Bool {
        radius == queryRadius && center.areaCenter.distance(point) <= Double(radius) * 0.34
    }
    func invalidateArea() {
        lastArea = 0
        lastQuery = nil
        areaTask?.cancel()
        areaTask = nil
        area = .empty
        suggestions = []
        mapVersion += 1
        fleetVersion += 1
    }
    func refreshArea() {
        guard visible, welcomed, areaTask == nil else { return }
        let point = center.areaCenter, radius = queryRadius
        let requestTracks = lastQuery.map { !matchesViewport($0, radius: lastRadius) } ?? true
        var q = TransitQuery("area", language, filter)
        q.center = point
        q.radius = radius
        q.tracks = requestTracks
        q.native = true
        lastArea = now
        areaTask = Task { [weak self] in
            do {
                var response = try await Network.send(.transit, q, as: Area.self)
                guard let self, !Task.isCancelled else { return }
                // A zoom or pan may finish before the response. Keep the current
                // overlay until we have the matching stops, tracks and vehicles.
                guard self.matchesViewport(point, radius: radius) else {
                    self.areaTask = nil
                    self.refreshArea()
                    return
                }
                if !requestTracks { response.tracks = self.area.tracks }
                else {
                    self.lastQuery = point
                    self.lastRadius = radius
                    self.mapVersion += 1
                }
                self.area = response
                self.suggestions = Array(response.stops.sorted { $0.coord.distance(point) < $1.coord.distance(point) }.prefix(10))
                self.fleetVersion += 1
                self.offline = false
            } catch {
                guard let self, !Task.isCancelled else { return }
                self.offline = true
            }
            guard let self, !Task.isCancelled else { return }
            self.areaTask = nil
        }
    }
    func filterChanged() {
        invalidateArea()
        refreshArea()
    }

    func show(_ next: Page, _ detent: Level = .middle) {
        contentTask?.cancel()
        searchTask?.cancel()
        problem = nil
        busy = false
        if next != page {
            if history.count >= 16 { history.removeFirst() }
            history.append(page)
        }
        page = next
        level = detent
        routeVersion += 1
        fleetVersion += 1
    }
    func home() {
        if active {
            page = ride != nil ? .ride : .walking
            history = Array(history.prefix(while: { $0 != page }))
            level = .small
            routeVersion += 1
            fleetVersion += 1
            return
        }
        show(.home, .small)
        history = []
        tripTask?.cancel()
        tripTask = nil
        trip = nil
        board = nil
        boardAt = nil
        boardTask?.cancel()
        boardTask = nil
        itinerary = nil
        line = nil
        walking = nil
        walkNext = nil
        focus = .free
        compass = false
        pendingGuidance = nil
    }
    func back() {
        if active && (page == .ride || page == .walking) { level = .small; return }
        let to = history.popLast() ?? .home
        if page == .vehicle {
            tripTask?.cancel()
            tripTask = nil
            trip = nil
            focus = .free
        }
        if page == .walking && !walkStarted {
            walking = nil
            walkNext = nil
            focus = .free
        }
        if to == .home { home(); return }
        page = to
        contentTask?.cancel()
        searchTask?.cancel()
        busy = false
        problem = nil
        pendingGuidance = nil
        level = active ? .small : (to == .planner || to == .filters || to == .journeys ? .large : .middle)
        routeVersion += 1
        fleetVersion += 1
        if to == .board, let stop = board?.stop {
            move(.point(stop.coord, 17.6))
            refreshBoard(force:true)
        }
        if to == .vehicle, let trip, trip.display?.motion != nil { followVehicle() }
        if to == .itinerary, let itinerary { move(.fit(itinerary.overview)) }
    }

    func load(_ work: @escaping @MainActor () async throws -> Void) {
        contentTask?.cancel()
        busy = true
        problem = nil
        contentTask = Task { [weak self] in
            do { try await work() }
            catch { if !Task.isCancelled { self?.problem = "Connexion indisponible. Réessaie dans un instant." } }
            if !Task.isCancelled { self?.busy = false }
        }
    }
}
