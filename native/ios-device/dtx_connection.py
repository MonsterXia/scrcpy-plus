"""Short-lived Instruments sessions on an already selected lockdown or RSD provider."""
import asyncio
from contextlib import suppress

import dtx_wire as wire
from dtx_archive import NSError

_HELLO = '_notifyOfPublishedCapabilities:'
_OPEN = '_requestChannelWithCode:identifier:'
_CAPABILITIES = {
    'com.apple.private.DTXBlockCompression': 0,
    'com.apple.private.DTXConnection': 1,
    'com.apple.instruments.client.processcontrol.capability.terminationCallback': 1,
}


async def _instruments_service(provider):
    if hasattr(provider, 'start_lockdown_service_without_checkin'):
        # The caller supplies the selected RSD tunnel. dtservicehub speaks
        # DTX immediately, without a lockdown plist check-in.
        return await provider.start_lockdown_service_without_checkin('com.apple.instruments.dtservicehub')
    if int(provider.product_version.split('.')[0]) >= 14:
        return await provider.start_lockdown_service('com.apple.instruments.remoteserver.DVTSecureSocketProxy')
    return await provider.start_lockdown_service('com.apple.instruments.remoteserver')


class DTXError(OSError):
    """Service failure. process_rows can fall back to the read-only PID list."""


class RemoteError(DTXError):
    def __init__(self, error):
        # device.error_code also follows the NSUnderlyingError chain.
        self.error = error
        super().__init__('Instruments request rejected')


class _Channel:
    def __init__(self, connection, code):
        self.connection = connection
        self.code = code

    async def invoke(self, method, *args):
        return await self.connection.call(self.code, method, args)

    async def sample_once(self, config, decode):
        """Consume only the first matching push, without buffering other processes."""
        connection = self.connection
        await connection.call(self.code, 'setConfig:', (config,), notify=True)
        result = asyncio.get_running_loop().create_future()
        connection.taps[-self.code] = decode, result
        try:
            await connection.call(self.code, 'start', (), notify=True)
            value = await result
            if isinstance(value, Exception):
                raise value
            return value
        finally:
            # The unacknowledged stop can cross a final integer-keyed push.
            # Keep this channel identifiable until the private session closes.
            result.cancel()
            if not connection.closed:
                with suppress(OSError):
                    async with asyncio.timeout(1):
                        await connection.call(self.code, 'stop', (), notify=True)


class _Connection:
    def __init__(self, stream):
        self.reader = stream.reader
        self.writer = stream.writer
        self.sequence = 0
        self.channel_count = 0
        self.pending = {}
        self.taps = {}
        self.ready = asyncio.get_running_loop().create_future()
        self.receiver = None
        self.closed = False

    async def handshake(self):
        self.receiver = asyncio.create_task(self._receive())
        await self.call(0, _HELLO, (_CAPABILITIES,), handshake=True)

    async def open_channel(self, name):
        if self.channel_count >= 64:
            raise DTXError('Too many Instruments channels')
        self.channel_count += 1
        code = self.channel_count
        await self.call(0, _OPEN, (name,), channel_code=code)
        return _Channel(self, code)

    async def call(self, channel, method, args, *, channel_code=None, handshake=False, notify=False):
        if self.closed:
            raise ConnectionError('Instruments connection closed')
        if len(self.pending) >= 32 or self.sequence == 0xffffffff:
            raise DTXError('Too many DTX requests')
        self.sequence += 1
        identifier = self.sequence
        packet = wire.request(identifier, channel, method, args, expects_reply=not (handshake or notify),
                              channel_code=channel_code)
        waiter = self.ready
        if not handshake and not notify:
            waiter = asyncio.get_running_loop().create_future()
            self.pending[identifier] = channel, waiter
        try:
            async with asyncio.timeout(30):
                # One write per frame. A cancelled drain cannot strand a
                # partial request or make the reader consume the next reply.
                try:
                    self.writer.write(packet)
                    await self.writer.drain()
                except OSError as error:
                    self._stop(error)
                    raise
                if notify:
                    return
                result = await waiter
                if isinstance(result, Exception):
                    raise result
                return result
        finally:
            self.pending.pop(identifier, None)

    async def _receive(self):
        try:
            async for identifier, conversation, channel, flags, body in wire.messages(self.reader):
                tap = self.taps.get(channel) if conversation == 0 else None
                kind, value, args = wire.unpack(body, sysmon=tap is not None)
                if kind == wire.ERROR and not self.ready.done():
                    raise RemoteError(value)
                if conversation == 1:
                    if kind not in (wire.ACK, wire.OBJECT, wire.ERROR):
                        raise ValueError('Unexpected DTX reply type')
                    entry = self.pending.get(identifier)
                    if not entry:
                        # A completed or cancelled request never reuses its ID.
                        if not 0 < identifier <= self.sequence:
                            raise ValueError('Unknown DTX reply')
                        continue
                    expected, waiter = entry
                    if expected != channel:
                        raise ValueError('Mismatched DTX reply channel')
                    if not waiter.done():
                        if kind == wire.ERROR or isinstance(value, NSError):
                            value = RemoteError(value)
                        waiter.set_result(value)
                    continue

                if kind == wire.ERROR:
                    raise RemoteError(value)
                if tap and kind in (wire.OBJECT, wire.DATA):
                    decode, result = tap
                    if not result.done():
                        try:
                            sample = decode(value)
                        except ValueError as error:
                            sample = error
                        if sample is not None:
                            result.set_result(sample)
                if channel == 0 and kind == wire.DISPATCH:
                    if value == _HELLO:
                        if len(args) != 1 or not isinstance(args[0], dict):
                            raise ValueError('Invalid Instruments handshake')
                        if not self.ready.done():
                            self.ready.set_result(None)
                    elif value == '_channelCanceled:':
                        raise DTXError('Instruments cancelled the channel')
                # Process output/termination callbacks are unsolicited. Echo
                # the wire channel and identifier if the peer expects an ACK.
                if flags & 1:
                    self.writer.write(wire.acknowledgement(identifier, channel))
                    await self.writer.drain()
        except asyncio.IncompleteReadError:
            self._stop(ConnectionError('Instruments stream ended'))
        except OSError as error:
            self._stop(error)
        except Exception:
            self._stop(DTXError('Invalid DTX response'))

    def _stop(self, error):
        if self.closed:
            return
        self.closed = True
        # Use results even on failure. Cancellation during drain can otherwise
        # leave a future with an unobserved exception.
        if not self.ready.done():
            self.ready.set_result(error)
        for _, waiter in self.pending.values():
            if not waiter.done():
                waiter.set_result(error)
        for _, waiter in self.taps.values():
            if not waiter.done():
                waiter.set_result(error)
        self.taps.clear()
        self.writer.close()

    async def close(self):
        self._stop(ConnectionError('Instruments connection closed'))
        if self.receiver:
            self.receiver.cancel()
            await asyncio.gather(self.receiver, return_exceptions=True)
        with suppress(OSError, TimeoutError):
            async with asyncio.timeout(1):
                await self.writer.wait_closed()


class DvtProvider:
    """Own just the service stream. The caller owns the device and tunnel."""

    def __init__(self, provider):
        self.provider = provider
        self.dtx = None

    async def __aenter__(self):
        if self.dtx is not None:
            raise RuntimeError('DvtProvider is single use')
        async with asyncio.timeout(10):
            self.dtx = _Connection(await _instruments_service(self.provider))
            try:
                await self.dtx.handshake()
            except BaseException:
                await self.dtx.close()
                raise
        return self

    async def __aexit__(self, exc_type, exc, tb):
        await self.dtx.close()
