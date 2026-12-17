import GoogleMaps
import SwiftUI

private struct PreferencePicker: ViewModifier {
    let expanded: Bool
    @ViewBuilder func body(content: Content) -> some View {
        if expanded { content.pickerStyle(.menu).frame(minHeight: 48) }
        else { content.pickerStyle(.segmented) }
    }
}

struct PreferenceGroup<Content: View>: View {
    let title: String
    @ViewBuilder let content: () -> Content
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            Text(title).font(.headline).accessibilityAddTraits(.isHeader)
            VStack(alignment: .leading, spacing: 0) { content() }
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.panelTile, in: .rect(cornerRadius: 22))
                .overlay { RoundedRectangle(cornerRadius: 22).stroke(.primary.opacity(0.06)).allowsHitTesting(false) }
        }
        .padding(.top, 4)
    }
}

// Both the switch and its label respond to a tap. VoiceOver sees a single switch.
struct PreferenceToggle: View {
    let title: String
    var detail: String?
    let icon: String
    let tint: Color
    var identifier: String?
    @Binding var enabled: Bool

    var body: some View {
        HStack(spacing: 0) {
            Button { enabled.toggle() } label: {
                HStack(spacing: 11) {
                    Image(systemName: icon).foregroundStyle(.white)
                        .font(.system(size: 16, weight: .semibold))
                        .frame(width: 31, height: 31).background(tint.gradient, in: .rect(cornerRadius: 9))
                    VStack(alignment: .leading, spacing: 3) {
                        Text(title).font(.body.weight(detail == nil ? .medium : .semibold))
                        if let detail { Text(detail).font(.subheadline).foregroundStyle(.secondary) }
                    }.multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                .padding(.trailing, 8).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHidden(true)
            Toggle(title, isOn: $enabled)
                .labelsHidden()
                .accessibilityLabel(title)
                .accessibilityHint(detail ?? "")
                .accessibilityIdentifier(identifier ?? title)
                .frame(minHeight: 48)
        }
        .padding(.horizontal, 13).padding(.vertical, 5)
    }
}

struct SettingsPanel: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.openURL) private var openURL
    @Environment(\.dynamicTypeSize) private var type
    @State private var cities = false
    @State private var replaying = false
    var body: some View {
        @Bindable var store = store
        let lang = store.language
        let alerts = Binding(get: { store.preferences.alerts }, set: { value in
            if value { store.enableAlerts() } else { store.preferences.alerts = false }
        })
        AppearancePicker()
        Label(lang.text("Langue"), systemImage: "globe").font(.headline).accessibilityAddTraits(.isHeader)
        Picker(lang.text("Langue"), selection: Binding(get: { store.language }, set: { store.selectLanguage($0) })) {
            ForEach(Language.allCases) { choice in Text(choice.name).tag(choice) }
        }.pickerStyle(.menu)
            .frame(maxWidth: .infinity, minHeight: 46, alignment: .leading)
            .accessibilityLabel(lang.text("Langue"))
        if !store.active {
            Row(icon: "map", title: lang.text("Ville de départ"), detail: store.city.name(lang)) { cities = true }
                .sheet(isPresented: $cities) {
                    NavigationStack {
                        List { CityPicker() }.navigationTitle(lang.text("Ville de départ"))
                            .toolbar { Button(lang.text("Fermer")) { cities = false } }
                            .onChange(of: store.city) { _, _ in cities = false }
                    }
                }
        }
        SharingPreference()
        PreferenceGroup(title: lang.text("Carte")) {
            LocationMessage()
            Divider()
            PreferenceToggle(title: lang.text("Bâtiments 3D"), icon: "building.2.fill",
                             tint: .indigo, enabled: $store.preferences.pitch)
            Divider()
            PreferenceToggle(title: lang.text("Véhicules 3D"), icon: "bus.doubledecker.fill",
                             tint: .teal, enabled: $store.preferences.models)
        }
        PreferenceGroup(title: lang.text("En chemin")) {
            PreferenceToggle(title: lang.text("Notifications à chaque arrêt"), icon: "bell.badge.fill",
                             tint: .red, enabled: alerts)
            if store.notificationError {
                Button(lang.text("Ouvrir les réglages"), systemImage: "gearshape") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                }.panelButton().padding(.bottom, 8)
            }
            Divider()
            PreferenceToggle(title: lang.text("Capteurs du téléphone"), icon: "gyroscope",
                             tint: .teal, enabled: $store.preferences.sensors)
                .onChange(of: store.preferences.sensors) { _, enabled in
                    if store.active { store.gps.guide(true, sensors: enabled) }
                }
            Divider()
            PreferenceToggle(title: lang.text("Guidage vocal"), icon: "waveform",
                             tint: .purple, enabled: $store.preferences.voice)
                .onChange(of: store.preferences.voice) { _, value in
                    if !value { store.guide.silence() }
                }
            Button(lang.text("Tester la voix"), systemImage: "speaker.wave.2.fill") {
                store.guide.speak(lang.text("Prochain arrêt") + ". " + store.city.name(lang), lang)
            }
            .font(.subheadline.weight(.semibold)).panelButton()
            .padding(.horizontal, 12).padding(.bottom, 10)
        }
        PreferenceGroup(title: lang.text("Vitesse de marche")) {
            Picker(lang.text("Vitesse de marche"), selection: $store.preferences.pace) {
                Text(lang.text("Tranquille")).tag("relaxed")
                Text(lang.text("Normale")).tag("normal")
                Text(lang.text("Rapide")).tag("brisk")
            }.modifier(PreferencePicker(expanded: type.isAccessibilitySize)).padding(12)
            Divider()
            Stepper(value: $store.preferences.margin, in: 0...900, step: 60) {
                Text(lang.text("Correspondance") + " · \(store.preferences.margin / 60) min")
                    .font(.subheadline.weight(.medium))
            }.padding(.horizontal, 14).padding(.vertical, 8).frame(minHeight: 52)
        }
        if !Handbook.current.steps.isEmpty {
            PreferenceGroup(title: lang.text("Aide et nouveautés")) {
                Row(icon: "book.fill", title: lang.text("Revoir le tutoriel")) { replaying = true }
                    .fullScreenCover(isPresented: $replaying) {
                        Welcome(replay: { replaying = false })
                    }
                Divider()
                NewsButton(compact: false).padding(.horizontal, 14).padding(.vertical, 6)
            }
        }
        if let info = Handbook.current.information(lang) { ContactPanel(info: info) }
        Text(lang.text("Haltigo Maps · Bêta")).font(.subheadline.bold()).foregroundStyle(.secondary)
        DisclosureGroup(lang.text("Sources")) {
            VStack(alignment: .leading, spacing: 10) {
                Text("SNCB/NMBS · TEC · STIB/MIVB · De Lijn")
                Link("Belgian Mobility Company", destination: URL(string: "https://data.belgianmobility.io/")!)
                Link("© OpenStreetMap contributors · ODbL", destination: URL(string: "https://www.openstreetmap.org/copyright")!)
                Text("SPW · ICAR · Photon · OSRM")
                Link("Google Maps", destination: URL(string: "https://maps.google.com/help/terms_maps/")!)
                Text(GMSServices.openSourceLicenseInfo()).font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}
