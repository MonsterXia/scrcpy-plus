"""Launch one installed app through an existing iOS 26 RSD provider."""
import plistlib
from contextlib import asynccontextmanager, suppress
from uuid import uuid4

from pymobiledevice3.remote.xpc_message import XpcInt64Type, XpcUInt64Type

SERVICE = 'com.apple.coredevice.appservice'
FEATURE = 'com.apple.coredevice.feature.launchapplication'


class LaunchDenied(Exception):
    """Keep structured failure details for the Runner's error mapping only."""

    def __init__(self, error):
        super().__init__('CoreDevice launch denied')
        self.code = error.get('code')
        self.user_info = error.get('userInfo')


def _request(bundle, kill_existing, environment):
    options = {
        'arguments': [],
        'environmentVariables': environment or {},
        'platformSpecificOptions': plistlib.dumps({}),
        'standardIOUsesPseudoterminals': True,
        'startStopped': False,
        'terminateExisting': kill_existing,
        'user': {'shortName': 'mobile'},
    }
    # The wire format distinguishes unsigned version components from signed counts.
    return {
        'CoreDevice.CoreDeviceDDIProtocolVersion': XpcInt64Type(2),
        'CoreDevice.coreDeviceVersion': {
            'components': [XpcUInt64Type(629), XpcUInt64Type(3)],
            'originalComponentsCount': XpcInt64Type(2),
            'stringValue': '629.3',
        },
        'CoreDevice.deviceIdentifier': str(uuid4()),
        'CoreDevice.invocationIdentifier': str(uuid4()),
        'CoreDevice.featureIdentifier': FEATURE,
        'CoreDevice.action': {},
        'CoreDevice.input': {
            'applicationSpecifier': {'bundleIdentifier': {'_0': bundle}},
            'options': options,
            'standardIOIdentifiers': {},
        },
    }


@asynccontextmanager
async def app_launcher(rsd):
    """Open the service before the caller's final session check. Only own this connection."""
    connection = rsd.start_remote_service(SERVICE)

    async def launch(bundle, *, kill_existing=False, environment=None):
        # A lost response can still mean the app was launched. Never replay this write.
        reply = await connection.send_receive_request(_request(bundle, kill_existing, environment))
        if not isinstance(reply, dict):
            raise ValueError('launch-failed')
        error = reply.get('CoreDevice.error')
        if isinstance(error, dict):
            raise LaunchDenied(error)
        if error is not None or not isinstance(reply.get('CoreDevice.output'), (dict, list)):
            raise ValueError('launch-failed')

    try:
        await connection.connect()
        rsd.require_feature(SERVICE, FEATURE)
        yield launch
    except BaseException:
        # A second transport failure on close must not mask cancellation or the original error.
        with suppress(Exception):
            await connection.close()
        raise
    else:
        await connection.close()
