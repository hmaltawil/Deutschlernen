// "My answer was right" when typing, other right answers from the deck, and retired sentences.
const { chromium } = require('playwright');
const path = require('path');
const { shots } = require('./_lib.cjs');

const U = process.argv[2];
let failed = 0;
const ok = (c, m) => (console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`), c || failed++);

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 664 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(U);
  await page.waitForSelector('.hero');
  const deck = await page.evaluate(async () => (await fetch('deck/level-01.json')).json());
  const { retired } = await page.evaluate(async () => (await fetch('deck/manifest.json')).json());
  const now = Date.now();

  const idb = (pg, store, key) =>
    pg.evaluate(
      ([store, key]) =>
        new Promise((res) => {
          const r = indexedDB.open('luecke');
          r.onsuccess = () => {
            const s = r.result.transaction(store).objectStore(store);
            const q = key === undefined ? s.getAll() : s.get(key);
            q.onsuccess = () => (r.result.close(), res(q.result));
          };
        }),
      [store, key],
    );
  const seed = async (progress, kv) => {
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
  const play = async (pg, hash) => {
    await pg.goto(U + '#/');
    await pg.waitForSelector('.hero');
    await pg.goto(U + hash);
    await pg.waitForSelector('.blank-input');
  };
  const type = async (pg, word) => {
    await pg.fill('.blank-input', word);
    await pg.keyboard.press('Enter');
    await pg.waitForSelector('.feedback .verdict');
  };
  const settings = { mode: 'text', autoplay: false, showHint: true };
  const due = (it) => ({ id: it.id, lv: 1, stage: 2, due: now - 1000, correct: 2, wrong: 0, first: now - 9e8, last: now - 8e8 });

  // 1. wrong, then "My answer was right": as if it had been right from the start
  const it = deck.find((x) => !x.also);
  await seed([due(it)], { settings });
  const tab2 = await ctx.newPage();
  await tab2.goto(U);
  await tab2.waitForSelector('.hero');
  await play(page, '#/play?kind=review');
  await type(page, 'quatsch');
  let p = await idb(page, 'progress', it.id);
  ok(p.stage === 0 && p.wrong === 1, 'a wrong answer puts the sentence back to 0%');
  const box = await page.locator('[data-testid=overrule]').boundingBox();
  await page.screenshot({ path: path.join(shots(), 'overrule-before.png'), fullPage: true });
  ok(!!box && box.x >= 0 && box.x + box.width <= 390, 'the button "My answer was right" is there');
  await page.click('[data-testid=overrule]');
  await page.waitForSelector('[data-testid=also-right]');
  await page.waitForTimeout(150);
  p = await idb(page, 'progress', it.id);
  let days = await idb(page, 'days');
  ok(p.stage === 3 && p.correct === 3 && p.wrong === 0, `after it: 75%, ${p.correct} right, ${p.wrong} wrong`);
  ok(days.length === 1 && days[0].correct === 1 && days[0].wrong === 0 && days[0].points > 0 && days[0].reviewed === 1, `the day counts one right answer (${days[0].points} pts)`);
  ok((await tab2.textContent('.hero')).trim().startsWith(String(days[0].points)), 'another open tab shows the points too');
  await page.screenshot({ path: path.join(shots(), 'overrule-after.png'), fullPage: true });
  // undo and do it again
  await page.click('[data-testid=overrule]');
  await page.waitForSelector('.verdict.bad');
  await page.waitForTimeout(150);
  p = await idb(page, 'progress', it.id);
  days = await idb(page, 'days');
  ok(p.stage === 0 && p.wrong === 1 && days[0].points === 0 && days[0].wrong === 1, 'Undo counts it as wrong again');
  await page.click('[data-testid=overrule]');
  await page.waitForSelector('[data-testid=also-right]');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.summary-list');
  ok(/1\/1/.test(await page.textContent('.hero')), 'the round ends with 1/1, without a repeat');

  // 2. accepted from now on, also after a reload
  await seed([due(it)], { settings });
  await play(page, '#/play?kind=review');
  await type(page, 'Quatsch');
  ok((await page.$('.verdict.ok')) && (await page.$('[data-testid=also-right]')) && !(await page.$('[data-testid=overrule]')), 'the same word is right next time');

  // 3. a synonym from the deck
  const syn = deck.find((x) => x.also);
  await seed([due(syn)], { settings });
  await play(page, '#/play?kind=review');
  await type(page, syn.also[0]);
  ok(!!(await page.$('.verdict.ok')), `"${syn.also[0]}" is right for "${syn.a}"`);
  ok((await page.textContent('[data-testid=also-right]')).includes(syn.a), 'and the card names the word of the sentence');

  // 4. a retired sentence: its record stays, nothing counts or plays it
  await seed([{ ...due(it), id: retired[0] }, due(it)], { settings });
  ok(/1 due/.test(await page.textContent('.hero')), 'a retired sentence is not due');
  ok(!!(await idb(page, 'progress', retired[0])), 'its progress is still stored');

  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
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
