#ifndef IOS_USB_STREAM_H
#define IOS_USB_STREAM_H
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Private, single-threaded ABI v1. Each non-null context has a single owner.
 * Buffers must be valid and disjoint from the context for the entire call.
 * They are never retained. Positive lengths/capacities must fit in INT32_MAX.
 * Byte-count operations return 0 for backpressure/no data, -1 for errors. */
typedef struct ios_usb_ctx ios_usb_ctx;

uint32_t ios_usb_abi_version(void);
/* Two 16-byte IPv6 addresses in network order from a validated USB handshake.
 * All other numeric values use native byte order. Time is monotonic milliseconds. */
ios_usb_ctx *ios_usb_new(const uint8_t *host, const uint8_t *peer, uint16_t mtu, uint64_t now);
void ios_usb_free(ios_usb_ctx *ctx);
int32_t ios_usb_open(ios_usb_ctx *ctx, uint16_t port);
int32_t ios_usb_poll(ios_usb_ctx *ctx, uint64_t now);
/* Exactly one complete IPv6 packet per call. Retry the same input on 0.
 * A short output buffer fails without consuming the queued frame. */
int32_t ios_usb_feed(ios_usb_ctx *ctx, const uint8_t *bytes, size_t len);
int32_t ios_usb_drain(ios_usb_ctx *ctx, uint8_t *out, size_t cap);
/* 1 connecting, 2 connected, 3 peer FIN (drain remaining bytes), 4 closed,
 * -1 failed. After local finish, continue reading until peer FIN or close. */
int32_t ios_usb_state(ios_usb_ctx *ctx, int32_t id);
/* Required in v1. Unsent plus unacknowledged TCP payload bytes for this
 * stream, 0 after clean close, -1 on failure or an invalid stream ID. */
int32_t ios_usb_pending(ios_usb_ctx *ctx, int32_t id);
int32_t ios_usb_write(ios_usb_ctx *ctx, int32_t id, const uint8_t *bytes, size_t len);
int32_t ios_usb_read(ios_usb_ctx *ctx, int32_t id, uint8_t *out, size_t cap);
int32_t ios_usb_finish(ios_usb_ctx *ctx, int32_t id);
int32_t ios_usb_release(ios_usb_ctx *ctx, int32_t id);

#ifdef __cplusplus
}
#endif
#endif
