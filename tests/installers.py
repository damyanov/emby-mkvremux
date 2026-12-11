"""Test both setup clients on disposable Emby directories using release fixtures."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
dist = root/'dist'
for python in (False, True):
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        setup = work/'setup'
        with ZipFile(dist/'MKVRemux-linux.zip') as archive:
            archive.extractall(setup)
        plugins, web = work/'plug ins', work/'web'
        plugins.mkdir()
        web.mkdir()
        index = web/'index.html'
        prior = b'<body>dashboard</body>'
        index.write_bytes(prior)
        (web/'apploader.js').touch()
        env = dict(os.environ, PATH=tmp+':'+os.environ['PATH'], FIXTURE=tmp, PYTHONDONTWRITEBYTECODE='1')
        shutil.copy(dist/'release-info.txt', work)
        shutil.copy(dist/'MKVRemux-linux.zip', work)
        (work/'main').write_text('0'*40)
        if python:
            cmd = [sys.executable,'-c',"""import os,sys,pathlib
sys.path.insert(0,sys.argv.pop(1))
import update,install
update.fetch=lambda url:(pathlib.Path(os.environ['FIXTURE'])/url.split('/')[-1]).read_bytes()
install.main()""",str(setup)]
            other = ['sh',str(setup/'install.sh')]
        else:
            shim = work/'curl'
            shim.write_text('#!/bin/sh\nwhile [ "$1" != "-o" ]; do url=$1; shift; done\ncp "$FIXTURE/${url##*/}" "$2"\n')
            shim.chmod(0o755)
            cmd=['sh',str(setup/'install.sh')]
            other=[sys.executable,str(setup/'install.py')]
        def run(action, answers='', ok=True, client=None):
            result=subprocess.run((client or cmd)+[action,'--plugins',str(plugins),'--web',str(web)],env=env,input=answers,text=True,capture_output=True)
            assert (result.returncode==0)==ok,(result.stdout,result.stderr)
            return result.stdout+result.stderr
        assert 'Installation or update available' in run('--check-update')
        assert 'Canceled' in run('--install-update','n\n')
        assert 'Installation complete' in run('--install-update','y\ny\n')
        assert 'Up to date' in run('--check-update')
        index.write_bytes(prior)
        assert 'Dashboard repaired' in run('--repair',client=other)
        assert b'mkvremux-' in index.read_bytes()
        manifest=(work/'release-info.txt').read_text().splitlines()
        manifest[0]=str(int(manifest[0])+1)
        manifest[2]='1.0.1'
        (work/'release-info.txt').write_text('\n'.join(manifest)+'\n')
        dll=plugins/'MKVRemux.dll'
        before=dll.stat().st_mtime_ns
        assert 'Use the installer' in run('--install-update','y\n')
        assert before==dll.stat().st_mtime_ns
        (work/'MKVRemux-linux.zip').write_bytes(b'interrupted download')
        assert 'checksum mismatch' in run('--install-update','y\n',False)
        assert before==dll.stat().st_mtime_ns
        assert 'Rollback complete' in run('--remove',client=other)
        assert not dll.exists() and index.read_bytes()==prior
print('Both update clients and cross-installer repair and rollback passed.')
