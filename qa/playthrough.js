// End-to-end keyboard-only playthrough:
// title -> opening story -> chapters 1-5 (boss + reunion ending) -> level select.
// All gameplay inputs are real Playwright keyboard events. The QA bridge is
// only read for snapshots. Run: node qa/playthrough.js
'use strict';

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { playLevel, sleep } = require('./bot');

const EVIDENCE = path.join(__dirname, 'evidence');
fs.mkdirSync(EVIDENCE, { recursive: true });
const logLines = [];
function log(...args) {
  const line = args.join(' ');
  console.log(line);
  logLines.push(line);
}
function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
}

async function getSnap(page) {
  return page.evaluate(() => window.__APOLLO__.snapshot());
}
async function activeInfo(page) {
  return page.evaluate(() => {
    const e = document.activeElement;
    if (!e) return null;
    return {
      tag: e.tagName, id: e.id || '', action: e.dataset ? (e.dataset.action || '') : '',
      level: e.dataset ? (e.dataset.level || '') : '', text: (e.innerText || '').trim().slice(0, 48),
      disabled: !!e.disabled
    };
  });
}
async function tabTo(page, label, match, maxTabs = 80) {
  let cur = await activeInfo(page);
  if (cur && match(cur)) return cur;
  const seen = new Set();
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab');
    await sleep(25);
    cur = await activeInfo(page);
    const sig = `${cur.tag}|${cur.id}|${cur.action}|${cur.level}|${cur.text}`;
    if (cur && match(cur)) return cur;
    if (seen.has(sig)) throw new Error(`Tab focus loop while looking for ${label}: ${JSON.stringify(cur)}`);
    seen.add(sig);
  }
  throw new Error('Could not reach ' + label + ' with Tab');
}
async function advanceStory(page, label) {
  const panels = [];
  for (let i = 0; i < 20; i++) {
    const s = await getSnap(page);
    if (s.state !== 'story') {
      log(`[KEY] Story ${label} finished -> state=${s.state}`);
      return panels;
    }
    const last = panels[panels.length - 1];
    if (!last || last.key !== s.story.key || last.i !== s.story.i) {
      panels.push({ key: s.story.key, i: s.story.i, title: s.story.title, chapter: s.story.hasChapter });
      log(`[STORY] ${s.story.key} ${s.story.i + 1}/${s.story.total}: ${s.story.title}${s.story.hasChapter ? ' [chapter card]' : ''}`);
    }
    // First Space completes the typewriter line, second advances the panel.
    await page.keyboard.press('Space');
    await sleep(120);
  }
  throw new Error('Story did not finish: ' + label);
}

(async () => {
  const t0 = Date.now();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const consoleMessages = [], pageErrors = [], requests = [], failedRequests = [];
  page.on('console', m => consoleMessages.push({ type: m.type(), text: m.text() }));
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('request', r => requests.push(r.url()));
  page.on('requestfailed', r => failedRequests.push(r.url()));
  try {
    await page.goto('http://127.0.0.1:3000/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready, null, { timeout: 15000 });
    await sleep(600);
    let s = await getSnap(page);
    log(`[BOOT] state=${s.state} overlay=${s.overlay.screen} fps=${s.fps.toFixed(1)}`);
    assert(s.state === 'title' && s.overlay.screen === 'screenTitle', 'boot lands on title');
    assert(s.save.unlocked === 1 && Object.keys(s.save.completed).length === 0, 'fresh save');

    // Title -> Play (keyboard only).
    const playFocus = await tabTo(page, 'PLAY button', a => a.id === 'btnPlay');
    log(`[KEY] Tab focus: #${playFocus.id} "${playFocus.text}"`);
    await page.keyboard.press('Enter');
    await sleep(250);
    s = await getSnap(page);
    assert(s.state === 'story' && s.story.key === 'opening', 'PLAY opens opening story');
    await advanceStory(page, 'opening');

    const results = [];
    for (let idx = 0; idx < 5; idx++) {
      s = await getSnap(page);
      assert(s.state === 'playing' && s.idx === idx, `level ${idx + 1} is playing after its story`);
      log(`[LEVEL ${idx + 1}] START ${s.level.name} at x=${s.player.x.toFixed(0)} hp=${s.player.health}`);
      let bossShot = false;
      const r = await playLevel(page, {
        maxMs: idx === 4 ? 130000 : 90000,
        verbose: true,
        onTick: async tick => {
          if (idx === 4 && tick.state === 'playing' && tick.level && tick.level.boss && tick.level.boss.defeated && !bossShot) {
            bossShot = true;
            log(`[PROOF] BOSS DEFEATED by gameplay: boss.hp=${tick.level.boss.hp}/${tick.level.boss.maxHp} state=${tick.level.boss.state} gate=${tick.level.blocks.find(b => b.kind === 'gate_boss').opened} playerHp=${tick.player.health}`);
            await sleep(180);
            await page.screenshot({ path: path.join(EVIDENCE, 'boss-defeated.png') });
          }
        }
      });
      assert(r.ok, `level ${idx + 1} completed by keyboard autopilot (reason=${r.reason})`);
      s = r.snap;
      log(`[LEVEL ${idx + 1}] COMPLETE ${s.level.name}: time=${s.stats.time.toFixed(1)}s hp=${s.player.health} toys=${s.stats.toys}/${s.level.totals.toys} bones=${s.stats.bones}/${s.level.totals.bones} score=${s.lastResult.score} stars=${s.lastResult.stars}`);
      results.push({ level: idx + 1, name: s.level.name, stats: s.stats, result: s.lastResult });
      await sleep(650); // let result stars/medal finish animating
      await page.screenshot({ path: path.join(EVIDENCE, `level${idx + 1}-complete.png`) });

      // NEXT CHAPTER / FINAL CUTSCENE via Tab + Enter.
      const nf = await tabTo(page, 'Next button', a => a.id === 'btnNextLevel');
      log(`[KEY] Tab focus: #${nf.id} "${nf.text}"`);
      await page.keyboard.press('Enter');
      await sleep(260);
      if (idx < 4) {
        await advanceStory(page, 'beat' + (idx + 1));
      } else {
        const endingPanels = await advanceStory(page, 'ending');
        assert(endingPanels.length === 4, 'ending story has 4 panels');
        assert(endingPanels.some(p => p.title === 'Reunion'), 'reunion panel is shown');
      }
    }

    // Ending screen.
    s = await getSnap(page);
    log(`[ENDING] state=${s.state} overlay=${s.overlay.screen} saveUnlocked=${s.save.unlocked} completed=${Object.keys(s.save.completed).join(',')}`);
    assert(s.state === 'ending' && s.overlay.screen === 'screenEnding', 'final cutscene reaches ending screen');
    const endingText = await page.locator('#screenEnding').innerText();
    assert(/APOLLO IS HOME/.test(endingText), 'ending title shown');
    assert(/STARS EARNED/i.test(endingText), 'ending stats shown');
    await page.screenshot({ path: path.join(EVIDENCE, 'ending.png') });

    // Ending -> Level Select via keyboard only.
    const lf = await tabTo(page, 'Level Select', a => a.action === 'levels');
    log(`[KEY] Tab focus: "${lf.text}" (${lf.action})`);
    await page.keyboard.press('Enter');
    await sleep(250);
    s = await getSnap(page);
    assert(s.state === 'levels' && s.overlay.screen === 'screenLevels', 'Level Select opens from ending');
    const cards = await page.locator('#levelGrid .levelCard').evaluateAll(els => els.map(e => ({ text: e.innerText.replace(/\s+/g, ' ').trim(), disabled: e.disabled })));
    log(`[LEVEL SELECT] cards=${cards.length} locked=${cards.filter(c => c.disabled).length}`);
    cards.forEach((c, i) => log(`[LEVEL SELECT] ${i + 1}: ${c.text}`));
    assert(cards.length === 5 && cards.every(c => !c.disabled), 'all five chapters unlocked in level select');
    await page.screenshot({ path: path.join(EVIDENCE, 'level-select.png') });

    const savedRaw = await page.evaluate(() => localStorage.getItem('apollo_pound_break_save_v1'));
    const saved = JSON.parse(savedRaw || '{}');
    log(`[SAVE] unlocked=${saved.unlocked} completed=${Object.keys(saved.completed || {}).join(',')} bestStars=${Object.values(saved.best || {}).map(b => b.stars).join(',')}`);
    assert(saved.unlocked === 5 && Object.keys(saved.completed || {}).length === 5, 'save contains all 5 completions');

    const external = requests.filter(u => !u.startsWith('http://127.0.0.1:3000/index.html'));
    const consoleErrors = consoleMessages.filter(m => m.type === 'error');
    log(`[CHECKS] consoleErrors=${consoleErrors.length} pageErrors=${pageErrors.length} failedRequests=${failedRequests.length} totalRequests=${requests.length} externalRequests=${external.length}`);
    if (consoleMessages.length) log('[CONSOLE] ' + JSON.stringify(consoleMessages));
    assert(consoleErrors.length === 0, 'zero console errors');
    assert(pageErrors.length === 0, 'zero page errors');
    assert(failedRequests.length === 0, 'zero failed requests');
    assert(external.length === 0, 'zero external requests');
    log(`[PROOF] FULL PLAYTHROUGH PASSED in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    const summary = { ok: true, elapsedSec: (Date.now() - t0) / 1000, results, endingPanels: 4, cards: cards.length, consoleMessages, pageErrors, requests, failedRequests, saved };
    fs.writeFileSync(path.join(EVIDENCE, 'playthrough.log'), logLines.join('\n') + '\n');
    fs.writeFileSync(path.join(EVIDENCE, 'playthrough.json'), JSON.stringify(summary, null, 2));
  } catch (e) {
    log('[FAIL] ' + (e && e.stack || e));
    const dbg = await getSnap(page).catch(() => null);
    if (dbg) log('[FAIL SNAP] ' + JSON.stringify({ state: dbg.state, idx: dbg.idx, player: dbg.player, boss: dbg.level && dbg.level.boss, story: dbg.story, overlay: dbg.overlay }));
    fs.writeFileSync(path.join(EVIDENCE, 'playthrough.log'), logLines.join('\n') + '\n');
    await page.screenshot({ path: path.join(EVIDENCE, 'playthrough-failure.png') }).catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
