"""Exercise both interactive update clients against pinned local Git releases."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
URL = 'https://github.com/damyanov/emby-mkvremux.git'


def git(directory, *args):
    return subprocess.check_output(['git', '-C', str(directory), *args], text=True).strip()


with tempfile.TemporaryDirectory() as temporary:
    work = Path(temporary)
    remote = work/'upstream'
    with ZipFile(DIST/'MKVRemux-linux.zip') as archive:
        archive.extractall(remote)
    versions = (remote/'version.txt').read_text()
    build, plugin, installer = versions.split()
    tag = 'v{}-r{}'.format(plugin,build)
    git(remote,'init','-q','-b','main')
    git(remote,'config','user.name','Test')
    git(remote,'config','user.email','test@example.invalid')
    (remote/'.gitignore').write_text('__pycache__/\n')
    (remote/'version.txt').write_text('1 2.4.0 1.0.0\n')
    shell = (remote/'install.sh').read_text()
    (remote/'install.sh').write_text(shell+'\n# older release\n')
    git(remote,'add','.')
    git(remote,'commit','-qm','Earlier release')
    old = git(remote,'rev-parse','HEAD')
    git(remote,'tag','v2.4.0-r1')
    (remote/'version.txt').write_text(versions)
    (remote/'install.sh').write_text(shell)
    git(remote,'commit','-qam','Stable release')
    stable = git(remote,'rev-parse','HEAD')
    # Simulate the branch moving after the update check. The checked commit has no tag.
    (remote/'development-only').touch()
    git(remote,'add','.')
    git(remote,'commit','-qm','Unreleased work')
    config = work/'gitconfig'
    subprocess.run(['git','config','--file',str(config),'url.'+remote.as_uri()+'.insteadOf',URL],check=True)
    curl = work/'curl'
    curl.write_text('#!/bin/sh\nwhile [ "$1" != -o ]; do url=$1; shift; done\ncase $url in */commits/main) echo "$CHECKED" > "$2";; */"$CHECKED"/stable/release-info.txt) cp "$MANIFEST" "$2";; *) exit 99;; esac\n')
    curl.chmod(0o755)
    for client in ('sh','python'):
        repo=work/client
        git(work,'clone','-q','--single-branch','--branch','v2.4.0-r1',str(remote),str(repo))
        plugins=work/('plugins-'+client)
        plugins.mkdir()
        manifest=work/('manifest-'+client)
        metadata=(DIST/'release-info.txt').read_text()
        manifest.write_text(metadata)
        env=dict(os.environ,PATH=str(work)+':'+os.environ['PATH'],MANIFEST=str(manifest),CHECKED=stable,GIT_CONFIG_GLOBAL=str(config))
        if client=='sh':
            cmd=['sh',str(repo/'install.sh')]
        else:
            code="""import os,pathlib,sys
sys.path.insert(0,sys.argv.pop(1))
import install,update
def fetch(url):
    if url.endswith('/commits/main'): return os.environ['CHECKED'].encode()
    assert url.endswith('/'+os.environ['CHECKED']+'/stable/release-info.txt'), url
    return pathlib.Path(os.environ['MANIFEST']).read_bytes()
update.fetch=fetch
install.main()"""
            cmd=[sys.executable,'-c',code,str(repo)]
        def update(answers='y\ny\n'):
            return subprocess.run(cmd+['--install-update','--integration','violentmonkey','--plugins',str(plugins)],env=env,input=answers,text=True,capture_output=True)
        assert update('n\n').returncode==0 and git(repo,'rev-parse','HEAD')==old
        dirty=repo/'local-edit'
        dirty.write_text('keep')
        result=update()
        assert result.returncode and dirty.read_text()=='keep' and git(repo,'rev-parse','HEAD')==old
        dirty.unlink()
        fields=metadata.splitlines()
        fields[4]='0'*64
        manifest.write_text('\n'.join(fields)+'\n')
        assert update().returncode and not list(plugins.iterdir()) and git(repo,'rev-parse','HEAD')==old
        manifest.write_text(metadata)
        result=update()
        assert result.returncode==0,(result.stdout,result.stderr)
        assert git(repo,'rev-parse','HEAD')==stable and not (repo/'development-only').exists()
        assert (plugins/'MKVRemux.dll').read_bytes()==(remote/'MKVRemux.dll').read_bytes()
        assert git(repo,'symbolic-ref','--short','HEAD')=='main'
        assert git(repo,'rev-parse','--abbrev-ref','@{upstream}')=='origin/main'
        assert 'Up to date.' in update().stdout
print('Both clients updated pinned clones without ZIP downloads and preserved local changes on refusal.')
