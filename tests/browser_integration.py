"""Install and migrate both ways with shell and Python in disposable directories."""
from pathlib import Path
import tempfile
import subprocess
import sys
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp)
    setup = folder/'release'
    with ZipFile(root/'dist/MKVRemux-linux.zip') as archive:
        archive.extractall(setup)
    assert (setup/'MKVRemux.user.js').read_bytes() == (root/'dist/MKVRemux.user.js').read_bytes()
    clients = [['sh',str(setup/'install.sh')], [sys.executable,str(setup/'install.py')]]
    for i, current in enumerate(clients):
        other = clients[1-i]
        plugins = folder/('plugins'+str(i))
        plugins.mkdir()
        def run(client, action, *options, answers=''):
            result = subprocess.run(client + [action,'--plugins',str(plugins)] + list(options),
                                    input=answers,text=True,capture_output=True)
            assert result.returncode == 0,(result.stdout,result.stderr)
            return result.stdout
        vm = ['--integration','violentmonkey']
        dll = plugins/'MKVRemux.dll'
        dll.write_bytes(b'original')
        run(current,'--install',*vm)
        assert dll.read_bytes() == (setup/'MKVRemux.dll').read_bytes()
        assert 'Violentmonkey' in run(other,'--check')
        run(other,'--repair')
        run(other,'--remove')
        assert dll.read_bytes() == b'original'
        web = folder/('web'+str(i))
        web.mkdir()
        (web/'apploader.js').touch()
        index = web/'index.html'
        prior = b'<body>Emby</body>'
        index.write_bytes(prior)
        args = ['--web',str(web)]
        run(current,'--install',*args)
        tagged = index.read_bytes()
        assert b'mkvremux-2.4.0.js' in tagged
        run(other,'--install',*vm,*args,answers='n\n')
        assert index.read_bytes() == tagged
        run(other,'--install',*vm,*args,answers='y\n')
        assert index.read_bytes() == prior and not (web/'mkvremux-2.4.0.js').exists()
        before = index.stat().st_mtime_ns
        run(current,'--repair',*args)
        assert index.stat().st_mtime_ns == before
        run(current,'--install','--integration','web',*args,answers='y\n')
        assert index.read_bytes() == tagged
        run(other,'--remove',*args)
        assert index.read_bytes() == prior and dll.read_bytes() == b'original'
print('DLL-only install, remembered mode, repair, rollback and both migration directions passed.')
