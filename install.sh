#!/bin/sh
# MKVRemux 2.4.0, POSIX sh on Linux/DSM. Run on the Emby host.
set -eu
export LC_ALL=C
base=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
. "$base/update.sh"
. "$base/browser_install.sh"
selection=
dllname=MKVRemux.dll
jsname=mkvremux-2.4.0.js
plugins=
web=
mode=
die() { printf 'Failed: %s\n' "$*" >&2; exit 1; }
usage() { echo 'sh install.sh [--menu|--check|--install|--repair|--remove|--check-update|--install-update] [--integration web|violentmonkey] [--plugins DIR] [--web DIR]'; }
while [ "$#" -gt 0 ]; do
    case $1 in
        --integration)
            case ${2:-} in web|violentmonkey) selection=$2;; *) die 'Choose web or violentmonkey.';; esac; shift 2;;
        --plugins|--web)
            [ "$#" -ge 2 ] || die "Missing directory after $1"
            case $1 in --plugins) plugins=$2;; --web) web=$2;; esac
            shift 2;;
        --menu|--check|--install|--repair|--remove|--check-update|--install-update)
            [ -z "$mode" ] || die 'Choose one action.'
            mode=${1#--}; shift;;
        -h|--help) usage; exit;;
        *) usage; die "Unknown option: $1";;
    esac
done
if [ -z "$mode" ]; then
    if [ -n "$plugins$web" ]; then mode=install; else mode=menu; fi
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/mkvremux.XXXXXXXX") || exit 1
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
hash() { hex=$(sha256sum < "$1") || return 1; printf '%s\n' "${hex%% *}"; }
command -v sha256sum >/dev/null || die 'Install sha256sum (coreutils or BusyBox).'
(cd "$base" && sha256sum -c SHA256SUMS >/dev/null) || die 'Package integrity check failed. Extract the ZIP again.'
validweb() { [ -f "$1/index.html" ] && [ -f "$1/apploader.js" ]; }
add() {
    [ -d "$2" ] || return 0
    if [ "$1" = web ]; then validweb "$2" || return 0; fi
    (CDPATH= cd -- "$2" && pwd -P) >> "$work/$1"
}
: > "$work/plugins"; : > "$work/web"
add plugins /var/lib/emby/plugins; add plugins /var/lib/emby-server/plugins
scanweb() { for sub in system/dashboard-ui dashboard-ui bin/system/dashboard-ui bin/dashboard-ui; do add web "$1/$sub"; done; }
scan_dashboards() {
    for prefix in /opt/emby-server /usr/lib/emby-server /usr/share/emby-server /usr/local/lib/emby-server /usr/local/share/emby-server; do scanweb "$prefix"; done
    while IFS= read -r pkg; do scanweb "$pkg/target"; done < "$work/packages"
    sort -u -o "$work/web" "$work/web"
}
: > "$work/packages"
for pkg in /var/packages/*; do
    case $(basename "$pkg" | tr '[:upper:]' '[:lower:]' | tr -d '-') in embyserver|embyserverbeta)
        add plugins "$pkg/var/plugins"; printf '%s\n' "$pkg" >> "$work/packages";; esac
done
sort -u -o "$work/plugins" "$work/plugins"
resolve() {
    if [ -n "$2" ]; then
        [ -d "$2" ] || { echo "Invalid $1 directory: $2" >&2; return 1; }
        if [ "$1" = web ]; then validweb "$2" || { echo "Invalid dashboard directory: $2" >&2; return 1; }; fi
        (CDPATH= cd -- "$2" && pwd -P)
    elif [ "$(awk 'END{print NR}' "$work/$1")" = 1 ]; then cat "$work/$1"
    else
        echo "Choose the $1 directory (no unique match)." >&2; cat "$work/$1" >&2; return 1
    fi
}
plugins=$(resolve plugins "$plugins") || plugins=
initial=${selection:-web}
if [ -z "$selection" ] && [ -f "$plugins/MKVRemux.violentmonkey.previous" ]; then initial=violentmonkey; fi
if [ "$initial" = web ] || [ -n "$web" ] || [ -f "$plugins/MKVRemux.installation-2.4.0.json" ]; then
    scan_dashboards
    web=$(resolve web "$web") || web=
fi
pick() {
    awk '{print NR ". " $0}' "$work/$1" >&2
    while :; do
        printf '%s directory: number or absolute path (Enter keeps %s): ' "$1" "${2:-unset}" >&2
        IFS= read -r answer || return 1
        case $answer in '') printf '%s' "$2"; return;; /*) path=$answer;;
          *[!0-9]*) echo 'Use a listed number or an absolute path.' >&2; continue;;
          *) path=$(awk -v n="$answer" 'NR==n' "$work/$1"); [ -n "$path" ] || continue;; esac
        if [ -d "$path" ] && { [ "$1" = plugins ] || validweb "$path"; }; then resolve "$1" "$path"; return; fi
        echo 'Directory is not valid.' >&2
    done
}
paths() { printf 'Plugins: %s\nDashboard: %s\n' "${plugins:-unset}" "${web:-unset}"; }
component() {
    if [ ! -f "$1" ]; then result=missing
    elif cmp -s "$1" "$2"; then result='matches package'
    else result='different contents'; fi
    printf '%s: %s\n' "$3" "$result"
}
status() {
    if [ -n "$plugins" ]; then component "$plugins/$dllname" "$base/$dllname" 'Plugin DLL'; fi
    if [ "$integration" = violentmonkey ]; then
        echo 'Browser button: install MKVRemux.user.js in Violentmonkey.'
        return
    fi
    if [ -n "$web" ]; then
        component "$web/$jsname" "$base/$jsname" 'Dashboard JavaScript'
        edit status none || return 1
    fi
    if [ -n "$plugins" ]; then
        if [ -f "$plugins/MKVRemux.installation-2.4.0.json" ]; then echo 'Rollback record: present'; else echo 'Rollback record: absent'; fi
    fi
}
# The appended sentinel preserves the final newline (or its absence) on Linux and BusyBox awk.
edit() {
    { cat "$web/index.html"; printf 'X\n'; } | awk -v mode="$1" -v prior="$2" -f "$base/emby_index.awk"
}
schedule() {
    # Store paths as data; execution never evaluates a generated command line.
    n=$((n+1))
    printf '%s' "$1" > "$work/to.$n"; printf '%s' "$2" > "$work/from.$n"
}
write_if_changed() { if [ ! -f "$1" ] || ! cmp -s "$1" "$2"; then schedule "$1" "$2"; fi; }
remove_if_present() { if [ -e "$1" ]; then schedule "$1" ''; fi; }
make_plan() {
    dll=$plugins/$dllname; asset=$web/$jsname; index=$web/index.html
    record=$plugins/MKVRemux.installation-2.4.0.json
    bak=$plugins/MKVRemux.before-2.4.0.bak; jsbak=$plugins/MKVRemux.web-before-2.4.0.bak
    n=0
    prior=$(edit prior none)
    if [ "$action" = remove ]; then
        [ -f "$record" ] || die 'No installer rollback record. See Manual rollback in INSTALL.md.'
        awk -f "$base/emby_record.awk" "$record" > "$work/fields" || die 'Invalid rollback record.'
        olddll=$(sed -n '1p' "$work/fields"); oldjs=$(sed -n '2p' "$work/fields"); oldtag=$(sed -n '3p' "$work/fields")
        if [ -f "$dll" ] && ! cmp -s "$dll" "$base/$dllname"; then [ "$(hash "$dll")" = "$olddll" ] || die 'A different DLL is installed.'; fi
        edit remove "$oldtag" > "$work/index"; write_if_changed "$index" "$work/index"
        if [ "$olddll" != null ]; then
            [ -f "$bak" ] && [ "$(hash "$bak")" = "$olddll" ] || die 'Previous DLL backup missing or changed.'
            write_if_changed "$dll" "$bak"
        else remove_if_present "$dll"; fi
        if [ "$oldjs" != null ]; then
            [ -f "$jsbak" ] && [ "$(hash "$jsbak")" = "$oldjs" ] || die 'Previous JavaScript backup missing or changed.'
            write_if_changed "$asset" "$jsbak"
        else remove_if_present "$asset"; fi
        remove_if_present "$record"; remove_if_present "$bak"
        if [ "$oldjs" != null ]; then remove_if_present "$jsbak"; fi
        return
    fi
    if [ "$action" = repair ]; then
        cmp -s "$dll" "$base/$dllname" || die 'Repair requires the matching installed DLL. Use Install or upgrade.'
    elif [ ! -f "$record" ]; then
        olddll=null; oldjs=null; oldtag=null
        if [ -e "$bak" ]; then cmp -s "$bak" "$dll" || die 'Existing DLL backup needs review.'; fi
        if [ -e "$jsbak" ]; then cmp -s "$jsbak" "$asset" || die 'Existing JavaScript backup needs review.'; fi
        if [ -f "$dll" ]; then olddll="\"$(hash "$dll")\"";write_if_changed "$bak" "$dll"; fi
        if [ -f "$asset" ]; then oldjs="\"$(hash "$asset")\"";write_if_changed "$jsbak" "$asset"; fi
        if [ "$prior" != none ]; then oldtag=$(printf '"<script src=\\"mkvremux-%s.js\\" defer></script>"' "$prior"); fi
        printf '{"previous":%s,"previous_asset":%s,"prior_tag":%s}\n' "$olddll" "$oldjs" "$oldtag" > "$work/record"
        write_if_changed "$record" "$work/record"
    fi
    edit install none > "$work/index"
    if [ "$action" = repair ] && { ! cmp -s "$asset" "$base/$jsname" || ! cmp -s "$index" "$work/index"; }; then
        backup_index=$plugins/MKVRemux.dashboard-before-repair-$(basename "$work").html.bak
        [ ! -e "$backup_index" ] || backup_index=$plugins/MKVRemux.dashboard-before-repair-$(cat /proc/sys/kernel/random/uuid).html.bak
        write_if_changed "$backup_index" "$index"
    fi
    if [ "$action" = install ]; then write_if_changed "$dll" "$base/$dllname"; fi
    write_if_changed "$asset" "$base/$jsname";write_if_changed "$index" "$work/index"
}
apply_plan() {
    i=1
    while [ "$i" -le "$n" ]; do
        dest=$(cat "$work/to.$i"); source=$(cat "$work/from.$i")
        if [ -z "$source" ]; then rm -f "$dest"
        else
            stage=$(mktemp "$(dirname "$dest")/.mkvremux-XXXXXXXX")
            if [ -f "$dest" ]; then cp -p "$dest" "$stage"; else chmod 644 "$stage"; fi
            cat "$source" > "$stage"
            mv -f "$stage" "$dest"; stage=
        fi
        printf 'Completed: %s\n' "$dest"
        applied=$((applied+1)); i=$((i+1))
    done
}
mutation() {
    stage=; held=0; applied=0
    cleanup() {
        code=$?
        if [ -n "$stage" ]; then rm -f "$stage"; fi
        if [ "$held" = 1 ]; then rmdir "$lock"; fi
        if [ "$code" -ne 0 ]; then printf 'Failed during %s. Completed file changes: %s. Check the message above and retry or roll back.\n' "$action" "$applied" >&2; fi
        return "$code"
    }
    trap cleanup EXIT
    lock=$plugins/.MKVRemux.setup.lock
    [ -w "$plugins" ] || die "Permission denied in $plugins. From the extracted folder run: sudo sh ./install.sh"
    mkdir "$lock" || die "Setup lock unavailable: $lock (check permissions or another installer)."
    held=1
    switching=no
    if { [ "$integration" = violentmonkey ] && [ -f "$plugins/MKVRemux.installation-2.4.0.json" ]; } ||
       { [ "$integration" = web ] && [ -f "$plugins/MKVRemux.violentmonkey.previous" ]; }; then
        [ "$action" = install ] || die 'Choose Install to switch integration modes.'
        [ -n "$web" ] || die 'Select the existing dashboard directory to switch integrations.'
        printf 'Stop Emby. Roll back the previous integration, including its dashboard changes if applicable, and continue? [y/N] '
        read -r answer || answer=
        case $answer in y|Y|yes|YES|Yes) :;; *) echo 'Canceled.';return;; esac
        switching=yes
        action=remove
        if [ "$integration" = web ]; then browser_plan; else make_plan; fi
        apply_plan
        action=install
    fi
    status
    if [ "$integration" = violentmonkey ]; then browser_plan; else make_plan; fi
    if [ "$n" = 0 ]; then
        case $action in repair) echo 'Installation healthy. No repair needed.';; *) echo 'Already up to date. No files changed.';; esac
        return
    fi
    echo "Planned changes for $action:"
    i=1
    while [ "$i" -le "$n" ]; do
        dest=$(cat "$work/to.$i"); source=$(cat "$work/from.$i")
        if [ -n "$source" ]; then verb=Write; else verb=Remove; fi
        printf '  %s %s\n' "$verb" "$dest"
        [ ! -d "$dest" ] || die "Expected a file: $dest"
        i=$((i+1))
    done
    if [ "$mode" = menu ] && [ "$switching" = no ]; then
        printf 'Stop Emby before proceeding. Apply %s? [y/N] ' "$action"
        IFS= read -r answer || answer=
        case $answer in y|Y|yes|YES|Yes) :;; *) echo 'Canceled. No files changed.';return;; esac
    fi
    apply_plan
    case $action in install) echo 'Installation complete.';; repair) if [ "$integration" = web ]; then echo 'Dashboard repaired.'; else echo 'Browser integration checked.'; fi;; remove) echo 'Rollback complete.';; esac
    echo 'Start Emby and hard-reload the server-hosted dashboard.'
}
while :; do
    integration=${selection:-web}
    if [ -z "$selection" ] && [ -f "$plugins/MKVRemux.violentmonkey.previous" ]; then integration=violentmonkey; fi
    echo "Integration: $integration"
    paths
    if [ "$mode" = menu ]; then
        printf '\nMKVRemux 2.4.10 setup — built for Emby Server 4.10.2.0\n1. Check installation status\n2. Select Emby directories\n3. Install or upgrade\n4. Repair the Remux button\n5. Roll back or uninstall\n6. Check for updates\n7. Install update\n8. Select integration mode\n0. Exit\nChoice: '
        IFS= read -r c || exit 0
        case $c in 0) exit;; 1) action=check;; 2) plugins=$(pick plugins "$plugins") || exit; if [ "$integration" = web ] || [ -f "$plugins/MKVRemux.installation-2.4.0.json" ]; then scan_dashboards; web=$(pick web "$web") || exit; fi;continue;; 3) action=install;; 4) action=repair;; 5) action=remove;; 6) action=check-update;; 7) action=install-update;; 8) printf '1. Emby Web (dashboard index)  2. Violentmonkey (DLL only). Choice: '; read -r answer; case $answer in 1) selection=web;; 2) selection=violentmonkey;; esac; continue;; *) echo 'Choose 0 through 8.';continue;; esac
    else action=$mode; fi
    if [ "$action" = check-update ] || [ "$action" = install-update ]; then
        set +e
        (set -e; release_update "$action")
        result=$?
        set -e
        if [ "$mode" != menu ]; then exit "$result"; fi
    elif [ "$action" = check ]; then
        if ! status; then echo "Could not read the installation status." >&2; if [ "$mode" != menu ]; then exit 1; fi; fi
        if [ "$mode" != menu ]; then [ -n "$plugins" ] && { [ "$integration" = violentmonkey ] || [ -n "$web" ]; } || die 'Supply --plugins and --web as needed.';echo 'Package hashes and paths verified.';exit; fi
    elif [ -z "$plugins" ] || { [ "$integration" = web ] && [ -z "$web" ]; }; then
        if [ "$mode" != menu ]; then die 'Supply the missing directory flags.'; fi
        echo 'Select both directories with option 2 first.'
    else
        set +e
        (set -e; mutation)
        result=$?
        set -e
        if [ "$mode" != menu ]; then exit "$result"; fi
    fi
    printf 'Press Enter to return to the menu. '; IFS= read -r unused || exit 0
done
