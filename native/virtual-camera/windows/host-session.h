// SPDX-License-Identifier: MIT
#pragma once
#include <mfapi.h>
#include <mferror.h>
#include <mfvirtualcamera.h>
#include <algorithm>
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

// The host is the only reader of this private pipe. A blocking read of a
// whole frame could resume long after the source expired and refill it with
// old pixels. Use one deadline even if bytes keep arriving in small chunks.
inline HRESULT readFrame(HANDLE input, BYTE* pixels) {
    const auto deadline = GetTickCount64() + FrameTimeoutMs;
    DWORD offset = 0;
    while (offset < FrameBytes) {
        if (GetTickCount64() >= deadline) return E_FAIL;
        DWORD available = 0;
        if (!PeekNamedPipe(input, nullptr, 0, nullptr, &available, nullptr))
            return GetLastError() == ERROR_BROKEN_PIPE && !offset ? S_FALSE : E_FAIL;
        if (!available) {
            Sleep(2);
            continue;
        }
        DWORD count = 0;
        if (!ReadFile(input, pixels + offset, (std::min)(available, FrameBytes - offset), &count, nullptr) ||
            !count) return E_FAIL;
        offset += count;
    }
    return GetTickCount64() < deadline ? S_OK : E_FAIL;
}

// The stream is private to the parent. Never place a frame in a log, a
// named mapping or a user-writable file. EOF and a partial frame both revoke.
template<typename Camera>
int streamCamera(Camera& camera, HANDLE input, std::ostream& output) {
    std::vector<BYTE> pixels(FrameBytes);
    auto send = [&](ULONG id, ULONG length) {
        ULONG unused = 0;
        return camera.SendCameraProperty(FrameProperty, id, KSPROPERTY_TYPE_SET,
            nullptr, 0, pixels.data(), length, &unused);
    };
    HRESULT hr = camera.Start(nullptr);
    if (FAILED(hr)) {
        // Until Start succeeds this is only a configuration or a reopened
        // camera. Remove could invalidate an existing session we don't own.
        // https://learn.microsoft.com/windows/win32/api/mfvirtualcamera/nf-mfvirtualcamera-imfvirtualcamera-start
        if (FAILED(camera.Shutdown())) hr = E_FAIL;
        output << failureCode(hr) << std::flush;
        return 1;
    }
    output << 'R' << std::flush;
    while (output) {
        hr = readFrame(input, pixels.data());
        if (hr != S_OK) break; // S_FALSE is clean EOF between frames.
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
    if (!output) hr = E_FAIL;
    // A permission error alone would imply the stream was safely torn down.
    for (HRESULT cleanup : {cleared, stopped, removed, shutdown})
        if (FAILED(cleanup)) hr = E_FAIL;
    output << (FAILED(hr) ? failureCode(hr) : 'C') << std::flush;
    return FAILED(hr) || !output ? 1 : 0;
}
