// Touch-control QA: real CDP touch events on the on-screen buttons.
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
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true, isMobile: false });
  const page = await context.newPage();
  const consoleMessages = [], pageErrors = [], requests = [];
  page.on('console', m => consoleMessages.push(m.type() + ': ' + m.text()));
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('request', r => requests.push(r.url()));
  const snap = () => page.evaluate(() => window.__APOLLO__.snapshot());
  const client = await context.newCDPSession(page);
  const center = async sel => { const b = await page.locator(sel).boundingBox(); if (!b) throw new Error('No bounding box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
  const pt = async (sel, id) => { const c = await center(sel); return { x: c.x, y: c.y, id, radiusX: 5, radiusY: 5, force: 1 }; };
  const send = async (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  const touchStart = async (sel, id = 1) => send('touchStart', [await pt(sel, id)]);
  const touchStart2 = async (selA, idA, selB, idB) => send('touchStart', [await pt(selA, idA), await pt(selB, idB)]);
  const touchEnd = async () => { await send('touchEnd', []); await sleep(90); };
  async function hold(sel, ms) { await touchStart(sel); await sleep(ms); const s = await snap(); const cls = await page.locator(sel).getAttribute('class'); await touchEnd(); await sleep(90); return { s, cls }; }

  try {
    await page.goto('http://127.0.0.1:3000/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready);
    await sleep(500);
    let s = await snap();
    assert(s.state === 'title', 'boots to title');
    assert((await page.evaluate(() => document.body.className)).includes('is-touch'), 'touch device detected');
    log('[BOOT] touch device detected; title screen');

    // Enter the game with taps only: PLAY -> SKIP story.
    await page.locator('#btnPlay').tap(); await sleep(250);
    s = await snap(); assert(s.state === 'story' && s.story.key === 'opening', 'tap PLAY opens story');
    assert(await page.locator('#storySkip').isVisible(), 'story SKIP button visible');
    await page.locator('#storySkip').tap(); await sleep(500);
    s = await snap(); assert(s.state === 'playing' && s.idx === 0, 'tap SKIP starts chapter 1');
    const tcClass = await page.locator('#touchControls').getAttribute('class');
    assert(tcClass.includes('active'), 'touch controls are shown in play');
    log('[TOUCH UI] controls active: ' + (await page.locator('#touchControls [data-touch]').allInnerTexts()).map(t => t.trim()).join(', '));

    // All buttons are visible and inside the viewport.
    const boxes = {};
    for (const k of ['left', 'right', 'down', 'bark', 'jump', 'action']) {
      const b = await page.locator(`[data-touch="${k}"]`).boundingBox();
      boxes[k] = b;
      assert(b && b.width > 0 && b.height > 0, `${k} touch button has a box`);
      assert(b.x >= 0 && b.y >= 0 && b.x + b.width <= 1280 && b.y + b.height <= 720, `${k} touch button inside stage`);
    }
    log('[TOUCH UI] button boxes: ' + Object.entries(boxes).map(([k, b]) => `${k} ${b.width.toFixed(0)}x${b.height.toFixed(0)}`).join(', '));

    // Chapter banner is a short movement lock; skip it for the control checks.
    await page.evaluate(() => window.__APOLLO__.skipIntro()); await sleep(80);

    // MOVE RIGHT (hold) + active visual state while held.
    const x0 = (await snap()).player.x;
    const rRes = await hold('[data-touch="right"]', 450);
    assert(rRes.cls.includes('active'), 'RIGHT button highlights while pressed');
    assert(rRes.s.player.vx > 250 && rRes.s.player.x > x0 + 80, 'RIGHT moves Apollo right');
    log(`[MOVE RIGHT] x ${x0.toFixed(0)} -> ${rRes.s.player.x.toFixed(0)}, vx=${rRes.s.player.vx.toFixed(0)}, heldClass="${rRes.cls}"`);

    // MOVE LEFT (hold).
    const x1 = (await snap()).player.x;
    const lRes = await hold('[data-touch="left"]', 350);
    assert(lRes.s.player.vx < -250 && lRes.s.player.x < x1 - 60, 'LEFT moves Apollo left');
    log(`[MOVE LEFT] x ${x1.toFixed(0)} -> ${lRes.s.player.x.toFixed(0)}, vx=${lRes.s.player.vx.toFixed(0)}`);

    // JUMP (tap).
    const preJump = await snap();
    await touchStart('[data-touch="jump"]'); await sleep(45); await touchEnd(); await sleep(155);
    const midJump = await snap();
    await sleep(850);
    const postJump = await snap();
    assert(!midJump.player.onGround && midJump.player.y < preJump.player.y - 50, 'JUMP lifts Apollo off the ground');
    assert(postJump.player.onGround && Math.abs(postJump.player.y - preJump.player.y) < 2, 'Apollo lands after JUMP');
    log(`[JUMP] y ${preJump.player.y.toFixed(0)} -> ${midJump.player.y.toFixed(0)} (air) -> ${postJump.player.y.toFixed(0)} (landed)`);

    // CROUCH (hold).
    await touchStart('[data-touch="down"]'); await sleep(220);
    const crouch = await snap();
    const crouchCls = await page.locator('[data-touch="down"]').getAttribute('class');
    await touchEnd(); await sleep(150);
    const uncrouch = await snap();
    assert(crouch.player.crouching === true, 'SNEAK crouches');
    assert(crouchCls.includes('active'), 'SNEAK button highlights while held');
    assert(uncrouch.player.crouching === false, 'release SNEAK stands up');
    log(`[CROUCH] held=${crouch.player.crouching} released=${uncrouch.player.crouching}`);

    // BARK (tap).
    const preBark = await snap();
    await touchStart('[data-touch="bark"]'); await sleep(45); await touchEnd(); await sleep(80);
    const postBark = await snap();
    assert(preBark.player.barkCooldown < 0.05 && postBark.player.barkCooldown > 0.1, 'BARK triggers bark cooldown');
    log(`[BARK] cooldown ${preBark.player.barkCooldown.toFixed(2)} -> ${postBark.player.barkCooldown.toFixed(2)}`);

    // MULTI-TOUCH: hold RIGHT with finger 1 and tap JUMP with finger 2.
    await sleep(500);
    const m0 = await snap();
    const rightPt = await pt('[data-touch="right"]', 1);
    const jumpPt = await pt('[data-touch="jump"]', 2);
    await send('touchStart', [rightPt]);
    await sleep(280);
    await send('touchStart', [rightPt, jumpPt]);
    await sleep(170);
    const m1 = await snap();
    await touchEnd(); await sleep(900);
    const m2 = await snap();
    assert(m1.player.x > m0.player.x + 80 && (!m1.player.onGround || m1.player.y < m2.player.y - 30), 'multi-touch RIGHT+JUMP moves and jumps together');
    assert(m2.player.onGround, 'lands after multi-touch jump');
    log(`[MULTI-TOUCH] RIGHT+JUMP x ${m0.player.x.toFixed(0)} -> ${m1.player.x.toFixed(0)}, y ${m0.player.y.toFixed(0)} -> ${m1.player.y.toFixed(0)} -> ${m2.player.y.toFixed(0)}`);

    // Touch pause/resume via HUD.
    await page.locator('#hudPause').tap(); await sleep(200);
    s = await snap(); assert(s.state === 'paused', 'HUD pause tap pauses');
    await page.locator('#btnResume').tap(); await sleep(200);
    s = await snap(); assert(s.state === 'playing', 'RESUME tap resumes');
    log('[TOUCH UI] HUD pause / resume taps work');

    await page.screenshot({ path: path.join(EVIDENCE, 'touch-controls.png') });
    const errors = consoleMessages.filter(m => m.startsWith('error'));
    assert(errors.length === 0 && pageErrors.length === 0, 'no console or page errors');
    assert(requests.every(u => u === 'http://127.0.0.1:3000/index.html'), 'no extra requests');
    log(`[CHECKS] consoleErrors=${errors.length} pageErrors=${pageErrors.length} requests=${requests.length}`);
    log('[PASS] touch controls pass complete');
    fs.writeFileSync(path.join(EVIDENCE, 'touch.log'), lines.join('\n') + '\n');
  } catch (e) {
    log('[FAIL] ' + (e && e.stack || e));
    log('[CONSOLE] ' + JSON.stringify(consoleMessages));
    fs.writeFileSync(path.join(EVIDENCE, 'touch.log'), lines.join('\n') + '\n');
    await page.screenshot({ path: path.join(EVIDENCE, 'touch-failure.png') }).catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
