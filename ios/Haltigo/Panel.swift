import GoogleMaps
import SwiftUI

struct Panel: View {
    let sidebar: Bool
    @Environment(Dashboard.self) private var store
    private var title: String {
        switch store.page {
        case .home: ""
        case .planner: "Itinéraire"
        case .search: store.selection == .departure ? "Départ" : store.selection == .arrival ? "Destination" : store.selection == .line ? "Choisir une ligne" : "Horaires"
        case .filters: "Transports"
        case .board: store.board?.stop.label(store.language) ?? "Horaires"
        case .favorites: "Favoris"
        case .journeys: "Trajets proposés"
        case .itinerary: "Mon itinéraire"
        case .line: store.line?.line.name ?? "Ligne"
        case .vehicle: store.trip?.destination ?? "Mon trajet"
        case .walking: "À pied"
        case .ride: "À bord"
        case .settings: "Paramètres"
        case .alerts: "Perturbations"
        }
    }
    var body: some View {
        @Bindable var store = store
        let lang = store.language
        VStack(spacing: 0) {
            if store.page != .home {
                HStack(spacing: 10) {
                    if store.active && (store.page == .ride || store.page == .walking) {
                        Button(lang.text("Arrêter"), systemImage: "xmark.circle.fill", role: .destructive) { store.stopGuidance() }
                            .labelStyle(.iconOnly).buttonStyle(.bordered).buttonBorderShape(.circle)
                    } else {
                        Button(lang.text("Retour"), systemImage: "chevron.left") { store.back() }
                            .labelStyle(.iconOnly).buttonStyle(.bordered).buttonBorderShape(.circle)
                    }
                    Text(lang.text(title)).font(.title3.bold()).lineLimit(1).minimumScaleFactor(0.7)
                    Spacer(minLength: 0)
                    if store.page == .board, let stop = store.board?.stop { StarButton(stop: stop) }
                    else if !store.active && store.history.count > 1 {
                        Button(lang.text("Fermer"), systemImage: "xmark") { store.home() }
                            .labelStyle(.iconOnly).buttonStyle(.bordered).buttonBorderShape(.circle)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.bottom, 8)
            }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    if let message = store.problem {
                        Label(lang.text(message), systemImage: "exclamationmark.triangle")
                            .font(.subheadline).foregroundStyle(.secondary)
                    }
                    if store.busy { ProgressView().frame(maxWidth: .infinity) }
                    switch store.page {
                    case .home: HomePanel()
                    case .search: SearchPanel()
                    case .planner: PlannerPanel()
                    case .filters: FilterPanel()
                    case .favorites: StopList(stops: store.favorites, empty: "Ajoute un arrêt à tes favoris avec l’étoile.")
                    case .board: BoardPanel()
                    case .line: LinePanel()
                    case .journeys: JourneysPanel()
                    case .itinerary: ItineraryPanel()
                    case .vehicle: VehiclePanel()
                    case .walking: WalkPanel()
                    case .ride: RidePanel()
                    case .alerts: Warnings(alerts: store.alerts, empty: true)
                    case .settings: SettingsPanel()
                    }
                }.padding(.horizontal, 18).padding(.bottom, 20).padding(.top, 5)
            }
            .scrollDismissesKeyboard(.interactively)
            .id(store.page)
        }
        .padding(.top, sidebar ? 12 : 22)
        .confirmationDialog(lang.text("Quel véhicule veux-tu suivre ?"), isPresented: Binding(
            get: { !store.vehicleChoices.isEmpty },
            set: { if !$0 { store.vehicleChoices = [] } }
        ), titleVisibility: .visible, presenting: store.vehicleChoices) { vehicles in
            ForEach(vehicles) { v in
                Button("\(v.badge) · \(v.destination)") { store.openTrip(v.run) }
            }
            Button(lang.text("Annuler"), role: .cancel) {}
        }
        .sheet(isPresented: $store.timePicker) {
            let start = store.scheduled ? store.at : Date.now.addingTimeInterval(store.pickerArrival ? 7200 : 300)
            TimePanel(date: store.page == .board ? (store.boardAt ?? .now) : start, arrive: store.pickerArrival)
                .presentationDetents([.height(444), .large])
                .presentationDragIndicator(.visible)
        }
    }
}

struct Chip: View {
    let text: String
    var symbol: String?
    var selected = false
    var prominent = false
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 5) {
                if selected { Image(systemName: "checkmark").font(.footnote.bold()).accessibilityHidden(true) }
                else if let symbol { Image(systemName: symbol) }
                Text(text).font(.subheadline.weight(.semibold)).lineLimit(2).minimumScaleFactor(0.85)
            }
            .foregroundStyle(selected ? .nightInk : Color.primary)
            .padding(.horizontal, 8).padding(.vertical, 4)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(selected ? .sunflower : prominent ? Color.accentColor.opacity(0.17) : Color.secondary.opacity(0.10), in: .rect(cornerRadius: 16))
        }.buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

struct Row: View {
    let icon: String
    let title: String
    var detail: String?
    var mark = false
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 13) {
                Image(systemName: icon).foregroundStyle(.tint).frame(width: 31)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.body.weight(.medium)).lineLimit(2)
                    if let detail, !detail.isEmpty { Text(detail).font(.subheadline).foregroundStyle(.secondary).lineLimit(2) }
                }
                Spacer(minLength: 6)
                Image(systemName: mark ? "checkmark" : "chevron.right").font(.caption.bold()).foregroundStyle(mark ? Color.accentColor : .secondary)
            }
            .frame(minHeight: 46).contentShape(.rect)
        }.buttonStyle(.plain)
    }
}

struct LineBadge: View {
    let line: Line
    var badge: String?
    var body: some View {
        let color = UIColor(transit: line.color)
        HStack(spacing: 5) {
            Image(systemName: line.mode.symbol)
            Text(badge ?? line.name).lineLimit(1).minimumScaleFactor(0.7)
        }.font(.subheadline.bold()).padding(.horizontal, 10).frame(minHeight: 31)
            .background(Color(uiColor: color), in: .rect(cornerRadius: 11)).foregroundStyle(Color(uiColor: color.ink))
    }
}

struct StarButton: View {
    @Environment(Dashboard.self) private var store
    let stop: Stop
    var body: some View {
        let on = store.favorites.contains { $0.id == stop.id }
        Button(store.language.text(on ? "Retirer des favoris" : "Ajouter aux favoris"), systemImage: on ? "star.fill" : "star") {
            store.star(stop)
        }.labelStyle(.iconOnly).buttonBorderShape(.circle).buttonStyle(.bordered)
            .foregroundStyle(on ? Color.orange : .primary)
    }
}

struct StopList: View {
    @Environment(Dashboard.self) private var store
    let stops: [Stop]
    var empty = ""
    var pick = false
    var body: some View {
        let lang = store.language
        if stops.isEmpty && !empty.isEmpty {
            Text(lang.text(empty)).font(.subheadline).foregroundStyle(.secondary).padding(.vertical, 15)
        }
        ForEach(stops) { stop in
            Row(icon: (stop.modes.first ?? .bus).symbol, title: stop.label(lang),
                detail: lang.network(stop.operator) + " · " + stop.modes.map { lang.text($0.label) }.joined(separator: ", ")) {
                if pick { store.pick(stop.point) } else { store.openBoard(stop) }
            }.accessibilityIdentifier("station." + stop.operator + "." + stop.name)
        }
    }
}

struct Warnings: View {
    @Environment(Dashboard.self) private var store
    let alerts: [Warning]
    var empty = false
    var body: some View {
        if empty && alerts.isEmpty {
            Label(store.language.text("Aucune perturbation signalée"), systemImage: "checkmark.circle.fill").foregroundStyle(.secondary)
        }
        if !empty && alerts.count > 1 {
            DisclosureGroup {
                items
            } label: {
                Label(store.language.text("Perturbations") + " · " + String(alerts.count), systemImage: "exclamationmark.triangle")
                    .font(.subheadline.bold()).padding(.vertical, 4)
            }.padding(12).background(.orange.opacity(0.13), in: .rect(cornerRadius: 17))
        } else {
            items
        }
    }

    private var items: some View {
        ForEach(Array(alerts.enumerated()), id: \.offset) { _, alert in
            DisclosureGroup {
                Text(alert.detail).font(.subheadline).frame(maxWidth: .infinity, alignment: .leading)
            } label: {
                Label(alert.title, systemImage: "exclamationmark.triangle").font(.subheadline.bold())
            }.padding(14).background(.orange.opacity(0.13), in: .rect(cornerRadius: 17))
        }
    }
}

struct HomePanel: View {
    @Environment(Dashboard.self) private var store
    private func action(_ label: String, icon: String, task: @escaping () -> Void) -> some View {
        Button(action: task) {
            VStack(spacing: 7) {
                Image(systemName: icon).font(.title3.weight(.medium)).foregroundStyle(.tint)
                Text(store.language.text(label)).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.73)
            }.frame(maxWidth: .infinity, minHeight: 70)
                .background(Color.secondary.opacity(0.09), in: .rect(cornerRadius: 20))
        }.buttonStyle(.plain)
    }
    var body: some View {
        let lang = store.language
        Button { store.show(.planner, .large); if store.origin == nil && store.position != nil { store.useLocation = true } } label: {
            HStack {
                Image(systemName: "magnifyingglass").font(.title3)
                Text(lang.text("Où vas-tu ?")).font(.headline)
                Spacer()
                Image(systemName: "arrow.turn.up.right").font(.headline)
                    .frame(width: 38, height: 38).background(Color.sunflower, in: .circle).foregroundStyle(Color.nightInk)
            }.padding(.leading, 17).padding(.trailing, 10).frame(minHeight: 58)
                .background(.background.opacity(0.75), in: .capsule)
                .overlay(Capsule().stroke(.secondary.opacity(0.2)))
        }.buttonStyle(.plain)
        HStack(spacing: 9) {
            action("Horaires", icon: "clock") { store.choose(.timetable) }
            action("Favoris", icon: "star") { store.show(.favorites) }
            action("Transports", icon: "slider.horizontal.3") { store.show(.filters, .large) }
        }
        if store.hasNews { NewsButton(compact: true) }
        if store.filter != Filter() {
            HStack {
                Text(filterName(store.filter, lang)).font(.subheadline.bold())
                Spacer()
                Button(lang.text("Tout afficher")) { store.filter = Filter(); store.filterChanged() }.font(.subheadline)
            }
        }
        Text(lang.text("Arrêts à proximité")).font(.headline).padding(.top, 4)
        if store.lastQuery == nil && !store.offline {
            ProgressView().frame(maxWidth: .infinity, minHeight: 44)
        } else {
            StopList(stops: store.suggestions, empty: store.offline ? "Hors connexion" : "Aucun arrêt à proximité")
        }
    }
}

func filterName(_ filter: Filter, _ lang: Language) -> String {
    [filter.network.map(lang.network), filter.mode.map { lang.text($0.label) }, filter.line?.name]
        .compactMap { $0 }.joined(separator: " · ")
}

struct FilterPanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        Text(lang.text("Réseaux")).font(.headline)
        LazyVGrid(columns: [.init(.flexible()), .init(.flexible())], spacing: 9) {
            ForEach(["sncb", "tec", "stib", "delijn"], id: \.self) { network in
                Chip(text: lang.network(network), selected: store.filter.network == network) {
                    store.filter.selectNetwork(network)
                    store.filterChanged()
                }
            }
        }
        Text(lang.text("Transports")).font(.headline)
        LazyVGrid(columns: [.init(.flexible()), .init(.flexible())], spacing: 9) {
            ForEach(Transport.allCases) { mode in
                Chip(text: lang.text(mode.label), symbol: mode.symbol, selected: store.filter.mode == mode) {
                    store.filter.selectMode(mode)
                    store.filterChanged()
                }
            }
        }
        Row(icon: "point.topleft.down.to.point.bottomright.curvepath", title: lang.text("Choisir une ligne"), detail: store.filter.line?.title ?? lang.text("Toutes les lignes")) { store.choose(.line) }
        if store.city.id == "charleroi" && (store.filter.network == nil || store.filter.network == "tec") &&
            (store.filter.mode == nil || store.filter.mode == .metro) {
            HStack {
                ForEach(["M2", "M3", "M4"], id: \.self) { value in
                    Chip(text: value, selected: store.filter.line?.name == value) {
                        store.load {
                            var q = TransitQuery("search", lang, Filter(network: "tec", mode: .metro))
                            q.query = value
                            q.near = store.city.coord
                            let result = try await Network.send(.transit, q, as: SearchResult.self)
                            guard !Task.isCancelled, let line = result.lines.first(where: { $0.name == value }) else { throw URLError(.resourceUnavailable) }
                            store.filter.selectLine(line)
                            store.filterChanged()
                        }
                    }
                }
            }
        }
        ActionButton(title: lang.text("Appliquer"), icon: "checkmark") { store.back() }
        Button(lang.text("Tout afficher")) { store.filter = Filter(); store.filterChanged(); store.back() }
            .frame(maxWidth: .infinity).padding(.bottom)
    }
}
struct SettingsPanel: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var cities = false
    @State private var replaying = false
    var body: some View {
        @Bindable var store = store
        let lang = store.language
        let alerts = Binding(get: { store.preferences.alerts }, set: { value in
            if value { store.enableAlerts() } else { store.preferences.alerts = false }
        })
        Picker(lang.text("Langue"), selection: Binding(get: { store.language }, set: { store.selectLanguage($0) })) {
            ForEach(Language.allCases) { choice in Text(choice.name).tag(choice) }
        }.pickerStyle(.segmented)
        if !store.active {
            Row(icon: "map", title: lang.text("Ville de départ"), detail: store.city.name(lang)) { cities = true }
                .sheet(isPresented: $cities) {
                    NavigationStack {
                        List { CityPicker() }.navigationTitle(lang.text("Ville de départ"))
                            .toolbar { Button(lang.text("Fermer")) { cities = false } }
                            .onChange(of: store.city) { _, _ in cities = false }
                    }
                }
        }
        SharingPreference()
        Divider()
        Toggle(lang.text("Bâtiments 3D"), isOn: $store.preferences.pitch)
        Toggle(lang.text("Véhicules 3D"), isOn: $store.preferences.models)
        Divider()
        Toggle(lang.text("Notifications à chaque arrêt"), isOn: alerts)
        Toggle(lang.text("Guidage vocal"), isOn: $store.preferences.voice).onChange(of: store.preferences.voice) { _, value in
            if !value { store.guide.silence() }
        }
        Button(lang.text("Tester la voix"), systemImage: "speaker.wave.2") {
            store.guide.speak(lang.text("Prochain arrêt") + ". " + store.city.name(lang), lang)
        }.buttonStyle(.bordered)
        if store.notificationError || store.gps.denied {
            Button(lang.text("Ouvrir les réglages"), systemImage: "gearshape") {
                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
            }
        }
        Divider()
        Text(lang.text("Vitesse de marche")).font(.headline)
        Picker(lang.text("Vitesse de marche"), selection: $store.preferences.pace) {
            Text(lang.text("Tranquille")).tag("relaxed")
            Text(lang.text("Normale")).tag("normal")
            Text(lang.text("Rapide")).tag("brisk")
        }.pickerStyle(.segmented)
        Stepper(value: $store.preferences.margin, in: 0...900, step: 60) {
            Text(lang.text("Correspondance") + " · \(store.preferences.margin / 60) min")
        }
        Divider()
        if !Handbook.current.steps.isEmpty {
            Text(lang.text("Aide et nouveautés")).font(.headline)
            Button(lang.text("Revoir le tutoriel"), systemImage: "book") { replaying = true }
                .frame(minHeight: 44)
                .sheet(isPresented: $replaying) {
                    NavigationStack { TourPages { replaying = false } }
                }
            NewsButton(compact: false)
            Divider()
        }
        DisclosureGroup(lang.text("Sources")) {
            VStack(alignment: .leading, spacing: 10) {
                Text("SNCB/NMBS · TEC · STIB/MIVB · De Lijn")
                Link("Belgian Mobility Company", destination: URL(string: "https://data.belgianmobility.io/")!)
                Link("© OpenStreetMap contributors · ODbL", destination: URL(string: "https://www.openstreetmap.org/copyright")!)
                Text("SPW · ICAR · Photon · OSRM")
                Link("Google Maps", destination: URL(string: "https://maps.google.com/help/terms_maps/")!)
                Text(GMSServices.openSourceLicenseInfo()).font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}

struct SearchPanel: View {
    @Environment(Dashboard.self) private var store
    @FocusState private var focused: Bool
    var body: some View {
        @Bindable var store = store
        let lang = store.language
        HStack {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            TextField(lang.text(store.selection == .line ? "Numéro de ligne" : "Gare, arrêt ou adresse"), text: $store.searchText)
                .focused($focused).autocorrectionDisabled().submitLabel(.search)
                .onChange(of: store.searchText) { _, _ in store.lookup() }
            if !store.searchText.isEmpty {
                Button(lang.text("Effacer"), systemImage: "xmark.circle.fill") { store.searchText = "" }.labelStyle(.iconOnly)
            }
        }
        .padding(15).background(.secondary.opacity(0.1), in: .capsule)
        .onAppear { focused = true }
        if store.selection == .departure {
            Row(icon: "location.fill", title: lang.text("Ma position")) { store.fromGPS() }
        }
        if store.searchText.isEmpty {
            if store.selection != .line {
                if !store.favorites.isEmpty {
                    Text(lang.text("Favoris")).font(.headline)
                    StopList(stops: store.favorites, pick: true)
                }
                Text(lang.text("Arrêts à proximité")).font(.headline)
                StopList(stops: store.suggestions, pick: true)
            }
        } else {
            let priority = store.selection == .timetable && !store.search.lines.contains {
                $0.name.caseInsensitiveCompare(store.searchText.trimmingCharacters(in: .whitespacesAndNewlines)) == .orderedSame
            }
            if priority { StopList(stops: Array(store.search.stops.prefix(4)), pick: true) }
            if store.selection == .timetable || store.selection == .line {
                ForEach(store.search.lines) { line in
                    Button { store.openLine(line) } label: {
                        HStack(spacing: 10) {
                            LineBadge(line: line)
                            Text(line.title).font(.subheadline.weight(.medium)).multilineTextAlignment(.leading)
                            Spacer()
                        }.frame(minHeight: 44).contentShape(.rect)
                    }.buttonStyle(.plain)
                }
            }
            if store.selection != .line {
                let places = store.places
                let other = store.search.stops.dropFirst(priority ? 4 : 0)
                let count = places.isEmpty ? 8 : 3
                StopList(stops: Array(other.prefix(count)), pick: true)
                ForEach(places) { place in
                    Row(icon: "mappin.circle", title: place.name, detail: place.detail) { store.pick(place) }
                }
                if !places.isEmpty { StopList(stops: Array(other.dropFirst(count).prefix(5)),pick:true) }
            }
            if !store.busy && store.search.stops.isEmpty && store.places.isEmpty && store.search.lines.isEmpty {
                Text(lang.text("Aucun résultat")).foregroundStyle(.secondary)
            }
        }
    }
}
