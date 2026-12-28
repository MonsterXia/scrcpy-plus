# SPDX-License-Identifier: MIT
"""Trusted USB sessions, app installation and AFC services for Scrcpy Plus."""
import asyncio
import os
import plistlib
import re
import socket
import ssl
import struct
import sys
import tempfile
from contextlib import asynccontextmanager
from xml.parsers.expat import ExpatError

MUX = struct.Struct('<4I')
LENGTH = struct.Struct('>I')
MAX_MUX = 1 << 20
MAX_SERVICE = 16 << 20
_WRITE_CHUNK = 64 << 10
LEGACY_INSTRUMENTS = 'com.apple.instruments.remoteserver'


class UsbPortRefused(ConnectionError):
    """usbmuxd reached the device and the requested port has no listener."""


class DeviceServiceError(Exception):
    """Error code for the desktop helper protocol, without device-supplied details."""


class DeveloperServiceUnavailable(OSError, ValueError):
    """Permit the read-only PID fallback and preserve the workspace action error code."""


class InvalidServiceError(DeveloperServiceUnavailable):
    """RSD omitted the requested service or advertised a different transport."""


class DeviceFeatureNotSupportedError(OSError):
    """The service exists but its advertised features exclude this operation."""


def dictionary(raw):
    value = plistlib.loads(raw)
    if not isinstance(value, dict):
        raise ValueError('invalid plist reply')
    return value


@asynccontextmanager
async def mux_socket():
    if sys.platform == 'win32':
        reader, writer = await asyncio.open_connection('127.0.0.1', 27015)
    else:
        reader, writer = await asyncio.open_unix_connection('/var/run/usbmuxd')
    try:
        yield reader, writer
    finally:
        writer.close()


async def mux_exchange(stream, request):
    reader, writer = stream
    packet = plistlib.dumps({'ProgName': 'scrcpy-plus', 'ClientVersionString': 'scrcpy-plus',
                             'kLibUSBMuxVersion': 3, **request})
    writer.write(MUX.pack(MUX.size + len(packet), 1, 8, 1) + packet)
    await writer.drain()
    size, version, kind, tag = MUX.unpack(await reader.readexactly(MUX.size))
    if (version, kind, tag) != (1, 8, 1) or not MUX.size < size <= MAX_MUX:
        raise ValueError('invalid usbmux response')
    return dictionary(await reader.readexactly(size - MUX.size))


async def usb_id(udid, expected_device_id=None):
    async with mux_socket() as stream:
        result = await mux_exchange(stream, {'MessageType': 'ListDevices'})
    matched = False
    for entry in result['DeviceList']:
        props = entry['Properties']
        if props.get('ConnectionType') != 'USB':
            continue
        device_id = entry.get('DeviceID')
        serial = props.get('SerialNumber')
        if expected_device_id is None:
            if serial == udid and type(device_id) is int and device_id > 0:
                return device_id
        elif serial == udid or device_id == expected_device_id:
            # A project selection requires both names to describe one USB attachment.
            if matched or serial != udid or type(device_id) is not int or device_id != expected_device_id:
                raise DeviceServiceError('disconnected')
            matched = True
    if matched:
        return expected_device_id
    raise DeviceServiceError('disconnected')


@asynccontextmanager
async def device_port(device_id, port):
    async with mux_socket() as stream:
        result = await mux_exchange(stream, {'MessageType': 'Connect', 'DeviceID': device_id,
                                            'PortNumber': socket.htons(port)})
        if result.get('MessageType') != 'Result' or type(result.get('Number')) is not int:
            raise ValueError('invalid usbmux connection result')
        if result['Number'] == 3:
            raise UsbPortRefused()
        if result['Number'] != 0:
            raise DeviceServiceError('disconnected')
        yield stream


async def write_chunks(writer, data):
    """Write one logical payload, retaining backpressure between bounded writes."""
    is_closing = getattr(writer, 'is_closing', None)
    info = getattr(writer, 'get_extra_info', None)
    # A sequential service cannot reply until the entire plist or image
    # has arrived. Let the native transport enforce this even during drain.
    expect = getattr(getattr(writer, 'transport', None), 'expect_reply_after', None)
    if expect is not None:
        expect(len(data))
    offset = 0
    while offset < len(data):
        if is_closing is not None and is_closing() is True:
            raise ConnectionError('USB service stream closed')
        # drain() can return with bytes still queued, even at the high watermark.
        room = info('usb_write_room') if info is not None else None
        count = min(room, _WRITE_CHUNK) if type(room) is int else _WRITE_CHUNK
        if count:
            block = data[offset:offset + count]
            writer.write(block)
            offset += len(block)
        await writer.drain()


class PlistService:
    def __init__(self, stream):
        self.reader, self.writer = stream

    async def send(self, request):
        packet = plistlib.dumps(request)
        await write_chunks(self.writer, LENGTH.pack(len(packet)) + packet)

    async def receive(self):
        size, = LENGTH.unpack(await self.reader.readexactly(LENGTH.size))
        if not 0 < size <= MAX_SERVICE:
            raise ValueError('invalid service frame')
        return dictionary(await self.reader.readexactly(size))

    async def request(self, request):
        await self.send(request)
        return await self.receive()


def lockdown_reply(reply):
    error = reply.get('Error')
    if error in ('PasswordProtected', 'DeviceLocked', 'DeviceHasPasscodeSet'):
        raise DeviceServiceError('device-locked')
    if error in ('InvalidHostID', 'InvalidPairRecord', 'PairingDialogResponsePending', 'UserDeniedPairing'):
        raise DeviceServiceError('trust-computer')
    if error:
        raise DeviceServiceError('device-error')
    return reply


class PairedTLS:
    def __init__(self, record):
        # The device presents the certificate saved at pairing. Its subject
        # need not be a DNS name and older Apple pair records use SHA-1.
        self.peer = ssl.PEM_cert_to_DER_cert(record['DeviceCertificate'].rstrip(b'\x00').decode('ascii').strip())
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        self.context.check_hostname = False
        self.context.verify_mode = ssl.CERT_NONE
        self.context.set_ciphers('DEFAULT:@SECLEVEL=0')
        # Python ssl requires load_cert_chain to receive a path. Wrap the key
        # in a process-only password before creating the file so a terminated
        # helper cannot leave a usable pairing key behind.
        from cryptography.hazmat.primitives import serialization
        password = os.urandom(32).hex().encode('ascii')
        private_key = serialization.load_pem_private_key(record['HostPrivateKey'], password=None)
        encrypted = private_key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                              serialization.BestAvailableEncryption(password))
        fd, pem = tempfile.mkstemp()
        try:
            with os.fdopen(fd, 'wb') as handle:
                handle.write(record['HostCertificate'].rstrip(b'\x00') + b'\n' + encrypted)
            self.context.load_cert_chain(pem, password=password)
        finally:
            os.unlink(pem)

    async def upgrade(self, writer):
        await writer.start_tls(self.context, ssl_handshake_timeout=5)
        self._verify(writer.get_extra_info('ssl_object'))

    def _verify(self, tls):
        if tls.getpeercert(binary_form=True) != self.peer:
            raise DeviceServiceError('trust-computer')

    async def authenticate_instruments(self, reader, writer):
        # Legacy Instruments starts DTX immediately after Finished, with no
        # TLS shutdown. Feed OpenSSL one record at a time so a coalesced DTX
        # header stays on the very same StreamReader.
        incoming, outgoing = ssl.MemoryBIO(), ssl.MemoryBIO()
        tls = self.context.wrap_bio(incoming, outgoing)
        async with asyncio.timeout(5):
            while True:
                try:
                    tls.do_handshake()
                    break
                except ssl.SSLWantReadError:
                    if outgoing.pending:
                        writer.write(outgoing.read())
                        await writer.drain()
                    header = await reader.readexactly(5)
                    size = int.from_bytes(header[3:], 'big')
                    # RFC 5246 §6.2.3, including ciphertext expansion.
                    if header[0] not in (20, 21, 22, 23) or not 0 < size <= (1 << 14) + 2048:
                        raise DeviceServiceError('device-error')
                    incoming.write(header)
                    incoming.write(await reader.readexactly(size))
                except ssl.SSLError as error:
                    raise DeviceServiceError('device-error') from error
        self._verify(tls)
        # Require a full TLS 1.2 handshake ending with the server's Finished.
        # In TLS 1.3 the peer can still reject the client or send tickets.
        # Never lower the negotiated version or retry.
        if tls.version() != 'TLSv1.2' or tls.session_reused or outgoing.pending or incoming.pending:
            raise DeviceServiceError('device-error')


class LockdownSession:
    def __init__(self, device_id, lockdown, record):
        self.device_id = device_id
        self.lockdown = lockdown
        self.record = record
        self.tls = None

    async def enable_tls(self, writer):
        if self.tls is None:
            self.tls = PairedTLS(self.record)
        await self.tls.upgrade(writer)

    @asynccontextmanager
    async def service(self, name, *, developer=False):
        endpoint = await self.lockdown.request({
            'Label': 'scrcpy-plus', 'Request': 'StartService', 'Service': name})
        if developer and endpoint.get('Error') in (
                'InvalidService', 'DeveloperModeIsNotEnabled', 'NotMounted', 'ServiceLimit', 'ServiceProhibited'):
            raise DeveloperServiceUnavailable('developer-services')
        lockdown_reply(endpoint)
        # A failed or out-of-order reply can still carry a plausible port.
        # Verify the current operation before opening the service stream.
        if developer and (
                endpoint.get('Request') != 'StartService' or endpoint.get('Service', name) != name
                or endpoint.get('Result', 'Success') != 'Success' or 'Error' in endpoint
                or type(endpoint.get('EnableServiceSSL', False)) is not bool):
            raise DeviceServiceError('device-error')
        legacy = developer and name == LEGACY_INSTRUMENTS
        if legacy and (endpoint.get('EnableServiceSSL') is not True or self.tls is None):
            raise DeviceServiceError('device-error')
        port = endpoint.get('Port')
        if type(port) is not int or not 0 < port <= 65535:
            raise DeviceServiceError('device-error')
        async with device_port(self.device_id, port) as stream:
            if legacy:
                await self.tls.authenticate_instruments(*stream)
            elif endpoint.get('EnableServiceSSL'):
                await self.enable_tls(stream[1])
            yield PlistService(stream)


@asynccontextmanager
async def paired_device(udid, expected_device_id=None):
    device_id = await usb_id(udid, expected_device_id)
    async with mux_socket() as stream:
        result = await mux_exchange(stream, {'MessageType': 'ReadPairRecord', 'PairRecordID': udid})
    if 'PairRecordData' not in result:
        if result.get('Number') == 2:  # ENOENT, this host has no pair record.
            raise DeviceServiceError('trust-computer')
        raise DeviceServiceError('device-error')
    record = dictionary(result['PairRecordData'])
    if not record.get('SystemBUID'):
        async with mux_socket() as stream:
            record['SystemBUID'] = (await mux_exchange(stream, {'MessageType': 'ReadBUID'}))['BUID']
    async with device_port(device_id, 62078) as stream:
        lockdown = PlistService(stream)
        session = lockdown_reply(await lockdown.request({'Label': 'scrcpy-plus', 'Request': 'StartSession',
            'HostID': record['HostID'], 'SystemBUID': record['SystemBUID']}))
        if not session.get('SessionID'):
            raise DeviceServiceError('trust-computer')
        device = LockdownSession(device_id, lockdown, record)
        if session.get('EnableSessionSSL') is not True:
            raise DeviceServiceError('trust-computer')
        await device.enable_tls(lockdown.writer)
        yield device


@asynccontextmanager
async def paired_service(udid, name, expected_device_id=None):
    async with paired_device(udid, expected_device_id) as device, device.service(name) as service:
        yield service


async def pid_list(udid):
    try:
        async with paired_service(udid, 'com.apple.os_trace_relay') as service:
            await service.send({'Request': 'PidList'})
            # The relay prefixes its length-framed plist with one byte.
            await service.reader.readexactly(1)
            response = await service.receive()
    except asyncio.IncompleteReadError as error:
        raise DeviceServiceError('disconnected') from error
    payload = response.get('Payload')
    if not isinstance(payload, dict):
        raise DeviceServiceError('device-error')
    return payload


async def _ddi_query(service, request):
    try:
        reply = await service.request(request)
    except (ValueError, plistlib.InvalidFileException, ExpatError):
        # The optional command did not produce a usable plist.
        return {}
    return lockdown_reply(reply)


async def has_mounted_personalized_image(udid):
    """Confirm an existing lockdown DDI before invoking the full image backend."""
    async with paired_device(udid) as device:
        try:
            version = await _ddi_query(device.lockdown, {
                'Label': 'scrcpy-plus', 'Request': 'GetValue', 'Key': 'ProductVersion'})
            value = version.get('Value')
            match = re.fullmatch(r'([0-9]{1,2})(?:\.[0-9]+)*', value) if isinstance(value, str) else None
            # Older devices use Developer images. From iOS 27 the mount may require cryptexd over RSD.
            if 'Error' in version or not match or not 17 <= int(match[1]) < 27:
                return False
            async with device.service('com.apple.mobile.mobile_image_mounter') as service:
                reply = await _ddi_query(service, {'Command': 'LookupImage', 'ImageType': 'Personalized'})
        except UsbPortRefused:
            return False
        except DeviceServiceError as error:
            if str(error) != 'device-error':
                raise
            return False
    if ('Error' in reply or reply.get('Status', 'Complete') != 'Complete'
            or reply.get('ImageType', 'Personalized') != 'Personalized'
            or reply.get('ImagePresent', True) is not True):
        return False
    signatures = reply.get('ImageSignature')
    if isinstance(signatures, bytes):
        return bool(signatures)
    return isinstance(signatures, list) and bool(signatures) and all(
        isinstance(signature, bytes) and signature for signature in signatures)


def signature_rejected(reply):
    # Never return a device description: it can include paths or signing identities.
    if reply.get('Error') in ('InvalidCodeSignature', 'MissingCodeSignature', 'InvalidProvisioningProfile',
                              'MissingProvisioningProfile', 'ExpiredProvisioningProfile', 'SignerIdentityNotValid'):
        return True
    description = reply.get('ErrorDescription')
    return isinstance(description, str) and bool(re.search(
        r'\b(?:code signature|provisioning profile|signing certificate|signer identity|invalid signature)\b',
        description, re.IGNORECASE))


class InstallationProxy:
    def __init__(self, service, *, report_signature_error=False):
        self.service = service
        self.report_signature_error = report_signature_error

    async def lookup(self, options):
        reply = await self.service.request({'Command': 'Lookup', 'ClientOptions': options})
        if 'Error' in reply:
            raise DeviceServiceError('app-unavailable')
        return reply.get('LookupResult')

    async def uninstall(self, bundle):
        await self.complete({'Command': 'Uninstall', 'ApplicationIdentifier': bundle, 'ClientOptions': {}}, 'uninstall-failed')

    async def install(self, path):
        await self.complete({'Command': 'Install', 'PackagePath': path, 'ClientOptions': {}}, 'install-failed')

    async def complete(self, command, error_code):
        await self.service.send(command)
        while True:
            reply = await self.service.receive()
            if reply.get('Error'):
                if self.report_signature_error and command['Command'] == 'Install' and signature_rejected(reply):
                    raise DeviceServiceError('signature-invalid')
                raise DeviceServiceError(error_code)
            if not isinstance(reply.get('Status'), str):
                if command['Command'] == 'Install':
                    raise ConnectionError('Installation Proxy reply incomplete')
                raise DeviceServiceError(error_code)
            if reply['Status'] == 'Complete':
                return


async def installed_profile_data(session):
    # The CMS payload contains the provisioning plist described in Apple's
    # TN3125. iOS supplies profiles installed on this paired device.
    from asn1crypto import cms
    async with session.service('com.apple.misagent') as service:
        reply = await service.request({'MessageType': 'CopyAll', 'ProfileType': 'Provisioning'})
    profiles = reply.get('Payload')
    if type(reply.get('Status')) is not int or reply['Status'] != 0 or not isinstance(profiles, list):
        raise DeviceServiceError('device-error')
    for raw in profiles:
        envelope = cms.ContentInfo.load(raw, strict=True)
        if envelope['content_type'].native != 'signed_data':
            raise DeviceServiceError('device-error')
        content = envelope['content']['encap_content_info']
        if content['content_type'].native != 'data':
            raise DeviceServiceError('device-error')
        yield dictionary(content['content'].native)


class AfcFiles:
    """AFC directory and upload operations on an already selected service socket."""
    header = struct.Struct('<8sQQQQ')

    def __init__(self, service):
        self.service = service
        self.sequence = 0
        self.synchronized = True

    async def exchange(self, operation, arguments, payload=b'', expected=1):
        # A cancelled or truncated frame leaves the next reply ambiguous.
        if not self.synchronized:
            raise ConnectionError('AFC reply incomplete')
        self.synchronized = False
        sequence = self.sequence
        self.sequence += 1
        first = self.header.size + len(arguments)
        packet = self.header.pack(b'CFA6LPAA', first + len(payload), first, sequence, operation)
        self.service.writer.write(packet + arguments + payload)
        await self.service.writer.drain()
        raw = await self.service.reader.readexactly(self.header.size)
        magic, total, first, tag, opcode = self.header.unpack(raw)
        if (magic != b'CFA6LPAA' or tag != sequence
                or not self.header.size <= first <= total <= MAX_SERVICE):
            raise DeviceServiceError('file-access')
        data = await self.service.reader.readexactly(total - self.header.size)
        self.synchronized = True
        if opcode == 1:
            if data == struct.pack('<Q', 8):
                raise FileNotFoundError()
            if data == struct.pack('<Q', 16):
                raise FileExistsError()
            if data != bytes(8):
                raise DeviceServiceError('file-access')
        if opcode != expected:
            raise DeviceServiceError('file-access')
        return data

    async def strings(self, operation, path):
        data = await self.exchange(operation, path.encode('utf-8') + b'\0', expected=2)
        return data.rstrip(b'\0').decode('utf-8').split('\0') if data else []

    async def listdir(self, path):
        return [name for name in await self.strings(3, path) if name not in ('.', '..')]

    async def stat(self, path):
        fields = await self.strings(10, path)
        if len(fields) % 2:
            raise DeviceServiceError('file-access')
        info = dict(zip(fields[::2], fields[1::2]))
        if info.get('st_ifmt') == 'S_IFREG':
            try:
                info['st_size'] = int(info['st_size'])
            except (KeyError, ValueError) as error:
                raise DeviceServiceError('file-access') from error
        return info

    async def makedirs(self, path):
        directory = ''
        for part in path.strip('/').split('/'):
            directory += '/' + part
            try:
                await self.exchange(9, directory.encode() + b'\0')
            except FileExistsError:
                if (await self.stat(directory)).get('st_ifmt') != 'S_IFDIR':
                    raise DeviceServiceError('file-access')

    async def open_upload(self, path):
        raw = await self.exchange(13, struct.pack('<Q', 3) + path.encode() + b'\0', expected=14)
        if len(raw) != 8:
            raise DeviceServiceError('file-access')
        return raw

    async def write_upload(self, handle, data):
        for offset in range(0, len(data), 64 * 1024):
            await self.exchange(16, handle, data[offset:offset + 64 * 1024])

    async def close_upload(self, handle):
        await self.exchange(20, handle)

    async def remove(self, path):
        await self.exchange(8, path.encode() + b'\0')


@asynccontextmanager
async def media_files(udid, expected_device_id=None):
    async with paired_service(udid, 'com.apple.afc', expected_device_id) as stream:
        yield AfcFiles(stream)
