#!/usr/bin/env python3
"""Apply the reviewed content fixes (data/fixes/level-NN.json) to the deck. Run before build_choices.py,
which then keeps the `also` words out of the wrong options.

Each fix: {"<sentence id>": {"was": German before, "de"?: German after, "en"?: new translation,
"also"?: [other words that are just as right in the gap], "retire"?: why it leaves the deck}}.
Safe to run again. Retired sentences leave the level file; their ids go to the manifest (`retired`),
so progress on them stays stored but isn't counted. A sentence with a recording may only change in
punctuation, spaces and capitals: the audio can't change with it.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DECK = ROOT / "public/deck"


def letters(s):
    return re.sub(r"[\W_]+", "", s).casefold()


def apply_level(items, fixes, retired, n):
    by = {it["id"]: it for it in items}
    for key, fix in fixes.items():
        sid = int(key)
        it = by.get(sid)
        where = f"level {n}, sentence {sid}"
        if it is None:
            if fix.get("retire") and sid in retired:
                continue
            raise SystemExit(f"{where}: not in this level")
        if it["de"] not in (fix["was"], fix.get("de")):
            raise SystemExit(f"{where}: the German is {it['de']!r}, expected {fix['was']!r}")
        if fix.get("retire"):
            retired.add(sid)
            continue
        new = fix.get("de")
        if new and it["de"] != new:
            if it.get("au") and letters(new) != letters(it["de"]):
                raise SystemExit(f"{where}: has a recording, only punctuation and capitals may change")
            word = re.compile(rf"(?<!\w){re.escape(it['a'])}(?!\w)", re.I)
            nth = len(word.findall(it["de"][: it["c"][0]]))
            spots = [m.span() for m in word.finditer(new)]
            if len(spots) <= nth:
                raise SystemExit(f"{where}: the missing word {it['a']!r} is gone")
            it["de"], it["c"] = new, list(spots[nth])
            it["a"] = new[slice(*it["c"])]
        if fix.get("en"):
            it["en"] = fix["en"]
        if fix.get("also"):
            also = [w for w in fix["also"] if w.lower() != it["a"].lower()]
            it["also"] = also
    return [it for it in items if it["id"] not in retired]


def main():
    mf = DECK / "manifest.json"
    manifest = json.loads(mf.read_text("utf-8"))
    retired = set(manifest.get("retired", []))
    done = 0
    for lv in manifest["levels"]:
        fx = ROOT / f"data/fixes/level-{lv['n']:02d}.json"
        if not fx.exists():
            continue
        f = DECK / lv["file"]
        fixes = json.loads(fx.read_text("utf-8"))
        items = apply_level(json.loads(f.read_text("utf-8")), fixes, retired, lv["n"])
        f.write_text(json.dumps(items, ensure_ascii=False, separators=(",", ":")), "utf-8")
        lv["count"], lv["audio"] = len(items), sum(1 for it in items if it.get("au"))
        done += len(fixes)
    manifest["total"] = sum(lv["count"] for lv in manifest["levels"])
    manifest["audio"] = sum(lv["audio"] for lv in manifest["levels"])
    manifest["words"] = len({it["a"].lower() for lv in manifest["levels"] for it in json.loads((DECK / lv["file"]).read_text("utf-8"))})
    if retired:
        manifest["retired"] = sorted(retired)
    mf.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), "utf-8")
    print(f"{done} fixes applied, {len(retired)} sentences retired, {manifest['total']} left")


if __name__ == "__main__":
    main()
