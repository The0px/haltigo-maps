import ActivityKit
import SwiftUI
import WidgetKit

private struct LiveBadge: View {
    let attributes: JourneyActivity
    var body: some View {
        let rgb = attributes.color
        let red = Double(rgb >> 16 & 255) / 255, green = Double(rgb >> 8 & 255) / 255, blue = Double(rgb & 255) / 255
        HStack(spacing: 5) {
            Image(systemName: attributes.icon)
            Text(attributes.badge).lineLimit(1).minimumScaleFactor(0.65)
        }
        .font(.headline.weight(.bold))
        .foregroundStyle(red * 0.299 + green * 0.587 + blue * 0.114 > 0.59 ? Color.black : Color.white)
        .padding(.horizontal, 12).padding(.vertical, 8)
        .background(Color(red: red, green: green, blue: blue), in: Capsule())
    }
}

private struct LiveJourney: View {
    let context: ActivityViewContext<JourneyActivity>
    var body: some View {
        let state = context.state
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                LiveBadge(attributes: context.attributes)
                Text(context.isStale ? state.stale : state.quality)
                    .font(.caption.weight(.medium)).foregroundStyle(.secondary)
                Spacer()
                Text(state.eta).font(.headline.monospacedDigit())
            }
            Text(state.title).font(.title3.bold()).lineLimit(2).privacySensitive()
            ProgressView(value: Double(state.progress), total: 100).tint(.blue)
            Text(state.detail).font(.subheadline).lineLimit(2).foregroundStyle(.secondary).privacySensitive()
        }
        .padding()
    }
}

@main
struct JourneyLive: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: JourneyActivity.self) { context in
            LiveJourney(context: context)
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { LiveBadge(attributes: context.attributes) }
                DynamicIslandExpandedRegion(.trailing) { Text(state.eta).font(.headline.monospacedDigit()) }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(state.title).font(.headline).privacySensitive()
                        ProgressView(value: Double(state.progress), total: 100).tint(.yellow)
                        Text(context.isStale ? state.stale : state.detail)
                            .font(.caption).foregroundStyle(.secondary).privacySensitive()
                    }.padding(.horizontal, 6)
                }
            } compactLeading: {
                Label(context.attributes.badge, systemImage: context.attributes.icon)
                    .labelStyle(.titleAndIcon).foregroundStyle(.yellow).lineLimit(1).minimumScaleFactor(0.55)
            } compactTrailing: {
                Text(context.isStale ? "…" : state.eta).font(.caption.bold().monospacedDigit())
            } minimal: {
                Image(systemName: context.attributes.icon).foregroundStyle(.yellow)
            }.keylineTint(.yellow)
        }
    }
}
