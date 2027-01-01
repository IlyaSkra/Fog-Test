"""Regression test for the arm64 test IPA, independent of Xcode or the build host."""
from pathlib import Path
import plistlib
import struct
import sys
import uuid
import zipfile


def check_ipa(path):
    root = 'Payload/FogPlay.app/'
    with zipfile.ZipFile(path) as archive:
        if archive.testzip() is not None:
            raise ValueError('IPA contains a damaged file')
        info = plistlib.loads(archive.read(root + 'Info.plist'))
        executable = root + info['CFBundleExecutable']
        if not (archive.getinfo(executable).external_attr >> 16) & 0o111:
            raise ValueError('Missing executable bit')
        data = archive.read(executable)
        for resource in ['Notices.txt','test.html','test.js','test.css','remote.js','iphone.js','frames.js','output.js','signal.mp4','layout.js','gamepad.js']:
            if not archive.read(root + 'Web/' + resource):
                raise ValueError('Missing resource ' + resource)

    magic, cpu, _, kind, commands = struct.unpack_from('<5I', data)
    if (magic, cpu, kind) != (0xfeedfacf, 0x0100000c, 2):
        raise ValueError('Expected a thin arm64 executable')
    pos = 32
    offsets = []
    build_id = platform = None
    for _ in range(commands):
        cmd, size = struct.unpack_from('<II', data, pos)
        if size < 8 or pos + size > len(data):
            raise ValueError('Invalid load command')
        if cmd == 0x1b:  # LC_UUID
            build_id = uuid.UUID(bytes=data[pos+8:pos+24])
        if cmd == 0x32:  # LC_BUILD_VERSION
            platform = struct.unpack_from('<I', data, pos+8)[0]
        if cmd == 0x19:  # LC_SEGMENT_64
            count = struct.unpack_from('<I', data, pos+64)[0]
            for i in range(count):
                section = pos + 72 + 80*i
                if data[section:section+16].rstrip(b'\0') != b'__objc_ivar':
                    continue
                length, start = struct.unpack_from('<QI', data, section+40)
                if start + length > len(data) or length % 4:
                    raise ValueError('Invalid ivar section')
                offsets.extend(item[0] for item in struct.iter_unpack('<I', data[start:start+length]))
        pos += size
    if not build_id or platform != 2:
        raise ValueError('Missing UUID or iPhoneOS target')
    print(info['CFBundleShortVersionString'], info['CFBundleVersion'], build_id, 'ivar offsets', offsets)
    # Fullscreen adds object, integer and BOOL ivars to FogScreenController.
    # BOOL fields can legitimately be packed at byte offsets. Preserve the
    # fundamental runtime layout check without assuming one aligned field.
    if len(offsets) < 7 or any(n < 8 for n in offsets):
        raise ValueError('Invalid Objective-C object field layout')
    return build_id


if __name__ == '__main__':
    check_ipa(Path(sys.argv[1]))
