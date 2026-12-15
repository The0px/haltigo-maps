import GoogleMaps
import SwiftUI

@main
struct HaltigoApp: App {
    @State private var store = Dashboard()
    @Environment(\.scenePhase) private var phase
    private let mapReady: Bool

    init() {
        if let key = Bundle.main.object(forInfoDictionaryKey: "GMSApiKey") as? String, key.hasPrefix("AIza") {
            mapReady = GMSServices.provideAPIKey(key)
        } else { mapReady = false }
    }
    var body: some Scene {
        WindowGroup {
            Group {
                if store.welcomed { MapHome(ready: mapReady) }
                else { Welcome() }
            }
            .environment(store)
            .environment(\.locale, store.language.locale)
            .environment(\.timeZone, brusselsTime)
            .onChange(of: phase, initial: true) { _, value in store.setVisible(value == .active) }
            .task(id: phase) {
                while !Task.isCancelled {
                    if phase == .active || store.active { store.pulse() }
                    do { try await Task.sleep(for: .seconds(1)) } catch { break }
                }
            }
        }
    }
}

extension Color {
    static let sunflower = Color(red: 1, green: 0.81, blue: 0.16)
    static let nightInk = Color(red: 0.06, green: 0.09, blue: 0.15)
}

struct Brand: View {
    var size: CGFloat = 40
    var body: some View {
        Image("HaltigoSymbol").resizable().aspectRatio(contentMode: .fit)
            .frame(width: size, height: size)
            .clipShape(RoundedRectangle(cornerRadius: size * 0.27))
            .accessibilityHidden(true)
    }
}

struct ActionButton: View {
    let title: String
    let icon: String
    var enabled = true
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(.headline).frame(maxWidth: .infinity, minHeight: 33)
                .foregroundStyle(Color.nightInk)
        }
        .buttonStyle(.borderedProminent).tint(.sunflower).buttonBorderShape(.roundedRectangle(radius: 18))
        .disabled(!enabled).opacity(enabled ? 1 : 0.55)
    }
}

private struct MapHome: View {
    let ready: Bool
    @Environment(Dashboard.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var typeSize
    private let peek = PresentationDetent.height(215)
    private var detent: Binding<PresentationDetent> {
        Binding(get: {
            switch store.level { case .small: peek; case .middle: .medium; case .large: .large }
        }, set: { value in store.level = value == peek ? .small : value == .medium ? .middle : .large })
    }
    var body: some View {
        GeometryReader { geo in
            let wide = geo.size.width >= 700 || geo.size.height < 425
            let sidebar = min(420, geo.size.width * 0.48)
            // The system sizes a medium sheet from the window. Using the
            // safe content height alone hides the location control and the
            // map provider's attribution behind the floating sheet.
            let half = (geo.size.height + geo.safeAreaInsets.top + geo.safeAreaInsets.bottom) * 0.5
            let bottom = wide ? 0.0 : store.level == .small ? 223 : half + 14
            let guiding = (store.page == .vehicle && store.focus == .driver)
                || store.page == .ride || (store.page == .walking && store.walkStarted)
            let padding = UIEdgeInsets(top: guiding ? 92 : wide ? 8 : 66, left: wide ? sidebar + 20 : 2, bottom: bottom, right: 0)
            ZStack(alignment: .topLeading) {
                if ready {
                    HaltigoMap(store: store, padding: padding).ignoresSafeArea()
                } else {
                    ContentUnavailableView(store.language.text("Carte indisponible"), systemImage: "map").padding(.bottom, bottom)
                }
                VStack(spacing: 10) {
                    if guiding {
                        GuidanceSign().padding(.leading, wide ? sidebar + 14 : 0)
                    } else if !wide { MapHeader() }
                    Spacer()
                    HStack(alignment: .bottom) {
                        Spacer()
                        MapTools(compact: geo.size.height - bottom < 340)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.top, 6)
                .padding(.bottom, bottom + (wide ? 22 : 14))
                .animation(reduced ? nil : .smooth(duration: 0.24), value: store.level)
                if wide {
                    VStack(spacing: 8) {
                        MapHeader()
                        Panel(sidebar: true)
                            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 28))
                            .clipShape(RoundedRectangle(cornerRadius: 28))
                    }
                    .frame(width: sidebar).padding(10)
                }
            }
            .sheet(isPresented: Binding(get: { !wide }, set: { _ in })) {
                Panel(sidebar: false)
                    .environment(store)
                    .presentationDetents([peek, .medium, .large], selection: detent)
                    .presentationDragIndicator(.visible)
                    .presentationBackgroundInteraction(.enabled(upThrough: .medium))
                    .interactiveDismissDisabled()
                    .onAppear { if typeSize.isAccessibilitySize { store.level = .middle } }
            }
        }
    }
}

private struct MapHeader: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        GlassEffectContainer(spacing: 10) {
            HStack(spacing: 10) {
                Button {
                    if store.active { store.home() } else { store.move(.point(store.city.coord, 15.8)); store.home() }
                } label: {
                    HStack(spacing: 9) {
                        Brand(size: 36)
                        VStack(alignment: .leading, spacing: 0) {
                            Text("Haltigo Maps").font(.headline.bold())
                            Text(store.offline ? lang.text("Hors connexion") : store.underground ? lang.text("Dans le tunnel") : store.city.name(lang))
                                .font(.caption.weight(.medium)).foregroundStyle(.secondary)
                        }
                    }.lineLimit(1).minimumScaleFactor(0.7).padding(.leading, 7).padding(.trailing, 15).frame(minHeight: 50)
                }.buttonStyle(.plain).glassEffect(.regular.interactive())
                Spacer(minLength: 0)
                Button { store.show(.alerts, .large) } label: {
                    Image(systemName: "bell").font(.title3).frame(width: 46, height: 46)
                        .overlay(alignment: .topTrailing) {
                            if !store.alerts.isEmpty { Circle().fill(.red).frame(width: 9, height: 9).padding(7) }
                        }
                }.accessibilityLabel(lang.text("Perturbations"))
                    .buttonStyle(.plain).glassEffect(.regular.interactive(), in: .circle)
                Button { store.show(.settings, .large) } label: {
                    Image(systemName: "gearshape").font(.title3).frame(width: 46, height: 46)
                }.accessibilityLabel(lang.text("Paramètres"))
                    .buttonStyle(.plain).glassEffect(.regular.interactive(), in: .circle)
            }
        }
    }
}

private struct MapTools: View {
    let compact: Bool
    @Environment(Dashboard.self) private var store
    private func tool(_ title: String, _ symbol: String, active: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.title3.weight(.semibold))
                .foregroundStyle(active ? Color.accentColor : .primary).frame(width: 46, height: 46)
        }.buttonStyle(.plain).accessibilityLabel(title).glassEffect(.regular.interactive(), in: .circle)
    }
    var body: some View {
        let lang = store.language
        GlassEffectContainer(spacing: 12) {
            VStack(spacing: 10) {
                if store.page == .vehicle || store.page == .ride, store.trackedPosition != nil {
                    tool(lang.text("Suivre sur la carte"), "scope", active: store.focus == .vehicle) { store.followVehicle() }
                } else if store.page == .walking, store.walkStarted, store.focus != .pedestrian {
                    tool(lang.text("Recentrer"), "scope") {
                        store.move(.point(store.position ?? store.center, max(17, store.zoom)), following: .pedestrian)
                    }
                }
                if !compact && store.focus != .driver && !store.active {
                    tool(lang.text("Orienter au nord"), "location.north.line") { store.move(.north) }
                }
                Button {
                    store.preferences.pitch.toggle()
                    if store.focus == .driver { store.focus = .free }
                } label: {
                    Text(store.preferences.pitch ? "2D" : "3D").font(.headline).frame(width: 46, height: 46)
                }.buttonStyle(.plain).glassEffect(.regular.interactive(), in: .circle)
                tool(lang.text("Ma position"), store.focus == .rider ? "location.fill" : "location",
                     active: store.focus == .rider) { store.locate() }
            }
        }
    }
}

private struct GuidanceSign: View {
    @Environment(Dashboard.self) private var store

    var body: some View {
        let lang = store.language
        HStack(spacing: 12) {
            if let walk = store.walking, store.walkStarted {
                let fraction = 1 - min(1, walk.offset / max(1, walk.course.length))
                Image(systemName: "figure.walk").font(.title2).foregroundStyle(.white)
                    .frame(width: 42, height: 42).background(.blue, in: .circle)
                VStack(alignment: .leading, spacing: 3) {
                    Text(store.walkTarget?.name ?? lang.text("À pied")).font(.caption).foregroundStyle(.secondary)
                    if !walk.fresh { Text(lang.text("Recherche du signal GPS…")) }
                    else if let notice = store.notice { Text(notice) }
                    else if walk.walk.cues.indices.contains(walk.cue) {
                        let cue = walk.walk.cues[walk.cue]
                        Text(cue.labels?[lang.rawValue] ?? cue.text)
                    }
                }
                Spacer(minLength: 0)
                Text("\(Int(walk.walk.distance * fraction)) m").font(.subheadline.bold()).monospacedDigit()
            } else if let trip = store.trip {
                let info = trip.display
                let progress = store.progress
                let index = progress?.index ?? info?.index ?? -1
                let label = progress.map {
                    $0.source == .stale ? nil : $0.stopped ? ($0.confirmed ? "À l’arrêt" : "Arrêt estimé") : "Prochain arrêt"
                } ?? info?.stopDescription(at: store.now)
                LineBadge(line: trip.line, badge: trip.badge)
                VStack(alignment: .leading, spacing: 3) {
                    let source = progress?.source.description ?? info?.quality(at: store.now) ?? "Position indisponible"
                    let context = store.underground ? "Dans le tunnel" : source
                    if let label, trip.calls.indices.contains(index) {
                        Text(lang.text(label) + " · " + lang.text(context)).font(.caption).foregroundStyle(.secondary)
                        Text(trip.calls[index].stop.label(lang))
                    } else {
                        Text(lang.text(context))
                    }
                }
                Spacer(minLength: 0)
                if label != nil, trip.calls.indices.contains(index) {
                    let call = trip.calls[index]
                    Text(clock(index == 0 ? call.departure : call.arrival)).monospacedDigit()
                }
            }
        }
        .font(.headline).lineLimit(2).minimumScaleFactor(0.8)
        .padding(.horizontal, 15).frame(maxWidth: 520, minHeight: 65).padding(.vertical, 3)
        .glassEffect(.regular, in: .rect(cornerRadius: 24))
        .accessibilityElement(children: .combine)
    }
}
