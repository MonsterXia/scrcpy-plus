// SPDX-License-Identifier: MIT
#include <windows.h>
#include <cassert>
#include <sstream>
#include <iostream>
#include <thread>
#include "host-session.h"

// No MF initialization, registration or activation. Substitute only the
// operating system calls and feed the production reader arbitrary byte cuts.
struct TestCamera {
    std::string calls;
    HRESULT start = S_OK, write = S_OK, stop = S_OK;
    HRESULT clear = S_OK, remove = S_OK, shutdown = S_OK, nextWrite = S_OK;
    HRESULT Start(IMFAsyncCallback*) { calls += 'S'; return start; }
    HRESULT SendCameraProperty(REFGUID guid, ULONG id, ULONG flags, void* extra, ULONG extraSize,
                               void* data, ULONG length, ULONG*) {
        assert(guid == FrameProperty && flags == KSPROPERTY_TYPE_SET && !extra && !extraSize);
        const auto bytes = static_cast<const BYTE*>(data);
        if (id == FrameClear) {
            assert(length == 1 && !bytes[0]);
            calls += 'C';
            return clear;
        }
        assert(id == FrameWrite && length == FrameBytes && bytes[0] == 26 && bytes[length - 1] == 26);
        calls += 'F';
        return calls == "SF" ? write : nextWrite;
    }
    HRESULT Stop() { calls += 'T'; return stop; }
    HRESULT Remove() { calls += 'R'; return remove; }
    HRESULT Shutdown() { calls += 'X'; return shutdown; }
};
int main() {
    auto check = [](TestCamera camera, DWORD bytes, const char* expected, const char* events, int status,
                    bool stall = false) {
        HANDLE in, writer;
        assert(CreatePipe(&in, &writer, nullptr, 0));
        std::thread send([=] {
            if (bytes && SUCCEEDED(camera.start)) {
                std::vector<BYTE> pixels(bytes, 26);
                DWORD written;
                assert(WriteFile(writer, pixels.data(), bytes, &written, nullptr) && written == bytes);
            }
            if (!stall) assert(CloseHandle(writer));
        });
        std::ostringstream out;
        assert(streamCamera(camera, in, out) == status);
        assert(CloseHandle(in));
        send.join();
        if (stall) assert(CloseHandle(writer));
        assert(camera.calls == expected && out.str() == events);
    };
    check({}, FrameBytes * 2, "SFFCTRX", "RAAC", 0);
    check({}, 0, "SCTRX", "RC", 0);
    check({}, FrameBytes - 1, "SCTRX", "RE", 1);
    // Keep stdin open after a complete frame and after a partial next frame.
    check({}, FrameBytes, "SFCTRX", "RAE", 1, true);
    check({}, FrameBytes + 1024, "SFCTRX", "RAE", 1, true);
    check({{}, E_ACCESSDENIED}, FrameBytes, "SX", "D", 1);
    check({{}, MF_E_VIDEO_DEVICE_LOCKED}, FrameBytes, "SX", "B", 1);
    check({{}, REGDB_E_CLASSNOTREG}, FrameBytes, "SX", "M", 1);
    for (HRESULT reason : { E_ACCESSDENIED, MF_E_VIDEO_DEVICE_LOCKED, REGDB_E_CLASSNOTREG }) {
        TestCamera rejected;
        rejected.start = reason;
        rejected.shutdown = E_FAIL;
        check(rejected, 0, "SX", "E", 1);
    }
    check({{}, S_OK, E_ACCESSDENIED}, FrameBytes, "SFCTRX", "RD", 1);
    check({{}, S_OK, S_OK, E_FAIL}, FrameBytes, "SFCTRX", "RAE", 1);
    // Revocation after an accepted frame must not mask failed cleanup.
    TestCamera revoked;
    revoked.nextWrite = E_ACCESSDENIED;
    check(revoked, FrameBytes * 2, "SFFCTRX", "RAD", 1);
    for (auto member : { &TestCamera::clear, &TestCamera::stop, &TestCamera::remove, &TestCamera::shutdown }) {
        auto failed = revoked;
        failed.*member = E_ACCESSDENIED;
        check(failed, FrameBytes * 2, "SFFCTRX", "RAE", 1);
    }
    std::cout << "PASS: camera host reader, revocation and cleanup\n";
}
