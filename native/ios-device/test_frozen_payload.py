# SPDX-License-Identifier: MIT
"""Exercise the production spec without launching PyInstaller or a device."""
import runpy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


ROUTES = ('developer_lockdown', 'usb_rsd', 'rsd_session', 'xpc_transport', 'xpc_values', 'core_launch',
          'pymobiledevice3.lockdown', 'pymobiledevice3.remote.remote_service_discovery',
          'pymobiledevice3.remote.remotexpc', 'pymobiledevice3.remote.xpc_message')


class FrozenPayloadTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.dist = Path(directory.name)
        self.internal = self.dist / 'ios-device' / '_internal'
        self.internal.mkdir(parents=True)
        self.analysis = Mock()
        self.analysis.return_value.pure = []
        self.metadata = [('pymobiledevice3-11.dist-info/METADATA', 'source', 'DATA'),
                         ('pygnuutils-0.1.1.dist-info/METADATA', 'source', 'DATA')]
        self.analysis.return_value.datas = self.metadata
        self.collect = Mock()

    def run_spec(self, modules=(), *, omit=None):
        # Stub the input hooks and inject residual modules into the archive.
        with patch('builtins.print'), \
             patch('PyInstaller.archive.readers.CArchiveReader') as reader, \
             patch('PyInstaller.utils.hooks.collect_all') as collect, \
             patch('PyInstaller.utils.hooks.copy_metadata') as copy_metadata:
            collect.side_effect = lambda *args, **kwargs: ([], [], [])
            copy_metadata.side_effect = lambda name, recursive=False: [
                (item, item + '-0.1.1.dist-info') for item in (
                    ['pymobiledevice3', 'pyiosbackup', 'pycrashreport', 'pygnuutils', 'typer',
                     'ipsw_parser', 'remotezip2', 'opack2', 'pytun_pmd3'] if recursive else [name])]
            reader.return_value.open_embedded_archive.return_value.toc = dict.fromkeys(
                name for name in (*ROUTES, *modules) if name != omit)
            runpy.run_path(str(Path(__file__).with_name('ios-device.spec')), init_globals={
                'Analysis': self.analysis, 'PYZ': Mock(), 'EXE': Mock(), 'COLLECT': self.collect,
                'DISTPATH': str(self.dist),
            })
            return collect.call_args_list[0].kwargs

    def test_filters_cli_and_unused_services_but_keeps_desktop_services(self):
        keep = ['pymobiledevice3.remote.remotexpc', 'pymobiledevice3.remote.xpc_message', 'pymobiledevice3.lockdown',
                'pymobiledevice3.restore.img4', 'pymobiledevice3.restore.tss',
                'pymobiledevice3.remote.remote_service_discovery',
                'pymobiledevice3.service_connection',
                'pymobiledevice3.services.mobile_image_mounter']
        hooks = self.run_spec([*keep, 'pycrashreporting'])
        self.assertTrue({'cli', '__main__.py', 'services/crash_reports.py', 'services/mobilebackup2.py',
                         'services/installation_proxy.py', 'services/afc.py'}.issubset(hooks['exclude_datas']))
        options = self.analysis.call_args.kwargs
        self.assertEqual([entry[0] for entry in options['datas']], ['pymobiledevice3', 'pygnuutils', 'typer'])
        self.assertEqual(self.collect.call_args.args[2], self.metadata[:1])
        self.assertEqual('av' in options['excludes'], sys.platform == 'win32')
        for name in ['pycrashreport', 'pyiosbackup', 'ipsw_parser', 'remotezip2', 'opack2', 'pytun_pmd3']:
            self.assertIn(name, options['excludes'])
        for name in ['pymobiledevice3.__main__', 'pymobiledevice3.cli', 'pymobiledevice3.cli.crash',
                     'pymobiledevice3.restore.restore', 'pymobiledevice3.services.os_trace',
                     'pymobiledevice3.services.webinspector', 'pymobiledevice3.services.web_protocol.driver',
                     'pymobiledevice3.services.dvt.instruments.process_control',
                     'pymobiledevice3.services.dvt.instruments.device_info',
                     'pymobiledevice3.cli.developer.core_device', 'pymobiledevice3.cli.backup',
                     'pymobiledevice3.services.mobilebackup2', 'pymobiledevice3.services.crash_reports',
                     'pymobiledevice3.services.afc', 'pymobiledevice3.services.house_arrest',
                     'pymobiledevice3.services.installation_proxy', 'pymobiledevice3.services.dvt.testmanaged.xcuitest']:
            self.assertFalse(hooks['filter_submodules'](name), name)
        for name in keep:
            self.assertTrue(hooks['filter_submodules'](name), name)
            self.assertFalse(any(name == root or name.startswith(root + '.') for root in options['excludes']))

    def test_unused_tool_entries_leave_the_collection_and_analysis_together(self):
        paths = ['resources', 'services/mobile_activation.py', 'services/webdav.py',
                 'services/pcapd.py', 'services/bt_packet_logger.py']
        keep = ['pymobiledevice3.services.webdav_mount', 'pymobiledevice3.services.cryptexd',
                'pymobiledevice3.services.lockdown_service', 'pymobiledevice3.osu.posix_util']
        hooks = self.run_spec([*keep, 'ioregistry.ioentry'])
        excluded = self.analysis.call_args.kwargs['excludes']
        for path in paths:
            name = 'pymobiledevice3.' + path.removesuffix('.py').replace('/', '.')
            self.assertIn(path, hooks['exclude_datas'])
            self.assertFalse(hooks['filter_submodules'](name))
            self.assertIn(name, excluded)
        self.assertFalse(hooks['filter_submodules']('pymobiledevice3.resources.dsc_uuid_map'))
        for name in keep:
            self.assertTrue(hooks['filter_submodules'](name), name)
        # Transitive imports follow Analysis. Do not ban them globally.
        for name in ['ioregistry', 'typer', 'pydantic', 'uvicorn', 'asgi_webdav', 'pcapng']:
            self.assertNotIn(name, excluded)

    def test_retains_pygnuutils_when_imported_and_requires_its_metadata(self):
        services = ['pymobiledevice3.services.installation_proxy', 'pymobiledevice3.services.afc', 'pygnuutils']
        self.analysis.return_value.pure = [(name, 'source', 'PYMODULE') for name in services]
        with self.assertRaisesRegex(ValueError, 'Missing pygnuutils'):
            self.run_spec(services)
        metadata = self.internal / self.metadata[1][0]
        metadata.parent.mkdir()
        metadata.touch()
        self.run_spec(services)
        self.assertEqual(self.collect.call_args.args[2], self.metadata)
        self.assertTrue(set(services).isdisjoint(self.analysis.call_args.kwargs['excludes']))

    def test_frozen_routes_require_both_normal_and_legacy_backends(self):
        for name in ROUTES:
            with self.subTest(module=name), self.assertRaisesRegex(ValueError, 'Missing USB developer module'):
                self.run_spec(omit=name)

    def test_developer_entry_points_import_without_firmware_restore_or_legacy_services(self):
        self.run_spec()
        blocked = [*self.analysis.call_args.kwargs['excludes'], 'pygnuutils',
                   'typer', 'pydantic', 'pydantic_core', 'asgi_webdav', 'uvicorn', 'pcapng']
        probe = """
import sys
sys.modules.update(dict.fromkeys(sys.argv[1:]))
legacy = ['pymobiledevice3.lockdown', 'pymobiledevice3.remote.remote_service_discovery',
          'pymobiledevice3.remote.remotexpc', 'pymobiledevice3.remote.xpc_message']
sys.modules.update(dict.fromkeys(legacy))
import device, workspace, web_inspection
from developer_lockdown import developer_device
from rsd_session import RemoteServiceDiscoveryService
from core_launch import app_launcher
from usb_rsd import runner_rsd, usb_rsd
from dtx_connection import DvtProvider
for name in legacy:
    del sys.modules[name]
from pymobiledevice3.lockdown import create_using_usbmux
from pymobiledevice3.remote.remote_service_discovery import RemoteServiceDiscoveryService as MountDiscovery
from pymobiledevice3.services.mobile_image_mounter import auto_mount
from pymobiledevice3.services.cryptexd import CryptexdService, fetch_cryptex_ddi
from pymobiledevice3.service_connection import create_ssl_context
"""
        result = subprocess.run([sys.executable, '-c', probe, *blocked], cwd=Path(__file__).parent,
                                timeout=30, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_rejects_pyz_residue(self):
        for module in ['pymobiledevice3.remote.core_device.app_service', 'pymobiledevice3.dtx',
                       'pymobiledevice3.services.dvt.instruments.dvt_provider', 'opack2', 'pytun_pmd3.wintun', 'pymobiledevice3.remote.tunnel_service',
                       'pymobiledevice3.remote.userspace_tunnel', 'pyiosbackup', 'pycrashreport.crash_report', 'pygnuutils.cli.ls',
                       'ipsw_parser.ipsw', 'remotezip2', 'pymobiledevice3.services.webinspector',
                       'pymobiledevice3.resources.firmware_notifications', 'pymobiledevice3.services.mobile_activation',
                       'pymobiledevice3.services.webdav', 'pymobiledevice3.services.pcapd',
                       'pymobiledevice3.services.bt_packet_logger',
                       'pymobiledevice3.cli.developer.core_device', 'pymobiledevice3.services.afc',
                       'pymobiledevice3.services.crash_reports', 'pymobiledevice3.services.mobilebackup2']:
            with self.subTest(module=module), self.assertRaises(ValueError):
                self.run_spec([module])

    def test_rejects_loose_sources_bytecode_and_metadata(self):
        for entry in ['pymobiledevice3/remote/core_device/app_service.py', 'pymobiledevice3/dtx',
                      'pymobiledevice3/services/dvt/instruments/__pycache__/dvt_provider.cpython-313.pyc',
                      'opack2-0.2.0.dist-info', 'pytun_pmd3-3.0.3.dist-info', 'pytun_pmd3/wintun',
                      'pymobiledevice3/remote/tunnel_service.py', 'pyiosbackup-0.2.4.dist-info', 'pycrashreport-2.0.0.dist-info',
                      'ipsw_parser-1.9.1.dist-info', 'remotezip2.py', 'pymobiledevice3/services/os_trace.py',
                      'pygnuutils-0.1.1.dist-info', 'pymobiledevice3/services/installation_proxy.py',
                      'pymobiledevice3/services/webdav.py', 'pymobiledevice3/services/bt_packet_logger.py',
                      'pymobiledevice3/services/pcapd.py', 'pymobiledevice3/services/mobile_activation.py',
                      'pymobiledevice3/resources/serve_web/viewer.js',
                      'pymobiledevice3/resources/__pycache__/dsc_uuid_map.cpython-313.pyc',
                      'pycrashreport', 'pymobiledevice3/cli', 'pymobiledevice3/services/crash_reports.py',
                      'pymobiledevice3/services/__pycache__/mobilebackup2.cpython-313.pyc']:
            with self.subTest(entry=entry):
                path = self.internal / entry
                path.parent.mkdir(parents=True, exist_ok=True)
                path.touch()
                try:
                    with self.assertRaises(ValueError):
                        self.run_spec()
                finally:
                    path.unlink()
                    # An excluded directory alone would mask the next case.
                    for parent in path.parents:
                        if parent == self.internal:
                            break
                        parent.rmdir()


if __name__ == '__main__':
    unittest.main()
