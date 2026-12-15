import ActivityKit
import Foundation

struct JourneyActivity: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let title, detail, eta, quality, stale: String
        let progress: Int
    }
    let badge: String
    let icon: String
    let color: UInt32
}
