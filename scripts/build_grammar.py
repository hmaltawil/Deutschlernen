#!/usr/bin/env python3
"""Grammar exercises from the sentences of the deck (used by build_collections.py).

Each rule looks for one grammar point in a sentence, and only takes cases it can check
against the word info from Wiktionary (gender, verb forms, hat/ist). When two answers could both be
right (kann/darf, weil/da, zu/nach …) the other one is never offered as a wrong choice.
"""
from __future__ import annotations

import collections
import random
import re

WORD_RE = re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")
GENDER = {"m": "masculine", "f": "feminine", "n": "neuter"}
ARTICLE = {"m": "der", "f": "die", "n": "das"}
# (gender or plural) → case → definite article
DEF = {
    "m": {"nominative": "der", "accusative": "den", "dative": "dem", "genitive": "des"},
    "f": {"nominative": "die", "accusative": "die", "dative": "der", "genitive": "der"},
    "n": {"nominative": "das", "accusative": "das", "dative": "dem", "genitive": "des"},
    "p": {"nominative": "die", "accusative": "die", "dative": "den", "genitive": "der"},
}
# endings of ein/kein/mein …
EIN = {
    "m": {"nominative": "", "accusative": "en", "dative": "em", "genitive": "es"},
    "f": {"nominative": "e", "accusative": "e", "dative": "er", "genitive": "er"},
    "n": {"nominative": "", "accusative": "", "dative": "em", "genitive": "es"},
    "p": {"nominative": "e", "accusative": "e", "dative": "en", "genitive": "er"},
}
DAT_PREP = {"mit", "nach", "aus", "zu", "von", "bei", "seit", "gegenüber", "außer"}
ACC_PREP = {"für", "durch", "ohne", "um", "gegen"}
GEN_PREP = {"wegen", "trotz", "während", "statt", "anstatt", "innerhalb", "außerhalb", "aufgrund"}
TWO_WAY = {"in", "an", "auf", "über", "unter", "vor", "hinter", "neben", "zwischen"}
CONTRACTED = {"im": "in dem", "am": "an dem", "ins": "in das", "ans": "an das", "zum": "zu dem", "zur": "zu der", "vom": "von dem", "beim": "bei dem"}
PREPS = DAT_PREP | ACC_PREP | GEN_PREP | TWO_WAY | {"bis", "ab"}
EIN_RE = re.compile(r"^(ein|kein|mein|dein|sein|ihr|unser|euer|eur)(e|en|em|er|es|)$")
SUBJECTS = {"ich", "du", "er", "sie", "es", "wir", "ihr", "man"}

SEIN = {"ich": "bin", "du": "bist", "er": "ist", "wir": "sind", "ihr": "seid"}
HABEN = {"ich": "habe", "du": "hast", "er": "hat", "wir": "haben", "ihr": "habt"}
WERDEN = {"ich": "werde", "du": "wirst", "er": "wird", "wir": "werden", "ihr": "werdet"}
MODALS = {
    "können": (["kann", "kannst", "kann", "können", "könnt"], ["konnte", "konntest", "konnte", "konnten", "konntet"]),
    "müssen": (["muss", "musst", "muss", "müssen", "müsst"], ["musste", "musstest", "musste", "mussten", "musstet"]),
    "dürfen": (["darf", "darfst", "darf", "dürfen", "dürft"], ["durfte", "durftest", "durfte", "durften", "durftet"]),
    "sollen": (["soll", "sollst", "soll", "sollen", "sollt"], ["sollte", "solltest", "sollte", "sollten", "solltet"]),
    "wollen": (["will", "willst", "will", "wollen", "wollt"], ["wollte", "wolltest", "wollte", "wollten", "wolltet"]),
    "mögen": (["mag", "magst", "mag", "mögen", "mögt"], ["möchte", "möchtest", "möchte", "möchten", "möchtet"]),
}
MODAL_EN = {"können": "can, to be able to", "müssen": "must, to have to", "dürfen": "may, to be allowed to", "sollen": "should, to be supposed to", "wollen": "to want to", "mögen": "to like (möchte = would like)"}
# pairs that are often both right
MODAL_CLASH = [{"können", "dürfen"}, {"müssen", "sollen"}, {"wollen", "mögen"}, {"können", "mögen"}]

# verbs (and a few adjectives/nouns) with a fixed preposition
VERB_PREP = {
    "warten": "auf", "denken": "an", "achten": "auf", "glauben": "an", "erinnern": "an", "gewöhnen": "an", "kümmern": "um",
    "interessieren": "für", "entscheiden": "für", "bedanken": "für", "verzichten": "auf", "verlassen": "auf", "konzentrieren": "auf",
    "antworten": "auf", "reagieren": "auf", "hoffen": "auf", "bestehen": "auf", "aufpassen": "auf", "vorbereiten": "auf", "beschäftigen": "mit",
    "aufhören": "mit", "anfangen": "mit", "beginnen": "mit", "rechnen": "mit", "unterhalten": "mit", "telefonieren": "mit",
    "einverstanden": "mit", "zufrieden": "mit", "verheiratet": "mit", "befreundet": "mit", "fertig": "mit",
    "träumen": "von", "abhängen": "von", "erholen": "von", "überzeugen": "von", "halten": "von", "abhängig": "von", "verabschieden": "von",
    "leiden": "an", "teilnehmen": "an", "zweifeln": "an", "schuld": "an", "arm": "an", "reich": "an", "sterben": "an",
    "ärgern": "über", "beschweren": "über", "freuen": "über", "lachen": "über", "nachdenken": "über", "wundern": "über", "diskutieren": "über",
    "traurig": "über", "glücklich": "über", "fragen": "nach", "suchen": "nach", "riechen": "nach", "schmecken": "nach", "sehnen": "nach",
    "bitten": "um", "bewerben": "um", "streiten": "um", "fürchten": "vor", "warnen": "vor", "angst": "vor", "schützen": "vor", "verstecken": "vor",
    "gehören": "zu", "passen": "zu", "gratulieren": "zu", "einladen": "zu", "führen": "zu", "zwingen": "zu", "überreden": "zu",
    "verlieben": "in", "stolz": "auf", "neidisch": "auf", "eifersüchtig": "auf", "wütend": "auf", "böse": "auf", "neugierig": "auf",
    "gespannt": "auf", "interessiert": "an", "bekannt": "für", "berühmt": "für", "verantwortlich": "für", "nett": "zu", "freundlich": "zu",
}
# other prepositions these verbs also take with much the same meaning: never offered as wrong
VERB_PREP_ALSO = {"denken": {"über"}, "freuen": {"auf"}, "unterhalten": {"über"}, "diskutieren": {"mit"}, "entscheiden": {"gegen"}, "sterben": {"durch"},
                  "leiden": {"unter"}, "streiten": {"über", "mit"}, "träumen": {"über"}, "schützen": {"gegen"}, "kümmern": set(), "bewerben": {"für"},
                  "einladen": {"in"}, "führen": {"in", "nach"}, "glücklich": {"mit"}, "wütend": {"über"}, "böse": {"mit", "über"}, "berühmt": {"wegen"},
                  "nett": {"von", "mit"}, "freundlich": {"von", "mit"}, "gehören": set(), "halten": {"für"}, "interessiert": {"für"}, "beginnen": {"in", "an"}, "anfangen": {"in", "an"}}

TIME_NOUN = {w.lower() for w in """Uhr Minute Minuten Stunde Stunden Tag Tage Tagen Woche Wochen Monat Monate Monaten Jahr Jahre Jahren Jahrhundert Morgen Abend Vormittag
Nachmittag Mittag Mitternacht Nacht Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag Wochenende Januar Februar März April Mai Juni Juli August September
Oktober November Dezember Frühling Frühjahr Sommer Herbst Winter Weihnachten Ostern Geburtstag Zeit Moment Augenblick Montagmorgen Montagabend Freitagabend Samstagabend
Sonntagmorgen Anfang Ende Frühstück Mittagessen Abendessen Krieg Kindheit Sommerferien Ferien Wochentagen Kürze Zukunft Vergangenheit""".split()}

# prepositions that can replace each other in many sentences
PREP_CLASH = [{"zu", "nach", "in", "auf", "an", "bis", "bei"}, {"von", "aus", "ab", "seit"}, {"vor", "gegenüber"}, {"wegen", "aufgrund", "trotz"}, {"statt", "anstatt"},
              {"durch", "über", "in"}, {"neben", "bei", "an"}, {"um", "gegen"}, {"für", "um"}, {"mit", "bei"}, {"wegen", "durch", "für", "aus", "vor"}, {"in", "innerhalb", "während", "bei"},
              {"um", "über"}, {"unter", "zwischen", "neben"}, {"außer", "ohne"}, {"von", "durch"}, {"gegen", "für"}, {"auf", "über"}, {"an", "vor"}]

PRON = {  # answer → (case, base, wrong choices)
    "mich": ("accusative", "ich", ["mir", "ich", "mein"]), "mir": ("dative", "ich", ["mich", "ich", "mein"]),
    "dich": ("accusative", "du", ["dir", "du", "dein"]), "dir": ("dative", "du", ["dich", "du", "dein"]),
    "ihn": ("accusative", "er", ["ihm", "er", "sein"]), "ihm": ("dative", "er", ["ihn", "er", "sein"]),
    "uns": ("accusative or dative", "wir", ["wir", "unser", "euch"]), "euch": ("accusative or dative", "ihr", ["ihr", "euer", "uns"]),
    "ihnen": ("dative", "sie", ["sie", "ihr", "ihm"]), "ihr": ("dative", "sie", ["sie", "ihm", "ihn"]),
}
DAT_VERBS = {"helfen", "danken", "gefallen", "gehören", "glauben", "folgen", "antworten", "vertrauen", "schmecken", "passen", "fehlen", "gratulieren", "zuhören", "leidtun", "wehtun", "verzeihen"}

CONJ = {  # conjunction → (meaning, wrong choices it can be told apart from)
    "weil": ("because", ["dass", "ob", "obwohl", "wenn"]), "dass": ("that", ["ob", "weil", "wenn", "als"]),
    "ob": ("whether, if", ["dass", "weil", "als", "wenn"]), "wenn": ("if, when(ever)", ["ob", "dass", "obwohl", "denn"]),
    "als": ("when (one time in the past)", ["ob", "dass", "denn", "damit"]), "obwohl": ("although", ["weil", "damit", "ob", "wenn"]),
    "damit": ("so that", ["obwohl", "ob", "als", "denn"]), "bevor": ("before", ["nachdem", "obwohl", "ob", "seit"]),
    "nachdem": ("after", ["bevor", "ob", "damit", "obwohl"]), "sobald": ("as soon as", ["bevor", "ob", "obwohl", "damit"]),
    "denn": ("because (verb stays in second place)", ["weil", "dass", "wenn", "ob"]), "sondern": ("but rather (after a negative)", ["weil", "denn", "ob", "dass"]),
    "solange": ("as long as", ["bevor", "ob", "obwohl", "damit"]), "während": ("while", ["ob", "dass", "damit", "nachdem"]),
}
SUBORD = {"weil", "dass", "ob", "wenn", "als", "obwohl", "damit", "bevor", "nachdem", "sobald", "solange", "während"}
CONJ_EN = {"weil": "because|since|as", "ob": "if|whether", "wenn": "if|when|whenever", "als": "when|as", "obwohl": "though|although|even", "damit": "so", "bevor": "before",
           "nachdem": "after", "sobald": "soon|once|when", "denn": "because|for|since|as", "sondern": "but|not|rather", "solange": "long|while", "während": "while|whereas|when|during"}

QUESTION = {
    "wer": ("who (subject)", ["wen", "wem", "wo"]), "wen": ("who(m), accusative", ["wer", "wem", "wann"]), "wem": ("who(m), dative", ["wer", "wen", "wann"]),
    "was": ("what", ["wer", "wo", "wann"]), "wo": ("where (place)", ["wohin", "woher", "wer"]), "wohin": ("where to", ["wo", "woher", "wann"]),
    "woher": ("where from, how (one knows)", ["wohin", "wo", "wann"]), "wann": ("when", ["wenn", "wo", "wer"]), "warum": ("why", ["wann", "wo", "wer"]),
    "wie": ("how", ["wo", "wer", "wann"]), "wessen": ("whose", ["wer", "wem", "wen"]), "welcher": ("which (masculine; feminine dative)", ["welche", "welches", "welchen"]),
    "welche": ("which (feminine, plural)", ["welcher", "welches", "welchen"]), "welches": ("which (neuter)", ["welche", "welcher", "welchen"]),
    "welchen": ("which (masculine accusative, dative plural)", ["welcher", "welches", "welche"]),
}
QUESTION_EN = {"wer": "who", "wen": "who|whom", "wem": "who|whom|whose", "was": "what", "wo": "where", "wohin": "where", "woher": "where|how", "wann": "when|what time|how soon", "warum": "why", "wie": "how|what", "wessen": "whose"}

KONJ2 = {  # answer → same-person wrong choices
    "wäre": ["war", "hätte", "würde", "ist"], "wären": ["waren", "hätten", "würden", "sind"], "wärst": ["warst", "hättest", "würdest", "bist"],
    "hätte": ["hatte", "wäre", "würde", "hat"], "hätten": ["hatten", "wären", "würden", "haben"], "hättest": ["hattest", "wärst", "würdest", "hast"],
    "würde": ["wurde", "wäre", "hätte", "wird"], "würden": ["wurden", "wären", "hätten", "werden"], "würdest": ["wurdest", "wärst", "hättest", "wirst"],
    "könnte": ["konnte", "wäre", "hätte", "kann"], "könnten": ["konnten", "wären", "hätten", "können"], "könntest": ["konntest", "wärst", "hättest", "kannst"],
}
SAME_PAST_EN = {"put", "cut", "hit", "let", "set", "cost", "hurt", "shut", "read", "spread", "quit", "bet"}

# number, title, CEFR level, one-line explanation
TOPICS = [
    (101, "gender", "der, die or das", "A1", "Every noun has a gender. Pick the article that belongs to the noun."),
    (102, "ein-words", "ein, kein, mein: the endings", "A1", "ein, kein, mein, dein, sein, ihr and unser take the same endings. They depend on gender and case."),
    (103, "present", "Present tense endings", "A1", "ich gehe, du gehst, er geht, wir gehen: match the verb to the person."),
    (104, "questions", "Question words", "A1", "wer, was, wo, wohin, wann, warum, wie, welcher …"),
    (105, "negation", "nicht or kein", "A1", "kein goes with a noun that has no article or has ein. nicht is for everything else."),
    (106, "modals", "Modal verbs", "A1", "können, müssen, dürfen, sollen, wollen and mögen: choose by meaning and person."),
    (107, "cases", "den, dem, des: the cases", "A2", "How der, die and das change in the accusative, dative and genitive."),
    (108, "pronouns", "mich or mir, ihn or ihm", "A2", "Personal pronouns in the accusative and dative."),
    (109, "prepositions", "Prepositions", "A2", "in, auf, mit, für, ohne, zwischen … and short forms like im and zum."),
    (110, "time", "Prepositions of time", "A2", "am Montag, im Januar, um acht Uhr, vor einer Woche, seit einem Jahr."),
    (111, "perfect", "Perfect: haben or sein", "A2", "Most verbs use haben. Verbs of movement or change, and sein and bleiben, use sein."),
    (112, "participles", "Past participles", "A2", "gemacht, gegangen, verstanden: the form used in the perfect."),
    (113, "comparison", "Comparing things", "A2", "größer als, so groß wie, am größten."),
    (114, "conjunctions", "Linking words", "A2", "weil, dass, ob, wenn, als, obwohl, damit, denn, sondern …"),
    (115, "adjectives", "Adjective endings", "B1", "ein guter Film, der gute Film, mit gutem Wein: the ending depends on the article, gender and case."),
    (116, "past", "Simple past", "B1", "ging, kam, machte, war: the past tense used in writing and stories."),
    (117, "verb-prep", "Verbs with fixed prepositions", "B1", "warten auf, denken an, träumen von: learn the preposition together with the verb."),
    (118, "relative", "Relative clauses", "B1", "der Mann, den ich kenne: gender comes from the noun before, case from the role in the clause."),
    (119, "konjunktiv", "Konjunktiv II: would and could", "B1", "wäre, hätte, würde, könnte: wishes, polite requests and things that aren’t real."),
    (120, "passive", "The passive", "B1", "wird gebaut, wurde gebaut, ist gebaut worden."),
]


class Lexicon:
    """What the word info of the whole deck says about a word form."""

    def __init__(self, pairs):
        self.noun: dict[str, set] = collections.defaultdict(set)   # form → {(gender or "p", lemma)}
        self.gender: dict[str, str] = {}
        self.verb: dict[str, set] = collections.defaultdict(set)   # lower form → {(lemma, description)}
        self.vf: dict[str, tuple] = {}
        self.adj: dict[str, str] = {}                             # lower form → lemma
        self.adj_form: dict[str, str] = {}
        self.pos: dict[str, set] = collections.defaultdict(set)
        genders = collections.defaultdict(set)
        pairs = list(pairs)
        for a, w in pairs:
            low, f = a.lower(), w.get("f", "")
            self.pos[low].add(w["p"])
            if w["p"] == "noun" and w.get("g") and "used as a noun" not in f:
                genders[w["l"]].add(w["g"])
                self.noun[w["l"]].add((w["g"], w["l"]))
                if w.get("pl"):
                    self.noun[w["pl"]].add(("p", w["l"]))
                    self.noun[w["pl"] + "n"].add(("p", w["l"])) if w["pl"][-1] not in "nsa" else None
                # den Bären / dem Studenten: the plural form is also the singular (weak nouns), so the number is unclear
                if w["g"] == "m" and w.get("pl") in (w["l"] + "n", w["l"] + "en"):
                    self.noun[w["pl"]].add(("m", w["l"]))
                if "genitive" in f and not w.get("parts"):
                    self.noun[a].add((w["g"] + "g", w["l"]))
                if "plural" in f:
                    self.noun[a].add(("p", w["l"]))
            elif w["p"] == "verb":
                self.verb[low].add((w["l"], f or "infinitive"))
                if w.get("vf"):
                    self.vf[w["l"]] = tuple(w["vf"])
            elif w["p"] == "adjective":
                self.adj[low] = w["l"]
                self.adj_form[low] = f
                self.adj.setdefault(w["l"].lower(), w["l"])
        # nouns with two genders (der/das Teil) are left out
        # separable verbs: prefix (fing an → an)
        self.prefix = {l: v[0].split()[-1] for l, v in self.vf.items() if " " in v[0]}
        self.two = {n for n, g in genders.items() if len(g) > 1}
        self.present: dict[str, dict[str, str]] = {"sein": SEIN, "haben": HABEN, "werden": WERDEN}
        for low, entries in self.verb.items():
            for lemma, f in entries:
                if "present tense" not in f or lemma in self.present and lemma in ("sein", "haben", "werden"):
                    continue
                t = self.present.setdefault(lemma, {})
                if low.endswith("st") and "du" in f:
                    t["du"] = low
                if low.endswith("t") and "er/sie/es" in f and not (low.endswith("st") and "du;" in f):
                    t["er"] = low
        for lemma, t in self.present.items():
            if lemma in ("sein", "haben", "werden") or not lemma.endswith("en"):
                continue
            stem = lemma[:-2]
            t["wir"] = lemma
            t["ich"] = stem + "e"
            if self.vf.get(lemma, ("",))[0] in (stem + "te", stem + "ete"):  # regular verb
                e = "e" if self.vf[lemma][0].endswith("ete") else ""
                t["er"] = stem + e + "t"
                t["du"] = stem + e + ("t" if stem[-1] in "sßzx" else "st")

    def fits(self, lemma, w, s):
        """A separable verb is only meant if its prefix is there (fing … an, anfing, angefangen)."""
        x = self.prefix.get(lemma)
        return not x or w.startswith(x) or x in s.set

    def like(self, lemma, w, forms):
        """Forms of a separable verb written like w: all with the prefix (anfängt) or all without (fängt)."""
        x = self.prefix.get(lemma)
        if not x:
            return list(forms)
        bare = [f[len(x):] if f and f.startswith(x) else f for f in forms]
        return [x + f if f and w.startswith(x) else f for f in bare]

    def noun_info(self, form: str):
        """(gender or "p", lemma) readings of a noun form, None if unsure."""
        got = {x for x in self.noun.get(form, ()) if x[1] not in self.two}
        return got or None


class Sentence:
    def __init__(self, item):
        self.it = item
        self.de = item["de"]
        self.en = item["en"].replace("’", "'").lower()
        ms = list(WORD_RE.finditer(self.de))
        self.t = [m.group() for m in ms]
        self.low = [x.lower() for x in self.t]
        self.s = [m.start() for m in ms]
        self.e = [m.end() for m in ms]
        # text between token i-1 and i
        self.gap = [self.de[(self.e[i - 1] if i else 0): self.s[i]] for i in range(len(ms))] + [self.de[self.e[-1]:]]
        self.set = set(self.low)

    def joined(self, i):
        """token i follows token i-1 with just a space"""
        return i > 0 and self.gap[i] == " "

    def clause_end(self, i):
        """last token of the clause that token i is in"""
        while i + 1 < len(self.t) and not re.search(r"[,;:.!?„“\"–…]", self.gap[i + 1]):
            i += 1
        return i

    def clause_start(self, i):
        while i > 0 and not re.search(r"[,;:.!?„“\"–…]", self.gap[i]):
            i -= 1
        return i

    def has_en(self, pattern):
        return re.search(rf"\b(?:{pattern})\b", self.en) is not None


def noun_phrase(s: Sentence, lx: Lexicon, i: int):
    """After a determiner at i: index of the noun it belongs to (adjectives may come between)."""
    for j in range(i + 1, min(i + 4, len(s.t))):
        if not s.joined(j):
            return None
        if s.t[j][0].isupper():
            if s.low[j] in lx.adj and s.t[j] not in lx.noun:
                return None
            # part of a longer name or a capitalised adjective before another noun
            if j + 1 < len(s.t) and s.joined(j + 1) and s.t[j + 1][0].isupper() and s.t[j + 1] != "Sie":
                return None
            return j if s.t[j] in lx.noun else None
        if not (s.low[j] in lx.adj and re.search(r"(e|en|er|es|em)$", s.low[j])):
            return None
    return None


def case_note(s, i, cases, g, lemma, lx):
    gen = lx.gender.get(lemma, "")
    what = f"{' or '.join(cases)}{' plural' if g == 'p' else ''}"
    prev = s.low[i - 1] if s.joined(i) else ""
    why = f" after {prev}" if prev in PREPS else ""
    return f"{what}{why}", gen


def noun_label(g, lemma, pl=False):
    if g == "p":
        return f"plural of {lemma}"
    return f"{ARTICLE[g[0]]} {lemma} ({GENDER[g[0]]})"


def verify_cases(table, article_or_ending, readings, s, j):
    """(gender, lemma, [cases]) combinations in which this form is right."""
    out = []
    for g, lemma in readings:
        gg = g[0]
        cases = [c for c, a in table[gg].items() if a == article_or_ending]
        if gg != "p" and gg != "f":  # masculine/neuter genitive shows on the noun
            is_gen = g.endswith("g") or (s.t[j] != lemma and s.t[j].endswith("s"))
            cases = [c for c in cases if (c == "genitive") == is_gen]
        if cases:
            out.append((gg, lemma, cases))
    return out


def narrow(cases, s, i):
    """Use the preposition before to decide between cases."""
    prev = s.low[i - 1] if s.joined(i) else ""
    allowed = {"dative"} if prev in DAT_PREP else {"accusative"} if prev in ACC_PREP else {"genitive", "dative"} if prev in GEN_PREP else {"accusative", "dative"} if prev in TWO_WAY else None
    if i == 0:
        allowed = allowed or None
    if allowed:
        c = [x for x in cases if x in allowed]
        return c, f" after {prev}"
    return cases, ""


def ambiguous_number(readings):
    """Singular and plural look the same (der/die Lehrer): the article alone would decide."""
    return any(g == "p" for g, _ in readings) and any(g != "p" for g, _ in readings)


def perfect(s, lx):
    """(aux index, participle index, lemma, 'hat' or 'ist') of a clear present perfect."""
    if s.set & {"worden", "zu"}:
        return None
    for k, low in enumerate(s.low):
        infos = [(l, f) for l, f in lx.verb.get(low, ()) if "past participle" in f]
        if not infos or s.t[k][0].isupper():
            continue
        end, start = s.clause_end(k), s.clause_start(k)
        if k < end - 1:
            continue
        for i in range(start, end + 1):
            aux = "hat" if s.low[i] in HABEN.values() else "ist" if s.low[i] in SEIN.values() else None
            if not aux or i == k or (i > k and i != k + 1) or (i < k and k != end):
                continue
            lemmas = {l for l, _ in infos if l in lx.vf and lx.vf[l][1].split()[0] == aux and lx.vf[l][1].split()[-1] == low}
            # every reading has to agree on haben/sein (fahren can have both)
            if len(lemmas) == 1 and all(lx.vf.get(l, ("", aux + " "))[1].split()[0] == aux for l, _ in infos):
                return i, k, lemmas.pop(), aux
    return None


def person_of(form, table):
    return [p for p, f in table.items() if f == form]


def inflect(base):
    """A form with an ending that isn't a comparative: dunkel → dunkle, hoch → hohe."""
    if base == "hoch":
        return "hohe"
    if re.search(r"(el|euer|auer)$", base):
        return base[:-2] + base[-1] + "e"
    return base + ("n" if base.endswith("e") else "e")


def rules(s: Sentence, lx: Lexicon):
    """Yield (topic number, token index, wrong choices, note, base word or None, balance key)."""
    t, low, n = s.t, s.low, len(s.t)
    it = s.it

    # --- articles, cases, ein-words, adjective endings
    for i in range(n):
        w = low[i]
        after_comma = "," in s.gap[i]
        if w in ("der", "die", "das", "den", "dem", "des") and not after_comma and not (i and t[i][0].isupper()):
            j = noun_phrase(s, lx, i)
            r = lx.noun_info(t[j]) if j else None
            if r and not ambiguous_number(r):
                ok = verify_cases(DEF, w, r, s, j)
                if len({(g, l) for g, l, _ in ok}) == 1:
                    g, lemma, cases = ok[0]
                    cases, why = narrow(cases, s, i)
                    if cases and g != "p" and set(cases) <= {"nominative", "accusative"} and w in ("der", "die", "das"):
                        wrong = {"der": ["die", "das", "den"], "die": ["der", "das", "den"], "das": ["der", "die", "den"]}[w]
                        yield 101, i, wrong, noun_label(g, lemma), None, w
                    elif cases and (w in ("den", "dem", "des") or (w == "der" and g in "fp" and set(cases) <= {"dative", "genitive"})):
                        if w == "der" and len(cases) > 1:
                            cases = ["genitive"] if s.joined(i) and t[i - 1] in lx.noun and i > 1 else cases
                        wrong = {"m": ["der", "den", "dem", "des"], "f": ["die", "der", "den", "dem"], "n": ["das", "dem", "des", "den"], "p": ["die", "den", "der", "dem"]}[g]
                        wrong = [x for x in wrong if x != w]
                        prev = low[i - 1] if s.joined(i) else ""
                        if prev in GEN_PREP:  # wegen dem … is common in speech
                            wrong = [x for x in ("der", "die", "das", "den") if x != w]
                        yield 107, i, wrong[:3], f"{' or '.join(cases)}{why} · {noun_label(g, lemma)}", None, w + g
        m = EIN_RE.match(w)
        if m and not (i and t[i][0].isupper() and m[1] != "ihr"):
            j = noun_phrase(s, lx, i)
            r = lx.noun_info(t[j]) if j else None
            if r and not ambiguous_number(r):
                ok = verify_cases(EIN, m[2], r, s, j)
                if m[1] == "ein":
                    ok = [x for x in ok if x[0] != "p"]
                if len({(g, l) for g, l, _ in ok}) == 1:
                    g, lemma, cases = ok[0]
                    cases, why = narrow(cases, s, i)
                    if cases:
                        stem = "eur" if m[1] in ("euer", "eur") else m[1]
                        forms = [("euer" if stem == "eur" and not e else stem + e) for e in ("", "e", "en", "em", "er", "es")]
                        right = {("euer" if stem == "eur" and not e else stem + e) for c, e in EIN[g].items()}
                        prio = [f for f in forms if f != w and f in right] + [f for f in forms if f != w and f not in right]
                        if low[i - 1] in GEN_PREP if i else False:
                            prio = [f for f in prio if not f.endswith("em")]
                        base = {"eur": "euer"}.get(stem, stem)
                        yield 102, i, prio[:3], f"{' or '.join(cases)}{why} · {noun_label(g, lemma)}", base, (m[2] or "-")
        # adjective ending: directly before its noun
        if w in lx.adj and t[i][0].islower() and i + 1 < n and s.joined(i + 1) and t[i + 1][0].isupper():
            r = lx.noun_info(t[i + 1]) if "," not in s.gap[i] else None
            e = re.search(r"(en|em|er|es|e)$", w)
            at = i - 1
            while at > 0 and s.joined(at + 1) and s.joined(at) and low[at] in ("sehr", "so", "ganz", "ziemlich", "besonders", "wirklich", "recht", "zu", "echt", "unglaublich"):
                at -= 1
            prev = low[at] if at >= 0 and s.joined(at + 1) else ""
            lemma = lx.adj[w]
            if r and e and w != lemma.lower() and lx.adj_form.get(w, "").startswith("with the ending") and not ambiguous_number(r) \
                    and prev not in ("manche", "manchen", "solche", "solchen", "folgende", "beide", "sämtliche", "wir", "ihr", "einige", "mehrere", "viele", "wenige", "andere", "und", "oder") and prev not in lx.adj:
                stem = w[: -len(e[1])]
                clear = verify_cases(DEF, prev, r, s, i + 1) if prev in ("der", "die", "das", "den", "dem", "des") else verify_cases(EIN, EIN_RE.match(prev)[2], r, s, i + 1) if EIN_RE.match(prev) else None
                if clear is not None and not clear:
                    continue
                if clear is None and prev not in CONTRACTED:
                    strong = {"m": "er en em", "f": "e er", "n": "es em en", "p": "e en er"}
                    if re.match(r"(dies|jed|jen|welch|all)", prev):
                        strong = dict.fromkeys(strong, "e en")
                    if e[1] not in strong[next(iter(r))[0][0]].split():
                        continue
                g, nl = next(iter(r))
                if len({x[1] for x in r}) == 1:
                    order = {"e": ["en", "er", "es"], "en": ["e", "er", "es"], "er": ["e", "en", "es"], "es": ["e", "en", "er"], "em": ["en", "e", "er"]}[e[1]]
                    if clear:
                        g = clear[0][0]
                    det = f"after {prev}: " if clear or re.match(r"(dies|jed|jen|welch|all)", prev) else "no article before it: " if prev in PREPS or i == 0 or prev not in CONTRACTED else f"after {prev}: "
                    yield 115, i, [stem + x for x in order], f"{det}-{e[1]} · {noun_label(g, nl)}", lemma, e[1] + ("d" if clear else "x")

    # --- present tense
    for i in range(n):
        w = low[i]
        for lemma, f in sorted(lx.verb.get(w, ())):
            table = lx.present.get(lemma)
            if not table or lemma in MODALS or "present tense" not in f or (t[i][0].isupper() and i and not re.search(r"[:„]", s.gap[i])):
                continue
            if "past participle" in f and s.set & (set(HABEN.values()) | set(SEIN.values()) | set(WERDEN.values()) | {"wurde", "wurden", "worden", "war", "waren", "hatte", "hatten"}):
                continue
            if not lx.fits(lemma, w, s):
                continue
            table = dict(zip(table, lx.like(lemma, w, table.values())))
            subj = None
            for j in (i - 1, i + 1):
                if 0 <= j < n and (s.joined(max(i, j))) and low[j] in SUBJECTS:
                    p = {"sie": "er", "es": "er", "man": "er", "er": "er"}.get(low[j], low[j])
                    if t[j] == "Sie" and j > 0:
                        p = "wir"
                    if low[j] == "sie" and table.get("wir") == w:
                        p = "wir"
                    if j == i + 1 and low[j] in ("sie", "es", "ihr") and i > s.clause_start(i) and (t[i - 1][0].isupper() or low[i - 1] in ("das", "die", "der", "wer", "was", "man", "ich", "du", "wir", "er", "alle", "keiner", "niemand", "jemand")):
                        continue  # Tom hat sie gesehen: "sie" is the object
                    if table.get(p) == w and not (j == i - 1 and j > 0 and low[j] in ("sie", "es", "ihr") and not re.search(r"\W\W", s.gap[j]) and s.clause_start(j) < j - 1):
                        subj = t[j] if t[j] == "Sie" and j else low[j]
                        break
            if not subj:
                continue
            wrong = [x for x in dict.fromkeys(table.get(p) for p in ("er", "wir", "ich", "du", "ihr")) if x and x != w]
            if len(wrong) >= 3:
                yield 103, i, wrong[:3], f"{subj} → {w} · {lemma}", lemma, subj if lemma not in ("sein", "haben", "werden") else subj + lemma
            break

    # --- question words
    if it["de"].endswith("?") and low[0] in QUESTION:
        w = low[0]
        need = QUESTION_EN.get(w)
        nxt = low[1] if n > 1 else ""
        ok = s.en.startswith(tuple(need.split("|"))) if need else s.has_en("which|what")
        if w == "was" and nxt in ("für",) or w == "wie" and s.en.startswith("what") and nxt not in ("heißt", "ist", "spät", "war", "heißen", "heiße") or "," in s.de:
            ok = False
        wrong = list(QUESTION[w][1])
        if w.startswith("welche"):
            r = lx.noun_info(t[1]) if n > 1 else None
            ok = ok and bool(r) and not ambiguous_number(r)
        if w == "wo" and nxt in ("ist", "sind", "war", "waren"):
            wrong = ["wohin", "wer", "wann"] if nxt != "ist" else ["wohin", "wen", "wem"]
        if w == "was" and nxt in ("ist", "war", "sind"):
            wrong = ["wem", "wen", "wohin"]
        if w == "wie" and nxt in ("ist", "war", "sind", "geht", "lange"):
            wrong = ["was", "wen", "wem"] if nxt != "ist" else ["wem", "wen", "wohin"]
        if ok:
            yield 104, 0, wrong, f"{w} = {QUESTION[w][0]}", None, w

    # --- nicht / kein
    if it["de"].endswith((".", "!")) and not {"nichts", "nie", "niemals", "niemand"} & s.set:
        for i in range(1, n):
            if low[i] == "nicht" and not (s.set & {"kein", "keine", "keinen", "keiner", "sondern"}) and not t[min(i + 1, n - 1)][0].isupper() and s.has_en("not|\\w+n't|cannot") and not s.has_en("anything|nothing"):
                yield 105, i, ["kein", "nichts", "keine"], "nicht negates a verb, an adjective or the whole sentence", None, "nicht"
            if re.match(r"^kein(e|en|em|er|es|)$", low[i]) and "nicht" not in s.set:
                j = noun_phrase(s, lx, i)
                if j and lx.noun_info(t[j]):
                    yield 105, i, ["nicht", "nichts", "nein"], f"kein = not a, not any · goes with the noun {t[j]}", None, low[i]

    # --- modal verbs
    for i in range(n):
        for v, (pres, past) in MODALS.items():
            for tense in (pres, past):
                if low[i] not in tense or (t[i][0].isupper() and i and s.gap[i] == " "):
                    continue
                p = tense.index(low[i])
                if sum(x in (a + b) for x in s.set for a, b in MODALS.values()) > 1 or s.set & {"wenn", "gekonnt"}:
                    continue
                if v == "mögen" and tense is past:
                    others = [x for x in MODALS if x in ("müssen", "dürfen")]
                    alt = [MODALS[x][0][p] for x in others]
                else:
                    others = [x for x in MODALS if x != v and {x, v} not in MODAL_CLASH and not (x == "mögen")]
                    k = 0 if tense is pres else 1
                    alt = [MODALS[x][k][p] for x in others]
                    if v == "sollen" and k == 1:
                        alt = ["wollte", "durfte", "konnte"] if p in (0, 2) else [MODALS[x][1][p] for x in ("wollen", "dürfen", "können")]
                random.Random(it["id"]).shuffle(alt)
                own = [x for x in dict.fromkeys((tense[1], tense[3], tense[0])) if x != low[i]]
                wrong = alt[:2] + own[:1]
                if len(set(wrong)) == 3:
                    yield 106, i, wrong, f"{v} = {MODAL_EN[v]}", None, v + str(p % 2) + str(tense is past)

    # --- pronouns
    for i in range(1, n):
        w = low[i]
        if w not in PRON or (t[i][0].isupper()):
            continue
        case, base, wrong = PRON[w]
        if w == "ihr" and (not s.has_en("her") or (i + 1 < n and (t[i + 1][0].isupper() or low[i + 1] in lx.adj)) or not s.joined(i) or low[i - 1] not in DAT_PREP | {"ich", "er", "wir", "tom", "es", "helfe", "hat", "habe", "du"}):
            continue
        if w == "ihnen" and not s.has_en("them"):
            continue
        en = {"mich": "me|myself|i", "mir": "me|myself|i|my", "dich": "you|yourself", "dir": "you|yourself|your", "ihn": "him|it", "ihm": "him|it|his|he", "uns": "us|ourselves|we|each", "euch": "you|yourselves"}.get(w)
        if en and not s.has_en(en):
            continue
        prev = low[i - 1] if s.joined(i) else ""
        if prev in TWO_WAY:  # Schau hinter dich / dir: often both
            continue
        why = f" after {prev}" if prev in DAT_PREP | ACC_PREP else ""
        if w in ("uns", "euch"):
            case = "dative" if prev in DAT_PREP else "accusative" if prev in ACC_PREP else case
        else:
            dv = next((l for x in s.low for l, _ in lx.verb.get(x, ()) if l in DAT_VERBS), None)
            if not why and dv and case == "dative":
                why = f" with {dv}"
        yield 108, i, wrong, f"{case}{why} · {base} → {w}", None, w

    # --- prepositions
    used_time = False
    for i in range(n - 1):
        w = low[i]
        if not s.joined(i + 1) or (w not in PREPS and w not in CONTRACTED) or (i and t[i][0].isupper()):
            continue
        nxt = low[i + 1]
        det = nxt in ("der", "die", "das", "den", "dem", "des", "diesem", "diesen", "dieser", "dieses", "diese", "jedem", "jeden", "jeder", "allen", "welchem") or EIN_RE.match(nxt) and nxt != "ihr"
        obj = det or t[i + 1] in lx.noun or nxt in ("mir", "dir", "ihm", "ihnen", "mich", "dich", "ihn", "uns", "euch") or (w in CONTRACTED and nxt in lx.adj and noun_phrase(s, lx, i))
        if nxt == "sein" and not noun_phrase(s, lx, i + 1):  # Vater zu sein
            continue
        if w in ("zu", "um", "ohne", "statt", "anstatt") and "zu" in low[i + 1:]:
            continue
        # time
        nj = next((j for j in range(i + 1, min(i + 5, n)) if t[j][0].isupper()), None)
        contiguous = nj and all(s.joined(j) for j in range(i + 1, nj + 1))
        if contiguous and low[nj] in TIME_NOUN and not (nj + 1 < n and s.joined(nj + 1) and t[nj + 1][0].isupper()):
            noun = low[nj]
            wrong = {
                "am": ["im", "um", "seit"], "im": ["am", "um", "seit"], "um": ["am", "im", "in"], "vor": ["seit", "um", "bei"], "seit": ["vor", "um", "für"], "nach": ["um", "seit", "gegen"],
                "in": ["um", "seit", "an"], "bis": ["um", "seit", "bei"], "während": ["um", "gegen", "bis"], "ab": ["um", "in", "für"], "für": ["um", "seit", "vor"],
                "an": ["in", "um", "seit"], "gegen": ["in", "seit", "an"], "zu": ["um", "in", "seit"], "von": ["um", "in", "für"],
            }.get(w)
            en = {"vor": "ago|before|last|to", "seit": "for|since|in", "nach": "after|past|later", "um": "at|around|by|o'clock", "bis": "until|till|by|to|up", "für": "for", "in": "in|within|at|during|next|last|this|tonight|on|night", "gegen": "around|about|towards|toward|by|at"}.get(w)
            clash = w == "um" and noun not in ("uhr", "mitternacht") or w in ("von", "zu", "ab") or (w == "vor" and s.has_en("front"))
            if noun in ("zeit", "moment", "augenblick", "ende", "anfang", "vergangenheit", "krieg") and w in ("für", "um", "von", "ab", "gegen", "auf"):
                clash = True
            if noun in ("ende", "anfang") and not s.has_en("end|beginning|start|early|late"):
                clash = True
            if wrong and not clash and (not en or s.has_en(en)) and not used_time:
                used_time = True
                phrase = s.de[s.s[i]: s.e[nj]]
                yield 110, i, wrong, {"am": "am (an dem): am Anfang, am Ende" if noun in ("ende", "anfang") else "am (an dem) for days and parts of the day", "im": "im (in dem) for months, seasons and longer times", "um": "um for clock times", "vor": "vor + dative: ago, before",
                                      "seit": "seit + dative: since, for (still going on)", "in": "in + dative: in, within", "nach": "nach + dative: after", "bis": "bis: until", "für": "für + accusative: for",
                                      "während": "während + genitive: during", "an": "an + dative for days", "gegen": "gegen + accusative: around"}.get(w, phrase), None, w + noun[:3]
            continue
        if not obj or s.set & {"spaß", "willen"}:  # zum Spaß, aus Spaß, im Spaß: all fine
            continue
        # fixed verb + preposition
        clause = range(s.clause_start(i), s.clause_end(i) + 1)
        vp = None
        full = CONTRACTED.get(w, w).split()[0]
        for j in clause:
            for l in {x for x, _ in lx.verb.get(low[j], ()) if lx.fits(x, low[j], s)} | ({low[j]} if low[j] in VERB_PREP else set()) | ({lx.adj[low[j]]} if low[j] in lx.adj else set()):
                if j != i and VERB_PREP.get(l) == full and abs(j - i) <= 6:
                    vp = l
        fixed_bad = vp == "sterben" and not s.has_en("died? of|dying of|dies of") or vp in ("halten",) and not s.has_en("think") or vp == "arm" and "Arm" in t
        if vp in ("bestehen",) and not s.has_en("insist\\w*") or vp == "gehören" and not s.has_en("belong\\w*|among|one of|part of"):
            fixed_bad = True
        if vp == "suchen" and not s.has_en("for|after"):
            fixed_bad = True
        if vp in ("leiden",) and not s.has_en("suffer\\w*") or vp == "führen" and not s.has_en("lead\\w*|led|result\\w*") or vp == "passen" and not s.has_en("go|goes|match\\w*|suits?|fits?"):
            fixed_bad = True
        if vp in ("glauben", "rechnen", "beginnen", "anfangen", "fertig", "schuld", "warten", "verlassen", "überzeugen", "hoffen") and False:
            fixed_bad = True
        if vp == "verlassen" and not (s.has_en("rely|relying|count|depend\\w*|trust") or "sich" in s.set and s.has_en("rel\\w+")):
            fixed_bad = True
        if vp == "glauben" and not s.has_en("believ\\w* in|faith"):
            fixed_bad = True
        if vp == "denken" and not s.has_en("th(?:ink\\w*|ought) (?:of|about)|think\\w*|remember\\w*"):
            fixed_bad = True
        if vp in ("streiten", "böse", "arm", "reich") or vp == "glücklich" and not s.has_en("about|over|with|at"):
            fixed_bad = True
        if vp == "fragen" and not s.has_en("ask\\w*"):
            fixed_bad = True
        also = VERB_PREP_ALSO.get(vp, set()) if vp else set()
        if vp and not fixed_bad and w not in CONTRACTED:
            # same case after it where possible, so only the verb decides
            group = {"auf": ["an", "für", "über"], "an": ["auf", "über", "von"], "um": ["für", "auf", "über"], "für": ["um", "auf", "an"], "mit": ["von", "zu", "bei"], "von": ["mit", "aus", "zu"],
                     "über": ["auf", "an", "um"], "nach": ["von", "zu", "aus"], "vor": ["von", "mit", "an"], "zu": ["mit", "von", "nach"], "in": ["an", "auf", "mit"]}[w]
            group = [x for x in group if x not in also] + [x for x in ("gegen", "durch", "bei") if x not in also]
            kind = "sich " if vp in ("erinnern", "gewöhnen", "kümmern", "interessieren", "entscheiden", "bedanken", "verlassen", "konzentrieren", "vorbereiten", "beschäftigen", "unterhalten", "erholen",
                                     "verabschieden", "ärgern", "beschweren", "freuen", "wundern", "sehnen", "bewerben", "fürchten", "verlieben") and s.set & {"sich", "mich", "dich", "uns", "euch", "mir", "dir"} else ""
            name = "Angst" if vp == "angst" else vp
            yield 117, i, group[:3], f"{kind}{name} {w}", None, vp
            continue
        if vp:
            continue
        # general prepositions
        if w in CONTRACTED:
            pool = {"im": ["zum", "vom", "ans"], "am": ["zum", "vom", "ins"], "ins": ["vom", "am", "beim"], "ans": ["vom", "zum", "im"], "zum": ["vom", "im", "am"], "zur": ["ins", "vom", "im"], "vom": ["zum", "ins", "im"], "beim": ["zum", "vom", "ins"]}[w]
            en = {"im": "in|inside|at|on|into", "am": "at|on|by", "ins": "into|to|in", "ans": "to|at|on|by", "zum": "to|for", "zur": "to|for", "vom": "from|of|off|by", "beim": "at|while|with|when|during|to"}[w]
            if w in ("zum", "beim", "vom") and i + 1 < n and "infinitive" in {f for _, f in lx.verb.get(nxt, ())}:
                pool = {"zum": ["im", "vom", "am"], "beim": ["vom", "ins", "zur"], "vom": ["ins", "zur", "am"]}[w]
            if s.has_en(en):
                yield 109, i, pool, f"{w} = {CONTRACTED[w]}", None, w
        else:
            en = {"mit": "with|by", "für": "for", "ohne": "without", "aus": "from|out|of", "von": "of|from|by", "bei": "at|with|near|by|during|in", "zu": "to|at", "nach": "to|after|for", "auf": "on|onto|at|in|to|up", "unter": "under|below|beneath|among",
                  "über": "over|above|about|across", "in": "in|into|to|inside|at", "an": "on|at|to|by", "vor": "before|in front|from|outside|of", "hinter": "behind", "neben": "next|beside|near|besides", "zwischen": "between", "gegen": "against|for|into",
                  "durch": "through|by|across", "wegen": "because|due|about|for", "trotz": "despite|spite", "seit": "since|for", "um": "around|for|by|about", "während": "during", "statt": "instead", "außer": "except|but|besides", "gegenüber": "opposite|across|towards|toward",
                  "innerhalb": "within|inside", "außerhalb": "outside"}.get(w)
            if not en or not s.has_en(en):
                continue
            clash = {w}.union(*(c for c in PREP_CLASH if w in c))
            # the case of the next word rules the others out as well
            order = [x for x in ("mit", "für", "ohne", "von", "zwischen", "unter", "hinter", "gegen", "bei", "nach", "auf", "über", "durch", "neben", "aus") if x not in clash]
            random.Random(it["id"]).shuffle(order)
            case = "dative" if w in DAT_PREP else "accusative" if w in ACC_PREP else "genitive" if w in GEN_PREP else "accusative (direction) or dative (place)"
            if w != "bis" and len(order) >= 3:
                yield 109, i, order[:3], f"{w} + {case}", None, w

    # --- perfect
    p = perfect(s, lx)
    if p:
        i, k, lemma, aux = p
        other = HABEN if aux == "ist" else SEIN
        own = SEIN if aux == "ist" else HABEN
        pers = person_of(low[i], own)[0]
        two = "wir" if pers != "wir" else "er"
        yield 111, i, [other[pers], other[two], own[two]], f"{lemma} → {lx.vf[lemma][1]}", None, aux + pers + lemma[:1]
        past = lx.vf[lemma][0]
        past = "".join(reversed(past.split(" "))) if past.count(" ") == 1 else past  # fing an → anfing
        wrong = lx.like(lemma, low[k], [lemma, past, lx.present.get(lemma, {}).get("er"), lx.present.get(lemma, {}).get("ich"), past + "n" if past.endswith("e") else None])
        wrong = [x for x in dict.fromkeys(wrong) if x and " " not in x and x != low[k]]
        if len(wrong) >= 3:
            yield 112, k, wrong[:3], f"{lemma} · {lx.vf[lemma][0]} · {lx.vf[lemma][1]}", lemma, lemma

    # --- comparison
    for i in range(n - 1):
        w = low[i]
        f = lx.adj_form.get(w, "")
        if (f == "comparative" or w in ("mehr", "weniger", "lieber", "öfter")) and low[i + 1] == "als" and s.joined(i + 1) and s.has_en("than"):
            yield 113, i + 1, ["wie", "denn", "dass"], f"{w} als: after a comparative", None, "als"
            base = lx.adj.get(w)
            if base and base != w and w.endswith("er"):
                sup = w[:-2] + ("esten" if w[-3] in "tdszß" and not w.startswith("größ") and not w.endswith("ender") else "sten")
                if w in ("größer", "besser", "höher", "näher", "mehr"):
                    sup = {"größer": "größten", "besser": "besten", "höher": "höchsten", "näher": "nächsten"}[w]
                yield 113, i, [base, inflect(base), sup], f"{base} · {w} · am {sup}", base, w
        if w in ("so", "genauso", "ebenso") and i + 2 < n and low[i + 2] == "wie" and s.joined(i + 1) and s.joined(i + 2) and (low[i + 1] in lx.adj or "adverb" in lx.pos[low[i + 1]]) and s.has_en("as"):
            yield 113, i + 2, ["als", "dass", "denn"], f"{w} {low[i + 1]} wie: two things are equal", None, "wie"
        if w == "am" and s.joined(i + 1) and re.search(r"sten$", low[i + 1]) and lx.adj_form.get(low[i + 1]) is not None and (i + 2 >= n or not t[i + 2][0].isupper()) and s.has_en("most|best|least|\\w+est"):
            x = low[i + 1]
            base = lx.adj.get(x, x)
            comp = next((c for c, b in lx.adj.items() if b == base and lx.adj_form.get(c) == "comparative"), None)
            if comp and base != x:
                yield 113, i + 1, [comp, base, comp + "en"], f"{base} · {comp} · am {x}", base, "sup"

    # --- conjunctions
    for i in range(n):
        w = low[i]
        if w not in CONJ or not (i == 0 or "," in s.gap[i]):
            continue
        if w in CONJ_EN and not s.has_en(CONJ_EN[w]):
            continue
        end = s.clause_end(i)
        fin = lx.verb.get(low[end], ())
        finite = any("tense" in f or "Konjunktiv" in f for _, f in fin) or low[end] in set(SEIN.values()) | set(HABEN.values()) | set(WERDEN.values()) | {x for a, b in MODALS.values() for x in a + b}
        if w in SUBORD and (not finite or end < i + 2):
            continue
        if w == "als" and ("ob" in s.set or low[i + 1] in ("ob",) or end == i + 1):
            continue
        if w == "damit" and not (s.has_en("so|so that|in order") and low[i + 1] in SUBJECTS | {"die", "der", "das", "tom"}):
            continue
        wrong = list(CONJ[w][1])
        if w == "dass":  # "I know if/when …" would be another sentence
            wrong = ["weil", "ob", "obwohl"] if s.set & {"froh", "schade", "glücklich"} else ["ob", "obwohl", "damit"]
            if s.set & {"froh", "schade", "glücklich", "so"}:
                wrong = ["ob", "obwohl", "denn"]
        if w == "wenn" and s.has_en("when|whenever"):
            wrong = ["ob", "dass", "obwohl"]
        if w == "denn" and i == 0:
            continue
        yield 114, i, wrong[:3], f"{w} = {CONJ[w][0]}" + (" · verb at the end" if w in SUBORD else ""), None, w

    # --- relative clauses
    for i in range(2, n):
        w = low[i]
        if w not in ("der", "die", "das", "den", "dem", "deren", "dessen", "denen"):
            continue
        k = i - 1 if low[i - 1] in PREPS and s.joined(i) else i
        if "," not in s.gap[k] or k < 1 or t[k - 1] not in lx.noun:
            continue
        end = s.clause_end(i)
        fin = [f for _, f in lx.verb.get(low[end], ())]
        finite = any("tense" in f and "participle" not in f for f in fin) or low[end] in set(SEIN.values()) | set(HABEN.values()) | {"war", "waren", "hatte", "hatten", "wird", "wurde", "wurden", "werden"} | {x for a, b in MODALS.values() for x in a + b}
        if not finite or end < i + 2 or low[i + 1] in lx.verb and any("tense" in f for _, f in lx.verb[low[i + 1]]) and low[i + 1] not in lx.adj:
            continue
        r = lx.noun_info(t[k - 1])
        if not r or ambiguous_number(r):
            continue
        REL = {g: {**DEF[g], "genitive": "deren" if g in "fp" else "dessen", **({"dative": "denen"} if g == "p" else {})} for g in DEF}
        ok = []
        for g, l in r:
            cs = [c for c, a in REL[g[0]].items() if a == w]
            if cs:
                ok.append((g[0], l, cs))
        if len(ok) != 1:
            continue
        g, l, cs = ok[0]
        if k != i:
            cs = [c for c in cs if c != "nominative"] or cs
        elif len(cs) == 2 and "nominative" in cs:
            # with ich, du, er … in the clause the pronoun is its object; otherwise leave it open
            cs = ["accusative"] if set(low[i + 1: end]) & {"ich", "du", "er", "wir", "man"} else cs
        pool = [x for x in dict.fromkeys([*REL[g].values(), "den", "das", "die", "der", "dem"]) if x != w]
        if w in ("deren", "dessen"):
            pool = [x for x in ("dessen", "deren", "denen", "der") if x != w]
        where = f" after {low[k]}" if k != i else ""
        yield 118, i, pool[:3], f"{' or '.join(cs)}{where} · {noun_label(g, l)}", None, w

    # --- Konjunktiv II
    for i in range(n):
        w = low[i]
        if w not in KONJ2 or not s.has_en("would|wouldn't|could|couldn't|i'd|you'd|he'd|she'd|we'd|they'd|if|wish|were"):
            continue
        wrong = list(KONJ2[w][:3])
        if w.startswith("könnt"):
            if not s.has_en("could|couldn't|might"):
                continue
        note = {"wä": "sein", "hä": "haben", "wü": "werden", "kö": "können"}[w[:2]]
        ind = KONJ2[w][0]
        if s.has_en("were|was") and w.startswith("wär") and "wenn" not in s.set:
            continue
        # "could" and "had" are also plain past in English: keep only sentences that are clearly unreal or polite
        if not (sum(x in KONJ2 or x in ("gern", "gerne", "gekonnt", "sollte") for x in low) >= 2 or "wenn" in s.set or it["de"].endswith("?") and w[0] in "kw" or s.has_en("would|wouldn't|i'd|you'd|he'd|she'd|we'd|they'd|wish|might")):
            continue
        yield 119, i, wrong, f"Konjunktiv II of {note} (past: {ind})", None, w

    # --- passive
    parts = [k for k in range(n) if any("past participle" in f and lx.vf.get(l, ("", ""))[1].startswith("hat") for l, f in lx.verb.get(low[k], ())) and t[k][0].islower()]
    if parts:
        k = parts[-1]
        end = s.clause_end(k)
        lemma = sorted(l for l, f in lx.verb[low[k]] if "past participle" in f)[0]
        if "worden" in s.set:
            i = low.index("worden")
            if i == k + 1:
                yield 120, i, ["geworden", "werden", "wurde"], f"{t[k]} worden: perfect passive of {lemma}", None, "worden"
        elif k >= end - 1 and low[k].startswith(("ge", "ver", "be", "er", "ent", "zer")) or k == end and k > 2 and not low[k].endswith(("t")):
            for i in range(s.clause_start(k), end + 1):
                w = low[i]
                if w in ("wird", "werden", "wurde", "wurden") and not (i < k and k != end) and not (i > k + 1) and s.has_en("is|are|was|were|be|being|been|gets?|got|'s|'re"):
                    if w == "werden" and any(x in s.set for a, b in MODALS.values() for x in a + b):
                        wrong = ["worden", "geworden", "wurden"]
                    else:
                        wrong = {"wird": ["hat", "werden", "worden"], "werden": ["haben", "wird", "worden"], "wurde": ["hatte", "wurden", "worden"], "wurden": ["hatten", "wurde", "worden"]}[w]
                    yield 120, i, wrong, f"{'present' if w in ('wird', 'werden') else 'past'} passive: {w} + {low[k]} ({lemma})", None, w

    # --- simple past
    en_words = set(re.findall(r"[a-z]+", s.en))
    for i in range(n):
        w = low[i]
        fs = [(l, f) for l, f in lx.verb.get(w, ()) if f.startswith("past tense")]
        if len(fs) != 1 or fs[0][0] in MODALS or (t[i][0].isupper() and i) or en_words & SAME_PAST_EN or "wenn" in s.set or s.set & set(KONJ2) or w.startswith("wurde"):
            continue
        if any("past participle" in f for _, f in lx.verb[w]) and s.set & (set(HABEN.values()) | set(SEIN.values()) | {"wurde", "wurden", "hatte", "war"}):
            continue
        lemma, f = fs[0]
        if lemma not in lx.vf or " " in lx.vf[lemma][0]:
            continue
        base = lx.vf[lemma][0]
        sg = w == base
        pl = base + ("n" if base.endswith("e") else "en")
        pt = lx.vf[lemma][1].split()[-1]
        pres = lx.present.get(lemma, {})
        if w in (base, pl):
            wrong = [x for x in dict.fromkeys([pres.get("er") if sg else pres.get("wir", lemma), pl if sg else base, pt, lemma]) if x and x != w]
            # "ging/gingen" with sie, and du-forms, are decided by the subject
            if len(wrong) >= 3:
                yield 116, i, wrong[:3], f"{lemma} · {base} · {lx.vf[lemma][1]}", lemma, lemma if lemma not in ("sein", "haben") else lemma
