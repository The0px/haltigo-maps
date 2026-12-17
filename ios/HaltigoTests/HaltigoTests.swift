import UIKit
import XCTest
@testable import Haltigo

final class HaltigoTests: XCTestCase {
    let a = Geo(4.439026, 50.403964)
    let b = Geo(4.443, 50.405)
    let c = Geo(4.455, 50.408)

    func testGreetingDocumentsAndMailAreAvailableBeforeLocationAccess() throws {
        let guide = Handbook.current
        let greeting = try XCTUnwrap(guide.greeting)
        XCTAssertEqual(greeting.words.map(\.code), Language.allCases)
        for word in greeting.words {
            XCTAssertEqual(word.prompt, word.code.text("Choisis ta langue"))
            let info = try XCTUnwrap(guide.information(word.code))
            XCTAssertEqual(info.privacy.title, word.code.text("Politique de confidentialité"))
            XCTAssertEqual(info.legal.title, word.code.text("Mentions légales"))
            XCTAssertEqual(info.links.contact.path, "contact@haltigo.app")
            XCTAssertEqual(info.links.support.path, "support@haltigo.app")
            XCTAssertEqual(info.links.rights.scheme, "mailto")
            XCTAssertEqual(info.links.coffee.host, "buymeacoffee.com")
        }
    }

    func testLongJourneysUseHoursAndRoundOnlyOnce() {
        XCTAssertEqual(Language.en.text("Prochain arrêt · {0}", "Palais"), "Next stop · Palais")
        XCTAssertEqual(Language.fr.journeyDuration(45), "1 min")
        XCTAssertEqual(Language.fr.journeyDuration(3540), "59 min")
        XCTAssertEqual(Language.fr.journeyDuration(3541), "1 h 00")
        XCTAssertEqual(Language.fr.journeyDuration(7500), "2 h 05")
        XCTAssertEqual(Language.nl.journeyDuration(7500), "2 u 05")
        XCTAssertEqual(Language.de.journeyDuration(7500), "2:05 Std.")
    }

    func testOverviewAccountsForTheDisplayCutoutExactlyOnce() {
        let insets = HaltigoMap.overviewInsets(
            view: CGRect(x: 0, y: 68, width: 382, height: 221),
            safe: UIEdgeInsets(top: 0, left: 0, bottom: 34, right: 84)
        )
        XCTAssertEqual(insets.left, insets.right)
        XCTAssertEqual(insets.top, insets.bottom)
        XCTAssertEqual(466 - insets.left - insets.right, 382 - 2 * 40)
        XCTAssertEqual(255 - insets.top - insets.bottom, 221 - 2 * 52)
        let short = HaltigoMap.overviewInsets(view: CGRect(x: 0, y: 0, width: 300, height: 100), safe: .zero)
        XCTAssertEqual(short.bottom, 25)
        let phone = CGRect(x: 0, y: 88, width: 375, height: 222)
        let tools = CGRect(x: 215, y: 248, width: 150, height: 60)
        let row = HaltigoMap.overviewInsets(view: phone, safe: .zero, tools: tools)
        XCTAssertLessThanOrEqual(phone.inset(by: row).maxY, tools.minY - 10)
        XCTAssertEqual(row.left, row.right)
        let rail = CGRect(x: 310, y: 155, width: 55, height: 150)
        let column = HaltigoMap.overviewInsets(view: phone, safe: .zero, tools: rail)
        XCTAssertLessThanOrEqual(phone.inset(by: column).maxX, rail.minX - 10)
        XCTAssertEqual(column.top, column.bottom)
    }
    func testOnlyDraggingReleasesVehicleLock() {
        XCTAssertFalse(FollowMotion.draggedAway(metres: 52, zoomDelta: 1))
        XCTAssertFalse(FollowMotion.draggedAway(metres: 18, zoomDelta: -0.5))
        XCTAssertFalse(FollowMotion.draggedAway(metres: 0.4, zoomDelta: 0))
        XCTAssertTrue(FollowMotion.draggedAway(metres: 33, zoomDelta: 0.005))
    }

    func testMissedRouteFramesDoNotStartASecondCameraAnimation() {
        var pan = FollowMotion()
        _ = pan.sample(current: a, target: a, time: 0, animate: true, onRoute: true)
        let corner = a.mix(b, 0.06)
        XCTAssertGreaterThan(a.distance(corner), 9)
        XCTAssertEqual(pan.sample(current: c, target: corner, time: 0.3, animate: true, onRoute: true), corner)
        XCTAssertFalse(pan.moving)
        XCTAssertEqual(pan.sample(current: a, target: c, time: 0.316, animate: true, onRoute: true), corner)
        XCTAssertTrue(pan.moving)
    }

    func testFollowRejoinsOnceDespiteLaggingCameraAndResetsAfterDrag() {
        var pan = FollowMotion()
        XCTAssertEqual(pan.sample(current: a, target: a, time: 0, animate: true), a)
        let close = a.mix(b, 0.01)
        XCTAssertEqual(pan.sample(current: c, target: close, time: 0.016, animate: true), close)
        XCTAssertEqual(pan.sample(current: c, target: b, time: 0.032, animate: true), close)
        let join = pan.sample(current: a, target: b, time: 0.732, animate: true)
        XCTAssertTrue(pan.moving)
        XCTAssertGreaterThan(join.lon, close.lon)
        XCTAssertLessThan(join.lon, b.lon)
        XCTAssertEqual(pan.sample(current: a, target: b, time: 1.45, animate: true), b)
        XCTAssertFalse(pan.moving)
        pan.reset()
        XCTAssertEqual(pan.sample(current: c, target: b, time: 1.5, animate: true), c)
        XCTAssertEqual(pan.sample(current: c, target: b, time: 1.51, animate: false), b)
        XCTAssertFalse(pan.moving)
        // The bus has moved only a few metres during a pinch at maximum zoom.
        pan.reset()
        XCTAssertEqual(pan.sample(current: a, target: close, time: 2, animate: true), a)
        XCTAssertTrue(pan.moving)
        XCTAssertEqual(pan.sample(current: a, target: close, time: 2.45, animate: true), close)
    }

    func testFollowCatchesUpWhenTheCameraSkipsFrames() {
        var pan = FollowMotion()
        _ = pan.sample(current: a, target: a, time: 0, animate: true)
        _ = pan.sample(current: a, target: b, time: 0.04, animate: true)
        var last = a
        for i in 1...5 {
            let target = b.mix(c, 0.015 * Double(i))
            let point = pan.sample(current: a, target: target, time: 0.04 + Double(i) * 0.3, animate: true)
            XCTAssertGreaterThan(point.lon, last.lon)
            if i == 5 { XCTAssertEqual(point, target) }
            last = point
        }
        XCTAssertFalse(pan.moving)
    }

    func testLocationQualityDoesNotAuthorizeGuidanceFromAnOldOrCoarseDot() {
        func sample(_ accuracy: Double, time: Double = 1000, point: Geo? = nil) -> Reading {
            Reading(point: point ?? a, time: time, accuracy: accuracy, speed: 0, bearing: -1)
        }
        let fixed = sample(0)
        XCTAssertTrue(fixed.valid(1000))
        XCTAssertEqual(LocationStatus.resolve(fixed, precise: true, now: 1000, failed: false), .ready)
        XCTAssertFalse(fixed.valid(1016))
        XCTAssertTrue(fixed.displayable(at: 1016))
        XCTAssertEqual(LocationStatus.resolve(fixed, precise: true, now: 1016, failed: true), .lastKnown)
        XCTAssertFalse(fixed.displayable(at: 1181))
        XCTAssertEqual(LocationStatus.resolve(sample(3000), precise: false, now: 1000, failed: false), .approximate)
        XCTAssertEqual(LocationStatus.resolve(fixed, precise: false, now: 1000, failed: false), .approximate)
        XCTAssertEqual(LocationStatus.resolve(sample(65), precise: true, now: 1000, failed: false), .ready)
        XCTAssertEqual(LocationStatus.resolve(sample(65), precise: true, now: 1000, failed: false,
                                             maximum: WalkProgress.maximumAccuracy), .approximate)
        XCTAssertEqual(LocationStatus.resolve(sample(40), precise: true, now: 1000, failed: false,
                                             maximum: WalkProgress.maximumAccuracy), .ready)
        XCTAssertFalse(sample(450).valid(1000, maximum: Reading.planningAccuracy))
        XCTAssertLessThan(sample(3000).overviewZoom, fixed.overviewZoom)
        XCTAssertFalse(sample(-1).displayable(at: 1000))
        XCTAssertFalse(sample(5, time: 1005).displayable(at: 1000))
        XCTAssertFalse(sample(10, point: Geo(.nan, 50)).displayable(at: 1000))
        XCTAssertEqual(LocationStatus.resolve(sample(10, point: Geo(0, 0)), precise: true, now: 1000, failed: false), .outside)
        XCTAssertEqual(LocationStatus.resolve(nil, precise: true, now: 1000, failed: false), .searching)
        XCTAssertEqual(LocationStatus.resolve(nil, precise: true, now: 1000, failed: true), .unavailable)
    }

    func testTabsMatchServicesInEveryLanguage() {
        let tabs = DockSlot.entries
        XCTAssertEqual(tabs.map(\.id), [.home, .search, .favorites, .filters])
        for language in [Language.fr, .nl, .de, .en] {
            XCTAssertEqual(Set(tabs.map { $0.caption(in: language) }).count, tabs.count)
        }
    }

    func testArrivalAndDepartureDelaysDuringAScheduledPause() {
        let call = Call(stop: StopReference(id: "A"), arrival: 1560, departure: 1560,
                        scheduledArrival: 1440, scheduled: 1560, platform: nil, plannedPlatform: nil,
                        status: "updated", estimated: nil, board: true, alight: true)
        XCTAssertEqual(call.minutesLate(departing: false), 2)
        XCTAssertEqual(call.minutesLate(departing: true), 0)
    }

    func testRoadDelayExpiresAndDoesNotOverrideAPublishedUpdate() {
        func visit(_ status: String) -> Call<StopReference> {
            Call(stop: StopReference(id: "A"), arrival: 1440, departure: 1500,
                 scheduledArrival: 1440, scheduled: 1500, platform: nil, plannedPlatform: nil,
                 status: status, estimated: nil, board: true, alight: true,
                 road: RoadEstimate(time: 1500, delay: 120, slow: true))
        }
        XCTAssertEqual(visit("planned").displayTime(1440, at: 1535), "≈ " + clock(1560))
        XCTAssertEqual(visit("planned").displayTime(1440, at: 1536), clock(1440))
        XCTAssertEqual(visit("updated").forecastDelay(at: 1535), 0)
        XCTAssertEqual(visit("planned").projected(1440, at: 1535), 1560)
        var pause = visit("planned")
        pause.road?.departureDelay = 60
        XCTAssertEqual(pause.projected(1440, at: 1535), 1560)
        XCTAssertEqual(pause.projected(1500, at: 1535), 1560)
        XCTAssertEqual(pause.traffic(at: 1535)?.delay, 60)
        pause.road = RoadEstimate(time: 1500, delay: 60, slow: false, departureDelay: 0)
        XCTAssertNil(pause.traffic(at: 1500))
        XCTAssertEqual(pause.projected(1500, at: 1500), 1500)
        XCTAssertNil(visit("planned").projected(1440, at: 1536))
        XCTAssertNil(visit("planned").traffic(at: 1499))
        XCTAssertNil(visit("updated").traffic(at: 1501))
        XCTAssertNil(visit("cancelled").projected(1800, at: 1501))
        XCTAssertEqual(visit("updated").projected(1800, at: 1501), 1800)
    }

    @MainActor
    func testChangingSectionDoesNotStackTabsOrResolveAnOldFilter() {
        let suite = "app.haltigo.tests." + UUID().uuidString
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let store = Dashboard(defaults: defaults)
        store.city = City.home(.fr, id: "charleroi")
        store.metroUpdated = unixTime()
        for name in Dashboard.charleroiLines {
            store.metroLines[name] = Line(id: "tec:" + name, name: name, title: name, color: "#1261c5", operator: "tec", mode: .metro)
        }
        store.openTab(.favorites)
        store.openTab(.filters)
        XCTAssertEqual(store.history, [.home])
        for name in ["M2", "M4", "M3"] {
            store.pickMetro(name)
            XCTAssertFalse(store.busy)
            XCTAssertEqual(store.filter.line?.name, name)
            XCTAssertEqual(store.level, .large)
        }
        store.pendingMetro = "M2"
        store.openTab(.search)
        store.resolveMetro()
        XCTAssertEqual(store.filter.line?.name, "M3")
        XCTAssertNil(store.pendingMetro)
        store.back()
        XCTAssertEqual(store.mainTab, .home)
    }

    private func trip() -> Trip {
        let line = Line(id: "sncb:1", name: "S61", title: "Test", color: "#005c2b", operator: "sncb", mode: .train)
        let path = [a, b, c]
        let calls: [Visit] = path.enumerated().map { i, point in
            let stop = Stop(id: "sncb:\(i)", name: "Quai \(i)", operator: "sncb", coord: point, modes: [.train], names: nil)
            let at = 1000 + i * 120
            return Visit(stop: stop, arrival: at, departure: at + 15, scheduledArrival: at, scheduled: at + 15,
                         platform: "10", plannedPlatform: nil, status: "updated", estimated: nil, board: true, alight: true)
        }
        let display = Display(at: 1200, family: "desiro", index: 2, stopped: true, waiting: false, pending: false,
                              done: false, offset: Course(path).length, motion: nil, tunnels: [[10, 90]])
        return Trip(line: line, ref: "train", day: "2026-12-15", destination: "C", number: "4181",
                    platformKey: "10", path: path, offsets: [0,1,2], schematic: false, gaps: nil, calls: calls, alerts: [], display: display)
    }

    func testLargeFleetCorrectionsStayContinuousEvenIfInterrupted() throws {
        let line = Line(id: "tec:A1", name: "A1", title: "Airport", color: "#ffcb00", operator: "tec", mode: .bus)
        func bus(_ micro: Double, _ time: Int) -> Vehicle {
            let p = Geo(a.lon + micro * 1e-6, a.lat)
            let trace = Motion(points: [-micro, 0, 16000 - micro, 0], motion: [0, a.distance(p)], coast: nil, origin: 0)
            return Vehicle(line: line, ref: "bus", day: "2026-12-17", destination: "Airport", source: "gps",
                           next: "Airport", number: nil, coord: p, index: 1, time: time, until: nil,
                           samples: nil, trace: trace, family: "tecBus", turns: nil)
        }
        let first = VehicleTrack(bus(500, 1000))
        var second = VehicleTrack(bus(7500, 1020), previous: first, now: 1020)
        var previous = first.item.coord
        for i in 0...840 {
            let at = 1020 + Double(i) / 60
            if i == 180 { second = VehicleTrack(second.item, previous: second, now: at) }
            let point = try XCTUnwrap(second.position(at)).coord
            XCTAssertLessThan(point.distance(previous), 1.1)
            previous = point
        }
        XCTAssertLessThan(previous.distance(second.item.coord), 0.1)
        let third = VehicleTrack(bus(4400, 1034), previous: second, now: 1034)
        XCTAssertLessThan(try XCTUnwrap(third.position(1034)).coord.distance(previous), 0.1)
        let during = try XCTUnwrap(third.position(1038)).coord
        XCTAssertGreaterThan(during.lon, third.item.coord.lon)
        XCTAssertLessThan(during.lon, second.item.coord.lon)
        let fourth = VehicleTrack(bus(5000, 1038), previous: third, now: 1038)
        XCTAssertLessThan(try XCTUnwrap(fourth.position(1038)).coord.distance(during), 0.1)
        XCTAssertNil(fourth.position(1074))
        let shift = RouteCorrection(from: 15, target: 18, start: 120, duration: 2, speed: 14)
        XCTAssertEqual(shift.offset(32, at: 121), 30.5, accuracy: 0.001)
    }

    func testMotionRejectsRotationsCrossTrackShakesAndStaleSamples() throws {
        var filter = RideAcceleration()
        for i in 0...15 {
            filter.sample(clock: Double(i) / 20, x: 1.05, y: 0, up: 0.1, rotation: 0.03)
        }
        XCTAssertGreaterThan(try XCTUnwrap(filter.along(0.75, bearing: 90)), 0.9)
        XCTAssertLessThan(try XCTUnwrap(filter.along(0.75, bearing: 270)), -0.9)
        XCTAssertNil(filter.along(0.75, bearing: 0))
        XCTAssertNil(filter.along(1.05, bearing: 90))
        filter.sample(clock: 0.8, x: 1.25, y: 0, up: 0, rotation: 1.6)
        filter.sample(clock: 0.85, x: 1.25, y: 0, up: 0, rotation: 0)
        XCTAssertNil(filter.along(0.85, bearing: 90))
        for i in 20...40 {
            filter.sample(clock: Double(i) / 20, x: 1.5, y: 0, up: 4, rotation: 0)
        }
        XCTAssertNil(filter.along(2, bearing: 90))
        func run(_ acceleration: Double?, stopped: Bool = false, hz: Int = 60) -> Double {
            var motion = RidePace()
            var shown = 0.0
            for i in 0...(hz * 5) {
                let t = Double(i) / Double(hz)
                let raw = 200 + (stopped ? 0 : 10 * t)
                shown = motion.position(raw, clock: t, source: .clock, report: 80, dynamic: true,
                                        stopped: stopped, acceleration: acceleration, floor: 120, ceiling: 270, rate: 25)
                XCTAssertLessThanOrEqual(abs(shown - raw), 3.00001)
            }
            return shown
        }
        XCTAssertEqual(run(nil), 250, accuracy: 0.001)
        XCTAssertGreaterThan(run(0.95), 250.5)
        XCTAssertLessThan(run(-0.95), 249.5)
        XCTAssertEqual(run(0.95, hz: 30), run(0.95, hz: 90), accuracy: 0.07)
        XCTAssertEqual(run(1, stopped: true), 200, accuracy: 0.001)
    }

    func testOnlyAcceptedPhoneSpeedDrivesTheRideAndItCannotOverrideAPlatform() throws {
        var t = trip()
        let ride = try XCTUnwrap(RideRoute(t, from: 0, to: 2))
        let fix = Reading(point: ride.course.point(120), time: 1060.25, accuracy: 4, speed: 12, bearing: -1)
        let reading = try XCTUnwrap(ride.progress(t, now: 1061, fix: fix, stepping: false, prior: nil, hint: nil))
        var view = RideMotion()
        func show(_ p: ProgressReading, _ at: Double) throws -> Double {
            try XCTUnwrap(view.pose(ride, trip: t, reading: p, clock: at, animate: true, now: at)).offset
        }
        XCTAssertEqual(try show(reading, 1060.25), 120, accuracy: 0.01)
        XCTAssertEqual(try show(reading, 1060.75), 126, accuracy: 0.01)
        XCTAssertEqual(try show(reading, 1061.25), 132, accuracy: 0.01)
        XCTAssertEqual(reading.offset, 120, accuracy: 0.01)
        XCTAssertNil(ride.progress(t, now: 1061, fix: fix, stepping: true, prior: nil, hint: nil)?.pace)
        let report = Vehicle(line: t.line, ref: t.ref, day: t.day, destination: t.destination, source: "gps",
                             next: "Quai", number: nil, coord: ride.course.point(230), index: 1, time: 1061, until: nil,
                             samples: nil, trace: nil, family: "desiro", turns: nil)
        t.display = Display(at: 1061, family: "desiro", index: 1, stopped: false, waiting: false, pending: false,
                            done: false, offset: 230, motion: report)
        let updated = try XCTUnwrap(ride.progress(t, now: 1061, fix: nil, stepping: false, prior: reading, hint: nil))
        XCTAssertEqual(updated.source, .network)
        XCTAssertEqual(try show(updated, 1061.25), 132, accuracy: 0.01)
        XCTAssertLessThan(try show(updated, 1061.45), 145)
        XCTAssertEqual(try show(updated, 1064), 230, accuracy: 0.01)
        let near = Reading(point: ride.course.point(ride.offsets[1] - 14), time: 1068, accuracy: 6, speed: 14, bearing: -1)
        let arrival = try XCTUnwrap(ride.progress(t, now: 1068, fix: near, stepping: false, prior: nil, hint: nil))
        XCTAssertEqual(try show(arrival, 1070), ride.offsets[1], accuracy: 0.01)
        XCTAssertFalse(arrival.stopped)
    }

    func testBoardedMetroKeepsItsOwnMarkerThroughAnUndergroundGap() throws {
        let line = Line(id: "tec:M2", name: "M2", title: "M2", color: "#008764", operator: "tec", mode: .metro)
        let path = [Geo(4.452265, 50.412547), Geo(4.4507, 50.417218),
                    Geo(4.447, 50.417), Geo(4.44372, 50.413952)]
        let calls = ["Janson", "Waterloo", "Palais"].enumerated().map { i, name in
            let stop = Stop(id: "tec:\(i)", name: name, operator: "tec", coord: path[i == 2 ? 3 : i], modes: [.metro], names: nil)
            let at = 1000 + i * 120
            return Visit(stop: stop, arrival: at, departure: at, scheduledArrival: at, scheduled: at,
                         platform: nil, plannedPlatform: nil, status: "planned", estimated: nil, board: true, alight: true)
        }
        let course = Course(path)
        let start = course.metres[1]
        let clock: [Double] = [0, start, 10, start + 40, 100, course.length - 40, 120, course.length]
        let display = Display(at: 1120, family: "bn", index: 1, stopped: true, waiting: false, pending: false,
                              done: false, offset: start, motion: nil, tunnels: [[start - 2, course.length]], rideClock: clock)
        var trip = Trip(line: line, ref: "metro", day: "2026-12-17", destination: "Palais", number: nil,
                        platformKey: nil, path: path, offsets: [0,1,3], schematic: false, gaps: nil,
                        calls: calls, alerts: [], display: display)
        let ride = try XCTUnwrap(RideRoute(trip, from: 1, to: 2))
        var view = RideMotion()
        let first = try XCTUnwrap(ride.progress(trip, now: 1120, fix: nil, stepping: false, prior: nil, hint: nil))
        let second = try XCTUnwrap(ride.progress(trip, now: 1121, fix: nil, stepping: false, prior: first, hint: nil))
        XCTAssertNil(view.pose(nil, trip: trip, reading: first, clock: 10, animate: true))
        let boarding = try XCTUnwrap(view.pose(ride, trip: trip, reading: first, clock: 10, animate: true))
        XCTAssertEqual(boarding.offset, start, accuracy: 0.001)
        XCTAssertEqual(second.source, .clock)
        XCTAssertEqual(second.index, 2)
        XCTAssertNil(second.sample)
        XCTAssertFalse(second.confirmed)
        XCTAssertNil(trip.display?.motion)
        XCTAssertNil(trip.display?.position(at: 1121))
        let begins = try XCTUnwrap(view.pose(ride, trip: trip, reading: second, clock: 11, animate: true))
        let middle = try XCTUnwrap(view.pose(ride, trip: trip, reading: second, clock: 11.475, animate: true))
        XCTAssertEqual(begins.offset, start, accuracy: 0.001)
        XCTAssertEqual(middle.offset, start + 2, accuracy: 0.001)
        XCTAssertEqual(middle.coord, ride.course.point(middle.offset))
        XCTAssertTrue(view.moving(11.475))
        var smooth = RideMotion()
        let x = try XCTUnwrap(smooth.pose(ride, trip: trip, reading: second, clock: 10, animate: true, now: 1121))
        let y = try XCTUnwrap(smooth.pose(ride, trip: trip, reading: second, clock: 10.1, animate: true, now: 1121.1))
        XCTAssertEqual(y.offset - x.offset, 0.4, accuracy: 0.001)
        XCTAssertTrue(smooth.moving(10.1))
        let after = try XCTUnwrap(ride.progress(trip, now: 1180, fix: nil, stepping: false, prior: second, hint: nil))
        XCTAssertEqual(ride.stopsRemaining(first, on: trip), 1)
        XCTAssertEqual(ride.stopsRemaining(second, on: trip), 1)
        XCTAssertEqual(after.at, 1120)
        XCTAssertEqual(after.source, .clock)
        XCTAssertNil(after.sample)
        XCTAssertGreaterThan(after.offset, second.offset)
        let noAnimation = try XCTUnwrap(view.pose(ride, trip: trip, reading: after, clock: 11.5, animate: false))
        XCTAssertEqual(noAnimation.offset, after.offset, accuracy: 0.001)
        let expired = try XCTUnwrap(ride.progress(trip, now: 1271, fix: nil, stepping: false, prior: after, hint: nil))
        XCTAssertEqual(expired.source, .stale)
        XCTAssertNil(ride.stopsRemaining(expired, on: trip))
        XCTAssertNil(view.pose(ride, trip: trip, reading: expired, clock: 12, animate: true))
        trip.display?.tunnels = [[start - 2, start + 60]]
        let surface = try XCTUnwrap(ride.progress(trip, now: 1180, fix: nil, stepping: false, prior: second, hint: nil))
        XCTAssertEqual(surface.source, .stale)
        XCTAssertNil(view.pose(ride, trip: self.trip(), reading: after, clock: 12, animate: true))
    }

    func testDecodeScheduledJourneyBeforeRequestingWalkingLinks() throws {
        let wire = Data(#"{"journeys":[{"departure":965,"arrival":1240,"walk":55,"metres":50,"legs":[]}]}"#.utf8)
        let result = try JSONDecoder().decode(JourneyResult.self, from: wire)
        let journey = try XCTUnwrap(result.journeys.first)
        XCTAssertTrue(journey.paths.isEmpty)
        XCTAssertEqual(journey.arriveAt, 1240)
        XCTAssertEqual(journey.leaveAt, 965)
    }

    func testWalkingLinksRespectTheSelectedStationAndArrivalDeadline() {
        let run = trip()
        func leg(_ i: Int, _ walk: Double) -> Leg {
            Leg(ref: run.ref, day: run.day, destination: run.destination, line: run.line, number: run.number,
                from: run.calls[i], to: run.calls[i+1], start: i, end: i+1, path: run.path, schematic: false,
                gaps: nil, walk: walk, metres: walk * 1.2)
        }
        let basic = Journey(departure: 965, arrival: 1240, walk: 0, metres: 0, legs: [leg(0,50),leg(1,0)], alerts: nil)
        let from = Place(name:"Départ",coord:c)
        let to = Place(name:"Arrivée",coord:b)
        XCTAssertEqual(basic.links(origin: from, destination: to).map(\.index), [0])
        let entrance = Place(name: "Quai", coord: b, stop: run.calls[2].stop)
        var journey = Journey(departure: 965, arrival: 1295, walk: 55, metres: 50, legs: basic.legs, alerts: nil)
        XCTAssertNil(journey.link(2, origin: from, destination: entrance))
        XCTAssertEqual(journey.links(origin: from, destination: to).map(\.index), [0,2])
        XCTAssertEqual(journey.walkingSeconds, 105)
        XCTAssertEqual(journey.walkingMetres, 110)
        XCTAssertEqual(journey.link(2, origin: from, destination: to)?.measured, false)
        journey.access = a
        XCTAssertEqual(journey.link(2, origin: from, destination: to)?.measured, true)
        XCTAssertEqual(journey.link(2, origin: from, destination: to)?.from.coord, a)
        XCTAssertEqual(journey.legs.last?.to.stop.coord, c)
        journey.access = nil
        journey.paths = [0: Walk(path:[c,a],cues:[],duration:120,distance:110,source:nil),
                         1: Walk(path:[b,c],cues:[],duration:100,distance:100,source:nil),
                         2: Walk(path:[c,b],cues:[],duration:120,distance:110,source:nil)]
        XCTAssertEqual(journey.leaveAt,895)
        XCTAssertEqual(journey.arriveAt,1360)
        XCTAssertTrue(journey.transferAtRisk(1, margin:60))
        XCTAssertFalse(journey.transferAtRisk(0, margin:60))
        XCTAssertNotNil(journey.path(from:from, to:to))
        XCTAssertNil(journey.path(from:to, to:run.calls[0].stop.point))
    }

    @MainActor func testViewportAndRiderChoicesAfterAnUpdate() throws {
        let suite = "app.haltigo.tests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let first = Dashboard(defaults: defaults)
        first.center = a
        first.zoom = 16
        XCTAssertTrue(first.matchesViewport(b.areaCenter, radius: 1400))
        XCTAssertFalse(first.matchesViewport(c.areaCenter, radius: 1400))
        first.zoom = 12
        XCTAssertFalse(first.matchesViewport(a.areaCenter, radius: 1400))

        first.enter()
        first.shareNextRide = true
        defaults.set("previous", forKey: "news.edition")
        let updated = Dashboard(defaults: defaults)
        XCTAssertTrue(updated.welcomed)
        XCTAssertTrue(updated.hasNews)
        XCTAssertFalse(updated.shareNextRide)
        XCTAssertNil(updated.sharing)
        updated.markNewsRead()
        XCTAssertFalse(Dashboard(defaults: defaults).hasNews)
    }

    @MainActor func testAppearanceFollowsSystemUntilExplicitlyOverridden() throws {
        let suite = "app.haltigo.tests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set("unrecognised", forKey: "appearance")
        let dashboard = Dashboard(defaults: defaults)
        XCTAssertNil(dashboard.preferences.appearance.scheme)
        for option in [AppAppearance.dark, .light, .system] {
            dashboard.preferences.appearance = option
            let reopened = Dashboard(defaults: defaults)
            XCTAssertEqual(reopened.preferences.appearance, option)
            XCTAssertEqual(reopened.preferences.appearance.scheme, option.scheme)
        }
    }

    @MainActor func testRollingDirectionsQuota() throws {
        let name = "app.haltigo.tests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName:name))
        defer { defaults.removePersistentDomain(forName: name) }
        let budget = DirectionsBudget(daily:2, maximum:3, day:100, window:300)
        XCTAssertTrue(budget.reserve(at:101, defaults:defaults))
        XCTAssertTrue(budget.reserve(at:151, defaults:defaults))
        XCTAssertFalse(budget.reserve(at:200, defaults:defaults))
        XCTAssertTrue(budget.reserve(at:358, defaults:defaults))
        XCTAssertFalse(budget.reserve(at:400, defaults:defaults))
        XCTAssertTrue(budget.reserve(at:401, defaults:defaults))
        XCTAssertNotNil(DirectionsBudget.limits)
    }

    func testJourneyDetailsAtMidnight() {
        let justBefore = 23 * 3600 - 20  // CET
        XCTAssertEqual(Language.fr.rideDay(justBefore, relativeTo: justBefore), "Aujourd’hui")
        XCTAssertEqual(Language.fr.rideDay(justBefore + 60, relativeTo: justBefore), "Demain")
        XCTAssertEqual(Language.fr.arrivalMargin(305), "5 min d’avance")
        XCTAssertEqual(Language.fr.arrivalMargin(-1), "1 min de retard")
        XCTAssertEqual(Language.fr.walkDistance(399.2), "399 m")
    }

    func testCoordinatesAndBrusselsTime() throws {
        let data = try JSONEncoder().encode(a)
        let pair = try JSONDecoder().decode([Double].self, from: data)
        XCTAssertEqual(pair, [4.439026, 50.403964])
        XCTAssertTrue(a.inRegion)
        XCTAssertFalse(Geo(a.lat, a.lon).inRegion)
        XCTAssertEqual(clock(0), "01:00")
        XCTAssertEqual(try JSONDecoder().decode(Geo.self, from: data), a)
        XCTAssertThrowsError(try JSONDecoder().decode(Geo.self, from: Data("[50, 222]".utf8)))
    }
    func testPlatformMovementNeedsSameStopsAndSequence() {
        let source = trip()
        var stops = source.calls.map { call in
            Call(stop: StopReference(id: call.stop.id), arrival: call.arrival, departure: call.departure,
                 scheduledArrival: call.scheduledArrival, scheduled: call.scheduled, platform: call.platform, plannedPlatform: nil,
                 status: call.status, estimated: false, board: true, alight: true)
        }
        func update(_ platform: String) -> TripUpdate {
            TripUpdate(ref: source.ref, day: source.day, line: source.line, platformKey: platform, calls: stops, alerts: [], display: source.display)
        }
        XCTAssertNotNil(source.updating(update("10")))
        XCTAssertNil(source.updating(update("1")))
        stops.swapAt(1,2)
        XCTAssertNil(source.updating(update("10")))
        XCTAssertTrue(source.underground(30))
        XCTAssertFalse(source.underground(91))
    }
    func testOriginAndOppositePlatformStaySeparate() throws {
        let source = trip()
        let other = Geo(4.439173, 50.404547)
        let ride = try XCTUnwrap(RideRoute(source, from: 0, to: 2))
        XCTAssertGreaterThan(try XCTUnwrap(ride.course.closest(other)).distance, 35)
        let atPlatform = Reading(point: a, time: 1200, accuracy: 10, speed: 0, bearing: 0)
        let observed = try XCTUnwrap(ride.progress(source, now: 1200, fix: atPlatform, stepping: false, prior: nil, hint: nil))
        XCTAssertEqual(observed.index, 0)
        XCTAssertTrue(observed.confirmed)
        XCTAssertEqual(observed.sample?.step, 0)
        let wrong = Reading(point: other, time: 1200, accuracy: 10, speed: 0, bearing: 0)
        let estimated = try XCTUnwrap(ride.progress(source, now: 1201, fix: wrong, stepping: false, prior: observed, hint: nil))
        XCTAssertFalse(estimated.confirmed)
        XCTAssertNil(estimated.sample)
        let stale = try XCTUnwrap(ride.progress(source, now: 1260, fix: atPlatform, stepping: false, prior: observed, hint: nil))
        XCTAssertEqual(stale.source, .stale)
        XCTAssertNil(stale.sample)
    }
    func testRadioReceiptAfterUnlockRequiresThisTripAndExpires() throws {
        let tag = try XCTUnwrap(RideTag(String(repeating: "fa", count: 32)))
        let other = try XCTUnwrap(RideTag(String(repeating: "ba", count: 32)))
        let off = 1_700_000_010
        let packet = tag.packet(nil, at: off, radio: 0xbabcde)
        var receipt = RadioReceipt()
        receipt.record(other.match(packet, expected: 64, at: off), at: off, inBackground: true)
        receipt.record(tag.match(packet, expected: 64, at: off+19), at: off+19, inBackground: true)
        XCTAssertEqual(receipt, RadioReceipt())
        receipt.record(tag.match(packet, expected: 64, at: off), at: off, inBackground: true)
        let next = tag.packet(.init(step: 72, at: off+5), at: off+5, radio: 0xbabcde)
        receipt.record(tag.match(next, expected: 64, at: off+5), at: off+5, inBackground: false)
        XCTAssertEqual(receipt.background, off)
        XCTAssertEqual(receipt.received, off+5)
        receipt.expire(at: off+301)
        XCTAssertNil(receipt.background)
        receipt.expire(at: off+306)
        XCTAssertEqual(receipt, RadioReceipt())
    }
    func testAndroidAndIosUseIdenticalRideAndRadioFrames() throws {
        let session = Assistance(RunID(ref: "demo-M2", day: "2026-12-15", agency: "tec"), count: 13)
        XCTAssertEqual(session.room, "25b80af555bc77278915b455f07a47a1b6f9a11cfe6085f975ba9b9e3476470f")
        let key = (0..<32).map { String(format: "%02x", $0) }.joined()
        let tag = try XCTUnwrap(RideTag(key))
        let now = 1_700_000_010
        let sample = Assistance.Sample(step: 81, at: now)
        let data = tag.packet(sample, at: now, radio: 0xbabcde)
        func hex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }
        XCTAssertEqual(hex(data), "babcde08e694599e16c0e4ec42")
        let heartbeat = tag.packet(nil, at: now, radio: 0xbabcde)
        XCTAssertEqual(hex(heartbeat), "babcde4abb389f66bd4f5a19c9")
        XCTAssertNil(try XCTUnwrap(tag.match(heartbeat, expected: 64, at: now)).sample)
        XCTAssertEqual(tag.match(data, expected: 64, at: now + 18)?.sample, sample)
        XCTAssertNil(tag.match(data, expected: 64, at: now + 19))
        XCTAssertNil(tag.match(data, expected: 310, at: now))
        XCTAssertNil(tag.match(data.dropLast(), expected: 70, at: now))
        var damaged = data
        damaged[6] ^= 1
        XCTAssertNil(tag.match(damaged, expected: 70, at: now))
        XCTAssertNil(RideTag(String(repeating: "00", count: 32))?.match(data, expected: 67, at: now))
        XCTAssertNil(RideTag("0x00"))
        XCTAssertNil(RideTag(String(repeating: "X", count: 64)))
        XCTAssertEqual(Assistance.Sample.combine(sample, nil, at: now + 5), sample)
        XCTAssertNil(Assistance.Sample.combine(sample, .init(step: 102, at: now), at: now))
        XCTAssertNil(Assistance.Sample.combine(sample, nil, at: now + 19))
    }

    func testNearbyPassengersRotateAndForget() throws {
        let tag = try XCTUnwrap(RideTag(String(repeating: "fa", count: 32)))
        var nearby = NearbyPassengers()
        let at = 1_700_000_039
        let mine = nearby.own(at: at)
        XCTAssertFalse(nearby.accepts(tag.packet(nil, at: at, radio: mine), at: at))
        let other = tag.packet(nil, at: at, radio: mine ^ 1)
        XCTAssertTrue(nearby.accepts(other, at: at))
        nearby.record(other, at: at)
        XCTAssertFalse(nearby.accepts(other, at: at))
        let rotated = tag.packet(nil, at: at + 1, radio: nearby.own(at: at + 1) ^ 1)
        XCTAssertTrue(nearby.accepts(rotated, at: at + 1))
        nearby.record(rotated, at: at + 1)
        XCTAssertEqual(nearby.count(at: at + 1), 1)
        XCTAssertEqual(nearby.count(at: at + 18), 0)
    }

    func testRideSharingQuantizesWithoutEchoingOrRawCoordinates() throws {
        let trip = trip()
        let ride = try XCTUnwrap(RideRoute(trip, from: 0, to: 2))
        let encoded = Assistance.Sample.measured(72, stops: ride.offsets, from: 0, to: 2, at: 1200)
        let decoded = try XCTUnwrap(encoded.decode(ride.offsets, from: 0, to: 2))
        XCTAssertEqual(decoded, 72, accuracy: 35)
        let peer = try XCTUnwrap(ride.progress(trip, now: 1201, fix: nil, stepping: false, prior: nil, hint: encoded))
        XCTAssertEqual(peer.source, .peer)
        XCTAssertNil(peer.sample)
        XCTAssertFalse(peer.confirmed)
        let first = Assistance(trip.run, count: 3), other = Assistance(trip.run, count: 3)
        XCTAssertEqual(first.room, other.room)
        XCTAssertNotEqual(first.member, other.member)
        let payload = Assistance.Payload(room: first.room, member: first.member, step: encoded.step, at: encoded.at)
        let fields = try JSONSerialization.jsonObject(with: JSONEncoder().encode(payload)) as? [String: Any]
        XCTAssertEqual(Set(try XCTUnwrap(fields).keys), ["room", "member", "step", "at"])
    }
    func testStoppedVehicleDistinguishesUpdatesFromMeasurements() {
        let run = trip()
        func display(_ source: String, pending: Bool = false) -> Display {
            let item = Vehicle(line: run.line, ref: run.ref, day: run.day, destination: run.destination, source: source,
                               next: "A", number: "4181", coord: a, index: 0, time: 1200, until: nil, samples: nil,
                               trace: nil, family: "desiro", turns: nil)
            return Display(at: 1200, family: "desiro", index: 0, stopped: true, waiting: false, pending: pending,
                           done: false, offset: 0, motion: item)
        }
        XCTAssertEqual(display("gps").stopDescription(at: 1201), "À l’arrêt")
        XCTAssertEqual(display("updated").stopDescription(at: 1201), "Arrêt estimé")
        XCTAssertEqual(display("updated", pending: true).quality(at: 1201), "Départ à confirmer")
        XCTAssertEqual(display("updated", pending: true).stopDescription(at: 1201), "Départ")
        XCTAssertNil(display("gps").stopDescription(at: 1237))
        XCTAssertNil(display("updated").position(at: 1246))
        XCTAssertEqual(display("updated").quality(at: 1246), "Position indisponible")
        XCTAssertFalse(run.underground(90))
    }
    func testRepeatingTheLastReadingDoesNotExtendALivePosition() throws {
        var t = trip()
        let route = try XCTUnwrap(RideRoute(t, from: 0, to: 2))
        let report = Vehicle(line: t.line, ref: t.ref, day: t.day, destination: t.destination, source: "gps",
                             next: t.calls[1].stop.name, number: nil, coord: route.course.point(70), index: 1,
                             time: 1061, until: 1065, samples: nil, trace: nil, family: "desiro", turns: nil)
        t.display = Display(at: 1062, family: "desiro", index: 1, stopped: false, waiting: false, pending: false,
                            done: false, offset: 70, motion: report)
        let active = try XCTUnwrap(route.progress(t, now: 1062, fix: nil, stepping: false, prior: nil, hint: nil))
        XCTAssertEqual(active.source, .network)
        XCTAssertTrue(RideMotion.followsReport(report, trip: t, reading: active, now: 1064))
        let expired = try XCTUnwrap(route.progress(t, now: 1066, fix: nil, stepping: false, prior: active, hint: nil))
        XCTAssertFalse(RideMotion.followsReport(report, trip: t, reading: active, now: 1066))
        XCTAssertEqual(expired.source, .stale)
        XCTAssertFalse(expired.confirmed)
    }

    func testStationClockChangesAfterArrivalAndKeepsTheRiderDestination() {
        var source = trip()
        func reading(_ stopped: Bool, _ quality: GuidanceSource) -> ProgressReading {
            ProgressReading(offset: 220, index: 1, stopped: stopped, source: quality, at: 1120, sample: nil)
        }
        XCTAssertEqual(source.stopSign(at: 1120, progress: reading(false, .network))?.at, 1120)
        XCTAssertEqual(source.stopSign(at: 1120, progress: reading(true, .network))?.at, 1135)
        XCTAssertEqual(source.stopSign(at: 1120, progress: reading(true, .prediction))?.caption, ["Départ estimé"])
        XCTAssertEqual(source.stopSign(at: 1120, progress: reading(true, .device), destination: 1)?.at, 1120)
        XCTAssertNil(source.stopSign(at: 1120, progress: reading(false, .stale)))
        source.display = Display(at: 1120, family: "desiro", index: 1, stopped: true, waiting: false,
                                 pending: true, done: false, offset: 220, motion: nil)
        XCTAssertEqual(source.stopSign(at: 1121)?.at, 1135)
        XCTAssertEqual(source.stopSign(at: 1121)?.caption, ["Départ à confirmer"])
        XCTAssertNil(source.stopSign(at: 1180))
    }

    func testMotionStopsAndReversals() throws {
        let motion = Motion(points: [0,0,500,0], motion: [0,0,4,10,12,10,18,30], coast: nil)
        XCTAssertEqual(motion.offset(6), 10)
        XCTAssertEqual(motion.offset(15), 20)
        XCTAssertEqual(motion.offset(31), 30)
        let course = Course([a, b, a])
        let end = course.metres[1]
        let pose = VehiclePosition(coord: b, track: course, offset: end, turns: [end])
        XCTAssertEqual(try XCTUnwrap(pose.heading(20)), a.heading(b), accuracy: 0.01)
        let model = Model(count: 4, unit: 25.5, bend: 10, height: 4.7, first: 0, vertices: 15)
        let joints = try XCTUnwrap(model.poses(at: pose, bearing: a.heading(b), scale: 1))
        XCTAssertEqual(joints.count, 7)
        XCTAssertEqual(joints[3].x, 0, accuracy: 0.01)
        XCTAssertEqual(joints[3].y, 0, accuracy: 0.01)
        XCTAssertEqual(joints[6].y - joints[0].y, 76.5, accuracy: 0.1)
    }
    func testWalkingManeuverDoesNotDependOnTranslatedText() throws {
        let decoder = JSONDecoder()
        let left = try decoder.decode(Walk.Cue.self, from: Data(#"{"at":15,"text":"Linksaf","direction":"left"}"#.utf8))
        let right = Walk.Cue(at: 35, text: "Rechts abbiegen", labels: nil, direction: "right")
        XCTAssertEqual(left.symbol, "arrow.turn.up.left")
        XCTAssertEqual(right.symbol, "arrow.turn.up.right")
        let older = try decoder.decode(Walk.Cue.self, from: Data(#"{"at":40,"text":"Traverse"}"#.utf8))
        XCTAssertEqual(older.symbol, "figure.walk")
    }
    func testBadLocationPausesWalking() {
        let route = Walk(path: [a,b], cues: [], duration: 200, distance: a.distance(b), source: nil)
        var guide = WalkProgress(route)
        guide.update(Reading(point: b, time: 900, accuracy: 10, speed: 0, bearing: 0), now: 1000)
        XCTAssertFalse(guide.arrived)
        guide.update(Reading(point: b, time: 1001, accuracy: 64, speed: 0, bearing: 0), now: 1001)
        XCTAssertFalse(guide.fresh)
        guide.update(Reading(point: b, time: 1002, accuracy: 6, speed: 0, bearing: 0), now: 1002)
        XCTAssertTrue(guide.arrived)
    }
    func testWalkingCompassIgnoresCourseNoiseAndDelayedCameraFrames() {
        XCTAssertFalse(travelCourse(wasDriving: false, speed: 1.65))
        XCTAssertFalse(travelCourse(wasDriving: false, speed: 2.5))
        XCTAssertTrue(travelCourse(wasDriving: false, speed: 3.2))
        XCTAssertTrue(travelCourse(wasDriving: true, speed: 2.5))
        XCTAssertFalse(travelCourse(wasDriving: true, speed: 1.9))
        for hz in [30, 60, 120] {
            var motion = BearingMotion()
            var before = 358.0, shown = 358.0
            for i in 0...(2 * hz) {
                let t = Double(i) / Double(hz)
                let goal = (358 + min(t, 0.6) * 150).truncatingRemainder(dividingBy: 360)
                let next = motion.sample(current: before, goal: goal, time: t, animate: true)
                XCTAssertGreaterThanOrEqual(turn(shown, next), -0.001)
                XCTAssertLessThanOrEqual(turn(shown, next), 520 / Double(hz) + 0.001)
                before = shown
                shown = next
            }
            XCTAssertEqual(turn(shown, 88), 0, accuracy: 0.15)
            XCTAssertEqual(motion.sample(current: 320, goal: nil, time: 4, animate: true), 320)
            XCTAssertEqual(motion.sample(current: 320, goal: 20, time: 5, animate: false), 20)
        }
    }

    func testRiderMotionDoesNotRestartOnRepeatedReportsOrPredictIndefinitely() throws {
        var rider = RiderMotion()
        let fix = Reading(point: a, time: 100, accuracy: 3, speed: 20, bearing: 90)
        rider.update(fix, now: 100, clock: 10, animate: true)
        XCTAssertEqual(rider.sample(10), a)
        XCTAssertEqual(a.distance(try XCTUnwrap(rider.sample(10.4))), 8, accuracy: 0.03)
        rider.update(fix, now: 100.5, clock: 10.5, animate: true)
        XCTAssertEqual(a.distance(try XCTUnwrap(rider.sample(19))), 16, accuracy: 0.03)
        XCTAssertFalse(rider.moving(19))
        let jump = Reading(point: b, time: 102, accuracy: 3, speed: 0, bearing: -1)
        rider.update(jump, now: 102, clock: 12, animate: true)
        XCTAssertEqual(rider.sample(12), b)
        rider.update(nil, now: 104, clock: 14, animate: true)
        XCTAssertNil(rider.sample(14))
        rider.update(fix, now: 105, clock: 15, animate: true)
        XCTAssertEqual(rider.sample(20), a)
        rider.update(fix, now: 100, clock: 10, animate: false)
        XCTAssertEqual(rider.sample(20), a)
    }

    func testBadgeClearsTheRoofAtTheOutsideOfABend() {
        let model = Model(count: 2, unit: 12, bend: 25, height: 3.5, first: 0, vertices: 15)
        let halves = [SIMD4<Float>(-6, 0, 1, 0), .zero, SIMD4<Float>(0, 6, 0, 1)]
        XCTAssertEqual(model.clearance(halves, scale: 2, tilt: 0), 24, accuracy: 0.01)
        XCTAssertEqual(model.clearance(halves, scale: 2, tilt: .pi / 2), 7, accuracy: 0.01)
    }

    func testVehicleLabelsClearMeasuredControlsAndRespectTheViewport() {
        let viewport = CGRect(x: 330, y: 0, width: 320, height: 360)
        let tools = CGRect(x: 590, y: 150, width: 54, height: 196)
        let small = CGSize(width: 32, height: 28)
        var v = VehicleFootprint(center: CGPoint(x: 570, y: 210), badge: small,
                                 lift: 0.5, length: 60, width: 9, angle: 12, viewport: viewport, tools: tools)
        XCTAssertEqual(v.anchorX, 0.5, accuracy: 0.001)
        let body = v.body
        v.placeLabel(CGSize(width: 92, height: 28), lift: 0.5, viewport: viewport, tools: tools)
        XCTAssertLessThanOrEqual(v.label.maxX, tools.minX + 3)
        XCTAssertEqual(v.body, body)
        XCTAssertGreaterThan(v.anchorX, 0.5)
        v.placeLabel(small, lift: 0.5, viewport: viewport, tools: .null)
        XCTAssertEqual(v.anchorX, 0.5, accuracy: 0.001)
    }

    func testCaptionCanHideUnderToolsWithoutLosingTheTrainHitArea() {
        let map = CGRect(x: 0, y: 62, width: 340, height: 380)
        let bar = CGRect(x: 88, y: 176, width: 240, height: 60)
        let train = VehicleFootprint(center: CGPoint(x: 160, y: 224),
            badge: CGSize(width: 56, height: 24), lift: 1.4,
            length: 220, width: 9, angle: 45, viewport: map, tools: bar)
        XCTAssertFalse(train.labelFits(in: map, tools: bar, attribution: .null))
        XCTAssertTrue(train.labelFits(in: map, tools: .null, attribution: .null))
        XCTAssertFalse(train.labelFits(in: map, tools: .null, attribution: bar))
        XCTAssertLessThan(train.distanceToBody(from: CGPoint(x: 234, y: 150)), 0.1)
        XCTAssertGreaterThan(train.distanceToBody(from: CGPoint(x: 234, y: 298)), 22)
        XCTAssertGreaterThan(train.distanceToBody(from: CGPoint(x: 268, y: 116)), 22)
    }

    func testGroupedMarkersTakeBothTheModelAndItsBadgeIntoAccount() {
        func footprint(_ x: Double, _ y: Double, angle: Double = 90) -> VehicleFootprint {
            VehicleFootprint(center: CGPoint(x: x, y: y), badge: CGSize(width: 38, height: 24),
                             lift: 1.4, length: 85, width: 14, angle: angle)
        }
        let first = footprint(0, 0)
        XCTAssertTrue(first.overlaps(footprint(66, 0)))
        XCTAssertTrue(first.overlaps(footprint(37, 15)))
        XCTAssertFalse(first.overlaps(footprint(110, 0)))
        XCTAssertFalse(footprint(0, 0, angle: 0).overlaps(footprint(66, 0, angle: 0)))
        XCTAssertEqual(turn(359, 1), 2)
    }

    func testVehiclePerspectiveFollowsZoomAndTiltWithoutChangingAnchor() throws {
        let center = CGPoint(x: 196, y: 241)
        let size = CGSize(width: 393, height: 852)
        let rad = Double.pi / 180
        let latY = asinh(tan(a.lat * rad))
        let focal = 1125.0
        for z in [12.4, 16, 18.85, 20] {
            for tilt in [0.0, 29, 45, 67.5] {
                for az in [0.0, 40, 190, 325] {
                    let unit = 256 * pow(2.0, z) / (2 * Double.pi)
                    let t = tilt * rad, yaw = az * rad
                    let lens = try XCTUnwrap(GroundLens(center: center, size: size) { p in
                        let h = center.y - p.y
                        let up = h / (cos(t) - sin(t) * h / focal)
                        let right = (p.x - center.x) * (1 + up * sin(t) / focal)
                        let lon = self.a.lon + (right * cos(yaw) + up * sin(yaw)) / (unit * rad)
                        let north = latY + (up * cos(yaw) - right * sin(yaw)) / unit
                        return Geo(lon, atan(sinh(north)) / rad)
                    })
                    XCTAssertEqual(turn(az, lens.bearing), 0, accuracy: 0.0001)
                    XCTAssertEqual(lens.angle, t, accuracy: 0.0001)
                    for y in [45.0, 156.0, 241, 411, 630] {
                        let ppm = unit * (1 + (y - center.y) * tan(t) / focal) / (6371008.8 * cos(a.lat * rad))
                        XCTAssertEqual(lens.pointsPerMetre(latitude: a.lat, y: y), ppm, accuracy: 0.0001)
                    }
                }
            }
        }
        XCTAssertNil(GroundLens(center: center, size: size) { _ in self.a })
    }

    func testNativeResources() throws {
        let models = try XCTUnwrap(bundleData("fleet", as: [String: Model].self))
        XCTAssertEqual(models.count, 11)
        let blob = try Data(contentsOf: XCTUnwrap(Bundle.main.url(forResource: "fleet", withExtension: "bin")))
        for model in models.values { XCTAssertLessThanOrEqual((model.first + model.vertices) * 16, blob.count) }
        XCTAssertEqual(City.home(.nl, id: nil).region, "flanders")
        XCTAssertEqual(City.home(.de, id: nil).id, "eupen")
        XCTAssertEqual(Language.nl.text("Favoris"), "Favorieten")
        XCTAssertEqual(Language.de.text("Horaires"), "Fahrplan")
    }
}
