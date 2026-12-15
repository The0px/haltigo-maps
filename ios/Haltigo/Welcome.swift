import SwiftUI

struct CityPicker: View {
    @Environment(Dashboard.self) private var store
    var body: some View {
        let lang = store.language
        let regions = [("wallonia", "Wallonie"), ("brussels", "Bruxelles-Capitale"), ("flanders", "Flandre")]
        ForEach(regions, id: \.0) { region in
            Section(lang.text(region.1)) {
                ForEach(City.all.filter { $0.region == region.0 }) { item in
                    Button { store.selectCity(item) } label: {
                        HStack {
                            Text(item.name(lang)).foregroundStyle(.primary)
                            Spacer()
                            if store.city == item { Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.accentColor) }
                        }.contentShape(.rect).frame(minHeight: 34)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(store.city == item ? .isSelected : [])
                }
            }
        }
    }
}

struct Welcome: View {
    @Environment(Dashboard.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var step = 0

    private func tip(_ icon: String, _ title: String, _ caption: String) -> some View {
        HStack(alignment: .top, spacing: 15) {
            Image(systemName: icon).foregroundStyle(Color.accentColor)
                .font(.title2).frame(width: 42, height: 42).background(.tint.opacity(0.10), in: .circle)
            VStack(alignment: .leading, spacing: 5) {
                Text(title).font(.headline)
                Text(caption).font(.subheadline).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }
    var body: some View {
        let lang = store.language
        NavigationStack {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 5) {
                    ForEach(0..<4) { i in Capsule().fill(i <= step ? Color.sunflower : Color.secondary.opacity(0.14)).frame(height: 5) }
                }.accessibilityHidden(true).padding(.horizontal, 22)
                if step == 1 {
                    List {
                        Section {
                            Label(lang.text("La carte s’ouvrira ici. Tu peux modifier ce choix dans les paramètres."), systemImage: "map.fill")
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                        CityPicker()
                    }
                    .contentMargins(.top, 0)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            if step == 0 {
                                Brand(size: 78).padding(.top, 22)
                                VStack(alignment: .leading, spacing: 9) {
                                    Text("Haltigo Maps").font(.largeTitle.bold())
                                    Text(lang.text("Tes transports en Belgique")).font(.title3).foregroundStyle(.secondary)
                                }
                                VStack(alignment: .leading, spacing: 9) {
                                    Text(lang.text("Choisis ta langue")).font(.headline)
                                    ForEach(Language.allCases) { choice in
                                        Button { store.selectLanguage(choice) } label: {
                                            HStack {
                                                Text(choice.name).font(.body.weight(.medium))
                                                Spacer()
                                                Image(systemName: lang == choice ? "checkmark.circle.fill" : "circle")
                                                    .foregroundStyle(lang == choice ? Color.accentColor : Color.secondary)
                                            }
                                            .padding(18)
                                            .background(lang == choice ? Color.accentColor.opacity(0.09) : Color.secondary.opacity(0.08), in: .rect(cornerRadius: 18))
                                            .contentShape(.rect)
                                        }.buttonStyle(.plain).accessibilityAddTraits(lang == choice ? .isSelected : [])
                                    }
                                }
                            } else if step == 2 {
                                tip("location.fill", lang.text("Ma position"), lang.text("Repère les arrêts proches et suis le trajet, même écran verrouillé."))
                                Button { store.gps.request() } label: {
                                    Label(lang.text(store.gps.allowed ? "Localisation activée" : store.gps.denied ? "Localisation désactivée" : "Autoriser la localisation"),
                                          systemImage: store.gps.allowed ? "checkmark" : "location")
                                }
                                .buttonStyle(.glass).disabled(store.gps.allowed || store.gps.denied)
                                Divider()
                                tip("bell.badge", lang.text("Notifications"), lang.text("Un rappel à chaque arrêt pendant le trajet que tu démarres."))
                                Button { store.enableAlerts() } label: {
                                    Label(lang.text(store.preferences.alerts ? "Notifications activées" : "Activer les notifications"), systemImage: store.preferences.alerts ? "checkmark" : "bell")
                                }.buttonStyle(.glass).disabled(store.preferences.alerts || store.notificationError)
                                Text(lang.text("Tout est facultatif. Tu peux changer d’avis dans les paramètres."))
                                    .font(.footnote).foregroundStyle(.secondary)
                            } else {
                                tip("map", lang.text("Explore la carte"), lang.text("Touche une ligne, un véhicule ou un arrêt pour voir les horaires."))
                                tip("signpost.right", lang.text("Prépare ton trajet"), lang.text("Choisis ta destination, ton réseau et l’heure à laquelle tu veux arriver."))
                                tip("figure.walk", lang.text("Suis le trajet"), lang.text("Commence la marche puis indique quand tu montes à bord."))
                                tip("clock", lang.text("En direct ou estimé"), lang.text("Sans position récente, les véhicules avancent d’après les horaires."))
                            }
                        }.padding(.horizontal, 24).padding(.vertical, 15)
                    }
                }
            }
            .navigationTitle(step == 0 ? "" : lang.text(step == 1 ? "Ville de départ" : step == 2 ? "Autorisations" : "Comment ça marche"))
            .navigationBarTitleDisplayMode(step == 0 ? .inline : .large)
            .toolbar {
                if step > 0 {
                    ToolbarItem(placement: .topBarLeading) {
                        Button(lang.text("Retour"), systemImage: "chevron.left") { step -= 1 }
                    }
                }
            }
            .safeAreaInset(edge: .bottom) {
                ActionButton(title: lang.text(step == 3 ? "Ouvrir la carte" : step == 2 ? "Continuer" : "Suivant"),
                             icon: step == 3 ? "map" : "arrow.right") {
                    withAnimation(reduced ? nil : .snappy) {
                        if step == 3 { store.enter() } else { step += 1 }
                    }
                }.padding(.horizontal, 22).padding(.vertical)
            }
        }.frame(maxWidth: 700)
    }
}
