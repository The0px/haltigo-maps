import GoogleMaps
import SwiftUI

extension Geo {
    var coordinate: CLLocationCoordinate2D { .init(latitude: lat, longitude: lon) }
    init(_ p: CLLocationCoordinate2D) { self.init(p.longitude, p.latitude) }
}
extension UIColor {
    convenience init(transit: String) {
        let n = UInt32(transit.replacingOccurrences(of: "#", with: ""), radix: 16) ?? 0x1261c5
        self.init(red: CGFloat(n >> 16 & 255) / 255, green: CGFloat(n >> 8 & 255) / 255, blue: CGFloat(n & 255) / 255, alpha: 1)
    }
    var ink: UIColor {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: nil)
        return r * 0.299 + g * 0.587 + b * 0.114 > 0.59 ? .black : .white
    }
}

struct HaltigoMap: UIViewRepresentable {
    let store: Dashboard
    let padding: UIEdgeInsets
    let viewportSize: CGSize
    let tools: CGRect
    // The SDK centres its camera in the safe area but computes the fit scale
    // using the full bounds minus map.padding. Split the missing strip equally
    // so an off-centre status region does not shift the target a second time.
    nonisolated static func overviewInsets(view: CGRect, safe: UIEdgeInsets, tools: CGRect = .null) -> UIEdgeInsets {
        let x = min(40, view.width / 4), y = min(52, view.height / 4)
        let dx = (safe.left + safe.right) / 2, dy = (safe.top + safe.bottom) / 2
        var right = x, bottom = y
        // On compact screens the controls rotate into a row. Leave the
        // destination clear of them without shrinking the opposite edge.
        if view.intersects(tools) {
            if tools.width > tools.height {
                bottom = max(y, min(view.height / 3, view.maxY - tools.minY + 10))
            } else {
                right = max(x, min(view.width / 3, view.maxX - tools.minX + 10))
            }
        }
        return UIEdgeInsets(top: y + dy, left: x + dx, bottom: bottom + dy, right: right + dx)
    }
    func makeCoordinator() -> MapCoordinator { MapCoordinator(store) }
    func makeUIView(context: Context) -> UIView { context.coordinator.make(padding) }
    func updateUIView(_ uiView: UIView, context: Context) {
        context.coordinator.update(padding, dark: context.environment.colorScheme == .dark,
                                   viewportSize: viewportSize, tools: tools)
    }
    static func dismantleUIView(_ uiView: UIView, coordinator: MapCoordinator) { coordinator.close() }
}

// A moving camera can take the next frame before Maps has recognised a
// drag. Pause automatic camera writes from first contact. The SDK keeps
// exclusive control of scrolling, pinching, tapping and momentum.
private final class MapContact: UIGestureRecognizer {
    private(set) var fingers = 0

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        fingers += touches.count
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        fingers = max(0, fingers - touches.count)
        if fingers == 0 { state = .failed }
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        state = .failed
    }

    override func reset() { super.reset(); fingers = 0 }
    override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }
}

@MainActor
final class MapCoordinator: NSObject, @preconcurrency GMSMapViewDelegate {
    private let store: Dashboard
    private var map: GMSMapView!
    private weak var fleet: FleetLayer?
    // A guided trip can have a valid route position without a public
    // vehicle report. Keep only actual fleet entries available for selection.
    private struct MapItem {
        let service: any Service
        let estimated: Bool
        let time: Int
        var id: String { service.run.id }
        var line: Line { service.line }
        var vehicle: Vehicle? { service as? Vehicle }
    }
    private var rideMotion = RideMotion()
    private let instruments = RideInstruments()
    private var vehicles: [VehicleTrack] = []
    private var markers: [String: GMSMarker] = [:]
    private var bodyTargets: [(area: VehicleFootprint, runs: [Vehicle])] = []
    private var layers: [GMSOverlay] = []
    private var base: [GMSOverlay] = []
    private var stops: [GMSMarker] = []
    private var rider = RiderMotion()
    private var dot: GMSMarker?
    private var accuracy: GMSCircle?
    private var timer: CADisplayLink?
    private var icons = NSCache<NSString, UIImage>()
    private var mapVersion = -1, route = -1, live = -1, camera = -1
    private var shownPitch: Bool?
    private var streetStyle: GMSMapStyle?
    private var tunnelStyle: GMSMapStyle?
    private var nightStyle: GMSMapStyle?
    private var renderedStyle: GMSMapStyle?
    private let browsingZoom: Float = 8.5
    private var automaticOverview = false
    private var available = CGSize.zero
    private var toolFrame = CGRect.zero
    private var fitTask: Task<Void, Never>?
    private let contact = MapContact(target: nil, action: nil)
    private var interaction = false
    private var following = false
    private var drawing = false
    private var rotation = BearingMotion()
    private var pan = FollowMotion()
    private var nextUpdate = 0.0
    private var lastPan = 0.0
    private var lastZoomLevel = -1
    private var lastDetail = false
    private var focusEnd = 0.0
    private var previousTarget: CLLocationCoordinate2D?
    private var lastStops: [Stop] = []
    private var focused: Bool { store.page == .vehicle || store.page == .ride }
    private var traveling: Bool { store.focus == .pedestrian }

    init(_ store: Dashboard) {
        self.store = store
        super.init()
        icons.countLimit = 200
        icons.totalCostLimit = 12 * 1024 * 1024
    }
    func make(_ padding: UIEdgeInsets) -> UIView {
        let host = UIView()
        let options = GMSMapViewOptions()
        options.camera = GMSCameraPosition(target: store.city.coord.coordinate, zoom: store.zoom, bearing: 0,
                                           viewingAngle: store.preferences.pitch ? 42 : 0)
        map = GMSMapView(options: options)
        map.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        map.frame = host.bounds
        map.cameraTargetBounds = GMSCoordinateBounds(coordinate: Geo(2.45, 49.45).coordinate,
                                                    coordinate: Geo(6.45, 51.55).coordinate)
        map.setMinZoom(browsingZoom, maxZoom: 21)
        map.settings.compassButton = false
        map.settings.myLocationButton = false
        map.isIndoorEnabled = false
        map.padding = padding
        contact.cancelsTouchesInView = false
        contact.delaysTouchesBegan = false
        contact.delaysTouchesEnded = false
        map.addGestureRecognizer(contact)
        map.delegate = self
        if let file = Bundle.main.url(forResource: "maps", withExtension: "json") {
            streetStyle = try? GMSMapStyle(contentsOfFileURL: file)
            renderedStyle = streetStyle
            map.mapStyle = streetStyle
        }
        if let file = Bundle.main.url(forResource: "night", withExtension: "json") {
            nightStyle = try? GMSMapStyle(contentsOfFileURL: file)
        }
        if let file = Bundle.main.url(forResource: "tunnel", withExtension: "json") {
            tunnelStyle = try? GMSMapStyle(contentsOfFileURL: file)
        }
        host.addSubview(map)
        if let layer = FleetLayer() {
            layer.frame = host.bounds
            layer.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            host.addSubview(layer)
            fleet = layer
        }
        return host
    }
    func close() {
        instruments.listen(false)
        fitTask?.cancel()
        timer?.invalidate()
        timer = nil
        map.removeGestureRecognizer(contact)
        map.delegate = nil
        map.clear()
        fleet?.releaseDrawables()
    }
    func update(_ padding: UIEdgeInsets, dark: Bool, viewportSize: CGSize, tools: CGRect) {
        let toolsMoved = toolFrame != tools
        toolFrame = tools
        let resized = available != viewportSize
        available = viewportSize
        let shouldTick = store.visible && !UIAccessibility.isReduceMotionEnabled
        instruments.listen(shouldTick && store.page == .ride && store.preferences.sensors && store.gps.allowed)
        if !shouldTick { rideMotion = RideMotion() }
        if shouldTick && timer == nil {
            let display = CADisplayLink(target: self, selector: #selector(tick))
            display.preferredFrameRateRange = CAFrameRateRange(minimum: 15, maximum: 60, preferred: 60)
            display.add(to: .main, forMode: .common)
            timer = display
        } else if !shouldTick && timer != nil {
            timer?.invalidate()
            timer = nil
        }
        let insetsChanged = map.padding != padding
        if insetsChanged { map.padding = padding }
        let pitch = store.preferences.pitch || traveling
        let underground = store.underground
        let traffic = store.visible && store.page == .vehicle && store.trip?.line.mode == .bus &&
            !underground && store.roadTraffic
        if map.isTrafficEnabled != traffic { map.isTrafficEnabled = traffic }
        // Pinches and rotations should keep their centre during follow.
        // A separate pan still releases the camera immediately.
        let freeZoom = store.focus != .vehicle
        if map.settings.allowScrollGesturesDuringRotateOrZoom != freeZoom {
            map.settings.allowScrollGesturesDuringRotateOrZoom = freeZoom
        }
        let buildings = pitch && !underground
        if map.isBuildingsEnabled != buildings { map.isBuildingsEnabled = buildings }
        if shownPitch != pitch {
            if shownPitch != nil && camera == store.cameraVersion {
                let position = map.camera
                setView(GMSCameraPosition(target: position.target, zoom: position.zoom, bearing: position.bearing,
                                           viewingAngle: pitch ? 45 : 0))
            }
            shownPitch = pitch
        }
        if live != store.fleetVersion {
            live = store.fleetVersion
            let now = Date.now.timeIntervalSince1970
            var previous: [RunID: VehicleTrack] = [:]
            if shouldTick {
                for track in vehicles { previous[track.item.run] = track }
            }
            if focused, let trip = store.trip, let vehicle = trip.display?.motion, vehicle.run == trip.run {
                vehicles = [VehicleTrack(vehicle, family: trip.display?.family, previous: previous[vehicle.run], now: now)]
            } else if focused || store.page == .walking {
                vehicles = []
            } else {
                vehicles = store.area.vehicles.map { VehicleTrack($0, previous: previous[$0.run], now: now) }
            }
        }
        if route != store.routeVersion || mapVersion != store.mapVersion {
            if route != store.routeVersion { redrawRoute() }
            redrawNetwork()
            mapVersion = store.mapVersion
            route = store.routeVersion
        } else if insetsChanged || toolsMoved { redrawStops() }
        if camera != store.cameraVersion {
            camera = store.cameraVersion
            automaticOverview = false
            fitTask?.cancel()
            if let viewport = store.viewport {
                switch viewport {
                case let .point(point, zoom):
                    let heading = store.headingUp ? store.gps.direction(store.now) ?? map.camera.bearing : 0
                    setView(GMSCameraPosition(target: point.coordinate, zoom: zoom, bearing: heading,
                                               viewingAngle: traveling ? 65 : pitch ? 45 : 0))
                case let .recenter(point):
                    let view = map.camera
                    setView(GMSCameraPosition(target: point.coordinate, zoom: view.zoom, bearing: view.bearing, viewingAngle: view.viewingAngle))
                case .fit:
                    automaticOverview = true
                    frameOverview(afterResize: false)
                case .north:
                    map.animate(toBearing: 0)
                }
            }
        } else if resized && automaticOverview && store.focus == .free &&
                    [.itinerary, .walking, .vehicle, .line].contains(store.page) {
            frameOverview(afterResize: true)
        }
        let style = (underground ? tunnelStyle : dark ? nightStyle : streetStyle) ?? streetStyle
        if renderedStyle !== style {
            renderedStyle = style
            map.overrideUserInterfaceStyle = underground || dark ? .dark : .light
            map.mapStyle = style
            redrawStops()
        }
        nextUpdate = 0
        draw(now: Date.now.timeIntervalSince1970, gesture: false)
    }
    // Let the map adopt the final device bounds before fitting the overview.
    // Moving a sheet leaves the device bounds unchanged. A pan or a pinch
    // hands control to the passenger until another overview is requested.
    private func frameOverview(afterResize: Bool) {
        fitTask?.cancel()
        fitTask = Task { @MainActor [weak self] in
            if afterResize { try? await Task.sleep(for: .milliseconds(90)) }
            guard !Task.isCancelled, let self, automaticOverview, !interaction,
                  case let .fit(points) = store.viewport, let first = points.first else { return }
            var bounds = GMSCoordinateBounds(coordinate: first.coordinate, coordinate: first.coordinate)
            for point in points.dropFirst() { bounds = bounds.includingCoordinate(point.coordinate) }
            let edge = HaltigoMap.overviewInsets(view: labelViewport, safe: map.safeAreaInsets, tools: localTools)
            // A cross-country train can exceed the normal browsing range
            // on a narrow phone. Let the SDK find the closest zoom that fits.
            map.setMinZoom(5, maxZoom: 21)
            let update = GMSCameraUpdate.fit(bounds, with: edge)
            if UIAccessibility.isReduceMotionEnabled || afterResize { map.moveCamera(update) }
            else { map.animate(with: update) }
        }
    }
    private func setView(_ position: GMSCameraPosition) {
        rotation.reset()
        pan.reset()
        focusEnd = CACurrentMediaTime() + 0.65
        if UIAccessibility.isReduceMotionEnabled { map.camera = position }
        else { map.animate(to: position) }
    }
    private func updateLocation(now: Double, clock: Double) -> Geo? {
        let fix = store.mapReading
        rider.update(fix, now: now, clock: clock, animate: timer != nil)
        guard let point = rider.sample(clock), let fix else {
            if dot?.map != nil { dot?.map = nil; accuracy?.map = nil }
            return nil
        }
        if dot == nil {
            let point = GMSMarker()
            point.icon = icon(" ", color: "#1369f3", dot: 20)
            point.groundAnchor = CGPoint(x: 0.5, y: 0.5)
            point.zIndex = 800
            point.isTappable = false
            dot = point
            let circle = GMSCircle()
            circle.fillColor = UIColor.systemBlue.withAlphaComponent(0.10)
            circle.strokeColor = UIColor.systemBlue.withAlphaComponent(0.24)
            circle.strokeWidth = 1
            circle.zIndex = 50
            circle.isTappable = false
            accuracy = circle
        }
        if let dot, Geo(dot.position) != point {
            dot.position = point.coordinate
            accuracy?.position = point.coordinate
        }
        let radius = max(1, fix.accuracy)
        if accuracy?.radius != radius { accuracy?.radius = radius }
        let opacity: Float = store.locationStatus == .ready ? 1 : 0.6
        if dot?.opacity != opacity { dot?.opacity = opacity }
        if dot?.map == nil { dot?.map = map; accuracy?.map = map }
        return point
    }
    // Only the first row is painted. Transparent room below the badge
    // keeps the map anchor inside the image without moving the coordinate.
    private func icon(_ label: String, color: String, dot: CGFloat = 0, rim: String? = nil,
                      rows: Int = 1) -> UIImage {
        let key = "\(label).\(color).\(dot).\(rim ?? "").\(rows)" as NSString
        if let cached = icons.object(forKey: key) { return cached }
        let tint = UIColor(transit: color)
        let font = UIFont.systemFont(ofSize: 12, weight: .bold)
        let options: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: tint.ink]
        let size = (label as NSString).size(withAttributes: options)
        let w = dot > 0 ? dot : max(26, ceil(size.width) + 15), h = dot > 0 ? dot : 24
        let image = UIGraphicsImageRenderer(size: CGSize(width: w + 6, height: (h + 6) * Double(rows))).image { canvas in
            let frame = CGRect(x: 3, y: 3, width: w, height: h)
            let path = UIBezierPath(roundedRect: frame, cornerRadius: dot > 0 ? h / 2 : 9)
            canvas.cgContext.setShadow(offset: .init(width: 0, height: 1), blur: 3, color: UIColor.black.withAlphaComponent(0.28).cgColor)
            let outline = rim.map { UIColor(transit: $0) } ?? .white
            outline.setFill()
            path.fill()
            canvas.cgContext.setShadow(offset: .zero, blur: 0, color: nil)
            tint.setFill()
            let inset: CGFloat = rim == nil ? 2 : 1
            UIBezierPath(roundedRect: frame.insetBy(dx: inset, dy: inset), cornerRadius: dot > 0 ? h / 2 : 9 - inset).fill()
            if dot == 0 { (label as NSString).draw(at: CGPoint(x: frame.midX - size.width / 2, y: frame.midY - size.height / 2), withAttributes: options) }
        }
        icons.setObject(image, forKey: key, cost: (image.cgImage?.bytesPerRow ?? 0) * (image.cgImage?.height ?? 0))
        return image
    }

    private func path(_ points: [Geo], color: String, width: CGFloat, foreground: Bool, dashed: Bool = false, z: Int32 = 10) {
        guard points.count > 1 else { return }
        let line = GMSMutablePath()
        for p in points { line.add(p.coordinate) }
        let overlay = GMSPolyline(path: line)
        let tint = UIColor(transit: color)
        overlay.strokeWidth = width
        overlay.strokeColor = tint
        overlay.zIndex = z
        if dashed {
            overlay.spans = GMSStyleSpans(line, [GMSStrokeStyle.solidColor(tint), GMSStrokeStyle.solidColor(.clear)],
                                          [6, 4], .rhumb)
        }
        overlay.map = map
        if foreground { layers.append(overlay) } else { base.append(overlay) }
    }
    private func routeLine(_ points: [Geo], color: String, schematic: Bool = false, gaps: [[Int]]? = nil) {
        path(points, color: "#ffffff", width: 7, foreground: true, z: 40)
        if schematic, let gaps, !gaps.isEmpty {
            var start = 0
            for pair in gaps where pair.count == 2 && pair[0] >= start && pair[1] > pair[0] && pair[1] < points.count {
                path(Array(points[start...pair[0]]), color: color, width: 4.5, foreground: true, z: 41)
                path(Array(points[pair[0]...pair[1]]), color: color, width: 4.5, foreground: true, dashed: true, z: 41)
                start = pair[1]
            }
            path(Array(points.dropFirst(start)), color: color, width: 4.5, foreground: true, z: 41)
        } else {
            path(points, color: color, width: 4.5, foreground: true, dashed: schematic, z: 41)
        }
    }
    // Each dot is a screen-sized stamp. A metre-based dash would turn
    // into a solid line on a city-wide overview or a long bar at the door.
    private lazy var walkingDot = UIGraphicsImageRenderer(size: CGSize(width: 11, height: 11)).image { canvas in
        let context = canvas.cgContext
        context.setFillColor(UIColor.white.cgColor)
        context.fillEllipse(in: CGRect(x: 1.25, y: 1.25, width: 8.5, height: 8.5))
        context.setFillColor(UIColor(transit: "#2463EB").cgColor)
        context.fillEllipse(in: CGRect(x: 2.75, y: 2.75, width: 5.5, height: 5.5))
    }
    private func footpath(_ points: [Geo]) {
        guard points.count > 1 else { return }
        let line = GMSMutablePath()
        for p in points { line.add(p.coordinate) }
        let overlay = GMSPolyline(path: line)
        let stamp: GMSStampStyle = map.mapCapabilities.contains(.spritePolylines)
            ? GMSSpriteStyle(image: walkingDot) : GMSTextureStyle(image: walkingDot)
        overlay.strokeWidth = 11
        overlay.zIndex = 43
        overlay.spans = [GMSStyleSpan(style: .transparentStroke(withStamp: stamp))]
        overlay.map = map
        layers.append(overlay)
        for (i, end) in [points[0], points[points.count-1]].enumerated() {
            if i == 0 && store.walkStarted { continue }
            let pin = GMSMarker(position: end.coordinate)
            pin.icon = icon("", color: i == 0 ? "#2463EB" : "#182131", dot: i == 0 ? 13 : 17)
            pin.groundAnchor = CGPoint(x: 0.5, y: 0.5)
            pin.zIndex = 51
            pin.isTappable = false
            pin.map = map
            layers.append(pin)
        }
    }
    private func redrawRoute() {
        layers.forEach { $0.map = nil }
        layers = []
        if focused, let item = store.trip {
            routeLine(item.path, color: item.line.color, schematic: item.schematic, gaps: item.gaps)
        } else if store.page == .walking, let foot = store.walking {
            footpath(foot.walk.path)
        } else if store.page == .itinerary, let plan = store.itinerary {
            for walk in plan.paths.values { footpath(walk.path) }
            for leg in plan.legs { routeLine(leg.path, color: leg.line.color, schematic: leg.schematic, gaps: leg.gaps) }
        } else if store.page == .line, let item = store.line?.variants.first {
            routeLine(item.path, color: store.line?.line.color ?? "#215eee")
        }
    }
    private func redrawNetwork() {
        base.forEach { $0.map = nil }
        base = []
        let reduced = focused || store.page == .walking || store.page == .itinerary || store.page == .line
        let details = map.camera.zoom >= 16.5
        lastDetail = details
        for line in store.area.tracks ?? [] {
            if let kind = line.kind {
                if details { path(line.path, color: line.color, width: kind == "rail" ? 1.4 : 5, foreground: false, z: 1) }
            } else if !reduced {
                path(line.path, color: "#ffffff", width: 5.5, foreground: false, z: 5)
                path(line.path, color: line.color, width: 3.2, foreground: false)
            }
        }
        if focused {
            lastStops = store.trip?.calls.map(\.stop) ?? []
        } else if store.page == .itinerary {
            lastStops = store.itinerary?.legs.flatMap { [$0.from.stop, $0.to.stop] } ?? []
        } else if store.page == .line {
            lastStops = store.line?.variants.first?.stops ?? []
        } else { lastStops = store.area.stops }
        if let selected = store.board?.stop, store.page == .board { lastStops.insert(selected, at: 0) }
        redrawStops()
    }
    private var localTools: CGRect {
        toolFrame.isEmpty ? .null : map.convert(toolFrame, from: map.window).insetBy(dx: -5, dy: -5)
    }

    private var labelViewport: CGRect {
        map.bounds.inset(by: map.padding).inset(by: map.safeAreaInsets)
    }
    private func attribution(in view: CGRect) -> CGRect {
        CGRect(x: view.minX, y: view.maxY - 43, width: 136, height: 43)
    }

    private func redrawStops() {
        stops.forEach { $0.map = nil }
        stops = []
        let zoom = Int(map.camera.zoom)
        lastZoomLevel = zoom
        let journey = store.page == .itinerary
        let showEnds = journey || focused || store.page == .line
        guard zoom >= 12 || showEnds, store.page != .walking else { return }
        var labels = [CGRect]()
        let screen = map.bounds.insetBy(dx: -70, dy: -45)
        let now = Date.now.timeIntervalSince1970
        let projection = map.projection
        func reserve(_ pose: VehiclePosition?) {
            guard let pose else { return }
            let at = projection.point(for: pose.coord.coordinate)
            if screen.contains(at) { labels.append(CGRect(x: at.x - 35, y: at.y - 70, width: 70, height: 83)) }
        }
        if store.page == .ride { reserve(store.trackedPosition) }
        else { for train in vehicles.prefix(60) { reserve(train.position(now)) } }
        let view = labelViewport
        let visible = view.insetBy(dx: 4, dy: 8)
        labels.append(attribution(in: view))
        if !toolFrame.isEmpty { labels.append(localTools) }
        let labelLimit = min(7, max(3, Int((view.width * view.height / 17_000).rounded())))
        if let location = store.mapReading {
            let at = projection.point(for: location.point.coordinate)
            labels.append(CGRect(x: at.x - 19, y: at.y - 19, width: 38, height: 38))
        }
        let obstacles = labels.count
        var shown = Set<String>()
        let ends = showEnds ? [lastStops.first, lastStops.last].compactMap { $0 } : []
        for stop in ends + lastStops.prefix(160) {
            let priority = journey || ends.contains(stop)
            if !priority && zoom < 12 { continue }
            guard shown.insert(stop.operator + "." + stop.id).inserted else { continue }
            let position = projection.point(for: stop.coord.coordinate)
            if !screen.contains(position) { continue }
            let fullName = stop.onBoardName(store.language)
            let name = fullName.count > 22 ? String(fullName.prefix(21)) + "…" : fullName
            let candidate: UIImage?
            if priority || zoom >= 15 {
                candidate = map.overrideUserInterfaceStyle == .dark
                    ? icon(name, color: "#303c54", rim: "#697c9c")
                    : icon(name, color: "#ffffff")
            } else { candidate = nil }
            let w = candidate?.size.width ?? 0
            let x = min(max(visible.minX, position.x - w / 2), visible.maxX - w)
            let rect = CGRect(x: x, y: position.y - 35, width: w, height: 42)
            // A marker anchor can move within its image only. A point outside the map
            // would leave a clipped name at the edge, even if its proposed label fits.
            let named = candidate != nil && visible.contains(position) &&
                (priority || labels.count - obstacles < labelLimit) && visible.contains(rect)
                && !labels.contains(where: { $0.intersects(rect) })
            if named { labels.append(rect) }
            else if labels.prefix(obstacles).contains(where: { $0.contains(position) }) { continue }
            let marker = GMSMarker(position: stop.coord.coordinate)
            marker.icon = named ? candidate : icon("•", color: "#16233d", dot: 11)
            marker.groundAnchor = CGPoint(x: named ? max(0, min(1, (position.x - x) / w)) : 0.5,
                                          y: named ? 1 : 0.5)
            marker.zIndex = named ? 42 : 41
            marker.title = stop.label(store.language)
            marker.userData = stop
            marker.map = map
            stops.append(marker)
        }
    }
    private func orientCompass() {
        guard store.compass, let orientation = map.window?.windowScene?.effectiveGeometry.interfaceOrientation else { return }
        // Interface and physical landscape orientations are opposite.
        switch orientation {
        case .landscapeLeft: store.gps.orient(.landscapeRight)
        case .landscapeRight: store.gps.orient(.landscapeLeft)
        case .portraitUpsideDown: store.gps.orient(.portraitUpsideDown)
        case .portrait: store.gps.orient(.portrait)
        default: break
        }
    }

    private func follow(target: Geo?, heading: Double?, time: Double, onRoute: Bool) {
        guard contact.fingers == 0, !interaction, !following, let target, time >= focusEnd else {
            rotation.reset()
            if target == nil || interaction { pan.reset() }
            return
        }
        let current = map.camera
        let prior = Geo(current.target)
        let point = pan.sample(current: prior, target: target, time: time, animate: timer != nil, onRoute: onRoute)
        let distance = prior.distance(point)
        let angle = rotation.sample(current: current.bearing, goal: heading, time: time, animate: timer != nil)
        guard distance > 0.06 || abs(turn(current.bearing, angle)) > 0.045 else { return }
        lastPan = time
        following = true
        map.camera = GMSCameraPosition(target: point.coordinate, zoom: current.zoom, bearing: angle, viewingAngle: current.viewingAngle)
        following = false
    }

    @objc private func tick(_ link: CADisplayLink) {
        guard !interaction, link.targetTimestamp >= nextUpdate, store.visible else { return }
        draw(now: Date.now.timeIntervalSince1970, gesture: false)
    }

    private func draw(now: Double, gesture: Bool) {
        guard !drawing, map.bounds.width > 0, map.bounds.height > 0 else { return }
        drawing = true
        defer { drawing = false }
        let time = CACurrentMediaTime()
        var liveIDs = Set<String>()
        var items = [FleetDraw]()
        var target: Geo?
        var heading: Double?
        let riderPoint = updateLocation(now: now, clock: time)
        var moving = rider.moving(time)
        orientCompass()
        let aboard = rideMotion.pose(store.page == .ride ? store.ride : nil, trip: store.trip,
                                     reading: store.progress, clock: time,
                                     animate: !UIAccessibility.isReduceMotionEnabled, now: now,
                                     acceleration: instruments.reading(stepping: store.gps.stepping, clock: time))
        let focusedPose = aboard ?? (focused ? vehicles.first?.position(now) : nil)
        moving = moving || rideMotion.moving(time)
        if store.focus == .rider || store.focus == .pedestrian {
            target = store.focus == .pedestrian && store.position == nil ? nil : riderPoint
            if store.headingUp { heading = store.gps.direction(Int(now)) }
            if store.focus == .pedestrian, let walk = store.walking {
                heading = store.direction ?? walk.course.heading(walk.offset, span: 8)
            }
        }
        if focused && store.focus == .vehicle {
            target = focusedPose?.coord
        }
        if !gesture {
            follow(target: target, heading: heading, time: time,
                   onRoute: store.focus == .vehicle && focusedPose?.track != nil)
        }
        // Read a fresh projection *after* applying this frame's camera.
        let current = map.camera
        let projection = map.projection
        let bounds = map.bounds.insetBy(dx: -65, dy: -65)
        let showBodies = current.zoom >= 13 && store.preferences.models
        let lens = showBodies && (aboard != nil || !vehicles.isEmpty)
            ? GroundLens(center: projection.point(for: current.target), size: map.bounds.size) {
                Geo(projection.coordinate(for: $0))
            } : nil
        let viewport = labelViewport
        let logo = attribution(in: viewport)
        let controls = localTools
        var spots: [(footprint: VehicleFootprint, vehicles: [MapItem], point: Geo, lift: Double,
                     badge: UIImage, rendering: FleetDraw?)] = []
        let rowHeight = 30.0
        func badge(_ group: [MapItem], lift: Double) -> UIImage {
            let first = group[0]
            var name = first.line.name
            if group.count > 1 {
                let lines = group.reduce(into: [String]()) { labels, next in
                    if !labels.contains(next.line.name) { labels.append(next.line.name) }
                }
                name = lines.count == 2 && lines.joined().count <= 9
                    ? lines.joined(separator: " · ") : name + " ×\(group.count)"
            }
            if group.contains(where: { $0.estimated }) { name = "≈ " + name }
            else if Int(now) - first.time >= 20 { name = "◷ " + name }
            return icon(name, color: first.line.color, rows: Int(ceil(lift)))
        }
        func combine(_ members: [MapItem], into i: Int) {
            for member in members where !spots[i].vehicles.contains(where: { $0.id == member.id }) {
                spots[i].vehicles.append(member)
            }
            let lift = spots[i].lift
            let image = badge(spots[i].vehicles, lift: lift)
            spots[i].badge = image
            spots[i].footprint.placeLabel(CGSize(width: image.size.width, height: rowHeight),
                                          lift: lift, viewport: viewport, tools: controls)
        }
        func place(_ item: MapItem, _ pose: VehiclePosition, family: String?) {
            guard current.zoom >= 10.5 else { return }
            let screen = projection.point(for: pose.coord.coordinate)
            if !bounds.contains(screen) && !focused { return }
            var lift = 0.5
            var rendering: FleetDraw?
            if let lens, items.count < 24, let key = family, let model = fleet?.models[key] {
                let pixels = lens.pointsPerMetre(latitude: pose.coord.lat, y: screen.y)
                let base: Double = item.line.mode == .bus ? 42 : item.line.mode == .train ? 95 : 65
                let length = min(320, max(model.length * pixels, base * min(1.3, max(0.6, (Double(current.zoom) - 10) / 5))))
                let scale = length / model.length
                if pixels > 0, let parts = model.poses(at: pose, bearing: lens.bearing, scale: scale / pixels) {
                    rendering = FleetDraw(model: model, anchor: screen, size: scale, poses: parts)
                    let top = model.clearance(parts, scale: scale, tilt: lens.angle)
                    lift = 1 + min(7, (top + 5) / rowHeight)
                }
            }
            let caption = badge([item], lift: lift)
            let footprint = VehicleFootprint(
                center: screen, badge: CGSize(width: caption.size.width, height: rowHeight), lift: lift,
                length: rendering.map { $0.size * $0.model.length } ?? 0,
                width: rendering.map { max(9, $0.size * 3) } ?? 0,
                angle: (pose.heading() ?? 0) - current.bearing, tilt: lens?.angle ?? 0,
                viewport: viewport, tools: controls)
            if let i = spots.firstIndex(where: { $0.footprint.overlaps(footprint) }) {
                combine([item], into: i)
                return
            }
            if let rendering { items.append(rendering) }
            spots.append((footprint, [item], pose.coord, lift, caption, rendering))
        }
        if let aboard, let trip = store.trip, let progress = store.progress {
            place(MapItem(service: trip, estimated: !progress.confirmed, time: progress.at),
                  aboard, family: trip.display?.family)
        } else {
            for train in vehicles {
                guard let pose = focused ? focusedPose : train.position(now) else { continue }
                let item = train.item
                if item.line.operator == "tec" && item.source != "gps" && !focused { continue }
                if !moving, let future = train.position(now + 0.3) { moving = future.coord != pose.coord }
                place(MapItem(service: item, estimated: item.estimated(at: Int(now)), time: item.time),
                      pose, family: train.family)
            }
        }
        // A combined label may be wider than its first line. Resolve the
        // new overlaps before rendering a second model underneath it.
        if spots.contains(where: { $0.vehicles.count > 1 }) {
            var index = 1
            while index < spots.count {
                if let j = spots[..<index].firstIndex(where: { $0.footprint.overlaps(spots[index].footprint) }) {
                    combine(spots.remove(at: index).vehicles, into: j)
                    index = max(1, j)
                } else { index += 1 }
            }
            items = spots.compactMap(\.rendering)
        }
        bodyTargets.removeAll(keepingCapacity: true)
        for spot in spots {
            let selectable = spot.vehicles.compactMap(\.vehicle)
            if !selectable.isEmpty && spot.rendering != nil { bodyTargets.append((spot.footprint, selectable)) }
            guard focused || spot.footprint.labelFits(in: viewport, tools: controls, attribution: logo) else { continue }
            let item = spot.vehicles[0]
            let marker = markers[item.id] ?? GMSMarker()
            if markers[item.id] == nil {
                marker.zIndex = 100
                markers[item.id] = marker
            }
            if marker.icon !== spot.badge { marker.icon = spot.badge }
            if (marker.userData as? [Vehicle])?.map(\.id) != selectable.map(\.id) {
                marker.userData = selectable
                marker.title = spot.vehicles.map { "\($0.service.badge) · \($0.service.destination)" }.joined(separator: ", ")
            }
            let anchor = CGPoint(x: spot.footprint.anchorX, y: spot.lift / ceil(spot.lift))
            if marker.groundAnchor != anchor { marker.groundAnchor = anchor }
            if Geo(marker.position) != spot.point { marker.position = spot.point.coordinate }
            if marker.map == nil { marker.map = map }
            liveIDs.insert(item.id)
        }
        for id in markers.keys where !liveIDs.contains(id) { markers.removeValue(forKey: id)?.map = nil }
        fleet?.display(items, lens: lens)
        let tracking = pan.moving || store.headingUp || traveling || (moving && (focused || rider.moving(time)))
        nextUpdate = tracking || time - lastPan < 0.18 ? 0 : time + (moving ? 0.032 : 0.45)
    }

    func mapView(_ mapView: GMSMapView, willMove gesture: Bool) {
        if gesture && !interaction {
            automaticOverview = false
            fitTask?.cancel()
            rotation.reset()
            pan.reset()
            store.mapGesture()
            interaction = true
            previousTarget = mapView.camera.target
            gestureZoom = mapView.camera.zoom
        }
    }
    private var gestureZoom: Float = 0
    func mapView(_ mapView: GMSMapView, didChange position: GMSCameraPosition) {
        guard !following else { return }
        if !interaction && timer != nil {
            nextUpdate = 0
            return
        }
        draw(now: Date.now.timeIntervalSince1970, gesture: true)
    }
    func mapView(_ mapView: GMSMapView, idleAt position: GMSCameraPosition) {
        // Keep only the extra range needed for this overview. Tighten the
        // limit after zooming in without ever moving the current camera.
        let floor = min(position.zoom, browsingZoom)
        if floor > mapView.minZoom + 0.001 {
            mapView.setMinZoom(floor, maxZoom: 21)
        }
        let hadGesture = interaction
        interaction = false
        if hadGesture {
            let metresPerPoint = 156543.03 * cos(position.target.latitude * .pi / 180) / pow(2, Double(position.zoom))
            let delta = gestureZoom - position.zoom
            let distance = previousTarget.map { Geo($0).distance(Geo(position.target)) } ?? 0
            let dragged = store.focus == .vehicle
                ? FollowMotion.draggedAway(metres: distance, zoomDelta: delta)
                : distance > (abs(delta) < 0.08 ? 2 : max(3, 5 * metresPerPoint))
            if dragged {
                if store.focus == .rider { store.compass = false }
                store.focus = .free
            }
            self.previousTarget = nil
            lastPan = CACurrentMediaTime()
            focusEnd = lastPan + 0.08
        }
        if lastDetail != (position.zoom >= 16.5) { redrawNetwork() }
        else if hadGesture || automaticOverview || lastZoomLevel != Int(position.zoom) { redrawStops() }
        let point = Geo(position.target)
        if hadGesture || abs(store.zoom - position.zoom) > 0.1 || store.center.distance(point) > 200 {
            Task { @MainActor [weak self] in self?.store.changeViewport(point, position.zoom) }
        }
        nextUpdate = 0
        if hadGesture || timer == nil { draw(now: Date.now.timeIntervalSince1970, gesture: true) }
    }
    func mapView(_ mapView: GMSMapView, didTap marker: GMSMarker) -> Bool {
        if store.active { return true }
        if let stop = marker.userData as? Stop { store.openBoard(stop) }
        if let runs = marker.userData as? [Vehicle] { choose(runs) }
        return true
    }
    private func choose(_ runs: [Vehicle]) {
        guard let first = runs.first else { return }
        if runs.count == 1 { store.openTrip(first.run) }
        else { store.vehicleChoices = runs }
    }
    func mapView(_ mapView: GMSMapView, didTapAt coordinate: CLLocationCoordinate2D) {
        if !store.active && !focused {
            let at = mapView.projection.point(for: coordinate)
            var distance: CGFloat = 22
            var picked: [Vehicle]?
            for target in bodyTargets {
                let d = target.area.distanceToBody(from: at)
                if d <= distance {
                    distance = d
                    picked = target.runs
                }
            }
            if let picked { choose(picked); return }
        }
        store.level = .small
    }
    func mapView(_ mapView: GMSMapView, didLongPressAt coordinate: CLLocationCoordinate2D) {
        let p = Geo(coordinate)
        guard !store.active, p.inRegion else { return }
        store.destination = Place(name: store.language.text("Point sur la carte"), coord: p)
        if store.origin == nil && store.position != nil { store.useLocation = true }
        store.show(.planner)
    }
}
