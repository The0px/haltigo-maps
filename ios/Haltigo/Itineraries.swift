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
                if store.page == .planner {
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
                    .buttonStyle(.glass).controlSize(.large)
            }.padding(20)
        }
        .environment(\.timeZone, brusselsTime)
    }
}

struct PlannerPanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        HStack(spacing: 8) {
            VStack(spacing: 6) {
                Row(icon: store.useLocation ? "location.fill" : "circle", title: store.useLocation ? lang.text("Ma position") : store.origin?.name ?? lang.text("Départ")) { store.choose(.departure) }
                    .accessibilityIdentifier("plan.from")
                Divider().padding(.leading, 40)
                Row(icon: "mappin.circle.fill", title: store.destination?.name ?? lang.text("Où vas-tu ?")) { store.choose(.arrival) }
                    .accessibilityIdentifier("plan.to")
            }
            Button(lang.text("Inverser"), systemImage: "arrow.up.arrow.down") { store.swap() }
                .buttonBorderShape(.circle).buttonStyle(.glass).controlSize(.large).labelStyle(.iconOnly)
                .disabled(store.resolvedOrigin == nil || store.destination == nil)
        }.padding(14).background(.secondary.opacity(0.08), in: .rect(cornerRadius: 22))
        if !store.useLocation {
            Button(lang.text("Ma position"), systemImage: "location.fill") { store.fromGPS() }
                .font(.subheadline.bold()).buttonStyle(.glass).controlSize(.large)
        } else if store.position == nil {
            LocationMessage()
        }
        HStack(spacing: 10) {
            ForEach([false, true], id: \.self) { arrival in
                let selected = store.arriveBy == arrival
                Button {
                    store.pickerArrival = arrival
                    store.timePicker = true
                } label: {
                    VStack(alignment: .leading, spacing: 5) {
                        Label(lang.text(arrival ? "Arriver avant" : "Départ"), systemImage: arrival ? "flag" : "clock")
                            .font(.subheadline)
                        if selected && store.scheduled {
                            Text(store.at, format: .dateTime.day().month(.abbreviated).hour().minute())
                        } else { Text(lang.text(!arrival && !store.scheduled ? "Maintenant" : "Choisir l’heure")) }
                    }
                    .font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.75)
                    .padding(14).frame(maxWidth: .infinity, alignment: .leading)
                    .background(selected ? Color.sunflower.opacity(0.22) : .secondary.opacity(0.10), in: .rect(cornerRadius: 18))
                }.buttonStyle(.plain).accessibilityIdentifier(arrival ? "plan.arrive" : "plan.depart")
            }
        }
        Row(icon: "slider.horizontal.3", title: lang.text("Transports"),
            detail: store.filter == Filter() ? lang.text("Tous les réseaux") : filterName(store.filter, lang)) {
            store.show(.filters, .large)
        }
        let ready = store.resolvedOrigin != nil && store.destination != nil && !store.busy
        ActionButton(title: lang.text("Calculer l’itinéraire"), icon: "arrow.turn.up.right", enabled: ready) { store.plan() }
        if let from = store.resolvedOrigin, let to = store.destination, from.coord.distance(to.coord) <= 15000 {
            Button(lang.text("Tout à pied"), systemImage: "figure.walk") { store.previewWalk(from: from, to: to) }
                .font(.headline).buttonStyle(.glass).controlSize(.large).frame(maxWidth: .infinity).disabled(!ready)
        }
    }
}

struct BoardPanel: View {
    @Environment(Dashboard.self) private var store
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
            HStack {
                Text(lang.text("Prochains départs")).font(.headline)
                Spacer()
                Button {
                    store.pickerArrival = false
                    store.timePicker = true
                } label: {
                    if let date = store.boardAt { Text(date, format: .dateTime.day().month().hour().minute()) }
                    else { Label(lang.text("Maintenant"), systemImage: "clock") }
                }.font(.subheadline).buttonStyle(.glass).controlSize(.large)
            }
            if store.storedBoard { Text(lang.text("Horaires prévus uniquement")).font(.footnote).foregroundStyle(.secondary) }
            ForEach(board.departures) { item in
                Button { store.openTrip(item.run, start: item.index) } label: {
                    HStack(spacing: 9) {
                        LineBadge(line: item.line, badge: item.badge)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(item.destination).font(.subheadline.bold()).multilineTextAlignment(.leading).lineLimit(2)
                            TimeInfo(time: item)
                        }
                        Spacer(minLength: 4)
                        Text(clock(item.departure)).monospacedDigit().font(.headline).strikethrough(item.cancelled)
                    }.frame(minHeight: 47).contentShape(.rect)
                }.buttonStyle(.plain)
                    .accessibilityIdentifier("departure." + item.line.operator)
                    .disabled(store.storedBoard || item.cancelled)
            }
            if board.departures.isEmpty && !store.busy {
                Text(lang.text("Aucun départ pour cette sélection.")).foregroundStyle(.secondary)
                Button(lang.text("Réessayer"), systemImage: "arrow.clockwise") { store.refreshBoard(force: true) }
                    .buttonStyle(.glass).controlSize(.large)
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
    var body: some View {
        let lang = store.language
        let platform = time.platform.map { lang.text("Voie {0}", $0) }
        let notice = time.delay > 0 && !time.cancelled
            ? (time.estimated == true ? lang.text("Heure estimée") + " · " : "") + "+\(time.delay) min"
            : lang.text(time.quality)
        Text([platform, notice].compactMap { $0 }.joined(separator: " · "))
            .font(.caption.weight(.medium))
            .foregroundStyle(time.cancelled || time.delay > 0 ? Color.red : time.status == "updated" ? Color.onTime : Color.secondary)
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
                        }.buttonStyle(.glass).controlSize(.large)
                        ForEach(Array(branch.stops.enumerated()), id: \.offset) { _, stop in
                            Row(icon: "circle", title: stop.name) { store.openBoard(stop) }
                        }
                    }
                }
            }
        }
    }
}

struct JourneysPanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        if store.plans.isEmpty {
            Text(lang.text("Aucun trajet pour cette sélection.")).foregroundStyle(.secondary)
            Button(lang.text("Modifier le trajet")) { store.back() }
        }
        ForEach(store.plans) { plan in
            Button { store.openItinerary(plan) } label: {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("\(clock(plan.departure)) → \(clock(plan.arrival))").font(.title3.bold().monospacedDigit())
                        Spacer()
                        Text("\(max(1, (plan.arrival - plan.departure + 59) / 60)) min").font(.headline)
                    }
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 7) { ForEach(plan.legs) { leg in LineBadge(line: leg.line, badge: leg.badge) } }
                    }
                    if plan.walkingSeconds > 0 && plan.walkingMetres > 0 {
                        Label("\(Int(ceil(plan.walkingSeconds / 60))) min · \(Int(plan.walkingMetres)) m", systemImage: "figure.walk")
                            .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                    } else if plan.legs.count == 1 {
                        Label(lang.text("Trajet direct"), systemImage: "arrow.right")
                            .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                    } else {
                        Label(lang.text("Correspondance") + " · " + plan.legs.dropFirst().map(\.from.stop.name).joined(separator: ", "),
                              systemImage: "arrow.triangle.swap")
                            .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                    }
                }.padding(16).background(.secondary.opacity(0.09), in: .rect(cornerRadius: 20))
            }.buttonStyle(.plain).accessibilityIdentifier("journey.choice")
        }
    }
}

struct ItineraryPanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        if let journey = store.itinerary {
            HStack {
                Text("\(clock(journey.leaveAt)) → \(clock(journey.arriveAt))").font(.title2.bold().monospacedDigit())
                Spacer()
                Text("\((journey.arriveAt - journey.leaveAt + 59) / 60) min").font(.headline)
            }
            if store.scheduled && store.arriveBy {
                let late = journey.arriveAt > store.timestamp
                Label(lang.text("Arriver avant") + " " + clock(store.timestamp), systemImage: late ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                    .font(.subheadline.bold()).foregroundStyle(late ? Color.red : Color.onTime)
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
                        HStack { Text(clock(leg.from.departure)); Text(leg.from.stop.name); Spacer(); TimeInfo(time: leg.from) }
                        HStack { Text(clock(leg.to.arrival)); Text(leg.to.stop.name) }
                    }.font(.subheadline.weight(.medium)).multilineTextAlignment(.leading)
                        .padding(16).background(.secondary.opacity(0.09), in: .rect(cornerRadius: 20))
                }.buttonStyle(.plain)
            }
            walkRow(journey, journey.legs.count)
        }
    }

    @ViewBuilder private func walkRow(_ journey: Journey, _ index: Int) -> some View {
        if let link = journey.link(index, origin: store.resolvedOrigin, destination: store.destination) {
            let seconds = journey.paths[index]?.duration ?? Int(link.next?.walk ?? journey.walk)
            Row(icon: "figure.walk", title: store.language.text("À pied") + " · \((seconds + 59) / 60) min", detail: link.to.name) {
                store.previewWalk(from: link.from, to: link.to, then: link.next)
            }
            .disabled(store.busy)
        }
    }
}
struct VehiclePanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        @Bindable var store = store
        let lang = store.language
        if let item = store.trip {
            let display = item.display
            let active = display?.position(at: Double(store.now)) != nil
            let index = display?.index ?? -1
            HStack(spacing: 10) {
                LineBadge(line: item.line, badge: item.badge)
                VStack(alignment: .leading, spacing: 4) {
                    Text(lang.text(display?.quality(at: store.now) ?? "D’après les horaires")).font(.subheadline.bold())
                    if item.calls.indices.contains(index), let detail = display?.stopDescription(at: store.now) {
                        Text(lang.text(detail) + " · " + item.calls[index].stop.label(lang))
                            .font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                    }
                }
            }
            HStack {
                Chip(text: lang.text("Tout le trajet"), symbol: "map") { store.move(.fit(item.path)); store.level = .small }
                if active {
                    Chip(text: lang.text(store.focus == .driver ? "Suivre" : "Vue du conducteur"),
                         symbol: store.focus == .driver ? "scope" : "steeringwheel", prominent: true) {
                        store.followVehicle(driver: store.focus != .driver)
                    }
                }
            }
            if display?.done != true {
                VStack(spacing: 0) {
                    stationPicker(lang.text("Départ"), calls: item.calls, selection: $store.tripStart) {
                        $0 < store.tripEnd && item.calls[$0].board
                    }
                    stationPicker(lang.text("Descendre à"), calls: item.calls, selection: $store.tripEnd) {
                        $0 > store.tripStart && item.calls[$0].alight
                    }
                }
                if store.canBoard {
                    ActionButton(title: lang.text("Je suis à bord"), icon: "person.crop.circle.badge.checkmark") { store.boardRide() }
                }
            }
            if item.schematic { Label(lang.text("Tracé indicatif"), systemImage: "info.circle").font(.footnote).foregroundStyle(.secondary) }
            Warnings(alerts: item.alerts)
            ForEach(item.calls.indices, id: \.self) { i in
                let call = item.calls[i]
                Button { store.openBoard(call.stop) } label: {
                    HStack(spacing: 10) {
                        Text(clock(i == item.calls.count - 1 ? call.arrival : call.departure))
                            .font(.subheadline.weight(.semibold).monospacedDigit())
                        Image(systemName: i == index ? "circle.inset.filled" : "circle")
                            .foregroundStyle(Color(uiColor: UIColor(transit: item.line.color)))
                        VStack(alignment: .leading, spacing: 4) {
                            Text(call.stop.name).font(.subheadline.weight(.semibold)).strikethrough(call.cancelled)
                            TimeInfo(time: call)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
                    }.opacity(i < index ? 0.6 : 1).frame(minHeight: 44).contentShape(.rect)
                }.buttonStyle(.plain)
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
            HStack(spacing: 14) {
                LineBadge(line: item.line, badge: item.badge)
                VStack(alignment: .leading, spacing: 4) {
                    Text(lang.text(progress.stopped && progress.confirmed ? "À l’arrêt" : "Prochain arrêt")).font(.caption.weight(.medium)).foregroundStyle(.secondary)
                    Text(item.calls[progress.index].stop.name).font(.title3.bold())
                }
                Spacer()
                Text(clock(item.calls[ride.to].arrival)).font(.headline.monospacedDigit())
            }
            ProgressView(value: ride.fraction(progress.offset))
            if store.trackedPosition != nil {
                Chip(text: lang.text(store.focus == .driver ? "Suivre" : "Vue du conducteur"),
                     symbol: store.focus == .driver ? "scope" : "steeringwheel", prominent: true) {
                    store.followVehicle(driver: store.focus != .driver)
                }
            }
            Text(lang.text(progress.source.description) + " · " + lang.text("Descendre à {0}", item.calls[ride.to].stop.name)).font(.subheadline)
            if let notice = store.notice { Text(notice).font(.headline) }
            ActionButton(title: lang.text("Je descends"), icon: "figure.walk") { store.finishLeg() }
            SharingPreference()
            Warnings(alerts: item.alerts)
            Button(lang.text("Arrêter le suivi"), systemImage: "stop.circle", role: .destructive) { store.stopGuidance() }
                .buttonStyle(.glass).controlSize(.large)
        }
    }
}

struct SharingPreference: View {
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
                    }.buttonStyle(.glass)
                } else if riding {
                    ProgressView(lang.text("Suivi partagé")).controlSize(.small).font(.footnote)
                } else {
                    Text(lang.text("Si tu refuses le Bluetooth, le partage passe uniquement par Internet."))
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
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
            Label("\(Int(ceil(Double(walk.walk.duration) * remaining / 60))) min · \(Int(walk.walk.distance * remaining)) m", systemImage: "figure.walk")
                .font(.headline)
            if let notice = store.notice { Text(notice).font(.headline) }
            else if store.walkStarted && !walk.fresh {
                if store.locationStatus == .ready { Text(lang.text("Recherche du signal GPS…")).font(.headline) }
                else { LocationMessage() }
            }
            else if cues.indices.contains(walk.cue) {
                Text(cues[walk.cue].labels?[lang.rawValue] ?? cues[walk.cue].text).font(.headline)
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
                    }.buttonStyle(.glass).controlSize(.large)
                }
                ActionButton(title: lang.text(store.walkNext == nil ? "Terminer" : "Voir ma correspondance"), icon: "checkmark") { store.endWalk() }
            } else {
                ActionButton(title: lang.text("Démarrer la marche"), icon: "location.fill") { store.startWalk() }
            }
            ForEach(Array(cues.enumerated()), id: \.offset) { i, cue in
                Row(icon: i == walk.cue ? "location.fill" : "arrow.turn.up.right",
                    title: cue.labels?[lang.rawValue] ?? cue.text, detail: "\(Int(cue.at)) m") {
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
