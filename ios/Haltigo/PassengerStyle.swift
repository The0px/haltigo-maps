import SwiftUI

enum AppAppearance: String, CaseIterable, Identifiable {
    case system, light, dark
    var id: String { rawValue }
    var title: String {
        switch self { case .system: "Système"; case .light: "Clair"; case .dark: "Sombre" }
    }
    var scheme: ColorScheme? {
        switch self { case .system: nil; case .light: .light; case .dark: .dark }
    }
}

extension Color {
    // Opaque system colours also work in sheets, increased contrast and dark mode.
    static let panelBase = Color(uiColor: .systemBackground)
    static let panelTile = Color(uiColor: .secondarySystemBackground)
    static let accentTile = Color.panelBase.mix(with: .accentColor, by: 0.13)
    static let selectionTile = Color.panelBase.mix(with: .sunflower, by: 0.23)
}

private struct FloatingSurface<S: Shape>: ViewModifier {
    let shape: S
    @Environment(\.accessibilityReduceTransparency) private var reduced
    @Environment(\.colorSchemeContrast) private var contrast
    @ViewBuilder func body(content: Content) -> some View {
        if reduced || contrast == .increased {
            content.background(Color.panelBase, in: shape)
                .overlay(shape.stroke(.primary.opacity(0.18), lineWidth: 1).allowsHitTesting(false))
        } else {
            // One material for a whole group of controls. Never put a layer
            // of glass over a second layer or behind a scrolling timetable.
            content.glassEffect(.regular.tint(Color.panelBase.opacity(0.76)), in: shape)
        }
    }
}

/// Protect the clock and system symbols from bright streets or dark labels.
struct MapStatusEdge: View {
    let height: CGFloat
    @Environment(\.accessibilityReduceTransparency) private var reduced
    var body: some View {
        if height > 0 {
            LinearGradient(stops: [
                .init(color: .panelBase, location: 0),
                .init(color: .panelBase.opacity(reduced ? 1 : 0.85), location: 0.68),
                .init(color: .panelBase.opacity(0), location: 1)
            ], startPoint: .top, endPoint: .bottom)
            .frame(height: height + 6)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }
}

extension View {
    func floatingSurface<S: Shape>(in shape: S) -> some View {
        modifier(FloatingSurface(shape: shape))
    }

    /// Keep a full-size hit area even for small secondary actions.
    func panelButton() -> some View {
        buttonStyle(.bordered).buttonBorderShape(.capsule)
            .controlSize(.regular).frame(minHeight: 44)
    }
}

struct AppearancePicker: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var size
    var body: some View {
        @Bindable var store = store
        let lang = store.language
        let picker = Picker(lang.text("Thème"), selection: $store.preferences.appearance) {
            ForEach(AppAppearance.allCases) { choice in
                Text(lang.text(choice.title)).tag(choice)
            }
        }.accessibilityIdentifier("appearance")
        VStack(alignment: .leading, spacing: 9) {
            Label(lang.text("Apparence"), systemImage: "circle.lefthalf.filled")
                .font(.headline).accessibilityAddTraits(.isHeader)
            if size > .xxLarge { picker.pickerStyle(.menu).frame(minHeight: 44) }
            else { picker.pickerStyle(.segmented) }
        }
        .padding(.bottom, 4)
    }
}
