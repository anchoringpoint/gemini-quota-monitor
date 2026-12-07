"""Update existing, unpacked Gemini Quota Monitor installations."""

import argparse
from contextlib import contextmanager
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path, PurePosixPath
import re
from shutil import copyfile
import sys
from tempfile import TemporaryDirectory, gettempdir
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from zipfile import BadZipFile, ZipFile


MARKER = 'local-update.json'
NAME = 'Gemini 用量限额悬浮监控'
REPO = 'anchoringpoint/gemini-quota-monitor'
SITE = 'https://gemini.google.com/*'
ARCHIVE_LIMIT = 16 * 1024 * 1024
RESERVED = re.compile(r'CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]', re.I)
HOST = 'com.anchoringpoint.gemini_quota_monitor'
EXTENSION_ID = re.compile(r'[a-p]{32}')


def version(value):
    if not isinstance(value, str) or not re.fullmatch(r'(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){0,3}', value):
        raise ValueError('Invalid manifest version')
    parts = tuple(map(int, (value.split('.') + ['0'] * 4)[:4]))
    if not any(parts) or max(parts) > 65535:
        raise ValueError('Invalid manifest version')
    return parts


def browser_roots():
    home = Path.home()
    if sys.platform == 'win32':
        local = Path(os.environ.get('LOCALAPPDATA') or home / 'AppData' / 'Local')
        return [local / 'Microsoft' / 'Edge' / 'User Data', local / 'Google' / 'Chrome' / 'User Data']
    if sys.platform == 'darwin':
        support = home / 'Library' / 'Application Support'
        return [support / 'Microsoft Edge', support / 'Google' / 'Chrome']
    config = Path(os.environ.get('XDG_CONFIG_HOME') or home / '.config')
    if not config.is_absolute():
        config = home / '.config'
    return [config / 'microsoft-edge', config / 'google-chrome', config / 'chromium']


def read_json(path):
    with path.open(encoding='utf-8-sig') as stream:
        return json.load(stream)


def is_project_manifest(manifest):
    if not isinstance(manifest, dict) or manifest.get('name') != NAME or manifest.get('manifest_version') != 3:
        return False
    scripts = manifest.get('content_scripts')
    return isinstance(scripts, list) and any(
        isinstance(script, dict) and 'content.js' in (script.get('js') or []) and SITE in (script.get('matches') or [])
        for script in scripts
    )


def is_install_directory(target, roots):
    for root in roots:
        if not target.is_relative_to(root):
            continue
        parts = target.relative_to(root).parts
        # Browser ZIP installs are stored under <profile>/UnpackedExtensions/<extension>.
        if len(parts) < 3 or parts[1].casefold() != 'unpackedextensions':
            return False
    return True


def find_installations(roots, ids=None, extension_id=None):
    found = {}
    roots = [root.resolve() for root in roots]
    for root in roots:
        for profile in (root / 'Default', *sorted(root.glob('Profile *'))):
            entries = {}
            for filename in ('Preferences', 'Secure Preferences'):
                try:
                    settings = read_json(profile / filename).get('extensions', {}).get('settings', {})
                    if isinstance(settings, dict):
                        entries.update(settings)
                except (OSError, ValueError, AttributeError):
                    continue
            for entry_id, info in entries.items():
                if extension_id is not None and entry_id != extension_id:
                    continue
                if not isinstance(info, dict) or info.get('location') != 4 or not isinstance(info.get('path'), str):
                    continue
                registered = info.get('manifest')
                if isinstance(registered, dict) and registered.get('name') not in (None, NAME):
                    continue
                target = Path(info['path'])
                if not target.is_absolute():
                    continue
                try:
                    target = target.resolve(strict=True)
                    if not is_install_directory(target, roots):
                        continue
                    manifest = read_json(target / 'manifest.json')
                    if is_project_manifest(manifest):
                        version(manifest['version'])
                        found[target] = manifest['version']
                        if ids is not None and EXTENSION_ID.fullmatch(entry_id):
                            ids.add(entry_id)
                except (OSError, ValueError, KeyError, RuntimeError, TypeError):
                    continue
    return found


def download(url, allowed_hosts, limit):
    request = Request(url, headers={'User-Agent': 'gemini-quota-monitor-updater'})
    with urlopen(request, timeout=30) as response:
        final_url = urlsplit(response.geturl())
        if final_url.scheme != 'https' or final_url.hostname not in allowed_hosts:
            raise ValueError('Unexpected GitHub download host')
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError('GitHub response exceeds the expected size')
    return data


def latest_release():
    metadata = json.loads(download(f'https://api.github.com/repos/{REPO}/releases/latest', {'api.github.com'}, 1024 * 1024))
    tag = metadata['tag_name']
    if not isinstance(tag, str) or not tag.startswith('v'):
        raise ValueError('Invalid release tag')
    latest = tag[1:]
    version(latest)
    filename = f'gemini-quota-monitor-{tag}.zip'
    url = f'https://github.com/{REPO}/releases/download/{tag}/{filename}'
    asset = next((item for item in metadata['assets'] if item['name'] == filename and item['browser_download_url'] == url), None)
    if not asset:
        raise ValueError(f'Release {tag} is missing {filename}')
    return latest, asset


@contextmanager
def update_lock(path):
    with path.open('a+b') as lock:
        if os.name == 'nt':
            import msvcrt

            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def package_files(archive):
    files = {}
    normalized = set()
    entries = archive.infolist()
    if sum(entry.file_size for entry in entries) > ARCHIVE_LIMIT:
        raise ValueError('The expanded ZIP exceeds the expected size')
    for entry in entries:
        if entry.is_dir():
            continue
        path = PurePosixPath(entry.filename)
        if path.as_posix() != entry.filename or not all(
            re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9_.-]*', part) and not part.endswith('.') and not RESERVED.fullmatch(part.split('.')[0])
            and part.casefold() != 'preferences' for part in path.parts
        ) or (entry.external_attr >> 16) & 0o170000 == 0o120000:
            raise ValueError(f'Unsafe ZIP path: {entry.filename}')
        if path.name.casefold() == MARKER:
            continue
        name = path.as_posix().casefold()
        if name in normalized:
            raise ValueError(f'Duplicate ZIP path: {path}')
        normalized.add(name)
        files[path] = archive.read(entry)
    return files


def update(zip_path, target, expected_version=None):
    target = target.resolve(strict=True)
    manifest_path = PurePosixPath('manifest.json')
    with ZipFile(zip_path) as archive:
        files = package_files(archive)
    new_manifest = json.loads(files[manifest_path])
    manifest_version = new_manifest['version']
    if not is_project_manifest(new_manifest) or (expected_version is not None and manifest_version != expected_version):
        raise ValueError('The ZIP does not match the selected Gemini Quota Monitor release')
    required = {
        manifest_path, PurePosixPath('content.js'), PurePosixPath('content.css'),
        PurePosixPath('rules.json'), PurePosixPath('background.js'), PurePosixPath('popup.html'),
        PurePosixPath('popup.js'), *(PurePosixPath(icon) for icon in new_manifest['icons'].values()),
    }
    for script in new_manifest['content_scripts']:
        required.update(PurePosixPath(path) for path in script.get('js', []) + script.get('css', []))
    if not required <= files.keys():
        raise ValueError('Incomplete extension ZIP')

    lock_id = sha256(os.fsencode(os.path.normcase(target))).hexdigest()
    lock_path = Path(gettempdir()) / f'gemini-quota-monitor-{lock_id}.lock'
    with update_lock(lock_path), TemporaryDirectory(prefix='.quota-staging-', dir=target) as directory:
        old_manifest = json.loads((target / 'manifest.json').read_text(encoding='utf-8-sig'))
        if not is_project_manifest(old_manifest):
            raise ValueError('The target and ZIP must both be Gemini 用量限额悬浮监控')
        if version(manifest_version) <= version(old_manifest['version']):
            raise ValueError(f'ZIP version must be newer than {old_manifest["version"]}')

        marker = PurePosixPath(MARKER)
        files[marker] = json.dumps({'version': manifest_version}).encode()
        order = [path for path in files if path not in {manifest_path, marker}] + [manifest_path, marker]
        staging = Path(directory)
        previous = {}
        replaced = []
        for path in order:
            destination = target / path
            if destination.resolve().parent != target / path.parent or destination.is_symlink():
                raise ValueError(f'Cannot update a linked file or directory: {path}')
            incoming = staging / path
            incoming.parent.mkdir(parents=True, exist_ok=True)
            incoming.write_bytes(files[path])
            previous[path] = destination.read_bytes() if destination.exists() else None

        try:
            for path in order:
                destination = target / path
                destination.parent.mkdir(parents=True, exist_ok=True)
                os.replace(staging / path, destination)
                replaced.append(path)
        except OSError:
            for path in reversed(replaced):
                destination = target / path
                if previous[path] is None:
                    destination.unlink()
                else:
                    restore = staging / path
                    restore.write_bytes(previous[path])
                    os.replace(restore, destination)
            raise
    return manifest_version


def auto_update(extension_id=None, report=print):
    found = find_installations(browser_roots(), extension_id=extension_id)
    if not found:
        report('未找到已在 Edge / Chrome 加载的 Gemini Quota Monitor。')
        return 1, 'not-found'
    latest, asset = latest_release()
    pending = []
    for target, current in found.items():
        if version(current) >= version(latest):
            report(f'跳过 {target}（已安装 v{current}，发行版 v{latest}）')
        else:
            pending.append(target)
    if not pending:
        return 0, 'current'
    archive = download(asset['browser_download_url'], {'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'}, ARCHIVE_LIMIT)
    if asset.get('digest') and asset['digest'] != f'sha256:{sha256(archive).hexdigest()}':
        raise ValueError('The downloaded ZIP does not match its GitHub checksum')
    failure = ''
    for target in pending:
        try:
            installed = update(BytesIO(archive), target, expected_version=latest)
            report(f'已更新 {target} 至 v{installed}。已启用热重载的浏览器通常约 1 分钟内生效。')
        except OSError as error:
            failure = failure or 'write'
            report(f'更新失败：{target}：{error}')
        except (ValueError, KeyError, TypeError, BadZipFile) as error:
            failure = 'package'
            report(f'更新失败：{target}：{error}')
    return (1, failure) if failure else (0, 'updated')


def register_host(enable):
    if sys.platform != 'win32':
        raise ValueError('Popup updates currently require Windows')
    import winreg

    keys = [f'Software\\{browser}\\NativeMessagingHosts\\{HOST}' for browser in (r'Microsoft\Edge', r'Google\Chrome')]
    if not enable:
        for key in keys:
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key)
            except FileNotFoundError:
                pass
        print('已取消注册浏览器更新助手。')
        return

    ids = set()
    find_installations(browser_roots(), ids=ids)
    if not ids:
        raise ValueError('Install the unpacked extension in Edge or Chrome before registering the updater')
    directory = Path(os.environ['LOCALAPPDATA']) / 'GeminiQuotaMonitor' / 'updater'
    directory.mkdir(parents=True, exist_ok=True)
    script = directory / 'auto-update.py'
    if Path(__file__).resolve() != script.resolve():
        copyfile(__file__, script)
    python = Path(sys.executable).resolve()
    if sys.prefix != sys.base_prefix:
        py_name = 'python.exe'
        base = Path(sys.base_prefix) / py_name
        if base.is_file():
            python = base
    launcher = directory / 'launch.cmd'
    executable = str(python).replace('%', '%%')
    launcher.write_text(f'@echo off\nsetlocal DisableDelayedExpansion\nchcp 65001 >nul\n"{executable}" -I "%~dp0auto-update.py" --native-host "%~1"\n', encoding='utf-8')
    manifest = directory / f'{HOST}.json'
    manifest.write_text(json.dumps({
        'name': HOST, 'description': 'Gemini Quota Monitor release updater', 'path': str(launcher),
        'type': 'stdio', 'allowed_origins': [f'chrome-extension://{extension_id}/' for extension_id in sorted(ids)],
    }, indent=2), encoding='utf-8')
    for key in keys:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as handle:
            winreg.SetValueEx(handle, '', 0, winreg.REG_SZ, str(manifest))
    print('已注册更新助手。现在可在扩展菜单点击「一键更新」。')


def serve_host(origin, source, sink):
    match = re.fullmatch(r'chrome-extension://([a-p]{32})/', origin)
    header = source.read(4)
    if not match or len(header) != 4:
        return
    size = int.from_bytes(header, sys.byteorder)
    if not 0 < size <= 512:
        return
    status = 'failed'
    try:
        if json.loads(source.read(size)) == {'action': 'update'}:
            _, status = auto_update(match[1], report=lambda message: None)
    except OSError:
        status = 'network'
    except (ValueError, KeyError, TypeError, BadZipFile):
        status = 'package'
    reply = json.dumps({'status': status}).encode('utf-8')
    sink.write(len(reply).to_bytes(4, sys.byteorder) + reply)
    sink.flush()


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == '--native-host':
        serve_host(sys.argv[2], sys.stdin.buffer, sys.stdout.buffer)
        sys.exit()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--zip', type=Path, help='Release ZIP with manifest.json at its root')
    parser.add_argument('--target', type=Path, help='Directory of the already loaded extension')
    setup = parser.add_mutually_exclusive_group()
    setup.add_argument('--enable-browser-updates', action='store_true', help='Register the Windows browser updater')
    setup.add_argument('--disable-browser-updates', action='store_true', help='Unregister the Windows browser updater')
    args = parser.parse_args()
    if bool(args.zip) != bool(args.target):
        parser.error('--zip and --target must be provided together')
    if args.zip and (args.enable_browser_updates or args.disable_browser_updates):
        parser.error('Browser updater registration must run separately')
    try:
        if args.enable_browser_updates or args.disable_browser_updates:
            register_host(args.enable_browser_updates)
            sys.exit(0)
        if args.zip is None:
            sys.exit(auto_update()[0])
        installed = update(args.zip, args.target)
    except (OSError, ValueError, KeyError, TypeError, BadZipFile) as error:
        parser.exit(1, f'Update failed: {error}\n')
    print(f'Installed {installed} in {args.target}. The update marker was written last.')
