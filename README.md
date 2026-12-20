# APOLLO: Pound Break

A hand-drawn, single-file browser platformer. Apollo escapes five chapters of the city pound, outwits Warden Grimsby and finds his way back home to Maya and Sam.

## Play

Play online: **https://thecodersnook.github.io/pound-break/**

Or open [`index.html`](index.html) in a modern browser. It is fully self-contained: all 141 hand-drawn PNG assets, styles, code and the favicon are embedded, and it makes zero external requests. It runs offline straight from disk.

To serve it locally instead:

```bash
python3 -m http.server 3000
# then open http://127.0.0.1:3000/index.html
```

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Move | `A` / `D` or `←` / `→` | ◀ ▶ buttons |
| Jump | `Space`, `W` or `↑` | JUMP |
| Crouch / sneak | `S` or `↓` | SNEAK |
| Bark | `F` or `J` | BARK |
| Interact (dig / squeeze / read signs) | Hold `E` or `K` (walking cancels the hold) | Hold DIG / SQUEEZE |
| Pause | `P` or `Esc` | HUD pause button |
| Mute | `M` | Sound button |

Hold `E` on a dirt pile or squeeze gap. It works anywhere the on-screen hold prompt is visible, and pressing a new direction cancels the hold. Hold `F` to bark again as soon as the cooldown ends, and hold `Space` to hop again on landing. Menus work with `Tab`, `Enter` / `Space` and `Esc` / `Backspace`. Touch controls appear automatically on touch devices (or add `?touch=1`).

## Rebuild

```bash
python3 build.py
```

`build.py` reads `src/template.html`, `src/style.css`, `src/body.html`, `src/game.js` and every PNG in `assets/`, then writes the single self-contained `index.html` (6,011,477 bytes, SHA-256 `dc867936bc6bc159aa01122e6334d8e5469b5b5a9d1ac39ba28edac2eaee10ac`).

## QA

- [`QA-LOG.md`](QA-LOG.md) — QA passes, the hold-E fix, the 94-defect playtest report fixes, and known gaps.
- [`AAA-CHECKLIST.md`](AAA-CHECKLIST.md) — checklist with only verified items ticked.
- [`qa/`](qa/) — Playwright harness (`bot.js`, `playthrough.js`, `touch.js`, `menu-save.js`, `persistence.js`, `action-hold.js`, `regression.js`, `publish-check.js`) and raw evidence in [`qa/evidence/`](qa/evidence/).

To rerun the harness: serve the repo at `http://127.0.0.1:3000/index.html`, then

```bash
cd qa
npm install
npx playwright install chromium
node playthrough.js      # full keyboard playthrough (~2.5 min)
node touch.js            # CDP touch controls
node menu-save.js        # menus, pause, restart, game over, save
node action-hold.js      # hold-E prompt reach, blur/auto-repeat, touch DIG / SQUEEZE
node persistence.js      # reload/resume, level select stats, PLAY AGAIN (~30 s)
node regression.js       # playtest-report fixes: health bar, best-save merge, story typing, boss arena wall, portrait UI, hold inputs
node publish-check.js    # offline file:// boot + static self-contained scan
```

The bot only reads `window.__APOLLO__.snapshot()`; all gameplay inputs are real keyboard or touch events. `action-hold.js` and `persistence.js` use the bridge only to place Apollo or open the ending screen for fixtures (the full proof runs are in `playthrough.js`).

## Provenance

The original OneDrive upload contained only `apollo-pound-break-v1.html` (5,948,951 bytes), no source or checklist. That file is preserved in [`original/`](original/). The project was reconstructed around it: its 141 embedded PNGs were decoded into `assets/`, and CSS, markup and JS were split into `src/` with `build.py` to re-embed them. Game and build fixes are listed in `QA-LOG.md`.
