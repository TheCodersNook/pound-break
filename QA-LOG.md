# APOLLO: Pound Break — QA Log

- **Date:** 2026-12-20
- **Shipped build:** [`index.html`](index.html) — **5,951,790 bytes (5.68 MiB)**, SHA-256 `442d009a93821c193ef40c9f4044a8d360df8d48295502bf4d2d4c02a10348de`
- **Live site:** https://thecodersnook.github.io/pound-break/ (GitHub Pages, deployed from `main` with GitHub Actions, HTTPS)
- **Embedded assets:** 141 hand-drawn PNGs from `assets/` (+ the same `paw_print` image embedded as favicon, 142 data URIs total)
- **Provenance:** the shared OneDrive ZIP contained only `apollo-pound-break-v1.html` (5,948,951 bytes, SHA-256 `0cdbaaf0…b9437`). It is preserved in [`original/`](original/). The 141 PNGs were decoded from its embedded data into `assets/`; CSS, markup and JS were split into `src/` and `build.py` re-embeds them. The original ZIP did not contain source, QA scripts or `AAA-CHECKLIST.md`.
- **Environment:** Linux sandbox, Chromium via Playwright 1.66.1 (headless), 1280×720, local server `http://127.0.0.1:3000/index.html`, plus offline `file://` and live GitHub Pages checks. Touch tested with real CDP touch events on a touch-emulated page. The autopilot (`qa/bot.js`) reads only `window.__APOLLO__.snapshot()`; all gameplay inputs are real keyboard or touch events.
- **Evidence:** 22 files in [`qa/evidence/`](qa/evidence/) — 14 screenshots and 8 logs/JSON files — including `action-hold.log`, `playthrough.log`, `touch.log`, `menu-save.log`, `persistence.log`, `publish-check.log`, `boss-defeated.png`, `ending.png`, `level1-complete.png`…`level5-complete.png`, `level-select.png`, `touch-controls.png`, `action-hold.png`, `after-retry.png`, `persistence-levels.png`, `persistence-ending.png`, `publish-file-play.png`.

> **Build history:** the first shipped build was 5,951,433 bytes (`536f2fdf…a0dd9`). After a tester reported “I can’t hold e”, two hold-E bugs were fixed and the build was rebuilt at 5,951,790 bytes (`442d009a…348de`). All results below are from the final 5,951,790-byte build unless noted.

---

## Pass 1 — Boot & assets

**Tested**
- Decoded the 141 embedded PNGs from the v1 HTML into `assets/` and rebuilt with `build.py`. Before fixes, the reconstruction matched the original file size (5,948,951 bytes).
- Final rebuild: `python3 build.py` → **5,951,790 bytes**, 141 embedded assets, 5.68 MiB, SHA-256 `442d009a…348de`; the publish dry run read the same size and hash.
- Static scan of built `index.html` (`qa/publish-check.js`): **0** `http(s)://` URLs, **0** external resource references (no external script `src`, stylesheet `<link>`, `@import`, `fetch(`, `XMLHttpRequest`, WebSocket or `sendBeacon`), 141 JSON asset data URIs + 1 favicon data URI, 2 inline `<script>` blocks.
- Offline boot from `file://`: title screen reached; 26 images with `src` on the title are all inline data URIs and all loaded (0 broken); 3 hidden result-screen placeholders (`completeMedal`, `koBanner`, `koPortrait`) have no `src` until their screen opens — they were filled correctly in the later Level Complete and Game Over checks; canvas 1280×720.
- From `file://`, real keys (`Tab`, `Enter`, `Space`) played the opening story into Chapter 1 with 100 HP. Network: 1 request (the file itself), **0 external**; **0 console errors, 0 warnings, 0 page errors, 0 failed requests**.

**Found**
- First HTTP boot requested `/favicon.ico`, producing a failed request/404.
- Hidden Level Complete / Game Over image placeholders look “broken” to a naive image check until their screens open (by design; confirmed they populate on use).

**Fixed**
- Embedded the `paw_print` favicon as a data URI via a `<!--FAVICON-->` marker in `src/template.html` and `build.py`; no more favicon request.

---

## Pass 2 — Core loop

**Tested** — `qa/playthrough.js` on the final build, keyboard only, full flow: title → opening story → chapters 1–5 with interstitial stories → Warden Grimsby boss → reunion ending → ending screen → Level Select. Duration **134.5 s**; **0 console errors, 0 page errors, 0 failed requests, 1 total request, 0 external requests**.

| Chapter | Time | HP at finish | Toys | Bones | Gold | Score | Stars |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Kennel Break | 16.6 s | 100 | 7/8 | 5/6 | 1/2 | 3817 | 2 |
| 2 Yard Run | 19.2 s | 100 | 4/8 | 5/6 | 0/2 | 2387 | 2 |
| 3 City Nights | 22.3 s | 100 | 2/8 | 4/6 | 0/2 | 2430 | 1 |
| 4 River Run | 20.3 s | 100 | 4/8 | 5/6 | 1/2 | 3584 | 2 |
| 5 Homeward | 43.2 s | 100 | 4/8 | 5/6 | 0/2 | 6014 | 2 |
| **Total** | — | — | **21/40** | **24/30** | **2/10** | **18,232** | **9/15** |

- Opening story: 5 panels ending with “Chapter 1 · The Pound”. Interstitial stories: `beat1` 3 panels, `beat2` 3, `beat3` 4, `beat4` 4 (including chapter cards).
- **Boss proof (real inputs only, no debug skip):** `[PROOF] BOSS DEFEATED by gameplay: boss.hp=0/5 state=defeated gate=true playerHp=100`. The autopilot baits the net swing at the arena edge, jumps the swing, and barks during the recover window. No game-code changes were needed for the boss or level 5.
- **Ending proof:** 4 ending panels — “The Gate Swings Open”, “Maya and Sam”, “Reunion”, “Home at Last” — then ending screen `screenEnding` with “APOLLO IS HOME” and stats. Ending → Level Select: 5 cards, 0 locked; Level Select shows saved best score/time/toys/bones totals per chapter.
- Save after run: `unlocked=5`, `completed=1,2,3,4,5`, `bestStars=2,2,1,2,2`.

**Found**
- Test-harness issue, not a game bug: the playthrough assertion looked for “Stars earned” with case-sensitive matching while CSS uppercases the text; fixed the assertion to `/STARS EARNED/i`.
- Autopilot car timing in Chapter 3: the first bot took a 25 HP hit at the first pit because the oncoming car reached the landing zone at the same moment. Retuned the bot to wait well before the pit edge and jump later traffic. Final Chapter 3 runs: 22.2 s, 22.1 s and 22.1 s (three standalone runs) plus 22.3 s in the full playthrough, all at 100 HP end health. No game change to the cars was needed.

**Fixed in QA harness**
- `qa/playthrough.js` assertion case; `qa/bot.js` car-wait/jump logic and wait distance.

---

## Pass 3 — Menus & save

**Tested**
- `qa/menu-save.js` (keyboard + reload, final build): fresh title focus order `btnPlay → btnLevels → btnHow → btnCredits → titleSound → titleMusic → titleSfx → BODY`; How To Play opens and `Escape` returns; Credits opens and Back returns; fresh Level Select `1 open, 2–5 locked`; mute and keyboard music volume (music=0.40) persist across reload; AudioContext state `running`, track `pound`; `P` pause/resume freezes and restores the level clock; Restart Level resets position and clock; Pause → Level Select → chapter card starts a level; Pause → Title works; Game Over puts focus on `RETRY CHECKPOINT`, which restores HP 100 at x=158. **0 console errors, 0 page errors.**
- `qa/persistence.js` (final build): real keyboard play of Chapter 1 (completed in ~16 s, hp 100, 2 stars, 7/8 toys, 5/6 bones) → save `unlocked=2, completed=1`, best record includes `toysTotal: 8` → reload → title, save intact. Level Select after reload: card 1 shows saved best score/time, `Toys 7/8`, `REPLAY`; card 2 unlocked `PLAY` with “Not finished yet”; cards 3–5 locked. `Enter` on card 1 starts Chapter 1 and `KeyD` moves x 130 → 253. Pause → Title Screen. Title PLAY resumes at the Chapter 1→2 bridge story (`beat1`) and then Chapter 2 gameplay (idx 1, level 2), not the opening. Second reload keeps progress.
- Ending → **PLAY AGAIN** path (fixture: Chapter 5 marked complete via bridge only to open the ending screen without a second full run): `FINAL CUTSCENE →` → 4 ending panels → ending screen → `PLAY AGAIN` → opening story → Chapter 1 playing. Final reload: `unlocked=5, completed=1,5`. **0 console errors, 0 page errors, 4 requests (3 reloads + initial), 0 external.**

**Found**
- Level Select best-result line used `best.t || 8` for the toy denominator (`best.t` is not a field), so a saved result could show the wrong `Toys n/?` total.
- Held touch flags/active button classes had no cleanup path when leaving play via pause/blur/visibility.

**Fixed**
- `src/game.js` `fillLevelGrid`: `best.toysTotal || 8`, and save records now show `Toys 7/8` after reload. (Re-run of persistence passed.)
- `src/game.js`: added `clearTouchState()` and calls in `pauseGame`, `resumeGame`, window `blur` and `visibilitychange`; `menu-save.js` pause/resume and `touch.js` pause/resume checks passed on the final build.

---

## Pass 4 — Feel & balance

**Tested**
- Movement and jump measurements from real input runs: run speed `vx = 335 px/s`; jump leaves ground 612 → apex about 480 → lands 612 in about 0.73 s; crouch toggles held/released cleanly; bark cooldown starts 0 → 0.21 s.
- Each chapter was completed with real inputs at 100 HP end health. Level 5 boss (5 HP) was defeated while the player stayed at 100 HP, using bark on the recover window after jumping the net. No boss HP, damage, level geometry or checkpoint changes were needed. Three standalone Chapter 3 runs finished at 100 HP in 22.1–22.2 s.
- Touch controls (`qa/touch.js`, real CDP touch events on a touch-emulated page): touch UI active with buttons `◀`, `▶`, `SNEAK`, `DIG / SQUEEZE`, `BARK`, `JUMP`; button boxes left 88×88, right 88×88, down 63×36, bark 60×60, jump 86×86, action 81×36. Move right x 130→266 (`vx=335`, active class on), move left x 298→190 (`vx=-335`), jump y 612→545→612, crouch held true→released false, bark cooldown 0→0.21, multi-touch RIGHT+JUMP x 152→305 with y 612→506→612, HUD pause/resume taps work. **0 console errors, 0 page errors, 1 request.**
- Touch DIG / SQUEEZE hold (`qa/action-hold.js`): holding the 81×36 touch button shows the active class, starts squeeze progress (0.34 at 200 ms) and opens the gap (progress 1.00). **0 console errors, 0 page errors.**
- Visual spot checks on captured screenshots: title, touch layout, Level Complete stars, boss K.O. screen and ending screen rendered the expected content and layout. Level Select and persistence screens were verified from logged DOM text; their screenshots (`level-select.png`, `persistence-levels.png`, `persistence-ending.png`) were captured but not individually reviewed.
- Performance: the in-game debug meter read about **54 fps** on the title screen in headless Chromium at 1280×720.

**Found**
- Chapter 3 (City Nights) traffic is the main timing-tight section: arriving at the first pit right as the oncoming car passes, or waiting too close to the edge, costs 25 HP; the corridor at the end has an oncoming car plus a car from behind. With the improved autopilot line (wait well before the pit, jump later traffic) it clears at 100 HP in 22.1–22.3 s. No game-code bug found; flagged for future human tuning.
- Blur/visibility handling for touch state was added defensively during this pass; pause/resume is tested at runtime, blur/visibility branches are code-reviewed only.

**Fixed**
- `clearTouchState()` hardening (also listed in Pass 3), verified through the touch pause/resume test and keyboard pause tests. No balance values changed.

---

## Pass 5 — Publish dry run

**Tested**
- Final rebuild: `python3 build.py` → `Built index.html: 5,951,790 bytes (5.68 MiB)`, `Embedded assets: 141`. SHA-256 `442d009a93821c193ef40c9f4044a8d360df8d48295502bf4d2d4c02a10348de`.
- `qa/publish-check.js`: static scan found `httpUrls=0`, `externalResourceRefs=0`; `embeddedAssets=141`, `badDataUris=0`, `dataUrisInFile=142`; offline `file://` boot and real-key start into Chapter 1 passed; `domImgs=29, withSrc=26, dataUri=26, dormantPlaceholders=completeMedal,koBanner,koPortrait, broken=0`; after starting gameplay `broken runtime images=0`; `totalRequests=1 (file), externalRequests=0`; `consoleErrors=0, consoleWarnings=0, pageErrors=0, failedRequests=0`.
- Cross-check of all browser runs on the final build: full playthrough (1 request), touch (1 request), persistence (4 requests across reloads), publish/offline (1 file request) — **0 external requests** anywhere.
- GitHub Pages: live at **https://thecodersnook.github.io/pound-break/** (deployed from `main` with GitHub Actions Pages workflow `.github/workflows/pages.yml`, HTTPS enforced). Live checks before the hold-E fix returned HTTP 200, 1 request, 0 console errors and started Chapter 1 with real keys. After the hold-E rebuild, the legacy Pages builder failed repeatedly (“Page build failed.”, duration 0) even after the one-time import workflow was removed, so the site was switched to GitHub Actions deployment (`.github/workflows/pages.yml`: `actions/upload-pages-artifact` + `actions/deploy-pages`); the rebuilt site was then verified again (see Follow-up fix).
- Repository publish: public repo **https://github.com/TheCodersNook/pound-break** (`main`) with README, QA docs, `src/`, `assets/` (141 PNGs), `original/` (OneDrive ZIP and bundled HTML), `qa/` harness, evidence and built `index.html`. Binary files were imported with a one-time GitHub Actions workflow from a temporary bundle whose SHA-256 the workflow verified; the workflow was removed from the tree afterwards.

**Found**
- Nothing failing in the final build. Repo tooling could not push large binaries through text-only API calls, so the one-time verified bundle import was used; the temporary bundle URL was not kept in the repo.

**Fixed**
- No code changes in this pass; only publishing.

---

## Follow-up fix — tester report: “I can’t hold e”

**Report**
- A tester said they could not hold `E` to dig or squeeze. Reproduced two separate bugs on the 5,951,433-byte build:

1. **Prompt range did not match action range.** The on-screen prompt `[E] Hold to dig / squeeze` appears when Apollo is within **135 px** of a block, but `nearestBlock` only accepted a target within **<86 px**. Holding `E` at 110 px (prompt visible) gave `progress=0.00`, `actionLock=false`.
2. **A held key did not recover after focus loss or a cleared key set.** `window.blur` clears `S.keys`; the browser then sends auto-repeat `keydown` events (`repeat=true`), which `onKeyDown` returned from immediately. Holding `E` after a blur (simulated: progress went 0.16 → 0.00) stayed stuck at `progress=0.00` until the key was released and pressed again.

**Fixed**
- `src/game.js` `updateActions`: `nearestBlock` reach raised from 86 to **135 px**, matching the prompt radius. Holding `E` now works anywhere the hold prompt is shown.
- `src/game.js` `onKeyDown`: repeat keydowns during `playing` now re-add the key code to `S.keys` (and still prevent default for Space/arrows), so a held key re-registers after blur, pause or a key-set reset.
- Rebuilt `index.html`: **5,951,790 bytes**, SHA-256 `442d009a93821c193ef40c9f4044a8d360df8d48295502bf4d2d4c02a10348de`.
- QA harness: new `qa/action-hold.js` (registered in `qa/package.json`); autopilot wait point moved further back from the Chapter 3 pit after tuning exposed a 25 HP clip while waiting.

**Regression results — `qa/action-hold.js`, final build**
- Hold `E` while walking up to a squeeze gap: opened, progress 1.00.
- Hold `E` at 110 px from a dirt pile, inside the 135 px prompt radius: opened, progress 1.00.
- Hold `E`, blur the window, then auto-repeat keydowns: progress 0.16 → 0.00 after blur → opened, progress 1.00 after repeats.
- Touch DIG / SQUEEZE button held via CDP touch: active class while held, progress 0.34 at 200 ms, opened, progress 1.00.
- Keyboard and touch checks: **0 console errors, 0 page errors**. Log: [`qa/evidence/action-hold.log`](qa/evidence/action-hold.log).

**Full suite re-run on the final build**
- `playthrough.js`: passed in 134.5 s; all 5 chapters at 100 HP, boss 0/5 at 100 HP, ending, Level Select; 0 errors, 0 external requests.
- `touch.js`: passed; `menu-save.js`: passed; `persistence.js`: passed; `publish-check.js`: passed.
- Live GitHub Pages re-check after the rebuild: HTTP 200, served `index.html` 5,951,790 bytes with matching SHA-256 `442d009a…348de`; Chromium booted the title, started Chapter 1 with real keys, made 1 request, and showed 0 console errors and 0 external requests.

---

## Known gaps (unchecked in AAA-CHECKLIST)

- **Original checklist/QA notes:** the shared ZIP had only `apollo-pound-break-v1.html`; `AAA-CHECKLIST.md` was recreated from the shipped features and requirements, not recovered from the interrupted session.
- **Browsers:** only Chromium (Playwright) was tested; Firefox, Safari, Edge and real phone/tablet hardware are untested.
- **Touch depth:** touch gameplay buttons (move both ways, jump, crouch, bark, multi-touch, DIG / SQUEEZE hold) and HUD pause/resume passed; a full touch-only playthrough of all levels, boss, ending and menus was not run. Touch blur/visibility cleanup paths were not separately driven at runtime.
- **Collectibles / 3 stars:** all chapters are completable, but 100% collection (40/40 toys, 30/30 bones, 10/10 golden paws) and 3-star ratings on every chapter are unproven. Best verified run: 21/40 toys, 24/30 bones, 2/10 golden paws, 9/15 stars.
- **Human balance:** difficulty was validated with an automated autopilot, not human players. One boss strategy was exercised (bait → jump net → bark on recover); alternate boss phases/guard-summon edge cases and every enemy/trap/car/route were not exhaustively tested. Chapter 3’s car/pit timing is tight and adds 25 HP damage on a late jump or if Apollo waits too close to the edge.
- **Audio:** AudioContext state, track switching, mute and volume persistence were verified; music/SFX were not heard or judged for quality/mix (headless browser).
- **Accessibility:** keyboard focus order and Tab/Enter/Escape navigation were verified; screen-reader, contrast, colour-blind, reduced-motion and full WCAG audits were not done.
- **Save edge cases:** localStorage persistence was verified in Chromium over http reloads; `file://` save behaviour in browsers that block localStorage was not tested.
- **Performance:** only the in-game FPS meter in headless Chromium (~54 fps at title, 1280×720) was observed; no real-GPU desktop/mobile profiling, long-session memory/leak soak or tab-hidden auto-pause runtime test was done.
- **Keyboard layouts:** the hold-E fixes cover the physical `E` key (`KeyE`) and repeat recovery; non-QWERTY layouts that map the letter E to a different physical key were not tested.
- **CI/review:** the Playwright suite is committed but not wired into CI (it needs Playwright + a local server); no independent audit or human sign-off was performed.
- **GitHub workflow:** the temporary binary-import workflow was deleted after each import; it is not part of the shipped tree. Local screenshots live in `qa/evidence/` and are committed; rerunning the harness regenerates them.
