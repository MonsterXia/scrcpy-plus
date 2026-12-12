"""Offline contract for the single CoreDevice write used by the desktop."""
import asyncio
import plistlib
import unittest
from unittest.mock import AsyncMock, Mock, patch
from uuid import UUID

from pymobiledevice3.remote.xpc_message import (
    XpcInt64Type, XpcUInt64Type, XpcWrapper, create_xpc_wrapper, decode_xpc_object,
)

from core_launch import LaunchDenied, app_launcher


class CoreLaunchTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.rsd = Mock()
        self.connection = AsyncMock()
        self.rsd.start_remote_service.return_value = self.connection
        self.connection.send_receive_request.return_value = {
            'CoreDevice.output': {'processToken': {'processIdentifier': 42}}}

    async def dispatch(self, **options):
        async with app_launcher(self.rsd) as launch:
            await launch('org.example.reader', **options)

    async def test_launch_request_round_trips_through_the_wire_codec(self):
        await self.dispatch()
        self.rsd.start_remote_service.assert_called_once_with('com.apple.coredevice.appservice')
        self.connection.connect.assert_awaited_once_with()
        self.rsd.require_feature.assert_called_once_with(
            'com.apple.coredevice.appservice', 'com.apple.coredevice.feature.launchapplication')
        self.connection.send_receive_request.assert_awaited_once()
        self.connection.close.assert_awaited_once_with()
        self.rsd.close.assert_not_called()

        request = self.connection.send_receive_request.await_args.args[0]
        wire = create_xpc_wrapper(request, wanting_reply=True)
        decoded = decode_xpc_object(XpcWrapper.parse(wire).payload)
        identifiers = [UUID(decoded.pop(key)) for key in
                       ('CoreDevice.deviceIdentifier', 'CoreDevice.invocationIdentifier')]
        self.assertEqual([value.version for value in identifiers], [4, 4])
        self.assertNotEqual(*identifiers)
        self.assertIs(type(decoded['CoreDevice.CoreDeviceDDIProtocolVersion']), XpcInt64Type)
        version = decoded['CoreDevice.coreDeviceVersion']
        self.assertIs(type(version['originalComponentsCount']), XpcInt64Type)
        self.assertEqual(list(map(type, version['components'])), [XpcUInt64Type, XpcUInt64Type])
        self.assertEqual(decoded, {
            'CoreDevice.CoreDeviceDDIProtocolVersion': 2,
            'CoreDevice.coreDeviceVersion': {'components': [629, 3], 'originalComponentsCount': 2,
                                             'stringValue': '629.3'},
            'CoreDevice.featureIdentifier': 'com.apple.coredevice.feature.launchapplication',
            'CoreDevice.action': {},
            'CoreDevice.input': {
                'applicationSpecifier': {'bundleIdentifier': {'_0': 'org.example.reader'}},
                'standardIOIdentifiers': {},
                'options': {
                    'arguments': [], 'environmentVariables': {}, 'user': {'shortName': 'mobile'},
                    'platformSpecificOptions': plistlib.dumps({}), 'startStopped': False,
                    'standardIOUsesPseudoterminals': True, 'terminateExisting': False,
                },
            },
        })

    async def test_restart_preserves_environment_and_uses_a_new_invocation(self):
        environment = {'USE_IP': '127.0.0.1', 'USE_PORT': '8100'}
        self.connection.send_receive_request.return_value = {'CoreDevice.output': {}}
        await self.dispatch()
        await self.dispatch(kill_existing=True, environment=environment)
        first, second = [call.args[0] for call in self.connection.send_receive_request.await_args_list]
        self.assertNotEqual(first['CoreDevice.invocationIdentifier'], second['CoreDevice.invocationIdentifier'])
        options = second['CoreDevice.input']['options']
        self.assertIs(options['terminateExisting'], True)
        self.assertEqual(options['environmentVariables'], environment)
        self.assertEqual(first['CoreDevice.input']['options']['environmentVariables'], {})

    async def test_connect_or_feature_failure_closes_without_writing(self):
        for step in [self.connection.connect, self.rsd.require_feature]:
            with self.subTest(step=step):
                step.side_effect = RuntimeError('unsupported')
                with self.assertRaisesRegex(RuntimeError, 'unsupported'):
                    await self.dispatch()
                self.connection.send_receive_request.assert_not_awaited()
                self.connection.close.assert_awaited_once_with()
                step.side_effect = None
                self.connection.reset_mock()

    async def test_real_rsd_checks_advertised_feature_before_dispatch(self):
        from pymobiledevice3.exceptions import DeviceFeatureNotSupportedError
        from pymobiledevice3.remote.remote_service_discovery import RemoteServiceDiscoveryService
        from pymobiledevice3.remote.remotexpc import RemoteXPCConnection

        rsd = RemoteServiceDiscoveryService(('::1', 0))
        features = ['com.apple.coredevice.feature.listapps']
        rsd.peer_info = {
            'Properties': {'OSVersion': '26.4', 'UniqueDeviceID': '00000000'},
            'Services': {'com.apple.coredevice.appservice': {
                'Port': '50010', 'Properties': {'UsesRemoteXPC': True, 'Features': features}}},
        }
        with (patch.object(RemoteXPCConnection, 'connect') as connect,
              patch.object(RemoteXPCConnection, 'send_receive_request', return_value={'CoreDevice.output': {}}) as send,
              patch.object(RemoteXPCConnection, 'close') as close):
            with self.assertRaises(DeviceFeatureNotSupportedError):
                async with app_launcher(rsd) as launch:
                    await launch('org.example.reader')
            connect.assert_awaited_once()
            send.assert_not_awaited()
            close.assert_awaited_once()

            features.append('com.apple.coredevice.feature.launchapplication')
            async with app_launcher(rsd) as launch:
                await launch('org.example.reader')
            send.assert_awaited_once()
            self.assertEqual(close.await_count, 2)

    async def test_lost_reply_and_cancellation_close_once_without_replay(self):
        for error in [EOFError(), TimeoutError(), ConnectionResetError(), asyncio.CancelledError()]:
            with self.subTest(error=type(error).__name__):
                self.connection.send_receive_request.side_effect = error
                self.connection.close.side_effect = BrokenPipeError()
                with self.assertRaises(type(error)) as failure:
                    await self.dispatch(kill_existing=True)
                self.assertIs(failure.exception, error)
                self.connection.send_receive_request.assert_awaited_once()
                self.connection.close.assert_awaited_once_with()
                self.connection.reset_mock()

    async def test_close_failure_after_acknowledgement_does_not_repeat_launch(self):
        self.connection.close.side_effect = BrokenPipeError()
        with self.assertRaises(BrokenPipeError):
            await self.dispatch()
        self.connection.send_receive_request.assert_awaited_once()
        self.connection.close.assert_awaited_once()

    async def test_malformed_or_missing_output_never_confirms_launch(self):
        for response in [None, [], {}, {'CoreDevice.output': None}, {'CoreDevice.output': False},
                         {'CoreDevice.error': 'bad reply'}, {'CoreDevice.output': 'unexpected'},
                         {'CoreDevice.error': 'bad reply', 'CoreDevice.output': {}}]:
            with self.subTest(response=response):
                self.connection.send_receive_request.return_value = response
                with self.assertRaisesRegex(ValueError, '^launch-failed$'):
                    await self.dispatch()
                self.connection.send_receive_request.assert_awaited_once()
                self.connection.close.assert_awaited_once()
                self.connection.reset_mock()

    async def test_denial_preserves_nested_error_without_echoing_the_reply(self):
        info = {'NSLocalizedDescription': 'private error text',
                'NSUnderlyingError': {'userInfo': {'BSErrorCodeDescription': 'Security'}}}
        self.connection.send_receive_request.return_value = {
            'CoreDevice.error': {'code': XpcInt64Type(10002), 'userInfo': info}}
        with self.assertRaises(LaunchDenied) as denial:
            await self.dispatch()
        self.assertEqual(denial.exception.code, 10002)
        self.assertEqual(denial.exception.user_info, info)
        self.assertNotIn('private error text', str(denial.exception))
        self.connection.close.assert_awaited_once()
        self.connection.send_receive_request.assert_awaited_once()


if __name__ == '__main__':
    unittest.main()
