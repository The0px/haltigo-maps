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

    static func index(at point: CGPoint, in size: CGSize, translation: CGSize) -> Int? {
        guard size.width.isFinite, size.height.isFinite, size.width >= 1, size.height > 0,
              point.x.isFinite, point.y.isFinite, abs(translation.width) >= abs(translation.height),
              point.y >= -24, point.y <= size.height + 24, point.x >= -14,
              point.x <= size.width + 14 else { return nil }
        return max(0, min(entries.count - 1, Int(point.x / size.width * CGFloat(entries.count))))
    }
}

struct TransitDock: View {
    let tab: Page
    @Environment(Dashboard.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduced
    @GestureState private var hovered: Int?
    @ScaledMetric(relativeTo: .footnote) private var scaled: CGFloat = 56

    var body: some View {
        let entries = DockSlot.entries
        let current = entries.firstIndex(where: { $0.id == tab }) ?? 0
        let highlighted = hovered ?? current
        GeometryReader { geo in
            let slot = geo.size.width / CGFloat(entries.count)
            ZStack(alignment: .leading) {
                Capsule().fill(Color.sunflower.gradient)
                    .overlay { Capsule().strokeBorder(.white.opacity(0.35), lineWidth: 0.8) }
                    .frame(width: slot)
                    .scaleEffect(hovered == nil ? 1 : 1.04)
                    .offset(x: CGFloat(highlighted) * slot)
                    .animation(reduced ? nil : .snappy(duration: 0.21), value: highlighted)
                    .allowsHitTesting(false)
                HStack(spacing: 0) {
                    ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
                        let selected = index == highlighted
                        let label = store.language.text(entry.title)
                        Button { store.openTab(entry.id) } label: {
                            VStack(spacing: 4) {
                                Image(systemName: selected ? entry.icon : entry.icon.replacingOccurrences(of: ".fill", with: ""))
                                    .font(.system(size: 20, weight: selected ? .semibold : .medium))
                                    .contentTransition(.symbolEffect(.replace))
                                    .frame(height: 22)
                                    .overlay(alignment: .topTrailing) {
                                        if entry.id == .filters && store.filter != Filter() {
                                            if let line = store.filter.line?.name, line.count <= 4 {
                                                Text(line).font(.system(size: 10, weight: .bold)).foregroundStyle(.white)
                                                    .padding(.horizontal, 4).frame(height: 15)
                                                    .background(Color.nightInk, in: .capsule)
                                                    .fixedSize().offset(x: 19, y: -4)
                                            } else {
                                                Circle().fill(.blue).frame(width: 7, height: 7).offset(x: 6, y: -1)
                                            }
                                        }
                                    }
                                Text(entry.caption(in: store.language))
                                    .font(.caption.weight(selected ? .bold : .semibold))
                                    .lineLimit(1).minimumScaleFactor(0.7)
                            }
                            .foregroundStyle(selected ? .nightInk : Color.primary)
                            .padding(.horizontal, 3)
                            .frame(width: slot, height: geo.size.height)
                            .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(label)
                        .accessibilityAddTraits(index == current ? .isSelected : [])
                        .accessibilityShowsLargeContentViewer { Label(label, systemImage: entry.icon) }
                    }
                }
            }
            .contentShape(.capsule)
            .highPriorityGesture(
                DragGesture(minimumDistance: 8)
                    .updating($hovered) { value, state, _ in
                        state = DockSlot.index(at: value.location, in: geo.size, translation: value.translation)
                    }
                    .onEnded { value in
                        guard let i = DockSlot.index(at: value.location, in: geo.size, translation: value.translation),
                              i != current else { return }
                        store.openTab(entries[i].id)
                    }
            )
            .sensoryFeedback(.selection, trigger: highlighted)
        }
        .frame(maxWidth: 430)
        .frame(height: min(68, max(55, scaled)))
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .padding(5)
        .glassEffect(.regular, in: .capsule)
        .shadow(color: .black.opacity(0.1), radius: 11, y: 5)
    }
}
