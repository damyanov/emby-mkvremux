"""Discover Emby package directories. Paths on custom installations may be supplied separately."""
from pathlib import Path


def web_directory(path):
    return (path / 'index.html').is_file() and (path / 'apploader.js').is_file()


def discover(root=Path('/'), include_web=True):
    plugins = set()
    web = set()

    def add_install(data_dirs, install_dirs):
        for data in data_dirs:
            path = data / 'plugins'
            if path.is_dir():
                plugins.add(path.resolve())
        if not include_web:
            return
        for install in install_dirs:
            for suffix in ('system/dashboard-ui', 'dashboard-ui', 'bin/system/dashboard-ui', 'bin/dashboard-ui'):
                path = install / suffix
                if web_directory(path):
                    web.add(path.resolve())

    add_install([root / 'var/lib/emby', root / 'var/lib/emby-server'],
                [root / name for name in ('opt/emby-server', 'usr/lib/emby-server', 'usr/share/emby-server',
                                         'usr/local/lib/emby-server', 'usr/local/share/emby-server')])
    packages = root / 'var/packages'
    if packages.is_dir():
        for package in sorted(packages.glob('*')):
            if package.name.lower().replace('-', '') in ('embyserver', 'embyserverbeta'):
                add_install([package / 'var'], [package / 'target'])
    return sorted(plugins), sorted(web)


def choose(explicit, candidates, option):
    if explicit is not None:
        path = explicit.expanduser().resolve()
        valid = path.is_dir() if option == '--plugins' else web_directory(path)
        if not valid:
            raise ValueError('Invalid {} directory: {}'.format(option, path))
        return path
    if len(candidates) == 1:
        return candidates[0]
    if candidates:
        detail = 'Multiple matches:\n  ' + '\n  '.join(map(str, candidates))
    else:
        detail = 'No match in the standard package locations.'
    raise ValueError('{} {}'.format(option, detail))
