"""Prepare curated Windows Taiwanese CJK fonts as standalone .ttf files for ONLYOFFICE.

ONLYOFFICE Web Canvas (sdkjs) requires standalone .ttf/.otf files; Windows .ttc
TrueType Collections (msjh.ttc, mingliu.ttc, msyh.ttc) must be unpacked to .ttf
so glyph indices render crisply without tofu boxes.
"""

from __future__ import annotations

import pathlib
import shutil
import struct
import sys

WANTED_FONTS = (
    # Taiwanese Traditional Chinese fonts
    "kaiu.ttf",
    "msjh.ttc",
    "msjhbd.ttc",
    "msjhl.ttc",
    "mingliu.ttc",
    "mingliub.ttc",
    "msyh.ttc",
    "msyhbd.ttc",
    # Core Microsoft Office Latin fonts (for exact mixed CJK/Latin metrics & kerning)
    "arial.ttf",
    "arialbd.ttf",
    "ariali.ttf",
    "arialbi.ttf",
    "calibri.ttf",
    "calibrib.ttf",
    "calibrii.ttf",
    "segoeui.ttf",
    "segoeuib.ttf",
    "times.ttf",
    "timesbd.ttf",
    "Aptos.ttf",
    "Aptos-Bold.ttf",
    "Aptos-Display.ttf",
)


def unpack_ttc_primary_ttf(ttc_path: pathlib.Path, out_ttf: pathlib.Path) -> bool:
    data = ttc_path.read_bytes()
    if data[:4] != b"ttcf":
        return False
    num_fonts = struct.unpack(">I", data[8:12])[0]
    if num_fonts < 1:
        return False
    offsets = struct.unpack(f">{num_fonts}I", data[12 : 12 + 4 * num_fonts])
    off = offsets[0]
    sfnt_ver, num_tables, sr, es, rs = struct.unpack(">IHHHH", data[off : off + 12])
    records: list[tuple[bytes, int, int, int]] = []
    pos = off + 12
    for _ in range(num_tables):
        t_tag, checksum, t_off, t_len = struct.unpack(">4sIII", data[pos : pos + 16])
        records.append((t_tag, checksum, t_off, t_len))
        pos += 16

    out = bytearray()
    out += struct.pack(">IHHHH", sfnt_ver, num_tables, sr, es, rs)
    new_off = 12 + num_tables * 16
    table_blobs: list[bytes] = []
    for t_tag, checksum, t_off, t_len in records:
        out += struct.pack(">4sIII", t_tag, checksum, new_off, t_len)
        blob = data[t_off : t_off + t_len]
        pad = (4 - (t_len % 4)) % 4
        table_blobs.append(blob + b"\x00" * pad)
        new_off += t_len + pad
    for b in table_blobs:
        out += b
    out_ttf.write_bytes(bytes(out))
    return True


def main() -> int:
    root = pathlib.Path(__file__).resolve().parent.parent
    out_dir = root / ".onlyoffice-fonts"
    out_dir.mkdir(parents=True, exist_ok=True)
    win_fonts = pathlib.Path(r"C:\Windows\Fonts")
    if not win_fonts.is_dir():
        print("Windows Fonts directory not found; skipping.")
        return 0

    for name in WANTED_FONTS:
        src = win_fonts / name
        if not src.is_file():
            continue
        target = out_dir / (src.stem + ".ttf")
        if target.is_file():
            continue
        if src.suffix.lower() == ".ttc":
            if unpack_ttc_primary_ttf(src, target):
                print(f"Unpacked {name} -> {target.name}")
        else:
            shutil.copy2(src, target)
            print(f"Copied {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
