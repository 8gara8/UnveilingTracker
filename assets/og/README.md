# Share-preview fonts

The two fonts the share previews draw with (SPEC section 7 "Share previews"; `app/og/card.tsx` reads them with `readFile`, so the build
fetches nothing for them). Both are under the SIL Open Font License 1.1, whose text sits beside each font.

| File | What it is | Licence text |
|---|---|---|
| `Newsreader-SemiBold.ttf` | Newsreader at weight 600 and optical size 48, a static instance made from Google Fonts' variable file | `OFL-Newsreader.txt` |
| `IBMPlexMono-Medium.ttf` | IBM Plex Mono Medium (weight 500), exactly as Google Fonts ships it | `OFL-IBMPlexMono.txt` |

`setnames.py` is not a font: it is the renaming step that makes the Newsreader file from the instance (below).

## Where they came from

Google Fonts' repository, google/fonts, at commit `4662aa00aa3cbe69de11428b65ead922c2ab9683` (the tip of `main` on 2026-12-06, read with
`git ls-remote https://github.com/google/fonts.git refs/heads/main`). Each file was fetched through raw.githubusercontent.com at that commit:

- `https://raw.githubusercontent.com/google/fonts/4662aa00aa3cbe69de11428b65ead922c2ab9683/ofl/newsreader/Newsreader%5Bopsz,wght%5D.ttf`
  (variable, axes `wght` 200 to 800 and `opsz` 6 to 72; sha256 `8a08d13f8a6c0d51be379a60af84f945f65369a67e509ee3c3bdcc421254d7c1`)
- `https://raw.githubusercontent.com/google/fonts/4662aa00aa3cbe69de11428b65ead922c2ab9683/ofl/newsreader/OFL.txt`
- `https://raw.githubusercontent.com/google/fonts/4662aa00aa3cbe69de11428b65ead922c2ab9683/ofl/ibmplexmono/IBMPlexMono-Medium.ttf`
  (static, copied unchanged; sha256 `a9b4c49bb299e05b5f6c481e7fb5e78943d2793249a0c8874ab574a2d1ea6755`)
- `https://raw.githubusercontent.com/google/fonts/4662aa00aa3cbe69de11428b65ead922c2ab9683/ofl/ibmplexmono/OFL.txt`

## Why Newsreader is an instance

Google Fonts has no static Newsreader, only the variable file, and the renderer behind `next/og` (satori) may not take a variable font. So
the weight 600 instance was cut with fontTools 4.69.1 (`pip install fonttools==4.69.1`), then renamed so its name table does not claim to be
the variable font's regular instance. With the variable file above in the working folder and the repository root as its parent:

```
python3 -m fontTools.varLib.instancer 'Newsreader[opsz,wght].ttf' wght=600 opsz=48 --no-recalc-timestamp -o inst.ttf
python3 assets/og/setnames.py inst.ttf Newsreader-SemiBold.ttf
sha256sum Newsreader-SemiBold.ttf
```

`setnames.py` (committed beside the fonts) opens the instance with `TTFont(path, recalcTimestamp=False)`, removes the name records 16, 17, 18,
25 and every one from 256 up (the axes' names), sets the names 1 to 4 and 6 to "Newsreader", "SemiBold", "1.003;PROD;Newsreader-SemiBold",
"Newsreader SemiBold" and "Newsreader-SemiBold" in both the Windows (3, 1, 0x409) and the Macintosh (1, 0, 0) records, deletes the `STAT` table
(it still lists the two pinned axes) and saves. Run twice, the two commands give a byte-identical file (sha256
`24a80fe8cb83f3f87d83a4abcaf03657812e79636af141620ef871fc037b07ed`, the committed file's). Run on that committed file, `setnames.py` changes
nothing, which `tests/site-og.test.tsx` checks when python3 and fontTools are present. The optical size 48 suits the wordmark, which the
previews draw at 56 px. Newsreader's licence names no Reserved Font Name, so the modified file keeps the name "Newsreader". IBM Plex Mono's does
(Plex), which is why that file is not changed at all.

## What the fonts cover, and what they do not

The wordmark and the dates use letters and digits that both fonts hold. IBM Plex Mono Medium has no U+25CF or U+25CB (the pips' circles), so the
previews draw each pip as a shape and not as a character. Only these two weights are committed, so the wordmark is upright: the masthead's
italic first word is not carried into the previews.
