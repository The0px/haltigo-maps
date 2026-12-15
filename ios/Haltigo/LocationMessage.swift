import SwiftUI

struct LocationMessage: View {
    var onMap = false
    @Environment(Dashboard.self) private var store
    @Environment(\.openURL) private var openURL

    var body: some View {
        let lang = store.language
        let status = store.locationStatus
        let settings = status == .denied || (status == .approximate && store.gps.precisionDeclined)
        let pending = status == .searching
        let precision = status == .approximate && !store.gps.precise
        let label = settings ? "Ouvrir les réglages" : precision ? "Préciser ma position" :
            status == .unrequested ? "Autoriser la localisation" : "Réessayer"
        HStack(spacing: 10) {
            if pending { ProgressView().controlSize(.small) }
            else {
                Image(systemName: settings ? "location.slash.fill" : "location.circle.fill")
                    .font(.title3).foregroundStyle(.tint).accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 3) {
                if status != .unrequested {
                    Text(lang.text(status.message)).font(.subheadline.weight(.medium))
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !pending && status != .ready && status != .outside {
                    Text(lang.text(label)).font(.footnote.weight(.semibold)).foregroundStyle(.tint)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14).padding(.vertical, 9)
        .frame(minHeight: 48).contentShape(.rect)
        .accessibilityElement(children: .combine)
        .modifier(LocationAction(enabled: !pending && status != .ready && status != .outside) {
            if settings {
                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
            } else if onMap {
                store.locate()
            } else {
                store.gps.request(preciseIfNeeded: true)
            }
        })
        .accessibilityIdentifier("location.status")
    }
}

private struct LocationAction: ViewModifier {
    let enabled: Bool
    let action: () -> Void
    func body(content: Content) -> some View {
        if enabled {
            Button(action: action) { content }.buttonStyle(.plain)
        } else { content }
    }
}
