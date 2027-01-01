# Lücke — German cloze-sentence trainer

Notes for AI assistants (and humans) working on this repo. Read this first; it records how the
app fits together, decisions that were made on purpose, and bugs that were hard to find.

- **Live app:** https://hmaltawil.github.io/Deutschlernen/ (GitHub Pages, deployed on every push to `main`)
- **Repo:** https://github.com/hmaltawil/Deutschlernen (public — required for free GitHub Pages)
- **What it is:** learn German vocabulary in context by filling the gap in real Tatoeba sentences.
  Clozemaster-style mechanics, but its own name and design (don't copy Clozemaster branding/look).

## Working with the owner

- The owner is **not a developer**. Explain in plain language, give numbered click-by-click steps for
  anything they must do themselves (consoles, settings), and never ask them to paste secrets into chat.
- They use the app mostly as an **iPhone Home Screen app** (Safari / WebKit, iOS 18.7, dark mode) and
  on a computer. Hints/translations are in **English**. **Natural audio matters** to them.
- Keep **30 levels**. Ask before big or destructive changes; deploy and then verify on the live site.
- iPhone behaviour can't be tested here (no WebKit build in the cloud environment). For iPhone-only
  problems, ask for a screenshot and the numbers from **Settings → Startup time → Copy these numbers**.

## Commands

```bash
npm ci                                  # also copies voice runtime files into public/tts/<version>/
npm run dev                             # http://localhost:5173 (no service worker in dev)
BASE_PATH=/Deutschlernen/ npm run build # production build into dist/ (CI sets BASE_PATH itself)
npm test                                # unit tests (Vitest)
npm run test:rules                      # Firestore rules + sync against the emulator (needs Java)
npm run e2e                             # browser suites, see tests/e2e/README.md
python3 scripts/build_deck.py --report  # rebuild the sentence deck (downloads Tatoeba to data/raw/)
python3 scripts/fetch_audio.py          # download recordings to data/audio/ and rebuild the bundles
python3 scripts/build_collections.py --report # grammar, topics, A1–B2 from the finished deck → public/deck/collections/ (no download)
python3 scripts/build_words.py --report # word info from Wiktionary → public/deck/words/ (downloads 1.1 GB to data/raw/)
python3 scripts/apply_fixes.py            # reviewed corrections (data/fixes/) → deck; run before build_choices.py
python3 scripts/build_choices.py --report # wrong options of the same word type (no downloads; run after build_words.py)
# after apply_fixes/build_choices always run build_collections.py and build_glossary.py, and check explain/level-10.json
python3 scripts/build_glossary.py --report # tap-a-word meanings → public/deck/glossary.json (no download; after build_words, build_deck or new choices)
```

## Deploying

- Push to `main` → `.github/workflows/deploy.yml` runs `npm ci`, `npm test`, builds with
  `BASE_PATH=/<repo>/` and publishes to GitHub Pages (repo Settings → Pages → Source: GitHub Actions).
  Check with `gh run watch <id> --repo hmaltawil/Deutschlernen`.
- Users get updates automatically (service worker `autoUpdate`, `skipWaiting`). The new version takes
  over a few seconds after opening and the page reloads — **but never during a round**: `needReload()`
  in `src/lib/offline.ts` waits until you leave `/play` or tap "Next round" (`applyUpdateIfReady`).
  `watchForUpdates()` (at startup) also catches an update that took over before the registration ran.
- **Large binaries (recording bundles):** commit them in batches of ≤ 35 MB and push one commit at a
  time (`git push origin <sha>:refs/heads/main`) — big pushes through the proxy can fail. Push new
  bundles *before* the deck/code commit that references them, and delete old bundles in that last
  commit, so the live site never points at missing files.
- Renaming the repo or moving to a custom domain changes the origin: every user's local data
  (progress, saved voice/recordings) would be left behind. Avoid it.

## Layout

```
scripts/build_deck.py        deck builder (stdlib Python): Tatoeba → public/deck/{manifest,level-NN}.json
scripts/fetch_audio.py       recordings → data/audio/*.mp3 (local) → public/audio/level-NN-<hash>.pack
scripts/build_words.py       Wiktionary (kaikki.org extract) → public/deck/words/level-NN.json (word info)
scripts/apply_fixes.py       reviewed corrections, accepted synonyms and retired sentences (data/fixes/level-NN.json)
scripts/build_choices.py     wrong options (`d`) from the deck's own words, using the word info; rewrites only `d`
scripts/build_collections.py grammar exercises, topics, A1–B2; rules in build_grammar.py, word lists in topics.py
scripts/build_glossary.py    word files + scripts/glossary_extra.tsv → public/deck/glossary.json (meaning of any word)
scripts/copy-tts-assets.mjs  ONNX Runtime + Piper phonemizer WASM → public/tts/<TTS_VERSION>/
scripts/tts-version.mjs      TTS_VERSION = ort<ver>-piper<ver> (also injected as __TTS_VERSION__)
public/deck/                 generated deck (committed)        public/audio/  generated bundles (committed)
src/store.tsx                React context: progress, days, settings; recordAnswer / setKnown; migrations
src/lib/db.ts                IndexedDB ('luecke' v1: progress, days, kv) — every call goes through withDb()
src/lib/srs.ts               stages 0–4, intervals 1/7/30/120 days, due by the day, "known" sentences (keep their stage)
src/lib/session.ts           rounds (due reviews first, then new), review limits, currentLevel(), choices (seededRandom), requeue
src/lib/scoring.ts           points, day stats, streaks, goal history (goalOn)
src/lib/levels.ts            per-level numbers for the Home level cards, which levels show on Home
src/lib/lists.ts             Favourites and Often missed (wrong ≥ 2 and under 75%)
src/lib/collections.ts       grammar topics, topics, A1–B2: index, sentence lists, next sentences, recently played
src/lib/tabs.ts              keeps several open tabs in step (BroadcastChannel)
src/lib/accepted.ts          other words that count as right when typing (deck's `also` + your own)
src/lib/hidden.ts            hidden sentences and words (never played or reviewed)
src/lib/search.ts            sentence search (pure: index + ranking)
src/lib/words.ts             word info: loading per level, lines of the word box
src/lib/glossary.ts          tap a word: lookUp() (sentence starts, separable verbs, no giveaway of the gap)
src/lib/explain.ts           explanations: EXPLAINED levels, loading, *German* / **ending** markup
src/lib/answer.ts            typed-answer checking (case-insensitive, ae/oe/ue/ss unless strict), onTrack(), checkDictation()
src/lib/audio/               index.ts (source chain, unlock), recordings.ts (bundles), piper.ts, webspeech.ts, sfx.ts (sound effects)
src/workers/                 piper.worker.ts (neural voice), recordings.worker.ts (writes bundles to OPFS)
src/lib/offline.ts           service-worker registration, saving bundles, cleanup of old caches
src/lib/sync/                code.ts (sync codes), core.ts (pure merge), firestore.ts, engine.ts, config.ts
src/lib/startup.ts           startup timing marks (Settings → Startup time), afterFirstScreen()
src/components/              Home, LevelCard, Lists, SentenceRow, WordBox, Play (card, summary), Levels, Stats, Settings, Sync, …
firestore.rules, firebase.json, tests/   Firestore security rules and their emulator tests
tests/e2e/                   Playwright browser suites (README there)
```

Not in git (rebuildable): `data/raw/` (Tatoeba exports, Wiktionary extract), `data/audio/` (individual MP3s),
`public/tts/` (copied from node_modules), `dist/`.

## How the deck is built (deck v2)

`scripts/build_deck.py` (constants at the top; `--report` prints per-level statistics — always check them):

1. Rank every German word form across all ~786k Tatoeba sentences by frequency.
2. Candidates: 3–22 words, ≤ 160 chars, clean characters, ends with . ! ? …, has an English
   translation, no pre-1996 spelling (daß), no word rarer than rank 50,000.
3. Missing word = the rarest eligible word (rank ≤ 25,000; not a name — names are words that appear
   verbatim in the English translation, plus Maria/Marie and name possessives like "Lisas").
4. Difficulty = vocabulary (log rank of the missing word) + structure (length, rarest other word,
   grammar: clauses, relative clauses, Konjunktiv I/II, passive, pluperfect, um…zu, genitive
   prepositions, several clauses). Words are placed along the deck by frequency and get sentences
   whose structure percentile fits that place (curve tilted with `frac ** 0.6`), so common words come
   in short sentences and rare words in long, complex ones. Extra sentences with native audio are
   allowed for common words. A rarity cap per level keeps rare words out of early levels.
5. 30 equal levels (~1,090 sentences); 3 first-pass multiple-choice distractors per item.
6. `build_choices.py` (after `build_words.py`) replaces them: same word type, form and noun gender as the
   answer, similar rank and length, and no meaning that is in the English translation or the answer's own
   meaning (it could be right too). Words without word info keep the first-pass options.
7. `apply_fixes.py` (after `fetch_audio.py`, before `build_choices.py`) applies the reviewed corrections in
   `data/fixes/`: better translations, punctuation, `also` (other words that are just as right in the gap) and
   retired sentences. Never reword a sentence that has a recording (the script stops). All 30 levels were read in
   Jan 2027, so levels now have 958–1,089 sentences.

Result: 31,842 sentences (830 retired after reading all levels), 21,900 words, 6,132 with native audio (mostly in early levels — Tatoeba
recordings are short everyday sentences; later levels mostly use the neural voice).

Item format: `{id, de, c:[start,end], a, en, d:[3], r, au?:[audioId, speaker, "BY"|"BY-NC"], ap?:[offset,length], also?:[words]}`.

**Retired sentences** leave their level file and are listed in the manifest (`retired`). Their progress records
stay stored; the store leaves them out of `progress`, due counts and lists (`shownProgress`).

**Changing level assignment:** bump `DECK_VERSION`. On first start after the update the app re-files
every progress record under its new level (`migrateProgress`) and sync switches to new chunk ids
(`v<N>p<lv>`), so old and new levels never mix. Progress is keyed by the permanent Tatoeba sentence id.

## Word info (after an answer)

`scripts/build_words.py` reads English Wiktionary's German entries (Wiktextract JSONL from kaikki.org,
CC BY-SA 4.0 — credited in Credits; the word files are CC BY-SA too) and writes, per level, `{sentence id:
{l, p, g, pl, vf, f, m, parts}}` (format in `src/lib/words.ts`). Choosing a reading: options are the
form's own entries and its "inflection of …" links (plus verb forms derived from each verb's table,
e.g. *erlaubte*, and separable verbs from a particle at the clause end: *zog … aus* → *ausziehen*); the
one whose meaning shares most words with the sentence's English wins (crude stemming + English
irregulars), with nudges: capitalised mid-sentence → noun, article/determiner before a capitalised word,
rare verb forms (*ich besser*) lose. Fallbacks: verbs/adjectives used as nouns, compound nouns split into
known parts. Coverage 98%. Always run with `--report` and read the random samples. ~3.4 MB raw in 30
files, precached (they're JSON under `deck/`); loaded per level when a round starts. Setting `wordInfo`.

## Collections: grammar, topics, A1–B2

`scripts/build_collections.py` derives these from the finished deck. **Run it again after any change to the deck,
word info or recordings** (`collections.test.ts` fails when the files no longer fit the deck). Always read the
`--report` samples.

- **Topics** (16) and **A1–B2** are lists of deck sentence ids; playing one counts for its level as usual. Topics come
  from hand-written word lists matched to the missing word's base form, or the last part of a compound. A1–B2 is our own
  estimate (commonness of the word's most frequent form, sentence length, grammar), and the app says so; 8,000 harder
  sentences are in none of them.
- **Grammar** (20 topics, up to 300 exercises each): the same sentences with the gap moved to an article, ending, verb form …
  Rules check gender, verb forms and hat/ist against the word info, and skip unclear cases. Choices that could also be
  right (kann/darf, weil/da, zu/nach) are never offered together. Each exercise has a one-line rule (`n`), shown
  instead of the word info, and `b`, the base word shown when typing.
- Grammar progress is stored like extra levels 101–120 (`GRAMMAR_LEVELS`, chunks `v2p101` …; no Firestore rule change).
  Exercise id = topic number × 10⁹ + sentence id. Keep topic numbers fixed. Use `progressLevels()` wherever all progress
  levels are needed, and `playedCount`/`masteredCount` for the 30 levels only. `build_collections.py` adds
  exercises that are gone to the manifest's `retired`, so their progress stops counting (and takes them out if they return).
- Pages `#/practice/grammar|topics|cefr` (tabs on Levels), `#/set/<id>`; rounds `#/play?kind=mixed|review&set=<id>`.
  Collections don't add level cards to Home and don't auto-save recording bundles (they span many levels);
  `settings.recentSets` shows the last three on Home.

## Audio (natural first)

1. **Native-speaker recording** (CC BY / CC BY-NC only; NC means non-commercial use only). Stored as
   **one bundle per level**: `public/audio/level-NN-<hash>.pack` = MP3s back to back; `ap` gives each
   recording's byte range. Played from the bundle saved on the device (OPFS `recordings/`), otherwise
   via an HTTP Range request to the bundle on the site, last resort tatoeba.org.
   A level's bundle is saved automatically when you start that level (setting); Settings → Offline →
   Save all recordings (89 MB). Bundle names carry a content hash; outdated ones are deleted on start.
2. **Neural voice** — Piper (`@mintplex-labs/piper-tts-web`, default `de_DE-thorsten-medium`, ~63 MB
   model from Hugging Face, stored in OPFS by the library) in a Web Worker.
3. **Browser speech** only if the neural voice isn't downloaded.

`fetch_audio.py` uses the fast static host `audio.tatoeba.org/sentences/deu/<sentenceId>.mp3` for
sentences with one recording; the per-recording endpoint is rate-limited (~1 request per 2 s).

## Offline

`vite-plugin-pwa` (generateSW, `autoUpdate`, `clientsClaim` + `skipWaiting` so the very first visit is
controlled). Precache = app shell + all deck JSON incl. word info, glossary, explanations and collections (~14 MB; files over 4 MB are left out, see `maximumFileSizeToCacheInBytes`). Runtime cache `tts-runtime` for the voice
runtime files under `/tts/<TTS_VERSION>/`. **Recordings are never put in Cache Storage** (see pitfalls).

## Sync (optional, Firebase)

- Firebase project **`lucke-c0dc9`** (Spark/free plan), config in `src/lib/sync/config.ts` (public by
  design). Rules in `firestore.rules` (published by the owner in the Firebase console — if you change
  the file, give them the new text to paste into Firestore → Rules → Publish).
- No accounts: one device creates a 24-character sync code (Crockford base32, shown with a QR/link
  `#/sync?code=…`); the server only sees `SHA-256("luecke-sync-v1:" + code)` → `sync/<id>/chunks/<chunk>`.
  Rules allow read + create/update with size/shape checks; no listing across codes, no deletes.
- Chunks: `meta` (versions, resetAt, levelResets), `v2p1…v2p30` (progress per level), `days` (per device),
  `settings`, `favs` (favourites), `hidden` (hidden sentences), `accepted` (answers you accepted).
  One Firestore Lite transaction per sync; only changed chunks are read/written.
- Merge (`src/lib/sync/core.ts`, pure + unit-tested): per sentence the latest answer wins; each device
  owns its own day stats (totals are sums); settings merge one by one, the latest change of each
  wins (`mergeSettings`; change times in kv `settingsTimes` and in the chunk's `times`, `'*'` = all others; a
  chunk without `times` comes from an older app version and counts as one block); "Reset progress" stores `resetAt` and
  clears every device. "Known" is an optional 8th column in progress rows.
- **Device-only settings** (`DEVICE_SETTINGS` in `src/lib/settings.ts`: voice, theme, highContrast, textSize, sounds, autoSaveRecordings,
  umlautButtons)
  are never taken from another device (a synced voice used to leave the other device on the robotic
  browser voice). They are still uploaded, so devices on an older version keep theirs. Changing only
  those doesn't bump `settingsUpdated`.
- **Import backup** (`importBackup`): re-files sentences under the current deck's levels (`levelIndex()`)
  and drops ones that left the deck; records older than `resetAt` get `last = resetAt + 1` (otherwise the
  next sync deletes a backup restored after a reset); if the reset came after the backup, the backup's
  other-device days become this device's own. Settings syncs first to learn about remote resets.
- Dirty marks (`markDirty`) are stored and also kept in memory; every step of the chain catches errors,
  so one failed IndexedDB write can't block sync for the rest of the session.
- **Reset level** (`resetLevel` in db.ts / store): deletes the level's progress records and stores
  `levelResets[<chunk id>] = time` (kv and `meta.levelResets`); every device drops that level's answers
  from before it (`SyncResult.dropBefore`). Each device keeps the times locally, so a device on an
  older version that rewrites meta without them can't bring the old answers back. Points stay.
- Triggers: start, ~15 s after changes, end of round, online/visibility changes, every 3 min while open.
- Normal use is ~1% of the free daily quotas; the sync e2e suite writes ~150 docs per run.

## Review schedule and limits

- **Due by the day:** `isDue` is true from midnight of the review day, so practising earlier in the day than
  last time never misses reviews. `review()` adds calendar days (safe when the clocks change).
- **Extra practice** (a sentence answered before its review day, e.g. in Favourites) counts right/wrong and
  earns points, but a right answer leaves stage and due date alone. A wrong answer still resets it to 0%.
- **Known** sentences stay known whatever you answer; only "Review again" / "Undo known" changes that.
- **Limits** (`reviewLimits`, only for `kind=mixed`): `reviewsPerRound` (default `'half'`, 0 = none) and
  `reviewsPerDay` (default 0 = none). Review rounds ignore both. When no new sentences are left, reviews fill
  the round up to the daily limit.
- **Several tabs:** `saveAnswer` adds the answer's stats to the stored day inside one transaction (never writes a
  tab's own total), `saveSettings` writes only the changed keys, and `tabs.ts` tells the other tabs.

## Practice lists, loop audio, dictation

- **Favourites**: star on the card (F key) or in sentence lists. Stored in kv `favorites` = `{id: [on, changed, level]}`
  (off entries kept so removals sync) and synced as chunk `favs` (latest change per sentence wins; older app
  versions ignore the chunk). Backups include them. `#/play?kind=fav` plays the least recently played first.
- **Often missed** = wrong ≥ 2 times and under 75% (`isOftenMissed`), no storage; `#/play?kind=missed`.
  List pages: `#/list/fav`, `#/list/missed`; "Your lists" card on Home.
- **Loop audio** (setting `loopAudio`): after playback ends the card plays again after 1.2 s until you go on
  or tap Stop (a generation counter stops stale loops).
- **Dictate** mode (`dictation`, 12 pts): the whole sentence is hidden and played; you type all of it;
  `checkDictation` aligns words (LCS) and marks missed/extra ones; one word off by a letter = "close".

## Other right answers when typing

- `checkWords()` accepts the sentence's word, the deck's `also` words and the ones in kv `accepted` =
  `{"<id>:<word>": [on, changed, level]}` (synced as chunk `accepted`, merged like favourites; in backups).
- **"My answer was right"** (after a wrong typed answer, not in Dictate) calls `correctAnswer`: the review is worked
  out again from the record *before* the answer, with a later `last` so it wins in sync, and the day gets the
  difference (+1 right, −1 wrong, points). It also stores the word as accepted; "Undo" reverses both.

## Look and sounds

- Text size sets the root font size (`data-text` on `<html>`): keep font sizes in `styles.css` in `rem`.
- High contrast (`data-contrast="high"`) overrides the colour variables for light and dark.
- Sound effects are Web Audio tones, so they don't touch the sentence player; the sentence waits `SFX_MS`.
- On phones the sticky bar under an answer holds "I know this" and Next (nothing else may hide behind it).

## Search and hidden sentences

- **Search** (`#/search?q=…&in=de|en`, from Levels and Home): loads all level files + word info on first use and
  keeps the index in memory. Order: missing word, its base form (*gehen* finds *ging*), whole word, start of a
  word, inside a word. Umlaut dots/ß may be left out; a typed umlaut must match.
- **Hide** ("⋮" on a card or in sentence lists, H key on a card): one sentence, or every sentence with the same
  missing word. kv `hidden` = `{id: [on, changed, level], "w:<word>": [on, changed, 0]}`, synced as chunk `hidden`
  with the same merge as favourites; in backups. The word entry only matters on a deck update (`migrateHidden`
  hides the word's new sentences).
- Hiding never touches progress, so "Show again" (`#/list/hidden`, or any list row) restores the schedule.
  Anything that picks or counts sentences to play must leave out `store.hiddenIds`; `donePerLevel` = played +
  hidden-unplayed decides when a level is finished.
- Grammar exercises can be hidden one by one only (the gap is a form like *der*, not a word to hide), and hiding one
  doesn't hide the sentence in its level, or the other way round.
- Before the answer, the card's menu must not name the missing word.

## Tap a word, explanations

- **Tap a word** (`WordTap.tsx`, `glossary.ts`): every word of the sentence opens a small box with its meaning; answer
  choices can be tapped after answering (so they are *not* `disabled` then: tests wait for
  `.choice:not(.ok, .bad, .dim)`). `glossary.json` = `{e: [word info], f: {form: [[entry, form description?]]}}`, 2.2 MB,
  loaded on the first tap. Built from the word files, so no download; small words and gaps are in
  `scripts/glossary_extra.tsv` (edit by hand). ~98.5% of the words in sentences have an entry. Before answering, a tapped
  particle must not reveal the missing verb (`hidden` in `LookupContext`), and in grammar exercises only the meaning
  shows (`meaningOnly`), because gender or verb forms would give the answer away.
- Words are `<span role="button">`, not `<button>`: buttons can't break across lines and long compounds must.
- **Explanations** (`ExplainBox.tsx`, `explain.ts`): trial for Level 10 only (`EXPLAINED`). `public/deck/explain/level-NN.json`
  = `{sentence id: {why, parts?, extra?}}`, loaded on the first tap of Explain (E key). Markup: `*German*`, `**key ending**`.
  Written by Claude, and the box says so.
- Rules for the texts: plain English; why this word and form fit; explain the German, not the loose translation;
  `why` ≤ 45 words, `extra` ≤ 30, short for simple sentences; `parts` only when the word's make-up is clear and correct;
  leave out what the word box already shows. If a sentence or its translation changes, check its explanation too.

## Home level cards

- Home shows one card per level in `settings.pinnedLevels` (synced; unset = every level with progress
  plus the current level), in level order (`homeLevels()` in `src/lib/levels.ts`; the owner asked for
  this instead of most recently played first).
- A level is added when you play new sentences from it (`pinLevels` in Play); "Remove from Home" takes it
  off until you play it again or tap "Show on Home" on its level page.
- `#/play?kind=new&level=N` plays only new sentences of level N (no walking on to the next level);
  `#/play?kind=review&level=N` only its due reviews. Playing a level makes it the current level;
  reviewing one doesn't.

## Hard-won lessons (don't regress these)

1. **iPhone + many stored items = slow start.** ~11,000 recordings as separate Cache Storage entries
   made Safari take ~10 s to open the app (0.2 s after removing them). Never store thousands of small
   items; bundle them (OPFS files) instead.
2. **iPhone drops IndexedDB connections** of apps left in the background ("Connection to Indexed
   Database server lost"). All DB calls go through `withDb()` (reconnect + retry once), and the UI never
   waits for a save: `recordAnswer` returns the new state immediately plus a `saved` promise.
3. **iPhone autoplay** needs a recent tap: audio is unlocked with a short silence on the first tap
   (`unlockAudio`), and the card calls `speak()` before any `await`.
4. Startup: only the deck manifest + IndexedDB are needed for the first screen; everything else runs in
   `afterFirstScreen()`. Don't enumerate caches/OPFS at startup.
5. GitHub Pages serves `.mp3` as `audio/mp3` (not `audio/mpeg`); `vite preview` answers missing files
   with `index.html` + 200 — always check the content type of fetched audio.
6. `piper-tts-web`'s `TtsSession` is a singleton: reset `TtsSession._instance` to switch voices. The
   ONNX Runtime WASM must match its JS version — hence the versioned `public/tts/<version>/` folder.
7. Long German compounds: choice buttons use `minmax(0, 1fr)`, stack one per row on phones when an option
   has ≥ 11 letters, and wrap with hyphenation (checked by `layout-*.cjs`).
8. Firestore emulator tests must run files one at a time (`fileParallelism: false`) — the rules test wipes
   the emulator between tests.
9. Playwright's `setOffline` doesn't stop service-worker fetches or media requests; the offline suites stop
   the local server / block the host for a real offline test.
10. **Choice order:** the old shuffle multiplied the seed by 1103515245 in plain JS numbers; above 2^53 the
   low bits are lost, so the answer was on button 1 in 0.1% and on button 4 in 47% of sentences. Use
   32-bit math (`Math.imul`, `seededRandom`); `session.test.ts` checks each button gets ~25%.
11. **Streaks** use the goal that applied on each day (`settings.goalHistory`, written when the goal
   changes), so changing the goal never rewrites past streak days.
12. **Typing box width:** sizing it by letter count (`ch`) was wrong in the serif font ("Hemd" was cut off
   on iPhone, "stellte" had a big gap). The input now shares a one-cell grid (`.blank-wrap`) with
   invisible copies of the word and of the typed text (`.blank-sizer`), so it takes their real width;
   `layout-typing.cjs` checks it.

## Ideas discussed, not built yet

**Explanations for the other 29 levels.** Level 10 is the trial (see "Tap a word, explanations"); the owner decides
after using it. Writing one level is ~55k output tokens, so all levels in a Claude session ≈ 1.6M; the Batch API
is an alternative (an API key would be stored by the owner in the cloud environment's settings as
`ANTHROPIC_API_KEY`, never pasted into chat).
