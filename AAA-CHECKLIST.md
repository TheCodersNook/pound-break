# APOLLO: Pound Break — AAA Checklist

> **Recreated checklist.** The OneDrive ZIP shared for this task contained only `apollo-pound-break-v1.html`; no original `AAA-CHECKLIST.md` was included. This checklist was rebuilt from the shipped game's features and the six QA requirements. An item is ticked only when the shipped build was actually tested and passed in this QA cycle. Untested or unmet items stay unchecked and are repeated in the **Known gaps** section of [`QA-LOG.md`](QA-LOG.md).

## 1. Build, boot and packaging

- [x] Single self-contained `index.html` boots from `file://`, `http://` and live GitHub Pages
- [x] All 141 hand-drawn PNGs from `assets/` are embedded by `build.py` (142 data URIs including the favicon)
- [x] Zero `http(s)://` URLs and zero external script/style/fetch references in the built file
- [x] Zero external requests when served or opened from disk (browser-observed)
- [x] Zero console errors, page errors and failed requests across all automated runs
- [x] Deterministic rebuild: `build.py` outputs 5,951,790 bytes, SHA-256 `442d009a…348de`
- [x] Favicon embedded, so HTTP boots no longer request `/favicon.ico`
- [x] GitHub Pages live at `https://thecodersnook.github.io/pound-break/` with HTTPS, deployed from `main` by `.github/workflows/pages.yml`; serves 5,951,790 bytes matching the local SHA-256 and starts Chapter 1 with real keys
- [ ] Original `AAA-CHECKLIST.md`/QA notes from the interrupted session preserved (not present in the shared ZIP)
- [ ] Booted in browsers other than Chromium (Firefox, Safari, Edge) — not tested

## 2. Controls and input

- [x] Keyboard movement, jump, crouch, bark, interact and pause verified with real key events
- [x] Hold `E` opens dig piles and squeeze gaps while walking up to them
- [x] Hold `E` works anywhere the 135 px hold prompt is shown (prompt radius and action reach now match)
- [x] Held `E` recovers through auto-repeat keydowns after a window blur (progress resumes and the block opens)
- [x] Touch buttons for move left/right, jump, crouch and bark verified with real CDP touch events
- [x] Touch DIG / SQUEEZE button press-and-hold verified with real CDP touch events (highlights, progresses to 1.00, opens squeeze gap)
- [x] Multi-touch (move right + jump together) works
- [x] Touch HUD pause and resume taps work
- [x] Keyboard focus order, `Tab`, `Enter`/`Space` and `Escape` menu navigation verified
- [ ] Touch-only full playthrough (all levels, boss, ending, menus) — only touch gameplay controls and HUD pause/resume were tested
- [ ] Touch `pointercancel`/`lostpointercapture` and window `blur`/`visibilitychange` cleanup exercised at runtime (defensive `clearTouchState()` code added; pause/resume path tested)
- [ ] Non-QWERTY keyboard layouts that move the letter E to another physical key — not tested

## 3. Core loop and content

- [x] Title → opening story → chapters 1–5 with interstitial stories → Warden Grimsby boss → reunion ending → level select, keyboard only
- [x] All five chapters completable through normal gameplay inputs, each at 100 HP end health in the final run
- [x] Boss defeated through gameplay only: 5 HP → 0, gate opens, player finishes at 100 HP (no debug skip)
- [x] Final ending story has 4 panels including “Reunion”; ending screen shows “APOLLO IS HOME”
- [x] Ending → Level Select reachable with keyboard; all five cards unlocked
- [x] Ending → PLAY AGAIN restarts opening story and chapter 1
- [x] Save survives reload: completions, unlocks, best score/stars/toys/bones totals
- [x] Level Select cards show locked/unlocked state, saved best score/time, `Toys n/8`, `Bones n`, `REPLAY`/`PLAY`
- [x] Title PLAY resumes at the bridge story for the next unfinished chapter
- [x] Level card Enter starts the selected chapter; keyboard movement works after replay
- [x] Game over → Retry Checkpoint restores 100 HP at the last checkpoint
- [ ] 100% collectible completion (40/40 toys, 30/30 bones, 10/10 golden paws) and 3-star ratings on every chapter — best verified run: 21/40 toys, 24/30 bones, 2/10 golden paws, 9/15 stars
- [ ] Human playtest / difficulty tuning for human players — not done; verification is by automated autopilot
- [ ] Exhaustive edge-case coverage of every enemy, block, trap, car and alternate route — only routes used by the autopilot were exercised

## 4. Menus, save, audio and accessibility

- [x] Title, How To Play, Credits, Level Select, Back/Escape navigation
- [x] Pause freezes the level clock; resume restores it; Restart Level resets position and clock
- [x] Pause → Level Select → level card starts a chapter; Pause → Title works
- [x] Mute setting persists across reload
- [x] Keyboard music/SFX volume changes persist across reload (music 0.40 checked after reload)
- [x] AudioContext reaches `running` after keyboard unlock; music track switches (`title` → `pound`)
- [ ] Music and SFX actually heard and judged for quality/mix — headless browser only, no audible output checked
- [ ] Screen-reader, contrast, colour-blind and reduced-motion accessibility audit — not done
- [ ] Real phone/tablet hardware testing — only Chromium touch emulation
- [ ] Save behaviour in browsers where `localStorage` is blocked on `file://` — not tested

## 5. Performance and robustness

- [x] Full keyboard playthrough completes with zero console/page errors (134.5 s wall clock, final build)
- [x] Headless Chromium 1280×720 boots at about 54 fps on the title screen (game's debug FPS meter)
- [ ] Real-GPU desktop/mobile performance profiling and long-session memory/leak soak — not done
- [ ] Window blur / tab visibility auto-pause verified at runtime — not exercised

## 6. QA and release

- [x] Five QA passes (boot/assets, core loop, menus/save, feel/balance, publish dry run) plus the follow-up hold-E fix recorded in `QA-LOG.md`
- [x] Reproducible QA harness in `qa/` (including `action-hold.js`) with raw logs/JSON and screenshots in `qa/evidence/`
- [x] Publish dry run: static self-contained scan, offline `file://` boot and play, zero external requests
- [x] Published to public repo `TheCodersNook/pound-break` (`main`) with README, QA docs, original upload, sources, assets, harness and evidence
- [ ] CI workflow running the Playwright suite on every push — not set up (harness needs Playwright + local server)
- [ ] Independent audit or human sign-off — not done
