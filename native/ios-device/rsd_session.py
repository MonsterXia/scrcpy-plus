"""Remote service discovery for a single, already paired USB tunnel."""
import asyncio
import plistlib
import re
from contextlib import suppress
from ipaddress import IPv6Address
from typing import NamedTuple

from usb_services import LENGTH, MAX_SERVICE, DeviceFeatureNotSupportedError, InvalidServiceError, PlistService, write_chunks
from xpc_transport import RemoteXPCConnection


def abort_service_writer(writer):
    """Discard queued writes before any asynchronous cleanup can flush them."""
    with suppress(Exception):
        writer.transport.abort()


def check_service_delivery(writer):
    """Check both queues in the same event-loop turn as the service reply."""
    size = getattr(getattr(writer, 'transport', None), 'get_write_buffer_size', None)
    info = getattr(writer, 'get_extra_info', None)
    queued = size() if size is not None else 0
    pending = info('usb_pending_bytes', 0) if info is not None else 0
    if any(type(value) is int and value != 0 for value in (queued, pending)):
        raise ConnectionError('RSD service replied before write acknowledgement')


async def _close_writer(writer, *, strict=False):
    try:
        writer.close()
        async with asyncio.timeout(1):
            await writer.wait_closed()
    except BaseException as error:
        abort_service_writer(writer)
        if strict or not isinstance(error, OSError):
            raise


class _ServiceStream:
    """One raw service on the chosen route. Its caller selects the first packet."""

    def __init__(self, reader, writer):
        self.reader = reader
        self.writer = writer
        self._closed = False
        self._operation = asyncio.Lock()

    async def _exchange(self, packet, *, plist_reply=False):
        async with self._operation:
            if self._closed or self.writer.is_closing():
                raise ConnectionError('RSD service stream closed')
            try:
                if plist_reply:
                    await write_chunks(self.writer, packet)
                    reply = await PlistService((self.reader, self.writer)).receive()
                    check_service_delivery(self.writer)
                    return reply
                self.writer.write(packet)
                await self.writer.drain()
            except BaseException:
                # A failed drain or cancelled read leaves the next reply ambiguous.
                abort_service_writer(self.writer)
                with suppress(Exception):
                    await self.close()
                raise

    async def sendall(self, payload):
        if not isinstance(payload, (bytes, bytearray, memoryview)):
            raise TypeError('Expected RSD service bytes')
        await self._exchange(bytes(payload))

    async def send_recv_plist(self, data):
        """Cryptex image queries after the caller has checked in the shim."""
        if not isinstance(data, dict):
            raise TypeError('Expected a plist dictionary')
        body = plistlib.dumps(data)
        if len(body) > MAX_SERVICE:
            raise ValueError('Oversized RSD service request')
        return await self._exchange(LENGTH.pack(len(body)) + body, plist_reply=True)

    async def close(self, *, strict=False):
        if not self._closed:
            self._closed = True
            await _close_writer(self.writer, strict=strict)


class _Endpoint(NamedTuple):
    port: int
    remote_xpc: bool | None
    features: frozenset[str]


def _port(value):
    # RSD normally publishes decimal strings. The XPC codec also has
    # signed/unsigned int subclasses. network.dial requires a plain int.
    if isinstance(value, str) and re.fullmatch('[0-9]{1,5}', value):
        value = int(value)
    if not isinstance(value, int) or isinstance(value, bool) or not 1 <= value <= 65535:
        raise ConnectionError('Invalid RSD port')
    return int(value)


def _endpoint(entry):
    if not isinstance(entry, dict):
        raise ConnectionError('Invalid RSD service')
    properties = entry.get('Properties', {})
    if not isinstance(properties, dict):
        raise ConnectionError('Invalid RSD service properties')
    if 'UsesRemoteXPC' in properties and type(properties['UsesRemoteXPC']) is not bool:
        raise ConnectionError('Invalid RSD transport')
    features = properties.get('Features', [])
    if (not isinstance(features, list) or len(features) > 4096
            or any(not isinstance(item, str) or not 1 <= len(item) <= 512 for item in features)):
        raise ConnectionError('Invalid RSD features')
    return _Endpoint(_port(entry.get('Port')), properties.get('UsesRemoteXPC'), frozenset(features))


def _catalog(reply):
    if not isinstance(reply, dict) or not isinstance(reply.get('Properties'), dict):
        raise ConnectionError('Missing RSD identity')
    properties = reply['Properties']
    udid = properties.get('UniqueDeviceID')
    version = properties.get('OSVersion')
    if (not isinstance(udid, str) or not re.fullmatch('[A-Za-z0-9-]{1,128}', udid)
            or not isinstance(version, str) or not re.fullmatch(r'[0-9]{1,3}(?:\.[0-9]{1,5}){0,3}', version)):
        raise ConnectionError('Invalid RSD identity')
    # Discovery may omit the ECID. A malformed value must not silently
    # disable the image mounter's device and ticket consistency checks.
    ecid = None
    if 'UniqueChipID' in properties:
        value = properties['UniqueChipID']
        if not isinstance(value, int) or isinstance(value, bool) or not 0 < value < 1 << 64:
            raise ConnectionError('Invalid RSD ECID')
        ecid = int(value)
    entries = reply.get('Services')
    if not isinstance(entries, dict) or len(entries) > 4096:
        raise ConnectionError('Invalid RSD service list')
    endpoints = {}
    for name, entry in entries.items():
        if not isinstance(name, str) or not 1 <= len(name) <= 512:
            raise ConnectionError('Invalid RSD service name')
        endpoints[name] = _endpoint(entry)
    return udid, version, ecid, endpoints


class RemoteServiceDiscoveryService:
    """Own discovery only. The caller owns the USB route and individual services."""

    def __init__(self, address, *, open_connection):
        host, port = address
        if not isinstance(host, str) or not callable(open_connection):
            raise ValueError('A USB peer and tunnel dialer are required')
        peer = IPv6Address(host)
        if peer.scope_id or peer.is_multicast or peer.is_unspecified:
            raise ValueError('Invalid USB peer')
        self._host = host
        self._dial = open_connection
        self._closed = False
        self._opening = None
        self._endpoints = {}
        self.peer_info = None
        self.udid = self.product_version = self._ecid = None
        self.service = self._remote(_port(port))

    def _dialer(self, port):
        # Check again at dial time: a RemoteXPC client can be constructed
        # before the USB context exits and connected only afterwards.
        async def dial(host, target_port, **kwargs):
            if self._closed or host != self._host or type(target_port) is not int or target_port != port:
                raise ConnectionError('Inactive or mismatched USB route')
            # A dialer can finish connecting or report a reset during cancellation.
            # Preserve the caller's cancellation (including an enclosing timeout).
            task = asyncio.current_task()
            before = task.cancelling()
            try:
                reader, writer = await self._dial(self._host, port, **kwargs)
            except Exception:
                if task.cancelling() > before:
                    raise asyncio.CancelledError from None
                raise
            cancelled = task.cancelling() > before
            if self._closed or cancelled:
                with suppress(Exception):
                    await _close_writer(writer)
                if cancelled:
                    raise asyncio.CancelledError
                raise ConnectionError('USB session ended during connect')
            return reader, writer

        return dial

    def _remote(self, port):
        return RemoteXPCConnection((self._host, port), open_connection=self._dialer(port))

    async def _discover(self):
        await self.service.connect()
        await self.service.send_device_handshake(None)
        return await self.service.receive_response()

    async def connect(self):
        if self._closed or self._opening or self.peer_info is not None:
            raise ConnectionError('RSD session is single use')
        self._opening = asyncio.create_task(self._discover())
        try:
            async with asyncio.timeout(15):
                reply = await self._opening
            if self._closed:
                raise ConnectionError('USB session ended during discovery')
            # Publish all fields together. Keep immutable routing data separate
            # from peer_info, which is exposed for service enumeration.
            self.udid, self.product_version, self._ecid, self._endpoints = _catalog(reply)
            self.peer_info = reply
        except BaseException:
            with suppress(Exception):
                await self.close()
            raise
        finally:
            self._opening = None

    async def close(self):
        if self._closed:
            return
        self._closed = True
        self.peer_info = self.udid = self.product_version = self._ecid = None
        self._endpoints.clear()
        try:
            if self._opening and not self._opening.done():
                self._opening.cancel()
                await asyncio.gather(self._opening, return_exceptions=True)
        finally:
            with suppress(OSError):
                async with asyncio.timeout(2):
                    await self.service.close()

    async def __aenter__(self):
        await self.connect()
        return self

    async def __aexit__(self, *unused):
        await self.close()

    @property
    def ecid(self) -> int | None:
        return self._ecid

    @property
    def services(self):
        return {name: endpoint.port for name, endpoint in self._endpoints.items()}

    def _lookup(self, name):
        if self.peer_info is None:
            raise ConnectionError('No active RSD session')
        if name not in self._endpoints:
            raise InvalidServiceError('Missing USB developer service')
        return self._endpoints[name]

    def get_service_port(self, name):
        return self._lookup(name).port

    def get_service_features(self, name):
        return self._lookup(name).features

    def require_feature(self, service_name, feature):
        advertised = self.get_service_features(service_name)
        if advertised and feature not in advertised:
            raise DeviceFeatureNotSupportedError('Unsupported USB developer feature')

    def start_remote_service(self, name):
        endpoint = self._lookup(name)
        if endpoint.remote_xpc is False:
            raise InvalidServiceError('Expected RemoteXPC service')
        return self._remote(endpoint.port)

    async def start_lockdown_service_without_checkin(self, name):
        endpoint = self._lookup(name)
        if endpoint.remote_xpc is True:
            raise InvalidServiceError('Expected raw stream service')
        dial = self._dialer(endpoint.port)
        async with asyncio.timeout(1):
            reader, writer = await dial(self._host, endpoint.port)
        return _ServiceStream(reader, writer)
