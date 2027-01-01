#!/usr/bin/env python3
"""Build public/deck/glossary.json: the meaning of (nearly) every word in the deck's sentences.

The app shows it when you tap a word. It needs no download: it re-uses the word info that
build_words.py made for the missing words (public/deck/words/, Wiktionary, CC BY-SA 4.0), because
almost every word of a sentence is the missing word of some other sentence. On top of that:

  * forms worked out with regular endings (läufst, großem, Hauses) from base forms already known
  * scripts/glossary_extra.tsv: hand-written entries, mostly small words (mit, dem, doch).
    These replace everything else known about that form. Columns, separated by tabs:
    form(s, separated by ", ") | base form (nouns: "der Hund, die Hunde") | part of speech | meaning | form description.
    "@word | part of speech | meaning" only replaces the meaning of a base form.

Output: {"e": [entry, …], "f": {form: [[entry index, form description?], …]}}
where an entry has the fields of WordInfo in src/lib/words.ts (l, p, g, pl, vf, m, parts).

Run:  python3 scripts/build_glossary.py [--report]     (again after build_words.py or build_deck.py)
"""
from __future__ import annotations

import argparse
import collections
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DECK = ROOT / "public" / "deck"
EXTRA = ROOT / "scripts" / "glossary_extra.tsv"
WORD = re.compile(r"[^\W\d_]+(?:[-'’][^\W\d_]+)*")  # same as WORD_RE in src/lib/glossary.ts
GENDER = {"der": "m", "die": "f", "das": "n"}
ENDINGS = ("en", "em", "er", "es", "e")
LINKS = ("", "s", "es", "n", "en", "e", "er")  # "Arbeit-s-platz", "Sonne-n-schein"

# mein, dein, … and dieser, jeder, …: the ending tells the case and gender of the noun that follows
OWNERS = {"mein": "my", "dein": "your (one person you call du)", "sein": "his, its", "ihr": "her; their",
          "Ihr": "your (formal)", "unser": "our", "euer": "your (several people you call ihr)",
          "kein": "no, not a, not any", "ein": "a, an"}
POINTERS = {"dies": "this, these", "jed": "every, each", "jen": "that, those", "welch": "which, what",
            "manch": "some, many a", "solch": "such"}
OWNER_ENDINGS = {"": "before a masculine subject or a neuter noun", "e": "before a feminine or plural noun",
                 "en": "before a masculine object (accusative) or a dative plural",
                 "em": "dative, before a masculine or neuter noun",
                 "er": "dative or genitive, before a feminine noun; also genitive plural",
                 "es": "genitive, before a masculine or neuter noun"}


def low(w: str) -> str:
    return w[0].lower() + w[1:]


class Glossary:
    def __init__(self) -> None:
        self.entries: dict[tuple, dict] = {}  # (lemma, pos, gender) → entry
        self.meanings: dict[tuple, collections.Counter] = collections.defaultdict(collections.Counter)
        self.forms: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)

    def add(self, form: str, w: dict, n: int = 1) -> None:
        # verbs/adjectives used as nouns keep their own entry (the description belongs to the form)
        key = (w["l"], w["p"], w.get("g"))
        self.entries.setdefault(key, {k: v for k, v in w.items() if k not in ("f", "m")})
        if w.get("m"):
            self.meanings[key][w["m"]] += n
        self.forms[form][(key, w.get("f"))] += n

    def meaning(self, key: tuple) -> str | None:
        """The different meanings seen for a word, most often used first, without repeats."""
        out: list[str] = []
        for m, _ in self.meanings[key].most_common():
            for part in m.split("; "):
                if out and re.match(r"(verbal noun|gerund|agent noun|alternative form) of ", part):
                    continue
                if part.count("“") != part.count("”") or part.count("(") != part.count(")"):
                    continue  # cut off in the middle of a quotation
                if part not in out and len("; ".join([*out, part])) <= 80:
                    out.append(part)
        if not out and self.meanings[key]:
            out = [re.sub(r"[()“”]", "", self.meanings[key].most_common(1)[0][0]).strip()]
        return "; ".join(out[:4]) or None


def short(m: str | None) -> str | None:
    return m and m.split("; ")[0]


def derived(g: Glossary):
    """Regular forms of every known base form: form → [(key, description)]."""
    out: dict[str, list] = collections.defaultdict(list)

    def put(form, key, desc):
        if (key, desc) not in out[form]:
            out[form].append((key, desc))

    for key, e in g.entries.items():
        l, p, _ = key
        if " " in l:
            continue
        if p == "noun":
            if "parts" not in e and any(d and "used as a noun" in d for f in g.forms.get(l, {}) for d in [f[1]]):
                continue
            put(l, key, None)
            pl = e.get("pl")
            if pl:
                put(pl, key, "plural")
                if not pl.endswith(("n", "s")):
                    put(pl + "n", key, "dative plural")
            if e.get("g") in ("m", "n"):
                put(l + "s", key, "genitive")
                put(l + "es", key, "genitive")
                if l.endswith("s"):
                    put(l + "ses", key, "genitive")
        elif p in ("adjective", "number"):
            put(l, key, None)
            stems = {l, l[:-1] if l.endswith("e") else l}
            if l.endswith(("el", "er")):
                stems.add(l[:-2] + l[-1])  # dunkel → dunkle, teuer → teure
            if l == "hoch":
                stems.add("hoh")
            for s in stems:
                for end in ENDINGS:
                    put(s + end, key, f"with the ending -{end}")
                    put(s + "er" + end, key, f"comparative with the ending -{end}")
                    put(s + "st" + end, key, f"superlative with the ending -{end}")
                    put(s + "est" + end, key, f"superlative with the ending -{end}")
                put(s + "er", key, "comparative")
        elif p == "verb":
            put(l, key, None)
            if not l.endswith("n"):
                continue
            part = None  # separable: holte ab → ab
            vf = e.get("vf")
            if vf and " " in vf[0]:
                part = vf[0].split(" ")[-1]
            base = l[len(part):] if part and l.startswith(part) else l
            stem = base[:-2] if base.endswith("en") else base[:-1]
            es = "e" if stem.endswith(("t", "d")) or re.search(r"[^aeiouäöülrh][mn]$", stem) else ""
            pre = part or ""
            present = [(stem + "e", "ich"), (stem + es + "st", "du"), (stem + es + "t", "er/sie/es, ihr")]
            if stem.endswith(("s", "ß", "z", "x")):
                present.append((stem + "t", "du, er/sie/es, ihr"))
            if base.endswith("eln"):
                present.append((stem[:-2] + "le", "ich"))
            for f, who in present:
                put(pre + f, key, f"present tense · {who}")
            if part:
                put(f"{part}zu{base}", key, "zu-infinitive")
            put(l + "d", key, "present participle")
            for end in ENDINGS:
                put(l + "d" + end, key, f"present participle with the ending -{end}")
            if vf:
                past = vf[0].split(" ")[0]
                s = past[:-1] if past.endswith("e") else past
                e2 = "e" if past.endswith("e") else ""
                put(pre + past, key, "past tense · ich, er/sie/es")
                put(pre + s + "en", key, "past tense · wir, sie/Sie")
                put(pre + s + e2 + "st", key, "past tense · du")
                put(pre + s + e2 + "t", key, "past tense · ihr")
                pp = vf[1].split(" ")[-1]
                put(pp, key, "past participle")
                for end in ENDINGS:
                    put(pp + end, key, f"past participle with the ending -{end}")
        else:
            put(l, key, None)
            if p == "name":
                put(l + "s", key, "genitive (of / 's)")
    return out


def small_words(g: Glossary) -> set[str]:
    seen = set()

    def put(form, lemma, pos, meaning, desc):
        if form not in seen:
            g.forms.pop(form, None)
            seen.add(form)
        key = (lemma, pos, "small")
        g.entries[key] = {"l": lemma, "p": pos}
        g.meanings[key] = collections.Counter({meaning: 1})
        g.forms[form][(key, desc)] += 1000 - len(g.forms[form])

    for lemma, meaning in OWNERS.items():
        for end, desc in OWNER_ENDINGS.items():
            if lemma == "ein":
                desc = desc.replace(" or plural", "").replace(" or a dative plural", "").replace("; also genitive plural", "")
            stem = "eur" if lemma == "euer" and end else lemma
            put(stem + end, lemma, "article" if lemma == "ein" else "determiner", meaning, desc)
    for stem, meaning in POINTERS.items():
        for end, desc in {**OWNER_ENDINGS, "er": "before a masculine subject; also dative or genitive feminine",
                          "es": "before a neuter noun"}.items():
            if end:
                put(stem + end, stem + "er", "determiner", meaning, desc)
    return seen


def compound(word: str, nouns: dict, others: dict):
    """Buchklub → Buch + Klub, when both parts are known. The longest known last part wins."""
    if not word[0].isupper():
        return None
    for i in range(3, len(word) - 3):
        if word[i] == "-":
            continue
        tail = word[i].upper() + word[i + 1 :]
        t = nouns.get(tail)
        if not t or not t[0].get("m"):
            continue
        for link in LINKS:
            head = word[:i].rstrip("-")
            if link and not head.endswith(link):
                continue
            head = head[: len(head) - len(link)] if link else head
            if len(head) < 3:
                continue
            if link == "er" and (nouns.get(head) or [{}])[0].get("pl") != head + "er":
                continue
            h = nouns.get(head) or next(
                (x for v in ("", "n", "en") if (x := others.get(head.lower() + v)) and x[0]["l"] == head.lower() + v), None)
            if h and h[0].get("m"):
                e = {"l": word, "p": "noun", "parts": [[h[0]["l"], h[0]["m"]], [t[0]["l"], t[0]["m"]]]}
                if t[0].get("g"):
                    e["g"] = t[0]["g"]
                return e, ("plural" if t[1] and "plural" in t[1] else None)
    return None


def read_extra(g: Glossary) -> set[str]:
    """See the top of the file for the columns; "@word" lines only replace the meaning of a base form."""
    seen: set[str] = set()
    for n, line in enumerate(EXTRA.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        cols = (line.split("\t") + [""] * 5)[:5]
        forms, lemma, pos, meaning, desc = (c.strip() for c in cols)
        if forms.startswith("@"):  # @sein <tab> verb <tab> to be
            keys = [k for k in g.entries if k[0] == forms[1:] and k[1] == lemma and not str(k[2]).startswith(("x", "small"))]
            assert keys, f"glossary_extra.tsv line {n}: {forms} isn't known"
            for k in keys:
                g.meanings[k] = collections.Counter({pos: 1})
            continue
        assert forms and lemma and pos and meaning, f"glossary_extra.tsv line {n}: {line!r}"
        w: dict = {"l": lemma, "p": pos, "m": meaning}
        if pos == "noun":
            parts = lemma.split(", die ")
            art, _, name = parts[0].partition(" ")
            if art in GENDER and name:
                w["l"], w["g"] = name, GENDER[art]
            if len(parts) > 1:
                w["pl"] = parts[1]
        if desc:
            w["f"] = desc
        for form in forms.split(", "):
            if form not in seen:
                g.forms.pop(form, None)  # hand-written entries win over everything known
                seen.add(form)
            # an entry of its own, so that the meaning is exactly the one written here
            key = (w["l"], w["p"], f"x{n}")
            g.entries[key] = {k: v for k, v in w.items() if k not in ("f", "m")}
            g.meanings[key] = collections.Counter({meaning: 1})
            g.forms[form][(key, w.get("f"))] += 1000 - len(g.forms[form])
    return seen


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true", help="print coverage and the most common words without an entry")
    args = ap.parse_args()
    g = Glossary()
    tokens: collections.Counter = collections.Counter()
    same: collections.Counter = collections.Counter()  # also in the English sentence: names, mostly
    options: set[str] = set()
    for n in range(1, 31):
        items = json.loads((DECK / f"level-{n:02d}.json").read_text(encoding="utf-8"))
        words = json.loads((DECK / "words" / f"level-{n:02d}.json").read_text(encoding="utf-8"))
        for it in items:
            en = set(WORD.findall(it["en"]))
            for m in WORD.finditer(it["de"]):
                tokens[m.group()] += 1
                if m.group() in en or m.group().rstrip("s") in en:
                    same[m.group()] += 1
            options.update(it["d"])
            w = words.get(str(it["id"]))
            if w:
                g.add(it["a"], w)
    reg = derived(g)
    extra = small_words(g) | read_extra(g)

    needed = set(tokens) | options
    forms: dict[str, list] = {}
    needed_low: set[str] = set()
    missing: collections.Counter = collections.Counter()
    for t in needed:
        if t[0].isupper() and low(t) in extra and t not in extra:
            needed_low.add(low(t))  # "Jeder" at the start of a sentence: the entry of "jeder"
            continue
        found: list = []
        # "Mit" at the start of a sentence is "mit"; the app looks up both spellings
        known = g.forms.get(t)
        if known:
            found += [x for x, _ in known.most_common(4)]
        if t not in extra:
            have = {k for k, _ in found}
            found += [x for x in reg.get(t, []) if x[0] not in have and not any(x[0][:2] == k[:2] for k in have)][: 4 - len(found)]
        if found:
            forms[t] = found
    for t in needed_low:
        forms.setdefault(t, [x for x, _ in g.forms[t].most_common(4)])
    for t, c in tokens.items():
        if t not in forms and low(t) not in forms:
            # the small letter may be known although no sentence uses it
            alt = [x for x, _ in g.forms.get(low(t), collections.Counter()).most_common(4)] or reg.get(low(t), [])[:4]
            if alt:
                forms[low(t)] = alt
            else:
                missing[t] += c

    def first(t):
        key, desc = forms[t][0]
        return {**g.entries[key], "m": short(g.meaning(key))}, desc

    nouns, others = {}, {}
    for t in forms:
        if forms[t][0][0][1] == "noun" and "parts" not in g.entries[forms[t][0][0]]:
            nouns[t] = first(t)
        elif t[0].islower():
            others[t] = first(t)
    for key, e in g.entries.items():  # base forms no sentence uses by themselves
        if g.meanings[key] and "parts" not in e:
            (nouns if key[1] == "noun" else others).setdefault(key[0], ({**e, "m": short(g.meaning(key))}, None))
    splits = []
    for t in list(missing):
        c = None if same[t] else compound(t, nouns, others)
        if c:
            key = (t, "noun", "split")
            g.entries[key] = c[0]
            forms[t] = [(key, c[1])]
            splits.append(t + " = " + " + ".join(f"{a} ({b})" for a, b in c[0]["parts"]))
            del missing[t]
    # separable verbs: a tap on "holt" in "Er holt sie ab" has to find abholen
    for key, e in g.entries.items():
        if key[1] == "verb" and " " in (e.get("vf") or [""])[0]:
            forms.setdefault(key[0], [(key, None)])

    index: dict[tuple, int] = {}
    entries = []
    out_forms = {}
    for t in sorted(forms):
        refs = []
        for key, desc in forms[t]:
            if key not in index:
                index[key] = len(entries)
                e = dict(g.entries[key])
                m = g.meaning(key)
                if m:
                    e["m"] = m
                entries.append(e)
            refs.append([index[key], desc] if desc else [index[key]])
        out_forms[t] = refs
    path = DECK / "glossary.json"
    path.write_text(json.dumps({"e": entries, "f": out_forms}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    total = sum(tokens.values())
    names = sum(c for t, c in missing.items() if same[t])
    print(f"{len(out_forms):,} forms, {len(entries):,} entries, {path.stat().st_size / 1e6:.2f} MB")
    print(f"words in sentences: {1 - sum(missing.values()) / total:.1%} have an entry, {names / total:.1%} are names/words also in the English")
    if args.report:
        rest = collections.Counter({t: c for t, c in missing.items() if not same[t]})
        import random
        random.seed(2)
        print(f"{len(splits)} compounds split, e.g.:", *random.sample(splits, min(60, len(splits))), sep="\n  ")
        print("ALL", " ".join(x.split(" = ")[1].split(" (")[0] + "+" + x.split(" + ")[-1].split(" (")[0] for x in splits))
        print(f"without an entry ({sum(rest.values()):,} places):", ", ".join(f"{t} {c}" for t, c in rest.most_common(1500)))


if __name__ == "__main__":
    main()
