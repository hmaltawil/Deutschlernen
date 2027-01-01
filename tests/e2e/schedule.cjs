// Review schedule (extra practice, known favourites, limit on reviews), two open tabs,
// "I know this" on a phone, and the comfort settings (text size, contrast, sound effects).
const { chromium } = require('playwright');
const path = require('path');
const { shots } = require('./_lib.cjs');

const U = process.argv[2];
let failed = 0;
const ok = (c, m) => (console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`), c || failed++);
const DAY = 86400000;

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 664 } }); // iPhone in Safari, with its bars
  await ctx.addInitScript(() => {
    window.__tones = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...a) {
      window.__tones++;
      return start.apply(this, a);
    };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(U);
  await page.waitForSelector('.hero');
  const deck = await page.evaluate(async () => (await fetch('deck/level-01.json')).json());
  const answer = Object.fromEntries(deck.map((x) => [x.id, x.a]));

  /** Put progress records, favourites and settings straight into the database, then reload. */
  const seed = async (progress, kv = {}) => {
    await page.goto(U + '#/');
    await page.evaluate(
      ([progress, kv]) =>
        new Promise((res, rej) => {
          const r = indexedDB.open('luecke');
          r.onsuccess = () => {
            const tx = r.result.transaction(['progress', 'days', 'kv'], 'readwrite');
            tx.objectStore('progress').clear();
            tx.objectStore('days').clear();
            for (const p of progress) tx.objectStore('progress').put(p);
            for (const [k, v] of Object.entries(kv)) tx.objectStore('kv').put(v, k);
            tx.oncomplete = () => (r.result.close(), res());
            tx.onerror = () => rej(tx.error);
          };
        }),
      [progress, kv],
    );
    await page.reload();
    await page.waitForSelector('.hero');
  };
  const read = (pg, store, key) =>
    pg.evaluate(
      ([store, key]) =>
        new Promise((res) => {
          const r = indexedDB.open('luecke');
          r.onsuccess = () => {
            const q = r.result.transaction(store).objectStore(store).get(key);
            q.onsuccess = () => (r.result.close(), res(q.result));
          };
        }),
      [store, key],
    );
  const choose = async (pg, right = true) => {
    await pg.waitForSelector('.choices');
    const id = Number(await pg.$eval('.cloze-card', (e) => e.dataset.id));
    const texts = await pg.$$eval('.choice .choice-word', (e) => e.map((x) => x.textContent));
    const i = texts.indexOf(answer[id]);
    await pg.keyboard.press(String((right ? i : (i + 1) % 4) + 1));
    await pg.waitForSelector('.next-bar [data-testid]');
    return id;
  };
  const goto = async (pg, hash) => {
    await pg.goto(U + '#/');
    await pg.waitForSelector('.hero');
    await pg.goto(U + hash);
  };
  const now = Date.now();
  const rec = (i, extra) => ({ id: deck[i].id, lv: 1, stage: 1, due: now + 3 * DAY, correct: 1, wrong: 0, first: now - 4 * DAY, last: now - 4 * DAY, ...extra });

  // 1. a favourite practised three times before its review day keeps its schedule
  const favs = (i) => ({ favorites: { [deck[i].id]: [1, now, 1] } });
  await seed([rec(0)], favs(0));
  for (let i = 0; i < 3; i++) {
    await goto(page, '#/play?kind=fav');
    await choose(page);
  }
  let p = await read(page, 'progress', deck[0].id);
  ok(p.stage === 1 && p.due === now + 3 * DAY && p.correct === 4, `favourite practised 3× early: still 25%, same review day (stage ${p.stage}, ${p.correct} right)`);
  ok(/Extra practice.*Next review in 3 days/.test(await page.textContent('.feedback')), 'the card says the schedule stays the same');

  // 2. a known favourite stays known; "Review again" on its card brings it back
  await seed([rec(1, { known: true, due: now + 36500 * DAY })], favs(1));
  await goto(page, '#/play?kind=fav');
  await choose(page, false);
  p = await read(page, 'progress', deck[1].id);
  ok(p.known === true && p.wrong === 1, 'a known favourite answered in its list stays known');
  await page.click('[data-testid=unknown]');
  await page.waitForSelector('[data-testid=known]');
  ok(!(await read(page, 'progress', deck[1].id)).known, '…until you tap "Review again"');

  // 3. due by the day; 30 due reviews leave room for new sentences
  const tonight = new Date().setHours(23, 59, 59, 0);
  const many = Array.from({ length: 30 }, (_, i) => rec(i, { due: i ? now - DAY : tonight }));
  await seed(many);
  ok(/30 due/.test(await page.textContent('.hero')), 'a review due later today is already due');
  const kinds = async (hash) => {
    await goto(page, hash);
    const out = { review: 0, new: 0 };
    while (!(await page.$('.summary-list'))) {
      await choose(page);
      out[(await page.$('.badge.new')) ? 'new' : 'review']++;
      await page.waitForTimeout(360);
      await page.click('.next-bar .primary');
      await page.waitForSelector('.choice:not(.ok, .bad, .dim), .summary-list');
    }
    return out;
  };
  let k = await kinds('#/play?kind=mixed');
  ok(k.review === 5 && k.new === 5, `Play with 30 due: ${k.review} reviews, ${k.new} new`);
  await page.goto(U + '#/settings');
  await page.selectOption('#reviews-day', '10');
  await page.selectOption('#reviews-round', '0');
  await page.selectOption('#round', '15');
  k = await kinds('#/play?kind=mixed');
  ok(k.review === 5 && k.new === 10, `at most 10 a day, 5 done: ${k.review} more reviews, ${k.new} new`);

  // 4. "I know this" on an iPhone-sized screen: visible and not covered, without scrolling
  await seed([]);
  await goto(page, '#/play?kind=new');
  await choose(page);
  await page.waitForTimeout(300);
  const reach = () =>
    page.$eval('[data-testid=known]', (e) => {
      const r = e.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return window.scrollY === 0 && r.bottom <= innerHeight && e.contains(hit);
    });
  ok(await reach(), '"I know this" can be tapped right away (390×664)');
  await page.screenshot({ path: path.join(shots(), 'known-phone.png') });

  // 5. two open tabs: both answers' points count, and each tab shows them
  await seed([]);
  const tab2 = await ctx.newPage();
  tab2.on('pageerror', (e) => errors.push(e.message));
  await tab2.goto(U);
  await tab2.waitForSelector('.hero');
  await page.goto(U + '#/play?kind=new&level=1');
  await tab2.goto(U + '#/play?kind=new&level=1');
  await page.waitForSelector('.choices');
  await tab2.waitForSelector('.choices');
  await choose(page);
  await page.waitForTimeout(400);
  await page.click('.next-bar .primary');
  await page.waitForSelector('.choice:not(.ok, .bad, .dim)');
  await choose(page); // 4 + 4 (second in a row)
  await choose(tab2, false);
  await page.waitForTimeout(300);
  const d = new Date();
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const day = await read(page, 'days', key);
  ok(day.correct === 2 && day.wrong === 1 && day.points === 8, `two tabs: every answer counts (${day.correct} right, ${day.wrong} wrong, ${day.points} pts)`);
  await tab2.click('button[aria-label="Quit round"]');
  await tab2.waitForSelector('.hero');
  ok(/^8/.test((await tab2.textContent('.hero .ring, .hero')).trim()), 'the other tab shows the points too');
  await tab2.close();

  // 6. comfort settings: kept after a reload, no sideways scrolling, sounds play
  await goto(page, '#/settings');
  await page.selectOption('#text-size', 'xlarge');
  await page.click('#contrast');
  await page.click('#sounds');
  await page.waitForTimeout(200);
  await page.reload();
  await page.waitForSelector('#text-size');
  const look = await page.evaluate(() => [getComputedStyle(document.documentElement).fontSize, getComputedStyle(document.body).color, document.documentElement.dataset.contrast]);
  ok(look.join() === '20px,rgb(0, 0, 0),high', `extra large and high contrast are kept (${look.join(' · ')})`);
  const t0 = await page.evaluate(() => window.__tones);
  await page.goto(U + '#/play?kind=new');
  await choose(page);
  ok((await page.evaluate(() => window.__tones)) > t0, 'a right answer plays a sound');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots(), 'comfort-card.png') });
  const wide = [];
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 664 });
    for (const h of ['#/play?kind=new', '#/', '#/levels', '#/practice/grammar', '#/set/gender', '#/stats', '#/settings']) {
      await page.goto(U + h);
      if (h.includes('play')) await choose(page);
      await page.waitForTimeout(150);
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) wide.push(`${width} ${h}`);
      await page.screenshot({ path: path.join(shots(), `comfort-${width}-${h.replace(/\W+/g, '') || 'home'}.png`) });
    }
  }
  ok(wide.length === 0, `extra large text: no sideways scrolling ${wide.join(', ')}`);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto(U + '#/play?kind=new');
  await choose(page, false);
  await page.screenshot({ path: path.join(shots(), 'comfort-dark.png') });
  ok((await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) === 'rgb(0, 0, 0)', 'high contrast follows the dark theme');

  ok(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors) : ''}`);
  await b.close();
})()
  .catch((e) => {
    console.error(e);
    failed++;
  })
  .finally(() => {
    console.log(failed ? 'FAILED' : 'ALL PASSED');
    process.exit(failed ? 1 : 0);
  });
