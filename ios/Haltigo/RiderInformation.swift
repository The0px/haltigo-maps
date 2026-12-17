import SwiftUI

struct RiderInformation: Decodable {
    struct Links: Decodable {
        let contact, support, rights, privacy, legal, coffee: URL
    }

    struct Document: Decodable, Identifiable {
        struct Part: Decodable {
            struct Resource: Decodable {
                let label: String
                let url: URL
            }
            let title, body: String
            let links: [Resource]
        }
        let title: String
        let sections: [Part]
        var id: String { title }
    }

    let lang: Language
    let links: Links
    let updated: String
    let privacy, legal: Document
}

private struct MailAction: View {
    @Environment(\.openURL) private var openURL
    @State private var unavailable = false
    let lang: Language
    let url: URL
    let title: String
    let icon: String

    var body: some View {
        let address = url.path
        VStack(alignment: .leading, spacing: 5) {
            Button {
                openURL(url) { accepted in
                    if !accepted { unavailable = true }
                }
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: icon).foregroundStyle(Color.accentColor)
                        .frame(width: 36, height: 36).background(Color.accentColor.opacity(0.10), in: .circle)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(.body.weight(.medium))
                        Text(verbatim: address).font(.subheadline).foregroundStyle(.secondary)
                    }.fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Image(systemName: "arrow.up.right").font(.footnote.weight(.semibold))
                        .foregroundStyle(.secondary).accessibilityHidden(true)
                }
                .padding(.horizontal, 14).padding(.vertical, 11)
                .frame(minHeight: 52).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .contextMenu { Button { UIPasteboard.general.string = address } label: { Label(address, systemImage: "doc.on.doc") } }
            if unavailable {
                Text(lang.text("Si ta messagerie ne s’ouvre pas, copie l’adresse."))
                    .font(.footnote).foregroundStyle(.secondary).padding(.horizontal, 14)
                Text(verbatim: address).textSelection(.enabled).padding(.horizontal, 14).padding(.bottom, 10)
            }
        }
    }
}

struct ContactPanel: View {
    let info: RiderInformation

    var body: some View {
        let lang = info.lang
        PreferenceGroup(title: lang.text("Contact et assistance")) {
            MailAction(lang: lang, url: info.links.contact, title: lang.text("Nous écrire"), icon: "envelope.fill")
            Divider()
            MailAction(lang: lang, url: info.links.support, title: lang.text("Demander de l’aide"), icon: "lifepreserver.fill")
        }
        Text(lang.text("Rien n’est envoyé avant ta confirmation dans ta messagerie. Évite les adresses privées et les captures qui montrent ta position."))
            .font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        Link(destination: info.links.coffee) {
            HStack(spacing: 12) {
                Image(systemName: "cup.and.saucer.fill").foregroundStyle(.black)
                    .frame(width: 38, height: 38).background(Color(red: 1, green: 0.87, blue: 0), in: .rect(cornerRadius: 13))
                VStack(alignment: .leading, spacing: 2) {
                    Text(lang.text("Soutenir Haltigo")).font(.body.weight(.semibold))
                    Text(verbatim: "Buy Me a Coffee").font(.subheadline).foregroundStyle(.secondary)
                }.fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                Image(systemName: "arrow.up.right").font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
            }
            .padding(14).frame(maxWidth: .infinity, minHeight: 56).contentShape(.rect)
            .background(Color.yellow.opacity(0.13), in: .rect(cornerRadius: 22))
        }
        .buttonStyle(.plain)
        .accessibilityHint(lang.text("Le lien ouvre Buy Me a Coffee. Le soutien est libre et ne débloque aucune fonction."))
        NoticeLinks(lang: lang)
    }
}

struct NoticeLinks: View {
    let lang: Language
    @State private var reading: RiderInformation.Document?

    var body: some View {
        if let info = Handbook.current.information(lang) {
            VStack(alignment: .leading, spacing: 0) {
                Button(info.privacy.title, systemImage: "hand.raised") { reading = info.privacy }.frame(minHeight: 44)
                Button(info.legal.title, systemImage: "doc.text") { reading = info.legal }.frame(minHeight: 44)
            }.font(.subheadline.weight(.semibold)).buttonStyle(.borderless)
            .sheet(item: $reading) { document in
                NavigationStack {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 16) {
                            Text(info.updated).font(.footnote).foregroundStyle(.secondary)
                            ForEach(Array(document.sections.enumerated()), id: \.offset) { index, part in
                                Text(part.title).font(.title3.bold()).accessibilityAddTraits(.isHeader)
                                Text(part.body).lineSpacing(3).textSelection(.enabled)
                                ForEach(part.links, id: \.url) { link in
                                    Link(destination: link.url) {
                                        Label(link.label, systemImage: "arrow.up.right").font(.subheadline.weight(.medium)).frame(minHeight: 44)
                                    }
                                }
                                if index == 0 {
                                    VStack(spacing: 0) {
                                        MailAction(lang: lang, url: info.links.rights, title: lang.text("Exercer mes droits"), icon: "hand.raised.fill")
                                        Divider()
                                        MailAction(lang: lang, url: info.links.support, title: lang.text("Demander de l’aide"), icon: "lifepreserver.fill")
                                    }.background(Color.panelTile, in: .rect(cornerRadius: 20))
                                }
                                Divider()
                            }
                            Link(document.title, destination: document.id == info.legal.id ? info.links.legal : info.links.privacy)
                        }.frame(maxWidth: 650, alignment: .leading).padding(20).frame(maxWidth: .infinity)
                    }
                    .navigationTitle(document.title)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button(lang.text("Fermer"), systemImage: "xmark") { reading = nil }
                        }
                    }
                }
            }
        }
    }
}
