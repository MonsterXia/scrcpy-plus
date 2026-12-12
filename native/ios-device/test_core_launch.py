"""Offline contract for the single CoreDevice write used by the desktop."""
import asyncio
import plistlib
import unittest
from unittest.mock import AsyncMock, Mock, call
from uuid import UUID

from hyperframe.frame import DataFrame, SettingsFrame
from pymobiledevice3.exceptions import DeviceFeatureNotSupportedError

from core_launch import LaunchDenied, app_launcher
from rsd_session import RemoteServiceDiscoveryService
from xpc_values import XpcInt64Type, XpcUInt64Type, decode_frame, encode_frame


def response_stream(stream, message):
    reader = asyncio.StreamReader()
    reader.feed_data(SettingsFrame().serialize())
    if message:
        # Split inside the XPC header, even when the final byte is missing.
        for part in (message[:13], message[13:]):
            reader.feed_data(DataFrame(stream, data=part).serialize())
    reader.feed_eof()
    return reader, Mock(spec=asyncio.StreamWriter)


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
        wire = encode_frame(request, wanting_reply=True)
        decoded = decode_frame(wire).payload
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

    async def test_real_rsd_and_app_streams_check_features_and_never_replay_a_lost_reply(self):
        feature = 'com.apple.coredevice.feature.launchapplication'
        nested = {'NSUnderlyingError': {'userInfo': {'BSErrorCodeDescription': 'Locked'}}}
        denial = encode_frame({'CoreDevice.error': {'code': XpcInt64Type(10002), 'userInfo': nested}})
        for advertised, reply, error, launches in [
            ('com.apple.coredevice.feature.listapps', b'', DeviceFeatureNotSupportedError, 0),
            (feature, denial, LaunchDenied, 1),
            (feature, denial[:-1], ConnectionError, 1),
        ]:
            with self.subTest(error=error):
                discovery = response_stream(1, encode_frame({
                    'Properties': {'OSVersion': '26.4', 'UniqueDeviceID': '00000000'},
                    'Services': {'com.apple.coredevice.appservice': {
                        'Port': XpcUInt64Type(50010), 'Properties': {'UsesRemoteXPC': True, 'Features': [advertised]}}},
                }))
                app = response_stream(3, reply)
                dial = AsyncMock(side_effect=[discovery, app])
                async with RemoteServiceDiscoveryService(('fd00::1', 2222), open_connection=dial) as rsd:
                    with self.assertRaises(error) as failure:
                        async with app_launcher(rsd) as launch:
                            await launch('org.example.reader', kill_existing=True)
                    if error is LaunchDenied:
                        self.assertEqual(failure.exception.code, 10002)
                        self.assertEqual(failure.exception.user_info, nested)
                self.assertEqual(dial.await_args_list, [call('fd00::1', 2222), call('fd00::1', 50010)])
                written = b''.join(chunk.args[0] for chunk in app[1].write.call_args_list)
                self.assertEqual(written.count(feature.encode()), launches)
                for _, writer in (discovery, app):
                    writer.close.assert_called_once()
                    writer.wait_closed.assert_awaited_once()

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
