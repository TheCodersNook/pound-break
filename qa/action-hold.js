// Regression QA for the "I can't hold E" report.
// Real keyboard holds on dig/squeeze blocks, prompt-range hold, held key after
// blur + auto-repeat, and the touch DIG / SQUEEZE button via real CDP touch.
// The debug bridge is used only to place Apollo next to a block for the fixture.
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
  try {
    // ---------- Keyboard: hold E ----------
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [], pageErrors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => pageErrors.push(String(e)));
    const snap = () => page.evaluate(() => window.__APOLLO__.snapshot());
    async function setupLevel(lvl, kind) {
      await page.evaluate(i => window.__APOLLO__.startLevel(i), lvl);
      await sleep(160);
      await page.evaluate(() => window.__APOLLO__.skipIntro());
      await sleep(60);
      const s = await snap();
      return s.level.blocks.find(b => b.kind === kind && !b.opened);
    }
    async function waitOpened(kind, ms) {
      const end = Date.now() + ms; let s;
      while (Date.now() < end) {
        s = await snap();
        const b = s.level.blocks.find(x => x.kind === kind);
        if (b && b.opened) return { opened: true, progress: b.progress, x: s.player.x };
        await sleep(50);
      }
      s = await snap();
      const b = s.level.blocks.find(x => x.kind === kind);
      return { opened: !!(b && b.opened), progress: b ? b.progress : 0, x: s.player.x };
    }

    await page.goto('http://127.0.0.1:3000/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready);
    await sleep(400);

    // 1. Hold E while walking up to the squeeze gap (squeeze 0.68s).
    let b = await setupLevel(0, 'squeeze');
    await page.evaluate(({ x }) => window.__APOLLO__.setPlayer(x - 60, 612), { x: b.cx });
    await sleep(80);
    await page.keyboard.down('KeyD'); await page.keyboard.down('KeyE');
    let r = await waitOpened('squeeze', 2200);
    await page.keyboard.up('KeyD'); await page.keyboard.up('KeyE');
    log(`[HOLD E / walk-up squeeze] opened=${r.opened} progress=${r.progress.toFixed(2)} x=${r.x.toFixed(0)}`);
    assert(r.opened, 'holding E opens a squeeze gap while walking up');

    // 2. Hold E at 110px: the prompt is visible (135px) and holding E now works.
    b = await setupLevel(0, 'dig');
    await page.evaluate(({ x }) => window.__APOLLO__.setPlayer(x - 110, 612), { x: b.cx });
    await sleep(80);
    await page.keyboard.down('KeyE');
    r = await waitOpened('dig', 2600);
    await page.keyboard.up('KeyE');
    log(`[HOLD E / prompt range 110px on 135px prompt] opened=${r.opened} progress=${r.progress.toFixed(2)} x=${r.x.toFixed(0)}`);
    assert(r.opened, 'holding E works anywhere the hold prompt is shown (135px)');

    // 3. Blur while E is held, then auto-repeat keydowns: E must re-register.
    b = await setupLevel(0, 'dig');
    await page.evaluate(({ x }) => window.__APOLLO__.setPlayer(x - 60, 612), { x: b.cx });
    await sleep(80);
    await page.keyboard.down('KeyE');
    await sleep(140);
    const beforeBlur = (await snap()).level.blocks.find(x => x.kind === 'dig').progress;
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await sleep(80);
    const afterBlur = (await snap()).level.blocks.find(x => x.kind === 'dig').progress;
    const blurState = (await snap()).state;
    // Window blur now pauses gameplay; resume, then verify auto-repeat restores E.
    await page.evaluate(() => window.__APOLLO__.resumeGame());
    await sleep(60);
    for (let i = 0; i < 40; i++) {
      await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e', repeat: true, bubbles: true })));
      await sleep(50);
      const s = await snap();
      if (s.level.blocks.find(x => x.kind === 'dig').opened) break;
    }
    r = await waitOpened('dig', 200);
    await page.keyboard.up('KeyE');
    log(`[HOLD E / blur + auto-repeat] progress beforeBlur=${beforeBlur.toFixed(2)} afterBlur=${afterBlur.toFixed(2)} stateAfterBlur=${blurState} -> opened=${r.opened} progress=${r.progress.toFixed(2)}`);
    assert(blurState === 'paused', 'window blur pauses gameplay');
    assert(r.opened, 'held E recovers through auto-repeat keydowns after resume');

    log(`[KEYBOARD CHECKS] consoleErrors=${errors.length} pageErrors=${pageErrors.length}`);
    assert(errors.length === 0, 'zero console errors (keyboard)');
    assert(pageErrors.length === 0, 'zero page errors (keyboard)');
    await page.close();

    // ---------- Touch: hold DIG / SQUEEZE button ----------
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true, isMobile: false });
    const tp = await context.newPage();
    const tErrors = [], tPageErrors = [];
    tp.on('console', m => { if (m.type() === 'error') tErrors.push(m.text()); });
    tp.on('pageerror', e => tPageErrors.push(String(e)));
    const tsnap = () => tp.evaluate(() => window.__APOLLO__.snapshot());
    const client = await context.newCDPSession(tp);
    await tp.goto('http://127.0.0.1:3000/index.html', { waitUntil: 'load' });
    await tp.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready);
    await sleep(450);
    await tp.evaluate(() => window.__APOLLO__.startLevel(0)); await sleep(160);
    await tp.evaluate(() => window.__APOLLO__.skipIntro()); await sleep(60);
    let ts = await tsnap();
    const tb = ts.level.blocks.find(x => x.kind === 'squeeze');
    await tp.evaluate(({ x }) => window.__APOLLO__.setPlayer(x - 60, 612), { x: tb.cx });
    await sleep(80);
    const box = await tp.locator('[data-touch="action"]').boundingBox();
    assert(box && box.width > 0 && box.height > 0, 'DIG / SQUEEZE touch button has a box');
    const pt = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1, radiusX: 5, radiusY: 5, force: 1 };
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
    await sleep(200);
    const activeCls = await tp.locator('[data-touch="action"]').getAttribute('class');
    const progMid = (await tsnap()).level.blocks.find(x => x.kind === 'squeeze').progress;
    let tOpened = false, tProg = 0;
    for (let i = 0; i < 24; i++) {
      await sleep(50);
      ts = await tsnap();
      const sb = ts.level.blocks.find(x => x.kind === 'squeeze');
      tProg = sb.progress;
      if (sb.opened) { tOpened = true; break; }
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(100);
    log(`[TOUCH action] box=${box.width.toFixed(0)}x${box.height.toFixed(0)} heldClass="${activeCls}" midProgress=${progMid.toFixed(2)} opened=${tOpened} progress=${tProg.toFixed(2)}`);
    assert(activeCls.includes('active'), 'touch action button highlights while held');
    assert(progMid > 0, 'holding touch action starts squeeze progress');
    assert(tOpened, 'holding touch action opens the squeeze gap');
    log(`[TOUCH CHECKS] consoleErrors=${tErrors.length} pageErrors=${tPageErrors.length}`);
    assert(tErrors.length === 0, 'zero console errors (touch)');
    assert(tPageErrors.length === 0, 'zero page errors (touch)');
    await tp.screenshot({ path: path.join(EVIDENCE, 'action-hold.png') });

    log('[PASS] hold E keyboard, prompt-range, blur/auto-repeat and touch DIG / SQUEEZE verified');
    fs.writeFileSync(path.join(EVIDENCE, 'action-hold.log'), lines.join('\n') + '\n');
    await context.close();
  } catch (e) {
    log('[FAIL] ' + (e && e.stack || e));
    fs.writeFileSync(path.join(EVIDENCE, 'action-hold.log'), lines.join('\n') + '\n');
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
