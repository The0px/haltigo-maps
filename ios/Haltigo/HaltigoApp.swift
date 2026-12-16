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
            .onChange(of: phase, initial: true) { _, value in
                if value != .inactive { store.setVisible(value == .active) }
            }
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
    static let onTime = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark ? .systemMint : UIColor(red: 0.01, green: 0.38, blue: 0.22, alpha: 1)
    })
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
        .buttonStyle(.glassProminent).tint(.sunflower).buttonBorderShape(.capsule).controlSize(.large)
        .disabled(!enabled).opacity(enabled ? 1 : 0.55)
    }
}

private struct MapHome: View {
    let ready: Bool
    @Environment(Dashboard.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var vertical
    private let peek = PresentationDetent.height(232)
    // Give the map the space left by the two fields, time controls and the native tab bar.
    // The expanded planner and larger text sizes still scroll independently.
    private var plannerHeight: CGFloat? {
        guard store.page == .home, typeSize <= .large else { return nil }
        return store.offersDirectWalk ? 407 : 343
    }
    private var middle: PresentationDetent { plannerHeight.map { .height($0) } ?? .medium }
    private var detent: Binding<PresentationDetent> {
        Binding(get: {
            switch store.level { case .small: peek; case .middle: middle; case .large: .large }
        }, set: { value in store.level = value == peek ? .small : value == middle ? .middle : .large })
    }
    var body: some View {
        GeometryReader { geo in
            let wide = geo.size.width >= 640 || (geo.size.width >= 530 && (vertical == .compact || geo.size.height < 440))
            let sidebar = min(420, max(302, geo.size.width * 0.47))
            // The system sizes a medium sheet from the window. Using the
            // safe content height alone hides the location control and the
            // map provider's attribution behind the floating sheet.
            let half = (geo.size.height + geo.safeAreaInsets.top + geo.safeAreaInsets.bottom) * 0.5
            let bottom = wide ? 0.0 : store.level == .small ? 241 : (plannerHeight.map { $0 + geo.safeAreaInsets.bottom } ?? half) + 14
            let guiding = store.page == .ride || (store.page == .walking && store.walkStarted)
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
                        if store.showLocationHelp && !guiding {
                            LocationMessage(onMap: true)
                                .frame(maxWidth: 315)
                                .glassEffect(.regular, in: .rect(cornerRadius: 22))
                                .padding(.leading, wide ? sidebar + 12 : 0).padding(.bottom, 30)
                        }
                        Spacer(minLength: 0)
                        MapTools(compact: geo.size.height - bottom < 336 && !store.showLocationHelp)
                            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.top, 6)
                .padding(.bottom, bottom + (wide ? 22 : 14))
                .animation(reduced ? nil : .smooth(duration: 0.24), value: store.level)
                if wide {
                    VStack(spacing: 8) {
                        if store.page != .search || geo.size.height >= 490 { MapHeader() }
                        Panel(sidebar: true, compact: geo.size.height < 740)
                            .clipShape(.rect(cornerRadius: 28))
                            .glassEffect(.regular, in: .rect(cornerRadius: 28))
                    }
                    .frame(width: sidebar).padding(10)
                }
            }
            .sheet(isPresented: Binding(get: { !wide }, set: { _ in })) {
                Panel(sidebar: false)
                    .environment(store)
                    .presentationDetents([peek, middle, .large], selection: detent)
                    .presentationDragIndicator(.visible)
                    .presentationBackgroundInteraction(.enabled(upThrough: middle))
                    .interactiveDismissDisabled()
                    .onAppear { if typeSize.isAccessibilitySize && store.page == .home { store.level = .large } }
            }
        }
    }
}

private struct MapHeader: View {
    @Environment(Dashboard.self) private var store

    private var subtitle: String {
        let lang = store.language
        if store.offline { return lang.text("Hors connexion") }
        if store.underground { return lang.text("Dans le tunnel") }
        if store.page == .vehicle, let trip = store.trip {
            return store.focus == .vehicle ? lang.text("Ligne") + " " + trip.line.name : lang.text("Vue libre")
        }
        return store.city.name(lang)
    }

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
                            HStack(spacing: 3) {
                                Text("Haltigo").font(.title3.bold())
                                Text("Maps").font(.title3.weight(.medium)).foregroundStyle(.secondary)
                            }.tracking(-0.65).accessibilityElement(children: .combine)
                            Text(subtitle)
                                .font(.caption.weight(.medium)).foregroundStyle(.secondary)
                        }
                    }.lineLimit(1).minimumScaleFactor(0.7).padding(.leading, 7).padding(.trailing, 15).frame(minHeight: 50)
                }.buttonStyle(.plain).glassEffect(.regular.interactive())
                .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                Spacer(minLength: 0)
                Button { store.show(.alerts, .large) } label: {
                    Image(systemName: "bell").font(.title3).frame(width: 46, height: 46)
                        .overlay(alignment: .topTrailing) {
                            if !store.alerts.isEmpty { Circle().fill(.red).frame(width: 9, height: 9).padding(7) }
                        }
                }.accessibilityLabel(lang.text("Perturbations")).dynamicTypeSize(...DynamicTypeSize.xxLarge)
                    .buttonStyle(.plain).glassEffect(.regular.interactive(), in: .circle)
                Button { store.show(.settings, .large) } label: {
                    Image(systemName: "gearshape").font(.title3).frame(width: 46, height: 46)
                }.accessibilityLabel(lang.text("Paramètres")).dynamicTypeSize(...DynamicTypeSize.xxLarge)
                    .buttonStyle(.plain).glassEffect(.regular.interactive(), in: .circle)
            }
        }
    }
}

private struct MapTools: View {
    let compact: Bool
    @Namespace private var glass
    @Environment(Dashboard.self) private var store
    private func tool(_ title: String, _ symbol: String, active: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.title3.weight(.semibold))
                .foregroundStyle(active ? Color.accentColor : .primary).frame(width: 46, height: 46)
        }.buttonStyle(.plain).accessibilityLabel(title)
            .accessibilityAddTraits(active ? .isSelected : [])
            .glassEffect(.regular.interactive(), in: .circle)
    }
    var body: some View {
        let lang = store.language
        let layout = compact ? AnyLayout(HStackLayout(spacing: 10)) : AnyLayout(VStackLayout(spacing: 10))
        GlassEffectContainer(spacing: 6) {
            layout {
                if store.page == .vehicle || store.page == .ride, store.trackedPosition != nil {
                    tool(lang.text("Suivre sur la carte"), "binoculars.fill", active: store.focus == .vehicle) { store.followVehicle() }
                } else if store.page == .walking, store.walkStarted, store.focus != .pedestrian {
                    tool(lang.text("Recentrer"), "scope") {
                        store.move(.point(store.position ?? store.center, max(17, store.zoom)), following: .pedestrian)
                    }
                }
                if !store.active {
                    tool(lang.text(store.headingUp ? "Orienter au nord" : "Dans le sens de la marche"),
                         store.headingUp ? "location.north.fill" : "location.north.line", active: store.headingUp) {
                        store.toggleBearing()
                    }.glassEffectID("compass", in: glass)
                }
                Button {
                    store.preferences.pitch.toggle()
                } label: {
                    Text(store.preferences.pitch ? "2D" : "3D").font(.headline).frame(width: 46, height: 46)
                }.buttonStyle(.plain).glassEffect(.regular.interactive(), in: .circle)
                    .glassEffectID("pitch", in: glass)
                tool(lang.text("Ma position"), store.focus == .rider ? "dot.scope" : "scope",
                     active: store.focus == .rider) { store.locate() }
                    .glassEffectID("position", in: glass)
                    .accessibilityValue(lang.text(store.locationStatus.message))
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
                let cue = walk.walk.cues.indices.contains(walk.cue) ? walk.walk.cues[walk.cue] : nil
                let symbol = (walk.fresh && store.notice == nil) ? cue?.symbol : nil
                Image(systemName: symbol ?? "figure.walk").font(.title2).foregroundStyle(.white)
                    .frame(width: 42, height: 42).background(.blue, in: .circle)
                VStack(alignment: .leading, spacing: 3) {
                    Text(store.walkTarget?.name ?? lang.text("À pied")).font(.caption).foregroundStyle(.secondary)
                    if !walk.fresh { Text(lang.text(store.walkSignal)) }
                    else if let notice = store.notice { Text(notice) }
                    else if let cue {
                        Text(cue.labels?[lang.rawValue] ?? cue.text)
                    }
                }
                Spacer(minLength: 0)
                Text("\(Int(walk.walk.distance * fraction)) m").font(.subheadline.bold()).monospacedDigit()
            } else if let trip = store.trip {
                let info = trip.display
                let progress = store.progress
                let sign = trip.stopSign(at: store.now, progress: progress, destination: store.ride?.to)
                LineBadge(line: trip.line, badge: trip.badge)
                VStack(alignment: .leading, spacing: 3) {
                    let source = progress?.source.description ?? info?.quality(at: store.now) ?? "Position indisponible"
                    if let sign {
                        let caption = store.underground ? ["Dans le tunnel"] : sign.caption
                        Text(caption.map { lang.text($0) }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                        Text(sign.stop.label(lang))
                    } else {
                        Text(lang.text(store.underground ? "Dans le tunnel" : source))
                    }
                }
                Spacer(minLength: 0)
                if let sign { Text(clock(sign.at)).monospacedDigit() }
            }
        }
        .font(.headline).lineLimit(2).minimumScaleFactor(0.8)
        .padding(.horizontal, 15).frame(maxWidth: 520, minHeight: 65).padding(.vertical, 3)
        .glassEffect(.regular, in: .rect(cornerRadius: 24))
        .accessibilityElement(children: .combine)
    }
}
