// SPDX-License-Identifier: MIT
#pragma once
#include <mfapi.h>
#include <mferror.h>
#include <mfvirtualcamera.h>
#include <istream>
#include <ostream>
#include <vector>
#include "frame.h"

inline char failureCode(HRESULT hr) {
    if (hr == E_ACCESSDENIED || hr == HRESULT_FROM_WIN32(ERROR_ACCESS_DISABLED_BY_POLICY)) return 'D';
    if (hr == MF_E_VIDEO_DEVICE_LOCKED || hr == MF_E_VIDEO_RECORDING_DEVICE_PREEMPTED ||
        hr == HRESULT_FROM_WIN32(ERROR_BUSY) || hr == HRESULT_FROM_WIN32(ERROR_SHARING_VIOLATION)) return 'B';
    if (hr == REGDB_E_CLASSNOTREG || hr == HRESULT_FROM_WIN32(ERROR_MOD_NOT_FOUND)) return 'M';
    return 'E';
}

// The stream is private to the parent. Never place a frame in a log, a
// named mapping or a user-writable file. EOF and a partial frame both revoke.
template<typename Camera>
int streamCamera(Camera& camera, std::istream& input, std::ostream& output) {
    std::vector<BYTE> pixels(FrameBytes);
    auto send = [&](ULONG id, ULONG length) {
        ULONG unused = 0;
        return camera.SendCameraProperty(FrameProperty, id, KSPROPERTY_TYPE_SET,
            nullptr, 0, pixels.data(), length, &unused);
    };
    HRESULT hr = camera.Start(nullptr);
    if (FAILED(hr)) {
        camera.Shutdown();
        output << failureCode(hr) << std::flush;
        return 1;
    }
    output << 'R' << std::flush;
    while (output && input.read(reinterpret_cast<char*>(pixels.data()), FrameBytes)) {
        hr = send(FrameWrite, FrameBytes);
        SecureZeroMemory(pixels.data(), pixels.size());
        if (FAILED(hr)) break;
        output << 'A' << std::flush;
    }
    SecureZeroMemory(pixels.data(), pixels.size());
    const HRESULT cleared = send(FrameClear, 1);
    // Give a running client two sample periods to consume black before
    // invalidating the device. Consumers may still cache their own frames.
    if (SUCCEEDED(cleared)) Sleep(150);
    const HRESULT stopped = camera.Stop();
    const HRESULT removed = camera.Remove();
    const HRESULT shutdown = camera.Shutdown();
    if (SUCCEEDED(hr) && (input.gcount() || !input.eof())) hr = E_FAIL;
    for (HRESULT cleanup : {cleared, stopped, removed, shutdown})
        if (SUCCEEDED(hr) && FAILED(cleanup)) hr = cleanup;
    output << (FAILED(hr) ? failureCode(hr) : 'C') << std::flush;
    return FAILED(hr) || !output ? 1 : 0;
}
