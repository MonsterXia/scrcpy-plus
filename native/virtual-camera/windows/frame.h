// SPDX-License-Identifier: MIT
#pragma once
#include <windows.h>
#include <ks.h>
#include <mutex>
#include <cstring>

inline constexpr GUID CameraClsid = {0x740928d2,0x4579,0x452f,{0x81,0x93,0x27,0x7f,0x55,0xce,0x9d,0x4b}};
inline constexpr GUID FrameProperty = {0xd39c9eeb,0xc9d1,0x4eb4,{0x92,0xaa,0xa3,0xc0,0x83,0x98,0xa4,0x43}};
inline constexpr ULONG FrameWidth = 640, FrameHeight = 360, FrameBytes = FrameWidth * FrameHeight * 4;
inline constexpr ULONG FrameWrite = 1, FrameClear = 2;
inline constexpr ULONGLONG FrameTimeoutMs = 800;

// A separate, write-only mailbox in each MF source. No globally named memory,
// files or sockets. Expire even if the writer disappears mid-transfer.
class FrameStore {
    std::mutex mutex;
    BYTE pixels[FrameBytes]{};
    ULONGLONG expires = 0;
    void erase() {
        SecureZeroMemory(pixels, FrameBytes);
        expires = 0;
    }
public:
    ~FrameStore() { erase(); }

    HRESULT set(PKSPROPERTY property, ULONG length, void* data, ULONG size, ULONG* returned) {
        if (returned) *returned = 0;
        if (!property || length < sizeof(KSPROPERTY)) return E_INVALIDARG;
        if (property->Set != FrameProperty || property->Flags != KSPROPERTY_TYPE_SET)
            return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
        std::lock_guard lock(mutex);
        if (property->Id == FrameClear && data && size == 1) {
            erase();
            return S_OK;
        }
        if (property->Id != FrameWrite || !data || size != FrameBytes) return E_INVALIDARG;
        std::memcpy(pixels, data, FrameBytes);
        expires = GetTickCount64() + FrameTimeoutMs;
        return S_OK;
    }

    void read(BYTE* dest) {
        std::lock_guard lock(mutex);
        if (expires && GetTickCount64() >= expires) erase();
        std::memcpy(dest, pixels, FrameBytes);
    }

    void clear() {
        std::lock_guard lock(mutex);
        erase();
    }
};
