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
            .preferredColorScheme(store.preferences.appearance.scheme)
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
                .font(.body.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 28)
                .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                .foregroundStyle(Color.nightInk)
        }
        .buttonStyle(.borderedProminent).tint(.sunflower).buttonBorderShape(.capsule).controlSize(.regular)
        .frame(minHeight: 46)
        .disabled(!enabled).opacity(enabled ? 1 : 0.55)
    }
}

private struct MapHome: View {
    let ready: Bool
    @Environment(Dashboard.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var vertical
    @State private var toolSize = CGSize.zero
    // Reserve the entire row of tracking actions, including a two-line
    // destination and a delay. A live update must not move the sheet.
    private var peekHeight: CGFloat {
        if store.page == .ride { return typeSize > .large ? 294 : 252 }
        guard store.page == .vehicle else { return 212 }
        return typeSize > .large ? 294 : 274
    }
    private var peek: PresentationDetent { .height(peekHeight) }
    // Give the map the space left by the two fields, time controls and the native tab bar.
    // The expanded planner and larger text sizes still scroll independently.
    private func panelHeight(bottomInset: CGFloat) -> CGFloat? {
        // Keep both stop selectors and the boarding action visible together.
        if store.page == .vehicle && typeSize <= .xLarge { return typeSize > .large ? 508 : 484 }
        guard store.page == .home, typeSize <= .xxLarge else { return nil }
        let textSpace: CGFloat = typeSize == .xxLarge ? 42 : typeSize == .xLarge ? 20 : 0
        // The tab bar floats over the bottom of the sheet on phones without
        // a home indicator. Keep the whole Plan button above its scroll edge.
        let dockSpace = max(0, 16 - bottomInset)
        return (store.offersDirectWalk ? 378 : 324) + textSpace + dockSpace
    }
    private func selection(middle: PresentationDetent) -> Binding<PresentationDetent> {
        Binding(get: {
            switch store.level { case .small: peek; case .middle: middle; case .large: .large }
        }, set: { value in store.level = value == peek ? .small : value == middle ? .middle : .large })
    }
    var body: some View {
        GeometryReader { geo in
            let layout = PassengerLayout(geo, short: vertical == .compact)
            let guiding = store.page == .ride || (store.page == .walking && store.walkStarted)
            let half = (geo.size.height + geo.safeAreaInsets.top + geo.safeAreaInsets.bottom) * 0.5
            let panel = panelHeight(bottomInset: geo.safeAreaInsets.bottom)
            let middle = panel.map { PresentationDetent.height($0) } ?? .medium
            let covered = store.level == .small ? peekHeight : (panel ?? half)
            let bottom = layout.divided ? layout.bottom : min(covered + 16, max(0, geo.size.height - 155))
            let padding = UIEdgeInsets(top: guiding ? 86 : layout.side ? 8 : 68,
                                       left: layout.leading, bottom: bottom, right: 0)
            let toolsBottom = bottom + (layout.side ? 22 : 14)
            let window = geo.frame(in: .global)
            // Otherwise a wide strip of controls sits right on the tracked
            // vehicle when its details are open on a short phone.
            let sharedHeader = !layout.side && store.page == .vehicle &&
                geo.size.width >= 364 && geo.size.height - bottom < 250
            let toolFrame = sharedHeader ? CGRect.zero : CGRect(x: window.maxX - toolSize.width - 12,
                                   y: window.maxY - toolSize.height - toolsBottom,
                                   width: toolSize.width, height: toolSize.height)
            ZStack(alignment: .topLeading) {
                if ready {
                    HaltigoMap(store: store, padding: padding,
                               viewportSize: CGSize(width: geo.size.width - layout.leading,
                                                    height: geo.size.height - layout.bottom),
                               tools: toolFrame)
                        .overlay(alignment: .top) { MapStatusEdge(height: geo.safeAreaInsets.top) }
                        .ignoresSafeArea()
                } else {
                    ContentUnavailableView(store.language.text("Carte indisponible"), systemImage: "map").padding(.bottom, bottom)
                }
                VStack(spacing: 8) {
                    if guiding {
                        GuidanceSign()
                    } else if !layout.side { MapHeader(includesTools: sharedHeader) }
                    Spacer(minLength: 0)
                    HStack(alignment: .bottom, spacing: 8) {
                        if store.showLocationHelp && !guiding {
                            LocationMessage(onMap: true)
                                .frame(maxWidth: 315)
                                .background(Color.panelBase, in: .rect(cornerRadius: 22))
                                .padding(.bottom, 24)
                        }
                        Spacer(minLength: 0)
                        if !sharedHeader {
                            MapTools(compact: geo.size.height - bottom < 324 && !store.showLocationHelp)
                                .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                                .padding(3).floatingSurface(in: .capsule)
                                .onGeometryChange(for: CGSize.self) { $0.size } action: { toolSize = $0 }
                        }
                    }
                }
                .opacity(!layout.divided && store.level == .large ? 0 : 1)
                .accessibilityHidden(!layout.divided && store.level == .large)
                .allowsHitTesting(layout.divided || store.level != .large)
                .padding(.leading, layout.leading)
                .padding(.horizontal, 12)
                .padding(.top, 6)
                .padding(.bottom, toolsBottom)
                .animation(reduced || layout.divided ? nil : .smooth(duration: 0.24), value: store.level)
                if layout.divided {
                    VStack(spacing: 9) {
                        if layout.side && (store.page != .search || geo.size.height >= 490) { MapHeader() }
                        Panel(sidebar: true, compact: layout.panel.height < 740, shortPane: layout.panel.height < 500)
                            .background(Color.panelBase)
                            .clipShape(.rect(cornerRadius: 25))
                            .shadow(color: .black.opacity(0.13), radius: 11, y: 3)
                    }
                    .frame(width: layout.panel.width, height: layout.panel.height)
                    .position(x: layout.panel.midX, y: layout.panel.midY)
                }
            }
            .sheet(isPresented: Binding(get: { !layout.divided }, set: { _ in })) {
                Panel(sidebar: false, compact: geo.size.height < 560)
                    .environment(store)
                    .preferredColorScheme(store.preferences.appearance.scheme)
                    .presentationBackground(Color.panelBase)
                    .presentationDetents([peek, middle, .large], selection: selection(middle: middle))
                    .presentationDragIndicator(.visible)
                    .presentationBackgroundInteraction(.enabled(upThrough: middle))
                    .interactiveDismissDisabled()
                    .onAppear { if typeSize.isAccessibilitySize && store.page == .home { store.level = .large } }
            }
        }
    }
}

/// A window can cover one display, span a fold, or be resized while the
/// passenger is interacting. Use the actual reserved strip and margins.
struct ReadingPanes {
    let first: CGRect
    let second: CGRect
    let stacked: Bool

    init?(_ geometry: GeometryProxy) {
        #if compiler(>=6.4)
        if #available(iOS 27.1, *), let region = geometry.reservedRegions(kind: .division).first {
            let frame = region.frame, inset = region.margins
            let w = geometry.size.width, h = geometry.size.height
            stacked = frame.width > frame.height
            if stacked {
                let edge = frame.maxY + inset.bottom
                first = CGRect(x: 0, y: 0, width: w, height: max(0, frame.minY - inset.top))
                second = CGRect(x: 0, y: edge, width: w, height: max(0, h - edge))
            } else {
                let edge = frame.maxX + inset.trailing
                first = CGRect(x: 0, y: 0, width: max(0, frame.minX - inset.leading), height: h)
                second = CGRect(x: edge, y: 0, width: max(0, w - edge), height: h)
            }
            guard first.width >= 260, second.width >= 240, first.height >= 150, second.height >= 170 else { return nil }
            return
        }
        #endif
        return nil
    }
}

// One map survives resizing. Only the passenger panel moves when the system
// exposes a hinge. Keep both controls and the map camera clear of the joint.
struct PassengerLayout {
    var panel = CGRect.zero
    var leading: CGFloat = 0
    var bottom: CGFloat = 0
    var side: Bool { leading > 0 }
    var divided: Bool { side || bottom > 0 }
    init(_ geometry: GeometryProxy, short: Bool) {
        let w = geometry.size.width, h = geometry.size.height
        var width = min(420, max(302, w * 0.47))
        var sidebar = w >= 640 || (w >= 530 && short)
        if let panes = ReadingPanes(geometry) {
            if panes.stacked {
                let paneWidth = min(660, w - 20)
                panel = CGRect(x: (w - paneWidth) / 2, y: panes.second.minY + 6,
                               width: paneWidth, height: panes.second.height - 14)
                bottom = h - panes.first.maxY
                return
            }
            width = min(440, panes.first.width - 16)
            leading = panes.second.minX
            sidebar = true
        }
        if sidebar {
            panel = CGRect(x: 10, y: 8, width: width, height: max(0, h - 16))
            leading = max(leading, width + 20)
        }
    }
}

private struct MapHeader: View {
    var includesTools = false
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
        HStack(spacing: 2) {
            Button {
                if store.active { store.home() } else { store.move(.point(store.city.coord, 15.8)); store.home() }
            } label: {
                if includesTools {
                    Brand(size: 32).frame(width: 44, height: 44).contentShape(.rect)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(lang.text("Retour à la carte"))
                } else {
                    HStack(spacing: 9) {
                        Brand(size: 36)
                        VStack(alignment: .leading, spacing: 0) {
                            HStack(alignment: .firstTextBaseline, spacing: 3) {
                                Text("Haltigo").font(.title3.bold())
                                Text("Maps").font(.title3.weight(.medium)).foregroundStyle(.secondary)
                            }
                            .tracking(-0.65).accessibilityElement(children: .combine)
                            Text(subtitle).font(.caption.weight(.medium)).foregroundStyle(.secondary)
                        }
                    }
                    .lineLimit(1).minimumScaleFactor(0.79)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .contentShape(.rect)
                }
            }
            if includesTools {
                Spacer(minLength: 0)
                MapTools(compact: true)
                Spacer(minLength: 0)
            }
            Button { store.show(.alerts, .large) } label: {
                Image(systemName: "bell").frame(width: 44, height: 44)
                    .overlay(alignment: .topTrailing) {
                        if !store.alerts.isEmpty {
                            Circle().fill(.red).frame(width: 9, height: 9).padding(6)
                        }
                    }.contentShape(.circle)
            }.accessibilityLabel(lang.text("Perturbations"))
            Button { store.show(.settings, .large) } label: {
                Image(systemName: "gearshape").frame(width: 44, height: 44).contentShape(.circle)
            }.accessibilityLabel(lang.text("Paramètres"))
        }
        .buttonStyle(.plain).font(.title3.weight(.medium))
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .padding(.leading, 10).padding(.trailing, 6).padding(.vertical, 6)
        .frame(maxWidth: 540)
        .floatingSurface(in: .rect(cornerRadius: 24))
    }
}

private struct MapTools: View {
    let compact: Bool
    @Environment(Dashboard.self) private var store
    private func tool(_ title: String, _ symbol: String, active: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.title3.weight(.semibold))
                .foregroundStyle(active ? Color.accentColor : .primary).frame(width: 44, height: 44).contentShape(.rect)
        }.buttonStyle(.plain).accessibilityLabel(title)
            .accessibilityAddTraits(active ? .isSelected : [])
    }
    var body: some View {
        let lang = store.language
        let layout = compact ? AnyLayout(HStackLayout(spacing: 2)) : AnyLayout(VStackLayout(spacing: 2))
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
                }
            }
            Button { store.preferences.pitch.toggle() } label: {
                Text(store.preferences.pitch ? "2D" : "3D").font(.subheadline.bold())
                    .frame(width: 44, height: 44).contentShape(.rect)
            }.buttonStyle(.plain)
            tool(lang.text("Ma position"), store.focus == .rider ? "dot.scope" : "scope",
                 active: store.focus == .rider) { store.locate() }
                .accessibilityValue(lang.text(store.locationStatus.message))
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
                        let caption = store.underground ? Array(sign.caption.prefix(1)) + ["Dans le tunnel"] : sign.caption
                        Text(caption.map { lang.text($0) }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                        Text(sign.stop.onBoardName(lang))
                    } else {
                        Text(lang.text(store.underground ? "Dans le tunnel" : source))
                    }
                }
                Spacer(minLength: 0)
                if let clock = sign?.displayedTime { Text(clock).monospacedDigit().fixedSize() }
            }
        }
        .font(.headline).lineLimit(2).minimumScaleFactor(0.8)
        .padding(.horizontal, 15).frame(maxWidth: 520, minHeight: 65).padding(.vertical, 3)
        .background(Color.panelBase, in: .rect(cornerRadius: 22))
        .shadow(color: .black.opacity(0.10), radius: 8, y: 3)
        .accessibilityElement(children: .combine)
    }
}
