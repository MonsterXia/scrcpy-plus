"""Offline PersonalizedDMG ticket tests. No sockets, devices or real signatures."""
import asyncio
import plistlib
import ssl
import traceback
import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import ddi_ticket as tss
import image_service
from test_image_service import DATA, IMAGE_HASH, TRUST, TRUST_HASH, Server, build, ticket


SECRET = 'synthetic-private-value'
PREFIX = b'STATUS=0&MESSAGE=SUCCESS&REQUEST_STRING='
TICKET = ticket()
SUCCESS = PREFIX + plistlib.dumps({'ApImg4Ticket': TICKET})


def inputs():
    tags = {
        'ApProductionMode': True, 'ApSecurityMode': True, 'ApNonce': b'n' * 32,
        'Ap,SikaFuse': 1, 'ApECID': 12345678, 'ApChipID': 0x8140, 'ApBoardID': 14,
        '@ApImg4Ticket': True, '@BBTicket': True, 'ApSecurityDomain': 1,
        'SepNonce': bytes(20), 'UID_MODE': False,
    }
    return tags, build()['BuildIdentities'][1]['Manifest']


def response(body=SUCCESS, *, status=200, headers=b''):
    return (f'HTTP/1.1 {status} Result\r\nContent-Length: {len(body)}\r\n'.encode()
            + headers + b'\r\n' + body)


class RequestTests(unittest.TestCase):
    def test_production_rules_ignore_nonproduction_and_dfu_branches(self):
        tags, components = inputs()
        rules = components['LoadableTrustCache']['Info']['RestoreRequestRules']
        rules.extend([
            {'Conditions': {'ApCurrentProductionMode': False, 'ApRequiresImage4': True}, 'Actions': {'EPRO': False}},
            {'Conditions': {'ApCurrentProductionMode': True, 'ApInRomDFU': True,
                            'ApDemotionPolicyOverride': 'Demote'}, 'Actions': {'EPRO': False}},
            {'Conditions': {'ApRawSecurityMode': False}, 'Actions': {'ESEC': False}},
        ])
        original = plistlib.dumps(components)
        request = tss.build_request(tags, components)
        self.assertEqual(plistlib.dumps(components), original)
        self.assertEqual(tags, inputs()[0])
        identifier = request.pop('@UUID')
        self.assertEqual(str(uuid.UUID(identifier, version=4)).upper(), identifier)
        self.assertNotEqual(tss.build_request(tags, components)['@UUID'], identifier)
        fields = {'EPRO': True, 'ESEC': True, 'Trusted': True}
        self.assertEqual(request, {
            **tags, '@HostPlatformInfo': 'mac', '@VersionInfo': 'libauthinstall-1104.0.9',
            'LoadableTrustCache': {**fields, 'Digest': TRUST_HASH},
            'PersonalizedDMG': {**fields, 'Digest': IMAGE_HASH, 'Name': 'DeveloperDiskImage'},
        })

    def test_malformed_or_untrusted_components_do_not_create_a_request(self):
        for field, value in [('Trusted', 1), ('Digest', b'short'), ('Digest', 'x' * 48)]:
            tags, components = inputs()
            components['PersonalizedDMG'][field] = value
            with self.assertRaises(tss.TicketError):
                tss.build_request(tags, components)
        for action in ({'EPRO': False}, {'ESEC': 1}, {'Digest': b'x' * 48}):
            tags, components = inputs()
            components['LoadableTrustCache']['Info']['RestoreRequestRules'].append(
                {'Conditions': {'ApRequiresImage4': True}, 'Actions': action})
            with self.assertRaises(tss.TicketError):
                tss.build_request(tags, components)


class ExchangeTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.connect = self.enterContext(patch.object(asyncio, 'open_connection', new_callable=AsyncMock))

    def serve(self, *parts):
        self.reader = AsyncMock()
        self.reader.read.side_effect = [*parts, b'']
        self.writer = SimpleNamespace(write=Mock(), drain=AsyncMock(), close=Mock(), wait_closed=AsyncMock())
        self.connect.reset_mock()
        self.connect.return_value = self.reader, self.writer

    def assert_closed(self):
        self.connect.assert_awaited_once()
        self.writer.close.assert_called_once_with()
        self.writer.wait_closed.assert_awaited_once()

    async def test_https_origin_ca_headers_and_xml_with_fragmented_success(self):
        raw = response()
        self.serve(raw[:13], raw[13:92], raw[92:])
        received = await image_service._request_ticket(*inputs())
        self.assertEqual(received, TICKET)
        self.assert_closed()
        call = self.connect.call_args
        self.assertEqual(call.args, ('gs.apple.com', 443))
        self.assertEqual(call.kwargs['server_hostname'], 'gs.apple.com')
        context = call.kwargs['ssl']
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(context.check_hostname)
        self.assertGreater(context.cert_store_stats()['x509_ca'], 0)
        wire = b''.join(c.args[0] for c in self.writer.write.call_args_list)
        header, payload = wire.split(b'\r\n\r\n', 1)
        lines = header.split(b'\r\n')
        self.assertEqual(lines[0], b'POST /TSS/controller?action=2 HTTP/1.1')
        fields = dict(line.lower().split(b': ', 1) for line in lines[1:])
        self.assertEqual(fields[b'host'], b'gs.apple.com')
        self.assertEqual(fields[b'content-type'], b'text/xml; charset=utf-8')
        self.assertEqual(int(fields[b'content-length']), len(payload))
        self.assertNotIn(b'authorization', fields)
        self.assertTrue(payload.startswith(b'<?xml'))
        request = plistlib.loads(payload)
        self.assertEqual(request['ApNonce'], b'n' * 32)
        self.assertEqual(request['PersonalizedDMG']['Digest'], IMAGE_HASH)
        image_service._check_ticket(received, {'PersonalizedDMG': IMAGE_HASH, 'LoadableTrustCache': TRUST_HASH},
                                    12345678, 14, 0x8140)

    async def test_chunked_success_and_size_limit_without_length(self):
        header = b'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n'
        parts = [f'{len(part):x}\r\n'.encode() + part + b'\r\n' for part in (SUCCESS[:48], SUCCESS[48:])]
        self.serve(header, *parts, b'0\r\n\r\n')
        self.assertEqual(await tss.fetch_ticket({}), TICKET)
        self.assert_closed()
        self.serve(header, *parts, b'0\r\n\r\n')
        with patch.object(tss, '_MAX_RESPONSE', len(SUCCESS) - 1), self.assertRaises(tss.TicketError):
            await tss.fetch_ticket({})
        self.assert_closed()

    async def test_refuses_redirect_errors_and_ambiguous_http_framing(self):
        for raw in [response(status=307, headers=b'Location: http://example.invalid/\r\n'),
                    response(status=500), response(status=206), response(headers=b'Content-Encoding: gzip\r\n'),
                    response(headers=b'Content-Range: bytes 0-1/2\r\n'), response(headers=b'Content-Length: 2\r\n'),
                    response(headers=b'Transfer-Encoding: chunked\r\n'), response()[:-1], response() + b'extra',
                    b'HTTP/1.1 200 OK\r\nContent-Length: 4194305\r\n\r\n', b'not-http\r\n\r\n', b'']:
            self.serve(raw)
            with self.assertRaises(tss.TicketError):
                await tss.fetch_ticket({})
            self.assert_closed()

    async def test_requires_success_and_exactly_one_binary_ap_ticket(self):
        duplicate = (b'<plist version="1.0"><dict>' +
                     b'<key>ApImg4Ticket</key><data>YWJj</data>' * 2 + b'</dict></plist>')
        for body in [SUCCESS.replace(b'STATUS=0', b'STATUS=2'), SUCCESS.replace(b'SUCCESS', b'FAILED'),
                     SUCCESS.replace(b'REQUEST_STRING=', b''), PREFIX + duplicate,
                     PREFIX + SECRET.encode(), PREFIX + plistlib.dumps([TICKET]),
                     PREFIX + plistlib.dumps({'Cryptex1,Ticket': TICKET}),
                     PREFIX + plistlib.dumps({'Error': SECRET, 'ApImg4Ticket': TICKET}),
                     PREFIX + plistlib.dumps({'ApImg4Ticket': SECRET}), PREFIX + plistlib.dumps({'ApImg4Ticket': b''})]:
            self.serve(response(body))
            with self.assertRaises(tss.TicketError) as caught:
                await tss.fetch_ticket({})
            self.assertNotIn(SECRET, str(caught.exception))
            self.assert_closed()
        self.serve(response())
        with patch.object(tss, '_MAX_TICKET', len(TICKET) - 1), self.assertRaises(tss.TicketError):
            await tss.fetch_ticket({})
        self.assert_closed()

    async def test_ssl_failure_and_invalid_request_never_expose_raw_details(self):
        self.connect.side_effect = ssl.SSLCertVerificationError(SECRET)
        with self.assertRaises(image_service.ImageServiceError) as caught:
            await image_service._request_ticket(*inputs())
        self.assertNotIn(SECRET, ''.join(traceback.format_exception(caught.exception)))
        self.connect.assert_awaited_once()
        self.connect.reset_mock()
        for private in (b'x' * (1 << 20), SECRET + '\x00'):
            with self.assertRaises(tss.TicketError) as caught:
                await tss.fetch_ticket({'Ap,Private': private})
            self.assertNotIn(SECRET, str(caught.exception))
        self.connect.assert_not_called()

    async def test_cold_mount_only_writes_after_valid_tss_reply_and_matching_im4m(self):
        for body in (SUCCESS.replace(b'STATUS=0', b'STATUS=2'),
                     PREFIX + plistlib.dumps({'ApImg4Ticket': ticket(ecid=9)}), SUCCESS):
            self.serve(response(body))
            server = Server()
            server.replies['QueryPersonalizationManifest'] = {'Status': 'Complete'}
            with (patch.object(image_service, '_components', return_value=inputs()[1]),
                  patch.object(image_service, '_personalized_files', return_value=(
                      DATA, TRUST, {'LoadableTrustCache': TRUST_HASH, 'PersonalizedDMG': IMAGE_HASH}))):
                async with image_service.PersonalizedImageMounter(server) as service:
                    if body == SUCCESS:
                        await service.mount(None, None, None)
                        self.assertEqual(server.commands[-1], 'MountImage')
                        self.assertEqual(b''.join(server.blocks), DATA)
                    else:
                        with self.assertRaises(image_service.ImageServiceError):
                            await service.mount(None, None, None)
                        self.assertNotIn('ReceiveBytes', server.commands)
                        self.assertNotIn('MountImage', server.commands)
                        self.assertFalse(server.blocks)
            self.assert_closed()

    async def test_timeout_and_cancellation_close_the_stream_without_retry(self):
        for exc in (TimeoutError(SECRET), asyncio.CancelledError()):
            self.serve(exc)
            with self.assertRaises(type(exc)) as caught:
                await tss.fetch_ticket({})
            self.assertNotIn(SECRET, str(caught.exception))
            self.assert_closed()

    async def test_total_deadline_bounds_a_stalled_reader(self):
        self.serve()
        stalled = asyncio.Event()
        self.reader.read = lambda _: stalled.wait()
        timeout = asyncio.timeout
        with (patch.object(asyncio, 'timeout', side_effect=lambda seconds: timeout(0 if seconds == 45 else seconds)),
              self.assertRaises(TimeoutError)):
            await tss.fetch_ticket({})
        self.assert_closed()


if __name__ == '__main__':
    unittest.main()
