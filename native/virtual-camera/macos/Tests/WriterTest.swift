// SPDX-License-Identifier: MIT
// Exercise actual pipe reads and CoreMedia buffers without querying any
// device, invoking TCC, installing a system extension or opening a camera.
import CoreMedia
import CoreMediaIO
import CoreVideo
import Foundation

@main
struct WriterTest {
    static func expectFailure(_ expected: WriterFailure, _ operation: () throws -> Void) {
        do {
            try operation()
            fatalError("Expected \(expected)")
        } catch {
            precondition(error as? WriterFailure == expected)
        }
    }

    static func verify(_ sample: CMSampleBuffer, black: Bool) {
        guard let image = CMSampleBufferGetImageBuffer(sample) else { fatalError("Missing image") }
        precondition(CVPixelBufferGetWidth(image) == 640 && CVPixelBufferGetHeight(image) == 360)
        precondition(CVPixelBufferGetPixelFormatType(image) == kCVPixelFormatType_32BGRA)
        precondition(CMTimeCompare(CMSampleBufferGetDuration(sample), CMTime(value: 1, timescale: 15)) == 0)
        precondition(CMTimeCompare(CMSampleBufferGetPresentationTimeStamp(sample), .zero) > 0)
        precondition(CVPixelBufferLockBaseAddress(image, .readOnly) == kCVReturnSuccess)
        defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
        let pitch = CVPixelBufferGetBytesPerRow(image)
        let base = CVPixelBufferGetBaseAddress(image)!.assumingMemoryBound(to: UInt8.self)
        for y in 0..<360 {
            for x in 0..<640 {
                let offset = y * pitch + x * 4
                let first = !black && x == 0 && y == 0
                let last = !black && x == 639 && y == 359
                precondition(base[offset] == (first ? 30 : last ? 60 : 0))
                precondition(base[offset + 1] == (first ? 20 : last ? 50 : 0))
                precondition(base[offset + 2] == (first ? 10 : last ? 40 : 0))
                precondition(base[offset + 3] == 255)
            }
        }
    }

    static func main() throws {
        let output = try writerStream([12, 14]) { $0 == 12 ? 1 : 0 }
        precondition(output == 14)
        expectFailure(.missing) { _ = try writerStream([8, 9]) { _ in 0 } }
        expectFailure(.missing) { _ = try writerStream([9]) { _ in 1 } }
        expectFailure(.missing) { _ = try writerStream([]) { _ in 0 } }

        var frame = Data(count: writerFrameBytes)
        frame.replaceSubrange(0..<4, with: [10, 20, 30, 0] as [UInt8])
        frame.replaceSubrange((writerFrameBytes - 4)..<writerFrameBytes, with: [40, 50, 60, 128] as [UInt8])
        verify(try writerSample(frame), black: false)
        verify(try writerSample(nil), black: true)
        expectFailure(.failed) { _ = try writerSample(Data(count: writerFrameBytes - 1)) }

        // A stalled real CoreMedia queue cannot accept a second frame.
        var created: CMSimpleQueue?
        guard CMSimpleQueueCreate(allocator: kCFAllocatorDefault, capacity: 1, queueOut: &created) == noErr,
              let queue = created else { fatalError("Missing queue") }
        expectFailure(.failed) { try enqueueWriterSample(writerSample(frame), to: queue) }
        expectFailure(.busy) { try enqueueWriterSample(writerSample(nil), to: queue) }
        guard let queued = CMSimpleQueueDequeue(queue) else { fatalError("Missing retained frame") }
        verify(Unmanaged<CMSampleBuffer>.fromOpaque(queued).takeRetainedValue(), black: false)
        precondition(CMSimpleQueueGetCount(queue) == 0)

        let pipe = Pipe()
        let payload = frame
        DispatchQueue.global().async {
            pipe.fileHandleForWriting.write(payload.prefix(9))
            pipe.fileHandleForWriting.write(payload.dropFirst(9))
            pipe.fileHandleForWriting.closeFile()
        }
        let fd = pipe.fileHandleForReading.fileDescriptor
        let received = try readWriterFrame(fd: fd)
        let eof = try readWriterFrame(fd: fd)
        precondition(received == frame && eof == nil)
        pipe.fileHandleForReading.closeFile()
        let truncated = Pipe()
        truncated.fileHandleForWriting.write(Data([42]))
        truncated.fileHandleForWriting.closeFile()
        expectFailure(.failed) { _ = try readWriterFrame(fd: truncated.fileHandleForReading.fileDescriptor) }
        truncated.fileHandleForReading.closeFile()
        let idle = Pipe()
        let idleFD = idle.fileHandleForReading.fileDescriptor
        expectFailure(.denied) { _ = try readWriterFrame(fd: idleFD, authorized: { false }) }
        expectFailure(.failed) { _ = try readWriterFrame(fd: idleFD) }
        idle.fileHandleForWriting.write(payload.prefix(9))
        expectFailure(.failed) { _ = try readWriterFrame(fd: idleFD) }
        idle.fileHandleForWriting.closeFile()
        idle.fileHandleForReading.closeFile()

        for mode in ["complete", "denied", "busy", "missing", "revoke", "stalled", "truncated",
                     "stopError", "clearError", "brokenOutput", "lateRevoke", "revokeClearError", "revokeStopError"] {
            var status = "", reads = 0, writes = 0, stops = 0
            var allowed = mode != "denied"
            let code = writerSession(authorized: { allowed }, open: {
                precondition(allowed)
                if mode == "busy" { throw WriterFailure.busy }
                if mode == "missing" { throw WriterFailure.missing }
                return WriterSink(submit: { sample in
                    writes += 1
                    if mode == "stalled" && writes == 1 { throw WriterFailure.failed }
                    verify(sample, black: writes == 1 || writes == 3 || ["revoke", "truncated", "stalled"].contains(mode))
                    if mode == "clearError" && writes == 3 { throw WriterFailure.failed }
                    if mode == "revokeClearError" && writes == 3 { throw WriterFailure.denied }
                }, stop: {
                    stops += 1
                    if mode == "stopError" { throw WriterFailure.failed }
                    if mode == "revokeStopError" { throw WriterFailure.denied }
                })
            }, read: {
                reads += 1
                if mode == "truncated" { throw WriterFailure.failed }
                if mode == "revoke" { allowed = false }
                if reads == 2 && ["lateRevoke", "revokeClearError", "revokeStopError"].contains(mode) {
                    throw WriterFailure.denied
                }
                return reads == 1 ? frame : nil
            }, emit: {
                if mode == "brokenOutput" && $0 == "A" { throw WriterFailure.failed }
                status += $0
            })
            precondition(code == (mode == "complete" ? 0 : 1))
            switch mode {
            case "complete", "stopError", "clearError":
                precondition(status == (mode == "complete" ? "RAC" : "RAE"))
                precondition(stops == 1 && writes == 3 && reads == 2)
            case "revoke", "truncated":
                precondition(status == (mode == "revoke" ? "RD" : "RE"))
                precondition(stops == 1 && writes == 2 && reads == 1)
            case "lateRevoke", "revokeClearError", "revokeStopError":
                precondition(status == (mode == "lateRevoke" ? "RAD" : "RAE"))
                precondition(stops == 1 && writes == 3 && reads == 2)
            case "stalled":
                precondition(status == "E" && stops == 1 && writes == 2 && reads == 0)
            case "brokenOutput":
                precondition(status == "RE" && stops == 1 && writes == 3 && reads == 1)
            default:
                precondition(status == (mode == "busy" ? "B" : mode == "missing" ? "M" : "D"))
                precondition(stops == 0 && writes == 0 && reads == 0)
            }
        }
        print("PASS camera writer: sink selection, BGRA, timestamps, pipe, permission, busy, EOF and cleanup")
    }
}
