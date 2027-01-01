// Sentence search, and hiding a sentence or every sentence with a missing word.
const { chromium } = require('playwright');
const path = require('path');
const { shots } = require('./_lib.cjs');

const U = process.argv[2];
let failed = 0;
const ok = (c, m) => (console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`), c || failed++);

(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => page.screenshot({ path: path.join(shots(), `${n}.png`) });
  const cardId = () => page.$eval('.cloze-card', (e) => Number(e.dataset.id));
  const total = async () => Number((await page.textContent('[role=status]')).replace(/\D/g, ''));
  const wordOf = (id) => page.evaluate(async (i) => (await (await fetch('deck/level-01.json')).json()).find((x) => x.id === i).a, id);
  const noScroll = async (m) => ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scrolling: ${m}`);

  // 1. search
  await page.goto(U + '#/levels');
  await page.click('.search-link');
  await page.fill('.search-input', 'gehen');
  await page.waitForSelector('.sent-row', { timeout: 20000 });
  const words = await page.$$eval('.sent-row .de b', (e) => e.slice(0, 20).map((x) => x.textContent));
  ok(words[0].toLowerCase() === 'gehen' && words.some((w) => /^(ging|geht|gegangen)/i.test(w)), `"gehen" finds its forms (${words.slice(0, 8).join(', ')})`);
  await shot('search');
  await noScroll('search');
  await page.fill('.search-input', 'schoen');
  await page.waitForFunction(() => /schön/i.test(document.querySelector('.sent-row .de')?.textContent ?? ''));
  ok(true, '"schoen" finds "schön"');
  await page.fill('.search-input', 'weather');
  await page.click('.seg button:text-is("English")');
  await page.waitForFunction(() => /weather/i.test(document.querySelector('.sent-row .small')?.textContent ?? ''));
  await page.waitForFunction(() => location.hash === '#/search?q=weather&in=en');
  const hits = await total();
  await page.click('.nav a:has-text("Stats")');
  await page.goBack();
  await page.waitForSelector('.sent-row');
  ok((await page.inputValue('.search-input')) === 'weather' && (await total()) === hits, 'the back button returns to the same search');
  await page.fill('.search-input', 'xyzxyz');
  await page.waitForSelector('text=No sentences found');
  ok(true, 'a search without results says so');

  // 2. hide from a card before answering: the answer isn't named; Undo; next card
  await page.goto(U + '#/play?kind=new&level=1');
  await page.waitForSelector('.choices');
  const first = await cardId();
  await page.click('.cloze-card [aria-haspopup=menu]');
  await page.waitForSelector('.menu >> text=missing word', { timeout: 10000 }).catch(() => {});
  const menuText = await page.textContent('.menu');
  ok(!menuText.toLowerCase().split(/[^\p{L}]+/u).includes((await wordOf(first)).toLowerCase()), `the menu doesn't give the answer away (${menuText.trim()})`);
  await shot('hide-menu');
  await page.click('.menu >> text=Hide this sentence');
  await page.waitForSelector('.hidden-note');
  ok(await page.$eval('.choice', (e) => e.disabled), 'a hidden card can’t be answered');
  await shot('hidden-card');
  await page.click('.hidden-note button');
  ok(!(await page.$('.hidden-note')) && !(await page.$eval('.choice', (e) => e.disabled)), 'Undo brings the question back');
  await page.keyboard.press('h');
  await page.waitForSelector('.hidden-note');
  await page.keyboard.press('Enter');
  await page.waitForFunction((id) => Number(document.querySelector('.cloze-card')?.dataset.id) !== id, first);
  ok(true, 'H hides, Enter goes on to the next card');

  // 3. answer wrong, then hide: it isn't due
  const second = await cardId();
  const answer = await wordOf(second);
  const options = await page.$$eval('.choice-word', (e) => e.map((x) => x.textContent));
  await page.keyboard.press(String(options.findIndex((o) => o !== answer) + 1));
  await page.waitForSelector('.feedback');
  await page.keyboard.press('h');
  await page.waitForSelector('.hidden-note');
  await page.click('button[aria-label="Quit round"]');
  await page.waitForSelector('[data-list=hidden]');
  ok(/(^|\D)2\ssentences/.test(await page.textContent('[data-list=hidden]')), 'Home lists 2 hidden sentences');
  ok(/\b0 due/.test(await page.textContent('.hero')), 'a hidden sentence is not due for review');
  await page.locator('[data-list=hidden]').scrollIntoViewIfNeeded();
  await shot('home-hidden');
  await page.goto(U + '#/play?kind=new&level=1');
  await page.waitForSelector('.choices');
  ok(![first, second].includes(await cardId()), 'hidden sentences are left out of new rounds');

  // 4. after a reload they are still hidden; Show again brings one back with its progress
  await page.goto(U + '#/list/hidden');
  await page.reload();
  await page.waitForSelector('.sent-row');
  ok((await page.$$('.sent-row')).length === 2, 'still hidden after a reload');
  await shot('hidden-list');
  await page.click(`.sent-row[data-id="${second}"] button:has-text("Show again")`);
  await page.waitForFunction(() => document.querySelectorAll('.sent-row').length === 1);
  await page.goto(U + '#/');
  await page.waitForSelector('.hero');
  ok(/\b1 due/.test(await page.textContent('.hero')), 'shown again, it is due as before');

  // 5. hide a whole word from search
  await page.goto(U + '#/search?q=besser&in=de');
  await page.waitForSelector('.sent-row');
  await page.click('.sent-row [aria-haspopup=menu]');
  const all = page.locator('.menu button', { hasText: 'Hide all' });
  await all.waitFor();
  await shot('search-menu');
  const n = Number((await all.textContent()).match(/all (\d+)/)[1]);
  await all.click();
  await page.waitForSelector('.sent-row.is-hidden');
  ok(n > 1 && (await page.$$('.sent-row.is-hidden')).length === n, `hides all ${n} sentences with the word`);
  await shot('search-hidden-word');
  await noScroll('hidden rows');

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
