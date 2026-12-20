# APOLLO: Pound Break — AAA Checklist

> **Recreated checklist.** The OneDrive ZIP shared for this task contained only `apollo-pound-break-v1.html`; no original `AAA-CHECKLIST.md` was included. This checklist was rebuilt from the shipped game's features and the six QA requirements. An item is ticked only when the shipped build was actually tested and passed in this QA cycle. Untested or unmet items stay unchecked and are repeated in the **Known gaps** section of [`QA-LOG.md`](QA-LOG.md).

## 1. Build, boot and packaging

- [x] Single self-contained `index.html` boots from `file://`, `http://` and live GitHub Pages
- [x] All 141 hand-drawn PNGs from `assets/` are embedded by `build.py` (142 data URIs including the favicon)
- [x] Zero `http(s)://` URLs and zero external script/style/fetch references in the built file
- [x] Zero external requests when served or opened from disk (browser-observed)
- [x] Zero console errors, page errors and failed requests across all automated runs
- [x] Deterministic rebuild: `build.py` outputs 6,011,477 bytes, SHA-256 `dc867936…ee10ac`
- [x] Favicon embedded, so HTTP boots no longer request `/favicon.ico`
- [x] GitHub Pages live at `https://thecodersnook.github.io/pound-break/` with HTTPS, deployed from `main` by `.github/workflows/pages.yml`; serves the 6,011,477-byte build matching the local SHA-256 and starts Chapter 1 with real keys
- [ ] Original `AAA-CHECKLIST.md`/QA notes from the interrupted session preserved (not present in the shared ZIP)
- [ ] Booted in browsers other than Chromium (Firefox, Safari, Edge) — not tested

## 2. Controls and input

- [x] Keyboard movement, jump, crouch, bark, interact and pause verified with real key events
- [x] Hold `E` opens dig piles and squeeze gaps while walking up to them; a new direction cancels the hold instead of locking Apollo
- [x] Hold `E` works anywhere the 135 px hold prompt is shown (prompt radius and action reach now match)
- [x] Held `E` recovers through auto-repeat keydowns after a window blur (progress resumes and the block opens)
- [x] Touch buttons for move left/right, jump, crouch and bark verified with real CDP touch events
- [x] Touch DIG / SQUEEZE button press-and-hold verified with real CDP touch events (highlights, progresses to 1.00, opens squeeze gap)
- [x] Multi-touch (move right + jump together) works
- [x] Touch HUD pause and resume taps work
- [x] Keyboard focus order, `Tab`, `Enter`/`Space` and `Escape` menu navigation verified
- [ ] Touch-only full playthrough (all levels, boss, ending, menus) — only touch gameplay controls and HUD pause/resume were tested
- [x] Window blur and tab-hide pause the game; held `E` recovers after blur via auto-repeat; slide-off touch cancel added and `pointercancel`/`lostpointercapture` handlers present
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
- [x] Game over → Retry Checkpoint restores 100 HP at the last checkpoint; KO panel also has TITLE SCREEN and retry label shows start vs checkpoint
- [x] Boss stun-lock fixed: only recover hits count, phases 2 (summoned guard) and 3 reached in the playthrough, arena left edge holds
- [x] Story cutscenes: first NEXT completes typewriter text, tap/click advances, P pauses, M mutes, skip works
- [x] Chapter banner locks movement for 2.7 s and is excluded from the level clock
- [x] Save merge keeps category maxima; stars count toys + bones + golden paws
- [x] Falls always cost 10 HP, floor at 40 HP and never KO
- [ ] 100% collectible completion (40/40 toys, 30/30 bones, 10/10 golden paws) and 3-star ratings on every chapter in this QA pass — best verified run on the final build: 21/40 toys, 24/30 bones, 2/10 golden paws, 9/15 stars (the independent round-2 tester reached 80/80 and 5/5 three-star runs on the previous build)
- [ ] Human playtest / difficulty tuning for human players — not done; verification is by automated autopilot
- [ ] Exhaustive edge-case coverage of every enemy, block, trap, car and alternate route — only routes used by the autopilot and `regression.js` were exercised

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

- [x] Full keyboard playthrough completes with zero console/page errors (147.5 s wall clock, final build)
- [x] Headless Chromium 1280×720 boots at about 54 fps on the title screen (game's debug FPS meter)
- [ ] Real-GPU desktop/mobile performance profiling and long-session memory/leak soak — not done
- [x] Window blur auto-pause and paused-state recovery verified at runtime (`action-hold.js`)

## 6. QA and release

- [x] Five QA passes (boot/assets, core loop, menus/save, feel/balance, publish dry run), the hold-E fix, and the 94-defect playtest report fix pass recorded in `QA-LOG.md`
- [x] Reproducible QA harness in `qa/` (including `action-hold.js` and `regression.js`) with raw logs/JSON and screenshots in `qa/evidence/`
- [x] Portrait phone layout: rotate hint readable at 15 px, five level cards inside 390 px stage, 280 px viewports not clipped
- [x] Health bar matches portrait tiers at 75/25 boundaries; empty slots are dark at 25% HP (pixel-checked)
- [x] Touch SNEAK and DIG / SQUEEZE buttons enlarged (78×83 px and 162×83 px at 390 px width)
- [x] Publish dry run: static self-contained scan, offline `file://` boot and play, zero external requests
- [x] Published to public repo `TheCodersNook/pound-break` (`main`) with README, QA docs, original upload, sources, assets, harness and evidence
- [ ] CI workflow running the Playwright suite on every push — not set up (harness needs Playwright + local server)
- [ ] Independent audit or human sign-off — not done
