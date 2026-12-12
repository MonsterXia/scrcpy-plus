"""Production PersonalizedDMG requests and the shared DDI HTTPS TSS exchange."""
import asyncio
import plistlib
import ssl
import uuid
from contextlib import suppress

import certifi
import h11


_HOST = 'gs.apple.com'
_SUCCESS = b'STATUS=0&MESSAGE=SUCCESS&REQUEST_STRING='
_MAX_RESPONSE = 4 << 20
_MAX_TICKET = 1 << 20


class TicketError(Exception):
    """Static errors only. The payload, response and transport exceptions are private."""


def request_fields():
    """Fresh host metadata shared by PersonalizedDMG and Cryptex requests."""
    return {'@HostPlatformInfo': 'mac', '@VersionInfo': 'libauthinstall-1104.0.9',
            '@UUID': str(uuid.uuid4()).upper()}


def build_request(tags, components):
    """Apply the pinned DDI's production IMG4 rules to both trusted digests."""
    state = {'ApCurrentProductionMode': tags['ApProductionMode'],
             'ApRawSecurityMode': tags['ApSecurityMode'], 'ApRequiresImage4': True}
    flags = {}
    for rule in components['LoadableTrustCache']['Info']['RestoreRequestRules']:
        conditions = rule['Conditions']
        if conditions and all(k in state and state[k] is v for k, v in conditions.items()):
            for name, value in rule['Actions'].items():
                if name not in ('EPRO', 'ESEC') or type(value) is not bool:
                    raise TicketError('unsupported DDI signing action')
                flags[name] = value
    if flags != {'EPRO': True, 'ESEC': True}:
        raise TicketError('unsupported DDI signing rules')

    request = {**tags, **request_fields()}
    for name in ('PersonalizedDMG', 'LoadableTrustCache'):
        entry = components[name]
        digest = entry['Digest']
        if entry['Trusted'] is not True or not isinstance(digest, bytes) or len(digest) != 48:
            raise TicketError('invalid DDI signing component')
        request[name] = {**flags, 'Digest': digest, 'Trusted': True}
    request['PersonalizedDMG']['Name'] = 'DeveloperDiskImage'
    return request


class _UniqueKeys(dict):
    def __setitem__(self, key, value):
        if key in self:
            raise TicketError('duplicate TSS field')
        super().__setitem__(key, value)


def _ticket(body, *, cryptex=False):
    if not body.startswith(_SUCCESS):
        raise TicketError('TSS rejected personalization')
    reply = plistlib.loads(bytes(body[len(_SUCCESS):]), dict_type=_UniqueKeys)
    if not isinstance(reply, dict) or 'Error' in reply:
        raise TicketError('invalid TSS response')
    # Both callers use the bounded IM4M reader, independent of HTTP framing.
    ticket = reply.get('Cryptex1,Ticket' if cryptex else 'ApImg4Ticket')
    if not isinstance(ticket, bytes) or not 0 < len(ticket) <= _MAX_TICKET:
        raise TicketError('invalid Cryptex1 ticket' if cryptex else 'invalid AP ticket')
    return ticket


def check_cryptex_ticket(ticket, request):
    """Check the directly comparable Cryptex bindings. iOS authenticates the original bytes."""
    from asn1crypto.parser import emit
    from cryptography.x509 import load_der_x509_certificate
    from image_service import _IA5, _OCTETS, _SEQUENCE, _content, _der_items, _im4m_fields, _unsigned

    if not isinstance(ticket, bytes) or not 0 < len(ticket) <= _MAX_TICKET:
        raise TicketError('invalid Cryptex1 ticket')
    try:
        root, = _der_items(ticket)
        name, version, manifest, signature, chain = _der_items(_content(root, _SEQUENCE))
        if _content(name, _IA5) != b'IM4M':
            raise ValueError
        _unsigned(version)
        _content(signature, _OCTETS)
        for kind, data in _der_items(_content(chain, _SEQUENCE)):
            if kind not in (_SEQUENCE, _OCTETS):
                raise ValueError
            load_der_x509_certificate(emit(*kind, data) if kind == _SEQUENCE else data)

        fields = _im4m_fields(manifest)
        if fields.keys() != {b'MANB'}:
            raise ValueError
        body = _im4m_fields(fields[b'MANB'])
        device = _im4m_fields(body.pop(b'MANP'))
        # Support only identifiers and nonce bytes we can compare directly.
        # Do not derive an AP nonce or guess a hash transformation.
        udid = request['Cryptex1,UDID']
        nonce = request['Cryptex1,Nonce']
        if (len(udid) != 16 or len(nonce) != 48 or _content(device[b'BNCH'], _OCTETS) != nonce
                or not ({b'UDID', b'ECID'} & device.keys())):
            raise ValueError
        if b'UDID' in device and _content(device[b'UDID'], _OCTETS) != udid:
            raise ValueError
        if b'ECID' in device and _unsigned(device[b'ECID']) != int.from_bytes(udid[8:], 'big'):
            raise ValueError
        if b'CHIP' in device and _unsigned(device[b'CHIP']) != request['Cryptex1,ChipID']:
            raise ValueError
        if b'CPRO' in device and _content(device[b'CPRO'], (0, 0, 1)) != (
                b'\xff' if request['Cryptex1,ProductionMode'] else b'\x00'):
            raise ValueError

        # The pinned DDI signs just these three assets. Binding by tag also
        # rejects swapped digests, extra AP payloads and a generic DMG.
        for tag, component in ((b'gtcd', 'GenericTrustCache'), (b'ginf', 'CryptexInfoPlist'),
                               (b'gtgv', 'GenericVolume')):
            digest = _content(_im4m_fields(body.pop(tag))[b'DGST'], _OCTETS)
            if len(digest) != 48 or digest != request['Cryptex1,' + component]['Digest']:
                raise ValueError
        if body:
            raise ValueError
    except (KeyError, TypeError, ValueError, OverflowError):
        raise TicketError('invalid or mismatched Cryptex1 ticket') from None


async def _receive(http, reader):
    body = bytearray()
    while True:
        event = http.next_event()
        if event is h11.NEED_DATA:
            async with asyncio.timeout(20):
                http.receive_data(await reader.read(16 << 10))
        elif isinstance(event, h11.Response):
            headers = dict(event.headers)
            if event.status_code != 200 or b'content-range' in headers:
                raise TicketError('unexpected TSS HTTP response')
            if any(value.lower() != b'identity' for key, value in event.headers if key == b'content-encoding'):
                raise TicketError('unexpected TSS encoding')
            if b'content-length' in headers:
                if b'transfer-encoding' in headers or not 0 < int(headers[b'content-length']) <= _MAX_RESPONSE:
                    raise TicketError('invalid TSS response length')
        elif isinstance(event, h11.Data):
            if len(body) + len(event.data) > _MAX_RESPONSE:
                raise TicketError('oversized TSS response')
            body.extend(event.data)
        elif isinstance(event, h11.EndOfMessage) and not event.headers and not http.trailing_data[0]:
            return body
        else:
            raise TicketError('unexpected TSS HTTP framing')


async def _exchange(payload):
    # Use one cancellable TLS stream. No redirects, HTTP fallback or retries.
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.load_verify_locations(cafile=certifi.where())
    http = h11.Connection(h11.CLIENT)
    request = h11.Request(method='POST', target='/TSS/controller?action=2', headers=[
        ('Host', _HOST), ('User-Agent', 'InetURL/1.0'), ('Cache-Control', 'no-cache'),
        ('Content-Type', 'text/xml; charset=utf-8'), ('Content-Length', str(len(payload))),
        ('Accept-Encoding', 'identity'), ('Connection', 'close')])
    async with asyncio.timeout(10):
        reader, writer = await asyncio.open_connection(_HOST, 443, ssl=context, server_hostname=_HOST)
    try:
        async with asyncio.timeout(10):
            for event in (request, h11.Data(data=payload), h11.EndOfMessage()):
                writer.write(http.send(event))
            await writer.drain()
        return await _receive(http, reader)
    finally:
        writer.close()
        with suppress(OSError, TimeoutError):
            async with asyncio.timeout(2):
                await writer.wait_closed()


async def fetch_ticket(request, *, cryptex=False):
    try:
        async with asyncio.timeout(45):
            payload = plistlib.dumps(request)
            if len(payload) > 1 << 20:
                raise TicketError('oversized TSS request')
            return _ticket(await _exchange(payload), cryptex=cryptex)
    except TimeoutError:
        raise TimeoutError('TSS request timed out') from None
    except TicketError:
        raise
    except Exception:
        # TLS, HTTP and plist errors can include device-supplied or server data.
        raise TicketError('TSS exchange failed') from None
