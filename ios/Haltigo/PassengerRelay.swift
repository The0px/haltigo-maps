import CoreBluetooth
import Foundation
import Observation
import UIKit

// Created only after the passenger opts into this ride and the server
// supplies the matching room key. No Bluetooth manager exists at launch.
@MainActor @Observable
final class PassengerRelay: NSObject {
    private static let service = CBUUID(string: "FA104D1E-1E85-4635-A543-3074D4938DD1")
    private static let progress = CBUUID(string: "FA104D1F-1E85-4635-A543-3074D4938DD1")
    private(set) var active = false
    private(set) var nearby = 0
    private(set) var receipt = RadioReceipt()
    private(set) var hint: Assistance.Sample?
    private var central: CBCentralManager?
    private var host: CBPeripheralManager?
    private var channel: CBMutableCharacteristic?
    private var ready = false
    private var lastPacket: Data?
    private var lastSent = 0
    private var publishedAt = 0
    private var scanStarted = 0
    private var rescanNeeded = false
    private var sample: Assistance.Sample?
    private var expected: Int?
    private var counter = NearbyPassengers()
    private var clients = [UUID: Client]()
    private var retry = [UUID: Int]()
    private var workers = [Data: Task<Void, Never>]()
    private var verified = [Data: Int]()
    private var origins = [Data: UUID]()
    private let tag: RideTag
    @ObservationIgnored var onHint: (() -> Void)?

    private final class Client {
        let device: CBPeripheral
        var pipe: CBCharacteristic?
        var readAt = 0
        var writtenAt = 0
        var responseAt = 0
        var began = unixTime()
        var matched = false
        init(_ device: CBPeripheral) { self.device = device }
    }

    init(tag: RideTag) {
        self.tag = tag
        super.init()
    }

    func start() {
        guard central == nil else { return }
        central = CBCentralManager(delegate: self, queue: .main,
                                   options: [CBCentralManagerOptionShowPowerAlertKey: false])
        host = CBPeripheralManager(delegate: self, queue: .main,
                                   options: [CBPeripheralManagerOptionShowPowerAlertKey: false])
    }

    func update(expected: Int, sample: Assistance.Sample?, at now: Int) {
        guard central != nil else { return }
        self.expected = expected
        self.sample = sample
        nearby = counter.count(at: now)
        receipt.expire(at: now)
        if let hint, !hint.fresh(at: now) { self.hint = nil }
        verified = verified.filter { (0...16).contains(now - $0.value) }
        if retry.values.contains(where: { $0 <= now }) {
            retry = retry.filter { $0.value > now }
            rescanNeeded = true
        }
        // iOS normally coalesces discoveries. A failed connection must not
        // hide the same rider until a new trip, especially after a tunnel.
        if rescanNeeded, now - scanStarted >= 20, clients.count < 5,
           let central, central.state == .poweredOn {
            central.stopScan()
            scan(using: central)
        }
        for client in Array(clients.values) {
            if now - max(client.began, client.responseAt) > 16 || (!client.matched && now - client.began > 14) {
                disconnect(client.device, delay: client.matched ? 4 : 25)
            }
        }
        // A read or notification can create this slot's frame before the tick.
        // Publish to all subscribers even when one peer got it first.
        guard let packet = frame(at: now), publishedAt != lastSent else { return }
        publishedAt = lastSent
        broadcast(packet)
        for client in clients.values { exchange(client, at: now) }
    }

    func stop() {
        active = false
        onHint = nil
        resetReception()
        if central?.state == .poweredOn {
            central?.stopScan()
            for client in clients.values {
                client.device.delegate = nil
                central?.cancelPeripheralConnection(client.device)
            }
        }
        clients.removeAll()
        retry.removeAll()
        if host?.state == .poweredOn {
            host?.stopAdvertising()
            host?.removeAllServices()
        }
        host?.delegate = nil
        central?.delegate = nil
        host = nil
        central = nil
        channel = nil
        lastPacket = nil
        sample = nil
        hint = nil
        expected = nil
        ready = false
    }

    private func resetReception() {
        for worker in workers.values { worker.cancel() }
        workers.removeAll()
        origins.removeAll()
        verified.removeAll()
        hint = nil
        nearby = 0
        receipt = RadioReceipt()
        counter = NearbyPassengers()
        lastPacket = nil
        lastSent = 0
        publishedAt = 0
    }

    private func scan(using central: CBCentralManager) {
        scanStarted = unixTime()
        rescanNeeded = false
        central.scanForPeripherals(withServices: [Self.service])
    }

    // Receiving a subscription update may wake an iPhone even when no
    // location callbacks arrive. Never respond with a stale measurement.
    private func frame(at now: Int) -> Data? {
        guard expected != nil, central != nil else { return nil }
        if now / 5 != lastSent / 5 || lastPacket == nil {
            let measured = sample.flatMap { (now - 12 ... now).contains($0.at) ? $0 : nil }
            lastPacket = tag.packet(measured, at: now, radio: counter.own(at: now))
            lastSent = now
        }
        return lastPacket
    }

    private func receive(_ data: Data, from id: UUID? = nil) {
        let now = unixTime()
        guard let expected, active else { return }
        // An iPhone can be both central and peripheral. Authenticate each
        // packet once, regardless of which side saw the other phone first.
        if let id {
            if let time = verified[data], (0...16).contains(now - time) {
                clients[id]?.matched = true
                return
            }
            if workers[data] != nil { origins[data] = id; return }
        }
        guard workers.count < 3, workers[data] == nil, counter.accepts(data, at: now) else { return }
        // A central measured the signal on discovery. A write to our own
        // service does not provide RSSI and must authenticate before counting.
        if id != nil { counter.record(data, at: now) }
        let background = UIApplication.shared.applicationState == .background
        let tag = tag
        workers[data] = Task.detached(priority: .utility) { [weak self] in
            let result = tag.match(data, expected: expected, at: now)
            if !Task.isCancelled { await self?.matched(result, packet: data, id: id, received: now, background: background) }
        }
    }

    private func matched(_ result: RideTag.Match?, packet: Data, id: UUID?, received: Int, background: Bool) {
        let sender = origins.removeValue(forKey: packet) ?? id
        guard workers.removeValue(forKey: packet) != nil, active, let result else { return }
        let now = unixTime()
        guard (0...16).contains(now - received) else { return }
        receipt.record(result, at: received, inBackground: background)
        verified[packet] = now
        if let sender { clients[sender]?.matched = true }
        counter.record(packet, at: now)
        nearby = counter.count(at: now)
        guard let sample = result.sample, sample.fresh(at: now), sample.at > (hint?.at ?? 0) else { return }
        hint = sample
        onHint?()
    }

    private func disconnect(_ peripheral: CBPeripheral, delay: Int = 6) {
        guard clients.removeValue(forKey: peripheral.identifier) != nil else { return }
        peripheral.delegate = nil
        if central?.state == .poweredOn { central?.cancelPeripheralConnection(peripheral) }
        if retry.count < 64 { retry[peripheral.identifier] = unixTime() + delay }
    }

    private func exchange(_ client: Client, at now: Int) {
        guard let pipe = client.pipe, client.device.state == .connected,
              let packet = frame(at: now) else { return }
        if now - client.readAt >= 5 && (!pipe.isNotifying || now - client.responseAt > 9) {
            client.readAt = now
            client.device.readValue(for: pipe)
        }
        if client.writtenAt != lastSent {
            client.writtenAt = lastSent
            client.device.writeValue(packet, for: pipe, type: .withResponse)
        }
    }

    private func broadcast(_ data: Data) {
        guard ready, let host, host.state == .poweredOn, let channel,
              channel.subscribedCentrals?.isEmpty == false else { return }
        host.updateValue(data, for: channel, onSubscribedCentrals: nil)
    }

    private func updateAvailability() {
        active = central?.isScanning == true || host?.isAdvertising == true
        if !active { resetReception() }
    }
}

extension PassengerRelay: @preconcurrency CBCentralManagerDelegate, @preconcurrency CBPeripheralDelegate {
    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        guard self.central === central else { return }
        if central.state == .poweredOn {
            scan(using: central)
        } else {
            for client in clients.values { client.device.delegate = nil }
            clients.removeAll()
            retry.removeAll()
        }
        updateAvailability()
    }

    func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                        advertisementData: [String: Any], rssi RSSI: NSNumber) {
        guard self.central === central, clients[peripheral.identifier] == nil,
              (retry[peripheral.identifier] ?? 0) <= unixTime() else { return }
        guard (-82 ... -1).contains(RSSI.intValue), clients.count < 5 else {
            rescanNeeded = true
            return
        }
        clients[peripheral.identifier] = Client(peripheral)
        peripheral.delegate = self
        central.connect(peripheral)
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        guard self.central === central, clients[peripheral.identifier] != nil else { return }
        peripheral.discoverServices([Self.service])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: (any Error)?) {
        disconnect(peripheral)
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: (any Error)?) {
        disconnect(peripheral)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: (any Error)?) {
        guard error == nil, let service = peripheral.services?.first(where: { $0.uuid == Self.service }) else {
            disconnect(peripheral)
            return
        }
        peripheral.discoverCharacteristics([Self.progress], for: service)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: (any Error)?) {
        guard error == nil, service.uuid == Self.service, let client = clients[peripheral.identifier],
              let pipe = service.characteristics?.first(where: { $0.uuid == Self.progress }),
              pipe.properties.contains([.read, .write]) else { disconnect(peripheral); return }
        client.pipe = pipe
        if pipe.properties.contains(.notify) { peripheral.setNotifyValue(true, for: pipe) }
        exchange(client, at: unixTime())
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: (any Error)?) {
        guard error == nil, let data = characteristic.value, data.count == RideTag.size,
              let client = clients[peripheral.identifier], characteristic === client.pipe else { return }
        client.responseAt = unixTime()
        receive(data, from: peripheral.identifier)
        exchange(client, at: client.responseAt)
    }

    func peripheral(_ peripheral: CBPeripheral, didModifyServices invalidatedServices: [CBService]) {
        if invalidatedServices.contains(where: { $0.uuid == Self.service }) { disconnect(peripheral) }
    }
}

extension PassengerRelay: @preconcurrency CBPeripheralManagerDelegate {
    func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        guard peripheral === host else { return }
        ready = false
        channel = nil
        if peripheral.state == .poweredOn {
            let service = CBMutableService(type: Self.service, primary: true)
            let pipe = CBMutableCharacteristic(type: Self.progress, properties: [.read, .write, .notify],
                                               value: nil, permissions: [.readable, .writeable])
            service.characteristics = [pipe]
            channel = pipe
            peripheral.add(service)
        }
        updateAvailability()
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didAdd service: CBService, error: (any Error)?) {
        guard error == nil, peripheral === host, service.uuid == Self.service, peripheral.state == .poweredOn else { return }
        ready = true
        peripheral.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [Self.service]])
    }

    func peripheralManagerDidStartAdvertising(_ peripheral: CBPeripheralManager, error: (any Error)?) {
        updateAvailability()
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveRead request: CBATTRequest) {
        guard peripheral === host, ready, request.characteristic.uuid == Self.progress,
              request.offset == 0, let packet = frame(at: unixTime()) else {
            peripheral.respond(to: request, withResult: .requestNotSupported)
            return
        }
        request.value = packet
        peripheral.respond(to: request, withResult: .success)
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        guard let request = requests.first else { return }
        guard peripheral === host, ready, requests.count == 1, request.characteristic.uuid == Self.progress,
              request.offset == 0, let data = request.value, data.count == RideTag.size else {
            peripheral.respond(to: request, withResult: .invalidAttributeValueLength)
            return
        }
        peripheral.respond(to: request, withResult: .success)
        receive(data)
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral,
                           didSubscribeTo characteristic: CBCharacteristic) {
        guard peripheral === host, ready, let channel, characteristic === channel,
              let packet = frame(at: unixTime()) else { return }
        peripheral.updateValue(packet, for: channel, onSubscribedCentrals: [central])
    }

    func peripheralManagerIsReady(toUpdateSubscribers peripheral: CBPeripheralManager) {
        if let packet = frame(at: unixTime()) { broadcast(packet) }
    }
}
