import unittest
from device import validate_request, select_runner, profile_expiry
from datetime import datetime, timezone

class DeviceTests(unittest.TestCase):
    def test_pairing_error_uses_service_reply_instead_of_exception_class_name(self):
        from device import error_code
        from usb_services import DeviceServiceError, lockdown_reply

        class NotPairedError(Exception):
            pass

        with self.assertRaises(DeviceServiceError) as failure:
            lockdown_reply({'Error': 'UserDeniedPairing'})
        self.assertEqual(error_code(failure.exception), 'trust-computer')
        self.assertEqual(error_code(Exception('Pairing failed')), 'trust-computer')
        self.assertEqual(error_code(NotPairedError()), 'device-error')

    def test_coredevice_launch_denial_preserves_underlying_reason(self):
        from device import core_launch_error
        from core_launch import LaunchDenied
        inner = {'domain':'FBSOpenApplicationErrorDomain','code':3,'userInfo':{'BSErrorCodeDescription':'Security'}}
        error = LaunchDenied({'code': 10002, 'userInfo': {
            'NSUnderlyingError': {'userInfo': {'NSUnderlyingError': inner}}}})
        self.assertEqual(core_launch_error(error), 'developer-trust')
        inner['userInfo'] = {'BSErrorCodeDescription':'Locked'}
        self.assertEqual(core_launch_error(error), 'device-locked')
        self.assertEqual(core_launch_error(LaunchDenied({'code': 10002})), 'launch-failed')
        self.assertIsNone(core_launch_error(LaunchDenied({'code': 999})))
    def test_nested_launch_security_denial_is_not_generic_device_error(self):
        from types import SimpleNamespace
        from device import error_code
        error = Exception('Request to launch failed')
        inner = SimpleNamespace(domain='FBSOpenApplicationErrorDomain', code=3,
                                user_info={'BSErrorCodeDescription': 'Security'})
        error.error = SimpleNamespace(user_info={'NSUnderlyingError': inner})
        self.assertEqual(error_code(error), 'developer-trust')
        inner.user_info = {'BSErrorCodeDescription': 'Other'}
        self.assertEqual(error_code(error), 'device-error')
    def test_localized_instruments_rejection_keeps_a_fixed_error_code(self):
        from device import error_code
        from dtx_archive import NSError
        from dtx_connection import RemoteError
        for description, expected in [('The device is locked.', 'device-locked'),
                                      ('Device locked.', 'device-locked'),
                                      ('Device unlocked.', 'device-error'),
                                      ('Developer has not been explicitly trusted.', 'developer-trust'),
                                      ('Unrecognized denial', 'device-error')]:
            inner = NSError('Launch', 3, {'NSLocalizedDescription': description})
            error = RemoteError(NSError('Request', 8, {'NSUnderlyingError': inner}))
            self.assertEqual(error_code(error), expected)
            self.assertNotIn(description, str(error))

    def test_exact_target_and_command(self):
        for r in ({'op':'shell','udid':'01234567'}, {'op':'start','udid':'all'}, {'op':'start','udid':'01234567','bundleId':'com.other.app'}):
            with self.assertRaises(ValueError): validate_request(r)
        validate_request({'op':'inspect','udid':'01234567','bundleId':'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM123456'})
    def test_only_expected_runner_selected(self):
        bid='io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM123456'
        self.assertEqual(select_runner({bid:{}},bid),bid)
        self.assertIsNone(select_runner({'com.other.app':{}},bid))
        self.assertIsNone(select_runner({bid:{}},'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.OTHER12345'))
    def test_expiry_requires_device_and_exact_application(self):
        bid='io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM123456'
        p={'Entitlements':{'application-identifier':'TEAM123456.'+bid},'ProvisionedDevices':['01234567'],'ExpirationDate':datetime(2026,11,24,tzinfo=timezone.utc)}
        self.assertIsNotNone(profile_expiry([p],bid,'01234567'))
        self.assertIsNone(profile_expiry([p],bid,'01234568'))
        p['Entitlements']['application-identifier']='TEAM123456.*'
        self.assertIsNone(profile_expiry([p],bid,'01234567'))
class DeveloperImageTests(unittest.IsolatedAsyncioTestCase):
    async def test_overlapping_replacements_only_launch_once_per_device(self):
        import asyncio
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        import device

        request = dict(op='restart', udid='ABCDEF01', bundleId='runner', runnerId='old', sessionId='session')
        state = dict(request, availability='available', runnerBundleId='runner', ready=True,
                     busy=True, installed=True, developerMode=True)
        started, finish = asyncio.Event(), asyncio.Event()

        async def launch(*args, **kwargs):
            started.set()
            await finish.wait()
            return {'ready': True, 'runnerId': 'new', 'busy': False}

        with (tempfile.TemporaryDirectory() as root, patch('device.runner_lock_root', return_value=Path(root)),
              patch('device.inspect', return_value=state), patch('device.emit'),
              patch('device.has_mounted_personalized_image', return_value=True),
              patch('device.start_runner', side_effect=launch) as start):
            first = asyncio.create_task(device.operate(request))
            async with asyncio.timeout(30):
                await started.wait()
                for op in ('recover', 'restart'):
                    with self.assertRaisesRegex(ValueError, '^busy$'):
                        await device.operate(dict(request, op=op, udid='abcdef01'))
                self.assertEqual(await device.operate(dict(request, op='inspect')), state)
                with self.assertRaisesRegex(ValueError, 'session-changed'):
                    await device.operate(dict(request, udid='ABCDEF02', sessionId='other'))
                self.assertEqual(start.await_count, 1)
                finish.set()
                self.assertEqual((await first)['runnerId'], 'new')
                finish.clear()
                started.clear()
                second = asyncio.create_task(device.operate(request))
                await started.wait()
                second.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await second
                finish.set()
                await device.operate(request)
                self.assertEqual(start.await_count, 3)

    async def test_only_confirmed_mount_skips_full_check(self):
        import device
        from unittest.mock import patch

        request = dict(op='start', udid='01234567', bundleId='runner')
        status = dict(availability='absent', busy=False, ready=False, installed=True, developerMode=True)
        for mounted, error in [(True, None), (False, None), (False, TimeoutError()), (False, EOFError()),
                               (False, ConnectionResetError()), (False, BrokenPipeError())]:
            with (self.subTest(mounted=mounted, error=error), patch('device.emit'),
                  patch('device.inspect', return_value=status),
                  patch('device.has_mounted_personalized_image', return_value=mounted, side_effect=error) as probe,
                  patch('device.start_runner', return_value={'ready': True}) as start):
                result = await device.operate(request)
                self.assertTrue(result['ready'])
                probe.assert_awaited_once_with(request['udid'])
                start.assert_awaited_once_with(request['udid'], 'runner', False, prepare_image=not mounted, expected=None)

    async def test_cancel_or_pairing_failure_during_ddi_probe_stops_startup(self):
        import asyncio
        import device
        from unittest.mock import patch

        state = dict(availability='absent', ready=False, busy=False, installed=True, developerMode=True)
        for error in [asyncio.CancelledError(), device.DeviceServiceError('trust-computer')]:
            with (self.subTest(error=type(error).__name__), patch('device.inspect', return_value=state),
                  patch('device.has_mounted_personalized_image', side_effect=error),
                  patch('usb_rsd.developer_device') as connect, patch('device.start_runner') as start):
                with self.assertRaises(type(error)):
                    await device.operate({'op': 'start', 'udid': '01234567', 'bundleId': 'runner'})
                connect.assert_not_called()
                start.assert_not_called()

    async def test_cold_usb_mount_failure_closes_the_selected_route_without_launch(self):
        import asyncio
        import device
        from contextlib import nullcontext
        from unittest.mock import Mock, patch

        status = dict(availability='absent', busy=False, ready=False, installed=True, developerMode=True)
        for version, failure in [('16.7', RuntimeError('mount failed')), ('17.4', asyncio.CancelledError()),
                                 ('26.4', device.DeviceServiceError('trust-computer'))]:
            with (self.subTest(version=version, failure=failure), patch('device.emit') as emit,
                  patch('device.inspect', return_value=status),
                  patch('device.has_mounted_personalized_image', return_value=False),
                  patch('usb_rsd.developer_device') as connect, patch('usb_rsd._usb_tunnel') as tunnel,
                  patch('ddi_mount.ensure_developer_image', side_effect=failure) as mount,
                  patch('device.wda_status') as probe, patch('dtx_connection.DvtProvider') as dvt):
                lockdown = connect.return_value.__aenter__.return_value
                lockdown.product_version = version
                rsd = Mock(services={'com.apple.instruments.dtservicehub': 123, 'com.apple.coredevice.appservice': 234})
                tunnel.return_value.__aenter__.return_value = Mock(return_value=nullcontext(rsd))
                with self.assertRaises(type(failure)) as caught:
                    await device.operate(dict(op='start', udid='01234567', bundleId='runner'))
                self.assertIs(caught.exception, failure)
                remote = None if version == '16.7' else rsd
                mount.assert_awaited_once_with(lockdown, rsd=remote)
                connect.return_value.__aexit__.assert_awaited_once()
                emit.assert_called_once_with({'event': 'phase', 'phase': 'mounting'})
                if version == '16.7':
                    tunnel.assert_not_called()
                else:
                    tunnel.assert_called_once_with(lockdown)
                    tunnel.return_value.__aexit__.assert_awaited_once()
                probe.assert_not_awaited()
                dvt.assert_not_called()


class StatusProbeTests(unittest.IsolatedAsyncioTestCase):
    async def test_usb_host_failure_cannot_authorize_replacing_the_runner(self):
        from device import wda_status
        from unittest.mock import AsyncMock, patch
        connection = 'usb_services.usb_id'
        for failure in [TimeoutError(), ConnectionResetError()]:
            with self.subTest(failure=failure), patch(connection, new=AsyncMock(side_effect=failure)):
                status = await wda_status('01234567')
                self.assertEqual(status['availability'], 'unknown')
                self.assertFalse(status['unresponsive'])

    async def test_only_a_stalled_connected_port_with_no_response_is_recoverable(self):
        from device import wda_status
        from unittest.mock import AsyncMock, patch
        from unittest.mock import MagicMock
        for reads, recoverable in [([TimeoutError()], True), ([b''], True),
                                   ([b'HTTP/1.1 401 Unauthorized\r\n', TimeoutError()], False),
                                   ([b'HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n'], False)]:
            with self.subTest(reads=reads), patch('usb_services.usb_id', return_value=1), patch('usb_services.device_port') as port:
                reader, writer = AsyncMock(), MagicMock()
                writer.drain = AsyncMock()
                reader.read.side_effect = reads
                port.return_value.__aenter__.return_value = reader, writer
                status = await wda_status('01234567')
                self.assertEqual(status['availability'], 'unknown')
                self.assertEqual(status['unresponsive'], recoverable)


class RunnerLaunchTests(unittest.IsolatedAsyncioTestCase):
    async def test_dvt_background_options_reach_the_live_channel(self):
        from instruments import ProcessChannel
        from unittest.mock import AsyncMock
        channel = AsyncMock()
        channel.invoke.return_value = 42
        environment = {'USE_IP': '127.0.0.1', 'USE_PORT': '8100'}
        await ProcessChannel(channel).launch('runner', kill_existing=True, environment=environment, background=True)
        channel.invoke.assert_awaited_once_with(
            'launchSuspendedProcessWithDevicePath:bundleIdentifier:environment:arguments:options:',
            '', 'runner', environment, [], {'StartSuspendedKey': False, 'KillExisting': True, 'ActivateSuspended': True})

    async def run_launch(self, statuses, version='27.0', recovering=False, prepare_image=False, expected=None,
                         core_reply=None):
        import device
        from unittest.mock import AsyncMock, Mock, patch
        process = AsyncMock()
        connection = AsyncMock()
        connection.send_receive_request.return_value = {'CoreDevice.output': {}} if core_reply is None else core_reply
        rsd = Mock(product_version=version)
        rsd.start_remote_service.return_value = connection
        tunnel = AsyncMock()
        tunnel.__aenter__.return_value = rsd
        with (patch('usb_rsd.runner_rsd', return_value=tunnel) as connect,
              patch('dtx_connection.DvtProvider', return_value=AsyncMock()) as dvt,
              patch('device.ProcessChannel.open', return_value=process),
              patch('device.wda_status', new=AsyncMock(side_effect=statuses)),
              patch('device.asyncio.sleep', new=AsyncMock())):
            try:
                result = await device.start_runner('01234567', 'runner', recovering,
                                                   prepare_image=prepare_image, expected=expected)
            except Exception as error:
                result = error
        connect.assert_called_once_with('01234567', prepare_image=prepare_image)
        tunnel.__aenter__.assert_awaited_once()
        tunnel.__aexit__.assert_awaited_once()
        if version.split('.')[0] != '26' and process.launch.await_count:
            dvt.assert_called_once_with(rsd)
            self.assertIs(dvt.call_args.args[0], rsd)
        if version.split('.')[0] == '26':
            dvt.assert_not_called()
            return result, connection
        rsd.start_remote_service.assert_not_called()
        return result, process

    def assert_core_launch(self, connection, replace):
        connection.send_receive_request.assert_awaited_once()
        request = connection.send_receive_request.await_args.args[0]['CoreDevice.input']
        self.assertEqual(request['applicationSpecifier'], {'bundleIdentifier': {'_0': 'runner'}})
        self.assertIs(request['options']['terminateExisting'], replace)
        self.assertEqual(request['options']['environmentVariables'], {'USE_IP': '127.0.0.1', 'USE_PORT': '8100'})
        connection.close.assert_awaited_once()

    async def test_changed_session_after_image_preparation_blocks_replacement(self):
        occupied = dict(ready=True, busy=True, runnerBundleId='runner', runnerId='old', sessionId='other')
        for version in ('26.4', '27.2.1'):
            result, process = await self.run_launch([occupied], version, prepare_image=True, expected=('old', 'session'))
            self.assertIsInstance(result, ValueError)
            self.assertEqual(str(result), 'session-changed')
            process.launch.assert_not_awaited()
            process.send_receive_request.assert_not_awaited()

    async def test_ios26_waits_for_phone_auth_without_replacing_the_process(self):
        absent={'availability':'absent','ready':False,'busy':False}
        result, connection = await self.run_launch([absent]*45+[{'ready':True,'runnerBundleId':'runner'}], '26.4.2')
        self.assertTrue(result['ready'])
        self.assert_core_launch(connection, False)

    async def test_ios26_denial_maps_nested_failure_and_never_retries(self):
        from device import error_code
        absent = dict(availability='absent', ready=False, busy=False)
        for code, detail, expected in [
                (10002, {'BSErrorCodeDescription': 'Security'}, 'developer-trust'),
                (10002, {'NSLocalizedFailureReason': 'Profile has not been explicitly trusted'}, 'developer-trust'),
                (10002, {'BSErrorCodeDescription': 'Locked'}, 'device-locked'),
                (10002, {'NSLocalizedFailureReason': 'The device is locked.'}, 'device-locked'),
                (10002, {'NSLocalizedDescription': 'The device is locked.'}, 'device-locked'),
                (999, {'NSLocalizedDescription': 'The device is locked.'}, 'device-locked'),
                (999, {'NSLocalizedDescription': 'Developer has not been explicitly trusted.'}, 'developer-trust'),
                (10002, {}, 'launch-failed'), (999, {}, 'device-error')]:
            info = {'NSLocalizedDescription': 'Launch denied', 'NSUnderlyingError': {'userInfo': detail}}
            reply = {'CoreDevice.error': {'code': code, 'userInfo': info}}
            with self.subTest(code=code, detail=detail):
                error, connection = await self.run_launch([absent], '26.4', core_reply=reply)
                self.assertIsInstance(error, Exception)
                self.assertEqual(error_code(error), expected)
                self.assert_core_launch(connection, False)

    async def test_background_launch_preserves_existing_process_and_exact_bundle(self):
        result,process=await self.run_launch([{'availability':'absent','ready':False,'busy':False},{'availability':'available','ready':True,'busy':False,'runnerBundleId':'runner'}])
        self.assertNotIsInstance(result,Exception)
        process.launch.assert_awaited_once_with('runner',kill_existing=False,environment={'USE_IP':'127.0.0.1','USE_PORT':'8100'},background=True)
        self.assertTrue(result['ready'])

    async def test_unknown_or_busy_status_never_launches(self):
        for status in [{'availability':'unknown','ready':False,'busy':False},{'availability':'available','ready':True,'busy':True,'runnerBundleId':'runner'}]:
            result,process=await self.run_launch([status])
            self.assertIsInstance(result,ValueError)
            process.launch.assert_not_awaited()

    async def test_recovery_replaces_only_after_repeated_transport_failures(self):
        stalled = {'availability':'unknown','ready':False,'busy':False,'unresponsive':True}
        ready = {'availability':'available','ready':True,'busy':False,'runnerBundleId':'runner'}
        result, connection = await self.run_launch([stalled]*3+[ready], '26.4', recovering=True)
        self.assertTrue(result['ready'])
        self.assert_core_launch(connection, True)

    async def test_recovery_abandons_replacement_if_status_changes(self):
        stalled = {'availability':'unknown','ready':False,'busy':False,'unresponsive':True}
        ready = {'availability':'available','ready':True,'busy':False,'runnerBundleId':'runner'}
        for final in [ready, {**ready,'busy':True}, {**ready,'runnerBundleId':'foreign'},
                      {**stalled,'unresponsive':False}]:
            result, process = await self.run_launch([stalled, final], recovering=True)
            process.launch.assert_not_awaited()
            if final == ready: self.assertTrue(result['ready'])
            else: self.assertIsInstance(result,ValueError)

    async def test_confirmed_restart_checks_identity_again_before_launch_and_waits_for_replacement(self):
        old = dict(ready=True, busy=True, runnerBundleId='runner', runnerId='old-runner', sessionId='session-1')
        expected = ('old-runner', 'session-1')
        new = dict(old, busy=False, runnerId='new-runner', sessionId=None)
        for version in ['26.4', '27.0']:
            result, process = await self.run_launch([old, old, old, new], version, expected=expected)
            self.assertEqual(result, {**new, 'restarted':True})
            if version == '26.4':
                self.assert_core_launch(process, True)
            else:
                self.assertTrue(process.launch.await_args.kwargs['kill_existing'])
            for change in [dict(old, sessionId='session-2'), dict(old, runnerId='another-runner'),
                           dict(old, runnerBundleId='other'), dict(old, ready=False), new]:
                result, process = await self.run_launch([old, change], version, expected=expected)
                if version == '26.4':
                    process.connect.assert_awaited_once()
                    process.send_receive_request.assert_not_awaited()
                    process.close.assert_awaited_once()
                else:
                    process.launch.assert_not_awaited()
                if change == new: self.assertEqual(result, new)
                else: self.assertIsInstance(result, ValueError)

    async def test_wrong_bundle_after_launch_is_not_ready(self):
        result,_=await self.run_launch([{'availability':'absent','ready':False,'busy':False},{'availability':'available','ready':True,'busy':False,'runnerBundleId':'foreign'}])
        self.assertIsInstance(result,ValueError)
        self.assertEqual(str(result),'runner-mismatch')

    async def test_foreign_session_acquired_during_launch_is_busy(self):
        absent = {'availability':'absent','ready':False,'busy':False}
        occupied = {'availability':'available','ready':True,'busy':True,'runnerBundleId':'runner'}
        result, _ = await self.run_launch([absent, occupied])
        self.assertIsInstance(result, ValueError)
        self.assertEqual(str(result), 'busy')

if __name__=='__main__': unittest.main()
