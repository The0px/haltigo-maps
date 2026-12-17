import SwiftUI

struct DockSlot: Identifiable {
    let id: Page
    let title: String
    let icon: String
    static let entries: [Self] = [
        .init(id: .home, title: "Carte", icon: "map.fill"),
        .init(id: .search, title: "Horaires", icon: "clock.fill"),
        .init(id: .favorites, title: "Favoris", icon: "star.fill"),
        .init(id: .filters, title: "Transports", icon: "slider.horizontal.3")
    ]

    func caption(in language: Language) -> String {
        switch (id, language) {
        case (.filters, .de): language.text("Transport")
        case (.search, .nl): language.text("Départs")
        default: language.text(title)
        }
    }
}

struct TransitDock<Content: View>: View {
    let tab: Page
    @ViewBuilder let content: () -> Content
    @Environment(Dashboard.self) private var store

    private var filterBadge: Text? {
        guard store.filter != Filter() else { return nil }
        if let name = store.filter.line?.name, name.count <= 4 {
            return Text(verbatim: name)
        }
        return Text(Image(systemName: "checkmark"))
    }

    var body: some View {
        TabView(selection: Binding(get: { tab }, set: store.openTab)) {
            ForEach(DockSlot.entries) { entry in
                Tab(value: entry.id) {
                    // Inactive tabs must not mount a second search field or refresh a board.
                    if tab == entry.id {
                        content()
                    }
                } label: {
                    Label(entry.caption(in: store.language), systemImage: entry.icon)
                        .accessibilityLabel(store.language.text(entry.title))
                }
                .badge(entry.id == .filters ? filterBadge : nil)
            }
        }
        .background(Color.panelBase)
        .tabViewStyle(.tabBarOnly)
        // The dock lives in a narrow sheet or sidebar even on a full-size
        // iPad. A regular-width tab strip moves Favorites and Filters into
        // an overflow menu based on the window, not the available pane.
        .environment(\.horizontalSizeClass, .compact)
        .tabBarMinimizeBehavior(.never)
    }
}
