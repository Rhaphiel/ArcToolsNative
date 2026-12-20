"""Inject ArcToolsNative into ArcDark 7.3.1 iOS IPA.

Patches (verified against ArcDark-7.3.1 Arc-mobile):
  * adds LC_LOAD_DYLIB @rpath/libArcToolsNative.dylib into the 20KB header padding
  * installs a 40-byte full-takeover trampoline at 0x1014D3000 (file 0x14D3000)
  * installs a 24-byte handler slot at 0x1016BB000 (file 0x16BB000)
  * patches judge entry 0x10093F480 (file 0x93F480) to jump to the trampoline
  * copies libArcToolsNative.dylib to Payload/Arc-mobile.app/Frameworks/
  * strips stale signatures (re-sign in 全能签), keeps bundle id moe.low.arcdark
"""
from __future__ import annotations

import argparse
import hashlib
import io
import plistlib
import shutil
import struct
import time
import zipfile
from pathlib import Path

ENTRY_VA = 0x10093F480
ENTRY_FILE = 0x93F480
TRAMP_VA = 0x1014D3000
TRAMP_FILE = 0x14D3000
SLOT_VA = 0x1016BB000
SLOT_FILE = 0x16BB000
ENTRY_EXPECT = bytes.fromhex("f85fbca9f65701a9f44f02a9")
INJECT_NAME = "@rpath/libArcToolsNative.dylib"
LC_LOAD_DYLIB = 0x8000000C


def encode_adrp_add_br(pc_addr: int, dst: int, reg: int = 16) -> bytes:
    pc_page = pc_addr & ~0xFFF
    dst_page = dst & ~0xFFF
    imm = ((dst_page - pc_page) >> 12) & 0x1FFFFF
    adrp = 0x90000000 | ((imm & 3) << 29) | (((imm >> 2) & 0x7FFFF) << 5) | reg
    add = 0x91000000 | ((dst & 0xFFF) << 10) | (reg << 5) | reg
    br = 0xD61F0000 | (reg << 5)
    return struct.pack("<III", adrp, add, br)


def encode_b(pc_addr: int, dst: int) -> int:
    off = (dst - pc_addr) >> 2
    assert -0x2000000 <= off < 0x2000000
    return 0x14000000 | (off & 0x3FFFFFF)


def build_trampoline() -> bytes:
    out = bytearray()
    pc_page = TRAMP_VA & ~0xFFF
    slot_page = SLOT_VA & ~0xFFF
    imm = ((slot_page - pc_page) >> 12) & 0x1FFFFF
    adrp = 0x90000000 | ((imm & 3) << 29) | (((imm >> 2) & 0x7FFFF) << 5) | 9
    add = 0x91000000 | ((SLOT_VA & 0xFFF) << 10) | (9 << 5) | 9
    out += struct.pack("<II", adrp, add)              # ADRP/ADD X9, slot
    out += struct.pack("<I", 0xF9400129)              # LDR X9, [X9]
    native_va = TRAMP_VA + 24
    off = (native_va - (TRAMP_VA + 12)) >> 2
    out += struct.pack("<I", 0xB4000000 | ((off & 0x7FFFF) << 5) | 9)  # CBZ X9, native
    out += struct.pack("<I", 0xAA0603E3)              # MOV X3, X6
    out += struct.pack("<I", 0xD61F0120)              # BR X9
    out += ENTRY_EXPECT                               # native: replay 3 instructions
    out += struct.pack("<I", encode_b(native_va + 12, ENTRY_VA + 12))
    return bytes(out)


def build_load_dylib_cmd(path: str) -> bytes:
    pb = path.encode("ascii") + b"\0"
    size = (24 + len(pb) + 7) & ~7
    cmd = bytearray(size)
    struct.pack_into("<II", cmd, 0, LC_LOAD_DYLIB, size)
    struct.pack_into("<IIII", cmd, 8, 24, 2, 0x10000, 0x10000)
    cmd[24:24 + len(pb)] = pb
    return bytes(cmd)


def has_load_dylib(raw: bytes, name: str) -> bool:
    ncmds = struct.unpack_from("<I", raw, 16)[0]
    pos = 32
    for _ in range(ncmds):
        cmd, sz = struct.unpack_from("<II", raw, pos)
        if (cmd & 0xFFFFFF) == 0x0C:
            off = struct.unpack_from("<I", raw, pos + 8)[0]
            if raw[pos + off:pos + sz].split(b"\0")[0].decode() == name:
                return True
        pos += sz
    return False


def patch_binary(data: bytearray) -> list[str]:
    logs = []
    if bytes(data[ENTRY_FILE:ENTRY_FILE + 12]) != ENTRY_EXPECT:
        raise RuntimeError("judge entry bytes mismatch (wrong ArcDark build?)")
    if set(data[TRAMP_FILE:TRAMP_FILE + 64]) != {0}:
        raise RuntimeError("trampoline region not zero")
    if set(data[SLOT_FILE:SLOT_FILE + 24]) != {0}:
        raise RuntimeError("slot region not zero")
    tramp = build_trampoline()
    data[TRAMP_FILE:TRAMP_FILE + len(tramp)] = tramp
    data[SLOT_FILE:SLOT_FILE + 24] = struct.pack("<QQQ", 0, ENTRY_VA, 0)
    data[ENTRY_FILE:ENTRY_FILE + 12] = encode_adrp_add_br(ENTRY_VA, TRAMP_VA)
    logs.append(f"entry {ENTRY_VA:#x}: {ENTRY_EXPECT.hex()} -> {encode_adrp_add_br(ENTRY_VA, TRAMP_VA).hex()} (tramp {TRAMP_VA:#x})")
    logs.append(f"trampoline @{TRAMP_VA:#x} ({len(tramp)}B), slot @{SLOT_VA:#x} -> orig={ENTRY_VA:#x}")
    if not has_load_dylib(data, INJECT_NAME):
        ncmds, sizeofcmds = struct.unpack_from("<II", data, 16)
        cmd = build_load_dylib_cmd(INJECT_NAME)
        insert = 32 + sizeofcmds
        if set(data[insert:insert + len(cmd)]) != {0}:
            raise RuntimeError("load command padding not zero")
        data[insert:insert + len(cmd)] = cmd
        struct.pack_into("<II", data, 16, ncmds + 1, sizeofcmds + len(cmd))
        logs.append(f"inserted LC_LOAD_DYLIB {INJECT_NAME} ({len(cmd)}B)")
    else:
        logs.append("LC_LOAD_DYLIB already present")
    return logs


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=r"D:\arctools\ArcDark-7.3.1.ipa")
    ap.add_argument("--dylib", default=r"D:\arctools\_ios\arc_tools_native\out2\libArcToolsNative.dylib")
    ap.add_argument("--out", default=r"D:\arctools\ArcDark-7.3.1-ArcToolsNative-unsigned.ipa")
    args = ap.parse_args()
    base = Path(args.base); out = Path(args.out); dylib = Path(args.dylib)
    t0 = time.time()
    with zipfile.ZipFile(base, "r") as zin:
        exe_name = "Payload/Arc-mobile.app/Arc-mobile"
        raw = bytearray(zin.read(exe_name))
        logs = patch_binary(raw)
        for l in logs:
            print(" ", l)
        pl = plistlib.loads(zin.read("Payload/Arc-mobile.app/Info.plist"))
        pl["CFBundleDisplayName"] = "Arc Dark AT"
        tmp = out.with_suffix(".tmp.ipa")
        with zipfile.ZipFile(tmp, "w", allowZip64=True) as zout:
            for info in zin.infolist():
                n = info.filename
                if "_CodeSignature" in n or "/SC_Info/" in n or n.endswith("/SC_Info") or n.endswith("embedded.mobileprovision") or "archived-expanded-entitlements" in n:
                    continue
                if n == exe_name:
                    data = bytes(raw)
                elif n == "Payload/Arc-mobile.app/Info.plist":
                    data = plistlib.dumps(pl, fmt=plistlib.FMT_XML, sort_keys=False)
                else:
                    data = zin.read(n)
                # Reuse ZipInfo (keeps order/date), let zipfile recompress with original method.
                zout.writestr(info, data)
            zi = zipfile.ZipInfo("Payload/Arc-mobile.app/Frameworks/libArcToolsNative.dylib", date_time=(2026, 12, 20, 17, 30, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = (0o100755 & 0xFFFF) << 16
            zout.writestr(zi, dylib.read_bytes())
    if out.exists():
        out.unlink()
    tmp.replace(out)
    h = hashlib.sha256()
    with out.open("rb") as f:
        while True:
            b = f.read(4 * 1024 * 1024)
            if not b:
                break
            h.update(b)
    print(f"built {out} ({out.stat().st_size:,} bytes) in {time.time()-t0:.1f}s sha256={h.hexdigest()}")
    with zipfile.ZipFile(out) as z:
        print("entries", len(z.namelist()), "testzip", z.testzip())
        exe = z.read(exe_name)
        print("entry bytes", exe[ENTRY_FILE:ENTRY_FILE + 12].hex())
        print("tramp bytes", exe[TRAMP_FILE:TRAMP_FILE + 40].hex())
        print("slot", struct.unpack_from("<QQQ", exe, SLOT_FILE))
        print("dylib", z.getinfo("Payload/Arc-mobile.app/Frameworks/libArcToolsNative.dylib").file_size)
        p = plistlib.loads(z.read("Payload/Arc-mobile.app/Info.plist"))
        print("plist", p["CFBundleIdentifier"], p["CFBundleDisplayName"], p["CFBundleShortVersionString"])


if __name__ == "__main__":
    main()
