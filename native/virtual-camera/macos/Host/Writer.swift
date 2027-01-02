// SPDX-License-Identifier: MIT
import AVFoundation
import CoreAudio
import CoreMedia
import CoreMediaIO
import CoreVideo
import Darwin
import Foundation

enum WriterFailure: String, Error {
    case missing = "M"
    case denied = "D"
    case busy = "B"
    case unsupported = "U"
    case failed = "E"
}

struct WriterSink {
    let submit: (CMSampleBuffer) throws -> Void
    let stop: () throws -> Void
}

private func checkStatus(_ status: OSStatus) throws {
    switch Int(status) {
    case 0: return
    case kCMIOHardwareNotStoppedError: throw WriterFailure.busy
    case kCMIODevicePermissionsError, kCMIOHardwareSuspendedBySystemError: throw WriterFailure.denied
    case kCMIOHardwareUnsupportedOperationError, kCMIODeviceUnsupportedFormatError: throw WriterFailure.unsupported
    case kCMIOHardwareBadDeviceError, kCMIOHardwareBadStreamError: throw WriterFailure.missing
    default: throw WriterFailure.failed
    }
}

private func address(_ selector: Int) -> CMIOObjectPropertyAddress {
    CMIOObjectPropertyAddress(mSelector: UInt32(selector), mScope: UInt32(kCMIOObjectPropertyScopeGlobal), mElement: 0)
}

// A UID translation has no default-device fallback and does not enumerate
// other cameras. Keep both translation pointers scoped to the CMIO call.
private func cameraDevice() throws -> CMIODeviceID {
    var property = address(kCMIOHardwarePropertyDeviceForUID)
    let uid = CameraFormat.deviceID.uuidString as CFString
    var input = Unmanaged.passUnretained(uid)
    var device: CMIODeviceID = 0
    defer { withExtendedLifetime(uid) {} }
    try withUnsafeMutablePointer(to: &input) { source in
        try withUnsafeMutablePointer(to: &device) { destination in
            var translation = AudioValueTranslation(
                mInputData: UnsafeMutableRawPointer(source), mInputDataSize: UInt32(MemoryLayout<CFString>.size),
                mOutputData: UnsafeMutableRawPointer(destination), mOutputDataSize: UInt32(MemoryLayout<CMIODeviceID>.size))
            var used: UInt32 = 0
            try checkStatus(CMIOObjectGetPropertyData(CMIOObjectID(kCMIOObjectSystemObject), &property, 0, nil,
                UInt32(MemoryLayout<AudioValueTranslation>.size), &used, &translation))
        }
    }
    guard device != 0 else { throw WriterFailure.missing }
    return device
}

func writerStream(_ streams: [CMIOStreamID], direction: (CMIOStreamID) throws -> UInt32) throws -> CMIOStreamID {
    // Direction is relative to the application. Zero is output (the sink).
    let outputs = try streams.filter { try direction($0) == 0 }
    guard outputs.count == 1, let stream = outputs.first, stream != 0 else { throw WriterFailure.missing }
    return stream
}

private func cameraStream(_ device: CMIODeviceID) throws -> CMIOStreamID {
    var property = address(kCMIODevicePropertyStreams)
    var size: UInt32 = 0
    try checkStatus(CMIOObjectGetPropertyDataSize(device, &property, 0, nil, &size))
    let stride = MemoryLayout<CMIOStreamID>.stride
    guard Int(size) == 2 * stride else { throw WriterFailure.missing }
    var streams = [CMIOStreamID](repeating: 0, count: 2)
    var used: UInt32 = 0
    try streams.withUnsafeMutableBytes { storage in
        try checkStatus(CMIOObjectGetPropertyData(device, &property, 0, nil, size, &used, storage.baseAddress))
    }
    guard used == size else { throw WriterFailure.missing }
    return try writerStream(streams) { stream in
        var direction: UInt32 = 0
        var selector = address(kCMIOStreamPropertyDirection)
        let bytes = UInt32(MemoryLayout<UInt32>.size)
        try checkStatus(CMIOObjectGetPropertyData(stream, &selector, 0, nil, bytes, &used, &direction))
        guard used == bytes else { throw WriterFailure.missing }
        return direction
    }
}

func enqueueWriterSample(_ sample: CMSampleBuffer, to queue: CMSimpleQueue) throws {
    guard CMSimpleQueueGetCount(queue) == 0 else { throw WriterFailure.busy }
    let retained = Unmanaged.passRetained(sample)
    guard CMSimpleQueueEnqueue(queue, element: UnsafeRawPointer(retained.toOpaque())) == noErr else {
        retained.release()
        throw WriterFailure.failed
    }
    // Only the CMIO consumer dequeues and releases accepted samples.
    // Acknowledge removal from its queue, never claim a meeting displayed it.
    let deadline = DispatchTime.now() + .milliseconds(550)
    while CMSimpleQueueGetCount(queue) != 0 {
        guard DispatchTime.now() < deadline else { throw WriterFailure.failed }
        usleep(3000)
    }
}

private func openSink() throws -> WriterSink {
    let device = try cameraDevice()
    let stream = try cameraStream(device)
    var copied: Unmanaged<CMSimpleQueue>?
    try checkStatus(CMIOStreamCopyBufferQueue(stream, nil, nil, &copied))
    guard let queue = copied?.takeRetainedValue() else { throw WriterFailure.missing }
    guard CMSimpleQueueGetCount(queue) == 0 else { throw WriterFailure.busy }
    try checkStatus(CMIODeviceStartStream(device, stream))
    return WriterSink(submit: { sample in
        guard try cameraDevice() == device else { throw WriterFailure.missing }
        try enqueueWriterSample(sample, to: queue)
    }, stop: {
        try checkStatus(CMIODeviceStopStream(device, stream))
    })
}

let writerFrameBytes = CameraFormat.width * CameraFormat.height * 4

func writerSample(_ rgba: Data?) throws -> CMSampleBuffer {
    let width = CameraFormat.width, height = CameraFormat.height
    if let rgba, rgba.count != writerFrameBytes { throw WriterFailure.failed }
    var result: CVPixelBuffer?
    let attributes = [kCVPixelBufferIOSurfacePropertiesKey as String: [:] as NSDictionary] as CFDictionary
    guard CVPixelBufferCreate(kCFAllocatorDefault, width, height, kCVPixelFormatType_32BGRA,
                              attributes, &result) == kCVReturnSuccess, let image = result,
          CVPixelBufferLockBaseAddress(image, []) == kCVReturnSuccess else { throw WriterFailure.failed }
    do {
        defer { CVPixelBufferUnlockBaseAddress(image, []) }
        guard let base = CVPixelBufferGetBaseAddress(image) else { throw WriterFailure.failed }
        let pitch = CVPixelBufferGetBytesPerRow(image)
        guard pitch >= width * 4 else { throw WriterFailure.failed }
        // Preserve the renderer's top-down orientation and letterboxing.
        // The extension always receives opaque BGRA, including on clear.
        let bytes = rgba ?? Data(count: writerFrameBytes)
        bytes.withUnsafeBytes { (input: UnsafeRawBufferPointer) in
            for y in 0..<height {
                let row = base.advanced(by: y * pitch).assumingMemoryBound(to: UInt8.self)
                for x in 0..<width {
                    let dst = x * 4, src = y * width * 4 + dst
                    row[dst] = input[src + 2]
                    row[dst + 1] = input[src + 1]
                    row[dst + 2] = input[src]
                    row[dst + 3] = 255
                }
            }
        }
    }
    var format: CMVideoFormatDescription?
    try checkStatus(CMVideoFormatDescriptionCreateForImageBuffer(allocator: kCFAllocatorDefault,
        imageBuffer: image, formatDescriptionOut: &format))
    guard let format else { throw WriterFailure.failed }
    var timing = CMSampleTimingInfo(duration: CMTime(value: 1, timescale: Int32(CameraFormat.fps)),
        presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
    var sample: CMSampleBuffer?
    try checkStatus(CMSampleBufferCreateReadyWithImageBuffer(allocator: kCFAllocatorDefault,
        imageBuffer: image, formatDescription: format, sampleTiming: &timing, sampleBufferOut: &sample))
    guard let sample else { throw WriterFailure.failed }
    return sample
}

func readWriterFrame(fd: Int32, authorized: () -> Bool = { true }) throws -> Data? {
    var data = Data(count: writerFrameBytes)
    // Do not turn a late partial frame into a fresh timestamp after expiry.
    let deadline = DispatchTime.now() + .milliseconds(CameraFormat.frameTimeoutMs)
    let length = try data.withUnsafeMutableBytes { (buffer: UnsafeMutableRawBufferPointer) -> Int in
        guard let start = buffer.baseAddress else { throw WriterFailure.failed }
        var offset = 0
        while offset < buffer.count {
            guard DispatchTime.now() < deadline else { throw WriterFailure.failed }
            var poller = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
            let ready = Darwin.poll(&poller, 1, 100)
            if ready == 0 {
                guard authorized() else { throw WriterFailure.denied }
                continue
            }
            if ready < 0 && errno == EINTR { continue }
            guard ready > 0 else { throw WriterFailure.failed }
            let n = Darwin.read(fd, start.advanced(by: offset), buffer.count - offset)
            if n < 0 && errno == EINTR { continue }
            if n == 0 && offset == 0 { return 0 }
            guard n > 0, DispatchTime.now() < deadline else { throw WriterFailure.failed }
            offset += n
        }
        return offset
    }
    return length == 0 ? nil : data
}

func writerSession(authorized: () -> Bool, open: () throws -> WriterSink, read: () throws -> Data?,
                   emit: (String) throws -> Void) -> Int32 {
    var sink: WriterSink?
    var failure: WriterFailure?
    do {
        guard authorized() else { throw WriterFailure.denied }
        let stream = try open()
        sink = stream
        // Prove the stream drains before asking Electron for any mirror pixels.
        try stream.submit(writerSample(nil))
        guard authorized() else { throw WriterFailure.denied }
        try emit("R")
        while let pixels = try read() {
            try autoreleasepool {
                let sample = try writerSample(pixels)
                guard authorized() else { throw WriterFailure.denied }
                try stream.submit(sample)
                guard authorized() else { throw WriterFailure.denied }
                try emit("A")
            }
        }
    } catch {
        failure = error as? WriterFailure ?? .failed
    }
    if let sink {
        // A failed clear or stop takes precedence even when access was revoked.
        do { try sink.submit(writerSample(nil)) }
        catch { failure = .failed }
        do { try sink.stop() }
        catch { failure = .failed }
    }
    do { try emit(failure?.rawValue ?? "C") }
    catch { return 1 }
    return failure == nil ? 0 : 1
}

// Called on a worker only after explicit consent. The host's main run loop
// remains available for authorization; no capture device or session is opened.
func runWriter() -> Int32 {
    // A broken acknowledgement pipe must also run the clear/stop path.
    signal(SIGPIPE, SIG_IGN)
    if AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined {
        let completed = DispatchSemaphore(value: 0)
        AVCaptureDevice.requestAccess(for: .video) { _ in completed.signal() }
        _ = completed.wait(timeout: .now() + .seconds(12))
    }
    let authorized = { AVCaptureDevice.authorizationStatus(for: .video) == .authorized }
    return writerSession(authorized: authorized, open: openSink,
        read: { try readWriterFrame(fd: STDIN_FILENO, authorized: authorized) },
        emit: { try FileHandle.standardOutput.write(contentsOf: Data($0.utf8)) })
}
