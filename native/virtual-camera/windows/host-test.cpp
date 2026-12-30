// SPDX-License-Identifier: MIT
#include <windows.h>
#include <cassert>
#include <sstream>
#include <iostream>
#include "host-session.h"

// No MF initialization, registration or activation. Substitute only the
// operating system calls and feed the production reader arbitrary byte cuts.
struct TestCamera {
    std::string calls;
    HRESULT start = S_OK, write = S_OK, stop = S_OK;
    HRESULT Start(IMFAsyncCallback*) { calls += 'S'; return start; }
    HRESULT SendCameraProperty(REFGUID guid, ULONG id, ULONG flags, void* extra, ULONG extraSize,
                               void* data, ULONG length, ULONG*) {
        assert(guid == FrameProperty && flags == KSPROPERTY_TYPE_SET && !extra && !extraSize);
        const auto bytes = static_cast<const BYTE*>(data);
        if (id == FrameClear) {
            assert(length == 1 && !bytes[0]);
            calls += 'C';
            return S_OK;
        }
        assert(id == FrameWrite && length == FrameBytes && bytes[0] == 26 && bytes[length - 1] == 26);
        calls += 'F';
        return write;
    }
    HRESULT Stop() { calls += 'T'; return stop; }
    HRESULT Remove() { calls += 'R'; return S_OK; }
    HRESULT Shutdown() { calls += 'X'; return S_OK; }
};
int main() {
    auto check = [](TestCamera camera, size_t bytes, const char* expected, const char* events, int status) {
        std::istringstream in(std::string(bytes, 26));
        std::ostringstream out;
        assert(streamCamera(camera, in, out) == status);
        assert(camera.calls == expected && out.str() == events);
    };
    check({}, FrameBytes * 2, "SFFCTRX", "RAAC", 0);
    check({}, 0, "SCTRX", "RC", 0);
    check({}, FrameBytes - 1, "SCTRX", "RE", 1);
    check({{}, E_ACCESSDENIED}, FrameBytes, "SX", "D", 1);
    check({{}, MF_E_VIDEO_DEVICE_LOCKED}, FrameBytes, "SX", "B", 1);
    check({{}, REGDB_E_CLASSNOTREG}, FrameBytes, "SX", "M", 1);
    check({{}, S_OK, E_ACCESSDENIED}, FrameBytes, "SFCTRX", "RD", 1);
    check({{}, S_OK, S_OK, E_FAIL}, FrameBytes, "SFCTRX", "RAE", 1);
    std::cout << "Camera host reader and cleanup: 8 passed\n";
}
