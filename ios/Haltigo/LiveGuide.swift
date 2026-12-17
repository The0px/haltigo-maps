import ActivityKit
import AVFoundation
import UserNotifications
import UIKit

@MainActor
final class LiveGuide: NSObject, UNUserNotificationCenterDelegate, AVSpeechSynthesizerDelegate {
    // ActivityKit handles are not Sendable. Resolve them on the executor
    // that performs the asynchronous operation. Only their IDs cross actors.
    private var activityID: String?
    nonisolated private static func write(_ id: String, _ content: ActivityContent<JourneyActivity.ContentState>?) async {
        guard let item = Activity<JourneyActivity>.activities.first(where: { $0.id == id }) else { return }
        if let content { await item.update(content) }
        else { await item.end(nil, dismissalPolicy: .immediate) }
    }
    private var last: JourneyActivity.ContentState?
    private let synthesizer = AVSpeechSynthesizer()
    private var notified = Set<String>()
    private var lastRefresh = 0
    private var sequence = UUID()

    override init() {
        super.init()
        synthesizer.delegate = self
        UNUserNotificationCenter.current().delegate = self
        // An iOS relaunch can't restore a previous ride from disk. Dismiss
        // stale widgets instead of leaving old information on the lock screen.
        for id in Activity<JourneyActivity>.activities.map(\.id) {
            Task { await Self.write(id, nil) }
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
        willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [.banner, .list] }

    func requestAlerts() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    func end() {
        if let id = activityID { Task { await Self.write(id, nil) } }
        activityID = nil
        last = nil
        notified = []
        lastRefresh = 0
        sequence = UUID()
        silence()
    }

    func update(badge: String, icon: String, color: String, headline: String, detail: String,
                quality: String, eta: String, fraction: Double, lang: Language) {
        let state = JourneyActivity.ContentState(title: headline, detail: detail, eta: eta,
            quality: quality, stale: lang.text("Actualisation en attente"),
            progress: Int((min(1, max(0, fraction)) * 100).rounded()))
        let now = unixTime()
        guard last?.title != state.title || last?.quality != state.quality || last?.eta != state.eta ||
              (last != state && now - lastRefresh >= 8) || now - lastRefresh > 30 else { return }
        let content = ActivityContent(state: state, staleDate: .now.addingTimeInterval(60))
        if let id = activityID {
            Task { await Self.write(id, content) }
        } else if ActivityAuthorizationInfo().areActivitiesEnabled && UIApplication.shared.applicationState == .active {
            let attributes = JourneyActivity(badge: badge, icon: icon, color: UInt32(color.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? 0x1261c5)
            activityID = try? Activity.request(attributes: attributes, content: content, pushType: nil).id
        }
        last = state
        lastRefresh = now
    }

    func announce(_ event: String, title: String, text: String, language: Language, alerts: Bool, voice: Bool) {
        guard notified.insert(event).inserted else { return }
        if alerts {
            let body = UNMutableNotificationContent()
            body.title = title
            body.body = text
            body.sound = voice ? nil : .default
            body.threadIdentifier = sequence.uuidString
            let request = UNNotificationRequest(identifier: sequence.uuidString + event, content: body, trigger: nil)
            UNUserNotificationCenter.current().add(request, withCompletionHandler: nil)
        }
        if voice { speak([title, text].filter { !$0.isEmpty }.joined(separator: ". "), language) }
    }

    func speak(_ text: String, _ language: Language) {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .voicePrompt, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
        try? session.setActive(true)
        let utterance = AVSpeechUtterance(string: text)
        let preferred = language == .en ? "en-GB" : (language == .de ? "de-DE" : language.rawValue + "-BE")
        utterance.voice = AVSpeechSynthesisVoice(language: preferred) ?? AVSpeechSynthesisVoice(language: language.rawValue)
        synthesizer.speak(utterance)
    }
    func silence() {
        if synthesizer.isSpeaking {
            synthesizer.stopSpeaking(at: .immediate)
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor [weak self] in
            if self?.synthesizer.isSpeaking == false {
                try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            }
        }
    }
}
