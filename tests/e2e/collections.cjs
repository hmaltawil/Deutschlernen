// Grammar topics, topics and A1–B2: pages, rounds, progress, Home. node collections.cjs [url]
const { chromium } = require('playwright');
const path = require('path');
const { ROOT, shots } = require('./_lib.cjs');
const U = process.argv[2] || 'http://localhost:4173/Deutschlernen/';
const C = (f) => require(path.join(ROOT, 'public/deck/collections', f + '.json'));
const index = C('index');
const gender = Object.fromEntries(C('grammar-101').map((x) => [x.id, x]));
const adj = Object.fromEntries(C('grammar-115').map((x) => [x.id, x]));
const food = new Set(Object.values(C('topics').food).flat());
let failed = 0;
const ok = (c, m) => {
  console.log(c ? 'PASS' : 'FAIL', m);
  if (!c) failed++;
};

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: 'dark', deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => page.screenshot({ path: path.join(shots(), n + '.png') });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  const cardId = () => page.$eval('.cloze-card', (e) => Number(e.dataset.id));
  const next = () => page.click('.next-bar .btn.primary');

  await page.goto(U + '#/');
  await page.waitForSelector('[data-testid=more-practice]');
  for (const g of ['grammar', 'topics', 'cefr']) {
    await page.goto(U + '#/practice/' + g);
    await page.waitForSelector('.set-row');
    ok((await page.$$('.set-row')).length === index[g].length && !(await wide()), `${g} page lists all ${index[g].length}, nothing sticks out`);
    await shot('sets-' + g);
  }

  // a grammar round
  await page.goto(U + '#/set/gender');
  await page.waitForSelector('.sent-row');
  ok(!(await wide()), 'collection page fits');
  await page.click('.level-actions a.primary');
  let wrongId;
  for (let i = 0; ; i++) {
    await page.waitForSelector('.choices, .summary-list');
    if (await page.$('.summary-list')) break;
    const id = await cardId();
    const x = gender[id];
    if (i === 0) {
      wrongId = id;
      ok(!!x, 'plays an exercise of the topic');
      // tapping the noun must not give the article away before the answer
      await page.evaluate((noun) => [...document.querySelectorAll('.cloze-card .tap-word')].find((w) => w.textContent === noun).click(), x.de.slice(x.c[1]).match(/\p{Lu}[\p{L}-]*/u)[0]);
      await page.waitForSelector('.word-pop .word-head');
      ok(!/^(der|die|das) /.test(await page.textContent('.word-pop .word-head')), 'tapping the noun shows no article before the answer');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.word-pop', { state: 'detached' });
    }
    const right = i > 0;
    const k = (await page.$$eval('.choice-word', (e) => e.map((y) => y.textContent))).findIndex((w) => (w === x.a) === right);
    await page.keyboard.press(String(k + 1));
    await page.waitForSelector('.feedback');
    if (i === 0) {
      ok((await page.textContent('[data-testid=grammar-note]')).trim() === x.n, `the rule shows after the answer ("${x.n}")`);
      ok((await page.getAttribute('.feedback a[href*=tatoeba]', 'href')).endsWith('/' + x.sid), 'links to the original sentence');
      await shot('grammar-card');
    }
    await next();
  }
  await page.goto(U + '#/set/gender');
  await page.waitForSelector('[data-testid=set-progress]');
  ok(/^10 of/.test(await page.textContent('[data-testid=set-progress]')), '10 exercises count as played');
  await page.click('.level-actions a:has-text("Review (1)")');
  await page.waitForSelector('.choices');
  ok((await cardId()) === wrongId, 'the wrong one is up for review in the topic');

  // hide the exercise that is up for review: gone from the reviews and not played again
  await page.click('.cloze-card [aria-label="More options"]');
  await page.waitForTimeout(500);
  ok((await page.$$('.menu [role=menuitem]')).length === 1, 'a grammar exercise can only be hidden by itself, not by its word');
  await page.click('.menu >> text=Hide this sentence');
  await page.waitForSelector('.hidden-note');
  await page.goto(U + '#/set/gender');
  await page.waitForSelector('.level-actions a:has-text("Review (0)")');
  ok(true, 'hidden: left out of the reviews');
  const unplayed = await page.$$eval('.sent-row:not(.is-hidden)', (e) => e.filter((r) => r.querySelector('.dot').title === 'Not played yet').map((r) => Number(r.dataset.id)));
  await page.click(`.sent-row[data-id="${unplayed[0]}"] [aria-label="More options"]`);
  await page.click('.menu >> text=Hide this sentence');
  await page.click('.level-actions a.primary');
  await page.waitForSelector('.choices');
  ok((await cardId()) === unplayed[1], 'Play skips a hidden exercise');

  // typed adjective endings show the base word
  await page.goto(U + '#/');
  await page.click('.seg button:has-text("Type")');
  await page.goto(U + '#/play?kind=mixed&set=adjectives');
  await page.waitForSelector('.blank-input');
  ok((await page.textContent('[data-testid=base-word]')).includes(adj[await cardId()].b), 'Type: the base word shows');
  await page.goto(U + '#/');
  await page.click('.seg button:has-text("Choose")');

  // a topic round: sentences of the topic, counted in their level; no level cards added to Home
  await page.goto(U + '#/play?kind=mixed&set=food');
  await page.waitForSelector('.choices');
  const id = await cardId();
  ok(food.has(id), 'a topic round plays sentences of the topic');
  await page.keyboard.press('1');
  await page.waitForSelector('.feedback');
  await page.goto(U + '#/');
  await page.waitForSelector('[data-recent]');
  ok((await page.$$eval('[data-recent]', (e) => e.map((x) => x.dataset.recent))).join() === 'food,adjectives,gender', 'Home shows the collections played last');
  ok((await page.$$('.level-card')).length === 1, 'Home keeps its level cards');
  ok((await page.textContent('.tile:has-text("Sentences played") .value')) === '1', 'grammar exercises are not counted as played sentences');
  await (await page.$('[data-testid=more-practice]')).scrollIntoViewIfNeeded();
  await shot('home-more-practice');
  ok(!(await wide()), 'Home fits');
  await page.reload();
  await page.waitForSelector('[data-recent]');
  await page.goto(U + '#/practice/topics');
  await page.waitForFunction(() => /^1\//.test(document.querySelector('[data-set=food] .set-count')?.textContent ?? ''));
  ok(true, 'topic progress is kept after a restart');
  await page.goto(U + '#/play?kind=mixed&set=nope');
  await page.waitForSelector('text=Could not load');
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
