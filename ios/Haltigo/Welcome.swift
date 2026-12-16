import SwiftUI

struct CityPicker: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        let regions = [("wallonia", "Wallonie"), ("brussels", "Bruxelles-Capitale"), ("flanders", "Flandre")]
        ForEach(regions, id: \.0) { region in
            Section(lang.text(region.1)) {
                ForEach(City.all.filter { $0.region == region.0 }) { item in
                    Button { store.selectCity(item) } label: {
                        HStack {
                            Text(item.name(lang)).foregroundStyle(.primary)
                            Spacer()
                            if store.city == item { Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.accentColor) }
                        }.contentShape(.rect).frame(minHeight: 34)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(store.city == item ? .isSelected : [])
                }
            }
        }
    }
}

struct Welcome: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var step = 0

    private func tip(_ icon: String, _ title: String, _ caption: String) -> some View {
        HStack(alignment: .top, spacing: 15) {
            Image(systemName: icon).foregroundStyle(Color.accentColor)
                .font(.title2).frame(width: 42, height: 42).background(.tint.opacity(0.10), in: .circle)
            VStack(alignment: .leading, spacing: 5) {
                Text(title).font(.headline)
                Text(caption).font(.subheadline).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }
    var body: some View {
        NavigationStack {
            if step == 3 && !Handbook.current.steps.isEmpty {
                TourPages(back: { step = 2 }) { store.enter() }
            } else {
                setup
            }
        }.frame(maxWidth: 700)
    }

    private var setup: some View {
        let lang = store.language
        return VStack(alignment: .leading, spacing: 14) {
                ProgressView(value: Double(step + 1), total: 4)
                    .tint(.sunflower).accessibilityLabel(lang.text("Première ouverture")).padding(.horizontal, 22)
                if step == 1 {
                    List {
                        Section {
                            Label(lang.text("La carte s’ouvrira ici. Tu peux modifier ce choix dans les paramètres."), systemImage: "map.fill")
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                        CityPicker()
                    }
                    .contentMargins(.top, 0)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            if step == 0 {
                                HStack(spacing: 13) {
                                    Brand(size: 54)
                                    VStack(alignment: .leading, spacing: 2) {
                                        HStack(alignment: .firstTextBaseline, spacing: 7) {
                                            Text("Haltigo Maps").font(.title2.bold())
                                            Text(lang.text("Bêta"))
                                                .font(.caption.bold()).foregroundStyle(Color.accentColor)
                                                .padding(.horizontal, 8).padding(.vertical, 4)
                                                .background(Color.accentColor.opacity(0.1), in: Capsule())
                                        }
                                        Text(lang.text("Tes transports en Belgique")).font(.subheadline).foregroundStyle(.secondary)
                                    }
                                }
                                Image(decorative: "Belgium")
                                    .resizable().scaledToFit().clipShape(.rect(cornerRadius: 28))
                                VStack(alignment: .leading, spacing: 9) {
                                    Text(lang.text("Choisis ta langue")).font(.headline)
                                    ForEach(Language.allCases) { choice in
                                        Button { store.selectLanguage(choice) } label: {
                                            HStack {
                                                Text(choice.name).font(.body.weight(.medium))
                                                Spacer()
                                                Image(systemName: lang == choice ? "checkmark.circle.fill" : "circle")
                                                    .foregroundStyle(lang == choice ? Color.accentColor : Color.secondary)
                                            }
                                            .padding(18)
                                            .background(lang == choice ? Color.accentColor.opacity(0.09) : Color.secondary.opacity(0.08), in: .rect(cornerRadius: 18))
                                            .contentShape(.rect)
                                        }.buttonStyle(.plain).accessibilityAddTraits(lang == choice ? .isSelected : [])
                                    }
                                }
                            } else if step == 2 {
                                tip("location.fill", lang.text("Ma position"), lang.text("Repère les arrêts proches et suis le trajet, même écran verrouillé."))
                                if store.gps.denied { LocationMessage() }
                                else { Button { store.gps.request() } label: {
                                    Label(lang.text(store.gps.allowed ? "Localisation activée" : store.gps.denied ? "Localisation désactivée" : "Autoriser la localisation"),
                                          systemImage: store.gps.allowed ? "checkmark" : "location")
                                }
                                .buttonStyle(.glass).disabled(store.gps.allowed) }
                                Divider()
                                tip("bell.badge", lang.text("Notifications"), lang.text("Un rappel à chaque arrêt pendant le trajet que tu démarres."))
                                Button { store.enableAlerts() } label: {
                                    Label(lang.text(store.preferences.alerts ? "Notifications activées" : "Activer les notifications"), systemImage: store.preferences.alerts ? "checkmark" : "bell")
                                }.buttonStyle(.glass).disabled(store.preferences.alerts || store.notificationError)
                                Text(lang.text("Tout est facultatif. Tu peux changer d’avis dans les paramètres."))
                                    .font(.footnote).foregroundStyle(.secondary)
                            }
                        }.padding(.horizontal, 24).padding(.vertical, 15)
                    }
                }
            }
            .navigationTitle(step == 0 ? "" : lang.text(step == 1 ? "Ville de départ" : "Autorisations"))
            .toolbar(step == 0 ? .hidden : .visible, for: .navigationBar)
            .navigationBarTitleDisplayMode(step == 0 ? .inline : .large)
            .toolbar {
                if step > 0 {
                    ToolbarItem(placement: .topBarLeading) {
                        Button(lang.text("Retour"), systemImage: "chevron.left") { step -= 1 }
                    }
                }
            }
            .safeAreaInset(edge: .bottom) {
                ActionButton(title: lang.text(step == 2 ? "Continuer" : "Suivant"),
                             icon: "arrow.right") {
                    withAnimation(reduced ? nil : .snappy) {
                        if step == 2 && Handbook.current.steps.isEmpty { store.enter() } else { step += 1 }
                    }
                }.padding(.horizontal, 22).padding(.vertical)
            }
    }
}

struct Handbook: Decodable {
    struct Step: Decodable {
        let kind: String
        let title: String
        let body: String
        var icon: String {
            switch kind {
            case "stop": return "mappin.and.ellipse"
            case "arrive": return "clock.badge.checkmark"
            case "line": return "tram.fill"
            default: return "location.north.fill"
            }
        }
    }

    struct Note: Decodable, Identifiable {
        let id: String
        let title: String
        let lines: [String]
    }

    let steps: [Step]
    let notes: [Note]
    var edition: String? { notes.first?.id }

    static let current = bundleData("guide", as: Handbook.self) ?? Handbook(steps: [], notes: [])
}

struct TourPages: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var page = 0
    @State private var starred = false
    var back: (() -> Void)? = nil
    let finish: () -> Void

    private let steps = Handbook.current.steps
    var body: some View {
        let lang = store.language
        let last = page == steps.count - 1
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                ForEach(steps.indices, id: \.self) { i in
                    Capsule().fill(i <= page ? Color.sunflower : Color.secondary.opacity(0.14)).frame(height: 5)
                }
            }.accessibilityHidden(true).padding(.horizontal, 23)
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    let step = steps[page]
                    HStack {
                        Image(systemName: step.icon).font(.system(size: 38, weight: .semibold))
                            .foregroundStyle(Color.nightInk).frame(width: 84, height: 84)
                            .background(Color.sunflower, in: .rect(cornerRadius: 28))
                            .accessibilityHidden(true)
                        Spacer()
                        Text("\(page+1) / \(steps.count)").monospacedDigit().foregroundStyle(.secondary)
                    }
                    Text(lang.text(step.title)).font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
                    Text(lang.text(step.body)).font(.title3).fixedSize(horizontal: false, vertical: true)
                    if step.kind == "stop" {
                        Button { starred.toggle() } label: {
                            HStack {
                                Image(systemName: "tram.fill")
                                Text(store.city.name(lang)).font(.headline)
                                Spacer()
                                Image(systemName: starred ? "star.fill" : "star")
                                    .foregroundStyle(starred ? Color.orange : .accentColor)
                                    .contentTransition(.symbolEffect(.replace))
                            }.padding(.vertical, 8).padding(.horizontal, 4)
                        }
                        .buttonStyle(.glass)
                        .accessibilityLabel(lang.text("Favoris"))
                        .accessibilityAddTraits(starred ? .isSelected : [])
                    }
                }
                .padding(24)
            }.id(page)
        }
        .navigationTitle(lang.text("Découvrir Haltigo"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if page > 0 || back != nil {
                ToolbarItem(placement: .topBarLeading) {
                    Button(lang.text("Retour"), systemImage: "chevron.left") {
                        if page > 0 { page -= 1 } else { back?() }
                    }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button(lang.text("Passer le tutoriel"), systemImage: "xmark", action: finish)
            }
        }
        .safeAreaInset(edge: .bottom) {
            ActionButton(title: lang.text(last ? (back == nil ? "Fermer" : "Ouvrir la carte") : "Suivant"),
                         icon: last ? "checkmark" : "arrow.right") {
                withAnimation(reduced ? nil : .snappy) {
                    if last { finish() } else { page += 1 }
                }
            }.padding(.horizontal, 22).padding(.vertical)
        }
    }
}

struct NewsButton: View {
    @Environment(Dashboard.self) private var store
    @State private var presented = false
    let compact: Bool
    @Environment(\.dynamicTypeSize) private var size
    var body: some View {
        let lang = store.language
        if let latest = Handbook.current.notes.first {
            HStack(spacing: 12) {
                Button { presented = true } label: {
                    HStack(spacing: 12) {
                        if !size.isAccessibilitySize {
                            Image(systemName: "sparkles")
                                .foregroundStyle(.tint)
                        }
                        VStack(alignment: .leading, spacing: 4) {
                            Text(lang.text("Nouveautés")).font(.headline)
                            if compact && !size.isAccessibilitySize {
                                Text(lang.text(latest.title)).font(.subheadline).foregroundStyle(.secondary)
                            }
                        }
                        Spacer(minLength: 0)
                        if !compact { Image(systemName: "chevron.right").foregroundStyle(.secondary) }
                    }.frame(minHeight: 44).contentShape(.rect)
                }.buttonStyle(.plain)
                if compact {
                    Button(lang.text("Fermer"), systemImage: "xmark") { store.markNewsRead() }
                        .labelStyle(.iconOnly).buttonStyle(.glass).controlSize(.large).buttonBorderShape(.circle)
                }
            }
            .padding(compact ? 12 : 0)
            .background(Color.accentColor.opacity(compact ? 0.09 : 0), in: .rect(cornerRadius: 20))
            .sheet(isPresented: $presented, onDismiss: { store.markNewsRead() }) {
                NavigationStack {
                    List {
                        ForEach(Handbook.current.notes) { note in
                            Section(lang.text(note.title)) {
                                ForEach(note.lines, id: \.self) { line in
                                    Text(lang.text(line)).padding(.vertical, 5)
                                }
                            }
                        }
                    }
                    .navigationTitle(lang.text("Nouveautés"))
                    .toolbar { Button(lang.text("Fermer")) { presented = false } }
                }
            }
        }
    }
}
