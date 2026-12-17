import SwiftUI

struct Greeting: Decodable {
    struct Stroke: Decodable {
        let start: Int
        let end: Int
        let points: [CGFloat]

        var path: Path {
            var p = Path()
            p.move(to: CGPoint(x: points[0], y: points[1]))
            for i in stride(from: 2, to: points.count, by: 6) {
                p.addCurve(to: CGPoint(x: points[i + 4], y: points[i + 5]),
                           control1: CGPoint(x: points[i], y: points[i + 1]),
                           control2: CGPoint(x: points[i + 2], y: points[i + 3]))
            }
            return p
        }
    }

    struct Word: Decodable {
        let code: Language
        let prompt: String
        let strokes: [Stroke]
    }

    let cycle: Int
    let fade: Int
    let words: [Word]
}

// Only the drawing animates. Changing the greeting never changes the app
// language, moves the buttons or makes VoiceOver read a new heading.
private struct Handwriting: View, Animatable {
    let word: Greeting.Word
    nonisolated var time: Double
    @Environment(\.colorScheme) private var scheme
    nonisolated var animatableData: Double {
        get { time }
        set { time = newValue }
    }

    var body: some View {
        let ink = scheme == .dark ? Color(red: 0.62, green: 0.78, blue: 1) : Color(red: 0.09, green: 0.24, blue: 0.59)
        let sun = Color(red: 1, green: 0.77, blue: 0.11)
        let pen = StrokeStyle(lineWidth: 6.3, lineCap: .round, lineJoin: .round)
        Canvas { context, size in
            let scale = min(size.width / 340, size.height / 138)
            context.translateBy(x: (size.width - 340 * scale) / 2, y: (size.height - 138 * scale) / 2)
            context.scaleBy(x: scale, y: scale)
            for (index, line) in word.strokes.enumerated() where time > Double(line.start) {
                let t = min(1, (time - Double(line.start)) / Double(line.end - line.start))
                let path = line.path.trimmedPath(from: 0, to: t)
                let last = index == word.strokes.count - 1
                context.stroke(path, with: .color(last ? sun : ink), style: pen)
                if last, time > Double(line.end) {
                    let r = 6 * min(1, (time - Double(line.end)) / 180)
                    let x = line.points[line.points.count - 2], y = line.points[line.points.count - 1]
                    let dot = Path(ellipseIn: CGRect(x: x-r, y: y-r, width: 2*r, height: 2*r))
                    context.fill(dot, with: .color(Color.panelBase))
                    context.stroke(dot, with: .color(ink), lineWidth: 4)
                }
            }
        }
        .aspectRatio(340 / 138, contentMode: .fit)
    }
}

struct LanguageGreeting: View {
    let art: Greeting
    let language: Language
    @Binding var playing: Bool
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.scenePhase) private var scene
    @State private var offset = 0
    @State private var time = 0.0
    @State private var opacity = 0.0

    var body: some View {
        let start = art.words.firstIndex { $0.code == language } ?? 0
        let active = playing && !reduced && scene == .active
        let word = art.words[(start + (reduced ? 0 : offset)) % art.words.count]
        VStack(spacing: 6) {
            Handwriting(word: word, time: active ? time : Double(art.cycle))
                .frame(maxWidth: reduced ? 155 : 260)
                .padding(.horizontal, 28)
            if reduced {
                VStack(spacing: 3) {
                    ForEach(art.words, id: \.code) { Text($0.prompt).font(.subheadline.weight(.semibold)) }
                }
            } else {
                // Reserve the largest prompt, including at accessibility sizes.
                ZStack {
                    ForEach(art.words, id: \.code) {
                        Text($0.prompt).opacity($0.code == word.code ? 1 : 0)
                    }
                }.font(.title3.bold()).multilineTextAlignment(.center)
            }
        }
        .opacity(active ? opacity : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(language.text("Choisis ta langue"))
        .accessibilityAddTraits(.isHeader)
        .frame(maxWidth: .infinity)
        .overlay(alignment: .topTrailing) {
            if !reduced {
                Button(language.text(playing ? "Mettre l’animation en pause" : "Relancer l’animation"),
                       systemImage: playing ? "pause.fill" : "play.fill") {
                    playing.toggle()
                }.labelStyle(.iconOnly).buttonStyle(.borderless)
                    .font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
                    .frame(width: 44, height: 44)
            }
        }
        .task(id: active) {
            guard active else { return }
            while !Task.isCancelled {
                let draw = Double((art.words.first?.strokes.last?.end ?? 1790) + 180)
                time = 0
                opacity = 0
                await Task.yield()
                guard !Task.isCancelled else { return }
                withAnimation(.linear(duration: draw / 1000)) { time = draw }
                withAnimation(.linear(duration: Double(art.fade) / 1000)) { opacity = 1 }
                try? await Task.sleep(for: .milliseconds(art.cycle - art.fade))
                guard !Task.isCancelled else { return }
                withAnimation(.linear(duration: Double(art.fade) / 1000)) { opacity = 0 }
                try? await Task.sleep(for: .milliseconds(art.fade))
                guard !Task.isCancelled else { return }
                offset = (offset + 1) % art.words.count
            }
        }
        .onChange(of: language) { offset = 0 }
    }
}
