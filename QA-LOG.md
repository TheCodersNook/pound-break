# APOLLO: Pound Break — QA Log

- **Date:** 2026-12-20
- **Shipped build:** [`index.html`](index.html) — **5,951,433 bytes (5.68 MiB)**, SHA-256 `536f2fdfebe137d43f8a5cd682420e2a36e77d3c3d34d4269c5d6683fe1a0dd9`
- **Embedded assets:** 141 hand-drawn PNGs from `assets/` (+ the same `paw_print` image embedded as favicon, 142 data URIs total)
- **Provenance:** the shared OneDrive ZIP contained only `apollo-pound-break-v1.html` (5,948,951 bytes, SHA-256 `0cdbaaf0…b9437`). It is preserved in [`original/`](original/). The 141 PNGs were decoded from its embedded data into `assets/`; CSS, markup and JS were split into `src/` and `build.py` re-embeds them. The original ZIP did not contain source, QA scripts or `AAA-CHECKLIST.md`.
- **Environment:** Linux sandbox, Chromium via Playwright 1.66.1 (headless), 1280×720, local server `http://127.0.0.1:3000/index.html`, plus offline `file://` checks. Touch tested with real CDP touch events on a touch-emulated page. The autopilot (`qa/bot.js`) reads only `window.__APOLLO__.snapshot()`; all gameplay inputs are real keyboard or touch events.
- **Evidence:** raw logs/JSON in [`qa/evidence/`](qa/evidence/); screenshots captured in the same folder (`boss-defeated.png`, `ending.png`, `level1-complete.png`…`level5-complete.png`, `level-select.png`, `touch-controls.png`, `after-retry.png`, `persistence-levels.png`, `persistence-ending.png`, `publish-file-play.png`).

---

## Pass 1 — Boot & assets

**Tested**
- Decoded the 141 embedded PNGs from the v1 HTML into `assets/` and rebuilt with `build.py`. Before fixes, the reconstruction matched the original file size (5,948,951 bytes).
- Final rebuild: `python3 build.py` → 5,951,433 bytes, 141 embedded assets, 5.68 MiB; rerun inside the publish dry run produced the same size and SHA-256.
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

**Tested** — `qa/playthrough.js`, keyboard only, full flow: title → opening story → chapters 1–5 with interstitial stories → Warden Grimsby boss → reunion ending → ending screen → Level Select. Duration **152.8 s**; **0 console errors, 0 page errors, 0 failed requests, 1 total request, 0 external requests**.

| Chapter | Time | HP at finish | Toys | Bones | Gold | Score | Stars |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Kennel Break | 16.8 s | 100 | 7/8 | 5/6 | 1/2 | 3816 | 2 |
| 2 Yard Run | 19.2 s | 100 | 4/8 | 5/6 | 0/2 | 2387 | 2 |
| 3 City Nights | 38.6 s | 100 | 2/8 | 4/6 | 0/2 | 2548 | 1 |
| 4 River Run | 20.4 s | 100 | 4/8 | 5/6 | 1/2 | 3584 | 2 |
| 5 Homeward | 44.3 s | 100 | 4/8 | 5/6 | 0/2 | 6011 | 2 |
| **Total** | — | — | **21/40** | **24/30** | **2/10** | **18,346** | **9/15** |

- Opening story: 5 panels ending with “Chapter 1 · The Pound”. Interstitial stories: `beat1` 3 panels, `beat2` 3, `beat3` 4, `beat4` 4 (including chapter cards).
- **Boss proof (real inputs only, no debug skip):** `[PROOF] BOSS DEFEATED by gameplay: boss.hp=0/5 state=defeated gate=true playerHp=100`. The autopilot baits the net swing at the arena edge, jumps the swing, and barks during the recover window. No game-code changes were needed for the boss or level 5.
- **Ending proof:** 4 ending panels — “The Gate Swings Open”, “Maya and Sam”, “Reunion”, “Home at Last” — then ending screen `screenEnding` with “APOLLO IS HOME” and stats. Ending → Level Select: 5 cards, 0 locked; Level Select shows saved best score/time/toys/bones totals per chapter.
- Save after run: `unlocked=5`, `completed=1,2,3,4,5`, `bestStars=2,2,1,2,2`.

**Found**
- Test-harness issue, not a game bug: the playthrough assertion looked for “Stars earned” with case-sensitive matching while CSS uppercases the text; fixed the assertion to `/STARS EARNED/i`.
- Autopilot car timing in Chapter 3: the first version took a 25 HP hit landing at the first pit because the oncoming car reached the landing zone at the same moment. This was a bot timing limitation, not a block (chapter still completed); the bot was taught to wait before that pit and to jump later traffic.

**Fixed in QA harness**
- `qa/playthrough.js` assertion case; `qa/bot.js` car-wait/jump logic. Final run clears Chapter 3 with 100 HP.

---

## Pass 3 — Menus & save

**Tested**
- `qa/menu-save.js` (keyboard + reload): fresh title focus order `btnPlay → btnLevels → btnHow → btnCredits → titleSound → titleMusic → titleSfx → BODY`; How To Play opens and `Escape` returns; Credits opens and Back returns; fresh Level Select `1 open, 2–5 locked`; mute and keyboard music volume (music=0.40) persist across reload; AudioContext state `running`, track `pound`; `P` pause/resume freezes and restores the level clock; Restart Level resets position and clock; Pause → Level Select → chapter card starts a level; Pause → Title works; Game Over puts focus on `RETRY CHECKPOINT`, which restores HP 100 at x=158. **0 console errors, 0 page errors.**
- `qa/persistence.js`: real keyboard play of Chapter 1 (completed in 16.5 s, hp 100, score 3817, 2 stars, 7/8 toys, 5/6 bones) → save `unlocked=2, completed=1, best1={score:3817, toys:7, toysTotal:8, stars:2}` → reload → title, save intact. Level Select after reload: card 1 `Best 3817 · 0:16.6 Toys 7/8 · Bones 5 REPLAY`, card 2 unlocked `PLAY` with “Not finished yet”, cards 3–5 locked. `Enter` on card 1 starts Chapter 1 and `KeyD` moves x 130 → 253. Pause → Title Screen. Title PLAY resumes at the Chapter 1→2 bridge story (`beat1`) and then Chapter 2 gameplay (idx 1, level 2), not the opening. Second reload keeps progress.
- Ending → **PLAY AGAIN** path (fixture: Chapter 5 marked complete via bridge only to open the ending screen without a second full run): `FINAL CUTSCENE →` → 4 ending panels → ending screen → `PLAY AGAIN` → opening story → Chapter 1 playing. Final reload: `unlocked=5, completed=1,5, bestKeys=1,5`. **0 console errors, 0 page errors, 4 requests (3 reloads + initial), 0 external.**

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
- Each chapter was completed with real inputs at 100 HP end health. Level 5 boss (5 HP) was defeated while the player stayed at 100 HP, using bark on the recover window after jumping the net. No boss HP, damage, level geometry or checkpoint changes were needed.
- Touch controls (`qa/touch.js`, real CDP touch events on a touch-emulated page): touch UI active with buttons `◀`, `▶`, `SNEAK`, `DIG / SQUEEZE`, `BARK`, `JUMP`; button boxes left 88×88, right 88×88, down 63×36, bark 60×60, jump 86×86, action 81×36. Move right x 130→266 (`vx=335`, active class on), move left x 298→190 (`vx=-335`), jump y 612→545→612, crouch held true→released false, bark cooldown 0→0.21, multi-touch RIGHT+JUMP x 152→305 with y 612→506→612, HUD pause/resume taps work. **0 console errors, 0 page errors, 1 request.**
- Visual spot checks on captured screenshots: title, touch layout, Level Complete stars, boss K.O. screen and ending screen rendered the expected content and layout. Level Select and persistence screens were verified from logged DOM text; their screenshots (`level-select.png`, `persistence-levels.png`, `persistence-ending.png`) were captured but not individually reviewed.
- Performance: the in-game debug meter read about **54 fps** on the title screen in headless Chromium at 1280×720.

**Found**
- Chapter 3 (City Nights) is the main difficulty spike on the autopilot route: landing at the first pit as the oncoming car arrives costs 25 HP, and the corridor at the end has an oncoming car plus a car from behind. With the improved line (wait before the first pit, jump later traffic) Chapter 3 clears at 100 HP; the wait adds time (38.6 s vs about 17–20 s for other chapters), which lowers the time bonus to 1 star. No bug found; flagged as a timing-tight section for future human tuning.
- Level 3 cars are the only place the autopilot was hit during tuning; no other chapter or boss caused health loss.
- Blur/visibility handling for touch state was added defensively during this pass; pause/resume is tested at runtime, blur/visibility branches are code-reviewed only.

**Fixed**
- `clearTouchState()` hardening (also listed in Pass 3), verified through the touch pause/resume test and keyboard pause tests. No balance values changed.

---

## Pass 5 — Publish dry run

**Tested**
- Final rebuild: `python3 build.py` → `Built index.html: 5,951,433 bytes (5.68 MiB)`, `Embedded assets: 141`. SHA-256 `536f2fdfebe137d43f8a5cd682420e2a36e77d3c3d34d4269c5d6683fe1a0dd9`.
- `qa/publish-check.js`: static scan found `httpUrls=0`, `externalResourceRefs=0`; `embeddedAssets=141`, `badDataUris=0`, `dataUrisInFile=142`; offline `file://` boot and real-key start into Chapter 1 passed; `domImgs=29, withSrc=26, dataUri=26, dormantPlaceholders=completeMedal,koBanner,koPortrait, broken=0`; after starting gameplay `broken runtime images=0`; `totalRequests=1 (file), externalRequests=0`; `consoleErrors=0, consoleWarnings=0, pageErrors=0, failedRequests=0`.
- Cross-check of all browser runs on the final build: full playthrough (1 request), touch (1 request), persistence (4 requests across reloads), publish/offline (1 file request) — **0 external requests** anywhere.
- Repository publish: public repo **https://github.com/TheCodersNook/pound-break** (`main`). Text sources, docs, QA harness and logs were committed through the GitHub integration. Binary files (`assets/`, `index.html`, `original/`, QA screenshots) were imported by a one-time GitHub Actions workflow from a temporary bundle whose SHA-256 the workflow verified, then the workflow was removed. Remote verification: cloned `main` and read the files back — 141 PNGs in `assets/`, 4 source files in `src/`, 20 evidence files (13 screenshots), `original/apollo-pound-break-v1.html` and `original/APOLLO-Pound-Break-v1.zip` byte-identical to the local copies, and built `index.html` SHA-256 `536f2fdf…a0dd9` matching the local build. Import commit: `23f02444f258d06c48b5740b90559bd5eb023368`.

**Found**
- Nothing failing in the final build. Repo tooling could not push large binaries through text-only API calls, so the one-time verified bundle import was used; the temporary bundle URL was not kept in the repo.

**Fixed**
- No code changes in this pass; only publishing.

---

## Known gaps (unchecked in AAA-CHECKLIST)

- **Original checklist/QA notes:** the shared ZIP had only `apollo-pound-break-v1.html`; `AAA-CHECKLIST.md` was recreated from the shipped features and requirements, not recovered from the interrupted session.
- **Browsers:** only Chromium (Playwright) was tested; Firefox, Safari, Edge and real phone/tablet hardware are untested.
- **Touch depth:** touch gameplay buttons (move both ways, jump, crouch, bark, multi-touch) and HUD pause/resume passed; the DIG / SQUEEZE button is present in the touch UI but its press was not exercised in gameplay, and a full touch-only playthrough of all levels, boss, ending and menus was not run. Touch blur/visibility cleanup paths were not separately driven at runtime.
- **Collectibles / 3 stars:** all chapters are completable, but 100% collection (40/40 toys, 30/30 bones, 10/10 golden paws) and 3-star ratings on every chapter are unproven. Best verified run: 21/40 toys, 24/30 bones, 2/10 golden paws, 9/15 stars.
- **Human balance:** difficulty was validated with an automated autopilot, not human players. One boss strategy was exercised (bait → jump net → bark on recover); alternate boss phases/guard-summon edge cases and every enemy/trap/car/route were not exhaustively tested. Chapter 3’s first car/pit timing is tight and adds 25 HP damage on a late jump.
- **Audio:** AudioContext state, track switching, mute and volume persistence were verified; music/SFX were not heard or judged for quality/mix (headless browser).
- **Accessibility:** keyboard focus order and Tab/Enter/Escape navigation were verified; screen-reader, contrast, colour-blind, reduced-motion and full WCAG audits were not done.
- **Save edge cases:** localStorage persistence was verified in Chromium over http reloads; `file://` save behaviour in browsers that block localStorage was not tested.
- **Performance:** only the in-game FPS meter in headless Chromium (~54 fps at title, 1280×720) was observed; no real-GPU desktop/mobile profiling, long-session memory/leak soak or tab-hidden auto-pause runtime test was done.
- **CI/review:** the Playwright suite is committed but not wired into CI (it needs Playwright + a local server); no independent audit or human sign-off was performed.
- **GitHub workflow:** the temporary binary-import workflow was deleted after the import; it is not part of the shipped tree. Local screenshots live in `qa/evidence/` and are committed; rerunning the harness regenerates them.
