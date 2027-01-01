// Tap a word to see its meaning; Explain button (Level 10 only).
const { chromium } = require('playwright');
const path = require('path');
const U = process.argv[2];
const OUT = process.argv[3] || require('./_lib.cjs').shots();
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures++; };

// "Er baut im Garten Tomaten an." / "Kaufen Sie möglichst viele Lebensmittel ein!" / "Schalte den Fernseher an." (gap: Schalte)
// / a long compound / a Level 1 sentence
const SEP = 6971503, GAP = 409140, LONG = 2490911, LV1 = 2782609;
const LEVEL = { [SEP]: 10, [GAP]: 10, [LONG]: 10, [LV1]: 1 };

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const open = async (opts) => {
    const page = await (await b.newContext(opts)).newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(U); await page.waitForSelector('.hero');
    return page;
  };
  /** play a round with just this sentence (as the only favourite) */
  const card = async (page, id) => {
    await page.evaluate(([id, lv]) => new Promise((res, rej) => {
      const r = indexedDB.open('luecke');
      r.onerror = rej;
      r.onsuccess = () => {
        const tx = r.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put({ [id]: [1, Date.now(), lv] }, 'favorites');
        tx.oncomplete = () => { r.result.close(); res(); };
      };
    }), [id, LEVEL[id]]);
    await page.goto('about:blank');
    await page.goto(U + '#/play?kind=fav');
    await page.waitForSelector(`.cloze-card[data-id="${id}"]`);
  };
  const tap = (page, w) => page.locator('.tap-word', { hasText: new RegExp(`^${w}$`) }).first().click();
  const pop = async (page) => {
    await page.waitForFunction(() => { const e = document.querySelector('.word-pop'); return e && !/Looking up/.test(e.textContent); });
    return (await page.textContent('.word-pop')).replace(/\s+/g, ' ');
  };
  /** is the whole box visible, not covered by the Next button or cut off? */
  const visible = (page) => page.evaluate(() => {
    const r = document.querySelector('.word-pop').getBoundingClientRect();
    const at = (x, y) => document.elementFromPoint(x, y)?.closest('.word-pop');
    return r.left >= 0 && r.right <= innerWidth && !!at(r.left + 20, r.top + 6) && !!at(r.left + 20, r.bottom - 6);
  });
  const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  const answer = async (page, right) => {
    const id = await page.$eval('.cloze-card', (e) => Number(e.dataset.id));
    const a = await page.evaluate(async ([id, lv]) => (await (await fetch(`deck/level-${String(lv).padStart(2, '0')}.json`)).json()).find((x) => x.id === id).a, [id, LEVEL[id]]);
    const texts = await page.$$eval('.choice-word', (e) => e.map((x) => x.textContent));
    const i = right ? texts.indexOf(a) : texts.findIndex((t) => t !== a);
    await page.locator('.choice').nth(i).click();
    await page.waitForSelector('.feedback');
  };

  const phone = await open({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', hasTouch: true, deviceScaleFactor: 2 });
  await card(phone, SEP);
  await tap(phone, 'baut');
  let t = await pop(phone);
  ok(/anbauen/.test(t) && /grow/.test(t), 'tapping "baut" in "Er baut … an" shows anbauen');
  ok(await visible(phone), 'the box is fully visible on a phone');
  await phone.screenshot({ path: path.join(OUT, 'w-tap.png') });
  await phone.click('.word-pop-close');
  ok(!(await phone.$('.word-pop')), 'the close button closes it');
  await tap(phone, 'Garten');
  ok(/garden/.test(await pop(phone)), 'tapping "Garten" shows garden');
  ok(!(await phone.$('[data-testid=explain]')), 'no Explain button before answering');
  await phone.mouse.click(5, 5);
  ok(!(await phone.$('.word-pop')), 'tapping elsewhere closes it');
  await answer(phone, false);
  ok(!(await phone.$('.word-pop')), 'no meaning box pops up by answering');
  for (let i = 0; i < 4; i++) {
    const c = phone.locator('.choice').nth(i);
    const w = await c.locator('.choice-word').textContent();
    await c.click();
    t = await pop(phone);
    ok(!/No meaning/.test(t) && (await visible(phone)), `choice "${w}" after answering: ${t.slice(0, 60)}`);
  }
  await phone.screenshot({ path: path.join(OUT, 'w-choice.png') });
  await phone.click('.word-pop-close');
  await phone.click('[data-testid=explain] button');
  await phone.waitForSelector('.explain-box');
  ok(/anbauen|Tomate/.test(await phone.textContent('.explain-box')), 'Explain opens the explanation of this sentence');
  ok(!/\*/.test(await phone.textContent('.explain-box')), 'no stray * in the explanation');
  await phone.waitForTimeout(300);
  ok(await phone.evaluate(() => document.querySelector('.explain-box').getBoundingClientRect().bottom <= document.querySelector('.next-bar').getBoundingClientRect().top + 1), 'the explanation is not hidden behind the Next button');
  await phone.screenshot({ path: path.join(OUT, 'w-explain.png') });
  ok(!(await sideways(phone)), 'no sideways scrolling');

  const pc = await open({ viewport: { width: 1000, height: 900 } });
  await card(pc, GAP);
  await tap(pc, 'an');
  t = await pop(pc);
  ok(!/schalt/i.test(t), `tapping "an" before answering doesn’t give "Schalte" away: ${t.slice(0, 50)}`);
  await pc.keyboard.press('Escape');
  ok(!(await pc.$('.word-pop')), 'Escape closes it');
  await answer(pc, true);
  await tap(pc, 'an');
  ok(/anschalten/.test(await pop(pc)), '…and shows anschalten after answering');
  await pc.keyboard.press('Escape');
  await pc.keyboard.press('e');
  await pc.waitForSelector('.explain-box');
  ok(true, 'E opens the explanation');
  await pc.screenshot({ path: path.join(OUT, 'w-pc.png'), fullPage: true });
  await pc.keyboard.press('e');
  ok(!(await pc.$('.explain-box')), 'E closes it again');
  await card(pc, LV1);
  await answer(pc, true);
  await pc.keyboard.press('e');
  ok(!(await pc.$('[data-testid=explain]')), 'no Explain button on Level 1');
  const all = await pc.evaluate(async () => {
    const ex = await (await fetch('deck/explain/level-10.json')).json();
    return (await (await fetch('deck/level-10.json')).json()).filter((x) => !ex[x.id]?.why).length;
  });
  ok(all === 0, 'every Level 10 sentence has an explanation');

  const small = await open({ viewport: { width: 320, height: 568 } });
  await card(small, LONG);
  await answer(small, true);
  ok(!(await sideways(small)), '320 px: the long word still fits');
  await small.locator('.tap-word.filled').click();
  ok(/French teacher/.test(await pop(small)), 'tapping the answer shows its meaning');
  ok(await visible(small), '320 px: the box is fully visible');
  await small.screenshot({ path: path.join(OUT, 'w-small.png') });

  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await b.close();
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})();
