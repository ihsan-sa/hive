// The app's first screen (setup.html, state "welcome") drawn in Chrome: what a person has to see before they press Install.
// Run: node test/first.js [picture folder]. Needs Chrome (HIVE_TEST_CHROME, else /usr/bin/google-chrome).
const assert = require('assert'), path = require('path'), fs = require('fs');
const { chromium } = require('playwright-core');
const page0 = path.join(__dirname, '..', 'setup.html'), out = process.argv[2];
// The reviewed consent words (SETUP-STARTED.md): a change to them needs a new review there first.
const CONSENT = "Tell Hive's makers how far setup gets. Only which setup step this computer reached (including that setup finished, even if you then choose to share nothing), the Hive version, the system and a random id. The country, region and internet provider the message came from are noted; your address isn't kept. No account, names or files.";
(async () => {
  assert.ok(require('../package.json').build.files.includes('build/first-screen.webp'), 'the picture is packed');
  const b = await chromium.launch({ executablePath: process.env.HIVE_TEST_CHROME || '/usr/bin/google-chrome' });
  const open = async (platform, w, h, found, colorScheme = 'light') => {
    const p = await b.newPage({ viewport: { width: w, height: h }, colorScheme });
    await p.addInitScript(() => { window.cbs = {}; window.hive = new Proxy({ version: '0', rosetta: false, on: (n, f) => { cbs[n] = f; } }, { get: (t, k) => k in t ? t[k] : () => Promise.resolve(null) }); });
    await p.goto('file://' + page0);
    await p.evaluate(([platform, found]) => cbs.state('welcome', { platform, found }), [platform, found]);
    await p.waitForFunction(() => { const i = document.querySelector('#look img'); return i.complete && i.naturalWidth > 0; }, null, { timeout: 5000 });
    return p;
  };
  const jobs = [];
  for (const [platform, needs] of [['win32', /5 GB free/], ['darwin', /15 GB free/], ['linux', /asks you to accept/]]) {
    for (const [w, h] of [[1280, 860], [1280, 600], [1000, 600], [390, 844]]) jobs.push(async () => {
      const at = `${platform} ${w}x${h}`, p = await open(platform, w, h);
      const r = await p.evaluate(() => { const q = s => document.querySelector(s), box = e => e.getBoundingClientRect().toJSON(); return {
        install: box(q('section.opt.def button')), label: q('section.opt.def button').textContent, look: box(q('#look img')), h1: getComputedStyle(q('h1')).outlineStyle, on: document.activeElement.id,
        wide: q('#page').scrollWidth - q('#page').clientWidth, consent: q('label.checkin').textContent, ticked: q('#checkin').checked, said: q('section.opt.def').textContent }; });
      if (out) await p.screenshot({ path: path.join(out, `first-${platform}-${w}x${h}.png`) });
      assert.strictEqual(r.label, 'Install on this computer');
      if (w >= 940) { assert.ok(r.install.bottom <= h, `${at}: Install is in view (its foot is at ${r.install.bottom})`); assert.ok(r.look.top < h / 2 && r.look.left > r.install.right && r.look.width > 400, `${at}: the picture is beside it`); }
      assert.ok(r.wide <= 0, `${at}: nothing wider than the window`);
      assert.strictEqual(r.h1, 'none', `${at}: no box round the heading`); assert.strictEqual(r.on, 'title', `${at}: a screen reader starts at the heading`);
      assert.strictEqual(r.consent, CONSENT, `${at}: the reviewed consent words`); assert.ok(r.ticked);
      assert.ok(/Claude Pro or Max, ChatGPT Plus or Pro, or an Anthropic or OpenRouter API key/.test(r.said) && needs.test(r.said), `${at}: the plan and what the install needs`);
      await p.close();
    });
  }
  jobs.push(async () => {   // a Hive found in the person's own WSL goes on top, and Install is no longer the first choice
    const p = await open('win32', 1280, 860, 'Ubuntu');
    assert.strictEqual(await p.locator('section.opt.def').count(), 1); assert.strictEqual(await p.locator('section.opt.def button').textContent(), 'Open it');
    assert.ok((await p.locator('section.opt').nth(1).textContent()).startsWith('Set up another Hive on this computerThis one would be separate from the one in Ubuntu.'));
    if (out) await p.screenshot({ path: path.join(out, 'first-found.png') });
    await p.evaluate(() => cbs.state('installing', {})); assert.ok(!await p.locator('#look').isVisible(), 'the picture is on the first screen only');
    await p.evaluate(() => { cbs.log('[1/6] Getting Ubuntu (about 350 MB) ......\n'); cbs.step({ n: 2, of: 6, name: 'Preparing the <b>Hive</b> system' }); });
    assert.strictEqual(await p.locator('#step').textContent(), 'Step 2 of 6: Preparing the <b>Hive</b> system', 'set as text');
    await p.evaluate(() => cbs.step({ n: 2, of: 6, name: 'Preparing the Hive system' }));
    if (out) await p.screenshot({ path: path.join(out, 'installing.png') });
    const d = await open('win32', 1280, 860, null, 'dark'); if (out) await d.screenshot({ path: path.join(out, 'first-dark.png') });
  });
  jobs.push(async () => {   // an old Hive (v0.x) on the PC: its line sits in the Install card, and Install is still in view
    for (const [w, h] of [[1280, 860], [1000, 700], [390, 844]]) {
      const p = await open('win32', w, h);
      assert.strictEqual(await p.locator('#old').count(), 0, 'none without one');
      await p.evaluate(() => { cbs.old({ program: true, folder: 'C:\\Users\\alexandra\\Documents\\hive', pending: false }); cbs.old({ program: true, folder: '', pending: false }); });
      assert.strictEqual(await p.locator('section.opt.def #old').count(), 1, 'said once');
      const r = await p.evaluate(() => ({ foot: document.querySelector('section.opt.def button').getBoundingClientRect().bottom, wide: document.querySelector('#page').scrollWidth - document.querySelector('#page').clientWidth }));
      if (out) await p.screenshot({ path: path.join(out, `first-old-${w}x${h}.png`) });
      if (w >= 940) assert.ok(r.foot <= h, `${w}x${h} with an old Hive: Install is in view (its foot is at ${r.foot})`);
      assert.ok(r.wide <= 0, 'nothing wider than the window');
      await p.close();
    }
  });
  for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map(j => j()));
  await b.close();
  console.log('ok first screen');
})().catch(e => { console.error(e); process.exit(1); });
