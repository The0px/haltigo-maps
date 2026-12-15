import CryptoKit
import Foundation

extension Assistance.Sample {
    func fresh(at now: Seconds) -> Bool {
        (0 ... 511 * 64).contains(step) && (now - 18 ... now + 3).contains(at)
    }

    static func combine(_ radio: Self?, _ server: Self?, at now: Seconds) -> Self? {
        let local = radio.flatMap { $0.fresh(at: now) ? $0 : nil }
        let remote = server.flatMap { $0.fresh(at: now) ? $0 : nil }
        guard let local else { return remote }
        guard let remote else { return local }
        guard abs(local.step - remote.step) <= 16 + 3 * abs(local.at - remote.at) else { return nil }
        return local.at >= remote.at ? local : remote
    }
}

// Matches Android RideTag. Only the rotating counting nonce is in the clear.
// A receiver searches a small window around its own progress, off the UI queue.
struct RideTag: Sendable {
    struct Match: Sendable { let sample: Assistance.Sample? }
    static let size = 13
    private let key: SymmetricKey

    init?(_ hex: String) {
        let input = Array(hex.utf8)
        guard input.count == 64 else { return nil }
        func nibble(_ byte: UInt8) -> UInt8? {
            switch byte {
            case 48...57: byte - 48
            case 97...102: byte - 87
            default: nil
            }
        }
        var bytes = Data(capacity: 32)
        for i in stride(from: 0, to: input.count, by: 2) {
            guard let high = nibble(input[i]), let low = nibble(input[i + 1]) else { return nil }
            bytes.append(high << 4 | low)
        }
        key = SymmetricKey(data: bytes)
    }

    private func digest(step: Int, slot: Int, radio: Int) -> Data {
        var input = Data(capacity: 16)
        withUnsafeBytes(of: Int64(slot).bigEndian) { input.append(contentsOf: $0) }
        withUnsafeBytes(of: Int32(step).bigEndian) { input.append(contentsOf: $0) }
        withUnsafeBytes(of: UInt32(radio).bigEndian) { input.append(contentsOf: $0) }
        return Data(HMAC<SHA256>.authenticationCode(for: input, using: key).prefix(Self.size - 3))
    }

    static func nonce(in data: Data) -> Int? {
        guard data.count == size else { return nil }
        return data.prefix(3).reduce(0) { ($0 << 8) | Int($1) }
    }

    func packet(_ value: Assistance.Sample?, at now: Int, radio: Int) -> Data {
        let sample = value.flatMap { $0.fresh(at: now) ? $0 : nil }
        let id = radio & 0xFFFFFF
        let header = Data([UInt8(id >> 16), UInt8(truncatingIfNeeded: id >> 8), UInt8(truncatingIfNeeded: id)])
        return header + digest(step: sample?.step ?? -1, slot: (sample?.at ?? now) / 5, radio: id)
    }

    func match(_ packet: Data, expected: Int, at now: Int) -> Match? {
        guard let radio = Self.nonce(in: packet), (0 ... 511 * 64).contains(expected) else { return nil }
        let tag = packet.dropFirst(3)
        for slot in stride(from: (now + 3) / 5, through: (now - 18) / 5, by: -1) {
            guard !Task.isCancelled else { return nil }
            if now - slot * 5 > 18 { continue }
            if tag == digest(step: -1, slot: slot, radio: radio) { return Match(sample: nil) }
            for step in max(0, expected - 128)...min(511 * 64, expected + 128) {
                if tag == digest(step: step, slot: slot, radio: radio) {
                    return Match(sample: .init(step: step, at: slot * 5))
                }
            }
        }
        return nil
    }
}

// Only an authenticated frame from this ride may update the receipt.
// Keep the background time when the first foreground packet arrives.
struct RadioReceipt: Equatable {
    private(set) var received: Int?
    private(set) var background: Int?

    mutating func record(_ match: RideTag.Match?, at time: Int, inBackground: Bool) {
        guard match != nil else { return }
        received = max(received ?? time, time)
        if inBackground { background = max(background ?? time, time) }
    }

    mutating func expire(at now: Int) {
        if let received, !(0...300).contains(now - received) { self.received = nil }
        if let background, !(0...300).contains(now - background) { self.background = nil }
    }
}

struct NearbyPassengers {
    private var window = -1
    private var nonce = -1
    private var previousNonce = -1
    private var heard: [Int: Int] = [:]
    private var recent: [Data: Int] = [:]

    mutating func own(at now: Int) -> Int {
        let next = now / 30
        if next != window {
            previousNonce = nonce
            window = next
            nonce = ((next & 15) << 20) | Int.random(in: 0..<(1 << 20))
        }
        return nonce
    }

    mutating func accepts(_ packet: Data, at now: Int) -> Bool {
        guard let id = RideTag.nonce(in: packet), id != own(at: now), id != previousNonce,
              id >> 20 == (now / 30 & 15) else { return false }
        recent = recent.filter { (0...16).contains(now - $0.value) }
        guard recent[packet] == nil, recent.count < 96 else { return false }
        recent[packet] = now
        return true
    }

    mutating func record(_ packet: Data, at now: Int) {
        clean(at: now)
        guard let id = RideTag.nonce(in: packet), id != own(at: now), id != previousNonce,
              id >> 20 == (now / 30 & 15), heard.count < 96 || heard[id] != nil else { return }
        heard[id] = now
    }

    private mutating func clean(at now: Int) {
        heard = heard.filter { (0...16).contains(now - $0.value) }
    }

    mutating func count(at now: Int) -> Int {
        clean(at: now)
        let current = heard.keys.filter { $0 >> 20 == (now / 30 & 15) }.count
        return max(current, heard.count - current)
    }
}
