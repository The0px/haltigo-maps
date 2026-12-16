import Foundation

private struct SavedBoard: Codable {
    let saved: Int
    let language: Language
    let departures: [Departure]

    init(_ board: Board, at: Int, language: Language) {
        saved = at
        self.language = language
        departures = board.departures.filter { !$0.cancelled && $0.scheduled >= at && $0.scheduled <= at + 86400 }
            .prefix(32).map { d in
                Departure(line: d.line, ref: d.ref, day: d.day, destination: d.destination, status: "planned",
                          number: d.number, platform: nil, index: d.index, departure: d.scheduled,
                          scheduled: d.scheduled, estimated: nil)
            }
    }
}

extension Dashboard {
    func star(_ item: Stop) {
        if favorites.contains(where: { $0.id == item.id }) {
            favorites.removeAll { $0.id == item.id }
            defaults.removeObject(forKey: "board." + item.id)
        } else {
            favorites.append(item)
            if let board, board.stop.id == item.id, !storedBoard { save(board) }
        }
        defaults.set(try? JSONEncoder().encode(favorites), forKey: "stars")
    }

    private func save(_ board: Board) {
        guard favorites.contains(where: { $0.id == board.stop.id }), filter == Filter(), boardAt == nil else { return }
        let record = SavedBoard(board, at: now, language: language)
        defaults.set(try? JSONEncoder().encode(record), forKey: "board." + board.stop.id)
    }
    func expireBoards() {
        for stop in favorites {
            let key = "board." + stop.id
            if let data = defaults.data(forKey: key) {
                guard let record = try? JSONDecoder().decode(SavedBoard.self, from: data), (0...86400).contains(now - record.saved) else {
                    defaults.removeObject(forKey: key)
                    continue
                }
            }
        }
    }
    private func cached(_ stop: Stop) -> Board? {
        let key = "board." + stop.id
        guard favorites.contains(where: { $0.id == stop.id }), let data = defaults.data(forKey: key),
              let stored = try? JSONDecoder().decode(SavedBoard.self, from: data),
              (0...86400).contains(now - stored.saved), language == stored.language else { return nil }
        let departures = stored.departures.filter {
            $0.scheduled >= boardTimestamp && ($0.line.mode == filter.mode || filter.mode == nil) &&
            (filter.line == nil || $0.line.id == filter.line?.id) && (filter.network == nil || filter.network == $0.line.operator)
        }
        guard !departures.isEmpty else { return nil }
        return Board(stop: stop, departures: departures, nearby: [], alerts: [])
    }

    func choose(_ field: Selection) {
        selection = field
        searchText = ""
        search = .empty
        places = []
        show(.search, .large)
    }
    func lookup() {
        searchTask?.cancel()
        let input = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        search = .empty
        places = []
        problem = nil
        guard !input.isEmpty else { busy = false; return }
        // A timetable is scoped like its board. Walks may start or end at
        // a stop that is not served by the selected line.
        let endpoint = selection == .arrival || selection == .departure
        var q = TransitQuery("search", language, endpoint ? Filter() : filter)
        if selection == .line { q.line = nil }
        if endpoint {
            q.stopsOnly = true
            q.preferredLine = filter.line?.id
        }
        q.query = String(input.prefix(120))
        q.near = center.areaCenter
        let geocode = input.count >= 3 && endpoint
        busy = true
        searchTask = Task { [weak self, q] in
            do {
                try await Task.sleep(for: .milliseconds(350))
                async let request = Network.send(.transit, q, as: SearchResult.self)
                async let addresses = geocode ? try? Network.send(.search, ["query": input], as: [Place].self) : nil
                let result = try await request
                guard !Task.isCancelled else { return }
                self?.search = result
                let places = await addresses
                guard !Task.isCancelled else { return }
                self?.places = places ?? []
            } catch {
                if !Task.isCancelled { self?.problem = "Recherche indisponible" }
            }
            if !Task.isCancelled { self?.busy = false }
        }
    }
    func pick(_ place: Place) {
        guard selection != .timetable else {
            if let stop = place.stop { back(); openBoard(stop) }
            return
        }
        if selection == .departure {
            origin = place
            useLocation = false
        } else {
            destination = place
        }
        back()
        if page != .planner {
            if origin == nil && position != nil { useLocation = true }
            show(.planner, .large)
        }
    }
    func fromGPS() {
        useLocation = true
        origin = nil
        gps.request(preciseIfNeeded: true)
        if page == .search { back() }
        if page != .planner { show(.planner, .large) }
    }
    func swap() {
        let from = resolvedOrigin
        guard !useLocation || from != nil else { problem = locationStatus.message; return }
        guard from != nil || destination != nil else { return }
        origin = destination
        destination = from
        useLocation = false
    }
    var offersDirectWalk: Bool {
        guard let origin = resolvedOrigin, let destination else { return false }
        return origin.coord.distance(destination.coord) <= 15000
    }
    var resolvedOrigin: Place? {
        if useLocation { return position.map { Place(name: language.text("Ma position"), coord: $0) } }
        return origin
    }
    func openBoard(_ stop: Stop) {
        if active { return }
        boardTask?.cancel()
        boardTask = nil
        board = Board(stop: stop, departures: [], nearby: [], alerts: [])
        if page != .board { boardAt = nil; show(.board, .middle) }
        routeVersion += 1
        move(.point(stop.coord, max(zoom, 17.6)))
        refreshBoard(force: true)
    }
    func refreshBoard(force: Bool = false) {
        guard let stop = board?.stop, boardTask == nil || force else { return }
        boardTask?.cancel()
        lastBoard = now
        if force { busy = true }
        problem = nil
        var q = TransitQuery("board", language, filter)
        q.stop = stop.id
        q.at = boardTimestamp
        q.traffic = boardAt == nil
        boardTask = Task { [weak self] in
            do {
                let b = try await Network.send(.transit, q, as: Board.self)
                guard let self, !Task.isCancelled else { return }
                self.board = b
                self.save(b)
                self.storedBoard = false
            } catch {
                guard let self, !Task.isCancelled else { return }
                self.board = self.cached(stop) ?? Board(stop: stop, departures: [], nearby: [], alerts: [])
                self.storedBoard = true
                if self.page == .board { self.problem = "Hors connexion" }
            }
            guard !Task.isCancelled else { return }
            if self?.page == .board { self?.busy = false }
            self?.boardTask = nil
        }
    }

    func openLine(_ line: Line) {
        if selection == .line && page == .search {
            filter.selectLine(line)
            filterChanged()
            back()
            if page == .home { level = .large }
            return
        }
        self.line = nil
        show(.line)
        var q = TransitQuery("line", language)
        q.line = line.id
        q.at = timestamp
        load { [weak self] in
            let detail = try await Network.send(.transit, q, as: LineDetail.self)
            guard !Task.isCancelled else { return }
            self?.line = detail
            self?.routeVersion += 1
            if let path = detail.variants.first?.path { self?.move(.fit(path)) }
        }
    }
    func plan() {
        guard pendingMetro == nil else { return }
        guard let from = resolvedOrigin, let destination else {
            problem = useLocation && position == nil ? locationStatus.message : "Choisis le départ et l’arrivée."
            return
        }
        var q = TransitQuery("plan", language, filter)
        q.from = from.endpoint
        q.to = destination.endpoint
        q.at = timestamp
        q.arriveBy = scheduled && arriveBy
        q.margin = preferences.margin
        q.speed = preferences.speed
        plans = []
        load { [weak self] in
            let result = try await Network.send(.transit, q, as: JourneyResult.self)
            guard let self, !Task.isCancelled else { return }
            self.plans = result.journeys.filter { !$0.legs.isEmpty }
            self.show(.journeys, .large)
        }
    }
    func openItinerary(_ item: Journey) {
        itineraryIndex = 0
        itinerary = item
        show(.itinerary, .middle)
        let points = item.links(origin: resolvedOrigin, destination: destination).flatMap { [$0.from.coord, $0.to.coord] }
        move(.fit(item.overview + points))
        refineWalks(item)
    }

    func openTrip(_ run: RunID, start: Int? = nil, leg: Leg? = nil) {
        guard !active else { return }
        tripTask?.cancel()
        tripTask = nil
        trip = nil
        focus = .free
        stopLocating()
        let gesture = mapGestures
        show(.vehicle, .middle)
        lastTrip = now
        load { [weak self] in
            let result = try await Network.trip(run, self?.language ?? .fr)
            guard let self, !Task.isCancelled else { return }
            if let leg, !result.accepts(leg) { self.problem = "Les horaires ont changé. Relance la recherche."; return }
            self.trip = result
            let suggested = min(max(0, result.display?.index ?? 0), result.calls.count - 2)
            self.tripStart = leg?.start ?? min(start ?? max(0, suggested - (result.display?.stopped == true ? 0 : 1)), result.calls.count - 2)
            self.tripEnd = leg?.end ?? result.calls.lastIndex(where: { $0.alight && !$0.cancelled }) ?? result.calls.count - 1
            self.routeVersion += 1
            self.fleetVersion += 1
            guard gesture == self.mapGestures else { return }
            if result.display?.motion != nil { self.followVehicle(compact: false) }
            else if let start, result.calls.indices.contains(start) {
                self.move(.point(result.calls[start].stop.coord, 17.8))
            } else { self.move(.fit(result.path)) }
        }
    }
    func followVehicle(compact: Bool = true) {
        guard let pose = trackedPosition else { problem = "Position indisponible"; return }
        if compact { level = .small }
        guard focus != .vehicle else { return }
        if compact, zoom >= 15.5 { move(.recenter(pose.coord), following: .vehicle) }
        else { move(.point(pose.coord, max(16.6, zoom)), following: .vehicle) }
    }

    func refreshTrip() {
        guard let trip, tripTask == nil else { return }
        lastTrip = now
        tripTask = Task { [weak self] in
            do {
                let result = try await Network.trip(trip.run, self?.language ?? .fr, previous: trip)
                guard let self, !Task.isCancelled, self.trip?.run == result.run else { return }
                if let ride = self.ride, !ride.matches(result) {
                    self.stopGuidance()
                    self.problem = "Les horaires ont changé. Relance la recherche."
                } else if trip.platformKey != result.platformKey || trip.path.count != result.path.count {
                    if let ride = self.ride {
                        self.ride = RideRoute(result, from: ride.from, to: ride.to)
                        self.progress = nil
                        if self.ride == nil { self.stopGuidance() }
                    }
                    self.routeVersion += 1
                }
                self.trip = result
                self.fleetVersion += 1
                self.offline = false
                if self.active { self.navigate() }
            } catch {
                if !Task.isCancelled { self?.offline = true }
            }
            if !Task.isCancelled { self?.tripTask = nil }
        }
    }

    func previewWalk(_ link: FootLink) {
        previewWalk(from: link.from, to: link.to, then: link.next, measured: link.measured)
    }
    func previewWalk(from: Place, to: Place, then: Leg? = nil, measured: Bool = false) {
        guard !active else { return }
        let existing = page == .itinerary ? itinerary?.path(from: from, to: to) : nil
        let lang = language, pace = preferences.pace
        load { [weak self] in
            let result: Walk
            if let existing { result = existing }
            else { result = try await Network.walk(from.coord, to.coord, lang, pace: pace, measured: measured) }
            guard let self, !Task.isCancelled else { return }
            self.walkTarget = to
            self.walkNext = then
            self.walking = WalkProgress(result)
            self.show(.walking)
            self.move(.fit(result.path))
        }
    }
}
