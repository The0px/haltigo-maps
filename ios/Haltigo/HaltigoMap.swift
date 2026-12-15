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
    func makeCoordinator() -> MapCoordinator { MapCoordinator(store) }
    func makeUIView(context: Context) -> UIView { context.coordinator.make(padding) }
    func updateUIView(_ uiView: UIView, context: Context) { context.coordinator.update(padding, dark: context.environment.colorScheme == .dark) }
    static func dismantleUIView(_ uiView: UIView, coordinator: MapCoordinator) { coordinator.close() }
}

@MainActor
final class MapCoordinator: NSObject, @preconcurrency GMSMapViewDelegate {
    private let store: Dashboard
    private var map: GMSMapView!
    private weak var fleet: FleetLayer?
    private var vehicles: [VehicleTrack] = []
    private var markers: [String: GMSMarker] = [:]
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
    private var lastDriver = false
    private var streetStyle: GMSMapStyle?
    private var tunnelStyle: GMSMapStyle?
    private var nightStyle: GMSMapStyle?
    private var renderedStyle: GMSMapStyle?
    private var interaction = false
    private var following = false
    private var nextUpdate = 0.0
    private var lastPan = 0.0
    private var lastZoomLevel = -1
    private var lastDetail = false
    private var focusEnd = 0.0
    private var previousTarget: CLLocationCoordinate2D?
    private var lastStops: [Stop] = []
    private var focused: Bool { store.page == .vehicle || store.page == .ride }
    private var traveling: Bool { store.focus == .driver || store.focus == .pedestrian }

    init(_ store: Dashboard) { self.store = store; super.init(); icons.countLimit = 200 }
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
        map.setMinZoom(8.5, maxZoom: 21)
        map.settings.compassButton = false
        map.settings.myLocationButton = false
        map.isIndoorEnabled = false
        map.padding = padding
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
        timer?.invalidate()
        timer = nil
        map.delegate = nil
        map.clear()
        fleet?.releaseDrawables()
    }
    func update(_ padding: UIEdgeInsets, dark: Bool) {
        let shouldTick = store.visible && !UIAccessibility.isReduceMotionEnabled
        if shouldTick && timer == nil {
            let display = CADisplayLink(target: self, selector: #selector(tick))
            display.preferredFrameRateRange = CAFrameRateRange(minimum: 15, maximum: 60, preferred: 60)
            display.add(to: .main, forMode: .common)
            timer = display
        } else if !shouldTick && timer != nil {
            timer?.invalidate()
            timer = nil
        }
        if map.padding != padding { map.padding = padding }
        let pitch = store.preferences.pitch || traveling
        let underground = store.underground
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
        let driver = store.focus == .driver
        if live != store.fleetVersion {
            live = store.fleetVersion
            if focused, let trip = store.trip, let vehicle = trip.display?.motion {
                vehicles = [VehicleTrack(vehicle, family: trip.display?.family)]
            } else if focused || store.page == .walking {
                vehicles = []
            } else {
                vehicles = store.area.vehicles.map { VehicleTrack($0) }
            }
        }
        if route != store.routeVersion || mapVersion != store.mapVersion {
            if route != store.routeVersion { redrawRoute() }
            redrawNetwork()
            mapVersion = store.mapVersion
            route = store.routeVersion
        } else if lastDriver != driver { redrawStops() }
        lastDriver = driver
        if camera != store.cameraVersion {
            camera = store.cameraVersion
            if let viewport = store.viewport {
                switch viewport {
                case let .point(point, zoom):
                    let heading = store.focus == .driver
                        ? vehicles.first?.position(Date.now.timeIntervalSince1970)?.heading() ?? 0
                        : (store.headingUp ? store.gps.direction(store.now) ?? map.camera.bearing : 0)
                    setView(GMSCameraPosition(target: point.coordinate, zoom: zoom, bearing: heading,
                                               viewingAngle: traveling ? 65 : pitch ? 45 : 0))
                case let .fit(points):
                    if let first = points.first {
                        var bounds = GMSCoordinateBounds(coordinate: first.coordinate, coordinate: first.coordinate)
                        for p in points.dropFirst() { bounds = bounds.includingCoordinate(p.coordinate) }
                        map.animate(with: GMSCameraUpdate.fit(bounds, withPadding: 36))
                    }
                case .north:
                    map.animate(toBearing: 0)
                }
            }
        }
        let style = (underground ? tunnelStyle : dark ? nightStyle : streetStyle) ?? streetStyle
        if renderedStyle !== style {
            renderedStyle = style
            map.overrideUserInterfaceStyle = underground ? .dark : .unspecified
            map.mapStyle = style
        }
        nextUpdate = 0
        draw(now: Date.now.timeIntervalSince1970, gesture: false)
    }
    private func setView(_ position: GMSCameraPosition) {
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
    private func icon(_ label: String, color: String, dot: CGFloat = 0) -> UIImage {
        let key = "\(label).\(color).\(dot)" as NSString
        if let cached = icons.object(forKey: key) { return cached }
        let tint = UIColor(transit: color)
        let font = UIFont.systemFont(ofSize: 12, weight: .bold)
        let options: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: tint.ink]
        let size = (label as NSString).size(withAttributes: options)
        let w = dot > 0 ? dot : max(26, ceil(size.width) + 15), h = dot > 0 ? dot : 24
        let image = UIGraphicsImageRenderer(size: CGSize(width: w + 6, height: h + 6)).image { canvas in
            let frame = CGRect(x: 3, y: 3, width: w, height: h)
            let path = UIBezierPath(roundedRect: frame, cornerRadius: dot > 0 ? h / 2 : 9)
            canvas.cgContext.setShadow(offset: .init(width: 0, height: 1), blur: 3, color: UIColor.black.withAlphaComponent(0.28).cgColor)
            UIColor.white.setFill()
            path.fill()
            canvas.cgContext.setShadow(offset: .zero, blur: 0, color: nil)
            tint.setFill()
            UIBezierPath(roundedRect: frame.insetBy(dx: 2, dy: 2), cornerRadius: dot > 0 ? h / 2 : 7).fill()
            if dot == 0 { (label as NSString).draw(at: CGPoint(x: frame.midX - size.width / 2, y: frame.midY - size.height / 2), withAttributes: options) }
        }
        icons.setObject(image, forKey: key)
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
    private func redrawRoute() {
        layers.forEach { $0.map = nil }
        layers = []
        if focused, let item = store.trip {
            routeLine(item.path, color: item.line.color, schematic: item.schematic, gaps: item.gaps)
        } else if store.page == .walking, let foot = store.walking {
            routeLine(foot.walk.path, color: "#2264ef")
        } else if store.page == .itinerary, let plan = store.itinerary {
            for walk in plan.paths.values {
                path(walk.path, color: "#ffffff", width: 7, foreground: true, z: 42)
                path(walk.path, color: "#2264ef", width: 4, foreground: true, dashed: true, z: 43)
            }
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
        lastStops = focused ? (store.trip?.calls.map(\.stop) ?? []) : store.area.stops
        if let selected = store.board?.stop, !focused { lastStops.insert(selected, at: 0) }
        redrawStops()
    }
    private func redrawStops() {
        stops.forEach { $0.map = nil }
        stops = []
        let zoom = Int(map.camera.zoom)
        lastZoomLevel = zoom
        guard zoom >= 12, store.focus != .driver, store.page != .walking else { return }
        var labels = [CGRect]()
        let screen = map.bounds.insetBy(dx: -70, dy: -45)
        let now = Date.now.timeIntervalSince1970
        let projection = map.projection
        for train in vehicles.prefix(60) {
            guard let pose = train.position(now) else { continue }
            let at = projection.point(for: pose.coord.coordinate)
            if screen.contains(at) { labels.append(CGRect(x: at.x - 35, y: at.y - 70, width: 70, height: 83)) }
        }
        let obstacles = labels.count
        let visible = map.bounds.inset(by: map.padding).insetBy(dx: 4, dy: 8)
        var shown = Set<String>()
        for stop in lastStops.prefix(160) {
            guard shown.insert(stop.operator + "." + stop.id).inserted else { continue }
            let position = projection.point(for: stop.coord.coordinate)
            if !screen.contains(position) { continue }
            let name = String((stop.short ?? stop.label(store.language)).prefix(22))
            let w = min(210, max(64, CGFloat(name.count) * 7.6 + 25))
            let rect = CGRect(x: position.x - w / 2, y: position.y - 35, width: w, height: 42)
            let named = zoom >= 15 && labels.count - obstacles < 7 && visible.contains(rect) && !labels.contains(where: { $0.intersects(rect) })
            if named { labels.append(rect) }
            let marker = GMSMarker(position: stop.coord.coordinate)
            marker.icon = named ? icon(name, color: "#ffffff") : icon("•", color: "#16233d", dot: 11)
            marker.groundAnchor = CGPoint(x: 0.5, y: named ? 1 : 0.5)
            marker.zIndex = named ? 42 : 41
            marker.title = name
            marker.userData = stop
            marker.map = map
            stops.append(marker)
        }
    }
    @objc private func tick(_ link: CADisplayLink) {
        guard !interaction, link.timestamp >= nextUpdate, store.visible else { return }
        draw(now: Date.now.timeIntervalSince1970, gesture: false)
    }

    private func draw(now: Double, gesture: Bool) {
        guard map.bounds.width > 0, map.bounds.height > 0 else { return }
        let time = CACurrentMediaTime()
        let current = map.camera
        let projection = map.projection
        let bounds = map.bounds.insetBy(dx: -65, dy: -65)
        let driver = store.focus == .driver
        var liveIDs = Set<String>()
        var items = [FleetDraw]()
        var target: Geo?
        var heading: Double?
        let riderPoint = updateLocation(now: now, clock: time)
        var moving = rider.moving(time)
        if store.focus == .rider || store.focus == .pedestrian {
            target = store.focus == .pedestrian && store.position == nil ? nil : riderPoint
            if store.headingUp { heading = store.gps.direction(Int(now)) }
            if store.focus == .pedestrian, let walk = store.walking {
                heading = store.direction ?? walk.course.heading(walk.offset, span: 8)
            }
        }
        let showBodies = current.zoom >= 13 && store.preferences.models && !driver
        let lens = showBodies && !vehicles.isEmpty
            ? GroundLens(center: projection.point(for: current.target), size: map.bounds.size) {
                Geo(projection.coordinate(for: $0))
            } : nil
        var spots: [(footprint: VehicleFootprint, vehicles: [Vehicle], point: Geo, lift: Double)] = []
        for train in vehicles {
            guard var pose = train.position(now) else { continue }
            let item = train.item
            if focused && item.run == store.ride?.run, let ride = store.ride, let progress = store.progress, progress.source != .stale {
                pose = VehiclePosition(coord: ride.course.point(progress.offset), track: ride.course, offset: progress.offset)
            }
            if focused && (store.focus == .vehicle || driver) {
                target = pose.coord
                if driver { heading = pose.heading(6, span: 11) }
            }
            let screen = projection.point(for: pose.coord.coordinate)
            if !bounds.contains(screen) && !focused { continue }
            if !moving, let future = train.position(now + 0.3) { moving = future.coord != pose.coord }
            if driver || current.zoom < 10.5 { continue }
            if item.line.operator == "tec" && item.source != "gps" && !focused { continue }
            var lift = 0.5
            var rendering: FleetDraw?
            if let lens, items.count < 24, let key = train.family, let model = fleet?.models[key] {
                let pixels = lens.pointsPerMetre(latitude: pose.coord.lat, y: screen.y)
                let base: Double = item.line.mode == .bus ? 42 : item.line.mode == .train ? 95 : 65
                let length = min(320, max(model.length * pixels, base * min(1.3, max(0.6, (Double(current.zoom) - 10) / 5))))
                let scale = length / model.length
                if pixels > 0, let parts = model.poses(at: pose, bearing: lens.bearing, scale: scale / pixels) {
                    rendering = FleetDraw(model: model, anchor: screen, size: scale, poses: parts)
                    lift = 1.2 + min(1.6, model.height * scale / 24)
                }
            }
            let caption = icon(item.line.name, color: item.line.color)
            let footprint = VehicleFootprint(
                center: screen, badge: caption.size, lift: lift,
                length: rendering.map { $0.size * $0.model.length } ?? 0,
                width: rendering.map { max(9, $0.size * 3) } ?? 0,
                angle: (pose.heading() ?? 0) - current.bearing)
            if let i = spots.firstIndex(where: { $0.footprint.overlaps(footprint) }) {
                if !spots[i].vehicles.contains(where: { $0.id == item.id }) { spots[i].vehicles.append(item) }
                continue
            }
            if let rendering { items.append(rendering) }
            spots.append((footprint, [item], pose.coord, lift))
        }
        for spot in spots {
            let item = spot.vehicles[0]
            let lines = spot.vehicles.reduce(into: [String]()) { labels, next in
                if !labels.contains(next.line.name) { labels.append(next.line.name) }
            }
            let name = lines.count == 2 && lines.joined().count <= 9
                ? lines.joined(separator: " · ")
                : item.line.name + (spot.vehicles.count == 1 ? "" : " ×\(spot.vehicles.count)")
            let marker = markers[item.id] ?? GMSMarker()
            if markers[item.id] == nil {
                marker.zIndex = 100
                markers[item.id] = marker
            }
            let badge = icon(name, color: item.line.color)
            if marker.icon !== badge { marker.icon = badge }
            if (marker.userData as? [Vehicle])?.map(\.id) != spot.vehicles.map(\.id) {
                marker.userData = spot.vehicles
                marker.title = spot.vehicles.map { "\($0.badge) · \($0.destination)" }.joined(separator: ", ")
            }
            let anchor = CGPoint(x: 0.5, y: spot.lift)
            if marker.groundAnchor != anchor { marker.groundAnchor = anchor }
            if Geo(marker.position) != spot.point { marker.position = spot.point.coordinate }
            if marker.map == nil { marker.map = map }
            liveIDs.insert(item.id)
        }
        if focused, target == nil, store.focus == .vehicle || driver, let pose = store.trackedPosition {
            target = pose.coord
            if driver { heading = pose.heading(6, span: 11) }
        }
        for id in markers.keys where !liveIDs.contains(id) { markers.removeValue(forKey: id)?.map = nil }
        fleet?.display(items, lens: lens)
        let tracking = store.headingUp || traveling || (moving && (focused || rider.moving(time)))
        nextUpdate = time + (tracking ? 0.014 : moving ? 0.035 : 0.45)

        guard !gesture, !interaction, !following, let target, time >= focusEnd, time - lastPan >= 0.014 else { return }
        let prior = Geo(current.target)
        let delta = heading.map { turn(current.bearing, $0) } ?? 0
        guard prior.distance(target) > 0.12 || abs(delta) > 0.6 else { return }
        // Keep the zoom and the user's pitch. A pinch is never followed by
        // a second, instant camera jump to the centre of the vehicle.
        let dt = min(0.046, max(0.008, time - lastPan))
        let rate = 1 - exp(-dt / 0.085)
        let point = prior.mix(target, UIAccessibility.isReduceMotionEnabled ? 1 : rate)
        let angle = current.bearing + delta * (UIAccessibility.isReduceMotionEnabled ? 1 : rate)
        lastPan = time
        nextUpdate = 0
        following = true
        map.camera = GMSCameraPosition(target: point.coordinate, zoom: current.zoom, bearing: angle, viewingAngle: current.viewingAngle)
        following = false
    }

    func mapView(_ mapView: GMSMapView, willMove gesture: Bool) {
        if gesture {
            store.stopLocating()
            interaction = true
            previousTarget = mapView.camera.target
            gestureZoom = mapView.camera.zoom
        }
    }
    private var gestureZoom: Float = 0
    func mapView(_ mapView: GMSMapView, didChange position: GMSCameraPosition) {
        draw(now: Date.now.timeIntervalSince1970, gesture: true)
    }
    func mapView(_ mapView: GMSMapView, idleAt position: GMSCameraPosition) {
        let hadGesture = interaction
        interaction = false
        if hadGesture {
            if let previousTarget, abs(gestureZoom - position.zoom) < 0.08,
               Geo(previousTarget).distance(Geo(position.target)) > 2 {
                if store.focus == .rider { store.compass = false }
                store.focus = .free
            }
            self.previousTarget = nil
            lastPan = CACurrentMediaTime()
            focusEnd = lastPan + 0.08
        }
        if lastDetail != (position.zoom >= 16.5) { redrawNetwork() }
        else if hadGesture || lastZoomLevel != Int(position.zoom) { redrawStops() }
        let point = Geo(position.target)
        if hadGesture || abs(store.zoom - position.zoom) > 0.1 || store.center.distance(point) > 200 {
            Task { @MainActor [weak self] in self?.store.changeViewport(point, position.zoom) }
        }
        nextUpdate = 0
        draw(now: Date.now.timeIntervalSince1970, gesture: true)
    }
    func mapView(_ mapView: GMSMapView, didTap marker: GMSMarker) -> Bool {
        if store.active { return true }
        if let stop = marker.userData as? Stop { store.openBoard(stop) }
        if let runs = marker.userData as? [Vehicle], let first = runs.first {
            if runs.count == 1 { store.openTrip(first.run) }
            else { store.vehicleChoices = runs }
        }
        return true
    }
    func mapView(_ mapView: GMSMapView, didTapAt coordinate: CLLocationCoordinate2D) { store.level = .small }
    func mapView(_ mapView: GMSMapView, didLongPressAt coordinate: CLLocationCoordinate2D) {
        let p = Geo(coordinate)
        guard !store.active, p.inRegion else { return }
        store.destination = Place(name: store.language.text("Point sur la carte"), coord: p)
        if store.origin == nil && store.position != nil { store.useLocation = true }
        store.show(.planner)
    }
}
