"""Validate the frozen Python helper, then emit just its dependency notices."""
import ast
from email.parser import BytesParser
from importlib import machinery, metadata
from pathlib import Path, PurePosixPath
import sys
from zipfile import ZipFile

from packaging.utils import canonicalize_name


LOCAL = set("""
core_launch cryptex_service ddi_images ddi_mount ddi_ticket developer_lockdown
dtx_archive dtx_connection dtx_wire image_service instruments rsd_session
trace_record usb_rsd usb_services usb_stream web_inspection workspace xpc_transport xpc_values
""".split())
REQUIRED = {'asn1crypto', 'certifi', 'cryptography', 'h11', 'hyperframe', 'packaging'}
# Check the actual entry points used by the paired services, including the
# lazy CMS, IM4M and TLS imports. Only distribution roots belong in notices.
REQUIRED_SUBMODULES = {
    'asn1crypto.cms', 'asn1crypto.parser', 'certifi.core',
    'cryptography.hazmat.bindings', 'cryptography.hazmat.primitives.serialization',
    'h11._connection', 'h11._events', 'hyperframe.exceptions', 'hyperframe.frame', 'packaging.version',
}
FORBIDDEN = set("""
pymobiledevice3 developer_disk_image ioregistry pyiosbackup pycrashreport
pmd_net_addr pmd_net_proto pmd_pytcp typing_extensions
ipsw_parser pygnuutils opack2 remotezip2 pytun_pmd3 av requests click
typer setuptools _distutils_hack readline sitecustomize
pyimg4 crypto asn1 enum_compat lzss pylzss lzfse apple_compress loguru pycryptodome
""".split())
USB_LIBRARIES = {'darwin': 'libios_usb_stream.dylib', 'win32': 'ios_usb_stream.dll', 'linux': 'libios_usb_stream.so'}


def usb_library_name():
    if sys.platform not in USB_LIBRARIES:
        raise ValueError(f'Unsupported USB stream platform: {sys.platform}')
    return USB_LIBRARIES[sys.platform]


def helper_sources(directory):
    for path in directory.glob('*.py'):
        if path.stem.startswith(('test_', 'check_')) or path.stem in ('notices', 'package_wda', 'validate_ipa'):
            continue
        yield path


def audit_imports(directory):
    # PyInstaller tolerates missing dependencies, including lazy imports in
    # old service branches. Catch those even when the wheels are uninstalled.
    for source in helper_sources(directory):
        for node in ast.walk(ast.parse(source.read_bytes(), filename=str(source))):
            if isinstance(node, ast.ImportFrom):
                names = [node.module or '']
            elif isinstance(node, ast.Import):
                names = [item.name for item in node.names]
            else:
                continue
            for name in names:
                if name.partition('.')[0].lower() in FORBIDDEN:
                    raise ValueError(f'Retired import in {source.name}:{node.lineno}: {name}')


def root_name(member):
    parts = PurePosixPath(member.replace('\\', '/')).parts
    if parts and parts[0] == '__pycache__':
        parts = parts[1:]
    if not parts:
        return ''
    first = parts[0].lower()
    if first.endswith(('.dist-info', '.egg-info')):
        return first.rsplit('.', 1)[0].rsplit('-', 1)[0].replace('-', '_')
    return first.partition('.')[0].replace('-', '_')


def audit_metadata(path, names, found):
    record = path / 'METADATA'
    if not record.is_file() or record.is_symlink():
        raise ValueError(f'Missing or invalid metadata: {path.name}')
    fields = BytesParser().parsebytes(record.read_bytes(), headersonly=True)
    name, version = fields.get('Name'), fields.get('Version')
    folder, _, folder_version = path.stem.rpartition('-')
    if (not all(isinstance(value, str) and value and value.isascii() for value in (name, version))
            or len(fields.get_all('Name')) != 1 or len(fields.get_all('Version')) != 1):
        raise ValueError(f'Invalid metadata: {path.name}')
    name = canonicalize_name(name)
    if (name not in names or name in found or canonicalize_name(folder) != name
            or version != folder_version or version != metadata.version(name)):
        raise ValueError(f'Unexpected or mismatched metadata: {path.name}')
    found.add(name)


def audit_data(internal, names):
    library_name = usb_library_name()
    stream = internal / library_name
    if stream.is_symlink() or not stream.is_file() or not stream.stat().st_size:
        raise ValueError(f'Missing or invalid USB stream library: {library_name}')
    ca = internal / 'certifi' / 'cacert.pem'
    if not ca.is_file() or not ca.stat().st_size:
        raise ValueError('Missing certifi CA data')
    with ZipFile(internal / 'base_library.zip') as library:
        for member in library.namelist():
            if root_name(member) not in sys.stdlib_module_names or root_name(member) in FORBIDDEN:
                raise ValueError(f'Unexpected frozen helper file in base_library.zip: {member}')
    # cryptography uses the cffi extension without its Python build helpers.
    extensions = {'_cffi_backend': 'cffi backend', 'cryptography/hazmat/bindings/_rust': 'cryptography bindings'}
    # PyInstaller freezes the build interpreter. Its loader knows the exact
    # platform and ABI tags, including untagged Windows and stable-ABI wheels.
    suffix = '.pyd' if sys.platform == 'win32' else '.so'
    suffixes = {s for s in machinery.EXTENSION_SUFFIXES if s.endswith(suffix)}
    found = set()
    for entry in internal.rglob('*'):
        relative = entry.relative_to(internal)
        member = relative.as_posix()
        if entry.name.lower() in USB_LIBRARIES.values() and member != library_name:
            raise ValueError(f'Unexpected USB stream library: {member}')
        # rglob visits the package directory even for nested or vendored wheels.
        if root_name(entry.name) in FORBIDDEN:
            raise ValueError(f'Unexpected frozen helper file: {member}')
        if entry.name.lower().endswith('.dist-info'):
            if entry.parent != internal or not entry.is_dir() or entry.is_symlink():
                raise ValueError(f'Unexpected metadata: {member}')
            audit_metadata(entry, names, found)
        if entry == stream or entry.suffix.lower() not in ('.so', '.pyd'):
            continue
        module = entry.name.partition('.')[0]
        if module in sys.stdlib_module_names:
            continue
        key = relative.with_name(module).as_posix()
        if (key not in extensions or entry.name.removeprefix(module) not in suffixes
                or entry.is_symlink() or not entry.is_file() or not entry.stat().st_size):
            raise ValueError(f'Unexpected or invalid native extension: {member}')
        del extensions[key]
    if extensions:
        raise ValueError(f'Missing {", ".join(extensions.values())}')
    # The pinned cryptography hook always copies its distribution metadata.
    if 'cryptography' not in found:
        raise ValueError('Missing cryptography metadata')


def audit(device):
    from PyInstaller.archive.readers import CArchiveReader
    binary = device / ('ios-device.exe' if sys.platform == 'win32' else 'ios-device')
    modules = CArchiveReader(str(binary)).open_embedded_archive('PYZ.pyz').toc
    roots = {name.partition('.')[0] for name in modules}
    missing = (LOCAL | REQUIRED | REQUIRED_SUBMODULES).difference(modules)
    if missing:
        raise ValueError(f'Missing helper imports: {sorted(missing)}')
    local = {path.stem for path in helper_sources(Path(__file__).parent)}
    unknown = roots - sys.stdlib_module_names - local - LOCAL - REQUIRED
    unexpected = {name for name in unknown if not name.startswith('_sysconfigdata_')}
    unexpected.update(name for name in modules if any(part.lower() in FORBIDDEN for part in name.split('.')))
    if unexpected:
        raise ValueError(f'Unreviewed PYZ imports: {sorted(unexpected)}')
    names = {canonicalize_name(name) for name in REQUIRED} | {'cffi'}
    audit_data(device / '_internal', names)
    return names


def license_texts(d):
    texts = []
    has_license = False
    for entry in sorted(d.files or (), key=str):
        name = Path(entry).name.upper()
        if name.startswith(('LICENSE', 'COPYING', 'NOTICE', 'AUTHORS')):
            text = Path(d.locate_file(entry)).read_text(encoding='utf-8')
            if text.strip():
                texts.append(text)
                if name.startswith(('LICENSE', 'COPYING')):
                    has_license = True
    if not has_license:
        raise ValueError(f'Missing distribution license text for {d.name} {d.version}')
    return texts


def write_notices(output, device):
    packages = audit(device)
    # The bootloader and runtime hooks ship, unlike their build-only dependencies.
    packages.update(('pyinstaller', 'pyinstaller-hooks-contrib'))
    out = ['Python device helper dependency notices\n']
    for name in sorted(packages):
        d = metadata.distribution(name)
        out.append(f'\n{d.name} {d.version}\n')
        out.append(d.metadata.get('License-Expression') or d.metadata.get('License', ''))
        out.extend('\n' + text + '\n' for text in license_texts(d))
    out.append('\nPython runtime license\n')
    base = Path(sys.base_prefix)
    for path in (base / 'lib/python3.13/LICENSE.txt', base / 'LICENSE.txt'):
        if path.is_file():
            text = path.read_text(encoding='utf-8')
            if 'PYTHON SOFTWARE FOUNDATION' in text.upper():
                out.append(text)
                break
    else:
        raise ValueError('Missing CPython runtime license')
    output.write_text(''.join(out), encoding='utf-8')


if __name__ == '__main__':
    target = Path(sys.argv[1])
    write_notices(target, Path(sys.argv[2]) if len(sys.argv) > 2 else target.parent / 'device')
