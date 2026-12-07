#!/usr/bin/env python3
# Renames the static Newsreader instance that fontTools' instancer cuts from Google Fonts' variable file, so the share previews'
# Newsreader-SemiBold.ttf does not claim to be the variable font's regular 16 pt instance (assets/og/README.md, "Why Newsreader is an
# instance"; SPEC section 7 "Share previews"). New for this project; Cyber has no counterpart.
#
#   python3 -m fontTools.varLib.instancer 'Newsreader[opsz,wght].ttf' wght=600 opsz=48 --no-recalc-timestamp -o inst.ttf
#   python3 assets/og/setnames.py inst.ttf Newsreader-SemiBold.ttf
#
# It opens the font without touching its timestamp, drops the name records 16, 17, 18 and 25 (the typographic names and the variations
# PostScript prefix) and every record from 256 up (the axes' names), sets names 1 to 4 and 6 in the Windows (3, 1, 0x409) and Macintosh
# (1, 0, 0) records, deletes the STAT table (it still lists the two pinned axes) and saves. Run on its own output it changes nothing, so
# tests/site-og.test.tsx runs it over the committed font when python3 and fontTools are present. Needs fontTools (README.md names the version).
import sys

from fontTools.ttLib import TTFont

# name ID -> value: the family, the subfamily, the unique ID, the full name and the PostScript name of the weight 600 instance.
NAMES = {
    1: "Newsreader",
    2: "SemiBold",
    3: "1.003;PROD;Newsreader-SemiBold",
    4: "Newsreader SemiBold",
    6: "Newsreader-SemiBold",
}
# The records dropped: the typographic family, subfamily and full name, the variations PostScript prefix (and, below, every axis name).
DROPPED = (16, 17, 18, 25)
FIRST_AXIS_NAME = 256


def main(argv):
    if len(argv) != 3:
        print("Usage: python3 setnames.py INSTANCE.ttf OUT.ttf", file=sys.stderr)
        return 2
    source, target = argv[1], argv[2]
    font = TTFont(source, recalcTimestamp=False)
    table = font["name"]
    table.names = [n for n in table.names if n.nameID not in DROPPED and n.nameID < FIRST_AXIS_NAME]
    for name_id, value in NAMES.items():
        table.setName(value, name_id, 3, 1, 0x409)
        table.setName(value, name_id, 1, 0, 0)
    if "STAT" in font:
        del font["STAT"]
    font.save(target)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
