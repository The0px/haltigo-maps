import Foundation

extension Dashboard {
    static let charleroiLines = ["M2", "M3", "M4"]
    var offersMetroShortcuts: Bool {
        city.id == "charleroi" && (filter.network == nil || filter.network == "tec")
            && (filter.mode == nil || filter.mode == .metro)
    }

    var showsLineChoices: Bool { page == .filters || page == .planner || page == .home }

    var mainTab: Page? {
        guard !active, page == .home || history == [.home] else { return nil }
        switch page {
        case .home, .favorites, .filters: return page
        case .search where selection == .timetable: return .search
        default: return nil
        }
    }

    func openTab(_ next: Page) {
        guard let current = mainTab else { return }
        if next == current {
            level = next == .home && level == .large ? .small : .large
            return
        }
        if page != .home { home() }
        switch next {
        case .search: choose(.timetable)
        case .favorites, .filters: show(next, .large)
        default: break
        }
    }

    // One small lookup resolves all three shortcuts. Only the most recent
    // pending tap may apply a result, even if the request outlives this panel.
    func prepareMetroLines() {
        guard city.id == "charleroi", metroTask == nil else { return }
        let fresh = unixTime() - metroUpdated < 900
        if !fresh { metroLines.removeAll() }
        for item in area.vehicles.map(\.line) where item.operator == "tec" && item.mode == .metro {
            metroLines[item.name] = item
        }
        if Self.charleroiLines.allSatisfy({ metroLines[$0] != nil }) {
            if !fresh { metroUpdated = unixTime() }
            return
        }
        var q = TransitQuery("search", language, Filter(network: "tec", mode: .metro))
        q.query = "M"
        q.near = city.coord
        metroTask = Task { [weak self, q] in
            let result = try? await Network.send(.transit, q, as: SearchResult.self)
            guard let self, !Task.isCancelled else { return }
            self.metroTask = nil
            for line in result?.lines ?? [] where line.operator == "tec" && line.mode == .metro {
                self.metroLines[line.name] = line
            }
            self.metroUpdated = unixTime()
            self.resolveMetro()
        }
    }

    func pickMetro(_ name: String) {
        guard showsLineChoices, offersMetroShortcuts, Self.charleroiLines.contains(name) else { return }
        metroFailed = false
        if filter.line?.name == name && pendingMetro == nil {
            filter.line = nil
            filterChanged()
            return
        }
        pendingMetro = name
        prepareMetroLines()
        resolveMetro()
    }

    func resolveMetro() {
        guard let name = pendingMetro, showsLineChoices, offersMetroShortcuts else { return }
        guard let line = metroLines[name] else {
            if metroTask == nil {
                metroFailed = true
                pendingMetro = nil
            }
            return
        }
        filter.selectLine(line)
        filterChanged()
    }
}
