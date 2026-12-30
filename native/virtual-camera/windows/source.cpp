// SPDX-License-Identifier: MIT
// Windows 11 Camera Frame Server in-process source. No registration or device access here.
#include <windows.h>
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <ks.h>
#include <ksmedia.h>
#include <ksproxy.h>
#include <wrl.h>
#include <array>
#include <mutex>
#include "frame.h"
#pragma comment(lib, "runtimeobject.lib")

namespace {
using namespace Microsoft::WRL;
using Classic = RuntimeClassFlags<ClassicCom>;
using Server = Module<InProc>;
constexpr LONGLONG SampleDuration = 10'000'000 / 15;
constexpr DWORD RowBytes = FrameWidth * 2;
constexpr DWORD ImageBytes = RowBytes * FrameHeight;
static_assert(FrameWidth % 2 == 0);
#define CHECK_HR(call) do { HRESULT result_ = (call); if (FAILED(result_)) return result_; } while (0)

// A single uncompressed capture pin, top-down YUY2 with studio-range BT.601.
HRESULT makeDescriptor(IMFStreamDescriptor** result) {
    ComPtr<IMFMediaType> type;
    CHECK_HR(MFCreateMediaType(&type));
    CHECK_HR(type->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video));
    CHECK_HR(type->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_YUY2));
    CHECK_HR(MFSetAttributeSize(type.Get(), MF_MT_FRAME_SIZE, FrameWidth, FrameHeight));
    CHECK_HR(MFSetAttributeRatio(type.Get(), MF_MT_FRAME_RATE, 15, 1));
    CHECK_HR(MFSetAttributeRatio(type.Get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1));
    CHECK_HR(type->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive));
    CHECK_HR(type->SetUINT32(MF_MT_FIXED_SIZE_SAMPLES, TRUE));
    CHECK_HR(type->SetUINT32(MF_MT_ALL_SAMPLES_INDEPENDENT, TRUE));
    CHECK_HR(type->SetUINT32(MF_MT_DEFAULT_STRIDE, RowBytes));
    CHECK_HR(type->SetUINT32(MF_MT_SAMPLE_SIZE, ImageBytes));
    CHECK_HR(type->SetUINT32(MF_MT_AVG_BITRATE, ImageBytes * 8 * 15));
    CHECK_HR(type->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT601));
    CHECK_HR(type->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235));

    ComPtr<IMFStreamDescriptor> stream;
    CHECK_HR(MFCreateStreamDescriptor(0, 1, type.GetAddressOf(), &stream));
    ComPtr<IMFMediaTypeHandler> handler;
    CHECK_HR(stream->GetMediaTypeHandler(&handler));
    CHECK_HR(handler->SetCurrentMediaType(type.Get()));
    CHECK_HR(stream->SetGUID(MF_DEVICESTREAM_STREAM_CATEGORY, PINNAME_VIDEO_CAPTURE));
    CHECK_HR(stream->SetUINT32(MF_DEVICESTREAM_STREAM_ID, 0));
    CHECK_HR(stream->SetUINT32(MF_DEVICESTREAM_ATTRIBUTE_FRAMESOURCE_TYPES, MFFrameSourceTypes_Color));
    CHECK_HR(stream->SetUINT32(MF_DEVICESTREAM_FRAMESERVER_SHARED, TRUE));
    return stream.CopyTo(result);
}

void convert(const BYTE* rgba, BYTE* row, LONG pitch) {
    auto luma = [](const BYTE* pixel) {
        return BYTE(16 + ((66 * pixel[0] + 129 * pixel[1] + 25 * pixel[2] + 128) >> 8));
    };
    for (ULONG y = 0; y < FrameHeight; ++y, row += pitch) {
        for (ULONG x = 0; x < RowBytes; x += 4, rgba += 8) {
            const int r = rgba[0] + rgba[4], g = rgba[1] + rgba[5], b = rgba[2] + rgba[6];
            row[x] = luma(rgba);
            row[x + 1] = BYTE(128 + ((-38 * r - 74 * g + 112 * b + 256) >> 9));
            row[x + 2] = luma(rgba + 4);
            row[x + 3] = BYTE(128 + ((112 * r - 94 * g - 18 * b + 256) >> 9));
        }
    }
}

template<class ...Interfaces>
class Events : public RuntimeClass<Classic, Interfaces...> {
protected:
    std::mutex mutex;
    // Keep the queue alive through Shutdown so blocking GetEvent never holds the state lock.
    ComPtr<IMFMediaEventQueue> events;
public:
    STDMETHODIMP GetEvent(DWORD flags, IMFMediaEvent** e) override {
        return events->GetEvent(flags, e);
    }
    STDMETHODIMP BeginGetEvent(IMFAsyncCallback* callback, IUnknown* state) override {
        return events->BeginGetEvent(callback, state);
    }
    STDMETHODIMP EndGetEvent(IMFAsyncResult* result, IMFMediaEvent** e) override {
        return events->EndGetEvent(result, e);
    }
    STDMETHODIMP QueueEvent(MediaEventType type, REFGUID guid, HRESULT status, const PROPVARIANT* param) override {
        return events->QueueEventParamVar(type, guid, status, param);
    }
};

class Stream final : public Events<ChainInterfaces<IMFMediaStream2, IMFMediaStream, IMFMediaEventGenerator>, IMFAsyncCallback> {
    ComPtr<IMFMediaSource> source;
    ComPtr<IMFStreamDescriptor> descriptor;
    MF_STREAM_STATE state = MF_STREAM_STATE_STOPPED;
    FrameStore frames;
    std::array<BYTE, FrameBytes> rgba;
    // One timer per stream. Only tokens queue up, never old images.
    std::array<ComPtr<IUnknown>, 32> tokens;
    size_t first = 0, count = 0;
    bool scheduled = false;
    LONGLONG next = 0;

    HRESULT schedule() {
        if (scheduled || !count || state != MF_STREAM_STATE_RUNNING) return S_OK;
        const auto remaining = next - MFGetSystemTime();
        MFWORKITEM_KEY key;
        CHECK_HR(MFScheduleWorkItem(this, nullptr, remaining <= 0 ? -1 : -(remaining + 9999) / 10000, &key));
        scheduled = true;
        return S_OK;
    }

    HRESULT deliver(IUnknown* token) {
        ComPtr<IMFSample> sample;
        ComPtr<IMFMediaBuffer> buffer;
        ComPtr<IMF2DBuffer> plane;
        CHECK_HR(MFCreateSample(&sample));
        CHECK_HR(MFCreate2DMediaBuffer(FrameWidth, FrameHeight, MFVideoFormat_YUY2.Data1, FALSE, &buffer));
        CHECK_HR(buffer.As(&plane));
        BYTE* row;
        LONG pitch;
        CHECK_HR(plane->Lock2D(&row, &pitch));
        frames.read(rgba.data());
        convert(rgba.data(), row, pitch);
        SecureZeroMemory(rgba.data(), rgba.size());
        CHECK_HR(plane->Unlock2D());
        CHECK_HR(buffer->SetCurrentLength(ImageBytes));
        CHECK_HR(sample->AddBuffer(buffer.Get()));
        CHECK_HR(sample->SetSampleTime(MFGetSystemTime()));
        CHECK_HR(sample->SetSampleDuration(SampleDuration));
        if (token) CHECK_HR(sample->SetUnknown(MFSampleExtension_Token, token));
        return events->QueueEventParamUnk(MEMediaSample, GUID_NULL, S_OK, sample.Get());
    }

    void reset() {
        frames.clear();
        for (auto& token : tokens) token.Reset();
        first = count = 0;
        next = 0;
        state = MF_STREAM_STATE_STOPPED;
    }

public:
    HRESULT initialize(IMFMediaSource* owner, IMFStreamDescriptor* desc) {
        CHECK_HR(MFCreateEventQueue(&events));
        descriptor = desc;
        source = owner;
        return S_OK;
    }
    HRESULT close() {
        std::lock_guard lock(mutex);
        reset();
        source.Reset();
        return events->Shutdown();
    }
    HRESULT property(PKSPROPERTY p, ULONG size, void* data, ULONG length, ULONG* returned) {
        std::lock_guard lock(mutex);
        if (!source) return MF_E_SHUTDOWN;
        HRESULT hr = frames.set(p, size, data, length, returned);
        // An already in-flight write can arrive after the last consumer leaves.
        if (state != MF_STREAM_STATE_RUNNING) frames.clear();
        return hr;
    }
    STDMETHODIMP GetMediaSource(IMFMediaSource** out) override {
        std::lock_guard lock(mutex);
        if (!out) return E_POINTER;
        return source ? source.CopyTo(out) : MF_E_SHUTDOWN;
    }
    STDMETHODIMP GetStreamDescriptor(IMFStreamDescriptor** out) override {
        std::lock_guard lock(mutex);
        if (!out) return E_POINTER;
        return source ? descriptor.CopyTo(out) : MF_E_SHUTDOWN;
    }
    STDMETHODIMP SetStreamState(MF_STREAM_STATE param) override {
        std::lock_guard lock(mutex);
        if (!source) return MF_E_SHUTDOWN;
        if (param == MF_STREAM_STATE_STOPPED) reset();
        else if (param == MF_STREAM_STATE_RUNNING || param == MF_STREAM_STATE_PAUSED) {
            if (param == MF_STREAM_STATE_PAUSED) frames.clear();
            state = param;
        } else return E_INVALIDARG;
        return schedule();
    }
    STDMETHODIMP GetStreamState(MF_STREAM_STATE* out) override {
        std::lock_guard lock(mutex);
        if (!source) return MF_E_SHUTDOWN;
        if (!out) return E_POINTER;
        *out = state;
        return S_OK;
    }
    STDMETHODIMP RequestSample(IUnknown* token) override {
        std::lock_guard lock(mutex);
        if (!source) return MF_E_SHUTDOWN;
        if (state == MF_STREAM_STATE_STOPPED) return MF_E_INVALIDREQUEST;
        if (count == tokens.size()) return MF_E_NOTACCEPTING;
        auto& slot = tokens[(first + count++) % tokens.size()];
        slot = token;
        HRESULT hr = schedule();
        if (FAILED(hr)) {
            slot.Reset();
            --count;
        }
        return hr;
    }
    STDMETHODIMP GetParameters(DWORD*, DWORD*) override { return E_NOTIMPL; }
    STDMETHODIMP Invoke(IMFAsyncResult*) override {
        std::lock_guard lock(mutex);
        scheduled = false;
        if (!source || !count || state != MF_STREAM_STATE_RUNNING) return S_OK;
        const auto now = MFGetSystemTime();
        next = (next && next + SampleDuration > now ? next : now) + SampleDuration;
        HRESULT hr = deliver(tokens[first].Get());
        tokens[first].Reset();
        first = (first + 1) % tokens.size();
        --count;
        if (SUCCEEDED(hr)) hr = schedule();
        if (FAILED(hr)) {
            reset();
            return QueueEvent(MEError, GUID_NULL, hr, nullptr);
        }
        return S_OK;
    }
};

class Source final : public Events<ChainInterfaces<IMFMediaSourceEx, IMFMediaSource, IMFMediaEventGenerator>,
                                   IMFGetService, IKsControl> {
    ComPtr<IMFAttributes> attributes;
    ComPtr<IMFStreamDescriptor> descriptor;
    ComPtr<IMFPresentationDescriptor> presentation;
    ComPtr<Stream> stream;
    bool started = false;
    bool announced = false;

public:
    HRESULT initialize(IMFAttributes* settings) {
        CHECK_HR(MFCreateEventQueue(&events));
        CHECK_HR(MFCreateAttributes(&attributes, 4));
        CHECK_HR(settings->CopyAllItems(attributes.Get()));
        ComPtr<IMFSensorProfileCollection> profiles;
        ComPtr<IMFSensorProfile> legacy;
        CHECK_HR(MFCreateSensorProfileCollection(&profiles));
        CHECK_HR(MFCreateSensorProfile(KSCAMERAPROFILE_Legacy, 0, nullptr, &legacy));
        CHECK_HR(legacy->AddProfileFilter(0, L"((RES==;FRT<=30,1;SUT==))"));
        CHECK_HR(profiles->AddProfile(legacy.Get()));
        CHECK_HR(attributes->SetUnknown(MF_DEVICEMFT_SENSORPROFILE_COLLECTION, profiles.Get()));
        CHECK_HR(makeDescriptor(&descriptor));
        CHECK_HR(MFCreatePresentationDescriptor(1, descriptor.GetAddressOf(), &presentation));
        CHECK_HR(presentation->SelectStream(0));
        stream = Make<Stream>();
        if (!stream) return E_OUTOFMEMORY;
        return stream->initialize(this, descriptor.Get());
    }

    STDMETHODIMP GetCharacteristics(DWORD* flags) override {
        std::lock_guard lock(mutex);
        if (!stream) return MF_E_SHUTDOWN;
        if (!flags) return E_POINTER;
        *flags = MFMEDIASOURCE_IS_LIVE;
        return S_OK;
    }
    STDMETHODIMP GetSourceAttributes(IMFAttributes** out) override {
        std::lock_guard lock(mutex);
        if (!out) return E_POINTER;
        return stream ? attributes.CopyTo(out) : MF_E_SHUTDOWN;
    }
    STDMETHODIMP GetStreamAttributes(DWORD id, IMFAttributes** out) override {
        std::lock_guard lock(mutex);
        if (!stream) return MF_E_SHUTDOWN;
        if (!out) return E_POINTER;
        return id ? MF_E_INVALIDSTREAMNUMBER : descriptor.CopyTo(out);
    }
    STDMETHODIMP SetD3DManager(IUnknown*) override {
        std::lock_guard lock(mutex);
        return stream ? E_NOTIMPL : MF_E_SHUTDOWN; // System-memory capture only.
    }
    STDMETHODIMP CreatePresentationDescriptor(IMFPresentationDescriptor** out) override {
        std::lock_guard lock(mutex);
        if (!out) return E_POINTER;
        return stream ? presentation->Clone(out) : MF_E_SHUTDOWN;
    }
    STDMETHODIMP Start(IMFPresentationDescriptor* request, const GUID* format, const PROPVARIANT* pos) override {
        std::lock_guard lock(mutex);
        if (!stream) return MF_E_SHUTDOWN;
        if (started) return MF_E_INVALID_STATE_TRANSITION;
        if (!request || !pos) return E_INVALIDARG;
        if (format && *format != GUID_NULL) return MF_E_UNSUPPORTED_TIME_FORMAT;
        DWORD count, id;
        BOOL selected;
        ComPtr<IMFStreamDescriptor> requested;
        CHECK_HR(request->GetStreamDescriptorCount(&count));
        if (count != 1) return E_INVALIDARG;
        CHECK_HR(request->GetStreamDescriptorByIndex(0, &selected, &requested));
        CHECK_HR(requested->GetStreamIdentifier(&id));
        if (!selected || id) return E_INVALIDARG;
        ComPtr<IMFMediaTypeHandler> handler;
        ComPtr<IMFMediaType> type;
        CHECK_HR(requested->GetMediaTypeHandler(&handler));
        CHECK_HR(handler->GetCurrentMediaType(&type));
        GUID subtype;
        UINT32 width, height, rate, denominator;
        CHECK_HR(type->GetGUID(MF_MT_SUBTYPE, &subtype));
        CHECK_HR(MFGetAttributeSize(type.Get(), MF_MT_FRAME_SIZE, &width, &height));
        CHECK_HR(MFGetAttributeRatio(type.Get(), MF_MT_FRAME_RATE, &rate, &denominator));
        if (subtype != MFVideoFormat_YUY2 || width != FrameWidth || height != FrameHeight ||
            !denominator || rate != 15ULL * denominator) return MF_E_INVALIDMEDIATYPE;

        PROPVARIANT now{};
        now.vt = VT_I8;
        now.hVal.QuadPart = MFGetSystemTime();
        CHECK_HR(stream->SetStreamState(MF_STREAM_STATE_RUNNING));
        CHECK_HR(events->QueueEventParamUnk(announced ? MEUpdatedStream : MENewStream, GUID_NULL,
                                             S_OK, static_cast<IMFMediaStream*>(stream.Get())));
        announced = true;
        CHECK_HR(stream->QueueEvent(MEStreamStarted, GUID_NULL, S_OK, &now));
        CHECK_HR(QueueEvent(MESourceStarted, GUID_NULL, S_OK, &now));
        started = true;
        return S_OK;
    }
    STDMETHODIMP Pause() override {
        std::lock_guard lock(mutex);
        return stream ? MF_E_INVALID_STATE_TRANSITION : MF_E_SHUTDOWN;
    }
    STDMETHODIMP Stop() override {
        std::lock_guard lock(mutex);
        if (!stream) return MF_E_SHUTDOWN;
        CHECK_HR(stream->SetStreamState(MF_STREAM_STATE_STOPPED));
        started = false;
        CHECK_HR(stream->QueueEvent(MEStreamStopped, GUID_NULL, S_OK, nullptr));
        return QueueEvent(MESourceStopped, GUID_NULL, S_OK, nullptr);
    }
    STDMETHODIMP Shutdown() override {
        std::lock_guard lock(mutex);
        if (!stream) return MF_E_SHUTDOWN;
        HRESULT hr = stream->close(); // Also breaks the stream's reference back to this source.
        stream.Reset();
        CHECK_HR(events->Shutdown());
        return hr;
    }
    STDMETHODIMP GetService(REFGUID, REFIID, void** out) override {
        std::lock_guard lock(mutex);
        if (!out) return E_POINTER;
        *out = nullptr;
        return stream ? MF_E_UNSUPPORTED_SERVICE : MF_E_SHUTDOWN;
    }
    STDMETHODIMP KsProperty(PKSPROPERTY p, ULONG size, void* data, ULONG length, ULONG* returned) override {
        std::lock_guard lock(mutex);
        return stream ? stream->property(p, size, data, length, returned) : MF_E_SHUTDOWN;
    }
    STDMETHODIMP KsMethod(PKSMETHOD, ULONG, void*, ULONG, ULONG*) override {
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    STDMETHODIMP KsEvent(PKSEVENT, ULONG, void*, ULONG, ULONG*) override {
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
};

// Frame Server populates this store before ActivateObject. Copy it into each source.
class Activation final : public RuntimeClass<Classic, ChainInterfaces<IMFActivate, IMFAttributes>> {
    ComPtr<IMFAttributes> attrs;
    std::mutex mutex;
    ComPtr<Source> active;
public:
    HRESULT initialize() { return MFCreateAttributes(&attrs, 4); }
    STDMETHODIMP ActivateObject(REFIID iid, void** out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        // Repeated interface requests on one activation refer to the same camera.
        std::lock_guard lock(mutex);
        if (active) return active->QueryInterface(iid, out);
        auto source = Make<Source>();
        if (!source) return E_OUTOFMEMORY;
        CHECK_HR(source->initialize(this));
        HRESULT hr = source->QueryInterface(iid, out);
        if (FAILED(hr)) source->Shutdown();
        else active = source;
        return hr;
    }
    // Frame Server explicitly requires E_NOTIMPL for both methods. It shuts
    // down the source via IMFMediaSource::Shutdown, which breaks the cycle.
    // https://learn.microsoft.com/windows-hardware/drivers/stream/frame-server-custom-media-source#imfactivate
    STDMETHODIMP ShutdownObject() override { return E_NOTIMPL; }
    STDMETHODIMP DetachObject() override { return E_NOTIMPL; }
    STDMETHODIMP GetItem(REFGUID k, PROPVARIANT* v) override { return attrs->GetItem(k, v); }
    STDMETHODIMP GetItemType(REFGUID k, MF_ATTRIBUTE_TYPE* v) override { return attrs->GetItemType(k, v); }
    STDMETHODIMP CompareItem(REFGUID k, REFPROPVARIANT v, BOOL* eq) override { return attrs->CompareItem(k, v, eq); }
    STDMETHODIMP Compare(IMFAttributes* a, MF_ATTRIBUTES_MATCH_TYPE m, BOOL* eq) override { return attrs->Compare(a, m, eq); }
    STDMETHODIMP GetUINT32(REFGUID k, UINT32* v) override { return attrs->GetUINT32(k, v); }
    STDMETHODIMP GetUINT64(REFGUID k, UINT64* v) override { return attrs->GetUINT64(k, v); }
    STDMETHODIMP GetDouble(REFGUID k, double* v) override { return attrs->GetDouble(k, v); }
    STDMETHODIMP GetGUID(REFGUID k, GUID* v) override { return attrs->GetGUID(k, v); }
    STDMETHODIMP GetStringLength(REFGUID k, UINT32* n) override { return attrs->GetStringLength(k, n); }
    STDMETHODIMP GetString(REFGUID k, LPWSTR v, UINT32 n, UINT32* len) override { return attrs->GetString(k, v, n, len); }
    STDMETHODIMP GetAllocatedString(REFGUID k, LPWSTR* v, UINT32* n) override { return attrs->GetAllocatedString(k, v, n); }
    STDMETHODIMP GetBlobSize(REFGUID k, UINT32* n) override { return attrs->GetBlobSize(k, n); }
    STDMETHODIMP GetBlob(REFGUID k, UINT8* v, UINT32 n, UINT32* len) override { return attrs->GetBlob(k, v, n, len); }
    STDMETHODIMP GetAllocatedBlob(REFGUID k, UINT8** v, UINT32* n) override { return attrs->GetAllocatedBlob(k, v, n); }
    STDMETHODIMP GetUnknown(REFGUID k, REFIID iid, void** v) override { return attrs->GetUnknown(k, iid, v); }
    STDMETHODIMP SetItem(REFGUID k, REFPROPVARIANT v) override { return attrs->SetItem(k, v); }
    STDMETHODIMP DeleteItem(REFGUID k) override { return attrs->DeleteItem(k); }
    STDMETHODIMP DeleteAllItems() override { return attrs->DeleteAllItems(); }
    STDMETHODIMP SetUINT32(REFGUID k, UINT32 v) override { return attrs->SetUINT32(k, v); }
    STDMETHODIMP SetUINT64(REFGUID k, UINT64 v) override { return attrs->SetUINT64(k, v); }
    STDMETHODIMP SetDouble(REFGUID k, double v) override { return attrs->SetDouble(k, v); }
    STDMETHODIMP SetGUID(REFGUID k, REFGUID v) override { return attrs->SetGUID(k, v); }
    STDMETHODIMP SetString(REFGUID k, LPCWSTR v) override { return attrs->SetString(k, v); }
    STDMETHODIMP SetBlob(REFGUID k, const UINT8* v, UINT32 n) override { return attrs->SetBlob(k, v, n); }
    STDMETHODIMP SetUnknown(REFGUID k, IUnknown* v) override { return attrs->SetUnknown(k, v); }
    STDMETHODIMP LockStore() override { return attrs->LockStore(); }
    STDMETHODIMP UnlockStore() override { return attrs->UnlockStore(); }
    STDMETHODIMP GetCount(UINT32* n) override { return attrs->GetCount(n); }
    STDMETHODIMP GetItemByIndex(UINT32 i, GUID* k, PROPVARIANT* v) override { return attrs->GetItemByIndex(i, k, v); }
    STDMETHODIMP CopyAllItems(IMFAttributes* a) override { return attrs->CopyAllItems(a); }
};

class Factory final : public RuntimeClass<Classic, IClassFactory> {
public:
    STDMETHODIMP CreateInstance(IUnknown* outer, REFIID iid, void** out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (outer) return CLASS_E_NOAGGREGATION;
        auto activation = Make<Activation>();
        if (!activation) return E_OUTOFMEMORY;
        CHECK_HR(activation->initialize());
        return activation->QueryInterface(iid, out);
    }
    STDMETHODIMP LockServer(BOOL lock) override {
        if (lock) Server::GetModule().IncrementObjectCount();
        else Server::GetModule().DecrementObjectCount();
        return S_OK;
    }
};
} // namespace

#pragma comment(linker, "/EXPORT:DllGetClassObject,PRIVATE")
STDAPI DllGetClassObject(REFCLSID id, REFIID iid, void** out) {
    if (!out) return E_POINTER;
    *out = nullptr;
    if (id != CameraClsid) return CLASS_E_CLASSNOTAVAILABLE;
    Server::GetModule(); // WRL tracks all RuntimeClass instances, including outstanding callbacks.
    auto factory = Make<Factory>();
    return factory ? factory->QueryInterface(iid, out) : E_OUTOFMEMORY;
}

#pragma comment(linker, "/EXPORT:DllCanUnloadNow,PRIVATE")
STDAPI DllCanUnloadNow() {
    return Server::GetModule().GetObjectCount() ? S_FALSE : S_OK;
}
