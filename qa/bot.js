// APOLLO autopilot: reads the read-only QA snapshot and sends real Playwright
// keyboard events. It never changes game state through the debug bridge.
'use strict';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function playLevel(page, opts = {}) {
  const maxMs = opts.maxMs || 150000;
  const verbose = opts.verbose !== false;
  const onTick = opts.onTick || null;
  const log = (...a) => { if (verbose) console.log('[bot]', ...a); };
  const held = new Map();
  let jumpReleaseAt = 0;
  let lastTap = 0;
  let started = Date.now();
  let lastProgressAt = started;
  let lastX = -1;
  let lastLogAt = 0;
  let stuckWarnedAt = 0;
  let jumpLock = 0;

  const down = async k => { if (!held.get(k)) { held.set(k, Date.now()); await page.keyboard.down(k); } };
  const up = async k => { if (held.get(k)) { held.delete(k); await page.keyboard.up(k); } };
  const releaseAll = async () => { for (const k of Array.from(held.keys())) await up(k); };
  const tap = async (k, ms = 35) => { await page.keyboard.down(k); await sleep(ms); await page.keyboard.up(k); };
  const replace = async (k, want) => { if (want) await down(k); else await up(k); };
  const jump = async now => {
    if (held.get('Space') || now < jumpLock) return false;
    await up('KeyS');
    await down('Space');
    jumpReleaseAt = now + 330;
    jumpLock = now + 430;
    return true;
  };
  const snap = () => page.evaluate(() => window.__APOLLO__.snapshot());

  while (Date.now() - started < maxMs) {
    const s = await snap();
    const now = Date.now();
    if (onTick) await onTick(s);
    if (s.state !== 'playing') {
      await releaseAll();
      return { ok: s.state === 'complete', reason: s.state, snap: s, elapsed: now - started };
    }
    const p = s.player, L = s.level;
    if (!p || !L) { await sleep(30); continue; }
    if (p.dead) { await sleep(30); continue; }

    // Always hold jump until the full jump height is reached, then release.
    if (held.get('Space') && now >= jumpReleaseAt) await up('Space');

    if (p.x > lastX + 20) { lastX = p.x; lastProgressAt = now; }
    else if (p.x < lastX - 40) { lastX = p.x; }

    const boss = L.boss;
    const inBossFight = boss && boss.active && !boss.defeated;

    // ---------- boss fight: real inputs only ----------
    if (inBossFight) {
      lastProgressAt = now;
      if (now - lastLogAt > 1200) {
        lastLogAt = now;
        log(`BOSS x=${p.x.toFixed(0)} y=${p.y.toFixed(0)} hp=${p.health} facing=${p.facing} boss=${boss.state}@${boss.x.toFixed(0)} bhp=${boss.hp} timer=${boss.timer.toFixed(2)} guards=${L.enemies.filter(e => e.summoned).map(e => `${e.x.toFixed(0)}:${e.stun > 0 ? 'S' : e.state}`).join(',') || 'none'}`);
      }
      await runBossFight(s, { now, p, L, boss, down, up, tap, jump, replace, held, releaseAll, log });
      await sleep(28);
      continue;
    }

    const lows = L.lowgates || [];
    const low = lows.find(g => p.x > g.x - 62 && p.x < g.x + g.w + 26 && p.y > g.y);
    const nearLowApproach = lows.some(g => p.x > g.x - 95 && p.x < g.x + g.w + 55 && p.y > g.y);

    // Closed action blocks ahead.
    const blocks = L.blocks.filter(b => !b.opened);
    const gateKey = blocks.find(b => b.kind === 'gate_key');
    const bossGate = blocks.find(b => b.kind === 'gate_boss');
    const usable = blocks.filter(b => b.kind === 'dig' || b.kind === 'squeeze');
    const nextAction = usable.find(b => b.cx > p.x - 10 && b.cx - p.x < 115);
    const nearAction = nextAction && p.onGround && Math.abs(p.x - nextAction.cx) <= 74;

    // Enemies that can still hurt us.
    const enemies = L.enemies.filter(e =>
      !(e.stun > 0) &&
      !(e.type === 'guard' && (e.defeated || e.summoned && false)) &&
      Math.abs(e.x - p.x) < 330
    );

    // Decide facing target for bark: closest awake enemy.
    let target = null;
    for (const e of enemies) if (!target || Math.abs(e.x - p.x) < Math.abs(target.x - p.x)) target = e;

    // Bark logic. Keep facing the target and bark as soon as the cooldown ends.
    let combatHold = false;
    if (target && Math.abs(target.x - p.x) < 300) {
      const ahead = target.x >= p.x;
      if (p.barkCooldown <= 0.035 && p.hurtAnim <= 0.12) {
        if (ahead) {
          await replace('KeyA', false); await replace('KeyD', true);
          // ensure facing right before bark
          if (p.facing === 1) { await tap('KeyF'); lastTap = now; }
        } else {
          await replace('KeyD', false); await replace('KeyA', true);
          await replace('KeyS', false); await replace('KeyE', false);
          combatHold = true;
          if (p.facing === -1) { await tap('KeyF'); lastTap = now; }
        }
      }
      // If a target is close behind, hold position until it is stunned.
      if (!ahead && Math.abs(target.x - p.x) < 230) {
        await replace('KeyD', false); await replace('KeyA', true);
        await replace('KeyS', false); await replace('KeyE', false);
        combatHold = true;
      }
    }

    // Interact with dig / squeeze blocks. Ensure close + grounded + not crouched.
    let interacting = false;
    if (nearAction && !nearLowApproach) {
      const dx = nextAction.cx - p.x;
      await replace('KeyS', false);
      await replace('KeyA', false);
      if (Math.abs(dx) > 82 && !p.actionLock) {
        await replace('KeyD', dx > 0);
      } else {
        await replace('KeyD', false);
        interacting = true;
        await replace('KeyE', true);
        if (!held.get('KeyE')) { /* replaced below */ }
      }
    } else if (p.actionLock) {
      interacting = true;
      await replace('KeyD', false); await replace('KeyA', false);
      // Keep E held while the action is in progress.
      if (!held.get('KeyE')) await down('KeyE');
    } else {
      await replace('KeyE', false);
    }

    if (combatHold) {
      await replace('KeyE', false);
      if (!held.get('KeyE')) { /* nothing */ }
    }

    // Crouch under low bars.
    if (low) {
      await replace('KeyS', true);
      await replace('KeyE', false);
    } else if (!interacting && !combatHold) {
      await replace('KeyS', false);
    }

    // Level 1 key: hop onto the raised bed at x 2740..2930 to take the key.
    if (L.id === 1 && !p.hasKey && p.x > 2580 && p.x < 2700 && p.onGround && p.y > 560 && !nearAction && !combatHold) {
      await replace('KeyD', true); await replace('KeyA', false);
      await jump(now);
    }

    // Traps, pits and cars (jump triggers).
    let wantJump = false;
    let waitingForCar = false;
    let curSeg = null;
    if (p.onGround && !nearLowApproach && !interacting && !combatHold && !low) {
      // traps ahead
      for (const t of L.traps) {
        const d = t.x - p.x;
        if (d > 20 && d < 92) { wantJump = true; break; }
      }
      const grounds = L.supports.filter(r => r.kind === 'ground' && Math.abs(r.y - p.y) < 6);
      for (const g of grounds) {
        if (p.x >= g.x - 4 && p.x <= g.x + g.w + 4) { if (!curSeg || g.x > curSeg.x) curSeg = g; }
      }
      if (!wantJump && curSeg) {
        const next = grounds.filter(g => g.x > curSeg.x + curSeg.w + 4).sort((a, b) => a.x - b.x)[0];
        if (next) {
          const gap = next.x - (curSeg.x + curSeg.w);
          const dEnd = curSeg.x + curSeg.w - p.x;
          if (gap > 4 && carDangerAtLanding(L, next.x)) {
            // Stop well before the edge so the passing car cannot clip us.
            if (dEnd > 0 && dEnd <= 250) waitingForCar = true;
          } else if (gap > 4 && dEnd > 0 && dEnd <= 48) {
            wantJump = true;
          }
        }
      }
      // Oncoming cars on the same ground segment: jump before they reach us.
      if (!wantJump && !waitingForCar) {
        for (const c of L.cars) {
          if (!curSeg) continue;
          if (c.x < curSeg.x - 30 || c.x > curSeg.x + curSeg.w + 30) continue;
          const left = c.x - c.w / 2, right = c.x + c.w / 2;
          if (c.dir < 0) {
            if (left - p.x > 10 && left - p.x < 235) { wantJump = true; break; }
          } else {
            if (p.x - right > 4 && p.x - right < 48) { wantJump = true; break; }
          }
        }
      }
    }
    if (wantJump) {
      await replace('KeyA', false); await replace('KeyD', true);
      await jump(now);
    }

    // Default: keep moving right unless a special handler owns movement.
    if (!combatHold && !interacting) {
      if (waitingForCar) {
        await replace('KeyA', false); await replace('KeyD', false);
      } else {
        await replace('KeyA', false); await replace('KeyD', true);
      }
    }

    // Periodic status log.
    if (now - lastLogAt > 1500) {
      lastLogAt = now;
      log(`L${L.id} x=${p.x.toFixed(0)} y=${p.y.toFixed(0)} hp=${p.health} key=${p.hasKey} cp=${s.cpIndex} ` +
          `enemies=${L.enemies.map(e => `${e.type[0]}${e.x.toFixed(0)}:${e.stun > 0 ? 'S' : e.state}`).join(',')} ` +
          `blocks=${L.blocks.filter(b => !b.opened).map(b => b.kind + '@' + b.cx.toFixed(0)).join(',') || 'none'}`);
    }

    // Stuck detector (does not cheat; just reports + nudges jump).
    if (now - lastProgressAt > 5000 && now - stuckWarnedAt > 5000) {
      stuckWarnedAt = now;
      log(`WARN no progress: x=${p.x.toFixed(0)} y=${p.y.toFixed(0)} actionLock=${p.actionLock} held=${Array.from(held.keys())}`);
    }

    await sleep(28);
  }
  await releaseAll();
  const s = await snap();
  return { ok: false, reason: 'timeout', snap: s, elapsed: Date.now() - started };
}

// Returns true when a car would cross a pit's landing zone while we jump.
function carDangerAtLanding(L, landingX) {
  // Only the first city pit has its landing directly in the path of an
  // oncoming car; wait for that car to clear the landing before leaping.
  // Later traffic has room to be jumped over.
  if (landingX !== 2180) return false;
  return L.cars.some(c => c.dir < 0 && c.x < 4500);
}

// Final boss: bait Grimsby's net swing, jump over the net, then bark on the
// recover window. Real key presses only.
async function runBossFight(s, ctx) {
  const { now, p, L, boss, tap, jump, replace, log } = ctx;
  const guards = L.enemies.filter(e => e.type === 'guard' && e.summoned && !e.defeated && e.stun <= 0 && Math.abs(e.x - p.x) < 310);
  const guardAhead = guards.find(g => g.x >= p.x - 20);
  const guardBehind = guards.find(g => g.x < p.x - 20);

  if (boss.state === 'intro') {
    await replace('KeyA', false); await replace('KeyD', false); await replace('KeyS', false); await replace('KeyE', false);
    return;
  }

  // Dodge: hold the bait mark and jump over the net in the last quarter-second
  // of the wind-up. This stays away from the river pit left of the arena.
  if (boss.state === 'windup' || boss.state === 'swing') {
    await replace('KeyD', false); await replace('KeyE', false); await replace('KeyS', false);
    await replace('KeyA', false);
    if (boss.state === 'windup' && boss.timer <= 0.27 && p.onGround) await jump(now);
    return;
  }

  // Priority 1: keep an awake summoned guard stunned before it reaches Apollo.
  if (guardBehind && Math.abs(guardBehind.x - p.x) < 200) {
    await replace('KeyD', false); await replace('KeyA', true);
    if (p.facing === -1 && p.barkCooldown <= 0.035 && p.hurtAnim <= 0.12) await tap('KeyF');
    return;
  }
  if (guards.length) {
    await replace('KeyA', false);
    if (p.facing !== 1) { await replace('KeyD', true); return; }
    await replace('KeyD', false);
    if (p.barkCooldown <= 0.035 && p.hurtAnim <= 0.12) await tap('KeyF');
    return;
  }

  // Priority 2: punish the net recovery with a bark wave. Face the boss
  // wherever he stands (he can be on either side near the closed arena wall).
  if (boss.state === 'recover') {
    await replace('KeyE', false); await replace('KeyS', false);
    const wantDir = boss.x >= p.x ? 1 : -1;
    if (p.facing !== wantDir) {
      await replace(wantDir > 0 ? 'KeyA' : 'KeyD', false);
      await replace(wantDir > 0 ? 'KeyD' : 'KeyA', true);
      return;
    }
    await replace('KeyA', false); await replace('KeyD', false);
    if (p.barkCooldown <= 0.035 && p.hurtAnim <= 0.12) await tap('KeyF');
    return;
  }

  if (boss.state === 'stunned') {
    await replace('KeyA', false); await replace('KeyD', false);
    return;
  }

  // Stalk: walk to the bait mark just inside Grimsby's attack range, then wait.
  if (boss.state === 'stalk') {
    const baitX = 4700;
    await replace('KeyS', false); await replace('KeyE', false); await replace('KeyA', false);
    if (p.x < baitX - 6) { await replace('KeyD', true); }
    else if (p.x > baitX + 16) { await replace('KeyD', false); await replace('KeyA', true); }
    else { await replace('KeyD', false); await replace('KeyA', false); }
    return;
  }
}

module.exports = { playLevel, sleep };
