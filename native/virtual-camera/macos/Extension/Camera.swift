// SPDX-License-Identifier: MIT
import CoreAudio
@preconcurrency import CoreMedia
import CoreMediaIO
import Foundation
import Security

// A signing identifier alone can be set by an unrelated developer. Require the
// Apple-anchored companion signed by the team configured in the extension bundle.
private func trustedCompanion(_ pid: pid_t, team: String) -> Bool {
    let attributes = [kSecGuestAttributePid as String: NSNumber(value: pid)] as CFDictionary
    let rule = "anchor apple generic and identifier \"\(CameraFormat.hostID)\" " +
               "and certificate leaf[subject.OU] = \"\(team)\""
    let flags = SecCSFlags(rawValue: 0)
    var code: SecCode?
    var requirement: SecRequirement?
    guard pid > 0, SecCodeCopyGuestWithAttributes(nil, attributes, flags, &code) == errSecSuccess,
          let code, SecRequirementCreateWithString(rule as CFString, flags, &requirement) == errSecSuccess,
          let requirement else { return false }
    return SecCodeCheckValidity(code, flags, requirement) == errSecSuccess
}

final class CameraProvider: NSObject, CMIOExtensionProviderSource {
    private let camera: CameraDevice
    private(set) lazy var provider = CMIOExtensionProvider(source: self, clientQueue: camera.queue)

    init(queue: DispatchQueue) throws {
        camera = try CameraDevice(queue: queue)
        super.init()
        try provider.addDevice(camera.device)
    }

    func connect(to client: CMIOExtensionClient) throws {}
    func disconnect(from client: CMIOExtensionClient) { camera.stopWriter(client.clientID) }

    var availableProperties: Set<CMIOExtensionProperty> { [.providerManufacturer] }
    func providerProperties(forProperties properties: Set<CMIOExtensionProperty>) throws
        -> CMIOExtensionProviderProperties {
        let result = CMIOExtensionProviderProperties(dictionary: [:])
        if properties.contains(.providerManufacturer) { result.manufacturer = "Scrcpy Plus" }
        return result
    }
    func setProviderProperties(_ providerProperties: CMIOExtensionProviderProperties) throws {}
}

private final class CameraDevice: NSObject, CMIOExtensionDeviceSource {
    let queue: DispatchQueue
    let frames: CameraFrames
    lazy var device = CMIOExtensionDevice(localizedName: CameraFormat.name, deviceID: CameraFormat.deviceID,
                                          legacyDeviceID: CameraFormat.deviceID.uuidString, source: self)
    private lazy var source = CameraStream(camera: self, direction: .source,
                                          id: UUID(uuidString: "6C516CAC-F7C4-4451-985F-A03573EBFB58")!)
    private lazy var sink = CameraStream(camera: self, direction: .sink,
                                        id: UUID(uuidString: "E01B038D-4323-4161-894B-7052D64AC3ED")!)
    private var readers = 0
    private var timer: DispatchSourceTimer?
    private var writer: CMIOExtensionClient?
    private var consuming = false

    init(queue: DispatchQueue) throws {
        self.queue = queue
        frames = try CameraFrames()
        super.init()
        try device.addStream(source.stream)
        try device.addStream(sink.stream)
    }

    var availableProperties: Set<CMIOExtensionProperty> { [.deviceModel, .deviceTransportType] }
    func deviceProperties(forProperties properties: Set<CMIOExtensionProperty>) throws
        -> CMIOExtensionDeviceProperties {
        let result = CMIOExtensionDeviceProperties(dictionary: [:])
        if properties.contains(.deviceModel) { result.model = CameraFormat.name }
        if properties.contains(.deviceTransportType) { result.transportType = Int(kAudioDeviceTransportTypeVirtual) }
        return result
    }
    func setDeviceProperties(_ deviceProperties: CMIOExtensionDeviceProperties) throws {}

    func reserve(_ client: CMIOExtensionClient) -> Bool {
        let team = Bundle.main.infoDictionary?["CameraTeamIdentifier"] as? String
        guard frames.reserve(client.clientID, signingID: client.signingID, team: team,
                             verify: { trustedCompanion(client.pid, team: $0) }) else { return false }
        writer = client
        return true
    }

    func start(_ direction: CMIOExtensionStream.Direction) throws {
        if direction == .source {
            readers += 1
        } else {
            guard let now = CameraFrames.nanoseconds(CMClockGetTime(CMClockGetHostTimeClock())) else {
                throw CameraError.unauthorized
            }
            try frames.start(at: now)
        }
        if timer == nil {
            let timer = DispatchSource.makeTimerSource(queue: queue)
            timer.schedule(deadline: .now(), repeating: .nanoseconds(1_000_000_000 / CameraFormat.fps),
                           leeway: .milliseconds(2))
            timer.setEventHandler { [weak self] in self?.tick() }
            self.timer = timer
            timer.resume()
        }
    }

    func stop(_ direction: CMIOExtensionStream.Direction) {
        if direction == .source {
            readers = max(0, readers - 1)
            stopTimerIfIdle()
        } else if let id = frames.owner {
            stopWriter(id)
        }
    }

    func stopWriter(_ id: UUID) {
        guard frames.owner == id else { return }
        frames.stop(id)
        writer = nil
        consuming = false
        if readers > 0 { tick() }
        stopTimerIfIdle()
    }

    private func stopTimerIfIdle() {
        if readers == 0 && frames.generation == nil {
            timer?.cancel()
            timer = nil
        }
    }

    private func tick() {
        let hostTime = CMClockGetTime(CMClockGetHostTimeClock())
        guard let now = CameraFrames.nanoseconds(hostTime) else { return }
        if readers > 0, let sample = frames.output(at: hostTime, now: now) {
            source.stream.send(sample, discontinuity: [], hostTimeInNanoseconds: now)
        } else {
            frames.expire(at: now)
        }

        // Drain a single-slot sink even while no meeting app is listening. Never
        // let a stalled consume callback block the independent black-frame clock.
        guard let writer, let token = frames.generation, !consuming else { return }
        consuming = true
        sink.stream.consumeSampleBuffer(from: writer) { [weak self] sample, sequence, _, _, error in
            self?.queue.async { [weak self] in
                guard let self, self.frames.generation == token else { return }
                self.consuming = false
                guard let sample, error == nil,
                      let now = CameraFrames.nanoseconds(CMClockGetTime(CMClockGetHostTimeClock())) else { return }
                self.frames.accept(sample, generation: token, now: now)
                self.sink.stream.notifyScheduledOutputChanged(
                    CMIOExtensionScheduledOutput(sequenceNumber: sequence, hostTimeInNanoseconds: now)
                )
            }
        }
    }
}

private final class CameraStream: NSObject, CMIOExtensionStreamSource {
    private unowned let camera: CameraDevice
    private let direction: CMIOExtensionStream.Direction
    private let id: UUID
    let formats: [CMIOExtensionStreamFormat]
    lazy var stream = CMIOExtensionStream(localizedName: direction == .source ? CameraFormat.name : "Scrcpy Plus Input",
                                          streamID: id, direction: direction, clockType: .hostTime, source: self)

    init(camera: CameraDevice, direction: CMIOExtensionStream.Direction, id: UUID) {
        self.camera = camera
        self.direction = direction
        self.id = id
        formats = [CMIOExtensionStreamFormat(formatDescription: camera.frames.format,
                                             maxFrameDuration: CameraFrames.duration,
                                             minFrameDuration: CameraFrames.duration, validFrameDurations: nil)]
        super.init()
    }

    var availableProperties: Set<CMIOExtensionProperty> {
        var result: Set<CMIOExtensionProperty> = [.streamActiveFormatIndex, .streamFrameDuration]
        if direction == .sink {
            result.formUnion([.streamSinkBufferQueueSize, .streamSinkBuffersRequiredForStartup])
        }
        return result
    }

    func streamProperties(forProperties properties: Set<CMIOExtensionProperty>) throws
        -> CMIOExtensionStreamProperties {
        let result = CMIOExtensionStreamProperties(dictionary: [:])
        if properties.contains(.streamActiveFormatIndex) { result.activeFormatIndex = 0 }
        if properties.contains(.streamFrameDuration) { result.frameDuration = CameraFrames.duration }
        if direction == .sink {
            if properties.contains(.streamSinkBufferQueueSize) { result.sinkBufferQueueSize = 1 }
            if properties.contains(.streamSinkBuffersRequiredForStartup) { result.sinkBuffersRequiredForStartup = 0 }
        }
        return result
    }

    func setStreamProperties(_ streamProperties: CMIOExtensionStreamProperties) throws {
        if let index = streamProperties.activeFormatIndex, index != 0 { throw CameraError.invalidProperty }
        if let duration = streamProperties.frameDuration, CMTimeCompare(duration, CameraFrames.duration) != 0 {
            throw CameraError.invalidProperty
        }
    }

    func authorizedToStartStream(for client: CMIOExtensionClient) -> Bool {
        direction == .source || camera.reserve(client)
    }
    func startStream() throws { try camera.start(direction) }
    func stopStream() throws { camera.stop(direction) }
}
