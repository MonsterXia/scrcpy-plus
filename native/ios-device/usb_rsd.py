# SPDX-License-Identifier: MIT
"""A single paired USB CoreDeviceProxy session, with no host network interface."""
from contextlib import AsyncExitStack, asynccontextmanager
from functools import partial
from ipaddress import IPv6Address
import json
import re
from typing import NamedTuple

from developer_lockdown import developer_device
from rsd_session import RemoteServiceDiscoveryService
from usb_stream import Network


MTU = 16000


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
