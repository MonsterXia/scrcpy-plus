# SPDX-License-Identifier: MIT
"""A single paired USB CoreDeviceProxy session, with no host network interface."""
import asyncio
from contextlib import AsyncExitStack, asynccontextmanager
from functools import partial
from ipaddress import IPv6Address
import json
import logging
import re
import socket
import sys
from typing import NamedTuple

from pmd_net_addr import Ip6IfAddr
from pmd_pytcp import socket as tcp, stack
from pmd_pytcp.lib import io_backend

from developer_lockdown import developer_device
from rsd_session import RemoteServiceDiscoveryService


MTU = 16000
LOCAL = bytes.fromhex('020000000001')
REMOTE = bytes.fromhex('020000000002')
IPV6 = b'\x86\xdd'


class Link(NamedTuple):
    host: str
    peer: str
    port: int
    mtu: int


async def handshake(service):
    request = json.dumps({'type': 'clientHandshakeRequest', 'mtu': MTU}).encode()
    await service.sendall(b'CDTunnel' + len(request).to_bytes(2, 'big') + request)
    read = service.reader.readexactly
    try:
        header = await read(10)
        size = int.from_bytes(header[8:], 'big')
        if header[:8] != b'CDTunnel' or not 0 < size <= 4096:
            raise ValueError
        reply = json.loads(await read(size))
        params = reply['clientParameters']
        local, peer = (IPv6Address(value) for value in (params['address'], reply['serverAddress']))
        mtu, port = params['mtu'], reply['serverRSDPort']
        if (reply['type'] != 'serverHandshakeResponse' or
                params['netmask'] != 'ffff:ffff:ffff:ffff::' or
                local == peer or local.packed[:8] != peer.packed[:8] or
                any(a.scope_id or a.is_multicast or a.is_unspecified or a.is_loopback for a in (local, peer)) or
                type(port) is not int or not 1 <= port <= 65535 or
                type(mtu) is not int or not 1280 <= mtu <= MTU):
            raise ValueError
        return Link(str(local), str(peer), port, mtu)
    except (EOFError, KeyError, TypeError, ValueError, RecursionError) as error:
        raise ConnectionError('invalid USB tunnel handshake') from error


def packet_pair(resources):
    # One datagram per frame. Windows socketpair only supports streams.
    if sys.platform == 'win32':
        left, right = [resources.enter_context(socket.socket(socket.AF_INET, socket.SOCK_DGRAM))
                       for _ in range(2)]
        for endpoint in (left, right):
            endpoint.bind(('127.0.0.1', 0))
        left.connect(right.getsockname())
        right.connect(left.getsockname())
    else:
        left, right = socket.socketpair(type=socket.SOCK_DGRAM)
        resources.enter_context(left)
        resources.enter_context(right)
    for endpoint in (left, right):
        # Darwin's default AF_UNIX datagram limit is smaller than a USB frame.
        for option in (socket.SO_RCVBUF, socket.SO_SNDBUF):
            endpoint.setsockopt(socket.SOL_SOCKET, option, 4 * (MTU + 14))
        endpoint.setblocking(False)
    return left, right


class Network:
    """Bridge the paired byte stream to one process-local IPv6 stack."""

    def __init__(self, service, link):
        self.service = service
        self.link = link
        self.resources = AsyncExitStack()
        self.tasks = set()
        self.closed = asyncio.Event()
        self.failure = None

    async def __aenter__(self):
        if stack.stack_running:
            raise ConnectionError('USB tunnel already active')
        try:
            interface, self.wire = packet_pair(self.resources)
            io_backend.register_interface_fd(interface)
            self.resources.callback(io_backend.unregister_interface_fd, interface)
            # A proxy can negotiate 16 KiB yet silently drop large uploads.
            # Start small and increase the segment size only after delivery.
            stack.init(fd=interface.fileno(), layer=stack.InterfaceLayer.L2,
                       sysctls={'tcp.default.mtu_probing': 2, 'tcp.default.base_mss': 1400,
                                'tcp.plpmtud.default.probe_timer_ms': 1500},
                       mac_address=stack.MacAddress(LOCAL), mtu=self.link.mtu,
                       ip4_support=False, ip4_dhcp=False, ip6_lla_autoconfig=False,
                       ip6_gua_autoconfig=False)
            self.resources.push_async_callback(stack.stop)
            await stack.start()
            handler, = stack.interfaces.values()
            stack.AddressApi(packet_handler=handler).add(ifaddr=Ip6IfAddr(self.link.host + '/64'))
            stack.NeighborApi(packet_handler=handler).add(ip=stack.Ip6Address(self.link.peer),
                                                         mac=stack.MacAddress(REMOTE))
            self._track(self._receive(), transport=True)
            self._track(self._transmit(), transport=True)
            return self
        except BaseException:
            await self.resources.aclose()
            raise

    def _track(self, coroutine, *, transport=False):
        task = asyncio.create_task(coroutine)
        self.tasks.add(task)

        def finished(done):
            self.tasks.discard(done)
            error = None if done.cancelled() else done.exception()
            if transport and error and not self.closed.is_set():
                self.failure = error
                # Do not expose packet contents or device addresses.
                logging.getLogger(__name__).debug('USB transport closed (%s)', type(error).__name__)
            if transport:
                self._disconnect()
        task.add_done_callback(finished)
        return task

    def _disconnect(self):
        if not self.closed.is_set():
            self.closed.set()
            for task in self.tasks:
                task.cancel()

    async def __aexit__(self, *unused):
        self._disconnect()
        try:
            await asyncio.gather(*self.tasks, return_exceptions=True)
        finally:
            await self.resources.aclose()

    async def _receive(self):
        loop = asyncio.get_running_loop()
        read = self.service.reader.readexactly
        while True:
            header = await read(40)
            size = int.from_bytes(header[4:6], 'big')
            if header[0] >> 4 != 6 or size + 40 > self.link.mtu:
                raise ConnectionError('invalid USB tunnel frame')
            payload = await read(size)
            await loop.sock_sendall(self.wire, LOCAL + REMOTE + IPV6 + header + payload)

    async def _transmit(self):
        loop = asyncio.get_running_loop()
        while True:
            frame = await loop.sock_recv(self.wire, self.link.mtu + 14)
            if frame.startswith(REMOTE + LOCAL + IPV6):
                await self.service.sendall(frame[14:])

    async def dial(self, host, port, **kwargs):
        if self.closed.is_set():
            raise ConnectionError('USB tunnel closed') from self.failure
        if host != self.link.peer or type(port) is not int or not 1 <= port <= 65535:
            raise ConnectionError('invalid USB endpoint')
        # ServiceConnection needs an asyncio socket, including for TLS.
        local, relay = socket.socketpair()
        local.setblocking(False)
        relay.setblocking(False)
        ready = asyncio.get_running_loop().create_future()
        task = self._track(self._forward(relay, port, ready))

        # Cancellation can happen before _forward executes even once.
        def release(done):
            relay.close()
            if not ready.done():
                error = None if done.cancelled() else done.exception()
                if error is None:
                    error = ConnectionError('USB tunnel closed')
                    error.__cause__ = self.failure
                ready.set_exception(error)
        task.add_done_callback(release)
        try:
            await ready
            return await asyncio.open_connection(sock=local, **kwargs)
        except BaseException:
            task.cancel()
            local.close()
            raise

    async def _forward(self, relay, port, ready):
        loop = asyncio.get_running_loop()
        client = tcp.socket(tcp.AddressFamily.INET6, tcp.SocketType.STREAM)

        async def send():
            while data := await loop.sock_recv(relay, 65536):
                while data:
                    used = await client.send(data)
                    if not used:
                        raise ConnectionError('short USB write')
                    data = data[used:]
            client.shutdown(tcp.ShutdownHow.SHUT_WR)

        async def receive():
            while data := await client.recv(65536):
                await loop.sock_sendall(relay, data)
            relay.shutdown(socket.SHUT_WR)

        try:
            await client.connect((self.link.peer, port))
            if ready.cancelled():
                return
            ready.set_result(None)
            pumps = [asyncio.create_task(send()), asyncio.create_task(receive())]
            try:
                # A write-side EOF still permits a reply in the other direction.
                await asyncio.gather(*pumps)
            finally:
                for task in pumps:
                    task.cancel()
                await asyncio.gather(*pumps, return_exceptions=True)
        finally:
            client.close()


def _system_version(provider):
    # Use the paired lockdown grammar on both sides. Launchers also inspect
    # the raw major component, so a zero-padded major would select a different path.
    version = getattr(provider, 'product_version', None)
    if not isinstance(version, str) or not re.fullmatch(r'[1-9][0-9]?(?:\.(?:0|[1-9][0-9]{0,2})){0,2}', version):
        raise ConnectionError('Invalid USB system version')
    parts = tuple(map(int, version.split('.')))
    return parts + (0,) * (3 - len(parts))


@asynccontextmanager
async def _discover(udid, version, address, dial):
    rsd = RemoteServiceDiscoveryService(address, open_connection=dial)
    try:
        await rsd.connect()
        if rsd.udid != udid:
            raise ConnectionError('USB device changed')
        if _system_version(rsd) != version:
            raise ConnectionError('USB system version changed')
        yield rsd
    finally:
        await rsd.close()


@asynccontextmanager
async def _usb_tunnel(lockdown):
    """Bind every discovery handshake to this paired device and USB dialer."""
    udid, version = lockdown.udid, _system_version(lockdown)
    async with await lockdown.start_lockdown_service('com.apple.internal.devicecompute.CoreDeviceProxy') as service:
        link = await handshake(service)
        async with Network(service, link) as network:
            yield partial(_discover, udid, version, (link.peer, link.port), network.dial)


def _hardware_ids(rsd):
    props = rsd.peer_info['Properties']
    for key in ('UniqueChipID', 'ChipID'):
        if key in props:
            value = props[key]
            if isinstance(value, bool) or not isinstance(value, int) or not 0 < value < 1 << 64:
                raise ConnectionError('Invalid RSD hardware identity')
    return props.get('UniqueChipID'), props.get('ChipID')


@asynccontextmanager
async def usb_rsd(lockdown):
    async with _usb_tunnel(lockdown) as discover, discover() as rsd:
        yield rsd


@asynccontextmanager
async def runner_rsd(udid, *, prepare_image=False):
    """Keep one paired session through image preparation and Runner launch."""
    async with (developer_device(udid) as lockdown, AsyncExitStack() as tunnel, AsyncExitStack() as directory):
        major = _system_version(lockdown)[0]
        provider = lockdown
        original_hardware = None
        if major >= 17:
            discover = await tunnel.enter_async_context(_usb_tunnel(lockdown))
            provider = await directory.enter_async_context(discover())
            if prepare_image:
                from core_launch import SERVICE as app_service
                launch_service = app_service if major == 26 else 'com.apple.instruments.dtservicehub'
                if launch_service not in provider.services:
                    original_hardware = _hardware_ids(provider)

        if prepare_image:
            from ddi_mount import RSDRequiredError, ensure_developer_image

            try:
                await ensure_developer_image(lockdown, rsd=provider if provider is not lockdown else None)
            except RSDRequiredError:
                if provider is lockdown:
                    raise ConnectionError('USB device does not support RSD mounting')
                await ensure_developer_image(provider)

        if original_hardware is not None:
            # A cold mount can publish the launch service after discovery.
            # Replace only the directory, once, before any launch is possible.
            await directory.aclose()
            provider = await directory.enter_async_context(discover())
            if _hardware_ids(provider) != original_hardware:
                raise ConnectionError('RSD hardware identity changed')
            provider.get_service_port(launch_service)
        yield provider
