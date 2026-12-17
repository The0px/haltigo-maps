import SwiftUI

struct GuideProgress: View {
    let index: Int
    let count: Int
    @Environment(\.accessibilityReduceMotion) private var reduce
    @Environment(Dashboard.self) private var store
    var body: some View {
        HStack(spacing: 16) {
            Text(store.language.text("Étape {0} sur {1}", String(index + 1), String(count)))
                .font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                .monospacedDigit().layoutPriority(1)
            ProgressView(value: Double(index + 1), total: Double(count))
                .progressViewStyle(.linear).tint(.accentColor)
                .animation(reduce ? nil : .easeInOut(duration: 0.22), value: index)
                .frame(maxWidth: .infinity).accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Exercises share controls with the real planner. All state is local to the
/// tour, including the star, so an example can never start a live journey.
struct GuideExample: View {
    let kind: String
    @Environment(Dashboard.self) private var store
    @Environment(\.dynamicTypeSize) private var type
    @State private var starred = false
    @State private var departures = false
    @State private var arrival = false
    @State private var minutes = 15
    @State private var filter: String?
    @State private var aboard = false

    private var lang: Language { store.language }
    private var time: String { String(format: "08:%02d", minutes) }
    private var example: Line {
        let line = filter ?? "M2"
        let name = line == "M3" ? "Gosselies" : line == "M4" ? "Soleilmont" : "Anderlues"
        let color = line == "M3" ? "FF9A00" : line == "M4" ? "1475DF" : "008657"
        return Line(id: line, name: line, title: name, color: color, operator: "tec", mode: .metro)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label(lang.text("Exemple à Charleroi"), systemImage: "hand.tap.fill")
                .font(.subheadline.weight(.semibold)).foregroundStyle(.tint)
            VStack(alignment: .leading, spacing: 13) {
                switch kind {
                case "stop": stop
                case "arrive": planner
                case "line": line
                default: ride
                }
            }
            .padding(14).frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.panelBase, in: .rect(cornerRadius: 22))
        }
        .padding(12)
        .background(Color.accentTile, in: .rect(cornerRadius: 30))
    }

    private var stop: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.text("Arrêts à proximité")).font(.headline)
            HStack(spacing: 6) {
                Row(icon: Transport.metro.symbol, title: "Waterloo",
                    detail: "TEC · " + lang.text("Métro"), network: "tec") {
                    departures.toggle()
                }.accessibilityIdentifier("example.stop")
                CircleAction(label: lang.text("Favoris"), symbol: starred ? "star.fill" : "star",
                             tint: starred ? .orange : .primary) {
                    starred.toggle()
                }.accessibilityAddTraits(starred ? .isSelected : [])
            }
            if starred {
                Label(lang.text("Ajouté aux favoris"), systemImage: "checkmark")
                    .font(.subheadline.weight(.medium)).foregroundStyle(Color.onTime)
            }
            if departures {
                Divider()
                Text(lang.text("Prochains départs")).font(.subheadline.bold())
                departure
            }
        }
    }

    private var departure: some View {
        HStack(spacing: 9) {
            LineBadge(line: example)
            Text(example.title).font(.subheadline.weight(.medium))
            Spacer(minLength: 0)
            Text("08:02").font(.subheadline.bold().monospacedDigit())
        }
    }

    private var planner: some View {
        Group {
            VStack(spacing: 10) {
                RouteEndpoint(start: true, title: "Waterloo")
                Divider().padding(.leading, 32)
                RouteEndpoint(start: false, title: "Fontaine")
            }
            .padding(13).background(Color.panelTile, in: .rect(cornerRadius: 19))
            ScheduleButtons(arriveBy: arrival, sampleTime: time) { arrival = $0 }
            if arrival {
                Stepper(value: $minutes, in: 0...55, step: 5) {
                    Text(lang.text("Arrivée à {0}", time)).font(.subheadline.weight(.medium))
                }
            }
        }
    }

    private var line: some View {
        Group {
            Label("TEC · " + lang.text("Métro"), systemImage: Transport.metro.symbol)
                .font(.headline)
            let layout = type > .xxLarge ? AnyLayout(VStackLayout(spacing: 6)) : AnyLayout(HStackLayout(spacing: 6))
            layout {
                ForEach(Dashboard.charleroiLines, id: \.self) { value in
                    TransportOption(title: value, line: value, selected: filter == value) {
                        filter = filter == value ? nil : value
                    }
                }
            }
            if let filter {
                Text(lang.text("Ligne {0} sélectionnée", filter))
                    .font(.subheadline.weight(.medium)).foregroundStyle(Color.onTime)
                departure
            }
        }
    }

    private var ride: some View {
        Group {
            departure
            VStack(alignment: .leading, spacing: 6) {
                Text(lang.text(aboard ? "Prochain arrêt" : "Départ"))
                    .font(.subheadline).foregroundStyle(.white.opacity(0.86))
                HStack {
                    Text(aboard ? "Palais" : "Waterloo")
                    Spacer(minLength: 0)
                    Text(aboard ? "≈ 08:04" : "08:02").foregroundStyle(Color.sunflower).monospacedDigit()
                }.font(.headline)
            }.foregroundStyle(.white).padding(14)
                .background(Color.nightInk, in: .rect(cornerRadius: 18))
            ActionButton(title: lang.text(aboard ? "Recommencer" : "Je suis à bord"),
                         icon: aboard ? "arrow.counterclockwise" : "tram.fill") {
                aboard.toggle()
            }
        }
    }
}
