import SwiftUI

struct Panel: View {
    let sidebar: Bool
    var compact = false
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var typeSize
    @FocusState private var searching: Bool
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
        let searchHeader = store.page == .search && sidebar
        VStack(spacing: 0) {
            if store.page != .home {
                GlassEffectContainer(spacing: 10) {
                    HStack(spacing: 12) {
                        if store.active && (store.page == .ride || store.page == .walking) {
                            CircleAction(label: lang.text("Arrêter"), symbol: "stop.fill", tint: .red) { store.stopGuidance() }
                        } else {
                            CircleAction(label: lang.text("Retour"), symbol: "chevron.left") { store.back() }
                        }
                        if searchHeader {
                            SearchField(focused: $searching, compact: true)
                        } else {
                            Text(lang.text(title))
                                .font(.title3.bold()).accessibilityAddTraits(.isHeader)
                                .lineLimit(typeSize.isAccessibilitySize ? 2 : 1)
                                .minimumScaleFactor(0.82)
                            Spacer(minLength: 0)
                            if store.busy && store.page != .search { ProgressView().controlSize(.small) }
                            if store.page == .filters && compact { ApplyFilters(small: true) }
                            else if store.page == .board, let stop = store.board?.stop { StarButton(stop: stop) }
                            else if !store.active && store.history.count > 1 {
                                CircleAction(label: lang.text("Fermer"), symbol: "xmark") { store.home() }
                            }
                        }
                    }
                }
                .padding(.horizontal, searchHeader ? 10 : 18)
                .padding(.bottom, searchHeader ? 4 : 9)
            }
            if store.page == .search && !searchHeader {
                SearchField(focused: $searching, compact: false)
                    .padding(.horizontal, 18).padding(.bottom, 6)
            }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: store.page == .filters ? 10 : 14) {
                    if store.problem == "Localisation désactivée" { LocationMessage() }
                    else if let message = store.problem {
                        Label(lang.text(message), systemImage: "exclamationmark.triangle")
                            .font(.subheadline).foregroundStyle(.secondary)
                    }
                    switch store.page {
                    case .home: HomePanel(collapsed: !sidebar && store.level == .small)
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
                }.padding(.horizontal, 18).padding(.bottom, store.page == .home && !sidebar && store.level == .small ? 0 : 20).padding(.top, 5)
            }
            .scrollDismissesKeyboard(.interactively)
            .id(store.page)
            if store.page == .filters && !compact {
                ApplyFilters().padding(.horizontal, 18).padding(.top, 6)
            }
            if let tab = store.mainTab, store.page != .search || !searching {
                TransitDock(tab: tab)
                    .padding(.horizontal, 12).padding(.top, 7).padding(.bottom, sidebar ? 12 : 9)
            }
        }
        .padding(.top, searchHeader ? 7 : sidebar ? 12 : 22)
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

struct CircleAction: View {
    let label: String
    let symbol: String
    var tint: Color = .primary
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: symbol).font(.body.weight(.semibold))
                .foregroundStyle(tint)
                .frame(width: 44, height: 44).contentShape(.circle)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel(label)
    }
}

struct Chip: View {
    let text: String
    var symbol: String?
    var selected = false
    var prominent = false
    var dot: Color?
    var stacked = false
    let action: () -> Void
    var body: some View {
        let layout = stacked ? AnyLayout(VStackLayout(spacing: 5)) : AnyLayout(HStackLayout(spacing: 5))
        Button(action: action) {
            layout {
                if symbol != nil || dot != nil {
                    Group {
                        if selected { Image(systemName: "checkmark").font(.footnote.bold()) }
                        else if let symbol { Image(systemName: symbol) }
                        else if let dot { Circle().fill(dot).frame(width: 12, height: 12) }
                    }.dynamicTypeSize(...DynamicTypeSize.xLarge)
                        .frame(width: 21, height: 21).accessibilityHidden(true)
                }
                Text(text).font((stacked ? Font.footnote : Font.subheadline).weight(.semibold))
                    .lineLimit(stacked ? 1 : 2).minimumScaleFactor(0.8)
            }
            .foregroundStyle(selected ? .nightInk : Color.primary)
            .padding(.horizontal, stacked ? 3 : 8).padding(.vertical, stacked ? 8 : 4)
            .frame(maxWidth: .infinity, minHeight: stacked ? 64 : 46)
            .contentShape(.rect(cornerRadius: 22))
        }.buttonStyle(.plain)
        .glassEffect(.regular.tint(selected ? .sunflower : prominent ? Color.accentColor.opacity(0.15) : nil).interactive(), in: .rect(cornerRadius: stacked ? 22 : 30))
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private extension Color {
    static func network(_ id: String) -> Color {
        switch id {
        case "sncb": Color(uiColor: UIColor(transit: "1465ad"))
        case "tec": Color(uiColor: UIColor(transit: "dd392e"))
        case "stib": Color(uiColor: UIColor(transit: "217bc0"))
        case "delijn": Color(uiColor: UIColor(transit: "e6ad04"))
        default: .accentColor
        }
    }
}

struct Row: View {
    let icon: String
    let title: String
    var detail: String?
    var network: String?
    var mark = false
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 13) {
                Image(systemName: icon).font(.body.weight(.semibold))
                    .foregroundStyle(.tint).frame(width: 37, height: 37)
                    .background(Color.accentColor.opacity(0.1), in: .circle)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.body.weight(.medium)).lineLimit(2)
                    if let detail, !detail.isEmpty {
                        HStack(spacing: 5) {
                            if let network {
                                Circle().fill(Color.network(network)).frame(width: 8, height: 8)
                                    .accessibilityHidden(true)
                            }
                            Text(detail).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                        }
                    }
                }
                Spacer(minLength: 6)
                Image(systemName: mark ? "checkmark" : "chevron.right").font(.caption.bold()).foregroundStyle(mark ? Color.accentColor : .secondary)
            }
            .padding(.horizontal, 12).padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(.background.opacity(0.55), in: .rect(cornerRadius: 19))
            .contentShape(.rect)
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
        CircleAction(label: store.language.text(on ? "Retirer des favoris" : "Ajouter aux favoris"),
                     symbol: on ? "star.fill" : "star", tint: on ? .orange : .primary) {
            store.star(stop)
        }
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
                detail: lang.network(stop.operator) + " · " + stop.modes.map { lang.text($0.label) }.joined(separator: ", "),
                network: stop.operator) {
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
    let collapsed: Bool
    var body: some View {
        let lang = store.language
        Button {
            store.show(.planner, .large)
            if store.origin == nil && store.position != nil { store.useLocation = true }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "magnifyingglass").font(.title3.weight(.semibold)).accessibilityHidden(true)
                Text(lang.text("Où vas-tu ?")).font(.headline)
                Spacer(minLength: 0)
                Image(systemName: "arrow.turn.up.right").font(.headline)
                    .frame(width: 36, height: 36).background(Color.sunflower, in: .circle).foregroundStyle(Color.nightInk)
                    .accessibilityHidden(true)
            }
            .padding(.leading, 17).padding(.trailing, 10).frame(minHeight: 54)
            .contentShape(.capsule)
        }.buttonStyle(.plain).glassEffect(.regular.interactive())
        if collapsed {
            Button { store.level = .middle } label: {
                HStack(spacing: 6) {
                    Image(systemName: store.filter == Filter() ? "mappin.and.ellipse" : "line.3.horizontal.decrease")
                    Text(store.filter == Filter() ? lang.text("Arrêts à proximité") : filterName(store.filter, lang))
                        .lineLimit(1)
                    if store.hasNews { Circle().fill(.blue).frame(width: 7, height: 7) }
                    Image(systemName: "chevron.up").font(.caption.bold())
                }
                .font(.subheadline.weight(.medium)).frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(.rect)
            }.buttonStyle(.plain)
        } else {
            expandedContent
        }
    }

    @ViewBuilder private var expandedContent: some View {
        let lang = store.language
        if store.hasNews { NewsButton(compact: true) }
        if store.filter != Filter() {
            HStack {
                Text(filterName(store.filter, lang)).font(.subheadline.bold())
                Spacer()
                Button(lang.text("Tout afficher")) { store.filter = Filter(); store.filterChanged() }
                    .font(.subheadline).frame(minHeight: 44)
            }
        }
        Text(lang.text("Arrêts à proximité")).font(.headline).padding(.top, 4)
        if store.lastQuery == nil && !store.offline && store.suggestions.isEmpty {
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
    @Environment(\.dynamicTypeSize) private var type
    private var stacked: Bool { type <= .xLarge }
    private var columns: [GridItem] {
        Array(repeating: .init(.flexible(), spacing: 7), count: stacked ? 4 : type.isAccessibilitySize ? 1 : 2)
    }
    var body: some View {
        let lang = store.language
        HStack {
            Text(lang.text("Réseaux")).font(.headline)
            Spacer()
            Button(lang.text("Tout afficher")) { store.filter = Filter(); store.filterChanged() }
                .font(.subheadline.weight(.medium)).frame(minHeight: 44)
                .disabled(store.filter == Filter() && store.pendingMetro == nil)
        }
        LazyVGrid(columns: columns, spacing: 9) {
            ForEach(["sncb", "tec", "stib", "delijn"], id: \.self) { network in
                Chip(text: lang.network(network), selected: store.filter.network == network,
                     dot: .network(network), stacked: stacked) {
                    store.filter.selectNetwork(network)
                    store.filterChanged()
                }
            }
        }
        Text(lang.text("Transport")).font(.headline)
        LazyVGrid(columns: columns, spacing: 9) {
            ForEach(Transport.allCases) { mode in
                Chip(text: lang.text(mode.label), symbol: mode.symbol, selected: store.filter.mode == mode, stacked: stacked) {
                    store.filter.selectMode(mode)
                    store.filterChanged()
                }
            }
        }
        if store.offersMetroShortcuts {
            Text(lang.text("Métro léger de Charleroi")).font(.headline)
            HStack(spacing: 6) {
                ForEach(Dashboard.charleroiLines, id: \.self) { value in
                    let selected = (store.pendingMetro ?? store.filter.line?.name) == value
                    Chip(text: value, selected: selected, dot: value == "M2" ? .green : value == "M3" ? .orange : .blue) {
                        store.pickMetro(value)
                    }
                }
            }
        }
        let detail = store.filter.line.map { line in
            store.offersMetroShortcuts ? filterName(store.filter, lang) : line.title
        }
        Row(icon: "list.bullet", title: lang.text("Choisir une ligne"),
            detail: store.metroFailed ? lang.text("Recherche indisponible") :
                detail ?? lang.text("Toutes les lignes")) { store.choose(.line) }
    }
}

private struct ApplyFilters: View {
    var small = false
    @Environment(Dashboard.self) private var store
    var body: some View {
        let title = store.language.text("Appliquer")
        if small {
            Button { store.back() } label: {
                Image(systemName: "checkmark").font(.body.bold()).foregroundStyle(Color.nightInk)
                    .frame(width: 44, height: 44).contentShape(.circle)
            }
            .buttonStyle(.plain)
            .glassEffect(.regular.tint(Color.sunflower).interactive(), in: .circle)
            .accessibilityLabel(title)
            .disabled(store.pendingMetro != nil)
        } else {
            ActionButton(title: title, icon: "checkmark", enabled: store.pendingMetro == nil) { store.back() }
        }
    }
}

private struct SearchField: View {
    @Environment(Dashboard.self) private var store
    let focused: FocusState<Bool>.Binding
    let compact: Bool
    var body: some View {
        @Bindable var store = store
        let lang = store.language
        HStack(spacing: 6) {
            Group {
                if store.busy { ProgressView().controlSize(.small) }
                else { Image(systemName: "magnifyingglass").foregroundStyle(.secondary) }
            }
            .frame(width: 21).accessibilityHidden(true)
            TextField(lang.text(store.selection == .line ? "Numéro de ligne" : "Gare, arrêt ou adresse"), text: $store.searchText)
                .focused(focused).autocorrectionDisabled().submitLabel(.search)
                .onSubmit { focused.wrappedValue = false }
                .onChange(of: store.searchText) { _, _ in store.lookup() }
            if !store.searchText.isEmpty {
                Button { store.searchText = "" } label: {
                    Image(systemName: "xmark.circle.fill").frame(width: 44, height: 44).contentShape(.rect)
                }.accessibilityLabel(lang.text("Effacer"))
            }
        }
        .padding(.leading, 12).padding(.trailing, 4).frame(minHeight: compact ? 44 : 50)
        .background(.secondary.opacity(0.1), in: .capsule)
        .onAppear { focused.wrappedValue = store.selection != .timetable }
        .onDisappear { focused.wrappedValue = false }
    }
}

struct SearchPanel: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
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
