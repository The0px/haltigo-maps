import Foundation

extension Language {
    func rideDay(_ time: Seconds, relativeTo now: Seconds) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = brusselsTime
        let day = calendar.startOfDay(for: Date(timeIntervalSince1970: Double(time)))
        let today = calendar.startOfDay(for: Date(timeIntervalSince1970: Double(now)))
        if day == today { return text("Aujourd’hui") }
        if day == calendar.date(byAdding: .day, value: 1, to: today) { return text("Demain") }
        return day.formatted(Date.FormatStyle(date: .abbreviated, time: .omitted, locale: locale, timeZone: brusselsTime))
    }
    func walkDistance(_ metres: Double) -> String {
        if metres < 1000 { return "\(Int(metres.rounded())) m" }
        return String(format: "%.1f km", locale: locale, metres / 1000)
    }
    func arrivalMargin(_ seconds: Seconds) -> String {
        if seconds < 0 { return "\((59 - seconds) / 60) min " + text("de retard") }
        if seconds < 60 { return text("Aucune marge à l’arrivée") }
        return "\(seconds / 60) min " + text("d’avance")
    }
}

// Only request pavement geometry when the rider opens one itinerary.
// The scheduled distance belongs to the link before each leg. The outer
// walk field is just the final walk. A different platform coordinate
// inside the same station never creates an extra journey on foot.
struct FootLink {
    let index: Int
    let from: Place
    let to: Place
    let next: Leg?
    let measured: Bool
}

extension Journey {
    var walkingSeconds: Double { walk + legs.reduce(0) { $0 + $1.walk } }
    var walkingMetres: Double { metres + legs.reduce(0) { $0 + $1.metres } }

    func link(_ i: Int, origin: Place?, destination: Place?) -> FootLink? {
        guard i >= 0, i <= legs.count, !legs.isEmpty else { return nil }
        let leg = legs.indices.contains(i) ? legs[i] : nil
        let start = i == 0 ? origin : legs[i-1].to.stop.point
        guard (leg?.walk ?? walk) > 0, let start, let end = leg?.from.stop.point ?? destination,
              start.id != end.id, start.coord.distance(end.coord) >= 15 else { return nil }
        func street(_ place: Place, _ access: Geo?) -> Place {
            guard let access else { return place }
            return Place(name: place.name, detail: place.detail, coord: access, stop: place.stop)
        }
        return FootLink(index: i, from: street(start, leg == nil ? access : nil),
                        to: street(end, leg?.access), next: leg,
                        measured: leg == nil ? access != nil : leg?.access != nil)
    }

    func links(origin: Place?, destination: Place?) -> [FootLink] {
        (0...legs.count).compactMap { link($0, origin: origin, destination: destination) }
    }

    func transferAtRisk(_ index: Int, margin: Int) -> Bool {
        guard index > 0, legs.indices.contains(index) else { return false }
        let seconds = paths[index]?.duration ?? Int(legs[index].walk)
        return legs[index - 1].to.arrival + seconds + margin > legs[index].from.departure
    }

    var leaveAt: Seconds {
        guard let leg = legs.first, let route = paths[0] else { return departure }
        return departure + Int(leg.walk) - route.duration
    }
    var arriveAt: Seconds {
        guard let leg = legs.last, let route = paths[legs.count] else { return arrival }
        return leg.to.arrival + route.duration
    }
    var overview: [Geo] { legs.flatMap(\.path) + paths.values.flatMap(\.path) }

    func path(from: Place, to: Place) -> Walk? {
        paths.values.first { route in
            guard let start = route.path.first, let end = route.path.last else { return false }
            return start.distance(from.coord) < 20 && end.distance(to.coord) < 20
        }
    }
}

// Shares the web policy. Count attempted calls before sending, never store
// search terms or locations. Denying a reservation keeps local routing usable.
struct DirectionsBudget: Decodable {
    let daily, maximum, day, window: Int
    static let limits = bundleData("directions", as: Self.self)
    @MainActor
    func reserve(at: Int, defaults: UserDefaults = .standard) -> Bool {
        let key = "routeReservations"
        let saved = defaults.array(forKey: key) as? [Int] ?? []
        let keep = saved.filter { at - $0 < window }
        guard keep.count < maximum, keep.filter({ at - $0 < day }).count < daily else { return false }
        defaults.set(keep + [at], forKey: key)
        return true
    }
}

extension Dashboard {
    func refineWalks(_ trip: Journey) {
        let links = trip.links(origin: resolvedOrigin, destination: destination)
        guard !links.isEmpty else { return }
        let pace = preferences.pace
        let lang = language
        load { [weak self] in
            for link in links {
                guard !Task.isCancelled, self?.itinerary?.id == trip.id, self?.page == .itinerary else { return }
                if let path = self?.itinerary?.path(from: link.from, to: link.to) {
                    self?.itinerary?.paths[link.index] = path
                    continue
                }
                do {
                    let path = try await Network.walk(link.from.coord, link.to.coord, lang, pace: pace, measured: link.measured)
                    guard let self, !Task.isCancelled, self.itinerary?.id == trip.id, self.page == .itinerary else { return }
                    self.itinerary?.paths[link.index] = path
                    self.routeVersion += 1
                } catch {
                    if Task.isCancelled { return }
                    self?.problem = "Les temps de marche sont estimés. Vérifie les correspondances sur place."
                }
            }
        }
    }
}
