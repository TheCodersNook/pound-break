// Regression checks for the round-1 / round-2 playtest defect list.
// Real browser events wherever the player would use them; the debug bridge is
// used only as a fixture (start a level, place Apollo, read state, finish).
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
  const errors = [], pageErrors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => pageErrors.push(String(e)));
    const snap = () => page.evaluate(() => window.__APOLLO__.snapshot());
    const skip = async () => { await page.evaluate(() => window.__APOLLO__.skipIntro()); await sleep(70); };
    await page.goto('http://127.0.0.1:3000/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready);
    await sleep(400);

    // ---- Title: clean logo file, PLAY label, Esc focuses PLAY ----
    let s = await snap();
    assert(s.state === 'title' && s.save.unlocked === 1, 'fresh title');
    const logoOk = await page.evaluate(() => { const im = document.getElementById('titleLogo'); return im.complete && im.naturalWidth === 1024 && im.naturalHeight === 512; });
    assert(logoOk, 'clean 1024x512 title logo loaded');
    await page.keyboard.press('Escape'); await sleep(80);
    assert(await page.evaluate(() => document.activeElement && document.activeElement.id === 'btnPlay'), 'Esc on title focuses PLAY (not a dead key)');
    log('[TITLE] clean logo loaded, PLAY label, Esc focuses PLAY');

    // ---- Story: NEXT completes typing first, tap advances, P pauses, M mutes ----
    await page.locator('#btnPlay').click(); await sleep(220);
    s = await snap();
    const beforeLen = s.overlay.storyText.length, beforeI = s.story.i;
    await page.keyboard.press('Space'); await sleep(90);
    s = await snap();
    assert(s.story.i === beforeI && s.overlay.storyText.length > beforeLen, 'first NEXT completes the typewriter line in place');
    const fullLen = s.overlay.storyText.length;
    await page.keyboard.press('Space'); await sleep(120);
    s = await snap();
    assert(s.story.i === beforeI + 1, 'second NEXT advances the panel only after the line is complete');
    log(`[STORY TYPING] complete-first works (${beforeLen} -> ${fullLen} chars, panel ${beforeI} -> ${s.story.i})`);
    await page.keyboard.press('KeyP'); await sleep(100); s = await snap();
    assert(s.state === 'story' && s.story.paused === true, 'P pauses a cutscene');
    const t0 = s.time; await sleep(160); assert((await snap()).time >= t0, 'story clock monotonic');
    await page.keyboard.press('KeyP'); await sleep(90); s = await snap();
    assert(s.story.paused === false, 'P resumes a cutscene');
    await page.keyboard.press('KeyM'); await sleep(50); s = await snap(); assert(s.muted === true, 'M mutes during story');
    await page.keyboard.press('KeyM'); await sleep(50); s = await snap(); assert(s.muted === false, 'M unmutes during story');
    const iBeforeTap = s.story.i;
    await page.keyboard.press('Space'); await sleep(80); // finish typing
    await page.locator('#game').click({ position: { x: 640, y: 300 } }); await sleep(120);
    s = await snap(); assert(s.story.i === iBeforeTap + 1, 'tapping the scene advances the story');
    log('[STORY INPUT] P pause/resume, M mute/unmute, tap-to-advance work');
    await page.locator('#storySkip').click(); await sleep(200);
    s = await snap(); assert(s.state === 'playing' && s.idx === 0, 'skip enters chapter 1');

    // ---- Intro lock ----
    const ix0 = (await snap()).player.x;
    await page.keyboard.down('KeyD'); await sleep(300); await page.keyboard.up('KeyD');
    const ix1 = (await snap()).player.x;
    assert(ix1 - ix0 < 1, 'chapter banner locks movement');
    await skip();
    const ix2 = (await snap()).player.x;
    await page.keyboard.down('KeyD'); await sleep(300); await page.keyboard.up('KeyD');
    const ix3 = (await snap()).player.x;
    assert(ix3 - ix2 > 60, 'movement works after the banner / skipIntro');
    log(`[INTRO] dx during banner=${(ix1 - ix0).toFixed(2)}, after skip=${(ix3 - ix2).toFixed(1)}`);

    // ---- Hold jump / hold bark auto-repeat ----
    // Apollo is only grounded for 1-2 frames between held hops, so count
    // take-offs by the jump impulse (vy resets to about -540) rather than by onGround.
    let takeoffs = 0, lastTakeoff = 0, maxRise = 0;
    const holdT0 = Date.now();
    await page.keyboard.down('Space');
    while (Date.now() - holdT0 < 1700) {
      await sleep(30); const p = (await snap()).player;
      if (p.vy < -400 && Date.now() - lastTakeoff > 350) { takeoffs++; lastTakeoff = Date.now(); }
      maxRise = Math.max(maxRise, 612 - p.y);
    }
    await page.keyboard.up('Space'); await sleep(400);
    assert(takeoffs >= 2, 'holding jump keeps hopping');
    let barks = 0, prevCd = 0;
    await page.keyboard.down('KeyF');
    for (let i = 0; i < 40; i++) {
      await sleep(45); const cd = (await snap()).player.barkCooldown;
      if (prevCd <= 0.06 && cd > 0.3) barks++;
      prevCd = cd;
    }
    await page.keyboard.up('KeyF');
    assert(barks >= 2, 'holding F keeps barking');
    log(`[HOLD INPUT] jump takeoffs=${takeoffs}, barks=${barks} in ~2s holds`);

    // ---- Health tiers + bar colours at boundaries and empty cells dark at 25% ----
    const tiers = {};
    for (const hp of [76, 75, 26, 25]) { await page.evaluate(v => window.__APOLLO__.setHealth(v), hp); await sleep(40); tiers[hp] = (await snap()).tier.color; }
    assert(tiers[76] === 'green' && tiers[75] === 'yellow' && tiers[26] === 'yellow' && tiers[25] === 'red', 'health bar colour matches portrait tier boundaries');
    await page.evaluate(() => window.__APOLLO__.setHealth(25)); await sleep(160);
    const pix = await page.evaluate(() => {
      const ctx = document.getElementById('game').getContext('2d'), hs = 0.72, hx = 118, hy = 19;
      const get = i => { const x = Math.round(hx + (29 + 46 * i + 18) * hs), y = Math.round(hy + (28 + 13.5) * hs); return Array.from(ctx.getImageData(x, y, 1, 1).data); };
      return { full: get(0), empty: get(6) };
    });
    assert(pix.full[0] > pix.full[1] + 30, 'earned segment at 25% is red');
    assert(pix.empty[1] < 70 && pix.empty[0] < 70 && pix.empty[2] < 80, 'empty health slots are dark (no baked green)');
    await page.screenshot({ path: path.join(EVIDENCE, 'regression-hp25.png') });
    log(`[HEALTH] tiers=${JSON.stringify(tiers)} pixelFull=${pix.full.slice(0, 3)} pixelEmpty=${pix.empty.slice(0, 3)}`);

    // ---- Best save merges per category; stars count all collectibles ----
    const run = async (collectToy) => {
      await page.evaluate(() => window.__APOLLO__.startLevel(0)); await sleep(120); await skip();
      if (collectToy) { await page.evaluate(() => window.__APOLLO__.setPlayer(330, 560)); await sleep(180); }
      await page.evaluate(() => window.__APOLLO__.finishLevel()); await sleep(140);
      return snap();
    };
    await run(false); const rToy = await run(true); await run(false);
    assert(rToy.lastResult.toys === 1 && rToy.lastResult.stars === 1, 'one toy does not earn 2 stars (toys + bones + gold all count)');
    s = await snap(); const b1 = s.save.best['1'];
    assert(b1.toys === 1 && b1.stars === 1 && b1.score >= rToy.lastResult.score, 'best save keeps category maxima after a weaker replay');
    log(`[SAVE MERGE] best toys=${b1.toys} stars=${b1.stars} score=${b1.score}; 1-toy run stars=${rToy.lastResult.stars}`);

    // ---- Dig pile is not solid + moving cancels a hold ----
    await page.evaluate(() => window.__APOLLO__.startLevel(0)); await sleep(120); await skip();
    let dig = (await snap()).level.blocks.find(b => b.kind === 'dig');
    await page.evaluate(x => window.__APOLLO__.setPlayer(x, 612), dig.cx - 80); await sleep(80);
    await page.keyboard.down('KeyD'); await sleep(520); await page.keyboard.up('KeyD');
    s = await snap(); assert(s.player.x > dig.cx + 30, 'running through an unopened dig pile is not blocked');
    await page.evaluate(() => window.__APOLLO__.startLevel(0)); await sleep(120); await skip();
    dig = (await snap()).level.blocks.find(b => b.kind === 'dig');
    await page.evaluate(x => window.__APOLLO__.setPlayer(x, 612), dig.cx - 60); await sleep(80);
    await page.keyboard.down('KeyE'); await sleep(220);
    s = await snap(); assert(s.player.actionLock === true, 'hold E starts digging');
    const holdX = s.player.x;
    await page.keyboard.down('KeyA'); await sleep(260); await page.keyboard.up('KeyA'); await page.keyboard.up('KeyE');
    s = await snap(); assert(s.player.actionLock === false && s.player.x < holdX - 15, 'moving cancels the dig hold');
    log(`[DIG] pass-through works; moving cancelled hold (x ${holdX.toFixed(0)} -> ${s.player.x.toFixed(0)})`);

    // ---- Fall cost always applies and never KO-loops ----
    await page.evaluate(() => window.__APOLLO__.startLevel(0)); await sleep(120); await skip();
    await page.evaluate(() => { window.__APOLLO__.setHealth(20); window.__APOLLO__.setPlayer(840, 790); }); await sleep(650);
    s = await snap();
    assert(s.state === 'playing' && !s.player.dead && s.player.health === 40, 'fall floors health at 40 instead of KO-looping');
    const fallJump = await (async () => { await page.evaluate(() => window.__APOLLO__.setHealth(85)); await sleep(250); return (await snap()).player.health; })();
    log(`[FALL] health after low-HP fall=${s.player.health}; 85 HP minus fall (fixture drop callback)=${fallJump}`);

    // ---- Boss arena left wall holds; fight not reset by retreating ----
    await page.evaluate(() => window.__APOLLO__.startLevel(4)); await sleep(120); await skip();
    await page.evaluate(() => window.__APOLLO__.setPlayer(4520, 612)); await sleep(320);
    s = await snap(); assert(s.level.boss.active && s.level.boss.state === 'intro', 'boss intro starts');
    await sleep(2700);
    await page.keyboard.down('KeyA'); await sleep(1000); await page.keyboard.up('KeyA');
    s = await snap();
    assert(s.state === 'playing' && s.player.x >= 4466 && s.level.boss.active && !s.level.boss.defeated && s.level.boss.hp === 5, 'left arena wall prevents the ditch fall / boss reset');
    log(`[BOSS ARENA] retreat x=${s.player.x.toFixed(0)} >= 4466, boss active=${s.level.boss.active} hp=${s.level.boss.hp} state=${s.level.boss.state}`);

    // ---- Portrait phone: visible rotate hint, level cards inside stage ----
    await page.setViewportSize({ width: 390, height: 844 }); await sleep(200);
    await page.evaluate(() => window.__APOLLO__.goTitle()); await sleep(180);
    const hint = await page.evaluate(() => { const el = document.getElementById('rotateHint'); const cs = getComputedStyle(el); return { display: cs.display, fs: parseFloat(cs.fontSize), text: el.innerText.trim() }; });
    assert(hint.display !== 'none' && hint.fs >= 11 && /Rotate/i.test(hint.text), 'rotate hint is visible with readable text in portrait');
    await page.evaluate(() => window.__APOLLO__.goLevels()); await sleep(220);
    const cards = await page.evaluate(() => {
      const st = document.getElementById('stage').getBoundingClientRect();
      const cs = Array.from(document.querySelectorAll('.levelCard')).map(el => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
      return { st: { l: st.left, r: st.right, t: st.top, b: st.bottom, w: st.width }, cs };
    });
    assert(cards.cs.length === 5 && cards.cs.every(c => c.l >= cards.st.l - 1 && c.r <= cards.st.r + 1 && c.b <= cards.st.b + 1), 'all five level cards fit inside the stage in portrait');
    await page.screenshot({ path: path.join(EVIDENCE, 'regression-portrait-levels.png') });
    await page.setViewportSize({ width: 280, height: 653 }); await sleep(200);
    const narrow = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; });
    assert(narrow.l >= -1 && narrow.r <= narrow.w + 1, '280px viewport does not clip the stage');
    log(`[PORTRAIT] hint display=${hint.display} fontSize=${hint.fs.toFixed(1)}px; 5 cards inside stage (${cards.st.w.toFixed(0)}px wide); 280px stage fits (${narrow.l.toFixed(0)}..${narrow.r.toFixed(0)})`);

    assert(errors.length === 0, 'zero console errors');
    assert(pageErrors.length === 0, 'zero page errors');
    log(`[CHECKS] consoleErrors=${errors.length} pageErrors=${pageErrors.length}`);
    log('[PASS] regression checks complete');
    fs.writeFileSync(path.join(EVIDENCE, 'regression.log'), lines.join('\n') + '\n');
    await page.close();
  } catch (e) {
    log('[FAIL] ' + (e && e.stack || e));
    log('[CONSOLE] ' + JSON.stringify(errors));
    log('[PAGEERRORS] ' + JSON.stringify(pageErrors));
    fs.writeFileSync(path.join(EVIDENCE, 'regression.log'), lines.join('\n') + '\n');
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
