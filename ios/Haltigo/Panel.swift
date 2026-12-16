import SwiftUI

struct Panel: View {
    let sidebar: Bool
    var compact = false
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var typeSize
    @FocusState private var searching: Bool
    @State private var afterSearch: (() -> Void)?

    // Let the text field resign first responder before its tab is removed
    // and the system sheet shrinks to the stop or journey.
    private func leaveSearch(_ action: @escaping () -> Void) {
        guard searching else { action(); return }
        afterSearch = action
        searching = false
    }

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
    private var page: some View {
        let lang = store.language
        let searchHeader = store.page == .search && sidebar
        return VStack(spacing: 0) {
            if store.page != .home {
                GlassEffectContainer(spacing: 10) {
                    HStack(spacing: store.page == .vehicle ? 8 : 12) {
                        if store.active && (store.page == .ride || store.page == .walking) {
                            CircleAction(label: lang.text("Arrêter"), symbol: "stop.fill", tint: .red) { store.stopGuidance() }
                        } else {
                            CircleAction(label: lang.text("Retour"), symbol: "chevron.left") {
                                leaveSearch { store.back() }
                            }
                        }
                        if searchHeader {
                            SearchField(focused: $searching, compact: true)
                        } else {
                            if store.page == .vehicle, let trip = store.trip {
                                LineBadge(line: trip.line, badge: trip.badge)
                                    .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                                    .frame(maxWidth: 98).fixedSize()
                                    .accessibilityElement(children: .ignore)
                                    .accessibilityLabel(lang.text("Ligne") + " " + trip.badge)
                                    .accessibilityIdentifier("vehicle.badge")
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(trip.destination).font(.headline).lineLimit(typeSize.isAccessibilitySize ? 3 : 2)
                                        .accessibilityAddTraits(.isHeader)
                                    Text(lang.network(trip.line.operator) + " · " + lang.text(trip.line.mode.label))
                                        .font(.caption).foregroundStyle(.secondary)
                                }.frame(maxWidth: .infinity, alignment: .leading).layoutPriority(1)
                            } else {
                                Text(lang.text(title))
                                    .font(.title3.bold()).accessibilityAddTraits(.isHeader)
                                    .lineLimit(typeSize.isAccessibilitySize ? 2 : 1)
                                    .minimumScaleFactor(0.82)
                            }
                            if store.page != .vehicle || store.trip == nil { Spacer(minLength: 0) }
                            if store.page == .filters && compact { ApplyFilters(small: true) }
                            else if store.page == .board, let stop = store.board?.stop { StarButton(stop: stop) }
                            else if !store.active && store.history.count > 1 {
                                CircleAction(label: lang.text("Fermer"), symbol: "xmark") { leaveSearch { store.home() } }
                            }
                        }
                    }
                }
                .overlay(alignment: .bottom) {
                    if store.busy && store.page != .search {
                        ProgressView().progressViewStyle(.linear).tint(.accentColor)
                            .padding(.horizontal, 12).offset(y: 6).allowsHitTesting(false)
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
                    case .home: HomePanel(sidebar: sidebar)
                    case .search: SearchPanel(leave: leaveSearch)
                    case .planner: PlannerPanel()
                    case .filters: FilterPanel()
                    case .favorites: StopList(stops: store.favorites, empty: "Ajoute un arrêt à tes favoris avec l’étoile.")
                    case .board: BoardPanel()
                    case .line: LinePanel()
                    case .journeys: JourneysPanel()
                    case .itinerary: ItineraryPanel()
                    case .vehicle: VehiclePanel(sidebar: sidebar)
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
                ApplyFilters().padding(.horizontal, 18).padding(.top, 6).padding(.bottom, 10)
            }
        }
        .padding(.top, searchHeader ? 7 : sidebar ? 12 : 22)
    }

    var body: some View {
        @Bindable var store = store
        let lang = store.language
        Group {
            // In a short sidebar the keyboard and tab bar otherwise cover
            // every result. Keep the text field mounted as focus changes.
            if let tab = store.mainTab, !(sidebar && compact && store.page == .search) {
                TransitDock(tab: tab) { page }
            } else {
                page
            }
        }
        .onChange(of: searching) { _, focused in
            guard !focused, let action = afterSearch else { return }
            afterSearch = nil
            if store.page == .search { action() }
        }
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
                    .foregroundStyle(network.map { Color.network($0) } ?? Color.accentColor)
                    .frame(width: 38, height: 38)
                    .background((network.map { Color.network($0) } ?? Color.accentColor).opacity(0.11), in: .rect(cornerRadius: 13))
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
        let value = badge ?? line.name
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 5) {
                Image(systemName: line.mode.symbol)
                Text(value)
            }.fixedSize()
            Text(value).fontWidth(.condensed).lineLimit(1).minimumScaleFactor(0.78)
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
    var pick: ((Place) -> Void)?
    var body: some View {
        let lang = store.language
        if stops.isEmpty && !empty.isEmpty {
            Text(lang.text(empty)).font(.subheadline).foregroundStyle(.secondary).padding(.vertical, 15)
        }
        ForEach(stops) { stop in
            Row(icon: (stop.modes.first ?? .bus).symbol, title: stop.label(lang),
                detail: lang.network(stop.operator) + " · " + stop.modes.map { lang.text($0.label) }.joined(separator: ", "),
                network: stop.operator) {
                if let pick { pick(stop.point) } else { store.openBoard(stop) }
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
    let sidebar: Bool
    var body: some View {
        let lang = store.language
        let full = sidebar || store.level == .large
        PlannerPanel(collapsed: !sidebar && store.level == .small, showsFilters: full)
        if full {
            Divider().padding(.top, 6)
            if store.hasNews { NewsButton(compact: true) }
            Label(lang.text("Arrêts à proximité"), systemImage: "mappin.and.ellipse")
                .font(.headline).padding(.top, 4)
            if store.lastQuery == nil && !store.offline && store.suggestions.isEmpty {
                ProgressView().frame(maxWidth: .infinity, minHeight: 44)
            } else {
                StopList(stops: store.suggestions, empty: store.offline ? "Hors connexion" : "Aucun arrêt à proximité")
            }
        }
    }
}

func filterName(_ filter: Filter, _ lang: Language) -> String {
    [filter.network.map(lang.network), filter.mode.map { lang.text($0.label) }, filter.line?.name]
        .compactMap { $0 }.joined(separator: " · ")
}

struct FilterPanel: View {
    var inline = false
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type
    private var columns: [GridItem] {
        Array(repeating: .init(.flexible(), spacing: 6), count: type <= .xLarge ? 4 : type.isAccessibilitySize ? 1 : 2)
    }
    private var selectedLine: String? { store.pendingMetro ?? store.filter.line?.name }
    var body: some View {
        let lang = store.language
        let reset = store.filter != Filter() || store.pendingMetro != nil
        VStack(alignment: .leading, spacing: inline ? 8 : 13) {
            let stack = type >= .xxLarge
            let layout = stack ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
                : AnyLayout(HStackLayout(spacing: 6))
            layout {
                Text(lang.text(inline ? "Transports" : "Réseaux")).font(.headline)
                if !stack { Spacer(minLength: 0) }
                Button(lang.text(reset ? "Tout afficher" : "Tous les réseaux")) {
                    store.filter = Filter()
                    store.filterChanged()
                }
                .font(.subheadline.weight(.medium)).frame(minHeight: 44)
                .foregroundStyle(reset ? Color.accentColor : .secondary)
                .disabled(!reset)
            }.padding(.vertical, stack ? 0 : -5)
            GlassEffectContainer(spacing: 4) {
                LazyVGrid(columns: columns, spacing: 7) {
                    ForEach(["sncb", "tec", "stib", "delijn"], id: \.self) { network in
                        TransportOption(title: lang.network(network), dot: .network(network),
                                        selected: store.filter.network == network) {
                            store.filter.selectNetwork(network)
                            store.filterChanged()
                        }
                    }
                }
            }
            if !inline { Text(lang.text("Transport")).font(.headline).padding(.top, 6) }
            GlassEffectContainer(spacing: 4) {
                LazyVGrid(columns: columns, spacing: 7) {
                    ForEach(Transport.allCases) { mode in
                        TransportOption(title: lang.text(mode.label), symbol: mode.symbol, selected: store.filter.mode == mode) {
                            store.filter.selectMode(mode)
                            store.filterChanged()
                        }
                    }
                }
            }
            if store.offersMetroShortcuts {
                Text(lang.text("Métro léger de Charleroi"))
                    .font(inline ? .subheadline.weight(.semibold) : .headline)
                    .foregroundStyle(inline ? .secondary : .primary).padding(.top, 6)
                GlassEffectContainer(spacing: 4) {
                    LazyVGrid(columns: columns, spacing: 6) {
                        TransportOption(title: lang.text("Toutes"), selected: selectedLine == nil) {
                            store.filter.line = nil
                            store.filterChanged()
                        }
                        ForEach(Dashboard.charleroiLines, id: \.self) { value in
                            TransportOption(title: value, line: value, selected: selectedLine == value) {
                                store.pickMetro(value)
                            }
                        }
                    }
                }
            }
            if !inline || !store.offersMetroShortcuts || store.metroFailed {
                let detail = store.filter.line.map { line in
                    store.offersMetroShortcuts ? filterName(store.filter, lang) : line.title
                }
                Row(icon: "list.bullet", title: lang.text("Choisir une ligne"),
                    detail: store.metroFailed ? lang.text("Recherche indisponible") :
                        detail ?? lang.text("Toutes les lignes")) { store.choose(.line) }
            }
        }
    }
}

private struct TransportOption: View {
    let title: String
    var symbol: String?
    var dot: Color?
    var line: String?
    let selected: Bool
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var type
    private var tint: Color? {
        switch line {
        case "M2": .init(red: 0, green: 0.62, blue: 0.40)
        case "M3": .orange
        case "M4": .blue
        default: nil
        }
    }
    private var foreground: Color {
        if selected {
            if let line, line != "M3" { return .white }
            return .nightInk
        }
        guard let tint else { return .primary }
        if scheme == .dark { return tint.mix(with: .white, by: 0.42) }
        return tint.mix(with: .black, by: line == "M3" ? 0.46 : 0.30)
    }
    private var background: Color? {
        if selected { return (tint ?? .sunflower).opacity(0.96) }
        return tint?.opacity(0.16)
    }
    var body: some View {
        Button(action: action) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 4) {
                    icon
                    text.fixedSize()
                }
                VStack(spacing: 3) {
                    icon
                    text
                }
            }
            .foregroundStyle(foreground)
            .padding(.horizontal, 4).padding(.vertical, 5)
            .frame(maxWidth: .infinity, minHeight: symbol == nil ? 44 : 52)
            .contentShape(.rect(cornerRadius: 16))
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.tint(background).interactive(), in: .rect(cornerRadius: 16))
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
    @ViewBuilder private var icon: some View {
        if selected && symbol == nil && (dot != nil || line != nil) {
            Image(systemName: "checkmark").font(.caption.bold()).accessibilityHidden(true)
        } else if let symbol {
            Image(systemName: symbol).font(.body.weight(.medium)).accessibilityHidden(true)
        } else if let dot {
            Circle().fill(dot).frame(width: 8, height: 8).accessibilityHidden(true)
        }
    }
    private var text: some View {
        Text(title).font((line == nil ? Font.footnote : Font.body).weight(selected || line != nil ? .bold : .semibold))
            .lineLimit(type.isAccessibilitySize ? 2 : 1).minimumScaleFactor(0.77)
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
    let leave: (@escaping () -> Void) -> Void

    private func choose(_ place: Place) { leave { store.pick(place) } }

    var body: some View {
        let lang = store.language
        if store.selection == .timetable, store.filter != Filter() {
            HStack(spacing: 10) {
                Text(filterName(store.filter, lang)).lineLimit(2).font(.subheadline.weight(.semibold))
                Spacer(minLength: 0)
                Button(lang.text("Tout afficher")) {
                    store.filter = Filter()
                    store.filterChanged()
                    store.lookup()
                }.buttonStyle(.glass)
            }
        }
        if store.selection == .departure {
            Row(icon: "location.fill", title: lang.text("Ma position")) { leave { store.fromGPS() } }
        }
        if store.searchText.isEmpty {
            if store.selection != .line {
                if !store.favorites.isEmpty {
                    Text(lang.text("Favoris")).font(.headline)
                    StopList(stops: store.favorites, pick: choose)
                }
                Text(lang.text("Arrêts à proximité")).font(.headline)
                StopList(stops: store.suggestions, pick: choose)
            }
        } else {
            let priority = store.selection == .timetable && !store.search.lines.contains {
                $0.name.caseInsensitiveCompare(store.searchText.trimmingCharacters(in: .whitespacesAndNewlines)) == .orderedSame
            }
            if priority { StopList(stops: Array(store.search.stops.prefix(4)), pick: choose) }
            if store.selection == .timetable || store.selection == .line {
                ForEach(store.search.lines) { line in
                    Button { leave { store.openLine(line) } } label: {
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
                StopList(stops: Array(other.prefix(count)), pick: choose)
                ForEach(places) { place in
                    Row(icon: "mappin.circle", title: place.name, detail: place.detail) { choose(place) }
                }
                if !places.isEmpty { StopList(stops: Array(other.dropFirst(count).prefix(5)), pick: choose) }
            }
            if !store.busy && store.search.stops.isEmpty && store.places.isEmpty && store.search.lines.isEmpty {
                Text(lang.text("Aucun résultat")).foregroundStyle(.secondary)
            }
        }
    }
}
