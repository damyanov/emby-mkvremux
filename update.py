"""Install a stable GitHub release after verifying the downloaded package."""
import hashlib
import shutil
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile, BadZipFile
from io import BytesIO

ROOT = 'https://raw.githubusercontent.com/damyanov/emby-mkvremux/{}/stable/'
MAIN = 'https://api.github.com/repos/damyanov/emby-mkvremux/commits/main'
BASE = Path(__file__).resolve().parent


def fetch(url):
    request = Request(url, headers={'Accept': 'application/vnd.github.sha'}) if url == MAIN else url
    with urlopen(request, timeout=90) as response:
        return response.read()


def update_checkout(commit, versions, dllhash):
    def git(*args):
        return subprocess.check_output(['git', '-C', str(BASE), *args])

    if git('status', '--porcelain', '--untracked-files=normal').strip():
        raise ValueError('Local changes found. Commit or stash them before updating the clone.')
    branch = git('rev-parse','--abbrev-ref','HEAD').decode().strip()
    if branch not in ('main','HEAD'):
        raise ValueError('Switch to main before updating this clone.')
    git('fetch','--no-tags','origin','refs/heads/main:refs/remotes/origin/main')
    git('merge-base','--is-ancestor',commit,'refs/remotes/origin/main')
    git('merge-base','--is-ancestor','HEAD',commit)
    has_main = bool(git('branch','--list','main').strip())
    if has_main:
        git('merge-base','--is-ancestor','refs/heads/main',commit)
    if git('show', commit + ':version.txt').decode().split() != versions:
        raise ValueError('Checked commit does not match the published versions.')
    sums = {}
    for line in git('show', commit + ':SHA256SUMS').decode().splitlines():
        digest, name = line.split()
        if not re.fullmatch('[a-f0-9]{64}', digest) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*',name):
            raise ValueError('Invalid payload checksum manifest.')
        if hashlib.sha256(git('show', commit + ':' + name)).hexdigest() != digest:
            raise ValueError('Release payload checksum mismatch: ' + name)
        sums[name] = digest
    if sums.get('MKVRemux.dll') != dllhash or not any(name.endswith('.js') for name in sums):
        raise ValueError('Release payload does not match the published manifest.')
    if has_main:
        git('checkout','--no-overwrite-ignore','main')
        git('merge','--ff-only','--no-overwrite-ignore',commit)
    else:
        git('checkout','--no-overwrite-ignore','-b','main',commit)
    fetch_refs=git('config','--get-all','remote.origin.fetch').decode().splitlines()
    if not any(ref in fetch_refs for ref in ('+refs/heads/*:refs/remotes/origin/*','+refs/heads/main:refs/remotes/origin/main')):
        git('remote','set-branches','--add','origin','main')
    git('config','branch.main.remote','origin')
    git('config','branch.main.merge','refs/heads/main')
    print('Verified Git release {} in {}'.format(commit, BASE))
    return BASE


def unpack_release(root, checksum):
    archive = fetch(root + 'MKVRemux-linux.zip')
    if hashlib.sha256(archive).hexdigest() != checksum:
        raise ValueError('Release archive checksum mismatch.')
    folder = Path(tempfile.mkdtemp(prefix='MKVRemux-release-',dir=str(BASE.parent)))
    print('Verified release directory: ' + str(folder))
    try:
        with ZipFile(BytesIO(archive)) as bundle:
            for name in bundle.namelist():
                if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*',name):
                    raise ValueError('Unexpected archive member')
                (folder/name).write_bytes(bundle.read(name))
    except BadZipFile as error:
        raise ValueError('Invalid release ZIP') from error
    return folder


def run(apply, plugins, web, integration='web'):
    commit = fetch(MAIN).decode().strip()
    if not re.fullmatch('[a-f0-9]{40}', commit):
        raise ValueError('Invalid main commit.')
    root = ROOT.format(commit)
    lines = fetch(root + 'release-info.txt').decode().splitlines()
    if len(lines) != 6:
        raise ValueError('Invalid release information')
    build, version, installer, checksum, dllhash, notes = lines
    if not (re.fullmatch(r'[1-9][0-9]{0,8}', build)
            and all(re.fullmatch(r'\d+\.\d+\.\d+', s, re.ASCII) for s in (version, installer))
            and all(re.fullmatch('[a-f0-9]{64}', s) for s in (checksum, dllhash))):
        raise ValueError('Invalid release information')
    sequence, bundled, setup = (BASE/'version.txt').read_text().split()
    dll = plugins/'MKVRemux.dll' if plugins else None
    local = hashlib.sha256(dll.read_bytes()).hexdigest() if dll and dll.is_file() else None
    package_hash = hashlib.sha256((BASE/'MKVRemux.dll').read_bytes()).hexdigest()
    installed = version if local == dllhash else bundled if local == package_hash else 'unrecognized build' if local else 'missing or location unset'
    print('Installed plugin: {}. Latest plugin: {}. Installer: {} (latest {}).'.format(installed,version,setup,installer))
    print(notes)
    if int(build) < int(sequence):
        print('Local installer is newer.'); return
    if build == sequence and local == dllhash:
        print('Up to date.'); return
    print('Installer update available.' if local == dllhash else 'Installation or update available.')
    if not apply:
        return
    if not plugins or (integration == 'web' and not web):
        raise ValueError('Select both Emby directories first.')
    print('Plugins: {}\nDashboard: {}'.format(plugins, web))
    clone = (BASE/'.git').exists()
    if clone and not shutil.which('git'):
        raise ValueError('Git is required to update this clone.')
    prompt = 'Fetch and check out the stable Git release?' if clone else 'Download this release?'
    if input(prompt + ' [y/N] ').strip().lower() not in ('y','yes'):
        print('Canceled.'); return
    if clone:
        folder = update_checkout(commit, [build,version,installer], dllhash)
    else:
        folder = unpack_release(root, checksum)
    if local != dllhash:
        if input('Stop Emby before proceeding. Install release? [y/N] ').strip().lower() not in ('y','yes'):
            print('Installation canceled.'); return
        subprocess.run([sys.executable,str(folder/'install.py'),'--install','--plugins',str(plugins),'--integration',integration]+(['--web',str(web)] if web else []),check=True)
    print('Use the installer in {} for future updates and rollback.'.format(folder))
