import SwiftUI

/// The compact sheet, the side panel and a plan opened from a stop share one draft.
struct PlannerPanel: View {
    @Environment(Dashboard.self) private var store
    var collapsed = false
    var showsFilters = true
    var body: some View {
        let lang = store.language
        let from = store.resolvedOrigin
        let to = store.destination
        let enabled = !store.busy && store.pendingMetro == nil
        VStack(alignment: .leading, spacing: 12) {
            RouteFields()
            if !collapsed {
                if store.useLocation && store.position == nil && store.problem != "Localisation désactivée" {
                    LocationMessage()
                }
                ScheduleButtons()
                ActionButton(title: lang.text("Calculer l’itinéraire"), icon: "arrow.turn.up.right", enabled: enabled) {
                    if from == nil { store.choose(.departure) }
                    else if to == nil { store.choose(.arrival) }
                    else { store.plan() }
                }
                .overlay(alignment: .trailing) {
                    if store.busy && store.page == .home { ProgressView().padding(.trailing, 22) }
                }
                if let from, let to, store.offersDirectWalk {
                    Button { store.previewWalk(from: from, to: to) } label: {
                        Label(lang.text("Tout à pied"), systemImage: "figure.walk")
                            .font(.body.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 28)
                    }
                    .buttonStyle(.glass).controlSize(.large).disabled(!enabled)
                }
                if showsFilters { FilterPanel(inline: true) }
            }
        }
        .onAppear { if !collapsed { store.prepareMetroLines() } }
        .onChange(of: collapsed) { _, value in if !value { store.prepareMetroLines() } }
    }
}

private struct RouteFields: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.colorScheme) private var scheme
    private var lang: Language { store.language }

    var body: some View {
        HStack(spacing: 0) {
            VStack(spacing: 0) {
                HStack(spacing: 4) {
                    endpoint(.departure, title: store.useLocation ? lang.text("Ma position") : store.origin?.name,
                             placeholder: "Départ")
                    if !store.useLocation && store.origin == nil {
                        Button { store.fromGPS() } label: {
                            ViewThatFits(in: .horizontal) {
                                if type <= .xLarge {
                                    Label(lang.text("Ma position"), systemImage: "location.fill")
                                        .labelStyle(.titleAndIcon).fixedSize()
                                }
                                Image(systemName: "location.fill")
                            }
                            .font(.footnote.weight(.semibold)).foregroundStyle(.blue)
                            .padding(.horizontal, 12).frame(minWidth: 42, minHeight: 34)
                            .contentShape(.capsule)
                        }
                        .buttonStyle(.plain)
                        .glassEffect(.regular.interactive(), in: .capsule)
                        .frame(minHeight: 46).layoutPriority(1)
                        .accessibilityLabel(lang.text("Ma position"))
                        .accessibilityIdentifier("plan.location")
                    }
                }
                Divider().padding(.leading, 32)
                endpoint(.arrival, title: store.destination?.name, placeholder: "Où vas-tu ?")
            }
            .overlay(alignment: .leading) {
                VStack(spacing: 3) {
                    ForEach(0..<4, id: \.self) { _ in
                        Circle().fill(.secondary.opacity(0.65)).frame(width: 3, height: 3)
                    }
                }.frame(width: 22).allowsHitTesting(false).accessibilityHidden(true)
            }
            CircleAction(label: lang.text("Inverser"), symbol: "arrow.up.arrow.down") {
                store.swap()
            }.padding(.leading, 9)
        }
        .padding(.leading, 15).padding(.trailing, 9).padding(.vertical, 4)
        .background(scheme == .dark ? Color.white.opacity(0.09) : Color(uiColor: .secondarySystemGroupedBackground).opacity(0.72),
                    in: .rect(cornerRadius: 26))
        .overlay {
            RoundedRectangle(cornerRadius: 26).strokeBorder(.primary.opacity(0.07), lineWidth: 1)
                .allowsHitTesting(false)
        }
    }

    private func endpoint(_ field: Selection, title: String?, placeholder: String) -> some View {
        let start = field == .departure
        return Button {
            store.choose(field)
        } label: {
            HStack(spacing: 11) {
                Image(systemName: start ? (store.useLocation ? "location.fill" : "circle") : "mappin.circle.fill")
                    .font(.body.weight(start ? .semibold : .bold))
                    .foregroundStyle(start ? Color.blue : Color.primary)
                    .frame(width: 22).accessibilityHidden(true)
                Text(title ?? lang.text(placeholder))
                    .font(.body.weight(title == nil ? .medium : .semibold))
                    .foregroundStyle(title == nil ? Color.primary.opacity(0.65) : Color.primary)
                    .lineLimit(type.isAccessibilitySize ? 3 : 2)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxWidth: .infinity, minHeight: 49, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(start ? "plan.from" : "plan.to")
        .accessibilityLabel(title.map { lang.text(start ? "Départ" : "Destination") + ", " + $0 } ?? lang.text(placeholder))
    }
}

private struct ScheduleButtons: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        let lang = store.language
        let layout = type.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 9))
        GlassEffectContainer(spacing: 5) {
            layout {
                ForEach([false, true], id: \.self) { arrival in
                    let selected = store.arriveBy == arrival
                    Button {
                        store.pickerArrival = arrival
                        store.timePicker = true
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 4) {
                                Text(lang.text(arrival ? "Arriver avant" : "Départ"))
                                    .font(.footnote.weight(.medium)).foregroundStyle(.secondary)
                                Spacer(minLength: 0)
                                Image(systemName: selected ? "chevron.down" : "clock")
                                    .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                            }
                            if selected && store.scheduled {
                                Text(store.at, format: .dateTime.day().month(.abbreviated).hour().minute())
                                    .monospacedDigit()
                            } else { Text(lang.text(!arrival && !store.scheduled ? "Maintenant" : "Choisir l’heure")) }
                        }
                        .font(.subheadline.weight(.semibold)).lineLimit(type > .large ? 2 : 1)
                        .minimumScaleFactor(0.78).multilineTextAlignment(.leading)
                        .padding(.horizontal, 13).padding(.vertical, 9)
                        .frame(maxWidth: .infinity, minHeight: 59, alignment: .leading)
                        .contentShape(.rect(cornerRadius: 20))
                    }
                    .buttonStyle(.plain)
                    .glassEffect(.regular.tint(selected ? Color.sunflower.opacity(scheme == .dark ? 0.19 : 0.30) : nil).interactive(), in: .rect(cornerRadius: 20))
                    .overlay {
                        if selected {
                            RoundedRectangle(cornerRadius: 20).strokeBorder(Color.sunflower.opacity(0.85))
                                .allowsHitTesting(false)
                        }
                    }
                    .accessibilityIdentifier(arrival ? "plan.arrive" : "plan.depart")
                    .accessibilityAddTraits(selected ? .isSelected : [])
                }
            }
        }
        .environment(\.timeZone, brusselsTime)
    }
}
