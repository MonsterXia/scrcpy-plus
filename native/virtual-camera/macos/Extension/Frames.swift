// SPDX-License-Identifier: MIT
import CoreMedia
import CoreVideo
import Foundation

enum CameraError: Error {
    case pixelBuffer, format, invalidProperty, unauthorized
}

// Only the provider's serial queue touches the writer session or its single cached frame.
final class CameraFrames {
    static let duration = CMTime(value: 1, timescale: Int32(CameraFormat.fps))
    static let timeout = UInt64(CameraFormat.frameTimeoutMs) * 1_000_000
    static func nanoseconds(_ time: CMTime) -> UInt64? {
        guard time.isNumeric, time.epoch == 0, time.value >= 0 else { return nil }
        let scaled = CMTimeConvertScale(time, timescale: 1_000_000_000, method: .default)
        return scaled.isNumeric ? UInt64(exactly: scaled.value) : nil
    }

    let format: CMVideoFormatDescription
    private let black: CVPixelBuffer
    private(set) var owner: UUID?
    private(set) var generation: UUID?
    private var startedAt: UInt64 = 0
    private var latest: (image: CVPixelBuffer, time: UInt64)?

    init() throws {
        guard let buffer = Self.makeImage() else { throw CameraError.pixelBuffer }
        black = buffer
        var description: CMVideoFormatDescription?
        guard CMVideoFormatDescriptionCreateForImageBuffer(
            allocator: kCFAllocatorDefault, imageBuffer: buffer, formatDescriptionOut: &description
        ) == noErr, let description else { throw CameraError.format }
        format = description
    }

    func reserve(_ id: UUID, signingID: String?, team: String?, verify: (String) -> Bool) -> Bool {
        guard owner == nil, signingID == CameraFormat.hostID, let team, team.utf8.count == 10,
              team.utf8.allSatisfy({ (65...90).contains($0) || (48...57).contains($0) }),
              verify(team) else { return false }
        owner = id
        return true
    }

    func start(at now: UInt64) throws {
        guard owner != nil, generation == nil else { throw CameraError.unauthorized }
        startedAt = now
        generation = UUID()
    }

    func stop(_ id: UUID) {
        guard owner == id else { return }
        owner = nil
        generation = nil
        latest = nil
    }

    // Validate the producer's original host timestamp, including time spent in CMIO's queue.
    // A callback from a stopped stream must never update a new session.
    func accept(_ sample: CMSampleBuffer, generation token: UUID, now: UInt64) {
        guard token == generation else { return }
        guard let time = Self.nanoseconds(CMSampleBufferGetPresentationTimeStamp(sample)),
              time >= startedAt, time <= now, now - time < Self.timeout,
              time >= (latest?.time ?? 0),
              CMSampleBufferDataIsReady(sample),
              let input = CMSampleBufferGetImageBuffer(sample),
              CVPixelBufferGetWidth(input) == CameraFormat.width,
              CVPixelBufferGetHeight(input) == CameraFormat.height,
              CVPixelBufferGetPixelFormatType(input) == kCVPixelFormatType_32BGRA,
              !CVPixelBufferIsPlanar(input),
              let image = Self.makeImage(copying: input) else {
            latest = nil
            return
        }
        latest = (image, time)
    }

    func expire(at now: UInt64) {
        if let frame = latest, now < frame.time || now - frame.time >= Self.timeout {
            latest = nil
        }
    }

    func output(at time: CMTime, now: UInt64) -> CMSampleBuffer? {
        expire(at: now)
        var timing = CMSampleTimingInfo(duration: Self.duration, presentationTimeStamp: time,
                                        decodeTimeStamp: .invalid)
        var sample: CMSampleBuffer?
        guard CMSampleBufferCreateReadyWithImageBuffer(
            allocator: kCFAllocatorDefault, imageBuffer: latest?.image ?? black,
            formatDescription: format, sampleTiming: &timing, sampleBufferOut: &sample
        ) == noErr else { return nil }
        return sample
    }

    // Never relay a client-owned IOSurface or attachment. Copy only visible BGRA pixels.
    private static func makeImage(copying input: CVPixelBuffer? = nil) -> CVPixelBuffer? {
        let attributes = [kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any]()] as CFDictionary
        var result: CVPixelBuffer?
        guard CVPixelBufferCreate(kCFAllocatorDefault, CameraFormat.width, CameraFormat.height,
                                  kCVPixelFormatType_32BGRA, attributes, &result) == kCVReturnSuccess,
              let result, CVPixelBufferLockBaseAddress(result, []) == kCVReturnSuccess else { return nil }
        defer { CVPixelBufferUnlockBaseAddress(result, []) }
        let stride = CVPixelBufferGetBytesPerRow(result)
        let rowBytes = CameraFormat.width * 4
        guard let dest = CVPixelBufferGetBaseAddress(result), stride >= rowBytes else { return nil }
        if let input {
            guard CVPixelBufferLockBaseAddress(input, .readOnly) == kCVReturnSuccess else { return nil }
            defer { CVPixelBufferUnlockBaseAddress(input, .readOnly) }
            let srcStride = CVPixelBufferGetBytesPerRow(input)
            guard let src = CVPixelBufferGetBaseAddress(input), srcStride >= rowBytes else { return nil }
            for y in 0..<CameraFormat.height {
                let row = dest.advanced(by: y * stride)
                row.copyMemory(from: src.advanced(by: y * srcStride), byteCount: rowBytes)
                memset(row.advanced(by: rowBytes), 0, stride - rowBytes)
            }
        } else {
            for y in 0..<CameraFormat.height {
                let row = dest.advanced(by: y * stride)
                row.initializeMemory(as: UInt32.self, repeating: 0xff000000, count: CameraFormat.width)
                memset(row.advanced(by: rowBytes), 0, stride - rowBytes)
            }
        }
        return result
    }
}
