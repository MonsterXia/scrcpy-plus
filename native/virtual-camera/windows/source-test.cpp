// SPDX-License-Identifier: MIT
// Load this build directly: no COM registration, camera enumeration or frame server required.
#include <windows.h>
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <ks.h>
#include <ksmedia.h>
#include <ksproxy.h>
#include <wrl/client.h>
#include <cstdio>
#include <cstdlib>
#include <vector>
#include "frame.h"

using Microsoft::WRL::ComPtr;
static void check(bool ok, const char* expr, int line, HRESULT hr = S_OK) {
    if (ok) return;
    std::fprintf(stderr, "line %d: %s failed (0x%08lx)\n", line, expr, hr);
    std::exit(1);
}
#define EXPECT(expr) check((expr), #expr, __LINE__)
#define OK(call) do { HRESULT hr_ = (call); check(hr_ == S_OK, #call, __LINE__, hr_); } while (0)

template<class Fn>
Fn load(HMODULE module, const char* name) {
    auto proc = GetProcAddress(module, name);
    EXPECT(proc != nullptr);
    Fn fn;
    static_assert(sizeof(fn) == sizeof(proc));
    std::memcpy(&fn, &proc, sizeof(fn));
    return fn;
}

static ComPtr<IUnknown> event(IMFMediaEventGenerator* generator, MediaEventType expected) {
    ComPtr<IMFMediaEvent> message;
    const auto deadline = GetTickCount64() + 3000;
    HRESULT hr;
    while ((hr = generator->GetEvent(MF_EVENT_FLAG_NO_WAIT, &message)) == MF_E_NO_EVENTS_AVAILABLE) {
        EXPECT(GetTickCount64() < deadline);
        Sleep(2);
    }
    OK(hr);
    MediaEventType type;
    OK(message->GetStatus(&hr));
    OK(hr);
    OK(message->GetType(&type));
    EXPECT(type == expected);
    PROPVARIANT data{};
    OK(message->GetValue(&data));
    ComPtr<IUnknown> value;
    if (data.vt == VT_UNKNOWN) value = data.punkVal;
    OK(PropVariantClear(&data));
    return value;
}

struct Session {
    ComPtr<IMFMediaSourceEx> source;
    ComPtr<IMFPresentationDescriptor> presentation;
    ComPtr<IMFMediaStream2> stream;
    ComPtr<IKsControl> control;

    explicit Session(IMFActivate* a) {
        OK(a->ActivateObject(IID_PPV_ARGS(&source)));
        OK(a->ActivateObject(IID_PPV_ARGS(&control)));
        ComPtr<IMFMediaSourceEx> same;
        OK(control.As(&same));
        EXPECT(same.Get() == source.Get());
        ComPtr<IMFAttributes> attrs;
        OK(source->GetSourceAttributes(&attrs));
        EXPECT(MFGetAttributeUINT32(attrs.Get(), FrameProperty, 0) == 17);
        attrs.Reset();
        OK(source->GetStreamAttributes(0, &attrs));
        GUID category;
        OK(attrs->GetGUID(MF_DEVICESTREAM_STREAM_CATEGORY, &category));
        EXPECT(category == PINNAME_VIDEO_CAPTURE);
        EXPECT(MFGetAttributeUINT32(attrs.Get(), MF_DEVICESTREAM_STREAM_ID, 1) == 0);
        OK(source->CreatePresentationDescriptor(&presentation));
        PROPVARIANT pos{};
        OK(presentation->DeselectStream(0));
        EXPECT(FAILED(source->Start(presentation.Get(), nullptr, &pos)));
        OK(presentation->SelectStream(0));
        EXPECT(source->Pause() == MF_E_INVALID_STATE_TRANSITION);
        start();
    }

    void start() {
        PROPVARIANT pos{};
        OK(source->Start(presentation.Get(), nullptr, &pos));
        auto current = event(source.Get(), stream ? MEUpdatedStream : MENewStream);
        EXPECT(current.Get() != nullptr);
        OK(current.As(&stream));
        event(stream.Get(), MEStreamStarted);
        event(source.Get(), MESourceStarted);
    }

    void stop() {
        OK(source->Stop());
        event(stream.Get(), MEStreamStopped);
        event(source.Get(), MESourceStopped);
        EXPECT(FAILED(stream->RequestSample(nullptr)));
    }

    HRESULT property(ULONG id, BYTE* pixels, ULONG size, ULONG flags = KSPROPERTY_TYPE_SET) {
        KSPROPERTY p{ FrameProperty, id, flags };
        ULONG returned = 0;
        return control->KsProperty(&p, sizeof(p), pixels, size, &returned);
    }

    void verify(bool painted) {
        OK(stream->RequestSample(presentation.Get()));
        auto item = event(stream.Get(), MEMediaSample);
        EXPECT(item.Get() != nullptr);
        ComPtr<IMFSample> sample;
        OK(item.As(&sample));
        ComPtr<IMFPresentationDescriptor> token;
        OK(sample->GetUnknown(MFSampleExtension_Token, IID_PPV_ARGS(&token)));
        EXPECT(token.Get() == presentation.Get());
        LONGLONG time, duration;
        OK(sample->GetSampleTime(&time));
        OK(sample->GetSampleDuration(&duration));
        EXPECT(time > 0 && duration == 10000000 / 15);
        ComPtr<IMFMediaBuffer> buffer;
        OK(sample->GetBufferByIndex(0, &buffer));
        BYTE* bytes;
        DWORD size;
        OK(buffer->Lock(&bytes, nullptr, &size));
        EXPECT(size == FrameWidth * FrameHeight * 2);
        for (DWORD i = 0; i < size; i += 4) {
            const BYTE black[]{16, 128, 16, 128};
            const BYTE red[]{82, 90, 82, 240};
            const BYTE blue[]{41, 240, 41, 110};
            auto expected = painted ? (i < size / 2 ? red : blue) : black;
            EXPECT(std::memcmp(bytes + i, expected, 4) == 0);
        }
        OK(buffer->Unlock());
    }
};

static void run(HMODULE dll) {
    auto factoryFor = load<decltype(&DllGetClassObject)>(dll, "DllGetClassObject");
    ComPtr<IClassFactory> factory;
    EXPECT(factoryFor(GUID_NULL, IID_PPV_ARGS(&factory)) == CLASS_E_CLASSNOTAVAILABLE);
    OK(factoryFor(CameraClsid, IID_PPV_ARGS(&factory)));
    ComPtr<IMFActivate> activation;
    OK(factory->CreateInstance(nullptr, IID_PPV_ARGS(&activation)));
    OK(activation->SetUINT32(FrameProperty, 17));
    Session a(activation.Get());
    EXPECT(activation->DetachObject() == E_NOTIMPL);
    EXPECT(activation->ShutdownObject() == E_NOTIMPL);
    activation.Reset();
    OK(factory->CreateInstance(nullptr, IID_PPV_ARGS(&activation)));
    OK(activation->SetUINT32(FrameProperty, 17));
    Session b(activation.Get());
    std::vector<BYTE> pixels(FrameBytes);
    for (ULONG i = 0; i < FrameBytes; i += 4) pixels[i + (i < FrameBytes / 2 ? 0 : 2)] = 255;
    EXPECT(FAILED(a.property(FrameWrite, pixels.data(), FrameBytes - 1)));
    EXPECT(FAILED(a.property(FrameWrite, pixels.data(), FrameBytes, KSPROPERTY_TYPE_GET)));
    a.verify(false);
    OK(a.property(FrameWrite, pixels.data(), FrameBytes));
    a.verify(true);
    b.verify(false);
    BYTE zero = 0;
    OK(a.property(FrameClear, &zero, 1));
    a.verify(false);
    OK(a.property(FrameWrite, pixels.data(), FrameBytes));
    Sleep(900);
    a.verify(false);
    OK(a.property(FrameWrite, pixels.data(), FrameBytes));
    a.stop();
    OK(a.property(FrameWrite, pixels.data(), FrameBytes)); // a late write while stopped
    a.start();
    a.verify(false);
    a.stop();
    OK(a.source->Shutdown());
    EXPECT(a.property(FrameWrite, pixels.data(), FrameBytes) == MF_E_SHUTDOWN);
    EXPECT(a.stream->RequestSample(nullptr) == MF_E_SHUTDOWN);
    OK(b.stream->RequestSample(nullptr));
    OK(b.source->Shutdown()); // outstanding request must neither leak nor keep the module loaded
}

int wmain(int argc, wchar_t** argv) {
    EXPECT(argc == 2);
    OK(CoInitializeEx(nullptr, COINIT_MULTITHREADED));
    OK(MFStartup(MF_VERSION, MFSTARTUP_LITE));
    auto dll = LoadLibraryExW(argv[1], nullptr, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    EXPECT(dll != nullptr);
    auto unload = load<decltype(&DllCanUnloadNow)>(dll, "DllCanUnloadNow");
    run(dll);
    for (int i = 0; i < 300 && unload() == S_FALSE; ++i) Sleep(10);
    OK(unload());
    EXPECT(FreeLibrary(dll) != FALSE);
    OK(MFShutdown());
    CoUninitialize();
    std::puts("PASS: COM activation identity, YUY2 rows, token, isolation, malformed/get, clear, expiry, late write, stop/restart, shutdown and unload");
}
