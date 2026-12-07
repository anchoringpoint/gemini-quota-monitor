"""Update the files in an existing, unpacked Gemini Quota Monitor directory."""

import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path, PurePosixPath
import re
from tempfile import TemporaryDirectory
from zipfile import ZipFile


MARKER = 'local-update.json'


def version(value):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]+(?:\.[0-9]+){0,3}', value):
        raise ValueError('Invalid manifest version')
    return tuple(map(int, (value.split('.') + ['0'] * 4)[:4]))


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
    for entry in archive.infolist():
        if entry.is_dir():
            continue
        path = PurePosixPath(entry.filename)
        if path.as_posix() != entry.filename or not all(re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9_.-]*', part) for part in path.parts):
            raise ValueError(f'Unsafe ZIP path: {entry.filename}')
        if path.name == MARKER:
            continue
        name = path.as_posix().casefold()
        if name in normalized:
            raise ValueError(f'Duplicate ZIP path: {path}')
        normalized.add(name)
        files[path] = archive.read(entry)
    return files


def update(zip_path, target):
    target = target.resolve(strict=True)
    manifest_path = PurePosixPath('manifest.json')
    with ZipFile(zip_path) as archive:
        files = package_files(archive)
    new_manifest = json.loads(files[manifest_path])
    manifest_version = new_manifest['version']
    required = {
        manifest_path, PurePosixPath('content.js'), PurePosixPath('content.css'),
        PurePosixPath('rules.json'), PurePosixPath('background.js'), PurePosixPath('popup.html'),
        PurePosixPath('popup.js'), *(PurePosixPath(icon) for icon in new_manifest['icons'].values()),
    }
    if new_manifest.get('manifest_version') != 3 or not required <= files.keys():
        raise ValueError('Incomplete extension ZIP')

    lock_path = target.parent / f'.{target.name}.update.lock'
    with update_lock(lock_path), TemporaryDirectory(prefix='.quota-staging-', dir=target.parent) as directory:
        old_manifest = json.loads((target / 'manifest.json').read_text(encoding='utf-8-sig'))
        if old_manifest['name'] != 'Gemini 用量限额悬浮监控' or new_manifest['name'] != old_manifest['name']:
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


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--zip', type=Path, required=True, help='Release ZIP with manifest.json at its root')
    parser.add_argument('--target', type=Path, required=True, help='Directory of the already loaded extension')
    args = parser.parse_args()
    try:
        installed = update(args.zip, args.target)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f'Update failed: {error}\n')
    print(f'Installed {installed} in {args.target}. The update marker was written last.')
