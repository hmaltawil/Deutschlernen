#!/usr/bin/env python3
"""Choose the three wrong options of every sentence: the same kind of word as the answer.

Runs after build_words.py and rewrites only the `d` field in public/deck/level-NN.json.
Options come from the deck's own missing words, because their word type is known
(public/deck/words/), so every option also has a meaning to show.

An option has, as far as possible, the answer's word type, form ("past tense · ich, er/sie/es",
"with the ending -en", plural, …) and, for nouns, gender; then a similar rarity and length.
Left out: words whose meaning appears in the sentence's translation or overlaps with the
answer's meaning (they could be right too), other forms of the same word, words already in
the sentence, and look-alikes that start with the same four letters.

Run:  python3 scripts/build_choices.py [--report]
Stdlib only, no downloads; the same input always gives the same options.
"""
from __future__ import annotations

import argparse
import bisect
import collections
import json
import random
import re
from pathlib import Path

from build_words import tokens

ROOT = Path(__file__).resolve().parent.parent
DECK = ROOT / "public" / "deck"
SEED = 20270101
WORD_RE = re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")
ZU_INF_RE = re.compile(r"^(?:ab|an|auf|aus|bei|da\w*|durch|ein|fertig|fest|fort|heim|her\w*|hin\w*|kennen|los|mit|nach|nieder|"
                       r"sauber|statt|teil|um|unter|vor\w*|weg|weiter|wieder|zu\w*|zurück|zusammen|über\w*)zu\w+n$")
# never offered as a wrong option
RUDE = {"titten", "scheiße", "scheiß", "arschloch", "arsch", "ficken", "fick", "fotze", "hure", "schlampe", "nutte", "kacke", "pisse", "wichser"}
# small word classes: every word of the English sentence counts, also "to", "in", "the"
CLOSED = {"preposition", "pronoun", "determiner", "article", "conjunction", "contraction", "particle"}


def gloss_words(info: dict) -> set[str]:
    m = info.get("m") or ""
    return set(re.findall(r"[a-z]+", m.lower())) if info["p"] in CLOSED else tokens(m)


def features(item: dict, info: dict | None) -> tuple[str, str, str]:
    """(word type, form, gender)"""
    a = item["a"]
    if not info:
        if ZU_INF_RE.match(a.lower()):
            return "verb", "zu-infinitive", ""
        return ("noun" if a[0].isupper() and item["c"][0] > 0 else "other"), "", ""
    pos, form = info["p"], info.get("f") or ""
    if pos == "noun" and not form and info.get("pl") == a:
        form = "plural"
    return pos, form, info.get("g") or ""


class Pool:
    def __init__(self, words: list[dict]):
        self.words = sorted(words, key=lambda w: (w["r"], w["lw"]))
        self.ranks = [w["r"] for w in self.words]

    def near(self, r: int, width: int) -> list[dict]:
        return self.words[bisect.bisect_left(self.ranks, r - width): bisect.bisect_right(self.ranks, r + width)]


def build(levels: dict[int, list[dict]], infos: dict[str, dict]):
    groups: dict[tuple, dict[str, dict]] = collections.defaultdict(dict)
    for items in levels.values():
        for it in items:
            info = infos.get(str(it["id"]))
            lw = it["a"].lower()
            if lw in RUDE or len(lw) < 2:
                continue
            pos, form, gender = features(it, info)
            if pos == "other":
                continue
            w = {"lw": lw, "r": it["r"], "lemma": (info or {}).get("l", lw).lower(), "gloss": gloss_words(info) if info else set()}
            for key in ((pos, form, gender), (pos, form), (pos,)):
                groups[key].setdefault(lw, w)
    pools = {k: Pool(list(v.values())) for k, v in groups.items()}

    def pick(it: dict) -> tuple[list[str], int]:
        info = infos.get(str(it["id"]))
        pos, form, gender = features(it, info)
        lw = it["a"].lower()
        if pos == "other":
            return it["d"], 3
        in_sentence = {w.lower() for w in WORD_RE.findall(it["de"])}
        lemma = (info or {}).get("l", lw).lower()
        own = gloss_words(info) if info else set()
        en = set(re.findall(r"[a-z]+", it["en"].lower())) | tokens(it["en"])
        rng = random.Random(SEED + it["id"])
        tol = max(3, len(lw) // 3)
        chosen: list[dict] = []
        worst = 0
        for loose, key in enumerate(((pos, form, gender), (pos, form), (pos,))):
            pool = pools.get(key)
            if not pool:
                continue
            for width, t in ((max(150, it["r"] // 6), tol), (max(500, it["r"] // 3), tol), (max(2000, it["r"]), tol * 2), (60000, 99)):
                opts = [
                    w for w in pool.near(it["r"], width)
                    if w["lw"] != lw and w["lw"] not in in_sentence and w["lemma"] != lemma
                    and abs(len(w["lw"]) - len(lw)) <= t
                    and w["lw"][:4] != lw[:4]
                    and not (w["gloss"] & en) and not (w["gloss"] & own)
                    and all(w["lw"] != c["lw"] and w["lemma"] != c["lemma"] for c in chosen)
                ]
                rng.shuffle(opts)
                for w in opts:
                    if len(chosen) == 3:
                        break
                    if all(w["lemma"] != c["lemma"] for c in chosen):
                        chosen.append(w)
                        worst = loose
                if len(chosen) == 3:
                    break
            if len(chosen) == 3:
                break
        out = [w["lw"] for w in chosen]
        for old in it["d"]:  # tiny word classes: fill up with the earlier options
            if len(out) < 3 and old.lower() not in out:
                out.append(old.lower())
                worst = 3
        if it["a"][0].isupper():
            out = [w[0].upper() + w[1:] for w in out]
        return out, worst

    return pick


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true")
    args = ap.parse_args()
    files = sorted(DECK.glob("level-*.json"))
    levels = {int(f.stem[-2:]): json.loads(f.read_text(encoding="utf-8")) for f in files}
    infos: dict[str, dict] = {}
    for f in sorted((DECK / "words").glob("level-*.json")):
        infos.update(json.loads(f.read_text(encoding="utf-8")))
    pick = build(levels, infos)
    fit = collections.Counter()
    samples = []
    for n, items in levels.items():
        new = [pick(it) for it in items]
        for it, (d, worst) in zip(items, new):
            assert len(d) == 3 and len({x.lower() for x in d} | {it["a"].lower()}) == 4, (it, d)
            fit[(n - 1) // 5, worst] += 1
            samples.append((n, it, d, worst))
        for it, (d, _) in zip(items, new):
            it["d"] = d
        (DECK / f"level-{n:02d}.json").write_text(json.dumps(items, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if args.report:
        print("levels | same type+form+gender | same type+form | same type | old options")
        for b in range(6):
            tot = sum(fit[b, w] for w in range(4))
            print(f"{b * 5 + 1:>2}–{b * 5 + 5:<2} | " + " | ".join(f"{100 * fit[b, w] / tot:5.1f}%" for w in range(4)))
        for n, it, d, worst in random.Random(7).sample(samples, 60):
            s, e = it["c"]
            print(f"{n:>2} {worst} {it['de'][:s]}[{it['a']}]{it['de'][e:]} ({it['en']}) → {', '.join(d)}")


if __name__ == "__main__":
    main()
