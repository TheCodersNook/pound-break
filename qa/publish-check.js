// Publish dry run: verify the built index.html is self-contained.
// - static scan for external URLs / resource references
// - embedded asset count
// - open from file:// with the browser, boot, start the game with real keys
// - confirm zero external requests, zero console/page errors, no broken images
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'index.html');
const EVIDENCE = path.join(__dirname, 'evidence');
fs.mkdirSync(EVIDENCE, { recursive: true });
const lines = [];
const log = (...a) => { const s = a.join(' '); console.log(s); lines.push(s); };
function assert(c, m) { if (!c) throw new Error('ASSERT FAILED: ' + m); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const raw = fs.readFileSync(FILE);
  const text = raw.toString('utf8');
  const sha = crypto.createHash('sha256').update(raw).digest('hex');
  const httpUrls = text.match(/https?:\/\/[^\s"'<>)]+/g) || [];
  const extRefs = text.match(/<script[^>]+\bsrc\s*=|<link[^>]+\bhref\s*=\s*["'](?!data:)|@import\s|url\(\s*["']?https?:|\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|sendBeacon/g) || [];
  const m = text.match(/const ASSET_DATA = (\{.*?\});\n/s);
  assert(m, 'ASSET_DATA block exists');
  const assets = JSON.parse(m[1]);
  const assetKeys = Object.keys(assets);
  const badAsset = assetKeys.filter(k => !/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(assets[k]));
  log(`[BUILD] index.html bytes=${raw.length} (${(raw.length / 1048576).toFixed(2)} MiB) sha256=${sha}`);
  log(`[BUILD] embeddedAssets=${assetKeys.length} badDataUris=${badAsset.length} dataUrisInFile=${(text.match(/data:image\//g) || []).length} scriptTags=${(text.match(/<script\b/g) || []).length}`);
  log(`[STATIC] httpUrls=${httpUrls.length} externalResourceRefs=${extRefs.length}`);
  if (httpUrls.length) log('[STATIC] urls: ' + httpUrls.slice(0, 5).join(' | '));
  if (extRefs.length) log('[STATIC] refs: ' + extRefs.slice(0, 5).join(' | '));
  assert(assetKeys.length === 141, '141 embedded hand-drawn assets');
  assert(badAsset.length === 0, 'every embedded asset is an inline image data URI');
  assert(httpUrls.length === 0, 'no http(s) URLs in built file');
  assert(extRefs.length === 0, 'no external script/style/fetch references');
  assert(!/<script[^>]+\bsrc\s*=/.test(text), 'no external script src');
  assert(!/<link[^>]+rel=["']stylesheet/.test(text), 'no external stylesheet link');

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const consoleErrors = [], consoleWarnings = [], pageErrors = [], requests = [], failed = [];
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); if (msg.type() === 'warning') consoleWarnings.push(msg.text()); });
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('request', r => requests.push(r.url()));
  page.on('requestfailed', r => failed.push(r.url()));
  try {
    const url = 'file://' + FILE;
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__APOLLO__ && window.__APOLLO__.ready, null, { timeout: 20000 });
    await sleep(400);
    let s = await page.evaluate(() => window.__APOLLO__.snapshot());
    log(`[FILE BOOT] state=${s.state} overlay=${s.overlay.screen} fps=${(s.fps || 0).toFixed(1)} saveUnlocked=${s.save.unlocked}`);
    assert(s.state === 'title' && s.overlay.screen === 'screenTitle', 'file:// boot reaches title');
    const imgStats = await page.evaluate(() => {
      const all = Array.from(document.querySelectorAll('img'));
      const withSrc = all.filter(i => i.getAttribute('src'));
      const placeholders = all.filter(i => !i.getAttribute('src')).map(i => i.id || i.alt || 'img');
      return {
        total: all.length,
        withSrc: withSrc.length,
        dataUri: withSrc.filter(i => i.src.startsWith('data:image/')).length,
        placeholders,
        broken: withSrc.filter(i => !i.complete || i.naturalWidth === 0).map(i => i.id || i.alt || 'img'),
        canvas: (() => { const c = document.getElementById('game'); return c ? { w: c.width, h: c.height } : null; })()
      };
    });
    log(`[IMAGES] domImgs=${imgStats.total} withSrc=${imgStats.withSrc} dataUri=${imgStats.dataUri} dormantPlaceholders=${imgStats.placeholders.join(',') || 'none'} broken=${imgStats.broken.length} canvas=${imgStats.canvas && (imgStats.canvas.w + 'x' + imgStats.canvas.h)}`);
    assert(imgStats.broken.length === 0, 'no broken images on title');
    assert(imgStats.withSrc > 0 && imgStats.withSrc === imgStats.dataUri, 'every image with a src uses an inline data URI');
    assert(imgStats.placeholders.every(id => ['completeMedal', 'koBanner', 'koPortrait'].includes(id)), 'only hidden result placeholders are empty until their screen opens');
    await page.keyboard.press('Tab'); await sleep(40);
    const firstFocus = await page.evaluate(() => document.activeElement && document.activeElement.id);
    assert(firstFocus === 'btnPlay', 'Tab focuses PLAY');
    await page.keyboard.press('Enter'); await sleep(250);
    for (let i = 0; i < 10; i++) {
      s = await page.evaluate(() => window.__APOLLO__.snapshot());
      if (s.state !== 'story') break;
      await page.keyboard.press('Space'); await sleep(180);
    }
    s = await page.evaluate(() => window.__APOLLO__.snapshot());
    log(`[FILE PLAY] after opening story: state=${s.state} idx=${s.idx} level=${s.level ? s.level.id : '-'} hp=${s.player ? s.player.health : '-'}`);
    assert(s.state === 'playing' && s.idx === 0 && s.level.id === 1 && s.player.health === 100, 'chapter 1 starts from file:// with real keys');
    await sleep(600);
    const runtimeImgs = await page.evaluate(() => Array.from(document.querySelectorAll('img')).filter(i => i.getAttribute('src') && (!i.complete || i.naturalWidth === 0)).length);
    log(`[IMAGES] broken runtime images=${runtimeImgs}`);
    assert(runtimeImgs === 0, 'no broken images after starting gameplay');
    await page.screenshot({ path: path.join(EVIDENCE, 'publish-file-play.png') });
    const external = requests.filter(u => !u.startsWith('file://') && !u.startsWith('data:'));
    const fileReqs = requests.filter(u => u.startsWith('file://'));
    log(`[NETWORK] totalRequests=${requests.length} fileRequests=${fileReqs.length} dataRequests=${requests.filter(u => u.startsWith('data:')).length} externalRequests=${external.length}`);
    log(`[CHECKS] consoleErrors=${consoleErrors.length} consoleWarnings=${consoleWarnings.length} pageErrors=${pageErrors.length} failedRequests=${failed.length}`);
    if (consoleErrors.length) log('[CONSOLE ERRORS] ' + JSON.stringify(consoleErrors.slice(0, 5)));
    if (consoleWarnings.length) log('[CONSOLE WARNINGS] ' + JSON.stringify(consoleWarnings.slice(0, 5)));
    assert(external.length === 0, 'zero external network requests from file://');
    assert(consoleErrors.length === 0, 'zero console errors');
    assert(pageErrors.length === 0, 'zero page errors');
    assert(failed.length === 0, 'zero failed requests');
    log('[PASS] publish dry run passed: self-contained file boots and plays offline');
    fs.writeFileSync(path.join(EVIDENCE, 'publish-check.log'), lines.join('\n') + '\n');
    fs.writeFileSync(path.join(EVIDENCE, 'publish-check.json'), JSON.stringify({ bytes: raw.length, sha256: sha, embeddedAssets: assetKeys.length, httpUrls: httpUrls.length, externalResourceRefs: extRefs.length, requests, consoleErrors, pageErrors }, null, 2));
  } catch (e) {
    log('[FAIL] ' + (e && e.stack || e));
    fs.writeFileSync(path.join(EVIDENCE, 'publish-check.log'), lines.join('\n') + '\n');
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
