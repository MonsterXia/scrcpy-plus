"""Async streams on one paired CoreDeviceProxy link. No host sockets or routes."""
import asyncio
import ctypes as c
from ipaddress import IPv6Address
from pathlib import Path
import sys
from time import monotonic_ns
from types import SimpleNamespace


_CHUNK = 16384
_MAX_PENDING = 256 << 10
_MAX_STREAMS = 16
_MAX_MTU = 16000
_CLOSE_TIMEOUT = 10


def _library_path():
    name = {'darwin': 'libios_usb_stream.dylib', 'win32': 'ios_usb_stream.dll',
            'linux': 'libios_usb_stream.so'}[sys.platform]
    if getattr(sys, 'frozen', False):
        # The onedir bootloader points directly at _internal, even for a
        # module imported from a nested location in the PYZ archive.
        root = Path(getattr(sys, '_MEIPASS', ''))
        if not root.is_absolute():
            raise FileNotFoundError('Missing absolute USB library directory')
    else:
        root = Path(__file__).resolve().parent
    return root / name


def _library():
    path = _library_path()
    if not path.is_file() or path.resolve().parent != path.parent.resolve():
        raise FileNotFoundError('Missing bundled USB stream library')
    return c.CDLL(str(path))


def _bind(lib):
    """Bind the private v1 C ABI. Never let ctypes guess pointer widths."""
    ctx, integer, buf = c.c_void_p, c.c_int32, c.POINTER(c.c_uint8)

    def function(name, result, *arguments):
        fn = getattr(lib, 'ios_usb_' + name)
        fn.argtypes, fn.restype = arguments, result
        return fn

    if function('abi_version', c.c_uint32)() != 1:
        raise ConnectionError('Incompatible USB stream library')
    return SimpleNamespace(
        new=function('new', ctx, buf, buf, c.c_uint16, c.c_uint64),
        free=function('free', None, ctx),
        open=function('open', integer, ctx, c.c_uint16),
        poll=function('poll', integer, ctx, c.c_uint64),
        feed=function('feed', integer, ctx, buf, c.c_size_t),
        drain=function('drain', integer, ctx, buf, c.c_size_t),
        state=function('state', integer, ctx, integer),
        pending=function('pending', integer, ctx, integer),
        write=function('write', integer, ctx, integer, buf, c.c_size_t),
        read=function('read', integer, ctx, integer, buf, c.c_size_t),
        finish=function('finish', integer, ctx, integer),
        release=function('release', integer, ctx, integer),
    )


def load_api():
    """Load and verify all v1 symbols without opening a device or a stream."""
    return _bind(_library())


def _now():
    return monotonic_ns() // 1_000_000


def _bytes(data):
    return (c.c_uint8 * len(data)).from_buffer_copy(data)


def _port(value):
    return type(value) is int and 1 <= value <= 65535


class Network:
    """One event loop owns the native context and all its service streams."""

    def __init__(self, service, link):
        self.service = service
        self.link = link
        self.closed = asyncio.Event()
        self.failure = None
        self.tasks = set()
        self._streams = {}
        self._wake = asyncio.Event()
        self._polled = asyncio.Event()
        self._ctx = None
        self._buffer = (c.c_uint8 * _CHUNK)()

    async def __aenter__(self):
        if self._ctx or self.closed.is_set():
            raise ConnectionError('USB link is single use')
        link = self.link
        try:
            host, peer = IPv6Address(link.host), IPv6Address(link.peer)
            if (not isinstance(link.host, str) or not isinstance(link.peer, str)
                    or host == peer or host.packed[:8] != peer.packed[:8]
                    or any(ip.scope_id or ip.is_unspecified or ip.is_loopback or ip.is_multicast
                           or ip.ipv4_mapped for ip in (host, peer))
                    or not _port(link.port) or type(link.mtu) is not int or not 1280 <= link.mtu <= _MAX_MTU):
                raise ValueError
        except (ValueError, TypeError) as error:
            raise ConnectionError('Invalid paired USB link') from error
        self._loop = asyncio.get_running_loop()
        self._peer, self._mtu = link.peer, link.mtu
        self._inbound, self._outbound = peer.packed + host.packed, host.packed + peer.packed
        self._api = load_api()
        self._ctx = self._api.new(_bytes(host.packed), _bytes(peer.packed), self._mtu, _now())
        if not self._ctx:
            raise ConnectionError('Could not create USB stream context')
        try:
            for pump in (self._receive, self._drive):
                self.tasks.add(self._loop.create_task(self._run(pump)))
            return self
        except BaseException:
            await self.__aexit__()
            raise

    async def _run(self, pump):
        try:
            await pump()
        except Exception as error:
            self._stop(error)
        finally:
            self._stop()

    def _stop(self, error=None):
        if self.closed.is_set():
            return
        self.failure = error
        self.closed.set()
        for task in self.tasks:
            if task is not asyncio.current_task():
                task.cancel()
        for stream in tuple(self._streams.values()):
            reason = ConnectionError('USB link closed')
            reason.__cause__ = error
            self._release(stream, reason)

    async def __aexit__(self, *unused):
        self._stop()
        try:
            await asyncio.gather(*self.tasks, return_exceptions=True)
        finally:
            self.tasks.clear()
            if self._ctx:
                self._api.free(self._ctx)
                self._ctx = None

    def _release(self, stream, error=None):
        if self._streams.get(stream.id) is not stream:
            return
        del self._streams[stream.id]
        failed = self._api.release(self._ctx, stream.id) != 0
        if failed:
            error = ConnectionError('USB stream release failed')
        stream.lost(error)
        if failed:
            self._stop(error)
        self._wake.set()

    async def dial(self, host, port, **kwargs):
        if not self._ctx or self.closed.is_set() or asyncio.get_running_loop() is not self._loop:
            raise ConnectionError('Inactive USB link') from self.failure
        if type(host) is not str or host != self._peer or not _port(port):
            raise ConnectionError('Invalid USB endpoint')
        limit = kwargs.pop('limit', 65536)
        if (type(limit) is not int or not 0 < limit <= _MAX_PENDING
                or kwargs.pop('ssl', None) not in (None, False) or kwargs):
            raise ValueError('Unsupported USB stream options')
        if len(self._streams) >= _MAX_STREAMS:
            raise ConnectionError('USB stream limit reached')
        number = self._api.open(self._ctx, port)
        if number <= 0:
            raise ConnectionError('USB stream open failed')
        if number in self._streams:
            self._stop(ConnectionError('Duplicate USB stream ID'))
            raise self.failure
        stream = _Stream(self, number, port)
        self._streams[number] = stream
        self._wake.set()
        try:
            async with asyncio.timeout(10):
                await stream.ready
            if stream.is_closing():
                raise ConnectionError('USB stream closed during dial') from self.failure
            return stream.attach(limit)
        except BaseException:
            self._release(stream)
            raise

    async def _receive(self):
        read = self.service.reader.readexactly
        while not self.closed.is_set():
            header = await read(40)
            size = int.from_bytes(header[4:6], 'big')
            if header[0] >> 4 != 6 or not 0 < size <= self._mtu - 40:
                raise ConnectionError('Invalid USB IPv6 frame')
            payload = await read(size)
            if header[8:] != self._inbound:
                continue
            packet = _bytes(header + payload)
            first = True
            while True:
                used = self._api.feed(self._ctx, packet, len(packet))
                if used == len(packet):
                    self._wake.set()
                    break
                if used != 0:
                    raise ConnectionError('Invalid USB input length')
                # Hold this whole packet until the next poll frees capacity.
                if first:
                    first = False
                    self._wake.set()
                self._polled.clear()
                await self._polled.wait()

    async def _drive(self):
        while not self.closed.is_set():
            self._wake.clear()
            delay = self._api.poll(self._ctx, _now())
            if not 0 <= delay <= 1000:
                raise ConnectionError('Invalid USB poll interval')
            self._polled.set()
            # One bounded receive batch and one write per stream per turn.
            delivered = False
            for stream in tuple(self._streams.values()):
                if self.closed.is_set():
                    return
                try:
                    if stream.advance():
                        delivered = True
                except ConnectionError as error:
                    self._release(stream, error)
            if delivered:
                # A reply can arrive in the very packet that opens a blocked
                # TCP window. Let the reader reject it and release the stream
                # while the resulting frames can still be removed by release().
                await asyncio.sleep(0)
                if self.closed.is_set():
                    return
            for _ in range(32):
                size = self._api.drain(self._ctx, self._buffer, self._mtu)
                if not size:
                    break
                if not 40 < size <= self._mtu:
                    raise ConnectionError('Invalid USB output length')
                packet = c.string_at(self._buffer, size)
                if (packet[0] >> 4 != 6 or int.from_bytes(packet[4:6], 'big') != size - 40
                        or packet[8:40] != self._outbound):
                    raise ConnectionError('Invalid USB output frame')
                await self.service.sendall(packet)
                self._wake.set()
            if delay == 0 or self._wake.is_set():
                await asyncio.sleep(0)
            else:
                try:
                    async with asyncio.timeout(delay / 1000):
                        await self._wake.wait()
                except TimeoutError:
                    pass


class _Stream(asyncio.Transport):
    """An in-memory transport with independent TCP half-closes."""

    def __init__(self, network, number, port):
        super().__init__()
        self.net, self.id = network, number
        self._peer = (network._peer, port)
        self.ready = network._loop.create_future()
        self._protocol = None
        self._pending = bytearray()
        self._request_left = None
        self._reading = True
        self._paused = self._closing = self._closed = False
        self._read_eof = self._write_eof = self._finished = False
        self._close_timer = None
        self.set_write_buffer_limits()

    def attach(self, limit):
        reader = self._reader = asyncio.StreamReader(limit=limit)
        self._protocol = asyncio.StreamReaderProtocol(reader)
        self._protocol.connection_made(self)
        self.net._wake.set()
        return reader, asyncio.StreamWriter(self, self._protocol, reader, self.net._loop)

    def get_protocol(self):
        return self._protocol

    def get_extra_info(self, name, default=None):
        if name == 'usb_pending_bytes':
            # The asyncio watermarks cover Python's queue only. Query the
            # native send queue separately before accepting a file receipt.
            if self._closed or not self.net._ctx:
                raise ConnectionError('USB stream already released')
            pending = self.net._api.pending(self.net._ctx, self.id)
            if pending < 0:
                raise ConnectionError('USB send queue unavailable')
            return pending
        if name == 'usb_write_room':
            return _MAX_PENDING - len(self._pending)
        # The legacy raw RSD adapter requires a non-null stream handle even
        # with keep_alive=False. This handle has no host file descriptor.
        return {'peername': self._peer, 'socket': self}.get(name, default)

    def is_reading(self):
        return self._reading and not self._read_eof and not self._closed

    def pause_reading(self):
        self._reading = False

    def resume_reading(self):
        self._reading = True
        self.net._wake.set()

    def get_write_buffer_size(self):
        return len(self._pending)

    def get_write_buffer_limits(self):
        return self._low, self._high

    def set_write_buffer_limits(self, high=None, low=None):
        if high is None:
            high = 65536 if low is None else 4 * low
        if low is None:
            low = high // 4
        if not 0 <= low <= high < _MAX_PENDING:
            raise ValueError('Invalid USB stream watermarks')
        self._low, self._high = low, high
        self._flow()

    def _flow(self):
        if not self._paused and len(self._pending) > self._high:
            self._paused = True
            self._protocol.pause_writing()
        elif self._paused and len(self._pending) <= self._low:
            self._paused = False
            self._protocol.resume_writing()

    def expect_reply_after(self, size):
        # Only for sequential request/reply protocols. HTTP/2 can send
        # control frames during an upload and handles them in its reader.
        # A complete prior acknowledgement can be followed by extra data or
        # FIN in the same poll. StreamReader has no public nonblocking peek
        # on CPython 3.13. Inspect its buffer without consuming any bytes.
        if self._closed or self._read_eof or self._reader._buffer:
            raise ConnectionError('Unexpected input before USB service request')
        self._request_left = size

    def write(self, data):
        if self._closing or self._write_eof:
            raise ConnectionError('USB stream write side closed')
        view = memoryview(data).cast('B')
        if len(view) > _MAX_PENDING - len(self._pending):
            raise BufferError('USB stream buffer full')
        if self._request_left is not None:
            self._request_left -= len(view)
        self._pending.extend(view)
        self._flow()
        self.net._wake.set()

    def can_write_eof(self):
        return True

    def write_eof(self):
        self._write_eof = True
        self.net._wake.set()

    def is_closing(self):
        return self._closing

    def close(self):
        if not self._closing:
            self._closing = True
            self.write_eof()
            self._bound_close()

    def _bound_close(self):
        # The native queue can still hold data after finish(), including
        # while the peer advertises a zero window. Only state 4 confirms FIN.
        if self._close_timer is None:
            self._close_timer = self.net._loop.call_later(
                _CLOSE_TIMEOUT, self.net._release, self, ConnectionError('USB stream close timed out'))

    def abort(self):
        if not self._closed:
            self.net._release(self)

    def lost(self, error):
        self._closed = self._closing = True
        if self._close_timer:
            self._close_timer.cancel()
        self._pending.clear()
        self._reader = None
        if not self.ready.done():
            self.ready.set_exception(error or ConnectionError('USB stream did not connect'))
        if self._protocol:
            self._protocol.connection_lost(error)

    def advance(self):
        """Return true if a reader was given data or EOF in this poll."""
        net = self.net
        api, ctx = net._api, net._ctx
        state = api.state(ctx, self.id)
        if state == 1 and not self.ready.done():
            return
        if state == 4 and not self._pending:
            net._release(self)
            return
        if state not in (2, 3):
            raise ConnectionError('USB stream failed')
        if not self.ready.done():
            self.ready.set_result(None)
            return
        if not self._protocol:
            return
        if self._pending:
            size = min(_CHUNK, len(self._pending))
            used = api.write(ctx, self.id, _bytes(self._pending[:size]), size)
            if not 0 <= used <= size:
                raise ConnectionError('Invalid USB stream write')
            if used:
                del self._pending[:used]
                self._flow()
                net._wake.set()
        # A native read stops at the end of the contiguous part of the
        # receive ring. Give the reader both parts before sending queued
        # frames. Cap the batch at one ring to preserve stream fairness.
        received = 0
        eof = False
        while self.is_reading() and (received < _CHUNK or state == 3):
            # After FIN, always probe for EOF, even at the exact end of
            # the ring. A paused reader resumes before the next probe.
            room = _CHUNK if state == 3 else _CHUNK - received
            count = api.read(ctx, self.id, net._buffer, room)
            if not 0 <= count <= room:
                raise ConnectionError('Invalid USB stream read')
            if not count and state != 3:
                break
            if self._request_left is not None:
                # The producer may be blocked in drain(), unable to read a
                # rejection. Release its queued frames before USB egress.
                if self._request_left or self._pending or self.get_extra_info('usb_pending_bytes'):
                    raise ConnectionError('RSD service replied before write acknowledgement')
                self._request_left = None
            if not count:
                eof = self._read_eof = True
                self._protocol.eof_received()
                break
            self._protocol.data_received(c.string_at(net._buffer, count))
            received += count
            net._wake.set()
        if self._write_eof and not self._pending and not self._finished:
            if api.finish(ctx, self.id) != 0:
                raise ConnectionError('USB stream finish failed')
            self._finished = True
            net._wake.set()
        if self._write_eof and self._read_eof:
            self._bound_close()
        return received > 0 or eof
