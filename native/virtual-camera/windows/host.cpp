// SPDX-License-Identifier: MIT
#include <windows.h>
#include <iostream>
#include <string>
#include <fcntl.h>
#include <io.h>
#include <wrl/client.h>
#include "host-session.h"

namespace {
bool deployed(const wchar_t* clsid) {
    wchar_t exe[MAX_PATH], dll[MAX_PATH];
    const DWORD count = GetModuleFileNameW(nullptr, exe, MAX_PATH);
    if (!count || count >= MAX_PATH) return false;
    const std::wstring path(exe);
    const auto expected = path.substr(0, path.find_last_of(L'\\') + 1) + L"CameraSource.dll";
    const auto key = std::wstring(L"SOFTWARE\\Classes\\CLSID\\") + clsid + L"\\InprocServer32";
    DWORD size = sizeof dll;
    return RegGetValueW(HKEY_LOCAL_MACHINE, key.c_str(), nullptr, RRF_RT_REG_SZ, nullptr, dll, &size) == ERROR_SUCCESS &&
        !_wcsicmp(expected.c_str(), dll) && GetFileAttributesW(dll) != INVALID_FILE_ATTRIBUTES;
}

int run() {
    wchar_t clsid[40];
    if (!StringFromGUID2(CameraClsid, clsid, 40) || !deployed(clsid)) {
        std::cout << 'M' << std::flush;
        return 1;
    }
    constexpr auto kind = MFVirtualCameraType_SoftwareCameraSource;
    BOOL supported = FALSE;
    auto hr = MFIsVirtualCameraTypeSupported(kind, &supported);
    if (FAILED(hr) || !supported) {
        std::cout << (FAILED(hr) ? failureCode(hr) : 'U') << std::flush;
        return 1;
    }
    Microsoft::WRL::ComPtr<IMFVirtualCamera> camera;
    hr = MFCreateVirtualCamera(kind, MFVirtualCameraLifetime_Session, MFVirtualCameraAccess_CurrentUser,
        L"Scrcpy Plus", clsid, nullptr, 0, &camera);
    if (FAILED(hr)) {
        std::cout << failureCode(hr) << std::flush;
        return 1;
    }
    return streamCamera(*camera.Get(), std::cin, std::cout);
}
} // namespace

int wmain(int argc, wchar_t** argv) {
    if (argc != 2 || wcscmp(argv[1], L"--stream") ||
        GetFileType(GetStdHandle(STD_INPUT_HANDLE)) != FILE_TYPE_PIPE ||
        _setmode(_fileno(stdin), _O_BINARY) == -1) return 1;
    // One publisher per desktop session. A second host must not reopen and
    // tear down the first caller's camera (MF keys cameras by parameters).
    HANDLE guard = CreateMutexW(nullptr, FALSE, L"Local\\ScrcpyPlusCamera.740928d2");
    if (!guard || GetLastError() == ERROR_ALREADY_EXISTS) {
        std::cout << 'B' << std::flush;
        if (guard) CloseHandle(guard);
        return 1;
    }
    int status = 1;
    if (SUCCEEDED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) {
        if (SUCCEEDED(MFStartup(MF_VERSION))) {
            status = run();
            MFShutdown();
        }
        CoUninitialize();
    }
    CloseHandle(guard);
    return status;
}
