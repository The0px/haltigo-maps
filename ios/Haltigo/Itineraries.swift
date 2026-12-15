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
                    .buttonStyle(.glass).controlSize(.large)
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
        .font(.subheadline).buttonStyle(.glass).controlSize(.large)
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
            ForEach(board.departures) { item in
                Button { store.openTrip(item.run, start: item.index) } label: {
                    let badge = LineBadge(line: item.line, badge: item.badge)
                    let time = Text(clock(item.departure)).monospacedDigit().font(.headline)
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
            Text("\(max(1, (end - start + 59) / 60)) min")
                .font(.subheadline.bold()).padding(.horizontal, 12).padding(.vertical, 7)
                .background(Color.sunflower.opacity(0.24), in: .capsule)
            if opens { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.secondary) }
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
                    JourneyTimes(journey: plan, opens: true)
                    if plan.legs.count == 1, let leg = plan.legs.first {
                        HStack(spacing: 10) {
                            LineBadge(line: leg.line, badge: leg.badge)
                            Text(leg.destination).font(.subheadline.weight(.semibold))
                                .multilineTextAlignment(.leading).lineLimit(2)
                        }
                    } else {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 7) { ForEach(plan.legs) { leg in LineBadge(line: leg.line, badge: leg.badge) } }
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
                }.padding(16).background(.secondary.opacity(0.09), in: .rect(cornerRadius: 20))
            }.buttonStyle(.plain).accessibilityIdentifier("journey.choice")
        }
    }
}

private struct RideStops: View {
    let leg: Leg

    var body: some View {
        let color = Color(uiColor: UIColor(transit: leg.line.color))
        VStack(alignment: .leading, spacing: 0) {
            stop(leg.from, color: color, arrival: false)
            stop(leg.to, color: color, arrival: true)
        }
    }

    private func stop(_ call: Visit, color: Color, arrival: Bool) -> some View {
        HStack(alignment: .center, spacing: 9) {
            Circle()
                .fill(.background)
                .overlay(Circle().strokeBorder(color, lineWidth: 3))
                .frame(width: 13, height: 13)
            VStack(alignment: .leading, spacing: 2) {
                Text(call.stop.name).font(.subheadline.weight(.semibold))
                if call.platform != nil || call.delay > 0 || call.cancelled || call.status == "updated" {
                    TimeInfo(time: call)
                }
            }
            Spacer(minLength: 3)
            Text(clock(arrival ? call.arrival : call.departure))
                .monospacedDigit().bold().fixedSize()
        }
        .padding(.vertical, 7)
        .background(alignment: .leading) {
            GeometryReader { geo in
                Rectangle().fill(color).frame(width: 3, height: geo.size.height / 2)
                    .offset(x: 5, y: arrival ? 0 : geo.size.height / 2)
            }.allowsHitTesting(false)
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
                        .padding(16).background(.secondary.opacity(0.09), in: .rect(cornerRadius: 20))
                }.buttonStyle(.plain)
            }
            walkRow(journey, journey.legs.count)
            Button {
                store.move(.fit(journey.overview))
                store.level = .small
            } label: {
                Label(lang.text("Tout le trajet"), systemImage: "map").frame(maxWidth: .infinity, minHeight: 28)
            }.buttonStyle(.glass).controlSize(.large)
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
                    Chip(text: lang.text("Suivre"), symbol: "location.fill", prominent: true) { store.followVehicle() }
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
            if store.trackedPosition != nil && store.focus != .vehicle {
                Chip(text: lang.text("Suivre"), symbol: "location.fill", prominent: true) { store.followVehicle() }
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
                    }.buttonStyle(.glass)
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
                    }.buttonStyle(.glass).controlSize(.large)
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
