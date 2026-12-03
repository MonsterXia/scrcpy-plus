import asyncio
import builtins
import json
import plistlib
import socket
import ssl
import struct
import tempfile
import unittest
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives.serialization import pkcs7

import device
import usb_services as usb
import workspace


def identity(label):
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, label)])
    now = datetime.now(timezone.utc)
    certificate = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
                   .public_key(key.public_key()).serial_number(x509.random_serial_number())
                   .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=1))
                   .sign(key, hashes.SHA256()).public_bytes(serialization.Encoding.PEM))
    return certificate, key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                          serialization.NoEncryption())


class UsbServiceTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.udid = 'aabbccdd'
        self.host_cert, host_key = identity('Test host')
        device_cert, device_key = identity('Test device')
        self.record = {'HostID': 'fixture', 'SystemBUID': 'fixture-system', 'DeviceCertificate': device_cert,
                       'HostCertificate': self.host_cert, 'HostPrivateKey': host_key}
        self.ssl = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        with tempfile.TemporaryDirectory() as directory:
            pem = Path(directory, 'device.pem')
            pem.write_bytes(device_cert + device_key)
            self.ssl.load_cert_chain(pem)
        self.ssl.load_verify_locations(cadata=self.host_cert.decode())
        self.ssl.verify_mode = ssl.CERT_REQUIRED
        self.runner = device.PREFIX + 'TEAM123456'
        expiry = datetime(2030, 1, 1)
        profile = plistlib.dumps({'Entitlements': {'application-identifier': 'TEAM123456.' + self.runner},
                                  'ProvisionedDevices': [self.udid], 'ExpirationDate': expiry})
        self.profile = (pkcs7.PKCS7SignatureBuilder().set_data(profile)
                        .add_signer(x509.load_pem_x509_certificate(device_cert),
                                    serialization.load_pem_private_key(device_key, password=None), hashes.SHA256())
                        .sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.Binary]))
        self.expect_uninstall = False
        self.commands = []
        self.image_lookups = []
        self.session_ssl = True
        self.usb_device_id = 17
        self.refusal = 0
        self.refuse_image_port = False
        self.wda_listening = True
        self.ids = []
        self.failures = []
        self.server = await asyncio.start_server(self.handle, '127.0.0.1', 0)
        address = self.server.sockets[0].getsockname()

        @asynccontextmanager
        async def fixture_socket():
            stream = await asyncio.open_connection(*address)
            try:
                yield stream
            finally:
                stream[1].close()

        real_import = builtins.__import__

        def clean_import(name, *args, **kwargs):
            if name.split('.')[0] == 'pymobiledevice3':
                raise AssertionError('migrated operation imported the legacy helper')
            return real_import(name, *args, **kwargs)

        imports = patch.object(builtins, '__import__', clean_import)
        imports.start()
        self.addCleanup(imports.stop)
        self.override = patch.object(usb, 'mux_socket', fixture_socket)
        self.override.start()

    async def asyncTearDown(self):
        self.override.stop()
        self.server.close()
        await self.server.wait_closed()
        if self.failures:
            raise self.failures[0]

    async def handle(self, reader, writer):
        try:
            length, version, message_type, tag = usb.MUX.unpack(await reader.readexactly(16))
            self.assertEqual((version, message_type, tag), (1, 8, 1))
            request = plistlib.loads(await reader.readexactly(length - 16))
            op = request['MessageType']
            if op == 'ListDevices':
                reply = {'DeviceList': [{'DeviceID': device_id, 'Properties': {
                    'ConnectionType': transport, 'SerialNumber': self.udid}}
                    for device_id, transport in [(4, 'Network'), (self.usb_device_id, 'USB')]]}
            elif op == 'ReadPairRecord':
                self.assertEqual(request['PairRecordID'], self.udid)
                reply = {'PairRecordData': plistlib.dumps(self.record)} if self.record else {'Number': 2}
            else:
                self.assertEqual(op, 'Connect')
                self.ids.append(request['DeviceID'])
                reply = {'MessageType': 'Result', 'Number': self.refusal}
                if socket.ntohs(request['PortNumber']) == 8100 and not self.wda_listening:
                    reply['Number'] = 3
                if socket.ntohs(request['PortNumber']) == 12347 and self.refuse_image_port:
                    reply['Number'] = 3
            raw = plistlib.dumps(reply, fmt=plistlib.FMT_BINARY)
            writer.write(usb.MUX.pack(16 + len(raw), 1, 8, 1) + raw)
            await writer.drain()
            if op != 'Connect' or reply['Number']:
                return
            port = socket.ntohs(request['PortNumber'])
            service = usb.PlistService((reader, writer))
            if port == 8100:
                request = await reader.readuntil(b'\r\n\r\n')
                self.assertTrue(request.startswith(b'GET /status '))
                body = json.dumps({'value': {'ready': True, 'scrcpyPlusProtocolVersion': 1,
                                            'scrcpyPlusBundleId': self.runner}}).encode()
                writer.write(b'HTTP/1.1 200 OK\r\nContent-Length: ' + str(len(body)).encode() + b'\r\n\r\n' + body)
            elif port == 62078:
                session = await service.receive()
                self.assertEqual((session['Request'], session['SystemBUID'], session['HostID']),
                                 ('StartSession', 'fixture-system', 'fixture'))
                await service.send({'SessionID': 'session', 'EnableSessionSSL': self.session_ssl})
                if not self.session_ssl:
                    return
                await writer.start_tls(self.ssl)
                ports = {'com.apple.mobile.installation_proxy': 12345, 'com.apple.misagent': 12346,
                         'com.apple.mobile.mobile_image_mounter': 12347,
                         'com.apple.afc': 12348, 'com.apple.mobile.house_arrest': 12349,
                         'com.apple.os_trace_relay': 12350}
                while True:
                    try:
                        request = await service.receive()
                    except asyncio.IncompleteReadError:
                        return
                    if request['Request'] == 'GetValue':
                        self.assertEqual(request, {'Request': 'GetValue', 'Label': 'scrcpy-plus', 'Key': 'ProductVersion'})
                        await service.send(self.version_reply)
                        continue
                    self.assertEqual(request['Request'], 'StartService')
                    await service.send({'Port': ports[request['Service']], 'EnableServiceSSL': True})
            else:
                await writer.start_tls(self.ssl)
                if port in (12348, 12349):
                    root = '/'
                    if port == 12349:
                        self.assertEqual(await service.receive(), {'Command': 'VendDocuments', 'Identifier': 'com.test.app'})
                        await service.send({'Status': 'Complete'})
                        root = '/Documents'
                    header = struct.Struct('<8sQQQQ')
                    for sequence, (op, path, code, data) in enumerate([
                        (3, root, 2, b'.\0..\0one\0gone\0'),
                        (10, root.rstrip('/') + '/one', 2, b'st_ifmt\0S_IFREG\0st_size\x00123\0'),
                        (10, root.rstrip('/') + '/gone', 1, struct.pack('<Q', 8)),
                    ]):
                        args = path.encode() + b'\0'
                        packet = header.unpack(await reader.readexactly(40))
                        self.assertEqual(packet, (b'CFA6LPAA', 40 + len(args), 40 + len(args), sequence, op))
                        self.assertEqual(await reader.readexactly(len(args)), args)
                        writer.write(header.pack(b'CFA6LPAA', 40 + len(data), 40, sequence, code) + data)
                        await writer.drain()
                    return
                request = await service.receive()
                if port == 12350:
                    self.assertEqual(request, {'Request': 'PidList'})
                    writer.write(b'\x01')
                    await service.send(self.pid_reply)
                elif port == 12346:
                    self.assertEqual(request, {'MessageType': 'CopyAll', 'ProfileType': 'Provisioning'})
                    await service.send({'Status': 0, 'Payload': [self.profile]})
                elif port == 12347:
                    if request == {'Command': 'QueryDeveloperModeStatus'}:
                        await service.send({'DeveloperModeStatus': True})
                    else:
                        self.assertEqual(request, {'Command': 'LookupImage', 'ImageType': 'Personalized'})
                        self.image_lookups.append(request)
                        if isinstance(self.image_reply, bytes):
                            writer.write(usb.LENGTH.pack(len(self.image_reply)) + self.image_reply)
                            await writer.drain()
                        else:
                            await service.send(self.image_reply)
                else:
                    self.assertEqual(port, 12345)
                    self.assertEqual(request['Command'], 'Lookup')
                    options = request['ClientOptions']
                    if options['ReturnAttributes'] == ['CFBundleIdentifier']:
                        self.assertEqual(options['BundleIDs'], [self.runner])
                        await service.send({'LookupResult': {self.runner: {'CFBundleIdentifier': self.runner}}})
                        return
                    self.assertEqual(options['ReturnAttributes'], workspace.APP_FIELDS)
                    await service.send({'LookupResult': {'com.test.app': {'ApplicationType': 'User', 'UIFileSharingEnabled': True}}})
                    if options.get('BundleIDs') and self.expect_uninstall:
                        self.assertEqual(options['BundleIDs'], ['com.test.app'])
                        self.commands.append(await service.receive())
                        await service.send({'Status': 'Uninstalling'})
                        await service.send({'Status': 'Complete'})
        except Exception as error:
            self.failures.append(error)
        finally:
            writer.close()

    async def test_pid_list_uses_selected_usb_relay(self):
        expected = {'42': {'ProcessName': 'Example'}}
        self.pid_reply = {'Payload': expected}
        self.assertEqual(await usb.pid_list(self.udid), expected)
        self.assertEqual(set(self.ids), {self.usb_device_id})
        self.pid_reply = {'Payload': []}
        with self.assertRaisesRegex(usb.DeviceServiceError, 'device-error'):
            await usb.pid_list(self.udid)

    async def test_app_list_use_paired_usb_services(self):
        rows = []
        await workspace.operate({'op': 'apps', 'udid': self.udid}, rows.append)
        self.assertEqual(rows, [{'bundleId': 'com.test.app', 'name': 'com.test.app', 'version': '',
                                 'user': True, 'fileSharing': True}])
        self.assertEqual(self.ids, [17, 17])

    async def test_uninstall_requires_exact_user_bundle(self):
        self.expect_uninstall = True
        await workspace.operate({'op': 'uninstall', 'udid': self.udid, 'bundleId': 'com.test.app'}, self.fail)
        self.assertEqual(self.commands, [{'Command': 'Uninstall', 'ApplicationIdentifier': 'com.test.app',
                                          'ClientOptions': {}}])

    async def test_media_and_shared_documents_use_read_only_afc(self):
        for fields in ({}, {'bundleId': 'com.test.app'}):
            with self.subTest(fields=fields):
                rows = []
                await workspace.operate({'op': 'files', 'udid': self.udid, 'path': '/', **fields}, rows.append)
                self.assertEqual(rows, [{'name': 'one', 'isDirectory': False, 'size': 123}])

    def test_passcode_error_preserves_unlock_prompt(self):
        with self.assertRaisesRegex(usb.DeviceServiceError, 'device-locked'):
            usb.lockdown_reply({'Error': 'DeviceHasPasscodeSet'})

    async def test_inspect_reads_expiry_mode_and_owner_over_usb(self):
        request = {'op': 'inspect', 'bundleId': self.runner, 'udid': self.udid}
        device.validate_request(request)
        status = await device.operate(request)
        self.assertEqual(status, {'installed': True, 'expiresAt': 1893456000000, 'developerMode': True,
                                  'runnerBundleId': self.runner, 'busy': False, 'ready': True,
                                  'availability': 'available', 'reachable': True})
        self.assertEqual(self.ids, [17] * 5)
        del request['bundleId']
        status = await device.operate(request)
        self.assertEqual((status['ready'], status['installed'], status['availability']), (False, False, 'unknown'))

    async def test_untrusted_pair_never_starts_a_service(self):
        self.record['DeviceCertificate'] = identity('Different device')[0]
        with self.assertRaisesRegex(usb.DeviceServiceError, 'trust-computer'):
            await workspace.operate({'op': 'apps', 'udid': self.udid}, self.fail)
        self.assertEqual(self.ids, [17])
        self.record.clear()
        with self.assertRaisesRegex(usb.DeviceServiceError, 'trust-computer'):
            await workspace.operate({'op': 'apps', 'udid': self.udid}, self.fail)
        self.assertEqual(self.ids, [17])

    async def test_confirmed_personalized_image_skips_legacy_mount_before_runner_start(self):
        # The fixture rejects imports of pymobiledevice3 throughout detection and DDI preparation.
        self.wda_listening = False
        for version, reply in [('17.0', {'Status': 'Complete', 'ImageSignature': b'sig'}),
                               ('26.4.2', {'ImageSignature': [b'sig']})]:
            self.version_reply = {'Value': version}
            self.image_reply = reply
            with self.subTest(version=version), patch('device.emit') as emit, patch('device.start_runner') as start:
                start.return_value = {'ready': True}
                result = await device.operate({'op': 'start', 'udid': self.udid, 'bundleId': self.runner})
                self.assertTrue(result['ready'])
                emit.assert_called_once_with({'event': 'phase', 'phase': 'mounting'})
                start.assert_awaited_once_with(self.udid, self.runner, False, mount_over_rsd=False, expected=None)
        self.assertEqual(len(self.image_lookups), 2)
        self.assertEqual(self.ids, [17] * 14)

    async def test_missing_or_ambiguous_signature_requires_full_mount_backend(self):
        self.version_reply = {'Value': '26.4'}
        success = {'Status': 'Complete', 'ImageSignature': [b'sig']}
        for reply in [{}, {'Status': 'Complete'}, {**success, 'Error': 'UnknownCommand'},
                      {**success, 'Status': 'Pending'}, {**success, 'ImageType': 'Developer'},
                      {**success, 'ImagePresent': False},
                      {**success, 'ImagePresent': 1}, {**success, 'ImageSignature': []},
                      {**success, 'ImageSignature': [b'']}, {**success, 'ImageSignature': 'signature'}]:
            self.image_reply = reply
            with self.subTest(reply=reply):
                self.assertFalse(await usb.has_mounted_personalized_image(self.udid))

    async def test_legacy_and_cryptex_versions_never_reuse_a_personalized_lookup(self):
        for reply in [{'Value': '16.7'}, {'Value': '27.0'}, {'Value': '28.1'}, {'Value': '26.bad'},
                      {'Value': 26}, {'Error': 'MissingValue'}, {'Error': 'Denied', 'Value': '26.0'}]:
            self.version_reply = reply
            with self.subTest(reply=reply):
                self.assertFalse(await usb.has_mounted_personalized_image(self.udid))
        self.assertFalse(self.image_lookups)

    async def test_ddi_port_refusal_and_malformed_lookup_use_full_backend(self):
        self.version_reply = {'Value': '26.4'}
        self.refuse_image_port = True
        self.assertFalse(await usb.has_mounted_personalized_image(self.udid))
        self.assertFalse(self.image_lookups)
        self.refuse_image_port = False
        for reply in [[], b'not a plist', b'<?xml version="1.0"?><plist><dict>']:
            with self.subTest(reply=reply):
                self.image_reply = reply
                self.assertFalse(await usb.has_mounted_personalized_image(self.udid))

    async def test_ddi_query_preserves_lock_and_trust_errors(self):
        for error, code in [('PasswordProtected', 'device-locked'), ('InvalidHostID', 'trust-computer')]:
            for command in ['GetValue', 'LookupImage']:
                with self.subTest(command=command, error=error):
                    self.version_reply = {'Error': error} if command == 'GetValue' else {'Value': '26.4'}
                    self.image_reply = {'Error': error}
                    with self.assertRaisesRegex(usb.DeviceServiceError, code):
                        await usb.has_mounted_personalized_image(self.udid)

    async def test_session_requires_tls(self):
        self.session_ssl = False
        with self.assertRaisesRegex(usb.DeviceServiceError, 'trust-computer'):
            await workspace.operate({'op': 'apps', 'udid': self.udid}, self.fail)
        self.assertEqual(self.ids, [17])

    async def test_reconnect_resolves_the_new_usb_address(self):
        request = {'op': 'apps', 'udid': self.udid}
        await workspace.operate(request, lambda row: None)
        self.usb_device_id = 39
        await workspace.operate(request, lambda row: None)
        self.assertEqual(self.ids, [17, 17, 39, 39])

    async def test_status_distinguishes_listener_from_disconnect(self):
        result = await device.wda_status(self.udid)
        self.assertEqual((result['runnerBundleId'], result['ready']), (self.runner, True))
        self.refusal = 3
        self.assertEqual((await device.wda_status(self.udid))['availability'], 'absent')
        self.refusal = 2
        self.assertEqual((await device.wda_status(self.udid))['availability'], 'unknown')
        self.assertEqual((await device.wda_status('00000000'))['availability'], 'unknown')

    async def test_packet_size_and_tag_checked_before_reading_payload(self):
        from unittest.mock import AsyncMock, MagicMock
        for size, tag in [(usb.MAX_MUX + 1, 1), (16, 1), (65536, 0)]:
            reader = AsyncMock()
            reader.readexactly.return_value = usb.MUX.pack(size, 1, 8, tag)
            writer = MagicMock()
            writer.drain = AsyncMock()
            with self.assertRaisesRegex(ValueError, 'usbmux'):
                await usb.mux_exchange((reader, writer), {'MessageType': 'ListDevices'})
            reader.readexactly.assert_awaited_once_with(16)


class AfcTransferTests(unittest.IsolatedAsyncioTestCase):
    async def test_cancel_during_afc_reply_keeps_marker_and_releases_lock(self):
        from types import SimpleNamespace
        from unittest.mock import AsyncMock, MagicMock
        header = struct.Struct('<8sQQQQ')
        reader = asyncio.StreamReader()
        waiting = asyncio.Event()
        sent = []
        def on_write(raw):
            _, _, _, sequence, op = header.unpack(raw[:40])
            sent.append(op)
            if op == 16:
                waiting.set()
                return  # An in-flight write whose acknowledgment never arrives.
            data = struct.pack('<Q', 41 if op == 13 else 0)
            reader.feed_data(header.pack(b'CFA6LPAA', 48, 40, sequence, 14 if op == 13 else 1) + data)
        writer = MagicMock()
        writer.write.side_effect = on_write
        writer.drain = AsyncMock()
        afc = usb.AfcFiles(SimpleNamespace(reader=reader, writer=writer))
        with tempfile.TemporaryDirectory() as folder, patch('workspace.media_files') as service:
            service.return_value.__aenter__.return_value = afc
            ipa = Path(folder) / 'test.ipa'
            ipa.write_bytes(b'test')
            journal = Path(folder) / 'journal'
            proxy = AsyncMock()
            task = asyncio.create_task(workspace.install_ipa('test', proxy, ipa, journal))
            await asyncio.wait_for(waiting.wait(), 2)
            task.cancel()
            done, _ = await asyncio.wait([task], timeout=1)
            self.assertIn(task, done)
            self.assertTrue(task.cancelled())
            self.assertEqual(sent, [9, 9, 13, 16])
            with workspace.lock_staging(journal):
                self.assertEqual(len(list(journal.glob('*.ipa'))), 1)
            proxy.install.assert_not_awaited()

    async def test_staging_round_trip_and_rejected_reply(self):
        # Use a separate wire peer. No operation opens a real device.
        import struct
        from types import SimpleNamespace
        header = struct.Struct('<8sQQQQ')
        uploaded = bytearray()
        events = []
        completed = asyncio.get_running_loop().create_future()

        async def serve(reader, writer):
            try:
                for tag, expected in enumerate([9, 9, 13, 16, 16, 20, 8, 10]):
                    raw = await reader.readexactly(40)
                    magic, total, first, sequence, code = header.unpack(raw)
                    self.assertEqual((magic, sequence, code), (b'CFA6LPAA', tag, expected))
                    args = await reader.readexactly(first - 40)
                    payload = await reader.readexactly(total - first)
                    result, data = 1, bytes(8)
                    if code == 13:
                        self.assertEqual(args[:8], struct.pack('<Q', 3))
                        self.assertEqual(args[8:], b'/PublicStaging/test/upload.ipa\0')
                        result, data = 14, struct.pack('<Q', 77)
                    elif code == 16:
                        self.assertEqual(args, struct.pack('<Q', 77))
                        uploaded.extend(payload)
                    elif code == 10:
                        data = struct.pack('<Q', 8)
                    events.append((code, args))
                    writer.write(header.pack(magic, 40 + len(data), 40, sequence, result) + data)
                    await writer.drain()
                completed.set_result(True)
            except Exception as error:
                completed.set_exception(error)
            finally:
                writer.close()

        server = await asyncio.start_server(serve, '127.0.0.1', 0)
        async with server:
            reader, writer = await asyncio.open_connection(*server.sockets[0].getsockname())
            try:
                afc = usb.AfcFiles(SimpleNamespace(reader=reader, writer=writer))
                await afc.makedirs('/PublicStaging/test')
                handle = await afc.open_upload('/PublicStaging/test/upload.ipa')
                await afc.write_upload(handle, b'a' * 65537)
                await afc.close_upload(handle)
                await afc.remove('/PublicStaging/test/upload.ipa')
                with self.assertRaises(FileNotFoundError):
                    await afc.stat('/missing')
                await asyncio.wait_for(completed, 3)
            finally:
                writer.close()
                await writer.wait_closed()
        self.assertEqual(uploaded, b'a' * 65537)
        self.assertEqual(events[-2], (8, b'/PublicStaging/test/upload.ipa\0'))


if __name__ == '__main__':
    unittest.main()
