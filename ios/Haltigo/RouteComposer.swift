import SwiftUI

/// The compact sheet, the side panel and a plan opened from a stop share one draft.
struct PlannerPanel: View {
    @Environment(Dashboard.self) private var store
    var collapsed = false
    var showsFilters = true
    var tight = false
    var body: some View {
        let lang = store.language
        let from = store.resolvedOrigin
        let to = store.destination
        let enabled = !store.busy && store.pendingMetro == nil
        VStack(alignment: .leading, spacing: tight ? 6 : 10) {
            RouteFields()
            if !collapsed {
                if store.useLocation && store.position == nil && store.problem != "Localisation désactivée" {
                    LocationMessage()
                }
                ScheduleButtons(arriveBy: store.arriveBy, scheduled: store.scheduled ? store.at : nil) { arrival in
                    store.pickerArrival = arrival
                    store.timePicker = true
                }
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
                    .panelButton().disabled(!enabled)
                }
                if showsFilters { FilterPanel(inline: true, tight: tight) }
            }
        }
        .onAppear { if !collapsed { store.prepareMetroLines() } }
        .onChange(of: collapsed) { _, value in if !value { store.prepareMetroLines() } }
    }
}

private struct RouteFields: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type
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
                        .background(Color.panelBase, in: .capsule)
                        .shadow(color: .black.opacity(0.06), radius: 2, y: 1)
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
        .background(Color.panelTile, in: .rect(cornerRadius: 21))
    }

    private func endpoint(_ field: Selection, title: String?, placeholder: String) -> some View {
        let start = field == .departure
        return Button {
            store.choose(field)
        } label: {
            RouteEndpoint(start: start, gps: start && store.useLocation, title: title ?? lang.text(placeholder), placeholder: title == nil)
            .frame(maxWidth: .infinity, minHeight: 46, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(start ? "plan.from" : "plan.to")
        .accessibilityLabel(title.map { lang.text(start ? "Départ" : "Destination") + ", " + $0 } ?? lang.text(placeholder))
    }
}

struct RouteEndpoint: View {
    let start: Bool
    var gps = false
    let title: String
    var placeholder = false
    @Environment(\.dynamicTypeSize) private var type
    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: start ? (gps ? "location.fill" : "circle") : "mappin.circle.fill")
                .font(.body.weight(start ? .semibold : .bold))
                .foregroundStyle(start ? Color.blue : Color.primary)
                .frame(width: 22).accessibilityHidden(true)
            Text(title).font(.body.weight(placeholder ? .regular : .semibold))
                .foregroundStyle(placeholder ? Color.primary.opacity(0.76) : Color.primary)
                .lineLimit(type.isAccessibilitySize ? 3 : 2)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct ScheduleButtons: View {
    let arriveBy: Bool
    var scheduled: Date?
    var sampleTime: String?
    let pick: (Bool) -> Void
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type

    // Keep a single text view when switching modes. SwiftUI can otherwise
    // fade the previous prompt over the chosen time during the button press.
    private func value(arrival: Bool) -> Text {
        if arriveBy == arrival {
            if let scheduled { return Text(scheduled, format: .dateTime.day().month(.abbreviated).hour().minute()) }
            if arrival, let sampleTime { return Text(sampleTime) }
            if !arrival { return Text(store.language.text("Maintenant")) }
        }
        return Text(store.language.text("Choisir l’heure"))
    }

    var body: some View {
        let lang = store.language
        let layout = type > .xxLarge ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 9))
        layout {
            ForEach([false, true], id: \.self) { arrival in
                let selected = arriveBy == arrival
                Button { pick(arrival) } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 4) {
                            Text(lang.text(arrival ? "Arriver avant" : "Départ"))
                            Spacer(minLength: 0)
                            Image(systemName: selected ? "chevron.down" : "clock")
                                .font(.caption.weight(.semibold))
                        }.font(.footnote.weight(.medium)).foregroundStyle(.secondary)
                        value(arrival: arrival).monospacedDigit()
                    }
                    .font(.subheadline.weight(.semibold)).lineLimit(type > .large ? 2 : 1)
                    .minimumScaleFactor(0.82).multilineTextAlignment(.leading)
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .contentTransition(.identity)
                .transaction { $0.disablesAnimations = true; $0.animation = nil }
                .background(selected ? Color.selectionTile : .panelTile, in: .rect(cornerRadius: 16))
                .overlay {
                    if selected {
                        RoundedRectangle(cornerRadius: 16).strokeBorder(Color.sunflower)
                            .allowsHitTesting(false)
                    }
                }
                .accessibilityIdentifier(arrival ? "plan.arrive" : "plan.depart")
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        .environment(\.timeZone, brusselsTime)
    }
}
