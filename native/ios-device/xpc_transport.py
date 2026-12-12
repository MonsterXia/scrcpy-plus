"""RemoteXPC exchanges and Cryptex uploads on a paired USB route."""
import asyncio
from collections import deque
from contextlib import asynccontextmanager, suppress
from uuid import uuid4

from hyperframe.exceptions import HyperframeError
from hyperframe.frame import (
    DataFrame, Frame, GoAwayFrame, HeadersFrame, PingFrame, RstStreamFrame, SettingsFrame, WindowUpdateFrame,
)

from xpc_values import (
    HEADER_SIZE, MAX_FRAME_SIZE, FileTransferType, XpcFlags, XpcUInt64Type, decode_frame, encode_frame, frame_size,
)

_PREFACE = b'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'
_DEFAULT_WINDOW = 65535
_MAX_DATA = 16384
_ROOT = 1
_REPLY = 3


def _abort(writer):
    if writer is not None:
        with suppress(OSError):
            writer.transport.abort()


async def _finish_writer(writer):
    try:
        writer.close()
        async with asyncio.timeout(2):
            await writer.wait_closed()
    except BaseException:
        _abort(writer)
        raise


def _file_sizes(request):
    """Snapshot the declarations after the value codec has bounded the graph."""
    sizes = {}

    def visit(value, field=None):
        if isinstance(value, dict):
            for key, item in value.items():
                visit(item, key)
        elif isinstance(value, list):
            for item in value:
                visit(item)
        elif isinstance(value, FileTransferType):
            number, size = value.transfer_id, value.transfer_size
            limit = (256 if field == 'image' else 4) << 20
            if not number or number in sizes or len(sizes) >= 5 or not 0 < size <= limit:
                raise ValueError('Invalid Cryptex file declaration')
            sizes[number] = size

    visit(request)
    if sum(sizes.values()) > 272 << 20:
        raise ValueError('Oversized Cryptex upload')
    return sizes


def _startup():
    # Open both RemoteXPC channels before waiting for the peer's SETTINGS.
    frames = [
        SettingsFrame(settings={SettingsFrame.MAX_CONCURRENT_STREAMS: 100,
                                SettingsFrame.INITIAL_WINDOW_SIZE: MAX_FRAME_SIZE}),
        WindowUpdateFrame(0, window_increment=MAX_FRAME_SIZE - _DEFAULT_WINDOW),
        HeadersFrame(_ROOT, flags=['END_HEADERS']),
        DataFrame(_ROOT, data=encode_frame({})),
        HeadersFrame(_REPLY, flags=['END_HEADERS']),
        DataFrame(_ROOT, data=encode_frame(None, flags=XpcFlags.ALWAYS_SET | 0x200)),
        DataFrame(_REPLY, data=encode_frame(None, flags=XpcFlags.ALWAYS_SET | XpcFlags.INIT_HANDSHAKE)),
    ]
    return frames


class RemoteXPCConnection:
    """One control or application connection. The supplied dialer owns route selection."""

    def __init__(self, address, *, open_connection):
        if not callable(open_connection):
            raise ValueError('RemoteXPC requires a USB dialer')
        self.address = address
        self._dial = open_connection
        self.reader = self.writer = None
        self._state = 'new'
        self._ended = False
        self._operation = asyncio.Lock()
        self._next_id = 1
        self._initial_window = _DEFAULT_WINDOW
        self._credit = {0: _DEFAULT_WINDOW, _ROOT: _DEFAULT_WINDOW, _REPLY: _DEFAULT_WINDOW}
        self._consumed = {_ROOT: 0, _REPLY: 0}
        self._partial = {_ROOT: bytearray(), _REPLY: bytearray()}
        self._ready = deque()
        self._buffered = 0
        self._files = {}
        self._file_streams = {}
        self._window_changed = asyncio.Event()
        self._file_reply = None
        self._control_tail = 0
        self._aborted = False

    async def connect(self):
        if self._state != 'new':
            raise ConnectionError('RemoteXPC connection is single use')
        self._state = 'connecting'
        try:
            async with asyncio.timeout(10):
                self.reader, self.writer = await self._dial(*self.address)
                if self._state != 'connecting':
                    raise ConnectionError('RemoteXPC connection closed during dial')
                self.writer.write(_PREFACE)
                for frame in _startup():
                    self.writer.write(frame.serialize())
                    if isinstance(frame, DataFrame):
                        self._credit[0] -= len(frame.data)
                        self._credit[frame.stream_id] -= len(frame.data)
                await self.writer.drain()
                await self._pump(starting=True)
                if self._state != 'connecting':
                    raise ConnectionError('RemoteXPC connection closed during negotiation')
                self._state = 'open'
        except BaseException:
            with suppress(Exception):
                await self.close()
            raise

    async def close(self):
        await self._close(interrupted=False)

    def _discard_writes(self):
        if not self._aborted:
            self._aborted = True
            _abort(self.writer)

    async def _close(self, *, interrupted):
        # An exchange still owns the lock on failure. An explicit close can
        # also interrupt an upload between calls, including during its reply.
        if (interrupted or self._state == 'connecting' or self._operation.locked()
                or self._files or self._file_reply is not None):
            self._discard_writes()
        self._state = 'closed'
        writer, self.writer = self.writer, None
        self._ready.clear()
        self._partial.clear()
        self._buffered = 0
        self._files.clear()
        self._file_streams.clear()
        reply, self._file_reply = self._file_reply, None
        if reply is not None:
            reply.cancel()
        try:
            if writer is not None:
                with suppress(OSError):
                    await _finish_writer(writer)
        finally:
            if reply is not None:
                await asyncio.gather(reply, return_exceptions=True)

    async def __aenter__(self):
        await self.connect()
        return self

    async def __aexit__(self, exc_type, *unused):
        await self._close(interrupted=exc_type is not None)

    @asynccontextmanager
    async def _exchange(self, timeout=30):
        # No request replay. A cancelled write or a lost response makes the
        # next reply ambiguous, so invalidate the connection before releasing.
        async with self._operation:
            if self._state != 'open':
                raise ConnectionError('RemoteXPC connection is not open')
            try:
                async with asyncio.timeout(timeout):
                    yield
            except BaseException:
                with suppress(Exception):
                    await self.close()
                raise

    async def send_device_handshake(self, peer_uuid=None):
        """Send the discovery announcement on the RSD connection only."""
        await self.send_request({
            'MessageType': 'Handshake',
            'MessagingProtocolVersion': XpcUInt64Type(7),
            'UUID': peer_uuid if peer_uuid is not None else uuid4(),
            'Properties': {
                'RemoteXPCVersionFlags': XpcUInt64Type(0x0100000000000006),
                'SensitivePropertiesVisible': True,
            },
            'Services': {},
        })

    async def send_request(self, data, wanting_reply=False):
        async with self._exchange():
            await self._send(data, wanting_reply, allow_files=wanting_reply)

    async def receive_response(self):
        async with self._exchange(timeout=60 if self._file_reply is not None else 30):
            if self._files:
                raise ValueError('Incomplete Cryptex upload')
            if self._file_reply is not None:
                reply = await self._file_reply
                self._file_reply = None
                # This dedicated connection has no further requests. A USB
                # stream can still have native writes after its Python queue
                # empties. Propagate failures before reporting the result.
                writer = self.writer
                if writer is None:
                    raise ConnectionError('Cryptex upload closed')
                try:
                    await _finish_writer(writer)
                    if self.writer is None:
                        raise ConnectionError('Cryptex upload closed')
                finally:
                    self.writer = None
                    self._state = 'closed'
                return reply
            return await self._receive()

    async def send_receive_request(self, data):
        async with self._exchange():
            await self._send(data, True)
            return await self._receive()

    async def _send(self, data, wanting_reply, *, allow_files=False):
        if self._files or self._file_streams:
            raise ConnectionError('Cryptex upload requires a dedicated connection')
        if not isinstance(data, dict):
            raise TypeError('Expected an XPC request dictionary')
        message = encode_frame(data, self._next_id, wanting_reply=wanting_reply)
        self._files = _file_sizes(data)
        if self._files and not allow_files:
            raise ValueError('Announce files separately with a reply requested')
        self._next_id += 2
        await self._send_bytes(_ROOT, message)

    async def send_file_transfer(self, transfer_id: int, data: bytes) -> None:
        """Send one announced file. A stream response is not the install result."""
        async with self._exchange(timeout=180):
            if (type(transfer_id) is not int or not isinstance(data, bytes)
                    or self._files.get(transfer_id) != len(data)):
                raise ValueError('Unexpected Cryptex file ID or length')
            stream = _REPLY + 2 * (len(self._file_streams) + 1)
            self._file_streams[stream] = (transfer_id, bytearray())
            self._credit[stream] = self._initial_window
            # One reader for the entire group. A reset or early response must
            # interrupt a blocked drain, even with send credit remaining.
            if self._file_reply is None:
                self._file_reply = asyncio.create_task(self._receive_file_reply())
            reply = self._file_reply
            sender = asyncio.create_task(self._upload(stream, transfer_id, data))
            try:
                await asyncio.wait((sender, reply), return_when=asyncio.FIRST_COMPLETED)
                if reply.done():
                    if reply.cancelled():
                        raise ConnectionError('Cryptex upload closed')
                    reply.result()
                    if self._files:
                        raise ConnectionError('Cryptex replied before all files were sent')
                await sender
            finally:
                if not sender.done():
                    sender.cancel()
                    # Drop pending writes before yielding to the cancelled sender.
                    with suppress(Exception):
                        await self.close()
                await asyncio.gather(sender, return_exceptions=True)

    async def _receive_file_reply(self):
        try:
            return await self._receive()
        except Exception:
            # The caller may still be between send_file_transfer() and
            # receive_response(). A later window update must not flush a tail.
            self._discard_writes()
            raise

    async def _upload(self, stream, transfer_id, data):
        if self._file_reply is None or self._file_reply.done():
            raise ConnectionError('Cryptex upload already ended')
        await self._write(HeadersFrame(stream, flags=['END_HEADERS']))
        preamble = encode_frame(None, transfer_id, flags=XpcFlags.ALWAYS_SET | XpcFlags.FILE_TX_STREAM_REQUEST)
        await self._send_bytes(stream, preamble)
        await self._send_bytes(stream, data)
        # The peer can reply as soon as it sees END_STREAM, before drain returns.
        if self._file_reply is None or self._file_reply.done():
            raise ConnectionError('Cryptex upload ended before END_STREAM')
        del self._files[transfer_id]
        await self._write(DataFrame(stream, flags=['END_STREAM']))

    async def _send_bytes(self, stream, message):
        offset = 0
        while offset < len(message):
            if self._ended or (self._file_reply is not None and self._file_reply.done()):
                raise ConnectionError('RemoteXPC stream ended')
            size = min(_MAX_DATA, self._credit[0], self._credit[stream], len(message) - offset)
            if size <= 0:
                if stream == _ROOT:
                    await self._pump()
                else:
                    self._window_changed.clear()
                    await self._window_changed.wait()
                continue
            self._credit[0] -= size
            self._credit[stream] -= size
            await self._write(DataFrame(stream, data=message[offset:offset + size]))
            offset += size

    async def _write(self, frame):
        if self.writer is None:
            raise ConnectionError('RemoteXPC connection closed')
        raw = frame.serialize()
        self.writer.write(raw)
        if self._file_reply is not None and frame.stream_id in (0, _ROOT, _REPLY):
            # The upload reader must keep parsing buffered replies even when
            # a PING/SETTINGS acknowledgement shares a blocked send queue.
            # The bounded USB transport rejects overflow. Only the producer
            # waits on the high watermark, and final close drains the tail.
            if not self._files:
                self._control_tail += len(raw)
            return
        await self.writer.drain()

    async def _receive(self):
        while not self._ready:
            await self._pump()
        size, payload = self._ready.popleft()
        self._buffered -= size
        return payload

    async def _pump(self, *, starting=False):
        if self._ended:
            raise ConnectionError('RemoteXPC stream ended')
        try:
            header = await self.reader.readexactly(9)
            frame, length = Frame.parse_frame_header(memoryview(header))
            if length > _MAX_DATA:
                raise ConnectionError('Oversized HTTP/2 frame')
            frame.parse_body(memoryview(await self.reader.readexactly(length)))
            if self._state == 'closed':
                raise ConnectionError('RemoteXPC connection closed')
            if starting and (not isinstance(frame, SettingsFrame) or 'ACK' in frame.flags):
                raise ConnectionError('Missing RemoteXPC settings')
            if isinstance(frame, SettingsFrame):
                if 'ACK' not in frame.flags:
                    self._settings(frame.settings)
                    await self._write(SettingsFrame(flags=['ACK']))
            elif isinstance(frame, PingFrame):
                if 'ACK' not in frame.flags:
                    await self._write(PingFrame(opaque_data=frame.opaque_data, flags=['ACK']))
            elif isinstance(frame, WindowUpdateFrame):
                self._increase(frame.stream_id, frame.window_increment)
            elif frame.stream_id in self._file_streams and isinstance(frame, (DataFrame, HeadersFrame)):
                self._file_response(frame)
            elif isinstance(frame, DataFrame):
                self._ended = 'END_STREAM' in frame.flags
                await self._data(frame)
            elif isinstance(frame, (GoAwayFrame, RstStreamFrame)) or 'END_STREAM' in frame.flags:
                raise ConnectionError('RemoteXPC stream ended')
        except (EOFError, HyperframeError, ValueError) as error:
            raise ConnectionError('Invalid or incomplete RemoteXPC frame') from error

    def _increase(self, stream, delta):
        if stream not in self._credit or self._credit[stream] + delta > 0x7fffffff:
            raise ConnectionError('Invalid RemoteXPC window')
        self._credit[stream] += delta
        self._window_changed.set()

    def _settings(self, settings):
        if not _MAX_DATA <= settings.get(SettingsFrame.MAX_FRAME_SIZE, _MAX_DATA) <= 0xffffff:
            raise ConnectionError('Invalid HTTP/2 frame limit')
        window = settings.get(SettingsFrame.INITIAL_WINDOW_SIZE, self._initial_window)
        if window > 0x7fffffff:
            raise ConnectionError('Invalid initial RemoteXPC window')
        for stream in (_ROOT, _REPLY, *self._file_streams):
            self._increase(stream, window - self._initial_window)
        self._initial_window = window

    def _file_response(self, frame):
        # Upload acknowledgements may trail the file and interleave with the
        # next stream. Never treat their END_STREAM as ending the root channel.
        response = self._file_streams[frame.stream_id]
        if response is None:
            raise ConnectionError('Data after Cryptex file response ended')
        transfer_id, pending = response
        if isinstance(frame, DataFrame):
            if len(pending) + len(frame.data) > HEADER_SIZE:
                raise ConnectionError('Unexpected Cryptex file response')
            pending.extend(frame.data)
            if len(pending) == HEADER_SIZE:
                message = decode_frame(pending)
                if (message.message_id != transfer_id
                        or not message.flags & XpcFlags.FILE_TX_STREAM_RESPONSE
                        or message.flags & XpcFlags.FILE_TX_STREAM_REQUEST):
                    raise ConnectionError('Invalid Cryptex file acknowledgement')
        if 'END_STREAM' in frame.flags:
            if 0 < len(pending) < HEADER_SIZE:
                raise ConnectionError('Incomplete Cryptex file acknowledgement')
            self._file_streams[frame.stream_id] = None

    async def _data(self, frame):
        stream = frame.stream_id
        if stream not in self._partial:
            raise ConnectionError('Unsupported RemoteXPC stream')
        self._buffered += len(frame.data)
        if self._buffered > MAX_FRAME_SIZE + _MAX_DATA:
            raise ConnectionError('Too much pending RemoteXPC data')
        pending = self._partial[stream]
        pending.extend(frame.data)
        while (size := frame_size(pending)) is not None and size <= len(pending):
            message = decode_frame(pending[:size])
            del pending[:size]
            if message.flags & (XpcFlags.FILE_TX_STREAM_REQUEST | XpcFlags.FILE_TX_STREAM_RESPONSE):
                raise ConnectionError('Unexpected file marker on a RemoteXPC control stream')
            if message.payload or (message.payload == {} and message.flags & XpcFlags.REPLY):
                if self._file_reply is not None:
                    # A reply can acknowledge the file while HTTP/2 control
                    # frames are outstanding. Count both queues in wire order.
                    outstanding = self.writer.transport.get_write_buffer_size()
                    outstanding += self.writer.get_extra_info('usb_pending_bytes', 0)
                    if self._files or outstanding > self._control_tail:
                        raise ConnectionError('Cryptex replied before all files were sent')
                if len(self._ready) >= 64:
                    raise ConnectionError('Too many pending RemoteXPC messages')
                self._ready.append((size, message.payload))
            else:
                # Empty dictionaries and header-only controls open the streams.
                self._buffered -= size
        self._consumed[stream] += frame.flow_controlled_length
        if not self._ended and self._consumed[stream] >= 2 * _MAX_DATA:
            used, self._consumed[stream] = self._consumed[stream], 0
            await self._write(WindowUpdateFrame(0, window_increment=used))
            await self._write(WindowUpdateFrame(stream, window_increment=used))
