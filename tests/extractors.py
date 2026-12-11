"""Run the shell installer with isolated PATHs and a fixture release."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
dist = root / 'dist'
busybox = os.environ.get('BUSYBOX') or shutil.which('busybox')
if not busybox:
    raise SystemExit('Set BUSYBOX to a real BusyBox binary for this test.')
for mode in ('missing', 'unsupported', 'busybox', 'busybox-fallback', 'standalone'):
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        setup = folder/'setup'
        with ZipFile(dist/'MKVRemux-linux.zip') as archive:
            archive.extractall(setup)
        plugins = folder/'plugins'
        plugins.mkdir()
        bin_dir = folder/'bin'
        bin_dir.mkdir()
        for name in 'awk basename cat chmod cmp cp dirname grep mkdir mktemp mv rm rmdir sed sh sha256sum sort tr'.split():
            (bin_dir/name).symlink_to(shutil.which(name))
        curl = bin_dir/'curl'
        curl.write_text('#!/bin/sh\nwhile [ "$1" != -o ]; do url=$1; shift; done\necho "$url" >> "$requests"\ncase "$url" in */commits/main) echo 0123456789012345678901234567890123456789 > "$2";; */0123456789012345678901234567890123456789/stable/*) cp "$dist/${url##*/}" "$2";; *) exit 99;; esac\n')
        curl.chmod(0o755)
        if mode.startswith('busybox'):
            (bin_dir/'busybox').symlink_to(busybox)
        if mode == 'standalone':
            (bin_dir/'unzip').symlink_to(shutil.which('unzip'))
        if mode in ('unsupported','busybox-fallback'):
            dummy = bin_dir/'unzip'
            dummy.write_text('#!/bin/sh\nexit 1\n')
            dummy.chmod(0o755)
        requests = folder/'requests'
        env = dict(os.environ, PATH=str(bin_dir), dist=str(dist), requests=str(requests))
        cmd = ['/bin/sh',str(setup/'install.sh'),'--integration','violentmonkey','--plugins',str(plugins)]
        def run(action):
            return subprocess.run(cmd+[action],env=env,input='y\ny\n',text=True,capture_output=True)
        assert run('--check-update').returncode == 0
        result = run('--install-update')
        if mode in ('missing','unsupported'):
            assert result.returncode and 'python3 ./install.py' in result.stderr, result
            assert 'MKVRemux-linux.zip' not in requests.read_text()
            assert not list(folder.glob('MKVRemux-release-*')) and not list(plugins.iterdir())
        else:
            assert result.returncode == 0, (result.stdout,result.stderr)
            assert (plugins/'MKVRemux.dll').read_bytes() == (setup/'MKVRemux.dll').read_bytes()
            extracted, = folder.glob('MKVRemux-release-*')
            assert {p.name:p.read_bytes() for p in extracted.iterdir()} == {p.name:p.read_bytes() for p in setup.iterdir()}
print('Standalone unzip, real BusyBox fallback, unsupported and missing extractor cases passed.')
