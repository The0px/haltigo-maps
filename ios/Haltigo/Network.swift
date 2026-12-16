import Foundation

struct Filter: Hashable, Sendable {
    var network: String?
    var mode: Transport?
    var line: Line?

    mutating func selectNetwork(_ id: String?) {
        network = id == network ? nil : id
        if let mode, !mode.supports(network) { self.mode = nil }
        line = nil
    }
    mutating func selectMode(_ mode: Transport) {
        if !mode.supports(network) { network = nil }
        self.mode = self.mode == mode ? nil : mode
        line = nil
    }
    mutating func selectLine(_ item: Line) {
        network = item.operator
        mode = item.mode
        line = item
    }
}

struct TransitQuery: Encodable, Sendable {
    let action: String
    let language: Language
    var native: Bool?
    var `operator`: String?
    var mode: Transport?
    var line, stop, ref, day, query, preferredLine: String?
    var stopsOnly: Bool?
    var near, center: Geo?
    var radius: Int?
    var tracks: Bool?
    var traffic: Bool?
    var at: Seconds?
    var from, to: Endpoint?
    var speed: Double?
    var margin: Int?
    var arriveBy: Bool?

    init(_ action: String, _ language: Language, _ filter: Filter = Filter()) {
        self.action = action
        self.language = language
        self.operator = filter.network
        mode = filter.mode
        line = filter.line?.id
    }
    init(run: RunID, _ language: Language, progress: Bool) {
        self.init(progress ? "progress" : "trip", language)
        native = true
        self.operator = run.agency
        ref = run.ref
        day = run.day
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

enum Network {
    private static let base: String = {
        #if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("-LocalAPI") { return "http://127.0.0.1:4173" }
        #endif
        return "https://haltigo.app"
    }()
    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 11
        config.timeoutIntervalForResource = 20
        config.httpMaximumConnectionsPerHost = 4
        return URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
    }()

    enum Endpoint: String { case transit, search, walk, share = "ride-share" }

    // Only the four Haltigo endpoints can be contacted. Responses containing
    // locations and searches are neither cached nor followed to other hosts.
    static func send<B: Encodable & Sendable, R: Decodable & Sendable>(_ endpoint: Endpoint, _ body: B, as output: R.Type) async throws -> R {
        try Task.checkCancellation()
        guard let url = URL(string: "\(base)/api/\(endpoint.rawValue)") else { throw URLError(.badURL) }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        request.httpMethod = "POST"
        request.setValue(base, forHTTPHeaderField: "Origin")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)
        let (data, response) = try await session.data(for: request)
        try Task.checkCancellation()
        guard (response as? HTTPURLResponse)?.statusCode == 200, data.count <= 12 * 1024 * 1024 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(output, from: data)
    }

    static func trip(_ run: RunID, _ language: Language, previous: Trip? = nil) async throws -> Trip {
        if let old = previous, old.run == run {
            let item = try await send(.transit, TransitQuery(run: run, language, progress: true), as: TripUpdate.self)
            if let next = old.updating(item) { return next }
        }
        let item = try await send(.transit, TransitQuery(run: run, language, progress: false), as: Trip.self)
        guard item.run == run, item.calls.count >= 2 else { throw URLError(.cannotParseResponse) }
        return item
    }

    struct FootQuery: Encodable, Sendable {
        let language: Language
        let origin: Geo
        let points: [Geo]
        let googleMaps: Bool
        let native = true
        let mode = "route"
        let pace: String
    }
    static func walk(_ from: Geo, _ to: Geo, _ language: Language, pace: String, measured: Bool = false) async throws -> Walk {
        guard from.inRegion, to.inRegion, from.distance(to) >= 1 else { throw URLError(.badURL) }
        try Task.checkCancellation()
        let permit = measured ? false : (await DirectionsBudget.limits?.reserve(at: unixTime()) ?? false)
        let route = try await send(.walk, FootQuery(language: language, origin: from, points: [to], googleMaps: permit, pace: pace), as: Walk.self)
        guard route.path.count >= 2, route.duration > 0 else { throw URLError(.cannotParseResponse) }
        return route
    }
}
