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

/// Keep the same exercise alive as the window changes size. A wide display
/// gives instructions and controls their own columns with a common top edge.
private struct GuideColumns<Intro: View, Practice: View>: View {
    @Environment(\.dynamicTypeSize) private var size
    var separate = false
    var exercise = false
    @ViewBuilder let intro: () -> Intro
    @ViewBuilder let practice: () -> Practice

    var body: some View {
        GeometryReader { geo in
            let sideBySide = !separate && geo.size.width >= 612 && size <= .xLarge
            // Results grow below the pressed control. On a wide or
            // divided display the card's origin must stay put as they appear.
            let paired = sideBySide || separate
            let top = exercise && paired ? max(0, (geo.size.height - 340) / 2) : 0
            let layout = sideBySide ? AnyLayout(HStackLayout(alignment: .top, spacing: 28))
                : AnyLayout(VStackLayout(alignment: .leading, spacing: 18))
            ScrollView {
                layout {
                    if !separate {
                        VStack(alignment: .leading, spacing: 16) { intro() }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .frame(width: sideBySide ? min(300, (geo.size.width - 68) * 0.46) : nil, alignment: .leading)
                    }
                    VStack(alignment: .leading, spacing: 14) { practice() }
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.horizontal, 20).padding(.vertical, 16)
                .padding(.top, top)
                .frame(maxWidth: sideBySide ? 740 : 560, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .defaultScrollAnchor(paired && !exercise ? .center : .top, for: .alignment)
            .scrollBounceBehavior(.basedOnSize)
        }
    }
}

struct Welcome: View {
    @Environment(Dashboard.self) private var store
    @State private var step = 0
    @State private var animateGreeting = true
    @State private var choiceIndex = 0
    @State private var page = 0
    var replay: (() -> Void)?

    private var touring: Bool { (step == 3 || replay != nil) && !Handbook.current.steps.isEmpty }
    private var identity: some View {
        let lang = store.language
        return VStack(alignment: .leading, spacing: 16) {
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
            if step > 0 || touring {
                Image(decorative: "Belgium").resizable().scaledToFit().clipShape(.rect(cornerRadius: 28))
            }
        }
    }

    private func companion(stacked: Bool) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                if touring {
                    if !stacked { identity }
                    LessonIntro(index: page)
                } else {
                    identity
                    GuideProgress(index: step, count: 3)
                }
            }
            .frame(maxWidth: stacked ? 480 : 380, alignment: .leading)
            .padding(.horizontal, 24).padding(.vertical, 16).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.center, for: .alignment)
        .scrollBounceBehavior(.basedOnSize)
    }

    @Environment(\.dynamicTypeSize) private var type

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
        GeometryReader { geo in
            let panes = ReadingPanes(geo)
            let task = panes?.second ?? CGRect(origin: .zero, size: geo.size)
            // Keep the example and its action within the same reading area
            // on a large flat display. A physical split takes precedence.
            let framed = panes == nil && task.width >= 748 && task.height >= 730
            let height = framed ? min(task.height - 70, type > .xLarge ? 780 : 590) : task.height
            ZStack(alignment: .topLeading) {
                if let panes {
                    companion(stacked: panes.stacked)
                        .frame(width: panes.first.width, height: panes.first.height)
                        .position(x: panes.first.midX, y: panes.first.midY)
                }
                NavigationStack {
                    if touring {
                        TourPages(page: $page, separate: panes != nil, back: replay == nil ? { step = 2 } : nil) {
                            if let replay { replay() } else { store.enter() }
                        }
                    } else {
                        setup(separate: panes != nil)
                    }
                }
                .frame(width: min(700, task.width), height: height)
                .background(Color.panelBase)
                .clipShape(.rect(cornerRadius: framed ? 30 : 0))
                .shadow(color: .black.opacity(framed ? 0.1 : 0), radius: 22, y: 7)
                .position(x: task.midX, y: task.midY)
            }
            .background((framed ? Color.panelTile : Color.panelBase).ignoresSafeArea())
        }
        .background(Color.panelBase)
    }

    @ViewBuilder private var locationAction: some View {
        if store.gps.denied { LocationMessage() }
        else {
            Button { store.gps.request() } label: {
                Label(store.language.text(store.gps.allowed ? "Localisation activée" : "Autoriser la localisation"),
                      systemImage: store.gps.allowed ? "checkmark" : "location")
            }
            .panelButton().disabled(store.gps.allowed)
        }
    }

    private var permissions: some View {
        let lang = store.language
        let location = tip("location.fill", lang.text("Ma position"),
                           lang.text("Repère les arrêts proches et suis le trajet, même écran verrouillé."))
        let alerts = tip("bell.badge", lang.text("Notifications"),
                         lang.text("Un rappel à chaque arrêt pendant le trajet que tu démarres."))
        let notificationAction = Button { store.enableAlerts() } label: {
            Label(lang.text(store.preferences.alerts ? "Notifications activées" : "Activer les notifications"),
                  systemImage: store.preferences.alerts ? "checkmark" : "bell")
        }.panelButton().disabled(store.preferences.alerts || store.notificationError)
        return GeometryReader { geo in
            let wide = geo.size.width >= 612 && type <= .xLarge
            ScrollView {
                VStack(alignment: .leading, spacing: 15) {
                    NoticeLinks(lang: lang)
                    if wide {
                        Grid(alignment: .topLeading, horizontalSpacing: 24, verticalSpacing: 12) {
                            GridRow { location; alerts }
                            GridRow { locationAction; notificationAction }
                        }
                    } else {
                        location
                        locationAction
                        Divider().padding(.vertical, 6)
                        alerts
                        notificationAction
                    }
                    Text(lang.text("Tout est facultatif. Tu peux changer d’avis dans les paramètres."))
                        .font(.footnote).foregroundStyle(.secondary)
                }
                .padding(20).frame(maxWidth: wide ? 740 : 560).frame(maxWidth: .infinity)
            }
            .defaultScrollAnchor(wide ? .center : .top, for: .alignment)
            .scrollBounceBehavior(.basedOnSize)
        }
    }

    private func setup(separate: Bool) -> some View {
        let lang = store.language
        return VStack(alignment: .leading, spacing: 14) {
            if !separate {
                GuideProgress(index: step, count: 3).padding(.horizontal, 22).padding(.top, 8)
            }
            if step == 1 {
                List {
                    Section {
                        Label(lang.text("La carte s’ouvrira ici. Tu peux modifier ce choix dans les paramètres."), systemImage: "map.fill")
                            .font(.subheadline).foregroundStyle(.secondary)
                    }
                    CityPicker()
                }
                .contentMargins(.top, 12)
                .scrollEdgeEffectStyle(.hard, for: .all)
                .scrollContentBackground(.hidden)
                .background(Color.panelTile)
            } else if step == 0 {
                GuideColumns(separate: separate) {
                    identity
                } practice: {
                    VStack(alignment: .leading, spacing: 9) {
                        if let greeting = Handbook.current.greeting, !greeting.words.isEmpty {
                            LanguageGreeting(art: greeting, language: lang, playing: $animateGreeting)
                                .id(choiceIndex)
                        } else {
                            Text(lang.text("Choisis ta langue")).font(.headline)
                        }
                        ForEach(Language.allCases) { choice in
                            Button { animateGreeting = false; choiceIndex += 1; store.selectLanguage(choice) } label: {
                                HStack {
                                    Text(choice.name).font(.body.weight(.medium))
                                    Spacer()
                                    Image(systemName: lang == choice ? "checkmark.circle.fill" : "circle")
                                        .foregroundStyle(lang == choice ? Color.accentColor : Color.secondary)
                                }
                                .padding(.horizontal, 16).frame(minHeight: 52)
                                .background(lang == choice ? Color.accentColor.opacity(0.09) : Color.secondary.opacity(0.08), in: .rect(cornerRadius: 18))
                                .contentShape(.rect)
                            }.buttonStyle(.plain).accessibilityAddTraits(lang == choice ? .isSelected : [])
                        }
                    }
                }
            } else {
                permissions
            }
        }
        .navigationTitle(step == 0 ? "" : lang.text(step == 1 ? "Ville de départ" : "Autorisations"))
        .toolbar(step == 0 ? .hidden : .visible, for: .navigationBar)
        .navigationBarTitleDisplayMode(.inline)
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
                if step == 2 && Handbook.current.steps.isEmpty { store.enter() } else { step += 1 }
            }.frame(maxWidth: 520).padding(.horizontal, 22).padding(.vertical, 10)
                .frame(maxWidth: .infinity).background(Color.panelBase)
        }
    }
}

struct Handbook: Decodable {
    struct Step: Decodable {
        let kind: String
        let title: String
        let body: String
    }

    struct Note: Decodable, Identifiable {
        let id: String
        let title: String
        let lines: [String]
    }

    let steps: [Step]
    let notes: [Note]
    var greeting: Greeting?
    var info: [RiderInformation]?
    func information(_ lang: Language) -> RiderInformation? { info?.first { $0.lang == lang } }
    var edition: String? { notes.first?.id }

    static let current = bundleData("guide", as: Handbook.self) ?? Handbook(steps: [], notes: [])
}

private struct LessonIntro: View {
    @Environment(Dashboard.self) private var store
    let index: Int
    var body: some View {
        let steps = Handbook.current.steps
        let lang = store.language
        VStack(alignment: .leading, spacing: 16) {
            GuideProgress(index: index, count: steps.count)
            Text(lang.text(steps[index].title)).font(.title.bold()).accessibilityAddTraits(.isHeader)
            Text(lang.text(steps[index].body)).font(.body).lineSpacing(3)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct TourPages: View {
    @Environment(Dashboard.self) private var store
    @Binding var page: Int
    let separate: Bool
    var back: (() -> Void)? = nil
    let finish: () -> Void

    private let steps = Handbook.current.steps
    var body: some View {
        let lang = store.language
        let last = page == steps.count - 1
        let step = steps[page]
        GuideColumns(separate: separate, exercise: true) {
            LessonIntro(index: page)
        } practice: {
            GuideExample(kind: step.kind)
        }.id(page)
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
                if last { finish() } else { page += 1 }
            }.frame(maxWidth: 520).padding(.horizontal, 20).padding(.vertical, 10)
                .background(Color.panelBase)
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
                        .labelStyle(.iconOnly).buttonStyle(.bordered).buttonBorderShape(.circle).frame(minWidth: 44, minHeight: 44)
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
