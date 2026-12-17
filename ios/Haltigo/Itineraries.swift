import SwiftUI

struct TimePanel: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var date: Date
    @State private var arrive: Bool
    init(date: Date, arrive: Bool) {
        _date = State(initialValue: max(.now, date))
        _arrive = State(initialValue: arrive)
    }
    private func apply(_ value: Date?) {
        if store.page == .board {
            store.boardAt = value
            store.refreshBoard(force: true)
        } else {
            store.scheduled = value != nil
            store.arriveBy = value != nil && arrive
            store.at = value ?? .now
        }
        dismiss()
    }
    var body: some View {
        let lang = store.language
        let range = Date.now.addingTimeInterval(-60)...Date.now.addingTimeInterval(365 * 86400)
        ScrollView {
            VStack(spacing: 16) {
                if store.page != .board {
                    Picker(lang.text("Horaires"), selection: $arrive) {
                        Text(lang.text("Départ")).tag(false)
                        Text(lang.text("Arriver avant")).tag(true)
                    }.pickerStyle(.segmented)
                }
                DatePicker(lang.text("Choisir l’heure"), selection: $date, in: range,
                           displayedComponents: [.date, .hourAndMinute]).labelsHidden().datePickerStyle(.wheel)
                ActionButton(title: lang.text("Appliquer"), icon: "checkmark") {
                    let minute = Date(timeIntervalSince1970: floor(date.timeIntervalSince1970 / 60) * 60)
                    apply(minute)
                }
                Button(lang.text("Maintenant"), systemImage: "clock") { apply(nil) }
                    .panelButton()
            }.padding(20)
        }
        .environment(\.timeZone, brusselsTime)
    }
}

struct BoardPanel: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type

    private var departuresTitle: some View {
        Text(store.language.text("Prochains départs")).font(.headline)
    }

    private var boardTime: some View {
        Button {
            store.pickerArrival = false
            store.timePicker = true
        } label: {
            if let date = store.boardAt { Text(date, format: .dateTime.day().month().hour().minute()) }
            else { Label(store.language.text("Maintenant"), systemImage: "clock") }
        }
        .font(.subheadline).panelButton()
    }

    var body: some View {
        let lang = store.language
        if let board = store.board {
            HStack {
                Chip(text: lang.text("D’ici"), symbol: "circle") {
                    store.origin = board.stop.point
                    store.useLocation = false
                    store.show(.planner, .large)
                }
                Chip(text: lang.text("Vers ici"), symbol: "mappin") {
                    store.destination = board.stop.point
                    if store.origin == nil && store.position != nil { store.useLocation = true }
                    store.show(.planner, .large)
                }
            }
            ViewThatFits(in: .horizontal) {
                HStack { departuresTitle.fixedSize(); Spacer(minLength: 0); boardTime.fixedSize() }
                if store.boardAt == nil {
                    HStack { departuresTitle.fixedSize(); Spacer(minLength: 0); boardTime.labelStyle(.iconOnly).fixedSize() }
                }
                VStack(alignment: .leading, spacing: 6) { departuresTitle; boardTime }
            }
            if store.storedBoard { Text(lang.text("Horaires prévus uniquement")).font(.footnote).foregroundStyle(.secondary) }
            let departures = board.departures.filter {
                $0.road == nil || $0.projected($0.departure, at: store.now) != nil
            }
            ForEach(departures) { item in
                Button { store.openTrip(item.run, start: item.index) } label: {
                    let badge = LineBadge(line: item.line, badge: item.badge)
                    let time = Text(item.displayTime(item.departure, at: store.now)).monospacedDigit().font(.headline)
                        .strikethrough(item.cancelled).fixedSize()
                    let info = VStack(alignment: .leading, spacing: 4) {
                        Text(item.destination).font(.subheadline.bold()).multilineTextAlignment(.leading).lineLimit(2)
                        TimeInfo(time: item)
                    }
                    Group {
                        if type <= .xLarge {
                            HStack(spacing: 8) { badge.layoutPriority(1); info; Spacer(minLength: 0); time }
                        } else {
                            VStack(alignment: .leading, spacing: 6) {
                                HStack { badge; Spacer(minLength: 0); time }
                                info
                            }
                        }
                    }.frame(minHeight: 47).contentShape(.rect)
                }.buttonStyle(.plain)
                    .accessibilityIdentifier("departure." + item.line.operator)
                    .disabled(store.storedBoard || item.cancelled)
            }
            if departures.isEmpty && !store.busy {
                Text(lang.text("Aucun départ pour cette sélection.")).foregroundStyle(.secondary)
                Button(lang.text("Réessayer"), systemImage: "arrow.clockwise") { store.refreshBoard(force: true) }
                    .panelButton()
            }
            Warnings(alerts: board.alerts)
            if !board.nearby.isEmpty {
                Text(lang.text("Autres arrêts")).font(.headline)
                StopList(stops: board.nearby)
            }
        }
    }
}

struct TimeInfo<T: Timed>: View {
    @Environment(Dashboard.self) private var store
    let time: T
    var departing = true
    var body: some View {
        let lang = store.language
        let platform = time.platform.map { lang.text("Voie {0}", $0) }
        let outlook = time.traffic(at: store.now, departing: departing)
        let delay = time.minutesLate(departing: departing)
        let notice = delay > 0 && !time.cancelled
            ? (time.estimated == true ? lang.text("Heure estimée") + " · " : "") + "+\(delay) min"
            : lang.text(time.quality)
        Text([platform, outlook?.label(lang) ?? notice].compactMap { $0 }.joined(separator: " · "))
            .font(.caption.weight(.medium))
            .foregroundStyle(time.cancelled || delay > 0 || outlook != nil ? Color.red : time.status == "updated" ? Color.onTime : Color.secondary)
    }
}

struct LinePanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        if let item = store.line {
            Row(icon: "slider.horizontal.3", title: store.language.text("Choisir cette ligne"), detail: item.line.title) {
                store.filter.selectLine(item.line)
                store.filterChanged()
                store.home()
            }
            Warnings(alerts: item.alerts)
            ForEach(item.variants) { branch in
                DisclosureGroup(branch.destination) {
                    VStack(alignment: .leading) {
                        Button(store.language.text("Voir le trajet")) {
                            store.openTrip(RunID(ref: branch.ref, day: branch.day, agency: item.line.operator))
                        }.panelButton()
                        ForEach(Array(branch.stops.enumerated()), id: \.offset) { _, stop in
                            Row(icon: "circle", title: stop.name) { store.openBoard(stop) }
                        }
                    }
                }
            }
        }
    }
}

private struct JourneyTimes: View {
    @Environment(Dashboard.self) private var store
    let journey: Journey
    var opens = false

    var body: some View {
        let start = journey.leaveAt, end = journey.arriveAt
        let date = store.language.rideDay(start, relativeTo: store.now)
        let until = store.language.rideDay(end, relativeTo: store.now)
        VStack(alignment: .leading, spacing: 5) {
            Text(date == until ? date : date + " → " + until)
                .font(.subheadline.weight(.semibold)).foregroundStyle(.blue)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { time(start, end).fixedSize(); Spacer(minLength: 0); duration(start, end).fixedSize() }
                VStack(alignment: .leading, spacing: 6) { time(start, end); duration(start, end) }
            }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }

    private func time(_ start: Seconds, _ end: Seconds) -> some View {
        Text("\(clock(start)) → \(clock(end))").font(.title3.bold().monospacedDigit())
    }

    private func duration(_ start: Seconds, _ end: Seconds) -> some View {
        HStack(spacing: 6) {
            Text(store.language.journeyDuration(end - start))
                .font(.subheadline.bold()).padding(.horizontal, 12).padding(.vertical, 7)
                .background(Color.sunflower.opacity(0.24), in: .capsule)
            if opens { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.secondary) }
        }
    }
}

struct JourneysPanel: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type

    private func legSummary(_ leg: Leg) -> some View {
        let fit = type.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 10))
        return fit {
            LineBadge(line: leg.line, badge: leg.badge)
            Text(leg.destination).font(.subheadline.weight(.semibold))
                .multilineTextAlignment(.leading).lineLimit(type.isAccessibilitySize ? nil : 2)
        }
    }

    var body: some View {
        let lang = store.language
        if store.plans.isEmpty {
            Text(lang.text("Aucun trajet pour cette sélection.")).foregroundStyle(.secondary)
            Button(lang.text("Modifier le trajet")) { store.back() }
        }
        ForEach(store.plans) { plan in
            Button { store.openItinerary(plan) } label: {
                VStack(alignment: .leading, spacing: 10) {
                    JourneyTimes(journey: plan, opens: true)
                    if plan.legs.count == 1, let leg = plan.legs.first {
                        legSummary(leg)
                    } else {
                        ViewThatFits(in: .horizontal) {
                            HStack(spacing: 7) {
                                ForEach(plan.legs) { leg in LineBadge(line: leg.line, badge: leg.badge) }
                            }.fixedSize()
                            VStack(alignment: .leading, spacing: 7) {
                                ForEach(plan.legs) { leg in legSummary(leg) }
                            }
                        }
                    }
                    if plan.walkingSeconds > 0 && plan.walkingMetres > 0 {
                        Label("\(Int(ceil(plan.walkingSeconds / 60))) min · \(lang.walkDistance(plan.walkingMetres))", systemImage: "figure.walk")
                            .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                    } else if plan.legs.count == 1 {
                        Label(lang.text("Trajet direct"), systemImage: "arrow.right")
                            .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                    } else {
                        Label(lang.text("Correspondance") + " · " + plan.legs.dropFirst().map(\.from.stop.name).joined(separator: ", "),
                              systemImage: "arrow.triangle.swap")
                            .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                    }
                }.padding(16).background(Color.panelTile, in: .rect(cornerRadius: 20))
            }.buttonStyle(.plain).accessibilityIdentifier("journey.choice")
        }
    }
}

private struct RideStops: View {
    let leg: Leg

    var body: some View {
        let color = Color(uiColor: UIColor(transit: leg.line.color))
        VStack(alignment: .leading, spacing: 0) {
            CallRow(call: leg.from, color: color, first: true, last: false)
            CallRow(call: leg.to, color: color, first: false, last: true)
        }
    }
}

private struct CallRow: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type
    let call: Visit
    let color: Color
    let first, last: Bool
    var current = false
    var past = false
    var opens = false

    var body: some View {
        let radius: CGFloat = opens ? 11 : 6.5
        let track = past ? Color.secondary.opacity(0.45) : color
        let layout = type.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 10))
        HStack(spacing: 9) {
            ZStack {
                if current { Circle().fill(Color.sunflower) }
                Circle().fill(current ? Color.sunflower : Color(uiColor: .systemBackground))
                    .overlay(Circle().strokeBorder(current ? Color.nightInk : track, lineWidth: 3))
                    .frame(width: 13, height: 13)
            }.frame(width: 2 * radius, height: 2 * radius)
            layout {
                VStack(alignment: .leading, spacing: 3) {
                    Text(call.stop.label(store.language)).font(.subheadline.weight(past ? .medium : .semibold))
                        .strikethrough(call.cancelled)
                    if call.platform != nil || call.minutesLate(departing: !last) > 0 || call.estimated == true || call.cancelled || call.status == "updated" ||
                        current || call.traffic(at: store.now, departing: !last) != nil {
                        TimeInfo(time: call, departing: !last)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(call.displayTime(last ? call.arrival : call.departure, at: store.now))
                    .monospacedDigit().font(.subheadline.bold()).fixedSize()
            }.foregroundStyle(current ? Color.accentColor : past ? .secondary : .primary)
            if opens { Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary) }
        }
        .multilineTextAlignment(.leading)
        .frame(minHeight: opens ? 44 : 0)
        .padding(.vertical, 7)
        .background(alignment: .leading) {
            GeometryReader { geo in
                let h = geo.size.height / 2
                if !first {
                    Rectangle().fill(current ? Color.secondary.opacity(0.45) : track)
                        .frame(width: 3, height: h).offset(x: radius - 1.5)
                }
                if !last {
                    Rectangle().fill(track).frame(width: 3, height: h).offset(x: radius - 1.5, y: h)
                }
            }.allowsHitTesting(false)
        }.contentShape(.rect)
    }
}

private struct TripTimeline: View {
    @Environment(Dashboard.self) private var store
    @State private var first: Int
    let trip: Trip

    init(trip: Trip) {
        self.trip = trip
        let index = trip.display?.index ?? 0
        let start = trip.display?.done == true || !trip.calls.indices.contains(index) ? 0 : max(0, index - 1)
        _first = State(initialValue: start)
    }

    var body: some View {
        let index = trip.display?.index ?? -1
        let color = Color(uiColor: UIColor(transit: trip.line.color))
        let start = first < trip.calls.count ? first : 0
        LazyVStack(alignment: .leading, spacing: 0) {
            if start > 0 {
                Button(store.language.text("Arrêts précédents"), systemImage: "chevron.up") { first = 0 }
                    .panelButton().frame(maxWidth: .infinity).padding(.bottom, 8)
            }
            ForEach(start..<trip.calls.count, id: \.self) { i in
                let call = trip.calls[i]
                Button { store.openBoard(call.stop) } label: {
                    CallRow(call: call, color: color, first: i == start, last: i == trip.calls.count - 1,
                            current: i == index, past: i < index, opens: true)
                }.buttonStyle(.plain)
            }
        }
    }
}

struct ItineraryPanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        if let journey = store.itinerary {
            JourneyTimes(journey: journey)
            if store.scheduled && store.arriveBy {
                let late = journey.arriveAt > store.timestamp
                let margin = lang.arrivalMargin(store.timestamp - journey.arriveAt)
                Label(lang.text("Arriver avant") + " " + clock(store.timestamp) + " · " + margin, systemImage: late ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                    .font(.subheadline.weight(.semibold)).foregroundStyle(late ? Color.red : Color.onTime)
                    .padding(14).frame(maxWidth: .infinity, alignment: .leading)
                    .background((late ? Color.red : Color.onTime).opacity(0.10), in: .rect(cornerRadius: 18))
            }
            ActionButton(title: lang.text(store.itineraryIndex > 0 ? "Continuer" : "Démarrer"), icon: "location.fill", enabled: !store.busy) { store.goToNextLeg() }
            if journey.paths.values.contains(where: { $0.source == "google" }) { WalkingWarning() }
            Warnings(alerts: journey.alerts ?? [])
            ForEach(Array(journey.legs.enumerated().dropFirst(store.itineraryIndex)), id: \.offset) { i, leg in
                if journey.transferAtRisk(i, margin: store.preferences.margin) {
                    Label(lang.text("Correspondance incertaine. Vérifie ton trajet."), systemImage: "exclamationmark.triangle")
                        .font(.subheadline).foregroundStyle(.orange)
                }
                walkRow(journey, i)
                Button { store.openTrip(leg.run, leg: leg) } label: {
                    VStack(alignment: .leading, spacing: 12) {
                        HStack { LineBadge(line: leg.line, badge: leg.badge); Text(leg.destination).font(.subheadline.bold()); Spacer(); Image(systemName: "chevron.right") }
                        RideStops(leg: leg)
                    }.font(.subheadline.weight(.medium)).multilineTextAlignment(.leading)
                        .padding(16).background(Color.panelTile, in: .rect(cornerRadius: 20))
                }.buttonStyle(.plain)
            }
            walkRow(journey, journey.legs.count)
            Button {
                store.move(.fit(journey.overview))
                store.level = .small
            } label: {
                Label(lang.text("Tout le trajet"), systemImage: "map").frame(maxWidth: .infinity, minHeight: 28)
            }.panelButton()
        }
    }

    @ViewBuilder private func walkRow(_ journey: Journey, _ index: Int) -> some View {
        if let link = journey.link(index, origin: store.resolvedOrigin, destination: store.destination) {
            let seconds = journey.paths[index]?.duration ?? Int(link.next?.walk ?? journey.walk)
            let length = journey.paths[index]?.distance ?? link.next?.metres ?? journey.metres
            let label = store.language.text("À pied") + " · \((seconds + 59) / 60) min · " + store.language.walkDistance(length)
            Row(icon: "figure.walk", title: label, detail: link.from.name + " → " + link.to.name) {
                store.previewWalk(link)
            }
            .accessibilityIdentifier("walk.link.\(index)")
            .disabled(store.busy)
        }
    }
}
private struct NextPassage: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type
    let trip: Trip

    var body: some View {
        let lang = store.language
        let now = store.now
        let display = trip.display
        let motion = display?.motion
        let measured = display?.observed == true && motion?.fresh(at: Double(now)) == true && display?.current(at: now) == true
        let live = measured && motion?.estimated(at: now) == false
        let layout = type.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 8))
        VStack(alignment: .leading, spacing: 6) {
            layout {
                HStack(spacing: 7) {
                    Circle().fill(live ? Color.mint : Color.sunflower).frame(width: 9, height: 9)
                    Text(lang.text(display?.quality(at: now) ?? "D’après les horaires")).font(.subheadline.bold())
                }.frame(maxWidth: .infinity, alignment: .leading)
                if measured, let motion {
                    Text(lang.text("Signal il y a {0} s", String(max(0, now - motion.time))))
                        .font(.caption.monospacedDigit()).foregroundStyle(.white.opacity(0.82))
                }
            }
            if let index = display?.index, trip.calls.indices.contains(index),
               let place = display?.stopDescription(at: now), let sign = trip.stopSign(at: now) {
                let call = trip.calls[index]
                let hint = call.traffic(at: now, departing: sign.departing)
                Text(lang.text(place)).font(.caption.weight(.medium)).foregroundStyle(.white.opacity(0.83))
                layout {
                    Text(sign.stop.label(lang)).font(.headline)
                        .lineLimit(type.isAccessibilitySize ? nil : 2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if let time = sign.displayedTime {
                        Text(time)
                            .font(.title2.bold().monospacedDigit()).foregroundStyle(Color.sunflower)
                            .contentTransition(.numericText()).fixedSize()
                    }
                }
                if let notice = notice(call, sign: sign, hint: hint, lang: lang) {
                    Text(notice).font(.footnote.weight(.semibold)).foregroundStyle(Color.sunflower)
                }
            } else if display?.done == true {
                Text(trip.destination).font(.headline)
            } else {
                Text(lang.text("Retrouve les horaires ci-dessous. Le suivi reprendra au prochain signal."))
                    .font(.subheadline).foregroundStyle(.white.opacity(0.9))
            }
        }
        .foregroundStyle(.white).padding(.horizontal, 17).padding(.vertical, 14)
        .frame(maxWidth: .infinity, minHeight: 104, alignment: .leading)
        .background(Color.nightInk, in: .rect(cornerRadius: 24))
        .accessibilityElement(children: .combine)
    }

    private func notice(_ call: Visit, sign: StopSign, hint: RoadEstimate?, lang: Language) -> String? {
        if call.cancelled { return lang.text(call.quality) }
        if sign.displayedTime == nil { return lang.text("Horaire à confirmer") }
        if let hint { return hint.label(lang) }
        let delay = call.minutesLate(departing: sign.departing)
        if call.estimated == true && delay > 0 { return lang.text("Retard estimé · +{0} min", String(delay)) }
        return delay > 0 ? lang.text("Retard de {0} min", String(delay)) : nil
    }
}

private struct TripActions: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type
    let trip: Trip
    let sidebar: Bool
    let compact: Bool

    var body: some View {
        @Bindable var store = store
        let lang = store.language
        let locked = store.focus == .vehicle
        let available = trip.display?.motion?.fresh(at: Double(store.now)) == true
        let showDetails = compact && (locked || !available)
        let layout = type >= .xxLarge ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
        GlassEffectContainer(spacing: 7) {
            VStack(spacing: 9) {
                layout {
                    Button {
                        store.move(.fit(trip.path))
                        store.level = .small
                    } label: {
                        Text(lang.text("Tout le trajet")).frame(maxWidth: .infinity, minHeight: 32)
                    }.buttonStyle(.bordered).accessibilityIdentifier("vehicle.overview")
                    if showDetails || (trip.display?.done != true && !(sidebar && locked)) {
                        Button {
                            if showDetails { store.level = .middle } else { store.followVehicle() }
                        } label: {
                            Label(lang.text(showDetails ? "Détails" : locked ? "Plein écran" : "Suivre"),
                                  systemImage: showDetails ? "chevron.up" : locked ? "arrow.up.left.and.arrow.down.right" : "scope")
                                .frame(maxWidth: .infinity, minHeight: 32).foregroundStyle(Color.nightInk)
                        }
                        .buttonStyle(.borderedProminent).tint(.sunflower)
                        .disabled(!available && !showDetails).accessibilityIdentifier("vehicle.follow")
                    }
                }
                .controlSize(.regular)
                .font(.subheadline.bold()).multilineTextAlignment(.center)
                if !compact {
                    layout {
                        Button { store.openLine(trip.line) } label: {
                            Label(lang.text("Ligne") + " " + trip.line.name, systemImage: trip.line.mode.symbol)
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }
                        if trip.line.mode == .bus {
                            Toggle(isOn: $store.roadTraffic) {
                                Label(lang.text("Trafic"), systemImage: store.roadTraffic ? "checkmark" : "square.3.layers.3d")
                                    .frame(minHeight: 33)
                                    .foregroundStyle(store.roadTraffic ? Color.nightInk : .primary)
                            }
                            .toggleStyle(.button).buttonStyle(.bordered)
                            .tint(store.roadTraffic ? .sunflower : nil)
                            .accessibilityLabel(lang.text("Trafic routier")).accessibilityIdentifier("vehicle.traffic")
                            .disabled(store.underground)
                        }
                    }.font(.subheadline.weight(.semibold))
                }
            }
        }
    }
}

struct BoardVehicle: View {
    @Environment(Dashboard.self) private var store

    var body: some View {
        ActionButton(title: store.language.text("Je suis à bord"), icon: "person.crop.circle.badge.checkmark") {
            store.boardRide()
        }.accessibilityIdentifier("vehicle.board")
    }
}

struct VehiclePanel: View {
    let sidebar: Bool
    let pinned: Bool
    @Environment(Dashboard.self) private var store
    var body: some View {
        @Bindable var store = store
        let lang = store.language
        if let item = store.trip {
            let display = item.display
            let compact = !sidebar && store.level == .small
            NextPassage(trip: item)
            TripActions(trip: item, sidebar: sidebar, compact: compact)
            if !compact {
                if display?.done != true {
                    VStack(spacing: 0) {
                        stationPicker(lang.text("Départ"), calls: item.calls, selection: $store.tripStart) {
                            $0 < store.tripEnd && item.calls[$0].board
                        }
                        stationPicker(lang.text("Descendre à"), calls: item.calls, selection: $store.tripEnd) {
                            $0 > store.tripStart && item.calls[$0].alight
                        }
                    }
                    if !pinned && store.canBoard { BoardVehicle() }
                }
                if item.schematic { Label(lang.text("Tracé indicatif"), systemImage: "info.circle").font(.footnote).foregroundStyle(.secondary) }
                Warnings(alerts: item.alerts)
                TripTimeline(trip: item).id(item.run)
            }
        }
    }

    private func stationPicker(_ title: String, calls: [Visit], selection: Binding<Int>,
                               include: @escaping (Int) -> Bool) -> some View {
        HStack(spacing: 6) {
            Text(title).font(.subheadline).foregroundStyle(.secondary)
            Spacer(minLength: 4)
            Picker(title, selection: selection) {
                ForEach(calls.indices, id: \.self) { i in
                    let allowed = include(i) && !calls[i].cancelled
                    if allowed || selection.wrappedValue == i {
                        Text(calls[i].stop.label(store.language)).tag(i).disabled(!allowed)
                    }
                }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .accessibilityLabel(title)
            .frame(minHeight: 44)
        }
    }
}

struct RidePanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        if let ride = store.ride, let item = store.trip, let progress = store.progress {
            let exit = item.calls[ride.to]
            let remaining = ride.stopsRemaining(progress, on: item)
            // The banner gives the next stop and its time. This row labels
            // the destination explicitly, including on the smallest sheet.
            HStack(spacing: 12) {
                LineBadge(line: item.line, badge: item.badge)
                VStack(alignment: .leading, spacing: 2) {
                    Text(lang.text("Descendre à")).font(.caption.weight(.medium)).foregroundStyle(.secondary)
                    Text(exit.stop.onBoardName(lang)).font(.title3.bold())
                }
                Spacer(minLength: 0)
                if exit.projected(exit.arrival, at: store.now) != nil {
                    Text(exit.displayTime(exit.arrival, at: store.now)).font(.headline.monospacedDigit()).fixedSize()
                }
            }.accessibilityElement(children: .combine)
            ProgressView(value: ride.fraction(progress.offset)).tint(.sunflower)
            if store.trackedPosition != nil && store.focus != .vehicle {
                Chip(text: lang.text("Suivre"), symbol: "location.fill", prominent: true) { store.followVehicle() }
            }
            let count = remaining.flatMap { value in
                value > 0 ? lang.text(value == 1 ? "{0} arrêt restant" : "{0} arrêts restants", String(value)) : nil
            }
            Text([lang.text(progress.source.description), count].compactMap { $0 }.joined(separator: " · "))
                .font(.subheadline).foregroundStyle(.secondary)
            if let notice = store.notice { Text(notice).font(.headline) }
            ActionButton(title: lang.text("Je descends"), icon: "figure.walk") { store.finishLeg() }
            SharingPreference()
            Warnings(alerts: item.alerts)
            Button(lang.text("Arrêter le suivi"), systemImage: "stop.circle", role: .destructive) { store.stopGuidance() }
                .panelButton()
        }
    }
}

struct SharingPreference: View {
    private func receiptTime(_ at: Int) -> String {
        clock(at) + String(format: ":%02d", at % 60)
    }
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        let riding = store.ride != nil
        let title = lang.text("Aide entre voyageurs")
        let detail = lang.text(riding ? "Partager pour ce trajet" : "Participer au prochain trajet")
        let enabled = Binding(
            get: { riding ? store.sharing != nil : store.shareNextRide },
            set: { enable in
                if riding {
                    if enable != (store.sharing != nil) { store.toggleSharing() }
                } else { store.shareNextRide = enable }
            }
        )
        VStack(alignment: .leading, spacing: 6) {
            PreferenceToggle(title: title, detail: detail, icon: "person.2.wave.2", tint: .blue,
                             identifier: "assistance.enable", enabled: enabled)
                .padding(.horizontal, -12)
            Text(lang.text("Ta progression entre les arrêts aide les voyageurs du même véhicule. Haltigo la partage par Internet et Bluetooth, sans nom ni coordonnées GPS. Le partage s’arrête à la descente."))
                .font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if enabled.wrappedValue {
                if riding, let relay = store.relay, relay.active {
                    Label(lang.text("Relais Bluetooth actif"), systemImage: "antenna.radiowaves.left.and.right")
                        .font(.subheadline.bold()).foregroundStyle(.tint)
                    Text(relay.nearby == 1 ? lang.text("1 voyageur à proximité") :
                            lang.text("{0} voyageurs à proximité", String(relay.nearby)))
                        .font(.subheadline.monospacedDigit())
                    if let at = relay.receipt.received {
                        Label(lang.text("Message Bluetooth reçu à {0}", receiptTime(at)), systemImage: "checkmark.circle.fill")
                            .font(.subheadline.monospacedDigit()).foregroundStyle(.green)
                        if let background = relay.receipt.background {
                            Text(lang.text("Reçu en arrière-plan à {0}", receiptTime(background)))
                                .font(.footnote.monospacedDigit())
                        }
                    } else {
                        Text(lang.text("En attente d’un message de ce trajet…")).font(.footnote).foregroundStyle(.secondary)
                    }
                    Text(lang.text("Seuls les voyageurs qui participent avec Haltigo sont comptés."))
                        .font(.footnote).foregroundStyle(.secondary)
                } else if store.shareError {
                    Text(lang.text(store.relay == nil ? "Connexion nécessaire pour démarrer le relais." :
                                    "Partage en attente de connexion")).font(.footnote)
                } else if riding && store.relay != nil {
                    Label(lang.text("Partage par Internet uniquement"), systemImage: "network")
                        .font(.footnote.weight(.medium))
                    Button(lang.text("Ouvrir les réglages"), systemImage: "gearshape") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                    }.buttonStyle(.bordered)
                } else if riding {
                    ProgressView(lang.text("Suivi partagé")).controlSize(.small).font(.footnote)
                } else {
                    Text(lang.text("Si tu refuses le Bluetooth, le partage passe uniquement par Internet."))
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            DisclosureGroup(lang.text("Tester avec deux téléphones")) {
                VStack(alignment: .leading, spacing: 9) {
                    Text("1. " + lang.text("Sur les deux téléphones, active l’aide et autorise le Bluetooth. Avec Internet, choisis le même départ et touche « Je suis à bord »."))
                    Text("2. " + lang.text("Dans le suivi, attends « Message Bluetooth reçu » sur chaque téléphone. Coupe le Wi-Fi et les données mobiles des deux. Garde le Bluetooth activé."))
                    Text("3. " + lang.text("Note l’heure et verrouille les deux écrans une minute. Au retour, regarde sur chacun si un message a été reçu pendant cette minute."))
                    Text(lang.text("L’heure reste visible cinq minutes, tant que le partage est actif. Elle confirme l’échange, même sans signal GPS.")).foregroundStyle(.secondary)
                }.font(.footnote).fixedSize(horizontal: false, vertical: true).padding(.vertical, 8)
            }.font(.subheadline.weight(.semibold))
        }
        .padding(14)
        .background(Color.accentColor.opacity(0.08), in: .rect(cornerRadius: 22))
    }
}

struct WalkPanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        if let walk = store.walking {
            let cues = walk.walk.cues
            let remaining = 1 - min(1, walk.offset / max(1, walk.course.length))
            Label("\(Int(ceil(Double(walk.walk.duration) * remaining / 60))) min · \(lang.walkDistance(walk.walk.distance * remaining))", systemImage: "figure.walk")
                .font(.headline)
            if let notice = store.notice { Text(notice).font(.headline) }
            else if store.walkStarted && !walk.fresh {
                if store.locationStatus == .ready { Text(lang.text("Recherche du signal GPS…")).font(.headline) }
                else { LocationMessage() }
            }
            else if !store.walkStarted, let target = store.walkTarget {
                Label(target.name, systemImage: "mappin.circle.fill")
                    .font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
            }
            if walk.walk.source == "google" {
                WalkingWarning()
            }
            if store.walkStarted {
                HStack {
                    Chip(text: lang.text("Boussole"), symbol: "location.north.fill", selected: store.compass) {
                        store.compass.toggle()
                        store.focus = .pedestrian
                    }
                    Chip(text: lang.text("Tout le trajet"), symbol: "map") { store.move(.fit(walk.walk.path)) }
                }
                if walk.offRoute, let point = store.position, let target = store.walkTarget {
                    Button(lang.text("Recalculer"), systemImage: "arrow.triangle.2.circlepath") {
                        store.stopGuidance()
                        store.previewWalk(from: Place(name: lang.text("Ma position"), coord: point), to: target, then: store.walkNext)
                    }.panelButton()
                }
                ActionButton(title: lang.text(store.walkNext == nil ? "Terminer" : "Voir ma correspondance"), icon: "checkmark") { store.endWalk() }
            } else {
                ActionButton(title: lang.text("Démarrer la marche"), icon: "location.fill") { store.startWalk() }
            }
            ForEach(Array(cues.enumerated()), id: \.offset) { i, cue in
                Row(icon: cue.symbol,
                    title: cue.labels?[lang.rawValue] ?? cue.text, detail: i == 0 ? lang.text("Départ") : lang.walkDistance(cue.at)) {
                    store.move(.point(walk.course.point(cue.at), 19))
                    store.level = .small
                }
            }
        }
    }
}


private struct WalkingWarning: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        Label(store.language.text("Itinéraire à pied en version bêta. Certains trottoirs et chemins peuvent manquer."),
              systemImage: "exclamationmark.triangle")
            .font(.caption).foregroundStyle(.secondary)
    }
}
