"""Make the unsigned, thin iOS test IPA with Clang and ld64.lld on Linux."""
from pathlib import Path
import os
import plistlib
import shlex
import stat
import subprocess
import sys
import zipfile

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
APP = PROJECT / 'App'
OUT = PROJECT / 'build' / 'arm64'
OUT.mkdir(exist_ok=True, parents=True)
sys.path.insert(0, str(PROJECT / 'Tests'))
from check_ipa import check_ipa


def add(archive, name, data, mode=0o644):
    entry = zipfile.ZipInfo('Payload/FogPlay.app/' + name)
    entry.create_system = 3
    entry.external_attr = (stat.S_IFREG | mode) << 16
    entry.compress_type = zipfile.ZIP_DEFLATED
    archive.writestr(entry, data)


def run(*args):
    subprocess.run(args, cwd=OUT, check=True)


run(sys.executable, HERE / 'make_stubs.py')
run(*shlex.split(os.environ.get('CLANG', 'clang')), '-target', 'arm64-apple-ios16.0',
    '-fobjc-arc', '-fblocks', '-I', HERE, '-O2', '-Wall', '-Werror', '-c', APP / 'main.m',
    '-o', 'launcher.o')
run(os.environ.get('LD64', 'ld64.lld'), '-arch', 'arm64', '-platform_version', 'ios', '16.0', '16.0',
    '-o', 'FogPlay', '-no_adhoc_codesign', '-dead_strip', '-x', '-L.', '-lSystem', '-lobjc',
    '-lFoundation', '-lUIKit', '-lWebKit', '-lCoreFoundation', 'launcher.o')
info = plistlib.loads((APP / 'Info.plist').read_bytes())
info.update(CFBundleExecutable='FogPlay', CFBundleIdentifier='dev.local.fogplay.webtest',
            CFBundleSupportedPlatforms=['iPhoneOS'], MinimumOSVersion='16.0',
            UIDeviceFamily=[1], DTPlatformName='iphoneos')
ipa = OUT / ('FogPlay-iOS-' + info['CFBundleShortVersionString'] + '-unsigned.ipa')
with zipfile.ZipFile(ipa, 'w') as archive:
    add(archive, 'FogPlay', (OUT / 'FogPlay').read_bytes(), 0o755)
    add(archive, 'Info.plist', plistlib.dumps(info, fmt=plistlib.FMT_BINARY))
    for f in sorted(APP.rglob('*')):
        if f.is_file() and (APP / 'Web' in f.parents or f.name.startswith('AppIcon')):
            add(archive, str(f.relative_to(APP)), f.read_bytes())
check_ipa(ipa)
print(ipa)
