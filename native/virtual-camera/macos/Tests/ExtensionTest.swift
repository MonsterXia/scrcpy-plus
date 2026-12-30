// SPDX-License-Identifier: MIT
import CoreMedia
import CoreVideo
import Foundation

// In-memory samples only. Never start the CMIO service or open an actual camera.
@main
enum ExtensionTest {
    static let black: UInt32 = 0xff000000
    static let blue: UInt32 = 0xff0000ff
    static let red: UInt32 = 0xffff0000

    static func time(_ ns: UInt64) -> CMTime {
        CMTime(value: Int64(ns), timescale: 1_000_000_000)
    }

    static func paint(_ image: CVPixelBuffer, first: UInt32, last: UInt32) {
        precondition(CVPixelBufferLockBaseAddress(image, []) == kCVReturnSuccess)
        defer { CVPixelBufferUnlockBaseAddress(image, []) }
        let start = CVPixelBufferGetBaseAddress(image)!
        let stride = CVPixelBufferGetBytesPerRow(image)
        let height = CVPixelBufferGetHeight(image)
        for y in 0..<height {
            start.advanced(by: y * stride).initializeMemory(as: UInt32.self,
                repeating: y == 0 ? first : last, count: CVPixelBufferGetWidth(image))
        }
    }

    static func input(_ ns: UInt64, width: Int = CameraFormat.width,
                      type: OSType = kCVPixelFormatType_32BGRA) -> CMSampleBuffer {
        var image: CVPixelBuffer?
        precondition(CVPixelBufferCreate(kCFAllocatorDefault, width, CameraFormat.height,
                                         type, nil, &image) == kCVReturnSuccess)
        paint(image!, first: blue, last: red)
        var format: CMVideoFormatDescription?
        precondition(CMVideoFormatDescriptionCreateForImageBuffer(
            allocator: kCFAllocatorDefault, imageBuffer: image!, formatDescriptionOut: &format
        ) == noErr)
        var timing = CMSampleTimingInfo(duration: CameraFrames.duration,
                                         presentationTimeStamp: time(ns), decodeTimeStamp: .invalid)
        var sample: CMSampleBuffer?
        precondition(CMSampleBufferCreateReadyWithImageBuffer(
            allocator: kCFAllocatorDefault, imageBuffer: image!, formatDescription: format!,
            sampleTiming: &timing, sampleBufferOut: &sample
        ) == noErr)
        return sample!
    }

    static func expect(_ frames: CameraFrames, at now: UInt64, first: UInt32 = black, last: UInt32 = black) {
        let sample = frames.output(at: time(now), now: now)!
        precondition(CMSampleBufferGetPresentationTimeStamp(sample) == time(now))
        precondition(CMSampleBufferGetDuration(sample) == CMTime(value: 1, timescale: 15))
        let image = CMSampleBufferGetImageBuffer(sample)!
        precondition(CVPixelBufferGetWidth(image) == 640 && CVPixelBufferGetHeight(image) == 360)
        precondition(CVPixelBufferGetPixelFormatType(image) == kCVPixelFormatType_32BGRA)
        precondition(CVPixelBufferLockBaseAddress(image, .readOnly) == kCVReturnSuccess)
        defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
        let start = CVPixelBufferGetBaseAddress(image)!
        let stride = CVPixelBufferGetBytesPerRow(image)
        precondition(start.load(as: UInt32.self) == first)
        precondition(start.load(fromByteOffset: 359 * stride + 639 * 4, as: UInt32.self) == last)
    }

    // Exercise both sides with actual CoreMedia buffers. Replace just the
    // authorization decision and CMIO transport, including its stop callback.
    static func roundTrip() throws {
        let frames = try CameraFrames()
        let writer = UUID()
        precondition(frames.reserve(writer, signingID: CameraFormat.hostID, team: "EXAMPLE123") { _ in true })
        try frames.start(at: CameraFrames.nanoseconds(CMClockGetTime(CMClockGetHostTimeClock()))!)
        let token = frames.generation!
        var status = "", submitted = 0
        var rgba = Data(count: writerFrameBytes)
        rgba[2] = 255
        rgba[writerFrameBytes - 4] = 255
        let code = writerSession(authorized: { true }, open: {
            WriterSink(submit: { sample in
                submitted += 1
                let now = CameraFrames.nanoseconds(CMSampleBufferGetPresentationTimeStamp(sample))!
                frames.accept(sample, generation: token, now: now)
                if submitted == 2 {
                    expect(frames, at: now, first: blue, last: red)
                } else {
                    expect(frames, at: now)
                }
            }, stop: { frames.stop(writer) })
        }, read: { submitted == 1 ? rgba : nil }, emit: { status += $0 })
        precondition(code == 0 && status == "RAC" && submitted == 3 && frames.owner == nil)
    }

    static func main() throws {
        try roundTrip()
        let frames = try CameraFrames()
        let writer = UUID()
        let other = UUID()
        let host = CameraFormat.hostID
        let team = "EXAMPLE123"
        let t: UInt64 = 1_000_000_000
        expect(frames, at: t)
        do {
            try frames.start(at: t)
            preconditionFailure("Unreserved writer")
        } catch CameraError.unauthorized {}
        precondition(!frames.reserve(writer, signingID: nil, team: team) { _ in true })
        precondition(!frames.reserve(writer, signingID: "foreign", team: team) { _ in true })
        precondition(!frames.reserve(writer, signingID: host, team: nil) { _ in true })
        precondition(!frames.reserve(writer, signingID: host, team: "EXAMPLE12\"") { _ in true })
        precondition(!frames.reserve(writer, signingID: host, team: team) { _ in false })
        precondition(frames.reserve(writer, signingID: host, team: team) { $0 == team })
        precondition(!frames.reserve(other, signingID: host, team: team) { _ in true })
        try frames.start(at: t)
        let token = frames.generation!
        let image = input(t)
        frames.accept(image, generation: token, now: t + 1)
        paint(CMSampleBufferGetImageBuffer(image)!, first: black, last: black)
        frames.stop(other)
        expect(frames, at: t + 799_999_999, first: blue, last: red)
        expect(frames, at: t + 800_000_000)
        expect(frames, at: t + 900_000_000)
        let next = t * 2
        frames.accept(input(next), generation: token, now: next)
        expect(frames, at: next, first: blue, last: red)
        frames.stop(writer)
        expect(frames, at: next + 1)
        precondition(frames.reserve(writer, signingID: host, team: team) { _ in true })
        try frames.start(at: next + 2)
        let second = frames.generation!
        frames.accept(input(next + 3), generation: token, now: next + 4)
        expect(frames, at: next + 4)
        for invalid in [input(next), input(next + 99), input(next + 5, width: 320),
                        input(next + 5, type: kCVPixelFormatType_32ARGB)] {
            frames.accept(input(next + 5), generation: second, now: next + 5)
            expect(frames, at: next + 5, first: blue, last: red)
            frames.accept(invalid, generation: second, now: next + 6)
            expect(frames, at: next + 6)
        }
        frames.accept(input(next + 7), generation: second, now: next + 800_000_007)
        expect(frames, at: next + 800_000_007)
        frames.stop(writer)
        precondition(frames.generation == nil && frames.owner == nil)
        print("Camera extension tests passed (synthetic frames, no service)")
    }
}
