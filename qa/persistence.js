// Save persistence, reload/resume and ending PLAY AGAIN checks.
// Real keyboard inputs + a real playthrough of chapter 1 with qa/bot.js.
// The debug bridge is used only for read-only snapshots and (for the final
// fixture) to mark chapter 5 complete so the ending screen can be reached
// without replaying the whole game; the main ending proof is playthrough.js.
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { playLevel, sleep } = require('./bot');
const EVIDENCE = path.join(__dirname, 'evidence');
fs.mkdirSync(EVIDENCE, { recursive: true });
const lines = [];
const log = (...a) => { const s = a.join(' '); console.log(s); lines.push(s); };
function assert(c, m) { if (!c) throw new Error('ASSERT FAILED: ' + m); }

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const consoleErrors = [], pageErrors = [], requests = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('request', r => requests.push(r.url()));
  const snap = () => page.evaluate(() => window.__APOLLO__.snapshot());
  const active = () => page.evaluate(() => { const e = document.activeElement; return e ? { tag: e.tagName, id: e.id || '', action: (e.dataset && e.dataset.action) || '', level: (e.dataset && e.dataset.level) || '', text: (e.innerText || '').trim().slice(0, 40) } : null; });
  async function tabTo(label, match, max = 100) {
    let cur = await active();
    if (cur && match(cur)) return cur;
    const seen = new Set();
    for (let i = 0; i < max; i++) {
      await page.keyboard.press('Tab'); await sleep(25);
      cur = await active();
      const sig = JSON.stringify(cur);
      if (match(cur)) return cur;
      if (seen.has(sig)) throw new Error('focus loop seeking ' + label + ': ' + JSON.stringify(cur));
      seen.add(sig);
    }
    throw new Error('could not Tab to ' + label);
  }
  async function boot() {
    await page.goto('http://127.0.0.1:3000/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready);
    await sleep(350);
  }
  async function reload() {
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready);
    await sleep(350);
  }
  async function advanceStory(label) {
    for (let i = 0; i < 24; i++) {
      const s = await snap();
      if (s.state !== 'story') return;
      log(`[STORY] ${label}: ${s.story.key} panel ${s.story.i + 1}/${s.story.total} "${s.story.title}"`);
      await page.keyboard.press('Space'); await sleep(190);
    }
    throw new Error('story did not finish: ' + label);
  }
  try {
    // ---- 1. Fresh boot, real keyboard play of chapter 1 ----
    await boot();
    let s = await snap();
    assert(s.state === 'title', 'fresh boot lands on title');
    log('[BOOT] fresh title, unlocked=' + s.save.unlocked);
    const play = await tabTo('PLAY', a => a.id === 'btnPlay');
    log(`[KEY] Tab focus: #${play.id} "${play.text}"`);
    await page.keyboard.press('Enter'); await sleep(250);
    await advanceStory('opening');
    s = await snap();
    assert(s.state === 'playing' && s.idx === 0, 'PLAY starts chapter 1 after opening story');
    const r = await playLevel(page, { maxMs: 60000 });
    assert(r.ok && r.snap.state === 'complete' && r.snap.idx === 0, 'chapter 1 completed with real inputs');
    log(`[PLAY] chapter 1 complete: elapsed=${(r.elapsed / 1000).toFixed(1)}s score=${r.snap.lastResult.score} stars=${r.snap.lastResult.stars} hp=${r.snap.player.health}`);
    await sleep(200);
    let saved = JSON.parse(await page.evaluate(() => localStorage.getItem('apollo_pound_break_save_v1')) || '{}');
    log(`[SAVE] after chapter 1: unlocked=${saved.unlocked} completed=${Object.keys(saved.completed || {}).join(',')} best1=${saved.best && saved.best['1'] ? JSON.stringify({ score: saved.best['1'].score, toys: saved.best['1'].toys, toysTotal: saved.best['1'].toysTotal, stars: saved.best['1'].stars }) : 'none'}`);
    assert(saved.unlocked === 2 && saved.completed && saved.completed['1'] === true, 'save records chapter 1 completion and unlock 2');
    assert(saved.best && saved.best['1'] && saved.best['1'].toysTotal === 8, 'save best record includes toysTotal');

    // ---- 2. Reload: save persists, level select shows real results ----
    await reload();
    s = await snap();
    log(`[RELOAD] state=${s.state} overlay=${s.overlay.screen} unlocked=${s.save.unlocked} completed=${Object.keys(s.save.completed).join(',')}`);
    assert(s.state === 'title' && s.overlay.screen === 'screenTitle', 'reload lands on title');
    assert(s.save.unlocked === 2 && s.save.completed['1'] === true, 'save survives reload');
    const lvBtn = await tabTo('LEVEL SELECT', a => a.action === 'levels');
    await page.keyboard.press('Enter'); await sleep(250);
    s = await snap();
    assert(s.state === 'levels' && s.overlay.screen === 'screenLevels', 'level select opens from title with keyboard');
    const cards = await page.locator('#levelGrid .levelCard').evaluateAll(els => els.map(e => ({ text: e.innerText.replace(/\s+/g, ' ').trim(), disabled: e.disabled })));
    cards.forEach((c, i) => log(`[LEVELS] ${i + 1}: locked=${c.disabled} | ${c.text}`));
    assert(cards.length === 5, 'five chapter cards');
    assert(!cards[0].disabled && /REPLAY/.test(cards[0].text) && /Best \d+/.test(cards[0].text) && /Toys \d+\/8/.test(cards[0].text), 'chapter 1 card shows saved best score, toys total and REPLAY');
    assert(!cards[1].disabled && /PLAY/.test(cards[1].text) && /Not finished yet/.test(cards[1].text), 'chapter 2 unlocked with PLAY and not finished');
    assert(cards.slice(2).every(c => c.disabled), 'chapters 3-5 still locked');
    await page.screenshot({ path: path.join(EVIDENCE, 'persistence-levels.png') });

    // Keyboard replay of chapter 1 from the level card.
    const card = await tabTo('chapter 1 card', a => a.level === '0');
    await page.keyboard.press('Enter'); await sleep(300);
    s = await snap();
    assert(s.state === 'playing' && s.idx === 0, 'Enter on chapter 1 card starts chapter 1');
    await page.evaluate(() => window.__APOLLO__.skipIntro()); await sleep(80);
    const x0 = s.player.x;
    await page.keyboard.down('KeyD'); await sleep(350); await page.keyboard.up('KeyD'); await sleep(80);
    s = await snap();
    log(`[REPLAY] chapter1 started from card; KeyD moved x ${x0.toFixed(0)} -> ${s.player.x.toFixed(0)}`);
    assert(s.player.x > x0 + 30, 'keyboard movement works in replayed chapter');
    await page.keyboard.press('Escape'); await sleep(180);
    s = await snap();
    assert(s.state === 'paused', 'Escape pauses');
    const titleBtn = await tabTo('TITLE SCREEN', a => a.action === 'title');
    await page.keyboard.press('Enter'); await sleep(200);
    s = await snap();
    assert(s.state === 'title', 'pause menu returns to title with keyboard');

    // ---- 3. PLAY resumes at the next unfinished chapter after reload ----
    const play2 = await tabTo('PLAY', a => a.id === 'btnPlay');
    await page.keyboard.press('Enter'); await sleep(250);
    s = await snap();
    log(`[RESUME] title PLAY -> story=${s.story ? s.story.key : 'none'} state=${s.state}`);
    assert(s.state === 'story' && s.story.key === 'beat1', 'PLAY resumes at the chapter 1 -> 2 bridge story, not the opening');
    await advanceStory('beat1');
    s = await snap();
    assert(s.state === 'playing' && s.idx === 1 && s.level.id === 2, 'resume starts chapter 2 gameplay');
    log(`[RESUME] chapter 2 playing: idx=${s.idx} level=${s.level.id} hp=${s.player.health}`);
    await reload();
    s = await snap();
    assert(s.state === 'title' && s.save.unlocked === 2, 'second reload preserves progress');

    // ---- 4. Ending PLAY AGAIN path (fixture: mark chapter 5 complete via bridge) ----
    await page.evaluate(() => { window.__APOLLO__.startLevel(4); });
    await sleep(250);
    s = await snap();
    assert(s.state === 'playing' && s.idx === 4, 'fixture: chapter 5 loaded');
    await page.evaluate(() => { window.__APOLLO__.finishLevel(); });
    await sleep(250);
    s = await snap();
    assert(s.state === 'complete' && s.idx === 4, 'fixture: chapter 5 complete screen');
    log(`[FIXTURE] chapter 5 complete via bridge: unlocked=${s.save.unlocked}`);
    const next = await tabTo('FINAL CUTSCENE', a => a.id === 'btnNextLevel');
    log(`[KEY] Tab focus: #${next.id} "${next.text}"`);
    await page.keyboard.press('Enter'); await sleep(250);
    await advanceStory('ending');
    s = await snap();
    assert(s.state === 'ending' && s.overlay.screen === 'screenEnding', 'ending screen shown');
    const again = await tabTo('PLAY AGAIN', a => a.action === 'play-again');
    log(`[KEY] Tab focus: PLAY AGAIN (${again.action})`);
    await page.screenshot({ path: path.join(EVIDENCE, 'persistence-ending.png') });
    await page.keyboard.press('Enter'); await sleep(250);
    s = await snap();
    log(`[PLAY AGAIN] -> story=${s.story ? s.story.key : 'none'} state=${s.state}`);
    assert(s.state === 'story' && s.story.key === 'opening', 'PLAY AGAIN restarts from the opening story');
    await advanceStory('opening');
    s = await snap();
    assert(s.state === 'playing' && s.idx === 0 && s.level.id === 1, 'PLAY AGAIN starts chapter 1');

    await reload();
    s = await snap();
    saved = JSON.parse(await page.evaluate(() => localStorage.getItem('apollo_pound_break_save_v1')) || '{}');
    log(`[FINAL SAVE] after reload: unlocked=${saved.unlocked} completed=${Object.keys(saved.completed || {}).join(',')} bestKeys=${Object.keys(saved.best || {}).join(',')}`);
    assert(s.state === 'title' && saved.completed['5'] === true && saved.best['5'], 'chapter 5 result and save persist after reload');

    const external = requests.filter(u => !u.startsWith('http://127.0.0.1:3000/index.html'));
    log(`[CHECKS] consoleErrors=${consoleErrors.length} pageErrors=${pageErrors.length} requests=${requests.length} externalRequests=${external.length}`);
    assert(consoleErrors.length === 0, 'zero console errors');
    assert(pageErrors.length === 0, 'zero page errors');
    assert(external.length === 0, 'zero external requests');
    log('[PASS] persistence, reload resume, level select stats and PLAY AGAIN verified');
    fs.writeFileSync(path.join(EVIDENCE, 'persistence.log'), lines.join('\n') + '\n');
  } catch (e) {
    log('[FAIL] ' + (e && e.stack || e));
    fs.writeFileSync(path.join(EVIDENCE, 'persistence.log'), lines.join('\n') + '\n');
    await page.screenshot({ path: path.join(EVIDENCE, 'persistence-failure.png') }).catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
