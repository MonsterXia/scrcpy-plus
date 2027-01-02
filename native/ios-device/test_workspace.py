import asyncio
import json
import os
import plistlib
import subprocess
import sys
import tempfile
import unittest
import zipfile
from contextlib import ExitStack
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, Mock, patch

import workspace
from usb_services import DeviceFeatureNotSupportedError, DeviceServiceError, InvalidServiceError, lockdown_reply

SERIAL = '01234567'
BUNDLE = 'com.example.Reader'
AFC = 'workspace.media_files'
DVT = 'dtx_connection.DvtProvider'
CONNECTION = 'developer_lockdown.developer_device'


class ProtocolTests(unittest.TestCase):
    def test_sampling_requires_explicit_opt_in_and_a_complete_process_identity(self):
        request = {'op': 'performance', 'udid': SERIAL, 'pid': 42, 'bundleId': BUNDLE, 'started': '17:123456'}
        workspace.validate_request(request)
        for value in (False, 1, 'true', None):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, 'protocol'):
                workspace.validate_request({'op': 'processes', 'udid': SERIAL, 'sampling': value})
        for key in ('pid', 'bundleId', 'started'):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, 'protocol'):
                workspace.validate_request({k: value for k, value in request.items() if k != key})
        for fields in ({'pid': True}, {'pid': 1}, {'pid': 2**31}, {'bundleId': 'not an id'},
                       {'started': 17}, {'started': '0:1'}, {'started': '4294967296:1'}, {'started': '17:0'},
                       {'started': '17:1\n'}, {'started': '17:1:2'}, {'expectedDeviceId': 18}, {'sampling': True}):
            with self.subTest(fields=fields), self.assertRaisesRegex(ValueError, 'protocol'):
                workspace.validate_request({**request, **fields})

    def test_performance_errors_preserve_actionable_failures_without_exposing_device_text(self):
        for error, code in [(DeviceServiceError('trust-computer'), 'trust-computer'),
                            (workspace.UnsupportedUsbDeveloperVersion('developer-usb-version'), 'developer-usb-version'),
                            (InvalidServiceError('private'), 'developer-services'),
                            (PermissionError('private'), 'developer-services'),
                            (ConnectionResetError(), 'disconnected'), (TimeoutError(), 'timeout'),
                            (ValueError('metric-unavailable'), 'metric-unavailable'),
                            (ValueError('process-changed'), 'process-changed'), (ValueError('private'), 'device-error')]:
            with self.subTest(error=error):
                self.assertEqual(workspace.error_code(error, 'performance'), code)

    def test_rsd_service_and_feature_failures_keep_distinct_codes(self):
        from device import error_code as runner_code

        with patch.dict(sys.modules, {'pymobiledevice3': None}):
            for error, launch, terminate in [
                (InvalidServiceError(), 'developer-services', 'developer-services'),
                (DeviceFeatureNotSupportedError(), 'launch-failed', 'device-error'),
                (ConnectionResetError(), 'disconnected', 'disconnected'),
                (TimeoutError(), 'timeout', 'timeout'),
            ]:
                self.assertEqual(workspace.error_code(error, 'launch'), launch)
                self.assertEqual(workspace.error_code(error, 'terminate'), terminate)
            for error in (InvalidServiceError(), DeviceFeatureNotSupportedError()):
                self.assertEqual(runner_code(error), 'device-error')

    def test_process_errors_distinguish_developer_trust_from_pairing(self):
        from core_launch import LaunchDenied
        from dtx_archive import NSError
        from dtx_connection import RemoteError

        with self.assertRaises(DeviceServiceError) as pairing:
            lockdown_reply({'Error': 'UserDeniedPairing'})
        for op in ('launch', 'terminate'):
            self.assertEqual(workspace.error_code(pairing.exception, op), 'trust-computer')
            for reason, code in [('Locked', 'device-locked'), ('Security', 'developer-trust')]:
                info = {'BSErrorCodeDescription': reason}
                nested = NSError('Launch', 3, info)
                self.assertEqual(workspace.error_code(RemoteError(NSError(
                    'Request', 1, {'NSUnderlyingError': nested})), op), code)
                self.assertEqual(workspace.error_code(LaunchDenied({'userInfo': info}), op), code)

    def test_workspace_mode_cannot_run_commands_or_select_other_transports(self):
        for fields in [
            {'op': 'shell'}, {'op': 'apps', 'port': 1234},
            {'op': 'logs', 'udid': 'all'}, {'op': 'terminate', 'pid': True, 'bundleId': BUNDLE},
            {'op': 'files', 'path': 'Documents'}, {'op': 'files', 'path': '/one/../two'},
            {'op': 'files', 'path': '/one//two'}, {'op': 'files', 'path': '/one\\two'},
            {'op': 'files', 'path': '/one\x00two'}, {'op': 'webDom', 'targetId': '\n'},
        ]:
            with self.subTest(fields=fields), self.assertRaisesRegex(ValueError, 'protocol'):
                workspace.validate_request({'udid': SERIAL, **fields})

    def test_private_stdio_emits_single_failure_and_rejects_non_ipa(self):
        script = Path(workspace.__file__).with_name('device.py')
        for request, code in [('{}','protocol'), ('{' + 'x'*65536, 'protocol'),
                              (json.dumps({'op':'install','udid':SERIAL,'path':str(script)}),'install-failed')]:
            child = subprocess.run([sys.executable, str(script), '--workspace'], input=request,
                                   capture_output=True, text=True, timeout=6)
            self.assertNotEqual(child.returncode, 0)
            self.assertEqual(json.loads(child.stdout), {'error': code})

    def test_apps_report_explicit_system_and_file_sharing_metadata(self):
        row = workspace.app_row(BUNDLE, {'CFBundleName': 'Reader', 'ApplicationType': 'User',
                                        'CFBundleVersion': '4', 'UIFileSharingEnabled': True})
        self.assertEqual(row, {'name': 'Reader', 'version': '4', 'bundleId': BUNDLE,
                               'user': True, 'fileSharing': True})
        row = workspace.app_row(BUNDLE, {'ApplicationType': 'System', 'UIFileSharingEnabled': True})
        self.assertFalse(row['user'])
        self.assertFalse(row['fileSharing'])

    def test_pinned_lookup_never_substitutes_or_truncates_a_deployment_version(self):
        for short, build, expected in (
            ('3.2', '112', ('3.2', '112')), (None, '112', ('', '112')),
            ('3' * 513, 112, ('', '')), ('3.2', '1' * 513, ('3.2', '')),
        ):
            row = workspace.app_row(BUNDLE, {'CFBundleShortVersionString': short, 'CFBundleVersion': build},
                                    pinned=True)
            self.assertEqual((row['version'], row['versionCode']), expected)


class ProjectDeploymentTests(unittest.IsolatedAsyncioTestCase):
    """In-memory usbmux, lockdown, Installation Proxy and AFC peers only."""

    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, {'SCRCPY_PLUS_IOS_STAGING_ROOT': str(root)}))
        self.directory = workspace.staging_directory(SERIAL)
        self.ipa = root / 'fixture.ipa'
        with zipfile.ZipFile(self.ipa, 'w') as package:
            package.writestr('Payload/Fixture.app/Info.plist', plistlib.dumps({'CFBundleIdentifier': BUNDLE}))
        self.scans = [[(17, SERIAL)]] * 3
        self.enterContext(patch('usb_services.mux_socket'))
        self.enterContext(patch('usb_services.mux_exchange', side_effect=self.mux))
        self.port = self.enterContext(patch('usb_services.device_port'))
        self.enterContext(patch('usb_services.LockdownSession.enable_tls'))
        self.service = self.enterContext(patch('usb_services.PlistService', return_value=AsyncMock())).return_value
        self.service.request.side_effect = self.reply
        self.service.receive.return_value = {'Status': 'Complete'}
        self.afc = self.enterContext(patch('usb_services.AfcFiles', return_value=AsyncMock())).return_value
        self.afc.synchronized = True
        self.dispatch = Mock()
        self.reported_bundle = BUNDLE

    def mux(self, _, request):
        if request['MessageType'] == 'ReadPairRecord':
            self.assertEqual(request['PairRecordID'], SERIAL)
            return {'PairRecordData': plistlib.dumps({'HostID': 'fixture', 'SystemBUID': 'fixture'})}
        self.assertEqual(request['MessageType'], 'ListDevices')
        return {'DeviceList': [
            {'DeviceID': 3, 'Properties': {'ConnectionType': 'Network', 'SerialNumber': SERIAL}},
            *({'DeviceID': device_id, 'Properties': {'ConnectionType': 'USB', 'SerialNumber': serial}}
              for device_id, serial in self.scans.pop(0)),
        ]}

    def reply(self, request):
        if request.get('Request') == 'StartSession':
            return {'SessionID': 'fixture', 'EnableSessionSSL': True}
        if request.get('Request') == 'StartService':
            self.assertIn(request['Service'], ('com.apple.mobile.installation_proxy', 'com.apple.afc'))
            return {'Port': 1234}
        self.assertEqual(request['Command'], 'Lookup')
        if 'BundleIDs' in request['ClientOptions']:
            self.assertEqual(request['ClientOptions']['BundleIDs'], [BUNDLE])
        return {'LookupResult': {
            BUNDLE: {'ApplicationType': 'User', 'CFBundleIdentifier': self.reported_bundle,
                     'CFBundleShortVersionString': '3.2', 'CFBundleVersion': '112'},
            'com.example.Other': {'CFBundleIdentifier': 'com.example.Other'},
        }}

    async def run_request(self, op='install', *, pinned=True):
        request = {'udid': SERIAL, 'op': op}
        if pinned:
            request['expectedDeviceId'] = 17
            if op == 'apps':
                request['bundleId'] = BUNDLE
        if op == 'install':
            request['path'] = str(self.ipa)
        workspace.validate_request(request)
        rows = []
        await workspace.operate(request, rows.append, on_install_dispatch=self.dispatch)
        return rows

    def test_expected_device_id_is_a_positive_usb_id_for_apps_and_install_only(self):
        for value in (None, False, True, '17', 17.0, 0, -1, 2**32):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, 'protocol'):
                workspace.validate_request({'op': 'apps', 'udid': SERIAL, 'expectedDeviceId': value, 'bundleId': BUNDLE})
        with self.assertRaisesRegex(ValueError, 'protocol'):
            workspace.validate_request({'op': 'apps', 'udid': SERIAL, 'expectedDeviceId': 17})
        with self.assertRaisesRegex(ValueError, 'protocol'):
            workspace.validate_request({'op': 'uninstall', 'bundleId': BUNDLE, 'udid': SERIAL, 'expectedDeviceId': 17})

    async def test_apps_require_one_matching_usb_attachment(self):
        for inventory in ([], [(18, SERIAL)], [(17, SERIAL), (18, SERIAL)],
                          [(17, SERIAL), (17, '98765432')], [(17, SERIAL)] * 2):
            self.scans = [inventory]
            with self.subTest(inventory=inventory), self.assertRaisesRegex(DeviceServiceError, 'disconnected'):
                await self.run_request('apps')
        self.port.assert_not_called()
        self.scans = [[(17, SERIAL)]]
        self.assertEqual([(r['bundleId'], r['version'], r['versionCode']) for r in await self.run_request('apps')],
                         [(BUNDLE, '3.2', '112')])
        self.assertEqual(self.service.request.await_args.args[0]['ClientOptions']['BundleIDs'], [BUNDLE])
        self.assertEqual([call.args[0] for call in self.port.call_args_list], [17, 17])

    async def test_verification_rejects_a_conflicting_bundle_identifier(self):
        self.reported_bundle = 'com.example.Other'
        self.assertEqual(await self.run_request('apps'), [])
        self.assertEqual((await self.run_request('apps', pinned=False))[0]['bundleId'], BUNDLE)

    async def test_install_reconnect_before_proxy_or_afc_never_uploads(self):
        for earlier in (0, 1):
            self.scans = [[(17, SERIAL)]] * earlier + [[(18, SERIAL)]]
            with self.subTest(earlier=earlier), self.assertRaisesRegex(DeviceServiceError, 'disconnected'):
                await self.run_request()
        self.afc.open_upload.assert_not_awaited()
        self.dispatch.assert_not_called()
        self.service.send.assert_not_awaited()

    async def test_missing_trust_stops_before_upload(self):
        self.service.request.side_effect = None
        self.service.request.return_value = {'Error': 'InvalidPairRecord'}
        with self.assertRaisesRegex(DeviceServiceError, 'trust-computer'):
            await self.run_request()
        self.afc.open_upload.assert_not_awaited()
        self.dispatch.assert_not_called()

    async def test_change_after_upload_cleans_up_without_dispatch(self):
        self.scans[-1] = [(18, SERIAL)]
        with self.assertRaisesRegex(DeviceServiceError, 'disconnected'):
            await self.run_request()
        self.dispatch.assert_not_called()
        self.service.send.assert_not_awaited()
        self.afc.remove.assert_awaited_once_with(self.afc.open_upload.await_args.args[0])
        self.assertFalse(list(self.directory.glob('*.pending-install')))

    async def test_signature_rejection_is_redacted_and_definitive_only_for_project_installs(self):
        for pinned, reply, code in (
            (True, {'Error': 'InvalidCodeSignature'}, 'signature-invalid'),
            (True, {'Error': 'ApplicationVerificationFailed',
                    'ErrorDescription': 'A valid provisioning profile for this executable was not found: private'},
             'signature-invalid'),
            (False, {'Error': 'InvalidCodeSignature'}, 'install-failed'),
            (True, {'Error': 'ApplicationVerificationFailed', 'ErrorDescription': 'private'}, 'install-failed'),
        ):
            self.scans = [[(17, SERIAL)]] * 3
            self.service.receive.return_value = reply
            with self.subTest(reply=reply, pinned=pinned), self.assertRaises(DeviceServiceError) as caught:
                await self.run_request(pinned=pinned)
            self.assertEqual(workspace.error_code(caught.exception, 'install'), code)
            self.afc.remove.assert_awaited_with(self.afc.open_upload.await_args.args[0])
            self.assertFalse(list(self.directory.glob('*.pending-install')))
            self.assertFalse(list(self.directory.glob('*.ipa')))
        self.assertEqual(self.dispatch.call_count, 4)
        self.assertEqual(self.service.send.await_count, 4)

    async def test_install_pins_both_services_and_rechecks_before_dispatch(self):
        await self.run_request()
        self.assertEqual(self.scans, [])
        self.assertEqual([call.args[0] for call in self.port.call_args_list], [17] * 4)
        self.dispatch.assert_called_once_with()
        self.service.send.assert_awaited_once()
        self.assertEqual(self.service.send.await_args.args[0]['Command'], 'Install')
        self.afc.remove.assert_awaited_once_with(self.afc.open_upload.await_args.args[0])

    async def test_marker_rename_failure_cannot_replace_a_confirmed_device_response(self):
        rename = Path.rename

        def fail_after_dispatch(path, target):
            if path.suffix == '.pending-install':
                raise PermissionError('fixture marker is locked')
            return rename(path, target)

        with patch.object(Path, 'rename', fail_after_dispatch):
            await self.run_request()
            self.afc.remove.assert_awaited_once_with(self.afc.open_upload.await_args.args[0])
            self.service.receive.return_value = {'Error': 'InvalidCodeSignature'}
            self.scans = [[(17, SERIAL)]] * 3
            with self.assertRaisesRegex(DeviceServiceError, 'signature-invalid'):
                await self.run_request()
            self.afc.remove.assert_awaited_with(self.afc.open_upload.await_args.args[0])
        self.assertFalse(list(self.directory.glob('*.pending-install')))
        self.assertEqual(self.dispatch.call_count, 2)

    async def test_lost_proxy_reply_remains_unknown(self):
        self.service.receive.side_effect = ConnectionResetError()
        with self.assertRaisesRegex(DeviceServiceError, 'install-outcome-unknown'):
            await self.run_request()
        self.dispatch.assert_called_once_with()
        self.afc.remove.assert_not_awaited()
        self.assertEqual(len(list(self.directory.glob('*.pending-install'))), 1)


class PerformanceWorkspaceTests(unittest.IsolatedAsyncioTestCase):
    """Keep the real developer_device context but stop before USB discovery."""

    def setUp(self):
        self.pair = self.enterContext(patch('developer_lockdown.paired_device'))
        self.session = self.pair.return_value.__aenter__.return_value
        self.session.device_id = 17
        self.session.lockdown.request.return_value = {'Request': 'GetValue', 'Value': '16.7'}
        self.session.service = MagicMock()
        self.proxy = self.enterContext(patch('workspace.InstallationProxy', return_value=AsyncMock())).return_value
        self.proxy.lookup.return_value = {BUNDLE: {'ApplicationType': 'User', 'CFBundleIdentifier': BUNDLE}}
        self.trace = self.enterContext(patch('workspace.pid_list', return_value={'42': {'ProcessName': 'Reader'}}))
        self.dvt = self.enterContext(patch(DVT))
        self.info, self.tap = AsyncMock(), AsyncMock()
        channels = {'com.apple.instruments.server.services.deviceinfo': self.info,
                    'com.apple.instruments.server.services.sysmontap': self.tap}
        self.dvt.return_value.__aenter__.return_value.dtx.open_channel.side_effect = channels.__getitem__
        self.process = {'pid': 42, 'name': 'Reader', 'bundleIdentifier': BUNDLE,
                        'startDate': datetime(1970, 1, 1, 0, 0, 1, 123, tzinfo=timezone.utc)}
        self.identity = {'pid': 42, 'bundleId': BUNDLE, 'started': '17:1000123'}
        self.rows = []

    async def read(self, op='performance', **fields):
        request = {'op': op, 'udid': SERIAL, **(self.identity if op == 'performance' else {}), **fields}
        workspace.validate_request(request)
        await workspace.operate(request, self.rows.append)

    async def test_only_sampling_lists_expose_a_verified_lifetime_and_sampling_pins_it(self):
        self.info.invoke.return_value = [self.process, {**self.process, 'pid': 43, 'startDate': None},
                                         {**self.process, 'pid': 44, 'bundleIdentifier': 'other'}]
        await self.read('processes')
        self.assertTrue(all('started' not in row for row in self.rows))
        self.rows.clear()
        await self.read('processes', sampling=True)
        self.pair.assert_called_with(SERIAL)
        self.assertEqual(self.rows, [{'name': 'Reader', **self.identity},
                                     {'name': 'Reader', 'pid': 43, 'bundleId': BUNDLE},
                                     {'name': 'Reader', 'pid': 44}])
        self.rows.clear()
        self.info.invoke.side_effect = [['pid', 'memResidentSize'], [self.process], [self.process]]
        self.tap.sample_once.side_effect = lambda config, decode: decode({'Processes': {'42': [42, 123456]}})
        await self.read()
        self.pair.assert_called_with(SERIAL, expected_device_id=17)
        self.assertEqual(self.proxy.lookup.await_args.args[0]['BundleIDs'], [BUNDLE])
        self.assertEqual(self.rows, [{'rssBytes': 123456}])

    async def test_reattachment_fails_before_any_lookup_or_fallback(self):
        self.pair.return_value.__aenter__.side_effect = DeviceServiceError('disconnected')
        with self.assertRaisesRegex(DeviceServiceError, 'disconnected'):
            await self.read()
        self.pair.assert_called_once_with(SERIAL, expected_device_id=17)
        self.proxy.lookup.assert_not_awaited()
        self.dvt.assert_not_called()
        self.trace.assert_not_awaited()

    async def test_sample_rechecks_exact_user_bundle_before_opening_instruments(self):
        for app in (None, {'ApplicationType': 'System', 'CFBundleIdentifier': BUNDLE},
                    {'ApplicationType': 'User'}, {'ApplicationType': 'User', 'CFBundleIdentifier': 'other'}):
            self.proxy.lookup.return_value = {BUNDLE: app}
            with self.subTest(app=app), self.assertRaisesRegex(ValueError, 'app-unavailable'):
                await self.read()
        self.dvt.assert_not_called()
        self.assertEqual(self.rows, [])

    async def test_unavailable_metric_or_ambiguous_pid_never_starts_sampling(self):
        self.info.invoke.side_effect = [['pid']]
        with self.assertRaisesRegex(ValueError, 'metric-unavailable'):
            await self.read()
        for processes in ([], [self.process, self.process], [{**self.process, 'bundleIdentifier': 'other'}],
                          [{**self.process, 'startDate': None}]):
            self.info.invoke.side_effect = [['pid', 'memResidentSize'], processes]
            with self.subTest(processes=processes), self.assertRaisesRegex(ValueError, 'process-changed'):
                await self.read()
        self.tap.sample_once.assert_not_awaited()
        self.trace.assert_not_awaited()
        self.assertEqual(self.rows, [])

    async def test_pid_reused_during_sample_discards_the_in_flight_reading(self):
        replacement = {**self.process, 'startDate': self.process['startDate'].replace(microsecond=124)}
        self.info.invoke.side_effect = [['pid', 'memResidentSize'], [self.process], [replacement]]
        self.tap.sample_once.return_value = 123456
        with self.assertRaisesRegex(ValueError, 'process-changed'):
            await self.read()
        self.tap.sample_once.assert_awaited_once()
        self.assertEqual(self.rows, [])

    async def test_cancelled_sample_closes_both_contexts_without_late_output(self):
        pending = asyncio.Event()

        async def block(config, decode):
            pending.set()
            await asyncio.Future()

        self.info.invoke.side_effect = [['pid', 'memResidentSize'], [self.process]]
        self.tap.sample_once.side_effect = block
        task = asyncio.create_task(self.read())
        try:
            await asyncio.wait_for(pending.wait(), 3)
        finally:
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        self.dvt.return_value.__aexit__.assert_awaited_once()
        self.pair.return_value.__aexit__.assert_awaited_once()
        self.trace.assert_not_awaited()
        self.assertEqual(self.rows, [])

    async def test_sampling_keeps_the_service_error_even_when_no_fallback_rows_survive(self):
        self.dvt.return_value.__aenter__.side_effect = InvalidServiceError()
        for version, reason in [('16.7', 'developer-services'), ('17.3', 'developer-usb-version')]:
            self.session.lockdown.request.return_value['Value'] = version
            for fallback in ({}, {'42': {'ProcessName': None}}):
                with self.subTest(version=version, fallback=fallback):
                    self.trace.return_value = fallback
                    await self.read('processes')
                    with self.assertRaisesRegex(ValueError, reason):
                        await self.read('processes', sampling=True)
                    self.assertEqual(self.rows, [])

    async def test_only_sampling_preserves_the_developer_reason_on_generic_pid_relay_failure(self):
        self.dvt.return_value.__aenter__.side_effect = InvalidServiceError()
        for version, reason in [('16.7', 'developer-services'), ('17.3', 'developer-usb-version')]:
            self.session.lockdown.request.return_value['Value'] = version
            for error in (DeviceServiceError('device-error'), ValueError('invalid service frame'),
                          plistlib.InvalidFileException()):
                with self.subTest(version=version, error=error):
                    self.trace.side_effect = error
                    with self.assertRaises(type(error)) as plain:
                        await self.read('processes')
                    self.assertIs(plain.exception, error)
                    with self.assertRaises(ValueError) as failure:
                        await self.read('processes', sampling=True)
                    self.assertEqual(workspace.error_code(failure.exception, 'processes'), reason)
                    self.assertEqual(self.rows, [])
        self.tap.sample_once.assert_not_awaited()

    async def test_sampling_keeps_actionable_pid_relay_errors_and_cancellation(self):
        self.dvt.return_value.__aenter__.side_effect = InvalidServiceError()
        for error in (DeviceServiceError('disconnected'), DeviceServiceError('trust-computer'),
                      DeviceServiceError('device-locked'), ConnectionResetError(), TimeoutError(),
                      ValueError('result-limit'), asyncio.CancelledError()):
            with self.subTest(error=error):
                self.trace.side_effect = error
                with self.assertRaises(type(error)) as failure:
                    await self.read('processes', sampling=True)
                self.assertIs(failure.exception, error)
                self.assertEqual(self.rows, [])

    async def test_generic_pid_relay_error_does_not_turn_transport_failures_into_permissions(self):
        self.trace.side_effect = DeviceServiceError('device-error')
        for error in (ConnectionResetError(), TimeoutError()):
            with self.subTest(error=error):
                self.dvt.return_value.__aenter__.side_effect = error
                with self.assertRaises(type(error)):
                    await self.read('processes', sampling=True)
                self.assertEqual(self.rows, [])

    async def test_only_sampling_annotates_pid_fallback_without_granting_ownership(self):
        self.dvt.return_value.__aenter__.side_effect = InvalidServiceError()
        for version, reason in [('16.7', 'developer-services'), ('17.3', 'developer-usb-version')]:
            self.session.lockdown.request.return_value['Value'] = version
            self.rows.clear()
            await self.read('processes', sampling=True)
            self.assertEqual(self.rows, [{'name': 'Reader', 'pid': 42, 'reason': reason}])
        self.tap.sample_once.assert_not_awaited()
        self.proxy.lookup.assert_not_awaited()


class DeviceWorkspaceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.lockdown = AsyncMock()
        self.lockdown.__aenter__.return_value = self.lockdown
        self.lockdown.product_version = '16.7'
        self.connect = self.stack.enter_context(patch(CONNECTION, return_value=self.lockdown))
        self.proxy = AsyncMock()
        self.proxy.lookup.return_value = {BUNDLE: {'ApplicationType': 'User'}}
        self.stack.enter_context(patch('workspace.paired_service'))
        self.proxy_factory = self.stack.enter_context(patch('workspace.InstallationProxy', return_value=self.proxy))
        self.rows = []
        journal = self.stack.enter_context(tempfile.TemporaryDirectory())
        self.stack.enter_context(patch.dict(os.environ, {'SCRCPY_PLUS_IOS_STAGING_ROOT': journal}))

    async def run_op(self, op, **values):
        request = {'op': op, 'udid': SERIAL, **values}
        workspace.validate_request(request)
        await workspace.operate(request, self.rows.append)
        if op in ('launch', 'terminate', 'processes'):
            self.connect.assert_called_with(SERIAL)

    async def test_web_reads_use_selected_usb_without_developer_connection(self):
        with patch.dict(sys.modules, {'pymobiledevice3': None}), patch('web_inspection.inspect_web') as inspect:
            for op, fields in [('webPages', {}), ('webDom', {'targetId': 'PID:42:1'})]:
                await self.run_op(op, **fields)
                inspect.assert_awaited_with(SERIAL, {'op': op, 'udid': SERIAL, **fields}, self.rows.append)
                self.assertEqual(workspace.error_code(EOFError(), op), 'disconnected')
                self.assertEqual(workspace.error_code(ValueError('web-busy'), op), 'web-busy')
                self.assertEqual(workspace.error_code(ValueError('malformed'), op), 'device-error')
        self.connect.assert_not_called()

    async def test_uninstall_rechecks_user_classification_for_exact_bundle(self):
        service = self.stack.enter_context(patch('workspace.paired_service'))
        self.stack.enter_context(patch('workspace.InstallationProxy', return_value=self.proxy))
        for app in [{}, {BUNDLE: {'ApplicationType': 'System'}}, {'other': {'ApplicationType': 'User'}}]:
            self.proxy.lookup.return_value = app
            with self.assertRaisesRegex(ValueError, 'app-unavailable'):
                await self.run_op('uninstall', bundleId=BUNDLE)
        self.proxy.uninstall.assert_not_awaited()
        self.proxy.lookup.return_value = {BUNDLE: {'ApplicationType': 'User'}}
        await self.run_op('uninstall', bundleId=BUNDLE)
        self.assertEqual(self.proxy.lookup.await_args.args[0]['BundleIDs'], [BUNDLE])
        self.proxy.uninstall.assert_awaited_once_with(BUNDLE)
        service.assert_called_with(SERIAL, 'com.apple.mobile.installation_proxy')
        self.connect.assert_not_called()

    async def test_launch_preserves_running_app_and_termination_rechecks_live_pid(self):
        provider = self.stack.enter_context(patch(DVT)).return_value.__aenter__.return_value
        control = provider.dtx.open_channel.return_value
        control.invoke.return_value = 88
        await self.run_op('launch', bundleId=BUNDLE)
        self.lockdown.start_lockdown_service.assert_awaited_once_with('com.apple.mobile.installation_proxy')
        stream = self.lockdown.start_lockdown_service.return_value.__aenter__.return_value
        self.assertIs(self.proxy_factory.call_args.args[0].reader, stream.reader)
        self.assertIs(self.proxy_factory.call_args.args[0].writer, stream.writer)
        self.lockdown.start_lockdown_service.return_value.__aexit__.assert_awaited_once()
        provider.dtx.open_channel.assert_awaited_once_with('com.apple.instruments.server.services.processcontrol')
        control.invoke.assert_awaited_once_with(
            'launchSuspendedProcessWithDevicePath:bundleIdentifier:environment:arguments:options:',
            '', BUNDLE, {}, [], {'KillExisting': False, 'StartSuspendedKey': False})
        control.invoke.reset_mock()
        with self.assertRaisesRegex(ValueError, 'process-changed'):
            await self.run_op('terminate', bundleId=BUNDLE, pid=77)
        control.invoke.assert_awaited_once_with('processIdentifierForBundleIdentifier:', BUNDLE)
        await self.run_op('terminate', bundleId=BUNDLE, pid=88)
        self.assertEqual([call.args for call in control.invoke.await_args_list[1:]], [
            ('processIdentifierForBundleIdentifier:', BUNDLE), ('sendSignal:toPid:', 9, 88)])
        self.proxy.lookup.return_value = {BUNDLE: {'ApplicationType': 'System'}}
        with self.assertRaisesRegex(ValueError, 'app-unavailable'):
            await self.run_op('terminate', bundleId=BUNDLE, pid=88)
        self.assertEqual(control.invoke.await_count, 3)

    def ios26_provider(self):
        self.lockdown.product_version = '26.4.2'
        provider = self.stack.enter_context(patch('workspace.developer_provider'))
        rsd = Mock()
        provider.return_value.__aenter__.return_value = rsd
        rsd.start_remote_service.return_value = AsyncMock()
        return provider, rsd.start_remote_service.return_value

    async def test_ios26_launch_uses_selected_provider_without_replacing_running_app(self):
        provider, connection = self.ios26_provider()
        connection.send_receive_request.return_value = {'CoreDevice.output': {}}
        dvt = self.stack.enter_context(patch(DVT))
        await self.run_op('launch', bundleId=BUNDLE)
        self.assertEqual(self.proxy.lookup.await_args.args[0]['BundleIDs'], [BUNDLE])
        provider.assert_called_once_with(self.lockdown)
        connection.send_receive_request.assert_awaited_once()
        request = connection.send_receive_request.await_args.args[0]['CoreDevice.input']
        self.assertEqual(request['applicationSpecifier'], {'bundleIdentifier': {'_0': BUNDLE}})
        self.assertIs(request['options']['terminateExisting'], False)
        self.assertEqual(request['options']['environmentVariables'], {})
        connection.close.assert_awaited_once()
        provider.return_value.__aexit__.assert_awaited_once()
        dvt.assert_not_called()

        control = dvt.return_value.__aenter__.return_value.dtx.open_channel.return_value
        control.invoke.return_value = 88
        await self.run_op('terminate', bundleId=BUNDLE, pid=88)
        self.assertEqual([call.args for call in control.invoke.await_args_list], [
            ('processIdentifierForBundleIdentifier:', BUNDLE), ('sendSignal:toPid:', 9, 88)])
        connection.send_receive_request.assert_awaited_once()

    async def test_ios26_launch_does_not_retry_or_switch_services_on_failure(self):
        from core_launch import LaunchDenied
        provider, connection = self.ios26_provider()
        dvt = self.stack.enter_context(patch(DVT))
        denial = {'CoreDevice.error': {'code': 10002, 'userInfo': {'BSErrorCodeDescription': 'Security'}}}
        for reply, error, code in [(denial, LaunchDenied, 'developer-trust'), ({}, ValueError, 'launch-failed'),
                                   (TimeoutError(), TimeoutError, 'timeout'),
                                   (ConnectionResetError(), ConnectionResetError, 'disconnected')]:
            with self.subTest(reply=reply):
                connection.send_receive_request.side_effect = [reply]
                with self.assertRaises(error) as failure:
                    await self.run_op('launch', bundleId=BUNDLE)
                self.assertEqual(workspace.error_code(failure.exception, 'launch'), code)
                connection.send_receive_request.assert_awaited_once()
                connection.close.assert_awaited_once()
                provider.return_value.__aexit__.assert_awaited_once()
                dvt.assert_not_called()
                connection.reset_mock()
                provider.reset_mock()

    async def test_process_actions_reject_invalid_replies_without_retrying(self):
        provider = self.stack.enter_context(patch(DVT)).return_value.__aenter__.return_value
        invoke = provider.dtx.open_channel.return_value.invoke
        for value in (None, False, 0, 1, '77', 77.0, 2**31):
            invoke.return_value = value
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, 'launch-failed'):
                await self.run_op('launch', bundleId=BUNDLE)
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, 'process-changed'):
                await self.run_op('terminate', bundleId=BUNDLE, pid=77)
        self.assertEqual(invoke.await_count, 14)

    async def test_local_ipa_removed_after_validation_reports_install_failed(self):
        with tempfile.TemporaryDirectory() as temp:
            ipa = Path(temp) / 'sample.ipa'
            ipa.touch()
            request = {'op': 'install', 'udid': SERIAL, 'path': str(ipa)}
            workspace.validate_request(request)
            ipa.unlink()
            with self.assertRaisesRegex(ValueError, 'install-failed'):
                await workspace.operate(request, self.fail)
        self.assertFalse(list(workspace.staging_directory(SERIAL).glob('*.ipa')))

    async def test_partial_ipa_install_removes_only_its_own_staging_file(self):
        afc = self.stack.enter_context(patch(AFC)).return_value.__aenter__.return_value
        afc.open_upload.return_value = 42
        afc.remove.return_value = True
        self.proxy.install.side_effect = workspace.DeviceServiceError('install-failed')
        with tempfile.TemporaryDirectory() as temp:
            ipa = Path(temp) / 'sample.ipa'
            ipa.write_bytes(b'x' * (1024 * 1024 + 3))
            with self.assertRaisesRegex(workspace.DeviceServiceError, 'install-failed'):
                await self.run_op('install', path=str(ipa))
        remote = afc.open_upload.await_args.args[0]
        self.assertRegex(remote, r'^/PublicStaging/pymobiledevice3/[0-9a-f-]+\.ipa$')
        self.assertEqual([len(call.args[1]) for call in afc.write_upload.await_args_list], [1024 * 1024, 3])
        afc.close_upload.assert_awaited_once_with(42)
        self.proxy.install.assert_awaited_once_with(remote)
        afc.remove.assert_awaited_once_with(remote)
        self.assertFalse(list(workspace.staging_directory(SERIAL).glob('*.ipa')))

    async def test_closing_parent_pipe_cancels_upload_and_releases_staging_file(self):
        afc = self.stack.enter_context(patch(AFC)).return_value.__aenter__.return_value
        afc.open_upload.return_value = 42
        afc.remove.return_value = True
        uploading = asyncio.Event()

        async def write(*args):
            uploading.set()
            await asyncio.Event().wait()

        afc.write_upload.side_effect = write
        with tempfile.TemporaryDirectory() as temp:
            ipa = Path(temp) / 'test.ipa'
            ipa.write_bytes(b'data')
            read_fd, write_fd = os.pipe()
            with os.fdopen(read_fd, 'rb') as control:
                with os.fdopen(write_fd, 'wb'):
                    request = {'op': 'install', 'udid': SERIAL, 'path': str(ipa)}
                    task = asyncio.create_task(workspace.run(request, self.rows.append, control.fileno()))
                    await asyncio.wait_for(uploading.wait(), 3)
                with self.assertRaises(asyncio.CancelledError):
                    await asyncio.wait_for(task, 3)
        afc.close_upload.assert_awaited_once_with(42)
        self.proxy.install.assert_not_awaited()
        afc.remove.assert_awaited_once_with(afc.open_upload.await_args.args[0])
        self.assertFalse(list(workspace.staging_directory(SERIAL).glob('*.ipa')))

    async def test_cancelled_install_after_dispatch_keeps_stage_until_device_confirms_absence(self):
        afc = self.stack.enter_context(patch(AFC)).return_value.__aenter__.return_value
        afc.open_upload.return_value = 42
        afc.synchronized = True
        dispatched = asyncio.Event()

        async def install(_path):
            dispatched.set()
            await asyncio.Future()

        self.proxy.install.side_effect = install
        with tempfile.TemporaryDirectory() as temp:
            ipa = Path(temp) / 'test.ipa'
            ipa.write_bytes(b'data')
            install = asyncio.create_task(self.run_op('install', path=str(ipa)))
            await asyncio.wait_for(dispatched.wait(), 3)
            install.cancel()
            with self.assertRaisesRegex(workspace.DeviceServiceError, 'install-outcome-unknown'):
                await install

        remote = self.proxy.install.await_args.args[0]
        directory = workspace.staging_directory(SERIAL)
        await self.run_op('cleanupStaging')
        afc.remove.assert_not_awaited()
        afc.stat.assert_awaited_once_with(remote)
        self.assertTrue(list(directory.glob('*.pending-install')))

        afc.stat.side_effect = FileNotFoundError()
        await self.run_op('cleanupStaging')
        await self.run_op('cleanupStaging')
        afc.remove.assert_not_awaited()
        self.assertEqual(afc.stat.await_count, 2)
        self.assertFalse(list(directory.glob('*.pending-install')))

    async def test_unplug_recovery_is_scoped_and_lost_deletion_reply_is_retryable(self):
        afc = self.stack.enter_context(patch(AFC)).return_value.__aenter__.return_value
        afc.write_upload.side_effect = ConnectionResetError()
        afc.remove.side_effect = ConnectionResetError()
        with tempfile.TemporaryDirectory() as temp:
            ipa = Path(temp) / 'incoming.ipa'
            ipa.write_bytes(b'partial')
            with self.assertRaises(ConnectionResetError):
                await self.run_op('install', path=str(ipa))
        remote = afc.open_upload.await_args.args[0]
        directory = workspace.staging_directory(SERIAL)
        marker, = directory.glob('*.ipa')
        self.assertEqual(marker.name, Path(remote).name)
        self.proxy.install.assert_not_awaited()
        (directory / 'manually-placed.ipa').touch()
        # Another phone reattaches before this one.
        afc.remove.reset_mock()
        await workspace.operate({'op': 'cleanupStaging', 'udid': '98765432'}, self.rows.append)
        afc.remove.assert_not_awaited()
        # The first recovery deletes the file but loses the AFC success response.
        with self.assertRaises(ConnectionResetError):
            await self.run_op('cleanupStaging')
        self.assertTrue(marker.exists())
        afc.remove.side_effect = FileNotFoundError()
        await self.run_op('cleanupStaging')
        await self.run_op('cleanupStaging')
        self.assertEqual([call.args for call in afc.remove.await_args_list], [(remote,), (remote,)])
        self.assertFalse(marker.exists())
        self.assertTrue((directory / 'manually-placed.ipa').exists())
        self.proxy.install.assert_not_awaited()

    async def test_recovery_does_not_clear_marker_on_ambiguous_afc_response(self):
        afc = self.stack.enter_context(patch(AFC)).return_value.__aenter__.return_value
        directory = workspace.staging_directory(SERIAL)
        with workspace.lock_staging(directory):
            marker = workspace.record_upload(directory)
        afc.remove.side_effect = workspace.DeviceServiceError('file-access')
        with self.assertRaises(workspace.DeviceServiceError):
            await self.run_op('cleanupStaging')
        self.assertTrue(marker.exists())
        afc.remove.side_effect = None
        afc.remove.return_value = True
        await self.run_op('cleanupStaging')
        self.assertFalse(marker.exists())

    async def test_helper_crash_releases_lock_and_retains_durable_marker(self):
        directory = workspace.staging_directory(SERIAL)
        script = ("from workspace import lock_staging, record_upload; from pathlib import Path; import sys, os\n"
                  "with lock_staging(directory := Path(sys.argv[1])):\n record_upload(directory)\n os._exit(71)")
        child = await asyncio.create_subprocess_exec(sys.executable, '-c', script, str(directory),
                                                     cwd=Path(workspace.__file__).parent)
        self.assertEqual(await asyncio.wait_for(child.wait(), 5), 71)
        marker, = directory.glob('*.ipa')
        afc = self.stack.enter_context(patch(AFC)).return_value.__aenter__.return_value
        afc.remove.return_value = True
        await self.run_op('cleanupStaging')
        afc.remove.assert_awaited_once_with('/PublicStaging/pymobiledevice3/' + marker.name)
        self.assertFalse(marker.exists())

    async def test_active_upload_owns_lock_across_processes_until_cleanup(self):
        afc = self.stack.enter_context(patch(AFC)).return_value.__aenter__.return_value
        uploading = asyncio.Event()
        finish = asyncio.Event()
        directory = workspace.staging_directory(SERIAL)

        async def write(*args):
            self.assertEqual(len(list(directory.glob('*.ipa'))), 1)
            uploading.set()
            await finish.wait()

        async def child_lock():
            script = ("from workspace import lock_staging; from pathlib import Path; import sys\n"
                      "try:\n with lock_staging(Path(sys.argv[1])): print('acquired')\n"
                      "except ValueError as error: print(str(error))")
            child = await asyncio.create_subprocess_exec(
                sys.executable, '-c', script, str(directory), cwd=Path(workspace.__file__).parent,
                stdout=asyncio.subprocess.PIPE)
            stdout, _ = await asyncio.wait_for(child.communicate(), 5)
            self.assertEqual(child.returncode, 0)
            return stdout.strip()

        afc.write_upload.side_effect = write
        afc.remove.return_value = True
        with tempfile.TemporaryDirectory() as temp:
            ipa = Path(temp) / 'test.ipa'
            ipa.write_bytes(b'data')
            install = asyncio.create_task(self.run_op('install', path=str(ipa)))
            try:
                await asyncio.wait_for(uploading.wait(), 3)
                self.assertEqual(await child_lock(), b'busy')
                with self.assertRaisesRegex(ValueError, 'busy'):
                    await self.run_op('cleanupStaging')
                afc.remove.assert_not_awaited()
            finally:
                finish.set()
                await install
        self.assertEqual(await child_lock(), b'acquired')
        self.assertFalse(list(directory.glob('*.ipa')))

    async def test_ios_17_before_usb_proxy_explains_launch_and_keeps_readonly_pid_list(self):
        proxy = self.lockdown.start_lockdown_service
        trace = self.stack.enter_context(patch('workspace.pid_list', return_value={'42': {'ProcessName': 'App'}}))
        for version in ('17', '17.0.1', '17.3.1'):
            self.lockdown.product_version = version
            with self.assertRaisesRegex(ValueError, 'developer-usb-version'):
                await self.run_op('launch', bundleId=BUNDLE)
        await self.run_op('processes')
        self.assertEqual(self.rows, [{'name': 'App', 'pid': 42}])
        trace.assert_awaited_once_with(SERIAL)
        self.assertFalse(any('CoreDeviceProxy' in call.args[0] for call in proxy.await_args_list))
        self.lockdown.product_version = '17.4.0'
        proxy.reset_mock()
        proxy.side_effect = [proxy.return_value, InvalidServiceError('missing')]
        with self.assertRaises(InvalidServiceError):
            await self.run_op('launch', bundleId=BUNDLE)
        proxy.assert_awaited_with('com.apple.internal.devicecompute.CoreDeviceProxy')

    async def test_process_rows_join_by_device_bundle_id_never_executable_name(self):
        provider = self.stack.enter_context(patch(DVT)).return_value.__aenter__.return_value
        device = provider.dtx.open_channel.return_value
        device.invoke.return_value = [
            {'pid': 1, 'name': 'Reader', 'bundleIdentifier': BUNDLE},
            {'pid': 42, 'name': 'Reader', 'bundleIdentifier': BUNDLE},
            {'pid': 43, 'name': 'Reader', 'bundleIdentifier': 'system'},
            {'pid': 44, 'name': 'Reader'},
            {'pid': True, 'name': 'Reader', 'bundleIdentifier': BUNDLE},
            {'pid': 2**31, 'name': 'Reader', 'bundleIdentifier': BUNDLE},
            None,
        ]
        await self.run_op('processes')
        provider.dtx.open_channel.assert_awaited_once_with('com.apple.instruments.server.services.deviceinfo')
        device.invoke.assert_awaited_once_with('runningProcesses')
        self.assertEqual([row.get('bundleId') for row in self.rows], [None, BUNDLE, None, None])

    async def test_oversized_process_list_never_reaches_app_lookup(self):
        provider = self.stack.enter_context(patch(DVT)).return_value.__aenter__.return_value
        device = provider.dtx.open_channel.return_value
        device.invoke.return_value = [{}] * (workspace.LIMIT + 1)
        with self.assertRaisesRegex(ValueError, 'result-limit'):
            await self.run_op('processes')
        self.proxy.lookup.assert_not_awaited()
        self.assertEqual(self.rows, [])

    async def test_process_list_without_developer_services_has_no_termination_targets(self):
        factory = self.stack.enter_context(patch(DVT))
        trace = self.stack.enter_context(patch('workspace.pid_list', return_value={'38': {'ProcessName': 'Reader'}}))
        with patch.dict(sys.modules, {'pymobiledevice3': None}):
            for error in (InvalidServiceError(), DeviceFeatureNotSupportedError(), TimeoutError()):
                factory.return_value.__aenter__.side_effect = error
                self.rows.clear()
                await self.run_op('processes')
                self.assertEqual(self.rows, [{'pid': 38, 'name': 'Reader'}])
                trace.assert_awaited_once_with(SERIAL)
                trace.reset_mock()
            for error in (DeviceServiceError('trust-computer'), asyncio.CancelledError()):
                factory.return_value.__aenter__.side_effect = error
                with self.assertRaises(type(error)):
                    await self.run_op('processes')
                trace.assert_not_awaited()

    async def test_process_proxy_eof_falls_back_for_reads_and_never_dispatches_writes(self):
        from usb_services import InstallationProxy
        self.proxy_factory.side_effect = InstallationProxy
        stream = self.lockdown.start_lockdown_service.return_value.__aenter__.return_value
        stream.writer = Mock(spec=asyncio.StreamWriter)
        stream.writer.is_closing.return_value = False
        stream.writer.get_extra_info.side_effect = lambda name, default=None: default
        stream.writer.transport = Mock(spec=asyncio.Transport)
        provider = self.stack.enter_context(patch(DVT)).return_value.__aenter__.return_value
        provider.dtx.open_channel.return_value.invoke.return_value = [
            {'pid': 42, 'name': 'Reader', 'bundleIdentifier': BUNDLE}]
        fallback = self.stack.enter_context(patch('workspace.pid_list', return_value={'42': {'ProcessName': 'Reader'}}))
        control = self.stack.enter_context(patch('workspace.control_app'))
        for prefix in (b'', b'\x00\x00', b'\x00\x00\x00\x10<'):
            for op in ('processes', 'launch', 'terminate'):
                with self.subTest(prefix=prefix, op=op):
                    stream.reader = asyncio.StreamReader()
                    stream.reader.feed_data(prefix)
                    stream.reader.feed_eof()
                    if op == 'processes':
                        self.rows.clear()
                        await self.run_op(op)
                        self.assertEqual(self.rows, [{'pid': 42, 'name': 'Reader'}])
                    else:
                        with self.assertRaises(ConnectionError) as failure:
                            await self.run_op(op, bundleId=BUNDLE, **({'pid': 42} if op == 'terminate' else {}))
                        self.assertEqual(workspace.error_code(failure.exception, op), 'disconnected')
        self.assertEqual(fallback.await_count, 3)
        self.assertEqual(stream.writer.write.call_count, 9)
        control.assert_not_awaited()

    async def test_house_arrest_only_vends_shared_documents_and_omits_links(self):
        connection = self.stack.enter_context(patch('workspace.paired_service')).return_value.__aenter__.return_value
        self.stack.enter_context(patch('workspace.InstallationProxy', return_value=self.proxy))
        service = AsyncMock()
        self.stack.enter_context(patch('workspace.AfcFiles', return_value=service))
        connection.request.return_value = {'Status': 'Complete'}
        for app in [{'ApplicationType': 'System', 'UIFileSharingEnabled': True},
                    {'ApplicationType': 'User', 'UIFileSharingEnabled': False}]:
            self.proxy.lookup.return_value = {BUNDLE: app}
            with self.assertRaisesRegex(ValueError, 'file-access'):
                await self.run_op('files', path='/', bundleId=BUNDLE)
        connection.request.assert_not_awaited()
        self.proxy.lookup.return_value = {BUNDLE: {'ApplicationType': 'User', 'UIFileSharingEnabled': True}}
        service.listdir.return_value = ['doc', 'photo.png', 'link', '../outside', '/etc']
        service.stat.side_effect = lambda p: {
            '/Documents/child': {'st_ifmt': 'S_IFDIR'},
            '/Documents/child/doc': {'st_ifmt': 'S_IFDIR'},
            '/Documents/child/photo.png': {'st_ifmt': 'S_IFREG', 'st_size': 3},
            '/Documents/child/link': {'st_ifmt': 'S_IFLNK'},
        }[p]
        await self.run_op('files', path='/child', bundleId=BUNDLE)
        connection.request.assert_awaited_once_with({'Command': 'VendDocuments', 'Identifier': BUNDLE})
        service.listdir.assert_awaited_once_with('/Documents/child')
        self.assertEqual(self.rows, [{'name':'doc','isDirectory':True},
                                    {'name':'photo.png','isDirectory':False,'size':3}])

    async def test_media_directory_rejects_symlink_in_parent_chain(self):
        afc = AsyncMock()
        self.stack.enter_context(patch('workspace.paired_service'))
        self.stack.enter_context(patch('workspace.AfcFiles', return_value=afc))
        afc.stat.return_value = {'st_ifmt': 'S_IFLNK'}
        with self.assertRaisesRegex(ValueError, 'file-access'):
            await self.run_op('files', path='/bad/nested')
        afc.stat.assert_awaited_once_with('/bad')
        afc.listdir.assert_not_awaited()

    async def test_live_log_stream_maps_device_records_and_bounds_messages(self):
        from datetime import datetime
        from test_trace_record import record
        timestamp = datetime.fromtimestamp(1).replace(microsecond=123000)

        paired = self.stack.enter_context(patch('workspace.paired_service'))
        connection = paired.return_value.__aenter__.return_value
        ack = plistlib.dumps({'Status': 'RequestSuccessful'})
        reader = connection.reader = asyncio.StreamReader()
        reader.feed_data((2).to_bytes(4, 'little') + len(ack).to_bytes(2, 'little') + ack)
        for level in (0, 16, 17):
            body = record(path=b'/bin/demo', message=b'a' * 8192, pid=41, level=level, seconds=1, micros=123000)
            reader.feed_data(b'\x02' + len(body).to_bytes(4, 'little') + body)
        reader.feed_eof()
        with self.assertRaises(asyncio.IncompleteReadError) as failure:
            await self.run_op('logs')
        self.assertEqual(workspace.error_code(failure.exception, 'logs'), 'disconnected')
        self.connect.assert_not_called()
        paired.assert_called_once_with(SERIAL, 'com.apple.os_trace_relay')
        options = connection.send.await_args.args[0]
        self.assertEqual(options, {'Request': 'StartActivity', 'Pid': -1, 'MessageFilter': 65535, 'StreamFlags': 292})
        self.assertEqual([row['level'] for row in self.rows], ['NOTICE', 'ERROR', 'FAULT'])
        self.assertEqual((self.rows[0]['pid'], self.rows[0]['process']), (41, 'demo'))
        self.assertEqual(len(self.rows[0]['message']), 4096)
        self.assertEqual(self.rows[0]['timestamp'], timestamp.isoformat(timespec='milliseconds'))

    async def test_log_record_length_is_checked_before_reading_payload(self):
        service = self.stack.enter_context(patch('workspace.paired_service')).return_value.__aenter__.return_value
        ack = plistlib.dumps({'Status': 'RequestSuccessful'})
        for size in (0, workspace.MAX_SERVICE + 1):
            with self.subTest(size=size):
                reader = service.reader = asyncio.StreamReader()
                reader.feed_data((2).to_bytes(4, 'little') + len(ack).to_bytes(2, 'little') + ack)
                reader.feed_data(b'\x02' + size.to_bytes(4, 'little'))
                reader.feed_eof()
                with self.assertRaisesRegex(ValueError, 'record size'):
                    await self.run_op('logs')

    async def test_locked_device_reports_unlock_for_every_service(self):
        with self.assertRaises(DeviceServiceError) as error:
            lockdown_reply({'Error': 'PasswordProtected'})
        for op in workspace.FIELDS:
            self.assertEqual(workspace.error_code(error.exception, op), 'device-locked')

    async def test_log_ready_requires_successful_start_ack_even_on_a_quiet_device(self):
        paired = self.stack.enter_context(patch('workspace.paired_service'))
        connection = paired.return_value.__aenter__.return_value
        for status in ('Denied', 'RequestSuccessful'):
            ack = plistlib.dumps({'Status': status})
            self.assertLess(len(ack), 65536)
            parts = iter([(2).to_bytes(4, 'little'), len(ack).to_bytes(2, 'little'), ack])
            ready = asyncio.Event()
            waiting = asyncio.Event()

            async def read(count):
                if count == 1:
                    waiting.set()
                    await asyncio.Future()
                return next(parts)

            connection.reader.readexactly.side_effect = read
            task = asyncio.create_task(workspace.operate({'op': 'logs', 'udid': SERIAL}, self.rows.append, ready.set))
            if status == 'Denied':
                with self.assertRaisesRegex(ValueError, 'Device refused'):
                    await task
                self.assertFalse(ready.is_set())
            else:
                await asyncio.wait_for(waiting.wait(), 1)
                self.assertTrue(ready.is_set())
                self.assertEqual(self.rows, [])
                task.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await task


if __name__ == '__main__':
    unittest.main()
