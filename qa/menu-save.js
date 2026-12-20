// Keyboard-only menus, pause, restart, game over and save-persistence checks.
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const EVIDENCE = path.join(__dirname, 'evidence');
fs.mkdirSync(EVIDENCE, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lines = [];
const log = (...a) => { const s = a.join(' '); console.log(s); lines.push(s); };
function assert(c, m) { if (!c) throw new Error('ASSERT FAILED: ' + m); }

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const consoleMessages = [], pageErrors = [];
  page.on('console', m => consoleMessages.push(m.type() + ': ' + m.text()));
  page.on('pageerror', e => pageErrors.push(String(e)));
  const snap = () => page.evaluate(() => window.__APOLLO__.snapshot());
  const active = () => page.evaluate(() => { const e = document.activeElement; return e ? { tag: e.tagName, id: e.id || '', action: (e.dataset && e.dataset.action) || '', level: (e.dataset && e.dataset.level) || '', text: (e.innerText || '').trim().slice(0, 40) } : null; });
  async function tabTo(label, match, max = 80) {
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
    await sleep(400);
  }
  try {
    await boot();
    log('[BOOT] fresh title');

    // Focus order on title.
    const order = [];
    await page.keyboard.press('Tab'); order.push(await active());
    for (let i = 0; i < 7; i++) { await page.keyboard.press('Tab'); order.push(await active()); }
    log('[TITLE] focus order: ' + order.map(o => o.id || o.tag).join(' -> '));
    assert(order[0].id === 'btnPlay', 'first tab lands on PLAY');

    // How To Play + Escape.
    await tabTo('How To Play', a => a.id === 'btnHow'); await page.keyboard.press('Enter'); await sleep(150);
    let s = await snap(); assert(s.state === 'howto' && s.overlay.screen === 'screenHow', 'How To Play opens');
    await page.keyboard.press('Escape'); await sleep(150);
    s = await snap(); assert(s.state === 'title', 'Escape closes How To Play');
    log('[MENU] How To Play open + Escape back OK');

    // Credits + keyboard Back button.
    await tabTo('Credits', a => a.id === 'btnCredits'); await page.keyboard.press('Enter'); await sleep(150);
    s = await snap(); assert(s.state === 'credits' && s.overlay.screen === 'screenCredits', 'Credits opens');
    await tabTo('Credits BACK', a => a.action === 'back'); await page.keyboard.press('Enter'); await sleep(150);
    s = await snap(); assert(s.state === 'title', 'Credits BACK returns to title');
    log('[MENU] Credits open + Back button OK');

    // Level Select fresh: 1 unlocked, 4 locked, disabled cards cannot start.
    await tabTo('Level Select', a => a.id === 'btnLevels'); await page.keyboard.press('Enter'); await sleep(200);
    s = await snap(); assert(s.state === 'levels' && s.overlay.screen === 'screenLevels', 'Level Select opens');
    let cards = await page.locator('#levelGrid .levelCard').evaluateAll(els => els.map(e => ({ disabled: e.disabled, text: e.innerText.replace(/\s+/g, ' ').trim() })));
    assert(cards.length === 5 && cards.filter(c => c.disabled).length === 4, 'fresh level select has 4 locked cards');
    log('[LEVEL SELECT fresh] ' + cards.map((c, i) => `${i + 1}:${c.disabled ? 'locked' : 'open'}`).join(' '));
    await page.keyboard.press('Escape'); await sleep(150);
    s = await snap(); assert(s.state === 'title', 'Escape closes Level Select');

    // Mute toggle + persistence across reload.
    await page.keyboard.press('KeyM'); await sleep(120);
    s = await snap(); assert(s.save.settings.muted === true, 'M mutes');
    await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready); await sleep(350);
    s = await snap(); assert(s.save.settings.muted === true, 'muted setting persists after reload');
    log('[SAVE] mute persisted across reload');
    await page.keyboard.press('KeyM'); await sleep(120);
    s = await snap(); assert(s.save.settings.muted === false, 'M unmutes');

    // Volume slider via keyboard + persistence.
    const mf = await tabTo('Music slider', a => a.id === 'titleMusic');
    assert(mf.tag === 'INPUT', 'music slider is focusable');
    for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowLeft'); await sleep(50); }
    s = await snap();
    const musicVol = s.save.settings.music;
    assert(musicVol < 0.55, 'ArrowLeft lowers music volume');
    const iconMuted = await page.locator('#titleSound img').getAttribute('src');
    await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready); await sleep(350);
    s = await snap(); assert(Math.abs(s.save.settings.music - musicVol) < 0.001, 'music volume persists after reload');
    log(`[SAVE] keyboard volume change persisted (music=${musicVol.toFixed(2)})`);

    // Start via keyboard and verify AudioContext unlocks on a real key press.
    await tabTo('PLAY', a => a.id === 'btnPlay'); await page.keyboard.press('Enter'); await sleep(200);
    for (let i = 0; i < 14; i++) { s = await snap(); if (s.state !== 'story') break; await page.keyboard.press('Space'); await sleep(140); }
    s = await snap(); assert(s.state === 'playing' && s.idx === 0, 'playing level 1');
    log(`[AUDIO] state=${s.audio} track=${s.music} after keyboard unlock`);
    await page.evaluate(() => window.__APOLLO__.skipIntro()); await sleep(80);

    // Pause freezes level time; P resumes.
    await sleep(300);
    const tA = (await snap()).stats.time;
    await page.keyboard.press('KeyP'); await sleep(120);
    s = await snap(); assert(s.state === 'paused' && s.overlay.screen === 'screenPause', 'P pauses');
    await sleep(450);
    const sPaused = await snap(); assert(Math.abs(sPaused.stats.time - (await snap()).stats.time) < 0.02 && Math.abs(sPaused.stats.time - tA) < 0.6, 'time frozen while paused');
    await page.keyboard.press('KeyP'); await sleep(150);
    s = await snap(); assert(s.state === 'playing', 'P resumes');
    await sleep(220);
    assert((await snap()).stats.time > sPaused.stats.time + 0.1, 'time advances after resume');
    log('[PAUSE] P pause/resume freezes and restores level clock');

    // Esc pause -> Restart Level via keyboard.
    await page.keyboard.press('Escape'); await sleep(120);
    s = await snap(); assert(s.state === 'paused', 'Escape pauses');
    const rf = await tabTo('Restart Level', a => a.id === 'btnRestart'); await page.keyboard.press('Enter'); await sleep(200);
    s = await snap(); assert(s.state === 'playing' && s.stats.time < 1.0 && s.player.x < 180, 'Restart Level resets level');
    log('[PAUSE] Restart Level resets position and clock');

    // Pause -> Level Select -> play chapter 1 via card.
    await page.keyboard.press('KeyP'); await sleep(120);
    await tabTo('Pause Level Select', a => a.id === 'btnPauseLevels'); await page.keyboard.press('Enter'); await sleep(200);
    s = await snap(); assert(s.state === 'levels', 'Pause -> Level Select');
    const lc = await tabTo('chapter 1 card', a => a.level === '0'); await page.keyboard.press('Enter'); await sleep(200);
    s = await snap(); assert(s.state === 'playing' && s.idx === 0, 'Level Select card starts chapter 1');
    log('[MENU] Pause -> Level Select -> chapter card starts level');

    // Pause -> Title Screen.
    await page.keyboard.press('KeyP'); await sleep(120);
    await tabTo('Pause Title Screen', a => a.id === 'btnPauseTitle'); await page.keyboard.press('Enter'); await sleep(180);
    s = await snap(); assert(s.state === 'title' && s.overlay.screen === 'screenTitle', 'Pause -> Title');
    log('[MENU] Pause -> Title Screen OK');

    // Game over -> Retry Checkpoint (debug bridge only sets up the failure state).
    await page.evaluate(() => window.__APOLLO__.startLevel(0)); await sleep(200);
    const before = await snap();
    await page.evaluate(() => window.__APOLLO__.hurt(250)); await sleep(200);
    s = await snap(); assert(s.state === 'gameover' && s.overlay.screen === 'screenGameOver' && s.player.dead, 'lethal damage opens Game Over');
    const goText = await page.locator('#screenGameOver').innerText();
    assert(/APOLLO LOST HIS WAY/i.test(goText), 'game over panel renders');
    const retryFocus = await tabTo('Retry Checkpoint', a => a.id === 'btnRetry'); await page.keyboard.press('Enter'); await sleep(230);
    s = await snap(); assert(s.state === 'playing' && s.player.health === 100 && !s.player.dead, 'Retry Checkpoint restores playable state');
    log(`[GAME OVER] Retry focus="${retryFocus.text}" restored hp=${s.player.health} at x=${s.player.x.toFixed(0)}`);
    await page.screenshot({ path: path.join(EVIDENCE, 'after-retry.png') });

    // Fresh save must still be empty (no accidental completion).
    s = await snap();
    assert(Object.keys(s.save.completed).length === 0 && s.save.unlocked === 1, 'testing did not alter completion save');
    const errors = consoleMessages.filter(m => m.startsWith('error'));
    assert(errors.length === 0 && pageErrors.length === 0, 'no console or page errors');
    log(`[CHECKS] consoleErrors=${errors.length} pageErrors=${pageErrors.length}`);
    log('[PASS] menus/save pass complete');
    fs.writeFileSync(path.join(EVIDENCE, 'menu-save.log'), lines.join('\n') + '\n');
  } catch (e) {
    log('[FAIL] ' + (e && e.stack || e));
    log('[CONSOLE] ' + JSON.stringify(consoleMessages));
    fs.writeFileSync(path.join(EVIDENCE, 'menu-save.log'), lines.join('\n') + '\n');
    await page.screenshot({ path: path.join(EVIDENCE, 'menu-save-failure.png') }).catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
