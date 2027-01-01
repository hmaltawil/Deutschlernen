#!/usr/bin/env python3
"""Build the extra collections from the finished deck: grammar practice, topics and A1–B2.

Reads public/deck/level-NN.json and public/deck/words/level-NN.json (run build_deck.py,
fetch_audio.py and build_words.py first) and writes:

  public/deck/collections/index.json    names, levels and sizes (small; loaded by the Practice pages)
  public/deck/collections/cefr.json     {"a1": {level: [sentence ids]}, …}
  public/deck/collections/topics.json   {"food": {level: [sentence ids]}, …}
  public/deck/collections/grammar-NNN.json   exercises with their own gap (see src/lib/collections.ts)

Topics and A1–B2 are lists of deck sentences: playing one counts for its level as usual.
Grammar exercises move the gap to another word, so they have their own ids and progress.

Run: python3 scripts/build_collections.py [--report]      Stdlib only; deterministic.
"""
from __future__ import annotations

import argparse
import collections
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_deck import KONJ2, grammar_points  # noqa: E402
from build_grammar import TOPICS as GRAMMAR, Lexicon, Sentence, rules  # noqa: E402
from topics import EXCEPT, TOPICS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DECK = ROOT / "public" / "deck"
OUT = DECK / "collections"
PER_TOPIC = 300          # exercises per grammar topic
ID_BASE = 1_000_000_000  # exercise id = grammar topic number * ID_BASE + sentence id
CEFR = ["A1", "A2", "B1", "B2"]

# estimated level: rank of the word's most common form, and words per sentence (upper limits for A1, A2, B1, B2)
RANKS = [1000, 2400, 5000, 11000]
WORDS = [8, 12, 17, 99]
# simple past that is taught from the start
EARLY_PAST = {"war", "waren", "warst", "hatte", "hatten", "hattest", "konnte", "konnten", "wollte", "wollten", "musste", "mussten", "durfte", "sollte", "sollten", "möchte", "möchten", "möchtest"}


def write(path: Path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def load():
    manifest = json.loads((DECK / "manifest.json").read_text("utf-8"))
    items, words = [], {}
    for l in manifest["levels"]:
        for it in json.loads((DECK / l["file"]).read_text("utf-8")):
            it["lv"] = l["n"]
            items.append(it)
        words.update(json.loads((DECK / "words" / l["file"]).read_text("utf-8")))
    return items, words


def cefr_levels(items, words, lx):
    """Estimated level per sentence: 0–3 = A1–B2, 4 = harder."""
    best: dict[str, int] = {}
    for it in items:
        w = words.get(str(it["id"]))
        for k in {it["a"].lower(), *([w["l"].lower()] if w else [])}:
            best[k] = min(best.get(k, 99999), it["r"])
    out = {}
    for it in items:
        w = words.get(str(it["id"]))
        r = min(it["r"], best[w["l"].lower()] if w else 99999)
        if w and w.get("parts"):  # compounds of common words are easier than their own rank
            r = min(r, int(1.5 * max(best.get(p.lower(), 30000) for p, _ in w["parts"])))
        s = Sentence(it)
        tags = set(grammar_points(it["de"], s.low)[1])
        if s.low[0] in ("sei", "seien"):
            tags.discard("konj1")  # command: Sei nicht so laut!
        vocab = sum(r > x for x in RANKS)
        length = sum(len(s.t) > x for x in WORDS)
        past = any(f.startswith("past tense") and "past participle" not in f for x in s.set - EARLY_PAST - KONJ2 for _, f in lx.verb.get(x, ()))
        grammar = 3 if "konj1" in tags or s.set & {"deren", "dessen", "solle", "habe er"} else 2 if tags - {"clause"} else 1 if tags or past or "des" in s.set else 0
        out[it["id"]] = max(vocab, length, grammar)
    return out


def topic_of(words_of, w, a):
    """Topics of a missing word: from its base form, or the last part of a compound."""
    hit = set()
    cand = {a} if not w else {w["l"], a} if w["p"] in ("noun", "name") else {w["l"]}
    for name, (full, tails) in words_of.items():
        if cand & full:
            hit.add(name)
        elif w and w["p"] == "noun" and w.get("parts") and w["parts"][-1][0] in tails:
            hit.add(name)
    return hit


def topics(items, words):
    words_of = {}
    for _, name, _, text, no_compound in TOPICS:
        full = set(text.split()) - set(EXCEPT.get(name, "").split())
        tails = {x for x in full if x[0].isupper() and len(x) > 2} - set(no_compound.split())
        words_of[name] = (full, tails if name != "slang" else set())
    out = collections.defaultdict(list)
    for it in items:
        for name in topic_of(words_of, words.get(str(it["id"])), it["a"]):
            out[name].append(it)
    return out


def grammar(items, lx, level):
    found = collections.defaultdict(list)
    for it in items:
        s = Sentence(it)
        for num, i, wrong, note, base, key in rules(s, lx):
            found[num].append((s, i, wrong, note, base, key))
    used = collections.Counter()
    out = {}
    for num, name, title, lv, about in GRAMMAR:
        groups = collections.defaultdict(list)
        for x in found[num]:
            groups[x[5]].append(x)
        target = CEFR.index(lv)
        for g in groups.values():
            # sentences at or below the topic's own level first, native recordings, and ones no other topic uses
            g.sort(key=lambda x: (max(0, level[x[0].it["id"]] - target) * 12 + x[0].it["lv"] * 0.5 - (6 if "au" in x[0].it else 0) + 8 * used[x[0].it["id"]], x[0].it["id"]))
        picked, seen = [], set()
        order = sorted(groups, key=lambda k: (-len(groups[k]), k))
        while len(picked) < PER_TOPIC and any(groups.values()):
            for k in order:  # one from each group in turn, so no answer dominates
                while groups[k]:
                    x = groups[k].pop(0)
                    if x[0].it["id"] not in seen:
                        seen.add(x[0].it["id"])
                        picked.append(x)
                        break
                if len(picked) >= PER_TOPIC:
                    break
        for x in picked:
            used[x[0].it["id"]] += 1
        # easy to hard, mixed within small steps
        rng = random.Random(num)
        picked.sort(key=lambda x: (level[x[0].it["id"]], x[0].it["lv"] // 4, rng.random()))
        rows = []
        for s, i, wrong, note, base, _ in picked:
            it, a = s.it, s.t[i]
            cap = a[0].isupper()
            d = [x[0].upper() + x[1:] if cap else x for x in wrong]
            assert len({a.lower(), *(x.lower() for x in d)}) == 4, (num, it["de"], a, d)
            row = {"id": num * ID_BASE + it["id"], "sid": it["id"], "al": it["lv"], "de": it["de"], "c": [s.s[i], s.e[i]], "a": a, "en": it["en"], "d": d, "n": note}
            if base:
                row["b"] = base
            for k in ("au", "ap"):
                if k in it:
                    row[k] = it[k]
            rows.append(row)
        out[num] = (name, title, lv, about, rows)
    return out


def by_level(items):
    out = collections.defaultdict(list)
    for it in items:
        out[it["lv"]].append(it["id"])
    return {str(k): v for k, v in sorted(out.items())}


def retire(now: set[int], before: set[int]):
    """Exercises that were published and are gone: their progress must not count as due (manifest `retired`)."""
    mf = DECK / "manifest.json"
    manifest = json.loads(mf.read_text("utf-8"))
    manifest["retired"] = sorted((set(manifest.get("retired", [])) | before) - now)
    mf.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), "utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true", help="print sizes and random samples")
    args = ap.parse_args()
    items, words = load()
    lx = Lexicon((it["a"], words[str(it["id"])]) for it in items if str(it["id"]) in words)
    level = cefr_levels(items, words, lx)
    themed = topics(items, words)
    gram = grammar(items, lx, level)

    OUT.mkdir(parents=True, exist_ok=True)
    before = {r["id"] for old in OUT.glob("grammar-*.json") for r in json.loads(old.read_text("utf-8"))}
    retire({r["id"] for *_, rows in gram.values() for r in rows}, before)
    for old in OUT.glob("*.json"):
        old.unlink()
    cefr = {c.lower(): [it for it in items if level[it["id"]] == i] for i, c in enumerate(CEFR)}
    write(OUT / "cefr.json", {k: by_level(v) for k, v in cefr.items()})
    write(OUT / "topics.json", {name: by_level(themed[name]) for _, name, *_ in TOPICS})
    for num, (_, _, _, _, rows) in gram.items():
        write(OUT / f"grammar-{num}.json", rows)
    write(OUT / "index.json", {
        "cefr": [{"id": k, "title": k.upper(), "count": len(v)} for k, v in cefr.items()],
        "topics": [{"id": name, "title": title, "count": len(themed[name])} for _, name, title, *_ in TOPICS],
        "grammar": [{"id": name, "n": num, "title": title, "level": lv, "about": about, "count": len(rows)} for num, (name, title, lv, about, rows) in gram.items()],
    })
    size = sum(p.stat().st_size for p in OUT.glob("*.json"))
    print(f"collections: {len(gram)} grammar topics ({sum(len(g[4]) for g in gram.values()):,} exercises), {len(TOPICS)} topics, {len(CEFR)} levels, {size / 1e6:.1f} MB", file=sys.stderr)

    if args.report:
        rng = random.Random(7)
        print("A1–B2:", {k: len(v) for k, v in cefr.items()}, "harder:", sum(1 for v in level.values() if v > 3))
        for k, v in cefr.items():
            print(f"\n{k}")
            for it in rng.sample(v, 8):
                print(f"  {it['de']}  [{it['a']}]")
        for _, name, title, *_ in TOPICS:
            ws = collections.Counter((words.get(str(it["id"])) or {"l": it["a"]})["l"] for it in themed[name])
            print(f"\n{title}: {len(themed[name])} sentences, {len(ws)} words: {', '.join(rng.sample(sorted(ws), min(40, len(ws))))}")
        for name, title, lv, _, rows in gram.values():
            print(f"\n{title} ({lv}): {len(rows)}, {sum('au' in r for r in rows)} recorded, answers {collections.Counter(r['a'].lower() for r in rows).most_common(8)}")
            for r in rng.sample(rows, 6):
                print(f"  {r['de'][:r['c'][0]]}[{r['a']}]{r['de'][r['c'][1]:]} | {' / '.join(r['d'])} | {r['n']} | {r['en']}")


if __name__ == "__main__":
    main()
