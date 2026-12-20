
'use strict';
/* =========================================================================
   APOLLO: POUND BREAK — 00 core: constants, state, save, helpers, asset load
   ========================================================================= */
const W = 1280, H = 720, GY = 612;
const TAU = Math.PI * 2;
const SAVE_KEY = 'apollo_pound_break_save_v1';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const $ = id => document.getElementById(id);

const IMG = {};
const A = (typeof ASSET_DATA !== 'undefined') ? ASSET_DATA : {};
const PAT = {};

const S = {
  ready: false, time: 0, state: 'boot', idx: 0, L: null, p: null,
  cam: { x: 0, targetX: 0, shake: 0 },
  effects: [], popups: [], waves: [], toasts: [], banners: [],
  keys: new Set(), touch: { left: false, right: false, down: false, jump: false, bark: false, action: false },
  prev: { jump: false, bark: false },
  qaInput: {}, timeScale: 1, touchMode: false,
  story: null, save: null, cpIndex: -1, levelStats: null, lastResult: null,
  introTimer: 0, fade: 0, dynBlockPrompt: null, bossHintAt: -99, resumeIdx: null,
  debug: { fps: 60, frames: 0, acc: 0, lastFpsT: 0 }
};

function defaultSave() {
  return { unlocked: 1, completed: {}, best: {}, settings: { muted: false, music: 0.55, sfx: 0.75 } };
}
function loadSave() {
  let s = defaultSave();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && typeof d === 'object') {
        s.unlocked = clamp(parseInt(d.unlocked || 1, 10) || 1, 1, 5);
        s.completed = (d.completed && typeof d.completed === 'object') ? d.completed : {};
        s.best = (d.best && typeof d.best === 'object') ? d.best : {};
        if (d.settings) {
          s.settings.muted = !!d.settings.muted;
          s.settings.music = clamp(Number(d.settings.music), 0, 1);
          if (!Number.isFinite(s.settings.music)) s.settings.music = 0.55;
          s.settings.sfx = clamp(Number(d.settings.sfx), 0, 1);
          if (!Number.isFinite(s.settings.sfx)) s.settings.sfx = 0.75;
        }
      }
    }
  } catch (e) { /* file:// storage may be unavailable in some browsers */ }
  S.save = s;
}
function writeSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S.save)); } catch (e) {}
}
function totalStars() {
  let n = 0;
  for (let i = 1; i <= 5; i++) n += (S.save.best[i] && S.save.best[i].stars) || 0;
  return n;
}

/* ---------- asset loading ---------- */
function loadImages(done) {
  const keys = Object.keys(A);
  let left = keys.length;
  if (!left) { done(); return; }
  keys.forEach(k => {
    const im = new Image();
    im.onload = () => { if (--left === 0) done(); };
    im.onerror = () => { console.warn('Image failed to load:', k); if (--left === 0) done(); };
    im.src = A[k];
    IMG[k] = im;
  });
}
function makePatterns() {
  const ctx = $('game').getContext('2d');
  ['tile_grass', 'tile_pavement', 'tile_kennel_floor', 'tile_dirt'].forEach(k => {
    if (IMG[k]) PAT[k] = ctx.createPattern(IMG[k], 'repeat');
  });
}

/* ---------- generic drawing helpers ---------- */
function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function roundRectPath(ctx, x, y, w, h, r) { rr(ctx, x, y, w, h, r); }
function drawImg(ctx, key, x, y, w, h, alpha) {
  const im = IMG[key];
  if (!im) return;
  if (alpha !== undefined) { ctx.save(); ctx.globalAlpha *= alpha; ctx.drawImage(im, x, y, w, h); ctx.restore(); }
  else ctx.drawImage(im, x, y, w, h);
}
/* Draw a single sprite-sheet frame anchored at (anchorX, anchorY) inside its cell,
   placed with the anchor at world (x, y). flip faces left. */
function drawSheet(ctx, key, fw, fh, row, col, ax, ay, x, y, scale, flip, alpha) {
  const im = IMG[key];
  if (!im) return;
  const sx = col * fw, sy = row * fh;
  if (col * fw >= im.width || row * fh >= im.height) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip ? -scale : scale, scale);
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  ctx.drawImage(im, sx, sy, fw, fh, -ax, -ay, fw, fh);
  ctx.restore();
}
function drawTiled(ctx, key, offsetX, y, alpha) {
  const im = IMG[key];
  if (!im) return;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  let x = ((offsetX % W) + W) % W - W;
  for (; x < W; x += W) ctx.drawImage(im, x + 0, y || 0);
  ctx.restore();
}
function drawBackdropTiled(ctx, key, offsetX, alpha) {
  const im = IMG[key];
  if (!im) return;
  const tw = im.width || W;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  // Mirrored tiling: each copy flips so both sky edges meet the same pixels,
  // which removes the hard vertical seam between background tiles.
  const first = Math.floor(-offsetX / tw) - 1;
  for (let n = first; n * tw + offsetX < W; n++) {
    const x = n * tw + offsetX, mirror = ((n % 2) + 2) % 2 === 1;
    if (mirror) { ctx.save(); ctx.translate(x + tw, 0); ctx.scale(-1, 1); ctx.drawImage(im, 0, 0); ctx.restore(); }
    else ctx.drawImage(im, x, 0);
  }
  ctx.restore();
}
function drawTiledY(ctx, key, offsetX, offsetY, alpha) {
  const im = IMG[key];
  if (!im) return;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  let x = ((offsetX % W) + W) % W - W;
  let y = ((offsetY % H) + H) % H - H;
  for (; x < W; x += W) for (; y < H; y += H) ctx.drawImage(im, x, y);
  ctx.restore();
}
function drawFx2(ctx, row, col, x, y, scale, flip, alpha) {
  const fy = (row === undefined ? 0 : row) * 128, fx = (col === undefined ? 0 : col) * 128;
  const im = IMG.effects_sheet2;
  if (!im) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip ? -scale : scale, scale);
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  ctx.drawImage(im, fx, fy, 128, 128, -64, -64, 128, 128);
  ctx.restore();
}
function drawFx(ctx, row, col, x, y, scale, flip, alpha) {
  const fw = 96, sx = col * fw, sy = row * fw, im = IMG.effects_sheet;
  if (!im) return;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  if (row === 4) { // bark ring: origin at left-center of frame
    ctx.translate(x, y); ctx.scale(flip ? -scale : scale, scale);
    ctx.drawImage(im, sx, sy, fw, fw, -16, -48, fw, fw);
  } else if (row === 0 || row === 1) { // dust/splash anchor bottom-center
    ctx.translate(x, y); ctx.scale(scale, scale);
    ctx.drawImage(im, sx, sy, fw, fw, -48, -84, fw, fw);
  } else if (row === 2) { // hearts, floating up
    ctx.translate(x, y); ctx.scale(scale, scale);
    ctx.drawImage(im, sx, sy, fw, fw, -48, -48, fw, fw);
  } else {
    ctx.translate(x, y); ctx.scale(flip ? -scale : scale, scale);
    ctx.drawImage(im, sx, sy, fw, fw, -48, -48, fw, fw);
  }
  ctx.restore();
}
function textOutlined(ctx, str, x, y, size, fill, stroke, align, weight, strokeW) {
  ctx.save();
  ctx.font = `${weight || 800} ${size}px "Trebuchet MS", Verdana, sans-serif`;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeW || Math.max(3, size * 0.16); ctx.strokeText(str, x, y); }
  ctx.fillStyle = fill; ctx.fillText(str, x, y);
  ctx.restore();
}

/* ---------- in-world prop drawing ---------- */
function drawProp(ctx, key, x, y, scale, opts) {
  const im = IMG[key];
  if (!im) return;
  opts = opts || {};
  const sc = scale === undefined ? 1 : scale;
  ctx.save();
  ctx.translate(x, y);
  if (opts.rot) ctx.rotate(opts.rot);
  ctx.scale(opts.flip ? -sc : sc, sc);
  if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
  ctx.drawImage(im, -im.width / 2, -im.height, im.width, im.height);
  ctx.restore();
}

/* =========================================================================
   10 audio: original WebAudio music (one loop per mood) + synthesized SFX
   ========================================================================= */
function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
const CH = {
  Cmaj7: { bass: 48, notes: [60, 64, 67, 71] },
  Am7: { bass: 45, notes: [57, 60, 64, 67] },
  Fmaj7: { bass: 41, notes: [60, 65, 69, 72] },
  G6: { bass: 43, notes: [59, 62, 67, 71] },
  Dm: { bass: 50, notes: [62, 65, 69, 74] },
  Bb: { bass: 46, notes: [58, 62, 65, 70] },
  Gm: { bass: 43, notes: [55, 58, 62, 67] },
  A: { bass: 45, notes: [57, 61, 64, 69] },
  Em: { bass: 40, notes: [64, 67, 71, 76] },
  C: { bass: 48, notes: [60, 64, 67, 72] },
  G: { bass: 43, notes: [59, 62, 67, 71] },
  D: { bass: 50, notes: [57, 62, 66, 69] },
  F: { bass: 41, notes: [60, 65, 69, 72] },
  DmLow: { bass: 38, notes: [62, 65, 69, 74] },
  BbHi: { bass: 46, notes: [58, 62, 65, 70] },
  GmLow: { bass: 43, notes: [55, 58, 62, 67] },
  ALow: { bass: 45, notes: [57, 61, 64, 69] }
};
const TRACKS = {
  // 8th-note steps. 32-step loops (or 64 for longer melodies).
  title: { bpm: 84, wave: 'triangle', melWave: 'sine', bassWave: 'sine', chords: [CH.Cmaj7, CH.Am7, CH.Fmaj7, CH.G6], bassPat: [1, 0, 0, 0, 1, 0, 0, 0], arp: [0, 1, 2, 1, 3, 2, 1, 2], arpVol: 0.055, bassVol: 0.16, melVol: 0.11, pad: 0.035, melody: [76, 0, 79, 0, 76, 74, 72, 0, 69, 0, 72, 74, 76, 0, 74, 0, 72, 0, 69, 0, 65, 69, 72, 0, 74, 0, 71, 0, 74, 72, 0, 0] },
  pound: { bpm: 66, wave: 'triangle', melWave: 'sine', bassWave: 'sine', chords: [CH.Dm, CH.Bb, CH.Gm, CH.A], bassPat: [1, 0, 0, 0, 1, 0, 0, 0], arp: [-1, 2, -1, 1, -1, 3, -1, -1], arpVol: 0.05, bassVol: 0.15, melVol: 0.085, pad: 0.03, melody: [62, 0, 0, 0, 65, 0, 64, 0, 62, 0, 0, 0, 58, 0, 0, 0, 58, 0, 0, 0, 62, 0, 65, 0, 67, 0, 0, 0, 64, 0, 61, 0] },
  escape: { bpm: 132, wave: 'triangle', melWave: 'square', bassWave: 'sawtooth', chords: [CH.Em, CH.C, CH.G, CH.D], bassPat: [1, 0, 1, 0, 1, 0, 2, 0], arp: [0, 2, 1, 2, 3, 2, 1, 2], arpVol: 0.06, bassVol: 0.15, melVol: 0.075, pad: 0.022, drums: { hat: [1, 0, 1, 0, 1, 0, 1, 0], snare: [0, 0, 1, 0, 0, 0, 1, 0], kick: [1, 0, 0, 0, 1, 0, 0, 0] }, melody: [76, 79, 83, 79, 76, 74, 76, 0, 72, 76, 79, 76, 72, 71, 72, 0, 74, 79, 83, 79, 74, 71, 74, 0, 78, 81, 78, 74, 76, 0, 74, 0] },
  city: { bpm: 98, wave: 'square', melWave: 'triangle', bassWave: 'sawtooth', chords: [CH.Am7, CH.Fmaj7, CH.C, CH.G], bassPat: [1, 0, 0, 1, 1, 0, 2, 0], arp: [0, 1, 2, 3, 2, 1, 0, -1], arpVol: 0.042, bassVol: 0.15, melVol: 0.085, pad: 0.028, drums: { hat: [0, 1, 0, 1, 0, 1, 0, 1], snare: [0, 0, 1, 0, 0, 0, 1, 0], kick: [1, 0, 0, 0, 0, 0, 1, 0] }, melody: [69, 0, 72, 0, 76, 0, 74, 72, 69, 0, 0, 0, 65, 0, 64, 0, 67, 0, 72, 0, 76, 0, 79, 0, 76, 0, 74, 0, 71, 0, 67, 0] },
  park: { bpm: 112, wave: 'triangle', melWave: 'sine', bassWave: 'sine', chords: [CH.G, CH.D, CH.Em, CH.C], bassPat: [1, 0, 0, 1, 0, 0, 1, 0], arp: [0, 1, 2, 3, 1, 2, 3, 2], arpVol: 0.06, bassVol: 0.14, melVol: 0.10, pad: 0.028, drums: { hat: [0, 1, 0, 1, 0, 1, 0, 1], snare: [0, 0, 1, 0, 0, 0, 1, 0], kick: [1, 0, 0, 0, 0, 0, 1, 0] }, melody: [74, 0, 79, 0, 83, 0, 79, 74, 78, 0, 74, 0, 69, 0, 74, 0, 76, 0, 79, 0, 83, 0, 86, 0, 84, 0, 79, 0, 76, 0, 72, 0] },
  homecoming: { bpm: 104, wave: 'triangle', melWave: 'sine', bassWave: 'sine', chords: [CH.F, CH.C, CH.G, CH.Am7], bassPat: [1, 0, 0, 0, 1, 0, 2, 0], arp: [0, 2, 1, 2, 3, 2, 1, 2], arpVol: 0.06, bassVol: 0.15, melVol: 0.105, pad: 0.03, drums: { hat: [0, 1, 0, 1, 0, 1, 0, 1], snare: [0, 0, 1, 0, 0, 0, 1, 0], kick: [1, 0, 0, 0, 0, 0, 1, 0] }, melody: [69, 0, 72, 0, 77, 0, 76, 72, 67, 0, 72, 0, 76, 0, 79, 76, 74, 0, 71, 0, 74, 0, 79, 0, 76, 0, 72, 0, 69, 0, 72, 0] },
  boss: { bpm: 150, wave: 'square', melWave: 'sawtooth', bassWave: 'sawtooth', chords: [CH.DmLow, CH.BbHi, CH.GmLow, CH.ALow], bassPat: [1, 2, 1, 2, 1, 2, 1, 2], arp: [0, 2, 3, 2, 1, 2, 3, 2], arpVol: 0.042, bassVol: 0.15, melVol: 0.065, pad: 0.018, drums: { hat: [1, 1, 1, 1, 1, 1, 1, 1], snare: [0, 0, 1, 0, 0, 0, 1, 0], kick: [1, 0, 0, 1, 1, 0, 1, 0] }, melody: [74, 0, 74, 77, 81, 0, 77, 74, 70, 0, 70, 74, 77, 0, 74, 70, 74, 0, 74, 77, 79, 0, 77, 74, 76, 0, 73, 0, 76, 0, 81, 0] }
};
const AUDIO = {
  ctx: null, master: null, musicGain: null, sfxGain: null, duckGain: null, noiseBuf: null,
  track: null, wanted: 'title', step: 0, nextTime: 0, timer: null, muted: false, musicVol: 0.55, sfxVol: 0.75, duck: false, unlocked: false,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch (e) { this.ctx = null; return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = 0.9; this.master.connect(c.destination);
    this.musicGain = c.createGain(); this.musicGain.connect(this.master);
    this.duckGain = c.createGain(); this.duckGain.gain.value = 1; this.duckGain.connect(this.musicGain);
    this.sfxGain = c.createGain(); this.sfxGain.connect(this.master);
    const len = c.sampleRate * 1.2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.applyVolume();
    this.timer = setInterval(() => this.tick(), 30);
    if (this.wanted) { this.track = null; this.setTrack(this.wanted, true); }
  },
  unlock() {
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') { this.ctx.resume().catch(() => {}); }
    this.unlocked = true;
    if (this.wanted && this.track !== this.wanted) this.setTrack(this.wanted, true);
  },
  applyVolume() {
    if (!this.ctx) return;
    const m = this.muted ? 0 : this.musicVol;
    const set = (param, v) => { param.cancelScheduledValues(this.ctx.currentTime); param.setTargetAtTime(v, this.ctx.currentTime, 0.025); };
    set(this.musicGain.gain, m * 0.72);
    set(this.sfxGain.gain, this.muted ? 0 : this.sfxVol * 0.82);
    set(this.duckGain.gain, this.duck ? 0.28 : 1);
  },
  setVolumes(music, sfx, muted) {
    if (music !== undefined) this.musicVol = clamp(music, 0, 1);
    if (sfx !== undefined) this.sfxVol = clamp(sfx, 0, 1);
    if (muted !== undefined) this.muted = !!muted;
    this.applyVolume();
    if (!this.muted && this.ctx) this.nextTime = Math.max(this.nextTime, this.ctx.currentTime + 0.04);
  },
  setDuck(on) { this.duck = !!on; this.applyVolume(); },
  setTrack(name, force) {
    if (!name) return;
    this.wanted = name;
    if (!TRACKS[name]) name = 'title';
    if (this.track === name && !force) return;
    this.track = name; this.step = 0;
    if (this.ctx) this.nextTime = this.ctx.currentTime + 0.08;
  },
  tone(dest, freq, t, dur, type, vol, attack, release) {
    const c = this.ctx; if (!c) return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(Math.max(20, freq), t);
    const a = attack === undefined ? 0.01 : attack, r = release === undefined ? 0.12 : release;
    const v = Math.max(0.0002, vol || 0.08);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.03, dur));
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    return o;
  },
  noise(dest, t, dur, vol, ftype, freq, q) {
    const c = this.ctx; if (!c || !this.noiseBuf) return;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = ftype || 'bandpass'; f.frequency.value = freq || 2000; f.Q.value = q || 0.8;
    const g = c.createGain(); g.gain.setValueAtTime(vol || 0.1, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t); s.stop(t + dur + 0.03);
  },
  tick() {
    const c = this.ctx;
    if (!c || c.state !== 'running' || !this.track || this.muted) return;
    if (this.nextTime < c.currentTime - 0.35) this.nextTime = c.currentTime + 0.05;
    const tr = TRACKS[this.track];
    const stepDur = 60 / tr.bpm / 2;
    let guard = 0;
    while (this.nextTime < c.currentTime + 0.14 && guard++ < 24) {
      this.scheduleStep(tr, this.step, this.nextTime, stepDur);
      this.step++; this.nextTime += stepDur;
    }
  },
  scheduleStep(tr, step, t, sd) {
    const dest = this.duckGain, ch = tr.chords[Math.floor(step / 8) % tr.chords.length], i = step % 8;
    if (i === 0 && tr.pad) for (let k = 0; k < 3; k++) this.tone(dest, mtof(ch.notes[k] - (k === 0 ? 12 : 0)), t, sd * 8.2, 'sine', tr.pad, 0.25, 1.0);
    const bp = tr.bassPat ? tr.bassPat[i] : 1;
    if (bp) this.tone(dest, mtof(ch.bass + (bp === 2 ? 12 : 0)), t, sd * 1.7, tr.bassWave || 'sine', tr.bassVol || 0.14, 0.012, 0.14);
    const ai = tr.arp ? tr.arp[i] : -1;
    if (ai !== -1 && ai !== undefined) { const m = ch.notes[Math.abs(ai) % ch.notes.length]; this.tone(dest, mtof(m + (tr.arpOct || 0)), t, sd * 1.25, tr.wave || 'triangle', tr.arpVol || 0.055, 0.008, 0.08); }
    const mel = tr.melody ? tr.melody[step % tr.melody.length] : 0;
    if (mel) this.tone(dest, mtof(mel), t, sd * 2.35, tr.melWave || 'sine', tr.melVol || 0.09, 0.015, 0.19);
    if (tr.drums) {
      const d = tr.drums;
      if (d.hat && d.hat[i]) this.noise(dest, t, 0.035, 0.026, 'highpass', 6500, 0.6);
      if (d.snare && d.snare[i]) this.noise(dest, t, 0.11, 0.07, 'bandpass', 1900, 0.8);
      if (d.kick && d.kick[i]) { const o = this.tone(dest, 130, t, 0.19, 'sine', 0.16, 0.004, 0.12); if (o) o.frequency.exponentialRampToValueAtTime(46, t + 0.16); }
    }
  },
  sfx(name) {
    const c = this.ctx;
    if (!c || c.state !== 'running' || this.muted) return;
    const t = c.currentTime + 0.006, g = this.sfxGain;
    const seq = (notes, step, dur, type, vol) => notes.forEach((m, k) => this.tone(g, mtof(m), t + k * step, dur, type || 'triangle', vol || 0.12, 0.008, 0.1));
    switch (name) {
      case 'bark': {
        const o = this.tone(g, 290, t, 0.17, 'sawtooth', 0.24, 0.006, 0.12);
        if (o) { o.frequency.exponentialRampToValueAtTime(130, t + 0.16); }
        this.noise(g, t, 0.15, 0.15, 'bandpass', 850, 0.8);
        const o2 = this.tone(g, 250, t + 0.075, 0.13, 'square', 0.13, 0.004, 0.09);
        if (o2) o2.frequency.exponentialRampToValueAtTime(120, t + 0.2);
        break;
      }
      case 'barkHit': this.tone(g, 520, t, 0.09, 'triangle', 0.11, 0.004, 0.07); this.noise(g, t, 0.08, 0.08, 'highpass', 2400, 0.8); break;
      case 'jump': { const o = this.tone(g, 290, t, 0.16, 'sine', 0.13, 0.006, 0.1); if (o) o.frequency.exponentialRampToValueAtTime(560, t + 0.14); break; }
      case 'land': this.noise(g, t, 0.07, 0.06, 'lowpass', 400, 0.7); break;
      case 'bone': seq([72, 76, 79], 0.055, 0.11, 'triangle', 0.12); break;
      case 'toy': seq([79, 84, 88], 0.05, 0.13, 'sine', 0.11); break;
      case 'gold': seq([76, 81, 85, 88, 93], 0.055, 0.2, 'triangle', 0.11); break;
      case 'heart': seq([72, 76, 79, 84], 0.07, 0.26, 'sine', 0.11); break;
      case 'key': seq([84, 88, 91], 0.06, 0.18, 'triangle', 0.11); break;
      case 'hurt': { const o = this.tone(g, 240, t, 0.28, 'sawtooth', 0.18, 0.006, 0.2); if (o) o.frequency.exponentialRampToValueAtTime(75, t + 0.26); this.noise(g, t, 0.16, 0.12, 'bandpass', 700, 0.7); break; }
      case 'checkpoint': seq([72, 76, 79, 84], 0.085, 0.3, 'triangle', 0.12); break;
      case 'victory': seq([72, 76, 79, 84, 88, 91, 96], 0.11, 0.38, 'triangle', 0.12); seq([60, 64, 67, 72], 0.11, 0.6, 'sine', 0.06); break;
      case 'dig': for (let k = 0; k < 3; k++) this.noise(g, t + k * 0.2, 0.12, 0.11, 'lowpass', 600 + k * 80, 0.8); break;
      case 'squeeze': { const o = this.tone(g, 430, t, 0.32, 'triangle', 0.1, 0.02, 0.2); if (o) o.frequency.linearRampToValueAtTime(620, t + 0.16); this.noise(g, t, 0.28, 0.06, 'bandpass', 2200, 1.2); break; }
      case 'splash': this.noise(g, t, 0.35, 0.2, 'lowpass', 1900, 0.6); this.tone(g, 360, t, 0.22, 'sine', 0.08, 0.004, 0.18).frequency.exponentialRampToValueAtTime(120, t + 0.22); break;
      case 'click': this.tone(g, 660, t, 0.07, 'triangle', 0.075, 0.003, 0.05); break;
      case 'alert': seq([84, 88], 0.08, 0.11, 'square', 0.07); break;
      case 'gameover': seq([69, 65, 62, 57, 50], 0.16, 0.42, 'triangle', 0.12); break;
      case 'bossHit': this.noise(g, t, 0.22, 0.2, 'lowpass', 900, 0.7); this.tone(g, 110, t, 0.28, 'sawtooth', 0.17, 0.004, 0.2).frequency.exponentialRampToValueAtTime(50, t + 0.25); seq([72, 79, 84], 0.05, 0.22, 'triangle', 0.1); break;
      case 'clang': this.tone(g, 720, t, 0.16, 'square', 0.055, 0.003, 0.12); this.tone(g, 1080, t, 0.12, 'triangle', 0.05, 0.003, 0.1); break;
      case 'gate': this.noise(g, t, 0.25, 0.13, 'lowpass', 700, 0.8); seq([55, 60, 67], 0.09, 0.3, 'triangle', 0.1); break;
      case 'honk': seq([64, 67, 64, 67], 0.1, 0.1, 'square', 0.06); break;
      case 'step': this.noise(g, t, 0.03, 0.025, 'lowpass', 450, 0.7); break;
      case 'heal': seq([67, 72, 76], 0.07, 0.25, 'sine', 0.1); break;
    }
  }
};

/* =========================================================================
   20 levels: builders + five hand-laid chapters
   ========================================================================= */
const LEVEL_META = [
  { id: 1, name: 'KENNEL BREAK', chapter: 'Chapter 1 · The Pound', desc: 'Slip out of Cell B-2, find the kennel key and sneak past the night guards.', music: 'pound', theme: 'kennel' },
  { id: 2, name: 'YARD RUN', chapter: 'Chapter 2 · The Great Escape', desc: 'Cross the pound yard at dawn and climb toward the open road.', music: 'escape', theme: 'yard' },
  { id: 3, name: 'CITY NIGHTS', chapter: 'Chapter 3 · City Streets', desc: 'Follow the scent through rain, traffic and the city pet shop window.', music: 'city', theme: 'city' },
  { id: 4, name: 'RIVER RUN', chapter: 'Chapter 4 · Park & River', desc: 'Leap the river, outwit the rangers and keep the golden park behind you.', music: 'park', theme: 'park' },
  { id: 5, name: 'HOMEWARD', chapter: 'Chapter 5 · The Way Home', desc: 'One last street. One last warden. One front door that means everything.', music: 'homecoming', theme: 'neighborhood' }
];

function newLevel(meta, opts) {
  const L = Object.assign({
    id: meta.id, name: meta.name, chapter: meta.chapter, desc: meta.desc, music: meta.music, theme: meta.theme,
    width: 5000, spawnX: 120, spawnY: GY, goalX: 4500, goalLabel: 'WAY OUT', objective: '',
    tile: 'tile_dirt', bgComposite: null, bgFar: null, bgMid: null, weather: [], light: null,
    platforms: [], props: [], signs: [], checkpoints: [], items: [], scent: [], wardens: [], guards: [], traps: [], cars: [], blocks: [],
    pits: [], boss: null, bossGate: null, bossActiveAt: 4480, fallY: 760, introTitle: '',
    defaultObjective: '', lowgates: []
  }, opts || {});
  return L;
}
function ground(L, x, w, style, y) {
  y = y === undefined ? GY : y;
  L.platforms.push({ x, y, w, h: H - y, kind: 'ground', type: 'solid', style: style || L.tile });
}
function plat(L, x, y, w, h) {
  L.platforms.push({ x, y, w, h: h || 24, kind: 'platform', type: 'oneway', style: L.tile });
}
function lowgate(L, x, w) {
  L.platforms.push({ x, y: GY - 194, w, h: 152, kind: 'lowgate', type: 'solid', style: 'lowgate' });
  L.lowgates.push({ x, y: GY - 194, w, h: 152 });
}
function item(L, kind, x, y, img) {
  const map = { bone: 'bone', toy: 'lost_toy_ball', gold: 'paw_print_gold', heart: 'heart', key: 'key', fish: 'fish', sausage: 'sausage' };
  L.items.push({ kind, x, y, img: img || map[kind], taken: false, phase: L.items.length * 0.7 });
}
function addScent(L, pts, step) {
  step = step || 118;
  const out = L.scent;
  const add = (x, y) => { out.push({ x, y }); };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
    const n = Math.max(1, Math.round(d / step));
    for (let k = 0; k < n; k++) add(a[0] + dx * k / n, a[1] + dy * k / n);
  }
  const last = pts[pts.length - 1]; add(last[0], last[1]);
}
function prop(L, img, x, y, scale, opts) {
  L.props.push(Object.assign({ img, x, y, scale: scale === undefined ? 1 : scale }, opts || {}));
}
function sign(L, x, text, dy) { L.signs.push({ x, y: GY - (dy === undefined ? 178 : dy), text }); }
function checkpoint(L, x, y) { L.checkpoints.push({ x, y: y === undefined ? GY : y, active: false }); }
function addWarden(L, x1, x2, opts) {
  opts = opts || {};
  L.wardens.push({ kind: 'warden', x: opts.start !== undefined ? opts.start : (x1 + x2) / 2, y: opts.y !== undefined ? opts.y : GY, x1, x2, dir: opts.dir || 1, speed: opts.speed || 74, chaseSpeed: opts.chaseSpeed || 150, vision: opts.vision || 285, state: 'patrol', stun: 0, stunTotal: 0, timer: 0, attackCd: 0, loseTimer: 0, hitDone: false, homeX: opts.start !== undefined ? opts.start : (x1 + x2) / 2, homeDir: opts.dir || 1, flash: 0, rewarded: false });
}
function addGuard(L, x1, x2, opts) {
  opts = opts || {};
  L.guards.push({ kind: 'guard', x: opts.start !== undefined ? opts.start : (x1 + x2) / 2, y: opts.y !== undefined ? opts.y : GY, x1, x2, dir: opts.dir || 1, speed: opts.speed || 138, chaseSpeed: opts.chaseSpeed || 238, vision: opts.vision || 240, state: 'patrol', stun: 0, stunTotal: 0, timer: 0, attackCd: 0, loseTimer: 0, homeX: opts.start !== undefined ? opts.start : (x1 + x2) / 2, homeDir: opts.dir || 1, flash: 0, summoned: !!opts.summoned, fled: false, defeated: false, rewarded: false });
}
function addTrap(L, x, opts) {
  opts = opts || {};
  L.traps.push({ x, y: GY, kind: opts.kind || 'snap', w: 58, h: 18 });
}
function addCar(L, minX, maxX, dir, speed, startX, delay) {
  L.cars.push({ x: startX, y: GY, minX, maxX, dir, speed, w: 168, h: 54, delay: delay || 0.8, wait: 0, active: true, honkCd: 0 });
}
function addBlock(L, kind, x, opts) {
  opts = opts || {};
  const w = opts.w || (kind === 'dig' ? 86 : 26), h = opts.h || (kind === 'dig' ? 64 : 190);
  const b = { kind, x: x - w / 2, y: GY - h, w, h, cx: x, cy: GY - h / 2, opened: false, progress: 0, yielded: false };
  L.blocks.push(b);
  if (kind === 'gate_boss') L.bossGate = b;
  return b;
}

function finalizeLevel(L) {
  L.platforms.sort((a, b) => a.x - b.x || a.y - b.y);
  const gs = L.platforms.filter(p => p.kind === 'ground').sort((a, b) => a.x - b.x);
  L.grounds = gs;
  L.pits = [];
  for (let i = 0; i < gs.length - 1; i++) {
    const g = gs[i], n = gs[i + 1], end = g.x + g.w;
    if (n.x - end > 4) {
      const type = L.theme === 'park' ? 'water' : (L.theme === 'neighborhood' ? 'ditch' : 'pit');
      L.pits.push({ x1: end, x2: n.x, type });
    }
  }
  L.gaps = L.pits.map(p => ({ x1: p.x1, x2: p.x2 }));
  L.totals = {
    toys: L.items.filter(i => i.kind === 'toy').length,
    bones: L.items.filter(i => i.kind === 'bone').length + L.blocks.filter(b => b.kind === 'dig').length,
    gold: L.items.filter(i => i.kind === 'gold').length
  };
  L.defaultObjective = L.objective;
  L.introTimer = 2.7;
  return L;
}

function level1() {
  const L = newLevel(LEVEL_META[0], {
    width: 5000, spawnX: 130, goalX: 4565, goalLabel: 'WAY OUT', objective: 'Find the kennel key',
    tile: 'tile_kennel_floor', bgComposite: 'pound_kennels', music: 'pound', introTitle: 'KENNEL BREAK',
    light: { tint: 'rgba(20,36,58,0.16)' }
  });
  ground(L, 0, 780); ground(L, 930, 1200); ground(L, 2280, 1220); ground(L, 3660, 1340);
  lowgate(L, 1010, 150);
  plat(L, 1950, 524, 140); plat(L, 2740, 496, 190); plat(L, 3170, 505, 150);
  addBlock(L, 'squeeze', 3880); addBlock(L, 'dig', 4180); addBlock(L, 'gate_key', 4450, { h: 194 });
  checkpoint(L, 1260); checkpoint(L, 2360); checkpoint(L, 2985); checkpoint(L, 3740);
  addWarden(L, 1420, 1880, { start: 1800, dir: -1, vision: 290, speed: 72, chaseSpeed: 148 });
  addGuard(L, 2480, 2720, { start: 2660, dir: -1, chaseSpeed: 232 });
  addTrap(L, 3070, { kind: 'snap' });
  addWarden(L, 3170, 3430, { start: 3380, dir: -1, vision: 285, speed: 74, chaseSpeed: 148 });

  // 8 lost toys
  item(L, 'toy', 330, 560); item(L, 'toy', 972, 560); item(L, 'toy', 1470, 560);
  item(L, 'toy', 2000, 480); item(L, 'toy', 2790, 448, 'tennis_ball'); item(L, 'toy', 3238, 456);
  item(L, 'toy', 3475, 560); item(L, 'toy', 4020, 560);
  // 5 bones + 1 buried in the dirt pile
  item(L, 'bone', 600, 560); item(L, 'bone', 1650, 560); item(L, 'bone', 2045, 480);
  item(L, 'bone', 2570, 560); item(L, 'bone', 3385, 560);
  item(L, 'gold', 2045, 442); item(L, 'gold', 4315, 560);
  item(L, 'key', 2860, 446);

  addScent(L, [[170, GY], [690, GY], [770, 555], [960, GY], [1250, GY], [1420, GY], [1900, GY], [2010, 524], [2230, GY], [2340, GY], [2660, GY], [2780, 540], [2870, 496], [2935, 496], [3010, GY], [3170, GY], [3400, GY], [3540, GY], [3610, 560], [3710, GY], [3880, GY], [4010, GY], [4180, GY], [4330, GY], [4500, GY], [4600, GY]]);

  sign(L, 245, 'Move: A / D or ← / →   ·   Jump: SPACE');
  sign(L, 650, 'Crouch: S or ↓ — sneak past guards');
  sign(L, 1360, 'Bark: F — stun wardens and guards', 176);
  sign(L, 3810, 'Hold E: squeeze through', 204);
  sign(L, 4110, 'Hold E: dig the dirt pile', 204);
  sign(L, 4380, 'Find the kennel key', 204);

  prop(L, 'food_bowl', 95, GY, 0.5);
  prop(L, 'blanket', 175, GY, 0.55);
  prop(L, 'food_bowl', 270, GY, 0.5);
  prop(L, 'cage_crate', 690, GY, 0.58);
  prop(L, 'leash', 845, GY, 0.42);
  prop(L, 'cardboard_box', 2310, GY, 0.5);
  prop(L, 'cage_crate', 3685, GY, 0.62);
  prop(L, 'blanket', 3760, GY, 0.5);
  return finalizeLevel(L);
}

function level2() {
  const L = newLevel(LEVEL_META[1], {
    width: 5760, spawnX: 130, goalX: 5180, goalLabel: 'DAWN ROAD', objective: 'Escape the yard and reach the dawn road',
    tile: 'tile_dirt', bgFar: 'pound_yard_far', bgMid: 'pound_yard_mid', music: 'escape', introTitle: 'YARD RUN',
    weather: [{ img: 'weather_fog', alpha: 0.36, sx: 0.28, sy: 0.0, drift: 9 }], light: { tint: 'rgba(255,150,80,0.08)' }
  });
  ground(L, 0, 640); ground(L, 790, 930); ground(L, 1870, 1060); ground(L, 3100, 1040); ground(L, 4300, 1120);
  lowgate(L, 980, 130); lowgate(L, 4580, 130);
  plat(L, 360, 528, 140); plat(L, 1210, 505, 140); plat(L, 2640, 500, 150); plat(L, 3560, 500, 170); plat(L, 4800, 500, 150);
  addBlock(L, 'dig', 2120); addBlock(L, 'squeeze', 2340);
  checkpoint(L, 850); checkpoint(L, 1930); checkpoint(L, 3180); checkpoint(L, 4380);
  addWarden(L, 1125, 1370, { start: 1370, dir: -1, vision: 282, chaseSpeed: 146 });
  addGuard(L, 1390, 1650, { start: 1630, dir: -1, chaseSpeed: 236 });
  addWarden(L, 2560, 2830, { start: 2800, dir: -1, vision: 282, chaseSpeed: 148 });
  addTrap(L, 2435, { kind: 'thorn' });
  addGuard(L, 3260, 3500, { start: 3480, dir: -1, chaseSpeed: 236 });
  addWarden(L, 3660, 3990, { start: 3960, dir: -1, vision: 288, chaseSpeed: 150 });
  addWarden(L, 4780, 5040, { start: 4800, dir: 1, vision: 288, chaseSpeed: 150 });

  // 8 lost toys
  item(L, 'toy', 300, 560); item(L, 'toy', 430, 476, 'frisbee'); item(L, 'toy', 1045, 578);
  item(L, 'toy', 1220, 560, 'tennis_ball'); item(L, 'toy', 1280, 454); item(L, 'toy', 2250, 560);
  item(L, 'toy', 2715, 450); item(L, 'toy', 4865, 448);
  // 5 bones + 1 buried
  item(L, 'bone', 520, 560); item(L, 'bone', 2750, 560); item(L, 'bone', 3600, 462, 'bone');
  item(L, 'bone', 4420, 560); item(L, 'bone', 4510, 560);
  item(L, 'gold', 2735, 405); item(L, 'gold', 4875, 392);
  item(L, 'heart', 4220, 560);

  addScent(L, [[170, GY], [620, GY], [705, 560], [860, GY], [1000, GY], [1140, GY], [1300, GY], [1450, GY], [1640, GY], [1720, GY], [1800, 560], [1900, GY], [2120, GY], [2300, GY], [2420, GY], [2560, GY], [2760, GY], [2900, GY], [2970, 560], [3160, GY], [3320, GY], [3560, GY], [3650, GY], [3860, GY], [4140, GY], [4220, 560], [4340, GY], [4540, GY], [4640, GY], [4780, GY], [5000, GY], [5120, GY], [5200, GY]]);

  sign(L, 205, 'Hold Jump for a higher leap   ·   Mind the guard dogs', 235);
  sign(L, 835, 'Sneak under the low bar   ·   F: bark', 208);
  sign(L, 3110, 'Every 3 bones restores 25 health', 208);
  sign(L, 4330, 'Almost out — the road is just ahead', 208);

  prop(L, 'doghouse', 55, GY, 0.6);
  prop(L, 'food_bowl', 275, GY, 0.5);
  prop(L, 'leash', 595, GY, 0.42);
  prop(L, 'puddle', 1180, GY, 0.5);
  prop(L, 'cardboard_box', 1600, GY, 0.5);
  prop(L, 'chainlink_fence', 1835, GY, 0.55, { alpha: 0.8 });
  prop(L, 'cage_crate', 3070, GY, 0.55);
  prop(L, 'blanket', 3230, GY, 0.46);
  prop(L, 'chainlink_fence', 4270, GY, 0.55, { alpha: 0.8 });
  prop(L, 'animal_control_van', 5585, GY, 0.82);
  return finalizeLevel(L);
}

function level3() {
  const L = newLevel(LEVEL_META[2], {
    width: 6360, spawnX: 130, goalX: 5900, goalLabel: 'CITY LIMIT', objective: 'Follow the scent through the rainy city',
    tile: 'tile_pavement', bgFar: 'city_street_night_far', bgMid: 'city_street_night_mid', music: 'city', introTitle: 'CITY NIGHTS',
    weather: [{ img: 'weather_rain', alpha: 0.72, sx: 0.9, sy: 0.0, drift: 0, fall: 520, slant: 70 }], light: { tint: 'rgba(8,16,44,0.2)' }
  });
  ground(L, 0, 760); ground(L, 930, 1080); ground(L, 2180, 1140); ground(L, 3500, 1180); ground(L, 4850, 1510);
  lowgate(L, 990, 120);
  plat(L, 560, 520, 150); plat(L, 1230, 510, 140); plat(L, 1580, 500, 150); plat(L, 2400, 500, 160); plat(L, 2860, 510, 150); plat(L, 4330, 490, 160);
  addBlock(L, 'dig', 3760); addBlock(L, 'squeeze', 4070);
  checkpoint(L, 620); checkpoint(L, 1900); checkpoint(L, 3580); checkpoint(L, 4920);
  addWarden(L, 1160, 1430, { start: 1400, dir: -1, vision: 282, chaseSpeed: 148 });
  addGuard(L, 1490, 1750, { start: 1730, dir: -1, chaseSpeed: 236 });
  addWarden(L, 4230, 4520, { start: 4500, dir: -1, vision: 284, chaseSpeed: 148 });
  addCar(L, 2190, 3310, -1, 330, 3000, 0.7);
  addCar(L, 4870, 5770, 1, 350, 5240, 0.5);
  addCar(L, 4870, 5770, 1, 295, 4940, 2.4);

  // 8 lost toys
  item(L, 'toy', 625, 468); item(L, 'toy', 600, 560); item(L, 'toy', 1350, 460);
  item(L, 'toy', 1650, 450, 'tennis_ball'); item(L, 'toy', 2480, 450); item(L, 'toy', 3210, 560, 'frisbee');
  item(L, 'toy', 4410, 440); item(L, 'toy', 5490, 560);
  // 5 bones + 1 buried
  item(L, 'bone', 545, 560); item(L, 'bone', 1265, 460); item(L, 'bone', 2985, 460);
  item(L, 'bone', 4000, 560); item(L, 'bone', 5000, 560);
  item(L, 'gold', 2520, 392); item(L, 'gold', 4450, 392);
  item(L, 'sausage', 1940, 560);

  addScent(L, [[170, GY], [580, GY], [690, 560], [880, GY], [1100, GY], [1500, GY], [1900, GY], [2010, GY], [2100, 560], [2300, GY], [2600, GY], [2800, GY], [3100, GY], [3400, GY], [3580, GY], [3760, GY], [3980, GY], [4070, GY], [4200, GY], [4500, GY], [4680, GY], [4770, 560], [4930, GY], [5200, GY], [5500, GY], [5820, GY]]);

  sign(L, 180, 'Cars honk before they pass   —   jump over them', 228);
  sign(L, 935, 'Crouch under the low bar   ·   bark the alley guards', 208);
  sign(L, 3520, 'Dig the trash pile. Squeeze the fence gap.', 214);
  sign(L, 4925, 'Cross the last street. Home is on the other side.', 214);

  prop(L, 'market_stall', 95, GY, 0.66);
  prop(L, 'bus_stop', 470, GY, 0.68);
  prop(L, 'fire_hydrant', 730, GY, 0.62);
  prop(L, 'streetlamp', 2215, GY, 0.66);
  prop(L, 'trash_can', 3345, GY, 0.6);
  prop(L, 'fire_escape', 3460, GY, 0.84);
  prop(L, 'cardboard_box', 3675, GY, 0.56);
  prop(L, 'dumpster', 3960, GY, 0.64);
  prop(L, 'trash_can', 4655, GY, 0.62);
  prop(L, 'streetlamp', 4890, GY, 0.66);
  prop(L, 'puddle', 5030, GY, 0.72);
  prop(L, 'cardboard_box', 5740, GY, 0.56);
  prop(L, 'puddle', 1510, GY, 0.62, { alpha: 0.8 });
  return finalizeLevel(L);
}

function level4() {
  const L = newLevel(LEVEL_META[3], {
    width: 6560, spawnX: 130, goalX: 5970, goalLabel: 'PARK GATE', objective: 'Cross the river park before dusk',
    tile: 'tile_grass', bgFar: 'park_river_far', bgMid: 'park_river_mid', music: 'park', introTitle: 'RIVER RUN',
    weather: [{ img: 'weather_fog', alpha: 0.24, sx: 0.3, drift: 8 }, { img: 'weather_godrays', alpha: 0.5, sx: 0.08, drift: 0 }], light: { tint: 'rgba(255,235,160,0.06)' }
  });
  ground(L, 0, 640); ground(L, 800, 800); ground(L, 1760, 950); ground(L, 2880, 1000); ground(L, 4055, 1050); ground(L, 5265, 1295);
  plat(L, 280, 520, 150); plat(L, 1100, 500, 160); plat(L, 2240, 490, 160); plat(L, 3110, 500, 150); plat(L, 4500, 500, 150);
  addBlock(L, 'squeeze', 2580); addBlock(L, 'dig', 3650);
  checkpoint(L, 500); checkpoint(L, 1850); checkpoint(L, 2970); checkpoint(L, 4150);
  addWarden(L, 2040, 2200, { start: 2190, dir: -1, vision: 282, chaseSpeed: 146 });
  addGuard(L, 3260, 3520, { start: 3490, dir: -1, chaseSpeed: 234 });
  addTrap(L, 4640, { kind: 'snap' });
  addWarden(L, 4800, 5030, { start: 5000, dir: -1, vision: 282, chaseSpeed: 148 });
  addTrap(L, 5520, { kind: 'thorn' });

  // 8 lost toys
  item(L, 'toy', 355, 470, 'tennis_ball'); item(L, 'toy', 1180, 450); item(L, 'toy', 1500, 560, 'frisbee');
  item(L, 'toy', 2320, 440); item(L, 'toy', 3185, 450, 'tennis_ball'); item(L, 'toy', 4575, 450);
  item(L, 'toy', 4435, 560); item(L, 'toy', 5560, 560, 'frisbee');
  // 5 bones + 1 buried
  item(L, 'bone', 460, 560); item(L, 'bone', 1320, 560); item(L, 'bone', 2000, 560);
  item(L, 'bone', 2385, 442); item(L, 'bone', 4360, 560);
  item(L, 'gold', 3160, 392); item(L, 'gold', 5900, 560);
  item(L, 'fish', 1380, 560); item(L, 'fish', 3800, 560); item(L, 'heart', 5060, 560);

  addScent(L, [[170, GY], [560, GY], [650, 558], [850, GY], [1180, GY], [1460, GY], [1540, GY], [1680, 558], [1800, GY], [2000, GY], [2140, GY], [2460, GY], [2580, GY], [2670, GY], [2800, GY], [2970, GY], [3240, GY], [3650, GY], [3800, GY], [3880, GY], [3970, 552], [4090, GY], [4440, GY], [4640, GY], [4800, GY], [5040, GY], [5140, GY], [5220, 558], [5400, GY], [5750, GY], [5990, GY]]);

  sign(L, 205, 'Water is deep. Jump every gap — fish heal Apollo.', 228);
  sign(L, 1810, 'Sneak or bark. Hold E at the narrow fence gap.', 214);
  sign(L, 3820, 'Cross the bridge to the park gate.', 214);

  prop(L, 'tree', 55, GY, 0.72);
  prop(L, 'puddle', 890, GY, 0.6);
  prop(L, 'mud_patch', 1220, GY, 0.55);
  prop(L, 'tree', 1330, GY, 0.66);
  prop(L, 'boat_dock', 1680, GY + 26, 0.72);
  prop(L, 'tree', 3150, GY, 0.72);
  prop(L, 'bridge', 3965, GY + 52, 0.86);
  prop(L, 'tree', 5320, GY, 0.78);
  prop(L, 'boat_dock', 5200, GY + 22, 0.6, { alpha: 0.9 });
  prop(L, 'mud_patch', 5640, GY, 0.5, { alpha: 0.75 });
  return finalizeLevel(L);
}

function level5() {
  const L = newLevel(LEVEL_META[4], {
    width: 6620, spawnX: 160, goalX: 5705, goalLabel: 'HOME', objective: 'Almost home — follow the scent!',
    tile: 'tile_grass', bgFar: 'neighborhood_golden_far', bgMid: 'neighborhood_golden_mid', music: 'homecoming', introTitle: 'HOMEWARD',
    weather: [{ img: 'weather_godrays', alpha: 0.62, sx: 0.06, drift: 2 }], light: { tint: 'rgba(255,170,70,0.08)' }, bossActiveAt: 4480
  });
  ground(L, 0, 700); ground(L, 860, 880); ground(L, 1900, 900); ground(L, 2960, 1000); ground(L, 4120, 2500);
  lowgate(L, 960, 130);
  plat(L, 430, 510, 140); plat(L, 1210, 500, 150); plat(L, 2560, 490, 160); plat(L, 3500, 492, 160);
  addBlock(L, 'dig', 2180); addBlock(L, 'squeeze', 2400); addBlock(L, 'gate_boss', 5520, { h: 204 });
  checkpoint(L, 600); checkpoint(L, 1650); checkpoint(L, 1980); checkpoint(L, 3040); checkpoint(L, 4200);
  addWarden(L, 1160, 1400, { start: 1380, dir: -1, vision: 282, chaseSpeed: 148 });
  addGuard(L, 1460, 1600, { start: 1580, dir: -1, chaseSpeed: 234 });
  addWarden(L, 2520, 2730, { start: 2705, dir: -1, vision: 282, chaseSpeed: 148 });
  addGuard(L, 3150, 3380, { start: 3360, dir: -1, chaseSpeed: 234 });
  addWarden(L, 3450, 3730, { start: 3705, dir: -1, vision: 282, chaseSpeed: 148 });

  // 8 lost toys
  item(L, 'toy', 500, 458); item(L, 'toy', 662, 560); item(L, 'toy', 1285, 448, 'tennis_ball');
  item(L, 'toy', 2295, 560); item(L, 'toy', 2640, 440); item(L, 'toy', 3590, 440, 'frisbee');
  item(L, 'toy', 3880, 560); item(L, 'toy', 4340, 560);
  // bones: 5 items + 1 buried
  item(L, 'bone', 350, 560); item(L, 'bone', 905, 560); item(L, 'bone', 2085, 560);
  item(L, 'bone', 3110, 560); item(L, 'bone', 3535, 465);
  item(L, 'gold', 2705, 388); item(L, 'gold', 3628, 390);
  item(L, 'sausage', 4410, 556); item(L, 'heart', 5450, 560);

  addScent(L, [[200, GY], [690, GY], [760, 556], [900, GY], [1000, GY], [1080, GY], [1280, GY], [1440, GY], [1620, GY], [1740, GY], [1820, 556], [1930, GY], [2180, GY], [2300, GY], [2460, GY], [2560, GY], [2800, GY], [2960, GY], [3040, GY], [3200, GY], [3450, GY], [3500, GY], [3740, GY], [3960, GY], [4040, 556], [4160, GY], [4470, GY], [4820, GY], [5200, GY], [5480, GY], [5520, GY], [5600, GY], [5705, GY]]);

  sign(L, 210, 'Home is close. Follow the golden scent paws.', 232);
  sign(L, 930, 'One last quiet stretch — then the front gate.', 212);
  sign(L, 4060, 'Dodge his swing — then bark while his net is down!', 236);

  prop(L, 'doghouse', 78, GY, 0.6);
  prop(L, 'blanket', 180, GY, 0.5, { alpha: 0.85 });
  prop(L, 'food_bowl', 270, GY, 0.5);
  prop(L, 'leash', 335, GY, 0.4);
  prop(L, 'tree', 405, GY, 0.72);
  prop(L, 'mailbox', 905, GY, 0.52);
  prop(L, 'tree', 3290, GY, 0.72);
  prop(L, 'food_bowl', 3810, GY, 0.5);
  prop(L, 'blanket', 5465, GY, 0.46, { alpha: 0.9 });
  prop(L, 'house_home', 5730, GY, 1.0);
  prop(L, 'mailbox', 5550, GY, 0.46, { alpha: 0.9 });

  L.boss = { kind: 'boss', x: 5050, y: GY, homeX: 5050, arenaMin: 4435, arenaMax: 5400, hp: 5, maxHp: 5, state: 'waiting', timer: 0, dir: -1, active: false, invuln: 0, attackCd: 0, phase: 1, summoned: false, hitDone: false, vx: 0, defeated: false, defeatTimer: 0, speech: 0, intro: 0 };
  return finalizeLevel(L);
}

function buildLevel(index) {
  const fns = [level1, level2, level3, level4, level5];
  return fns[clamp(index, 0, 4)]();
}

/* =========================================================================
   30 story: opening, chapter cards, between-level beats (midpoint twist), ending
   Dogs only ever say "WOOF!" — feelings are shown with art, barks and thoughts.
   ========================================================================= */
const ACTOR_META = {
  apollo_sheet: { fw: 176, fh: 144, ax: 80, ay: 130 },
  apollo_damage_sheet: { fw: 176, fh: 144, ax: 80, ay: 130 },
  warden_sheet: { fw: 248, fh: 260, ax: 50, ay: 238 },
  warden_hurt_sheet: { fw: 248, fh: 260, ax: 50, ay: 238 },
  owners_sheet: { fw: 150, fh: 216, ax: 70, ay: 202 },
  owners_emotions_sheet: { fw: 150, fh: 216, ax: 70, ay: 202 },
  pound_dogs_sheet: { fw: 192, fh: 140, ax: 84, ay: 124 },
  pound_dogs_emotions_sheet: { fw: 192, fh: 140, ax: 84, ay: 124 },
  guard_hurt_sheet: { fw: 192, fh: 140, ax: 84, ay: 124 }
};
function actor(sheet, row, cols, x, y, scale, flip, fps) {
  return { sheet, row, cols, x, y, scale: scale || 1, flip: !!flip, fps: fps || 8 };
}
const THOUGHT_HOME = (x, y, w) => ({ key: 'thought_home', x, y, w: w || 150 });
const STORIES = {
  opening: {
    onDone: null, panels: [
      { bg: 'home_interior', track: 'title', title: 'A Warm Rug', text: 'This is Apollo. His collar says he belongs to Maya and Sam. His tail says he belongs on this rug.',
        actors: [actor('owners_sheet', 0, [0, 1], 420, 612, 0.86, false, 4), actor('apollo_sheet', 6, [0, 1, 2, 3], 640, 612, 1.04, false, 8), actor('owners_sheet', 2, [0, 1], 850, 612, 0.86, false, 4)],
        thoughts: [THOUGHT_HOME(648, 360, 155)], hearts: true, portraits: [{ key: 'apollo_expr_in_love', x: 1120, y: 175, size: 112 }] },
      { bg: 'home_interior', track: 'pound', title: 'A Knock at the Door', text: 'Then a knock. The City Pound warden has a net, a rulebook, and no patience for dogs without a leash.',
        actors: [actor('owners_emotions_sheet', 0, [0], 360, 612, 0.8, false, 2), actor('owners_emotions_sheet', 1, [0], 475, 612, 0.8, false, 2), actor('apollo_sheet', 4, [0, 1], 615, 612, 1.02, false, 5), actor('warden_sheet', 2, [0, 1, 2, 3], 1010, 612, 0.92, true, 10)],
        bursts: [{ text: 'WOOF!', x: 735, y: 400, rot: -0.12, size: 36 }],
        speeches: [{ x: 1000, y: 320, w: 260, lines: ['No leash? No license?', 'That dog comes with me.'], tail: 1000 }],
        portraits: [{ key: 'apollo_expr_scared', x: 130, y: 175, size: 112 }, { key: 'warden_angry', x: 1170, y: 175, size: 118 }] },
      { bg: 'pound_kennels', track: 'pound', title: 'Cell B-2', text: 'By morning, Apollo wakes in open Cell B-2. Next door: Biscuit, Old Duke and little Pepper — three friends who bark softly in the dark.',
        actors: [actor('apollo_sheet', 0, [0, 1], 445, 588, 0.9, false, 2), actor('pound_dogs_emotions_sheet', 0, [0], 705, 588, 0.9, false, 2), actor('pound_dogs_emotions_sheet', 1, [0], 955, 588, 0.9, false, 2), actor('pound_dogs_emotions_sheet', 2, [0], 1080, 588, 0.88, false, 2)],
        thoughts: [THOUGHT_HOME(430, 356, 132)], labels: [{ text: 'Biscuit', x: 705, y: 478 }, { text: 'Old Duke', x: 955, y: 478 }, { text: 'Pepper', x: 1080, y: 478 }],
        bursts: [{ text: 'woof...', x: 770, y: 420, rot: 0.06, size: 21 }, { text: 'woof', x: 1008, y: 430, rot: 0.08, size: 18 }] },
      { bg: 'pound_kennels', track: 'escape', title: 'The Latch', text: 'The latch was never locked. One push, and Cell B-2 swings open. Apollo looks back once... then follows the scent of home.',
        actors: [actor('pound_dogs_emotions_sheet', 0, [1], 172, 588, 0.88, false, 2), actor('pound_dogs_emotions_sheet', 1, [1], 765, 588, 0.88, false, 2), actor('pound_dogs_emotions_sheet', 2, [1], 1060, 588, 0.86, false, 2), actor('apollo_sheet', 1, [0, 1, 2, 3, 4, 5], 500, 588, 0.96, false, 11)],
        fx2: [{ row: 1, col: 3, x: 630, y: 300, scale: 0.62 }], bursts: [{ text: 'WOOF!', x: 625, y: 352, rot: -0.08, size: 32 }],
        thoughts: [THOUGHT_HOME(450, 340, 120)] },
      { chapter: 'chapter_card_1', track: 'escape', title: 'Chapter 1 · The Pound', text: 'Every journey home begins with one open gate. Find the kennel key, slip past the night guards, and escape Block B.' }
    ]
  },
  beat1: {
    panels: [
      { bg: 'pound_kennels', track: 'pound', title: 'A Promise in the Dark', text: 'Behind him, Biscuit, Old Duke and Pepper press to their bars. They bark softly — woof, woof — and Apollo understands.',
        actors: [actor('pound_dogs_emotions_sheet', 0, [1], 172, 588, 0.88, false, 2), actor('pound_dogs_emotions_sheet', 1, [1], 765, 588, 0.88, false, 2), actor('pound_dogs_emotions_sheet', 2, [1], 1060, 588, 0.86, false, 2), actor('apollo_sheet', 3, [0, 1, 2], 545, 588, 0.98, true, 6)],
        bursts: [{ text: 'WOOF!', x: 560, y: 348, rot: -0.1, size: 34 }, { text: 'woof', x: 800, y: 430, rot: 0.05, size: 18 }],
        thoughts: [THOUGHT_HOME(500, 332, 128)] },
      { bg: 'pound_kennels', track: 'escape', title: 'A Promise', text: 'Apollo barks once — a promise to remember them. Then he slips toward the yard, nose low, heart full of home.',
        actors: [actor('pound_dogs_emotions_sheet', 0, [2], 172, 588, 0.88, false, 2), actor('pound_dogs_emotions_sheet', 1, [2], 765, 588, 0.88, false, 2), actor('pound_dogs_emotions_sheet', 2, [2], 1060, 588, 0.86, false, 2), actor('apollo_sheet', 1, [0, 1, 2, 3, 4, 5], 560, 588, 0.98, false, 11)],
        thoughts: [THOUGHT_HOME(640, 345, 122)], bursts: [{ text: 'WOOF!', x: 660, y: 344, rot: 0.08, size: 30 }] },
      { chapter: 'chapter_card_2', track: 'escape', title: 'Chapter 2 · The Great Escape', text: 'The yard is quiet at dawn. If Apollo can reach the fence line, the road is his.' }
    ]
  },
  beat2: {
    panels: [
      { bg: 'pound_yard_sunset', track: 'escape', title: 'The Warden Wakes', text: 'Warden Grimsby finds the empty kennel and the trampled trail across the yard. His face turns the color of a bad storm.',
        props: [{ img: 'animal_control_van', x: 1000, y: 616, scale: 0.9 }],
        actors: [actor('warden_sheet', 2, [0, 1, 2, 3], 650, 590, 1.06, true, 10), actor('guard_hurt_sheet', 0, [0, 1], 350, 590, 1.0, false, 3)],
        speeches: [{ x: 770, y: 262, w: 250, lines: ['An escapee?', 'In MY pound?'], tail: 690 }],
        fx2: [{ row: 0, col: 2, x: 790, y: 420, scale: 0.65 }] },
      { bg: 'city_rainy', track: 'city', title: 'Rain and Streetlights', text: 'Apollo follows the scent into the rain. Streetlamps flicker on. Every paw print points the same way — home.',
        actors: [actor('apollo_sheet', 1, [0, 1, 2, 3, 4, 5], 520, 588, 1.0, false, 11)],
        thoughts: [THOUGHT_HOME(600, 342, 132)], fx2: [{ row: 0, col: 3, x: 160, y: 300, scale: 0.7 }] },
      { chapter: 'chapter_card_3', track: 'city', title: 'Chapter 3 · City Streets', text: 'The city is loud, wet and full of wheels. Somewhere beyond the traffic, home is waiting.' }
    ]
  },
  beat3: {
    midpoint: true, panels: [
      { bg: 'city_rainy', track: 'city', title: 'The Flyer', text: 'In the city, a sheet of paper tumbles under Apollo\'s paw: LOST DOG — APOLLO. His owners have been searching every night.',
        actors: [actor('apollo_sheet', 0, [0, 1, 2, 3], 330, 588, 1.0, false, 4)],
        flyer: { x: 750, y: 462, rot: -0.05 }, thoughts: [THOUGHT_HOME(400, 342, 132)] },
      { bg: 'city_rainy', track: 'pound', title: 'The Twist', text: 'Then the warden\'s boots stop beside it. He has seen the flyer too — and he crumples it in his fist. They aren\'t waiting at home. They\'re out looking for him.',
        actors: [actor('apollo_sheet', 0, [0, 1, 2, 3], 310, 588, 0.98, false, 4), actor('warden_sheet', 0, [0, 1], 810, 588, 1.02, true, 2)],
        speeches: [{ x: 810, y: 280, w: 310, lines: ['Strays stay in the pound.', 'That\'s the rule.'], tail: 810 }],
        crumple: { x: 930, y: 532 } },
      { bg: 'city_rainy', track: 'escape', title: 'No More Running', text: 'For the first time, Apollo does not tuck his tail. WOOF! He is not running from the pound now. He is running toward his family.',
        actors: [actor('apollo_sheet', 3, [0, 1, 2], 560, 588, 1.16, false, 6)],
        bursts: [{ text: 'WOOF!', x: 780, y: 350, rot: -0.12, size: 48 }], fx2: [{ row: 2, col: 0, x: 1000, y: 420, scale: 1.05 }] },
      { chapter: 'chapter_card_4', track: 'park', title: 'Chapter 4 · Park & River', text: 'Beyond the city, the air turns green. A river, a park, and a whole lot of water stand between Apollo and home.' }
    ]
  },
  beat4: {
    panels: [
      { bg: 'neighborhood_dawn', track: 'homecoming', title: 'Almost Home', text: 'The river bends into the old neighborhood. Maya and Sam\'s house is just beyond the next street — and Apollo can already smell the rug.',
        actors: [actor('apollo_sheet', 6, [0, 1, 2, 3], 610, 588, 1.0, false, 8)],
        thoughts: [THOUGHT_HOME(700, 340, 138)] },
      { bg: 'neighborhood_golden', track: 'boss', title: 'The Warden\'s Last Stand', text: 'But someone is waiting at the corner — net in hand, jaw set. Warden Grimsby has followed the scent too. This is the final gate.',
        actors: [actor('apollo_sheet', 4, [0], 460, 588, 0.98, false, 2), actor('warden_sheet', 3, [0], 865, 588, 1.08, true, 2)],
        speeches: [{ x: 845, y: 270, w: 300, lines: ['One more step, Apollo,', 'and I\'ll—'], tail: 865 }],
        fx2: [{ row: 0, col: 2, x: 950, y: 400, scale: 0.65 }] },
      { chapter: 'chapter_card_5', track: 'homecoming', title: 'Chapter 5 · The Way Home', text: 'One last street, one last warden, and the front door on the other side. Golden light, white fences, and the smell of home.' }
    ]
  },
  ending: {
    panels: [
      { bg: 'neighborhood_golden', track: 'homecoming', title: 'The Gate Swings Open', text: 'The net falls. The way is clear. Golden light spills across the little houses at the end of the lane.',
        actors: [actor('warden_hurt_sheet', 1, [0], 260, 588, 0.92, false, 1), actor('apollo_sheet', 6, [0, 1, 2, 3], 610, 588, 0.9, false, 8)],
        confetti: true, hearts: true, thoughts: [THOUGHT_HOME(700, 344, 125)] },
      { bg: 'neighborhood_golden', track: 'homecoming', title: 'Maya and Sam', text: 'Maya and Sam freeze on the path. Then their faces break into the biggest smiles Apollo has ever seen.',
        actors: [actor('owners_emotions_sheet', 0, [2], 470, 588, 0.86, false, 2), actor('apollo_sheet', 6, [0, 1, 2, 3], 640, 588, 0.88, true, 8), actor('owners_emotions_sheet', 1, [2], 815, 588, 0.86, false, 2)],
        hearts: true, bursts: [{ text: 'WOOF! WOOF!', x: 640, y: 330, rot: -0.05, size: 36 }] },
      { bg: 'neighborhood_golden', track: 'title', title: 'Reunion', text: 'Apollo leaps into their arms. "WOOF! WOOF!" — which, in dog, means everything. "We looked everywhere for you," Sam laughs, tears on his glasses.',
        actors: [actor('owners_sheet', 1, [0, 1], 500, 588, 0.88, false, 3), actor('owners_sheet', 3, [0, 1], 790, 588, 0.88, true, 3), actor('apollo_sheet', 6, [0, 1, 2, 3], 645, 588, 0.92, false, 8)],
        leap: true, confetti: true, hearts: true, fx2: [{ row: 2, col: 2, x: 640, y: 312, scale: 1.1 }],
        bursts: [{ text: 'WOOF! WOOF!', x: 450, y: 360, rot: -0.08, size: 30 }] },
      { bg: 'home_interior', night: true, track: 'title', title: 'Home at Last', text: 'That night, Apollo curls up on his favorite rug, warm and safe between the people he loves. The scent trail ends here. Home.',
        actors: [actor('owners_emotions_sheet', 0, [2], 470, 596, 0.82, false, 2), actor('apollo_sheet', 4, [0, 1], 640, 598, 0.98, false, 2), actor('owners_emotions_sheet', 1, [2], 810, 596, 0.82, false, 2)],
        hearts: true, fx2: [{ row: 2, col: 2, x: 810, y: 372, scale: 0.85 }] }
    ]
  }
};
const STORY_CHAPTERS = { 1: 'Chapter 1 · The Pound', 2: 'Chapter 2 · The Great Escape', 3: 'Chapter 3 · City Streets', 4: 'Chapter 4 · Park & River', 5: 'Chapter 5 · The Way Home', 6: 'Final Chapter · Face the Warden' };

function startStory(key, onDone) {
  const def = STORIES[key];
  if (!def) { if (onDone) onDone(); return; }
  S.story = { key, def, i: 0, t: 0, onDone: onDone || null, finishing: false };
  S.state = 'story';
  S.story.t = 0;
  showStoryPanel();
  syncUI();
}
function showStoryPanel() {
  const st = S.story; if (!st) return;
  const p = st.def.panels[st.i];
  st.t = 0;
  $('storyKicker').textContent = p.chapter ? 'CHAPTER CARD' : ('STORY  ·  ' + (st.i + 1) + ' / ' + st.def.panels.length);
  $('storyTitle').textContent = p.title || '';
  $('storyText').textContent = p.text || '';
  if (typeof showStoryPanelTyped === 'function') showStoryPanelTyped();
  $('storyDots').innerHTML = st.def.panels.map((_, k) => `<i class="${k === st.i ? 'on' : ''}"></i>`).join('');
  $('storyNext').textContent = (st.i === st.def.panels.length - 1) ? 'CONTINUE →' : 'NEXT →';
  $('storyUI').classList.add('active');
  AUDIO.setTrack(p.track || 'title');
  AUDIO.sfx('click');
}
function storyNext() {
  const st = S.story; if (!st || st.finishing) return;
  if (typeof storyTyping !== 'undefined' && storyTyping) { finishStoryTyping(); return; }
  if (st.i < st.def.panels.length - 1) { st.i++; showStoryPanel(); }
  else storyFinish();
}
function storySkip() { const st = S.story; if (!st || st.finishing) return; if (typeof storyTypeTimer !== 'undefined' && storyTypeTimer) { clearInterval(storyTypeTimer); storyTypeTimer = null; storyTyping = false; } storyFinish(); }
function storyFinish() {
  const st = S.story; if (!st || st.finishing) return;
  st.finishing = true;
  $('storyUI').classList.remove('active');
  const cb = st.onDone; S.story = null;
  if (cb) cb(); else goTitle();
}

/* ---------- story scene renderer (1280x720 coordinates) ---------- */
function drawStoryScene() {
  const ctx = $('game').getContext('2d'), st = S.story; if (!st) return;
  const p = st.def.panels[st.i], t = st.t;
  ctx.clearRect(0, 0, W, H);
  if (p.chapter) {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#12202f'); g.addColorStop(1, '#070d15');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // faint paw pattern
    for (let i = 0; i < 18; i++) {
      const x = (i * 173 + 60) % W, y = (i * 97 + 40) % H;
      ctx.save(); ctx.globalAlpha = 0.06; ctx.translate(x + Math.sin(t + i) * 8, y + Math.cos(t * 0.7 + i) * 6); ctx.rotate(-0.3 + (i % 3) * 0.3); ctx.drawImage(IMG.paw_print, -24, -24, 48, 48); ctx.restore();
    }
    const card = IMG[p.chapter];
    if (card) {
      const pulse = 1 + Math.sin(t * 2.2) * 0.006;
      ctx.save(); ctx.translate(W / 2, 305); ctx.scale(pulse, pulse);
      ctx.shadowColor = 'rgba(255,209,102,.5)'; ctx.shadowBlur = 38;
      ctx.drawImage(card, -400, -160, 800, 320);
      ctx.restore();
    }
    for (let i = 0; i < 7; i++) drawFx2(ctx, 1, 3, 140 + i * 170 + Math.sin(t * 1.3 + i) * 14, 90 + Math.cos(t + i * 2.1) * 16, 0.55 + 0.12 * Math.sin(t * 3 + i), false, 0.55 + 0.25 * Math.sin(t * 2 + i));
    return;
  }
  drawImg(ctx, p.bg || 'home_interior', 0, 0, W, H);
  if (p.night) { ctx.fillStyle = 'rgba(12,22,52,.48)'; ctx.fillRect(0, 0, W, H); }
  // mood wash behind actors for readability
  const vg = ctx.createLinearGradient(0, 0, 0, H);
  vg.addColorStop(0, 'rgba(7,14,24,.22)'); vg.addColorStop(0.45, 'rgba(7,14,24,0)'); vg.addColorStop(1, 'rgba(7,14,24,.36)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (p.props) p.props.forEach(pr => drawProp(ctx, pr.img, pr.x, pr.y - 26, pr.scale, { flip: pr.flip, alpha: pr.alpha }));
  // flyer / crumple paper
  if (p.flyer) drawFlyer(ctx, p.flyer.x, p.flyer.y + Math.sin(t * 2) * 5, p.flyer.rot, 1);
  // actors
  (p.actors || []).forEach((a, idx) => {
    const m = ACTOR_META[a.sheet] || ACTOR_META.apollo_sheet;
    const cols = a.cols || [a.col || 0];
    const col = cols[Math.floor(t * a.fps + idx * 0.6) % cols.length];
    const hop = (p.leap && idx === 2) ? -Math.abs(Math.sin(t * 3.2)) * 46 : 0;
    drawSheet(ctx, a.sheet, m.fw, m.fh, a.row || 0, col, m.ax, m.ay, a.x, a.y + hop, a.scale, a.flip, 1);
  });
  if (p.crumple) {
    ctx.save(); ctx.translate(p.crumple.x, p.crumple.y); ctx.rotate(0.3); ctx.fillStyle = '#f3ead8'; ctx.strokeStyle = '#22303c'; ctx.lineWidth = 3;
    ctx.beginPath(); for (let i = 0; i < 9; i++) { const ang = i / 9 * TAU, r = 17 + (i % 2) * 7; ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r * 0.85); } ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  // thoughts (home bubble)
  (p.thoughts || []).forEach((th, k) => {
    const w = th.w || 150, h = w * 0.75, bob = Math.sin(t * 2.4 + k) * 5;
    ctx.save(); ctx.globalAlpha = 0.97; ctx.drawImage(IMG[th.key], th.x - w / 2, th.y - h / 2 + bob, w, h); ctx.restore();
  });
  // labels under/over dogs
  (p.labels || []).forEach(l => {
    ctx.save(); ctx.font = '800 17px "Trebuchet MS", Verdana, sans-serif'; ctx.textAlign = 'center';
    const tw = ctx.measureText(l.text).width + 18; rr(ctx, l.x - tw / 2, l.y - 20, tw, 26, 9); ctx.fillStyle = 'rgba(13,25,38,.8)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,225,160,.65)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#ffe9b8'; ctx.fillText(l.text, l.x, l.y - 2); ctx.restore();
  });
  // fx2 overlays (sparkles, hearts, etc.)
  (p.fx2 || []).forEach((f, k) => drawFx2(ctx, f.row, f.col, f.x, f.y + Math.sin(t * 2 + k) * 6, (f.scale || 0.7) * (1 + Math.sin(t * 3 + k) * 0.05), false, 1));
  // speech bubbles (humans)
  (p.speeches || []).forEach(sp => drawSpeech(ctx, sp.x, sp.y + Math.sin(t * 2) * 3, sp.w, sp.lines, sp.tail || 240));
  // barks
  (p.bursts || []).forEach((b, k) => drawBurst(ctx, b.text, b.x, b.y + Math.sin(t * 5 + k) * 3, b.rot || 0, b.size || 34));
  // hearts & confetti particles
  if (p.hearts) drawStoryHearts(ctx, t);
  if (p.confetti) drawStoryConfetti(ctx, t);
  // Expression busts are intentionally not drawn over the scenes: the actors
  // already show each expression, so no sticker-like portraits float in mid-air.
  // top and bottom vignette
  const tv = ctx.createLinearGradient(0, 0, 0, 130); tv.addColorStop(0, 'rgba(6,12,20,.42)'); tv.addColorStop(1, 'rgba(6,12,20,0)'); ctx.fillStyle = tv; ctx.fillRect(0, 0, W, 130);
}
function drawSpeech(ctx, x, y, w, lines, tailX) {
  ctx.save();
  if (tailX === undefined || tailX === null) tailX = x;
  tailX = clamp(tailX, x - w / 2 + 22, x + w / 2 - 22);
  ctx.font = '700 21px "Trebuchet MS", Verdana, sans-serif';
  const lh = 27, h = lines.length * lh + 26;
  rr(ctx, x - w / 2, y - h / 2, w, h, 16); ctx.fillStyle = 'rgba(255,250,238,.96)'; ctx.fill(); ctx.strokeStyle = '#22303c'; ctx.lineWidth = 4; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(tailX - 12, y + h / 2 - 2); ctx.lineTo(tailX + 8, y + h / 2 + 26); ctx.lineTo(tailX + 16, y + h / 2 - 2); ctx.closePath(); ctx.fillStyle = 'rgba(255,250,238,.96)'; ctx.fill(); ctx.strokeStyle = '#22303c'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#22303c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((ln, i) => ctx.fillText(ln, x, y - h / 2 + 23 + i * lh));
  ctx.restore();
}
function drawBurst(ctx, text, x, y, rot, size) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0);
  ctx.font = `900 ${size}px "Trebuchet MS", Verdana, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  // comic starburst
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    const n = 18, rx = tw / 2 + 28 + i * 8, ry = size * 0.9 + 16 + i * 5;
    for (let k = 0; k < n; k++) { const ang = k / n * TAU, r = 1 + (k % 2 ? 0.16 : -0.04); ctx.lineTo(Math.cos(ang) * rx * r, Math.sin(ang) * ry * r); }
    ctx.closePath(); ctx.fillStyle = i === 0 ? '#ffd166' : 'rgba(255,248,236,.78)'; ctx.fill();
    if (i === 0) { ctx.strokeStyle = '#22303c'; ctx.lineWidth = 4; ctx.stroke(); }
  }
  ctx.lineJoin = 'round'; ctx.strokeStyle = '#22303c'; ctx.lineWidth = 8; ctx.strokeText(text, 0, 2);
  ctx.fillStyle = '#e63946'; ctx.fillText(text, 0, 2);
  ctx.restore();
}
function drawFlyer(ctx, x, y, rot, scale) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.scale((scale || 1) * 0.82, (scale || 1) * 0.82);
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5;
  rr(ctx, -100, -118, 200, 236, 8); ctx.fillStyle = '#fff8e7'; ctx.fill(); ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#22303c'; ctx.lineWidth = 4; ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#c1121f'; ctx.font = '900 25px "Trebuchet MS", Verdana, sans-serif'; ctx.fillText('LOST DOG', 0, -88);
  ctx.fillStyle = '#22303c'; ctx.font = '900 18px "Trebuchet MS", Verdana, sans-serif'; ctx.fillText('APOLLO', 0, -64);
  const im = IMG.apollo_sheet; if (im) {
    ctx.save(); rr(ctx, -47, -56, 94, 78, 8); ctx.clip(); ctx.fillStyle = '#ffe9b8'; ctx.fillRect(-47, -56, 94, 78);
    ctx.drawImage(im, 0, 0, 176, 144, -40, -52, 86, 70); ctx.restore();
    ctx.strokeStyle = '#22303c'; ctx.lineWidth = 2.5; rr(ctx, -47, -56, 94, 78, 8); ctx.stroke();
  }
  ctx.font = '700 12px "Trebuchet MS", Verdana, sans-serif'; ctx.fillStyle = '#4b5b69'; ctx.fillText('black · tan · red collar', 0, 40);
  ctx.fillStyle = '#c1121f'; ctx.font = '800 12.5px "Trebuchet MS", Verdana, sans-serif'; ctx.fillText('PLEASE CALL MAYA & SAM', 0, 61);
  ctx.fillStyle = '#22303c'; ctx.font = '900 17px "Trebuchet MS", Verdana, sans-serif'; ctx.fillText('REWARD', 0, 88);
  ctx.fillStyle = '#4b5b69'; ctx.font = '700 11px "Trebuchet MS", Verdana, sans-serif'; ctx.fillText('555 · 0142', 0, 104);
  ctx.restore();
}
function drawStoryHearts(ctx, t) {
  for (let i = 0; i < 7; i++) {
    const x = 190 + i * 150 + Math.sin(t * 0.7 + i * 2) * 26, y = 190 + ((t * 28 + i * 60) % 180) - 50, a = 0.45 + 0.4 * Math.sin(t * 2 + i);
    if (a > 0.1) drawFx(ctx, 2, Math.min(2, Math.floor(t * 5 + i) % 3), x, y, 0.48 + 0.08 * (i % 2), false, a);
  }
}
function drawStoryConfetti(ctx, t) {
  for (let i = 0; i < 32; i++) {
    const x = 35 + ((i * 211) % 1210) + Math.sin(t * 0.8 + i) * 24;
    const y = 60 + ((i * 137 + Math.floor(t * 46)) % 500) + Math.sin(t * 1.3 + i * 2) * 16;
    const a = 0.45 + 0.4 * Math.abs(Math.sin(t * 1.7 + i));
    drawFx(ctx, 3, (Math.floor(t * 8 + i * 1.37) % 4), x, y, 0.55 + 0.24 * ((i % 5) / 4), false, a);
  }
}

/* =========================================================================
   40 game logic: player physics, damage tiers, interactions, enemies, boss
   ========================================================================= */
const PHYS = { run: 335, crouch: 155, accel: 3200, airAccel: 2200, grav: 2200, jump: 800, maxFall: 1250, coyote: 0.11, buffer: 0.14, hw: 22, h: 58, ch: 32 };

/* ---------- damage tiers: health% -> portrait + world sprite row + bar color ---------- */
function healthTier(health, maxHealth) {
  const pct = maxHealth > 0 ? clamp(health / maxHealth * 100, 0, 100) : 0;
  let tier, portrait, spriteRow, name;
  if (pct > 75) { tier = 0; portrait = 'apollo_damage_100'; spriteRow = -1; name = 'clean'; }
  else if (pct > 50) { tier = 1; portrait = 'apollo_damage_75'; spriteRow = 0; name = 'scuffed'; }
  else if (pct > 25) { tier = 2; portrait = 'apollo_damage_50'; spriteRow = 1; name = 'hurt'; }
  else if (pct > 10) { tier = 3; portrait = 'apollo_damage_25'; spriteRow = 2; name = 'badly hurt'; }
  else if (pct > 0) { tier = 4; portrait = 'apollo_damage_critical'; spriteRow = 2; name = 'critical'; }
  else { tier = 5; portrait = 'apollo_damage_ko'; spriteRow = 2; name = 'ko'; }
  const color = pct > 75 ? 'green' : (pct > 25 ? 'yellow' : 'red');
  return { pct, tier, portrait, spriteRow, name, color, seg: pct > 75 ? 'health_segment_green' : (pct > 25 ? 'health_segment_yellow' : 'health_segment_red') };
}
function playerHeight(p) { return p.crouching ? PHYS.ch : PHYS.h; }
function playerBox(p) { const h = playerHeight(p); return { x1: p.x - PHYS.hw, x2: p.x + PHYS.hw, y1: p.y - h, y2: p.y }; }
function boxesOverlap(a, b) { return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1; }

/* ---------- game flow ---------- */
function startLevel(index) {
  index = clamp(index | 0, 0, 4);
  S.idx = index; S.resumeIdx = index;
  S.L = buildLevel(index);
  S.levelStats = { toys: 0, bones: 0, gold: 0, score: 0, time: 0, digs: 0, stuns: 0, checkpoints: 0 };
  S.p = {
    x: S.L.spawnX, y: S.L.spawnY, vx: 0, vy: 0, facing: 1, onGround: true, wasGround: true, crouching: false,
    health: 100, maxHealth: 100, boneCharge: 0, invuln: 0, hitFlash: 0, hurtAnim: 0, barkAnim: 0, barkCooldown: 0,
    coyoteTimer: 0, jumpBuffer: 0, actionLock: false, actionKind: null, actionTarget: null, digsDone: 0,
    hasKey: false, animT: 0, dead: false, god: false, landDustT: 0, stepT: 0, lastVy: 0, actionCancel: 0
  };
  S.effects = []; S.popups = []; S.waves = []; S.toasts = []; S.banners = [];
  S.cpIndex = -1; S.lastResult = null; S.dynBlockPrompt = null; S.bossHintAt = -99;
  S.cam.x = clamp(S.p.x - 390, 0, Math.max(0, S.L.width - W)); S.cam.shake = 0;
  S.introTimer = S.L.introTimer; S.fade = 0;
  AUDIO.setDuck(false); AUDIO.setTrack(S.L.music);
  S.state = 'playing';
  syncUI();
}
function getObjective() {
  const L = S.L, p = S.p;
  if (!L || !p) return '';
  if (L.id === 1) {
    if (!p.hasKey) return 'Find the kennel key';
    const gate = L.blocks.find(b => b.kind === 'gate_key');
    if (gate && !gate.opened) return 'Unlock the exit gate';
    return 'Escape the pound!';
  }
  if (L.id === 5) {
    if (L.boss.defeated) return 'The gate is open — run home!';
    if (L.boss.active) return 'Dodge his swing — bark while his net is down!';
    return 'Almost home — follow the scent!';
  }
  return L.defaultObjective;
}
function resetEnemies() {
  const L = S.L; if (!L) return;
  L.wardens.forEach(w => { w.x = w.homeX; w.dir = w.homeDir; w.state = 'patrol'; w.stun = 0; w.timer = 0; w.attackCd = 0; w.loseTimer = 0; w.flash = 0; });
  L.guards = L.guards.filter(g => !g.summoned);
  L.guards.forEach(g => { g.x = g.homeX; g.dir = g.homeDir; g.state = 'patrol'; g.stun = 0; g.timer = 0; g.attackCd = 0; g.loseTimer = 0; g.flash = 0; g.defeated = false; g.fled = false; });
  S.waves = [];
}
function resetBoss(L) {
  const b = L.boss; if (!b) return;
  b.x = b.homeX; b.hp = b.maxHp; b.state = 'waiting'; b.timer = 0; b.dir = -1; b.active = false; b.invuln = 0; b.attackCd = 0;
  b.phase = 1; b.summoned = false; b.hitDone = false; b.vx = 0; b.defeated = false; b.defeatTimer = 0; b.speech = 0;
  if (L.bossGate) L.bossGate.opened = false;
  L.objective = L.defaultObjective;
}
function respawnAtCheckpoint(inv, fromFall) {
  const L = S.L, p = S.p;
  const cp = S.cpIndex >= 0 ? L.checkpoints[S.cpIndex] : { x: L.spawnX, y: L.spawnY };
  p.x = clamp(cp.x + 28, 30, L.width - 30); p.y = cp.y; p.vx = 0; p.vy = 0; p.onGround = true; p.crouching = false; p.actionLock = false; p.actionTarget = null; p.actionKind = null;
  p.barkAnim = 0; p.hurtAnim = 0; p.invuln = inv || 1.5; p.jumpBuffer = 0; p.dead = false; p.digsDone = 0;
  p.y = cp.y;
  resetEnemies();
  if (L.boss && !L.boss.defeated) {
    resetBoss(L); AUDIO.setTrack(L.music);
    if (L.boss.active === false) AUDIO.setDuck(false);
  }
  S.waves = [];
  S.cam.x = clamp(p.x - 390, 0, Math.max(0, L.width - W));
  if (fromFall) addToast('Shake it off, Apollo — back on the scent trail!', 1.8, '#ffe9b8');
}
function triggerGameOver() {
  const L = S.L, p = S.p;
  p.dead = true; S.state = 'gameover';
  AUDIO.sfx('gameover'); AUDIO.setDuck(true);
  fillGameOverUI();
  syncUI();
}
function completeLevel() {
  const L = S.L, p = S.p, st = S.levelStats;
  if (S.state !== 'playing') return;
  S.state = 'complete';
  const totalCol = L.totals.toys + L.totals.bones + L.totals.gold;
  const gotCol = st.toys + st.bones + st.gold;
  const stars = gotCol >= totalCol ? 3 : (gotCol >= Math.ceil(totalCol / 2) ? 2 : 1);
  const timeBonus = Math.max(0, Math.round((150 - st.time) * 2));
  const healthBonus = Math.round(p.health / 100 * 300);
  const score = st.score + timeBonus + healthBonus;
  S.lastResult = { level: L.id, idx: S.idx, name: L.name, toys: st.toys, toysTotal: L.totals.toys, bones: st.bones, bonesTotal: L.totals.bones, gold: st.gold, goldTotal: L.totals.gold, time: st.time, baseScore: st.score, timeBonus, healthBonus, score, stars, health: p.health };
  const key = String(L.id), prev = S.save.best[key];
  if (!prev) {
    S.save.best[key] = { score, time: st.time, toys: st.toys, bones: st.bones, gold: st.gold, stars, toysTotal: L.totals.toys, bonesTotal: L.totals.bones, goldTotal: L.totals.gold, date: Date.now() };
  } else {
    // Keep the best result per category so a higher-score replay can never lower
    // the ending totals for toys, bones, golden paws, stars or best time.
    S.save.best[key] = {
      score: Math.max(prev.score || 0, score),
      time: Math.min(prev.time !== undefined ? prev.time : st.time, st.time),
      toys: Math.max(prev.toys || 0, st.toys),
      bones: Math.max(prev.bones || 0, st.bones),
      gold: Math.max(prev.gold || 0, st.gold),
      stars: Math.max(prev.stars || 0, stars),
      toysTotal: L.totals.toys, bonesTotal: L.totals.bones, goldTotal: L.totals.gold,
      date: Date.now()
    };
  }
  S.save.completed[key] = true;
  S.save.unlocked = Math.max(S.save.unlocked || 1, Math.min(5, L.id + 1));
  writeSave();
  AUDIO.sfx('victory'); AUDIO.setTrack('title'); AUDIO.setDuck(false);
  fillCompleteUI();
  syncUI();
}
function retryCheckpoint() {
  if (!S.L) return;
  S.p.health = 100; S.p.dead = false; S.p.hurtAnim = 0; S.p.hitFlash = 0;
  S.state = 'playing'; AUDIO.setDuck(false);
  respawnAtCheckpoint(2.0);
  AUDIO.setTrack(S.L.boss && !S.L.boss.defeated ? S.L.music : S.L.music);
  syncUI();
}

/* ---------- input gathering ---------- */
function clearTouchState() {
  for (const k in S.touch) S.touch[k] = false;
  document.querySelectorAll('#touchControls .tbtn.active').forEach(b => b.classList.remove('active'));
}
function gatherInput() {
  const k = S.keys, t = S.touch, q = S.qaInput || {};
  const left = k.has('KeyA') || k.has('ArrowLeft') || t.left || !!q.left;
  const right = k.has('KeyD') || k.has('ArrowRight') || t.right || !!q.right;
  const down = k.has('KeyS') || k.has('ArrowDown') || t.down || !!q.down;
  const jump = k.has('Space') || k.has('KeyW') || k.has('ArrowUp') || t.jump || !!q.jump;
  const bark = k.has('KeyF') || k.has('KeyJ') || t.bark || !!q.bark;
  const action = k.has('KeyE') || k.has('KeyK') || t.action || !!q.action;
  return { left, right, down, jump, bark, action };
}

/* ---------- collision helpers ---------- */
function activeRects(L) {
  const out = [];
  for (const r of L.platforms) if (r.type === 'solid') out.push(r);
  for (const b of L.blocks) if (!b.opened && b.kind !== 'dig') out.push(b);
  return out;
}
function standingBlocked(p) {
  const L = S.L, h = PHYS.h, hw = PHYS.hw;
  const box = { x1: p.x - hw + 1, x2: p.x + hw - 1, y1: p.y - h, y2: p.y - 1 };
  for (const r of activeRects(L)) {
    const rb = { x1: r.x, x2: r.x + r.w, y1: r.y, y2: r.y + r.h };
    if (boxesOverlap(box, rb)) return true;
  }
  return false;
}
function collideMove(p, dt, L, input) {
  const hw = PHYS.hw, h = playerHeight(p);
  const solids = activeRects(L);
  // --- horizontal ---
  p.x += p.vx * dt;
  for (const r of solids) {
    if (p.y - h < r.y + r.h - 0.5 && p.y > r.y + 1 && p.x + hw > r.x && p.x - hw < r.x + r.w) {
      if (p.vx > 0) p.x = r.x - hw; else if (p.vx < 0) p.x = r.x + r.w + hw;
      else { const mid = r.x + r.w / 2; p.x = p.x < mid ? r.x - hw : r.x + r.w + hw; }
      p.vx = 0;
    }
  }
  p.x = clamp(p.x, hw + 4, L.width - hw - 4);
  // --- vertical ---
  const prevY = p.y, prevBottom = p.y;
  p.vy = Math.min(p.vy + PHYS.grav * dt, PHYS.maxFall);
  p.y += p.vy * dt;
  const wasGround = p.onGround;
  let landedAt = Infinity, hitHead = false;
  if (p.vy >= 0) {
    const test = L.platforms.slice();
    for (const b of L.blocks) if (!b.opened && b.kind !== 'dig') test.push(b);
    for (const r of test) {
      const overlapX = p.x + hw - 4 > r.x && p.x - hw + 4 < r.x + r.w;
      if (!overlapX) continue;
      if (prevBottom <= r.y + 5 && p.y >= r.y && r.y < landedAt) landedAt = r.y;
    }
    if (landedAt < Infinity) { p.y = landedAt; p.lastVy = p.vy; p.vy = 0; p.onGround = true; }
    else p.onGround = false;
  } else {
    p.onGround = false;
    // head bonk on solid / low gate undersides
    for (const r of solids) {
      if (p.x + hw - 2 > r.x && p.x - hw + 2 < r.x + r.w) {
        const newTop = p.y - h, prevTop = prevY - h;
        if (prevTop >= r.y + r.h - 3 && newTop < r.y + r.h && p.y > r.y + 8) { p.y = r.y + r.h + h; p.vy = 0; hitHead = true; break; }
      }
    }
  }
  // --- vertical world bounds (rooms with ceiling blocks only) ---
  if (wasGround && !p.onGround && p.vy >= 0) p.coyoteTimer = PHYS.coyote;
  else if (p.onGround) p.coyoteTimer = PHYS.coyote;
  return { landedAt, hitHead, wasGround };
}

/* ---------- action blocks (dig / squeeze / key gate) ---------- */
function nearestBlock(p, L, kinds, maxDist) {
  let best = null, bd = maxDist;
  for (const b of L.blocks) {
    if (b.opened || kinds.indexOf(b.kind) < 0) continue;
    const centerX = b.x + b.w / 2;
    if (Math.abs(p.x - centerX) < bd && p.onGround && Math.abs(p.y - GY) < 8) { bd = Math.abs(p.x - centerX); best = b; }
  }
  return best;
}
function updateActions(p, L, inp, dt) {
  // key gate opens automatically when Apollo has the key
  const keyGate = L.blocks.find(b => b.kind === 'gate_key');
  if (keyGate && !keyGate.opened && p.hasKey && p.onGround && Math.abs(p.x - keyGate.cx) < 104) {
    keyGate.opened = true; keyGate.progress = 1; S.levelStats.score += 150;
    addPopup('Gate unlocked! +150', keyGate.cx, GY - 140, '#ffe9b8', 24, 1.3);
    AUDIO.sfx('gate'); spawnDust(keyGate.cx, GY, 0.8); spawnFx2(1, 3, keyGate.cx, GY - 90, 0.8, 0.6);
  }
  // Same reach as the on-screen prompt (drawPrompts shows it within 135px),
  // so holding E works anywhere "[E] Hold to dig/squeeze" is visible.
  const target = nearestBlock(p, L, ['dig', 'squeeze'], 135);
  p.actionTarget = target;
  if (target && inp.action && !p.dead && !p.actionCancel) {
    if (!p.actionLock) { p.actionLock = true; p.actionTarget = target; p.vx = 0; p.actionStartDir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0); }
    p.actionKind = target.kind;
    target.progress = clamp(target.progress + dt / (target.kind === 'dig' ? 0.92 : 0.68), 0, 1);
    if (target.kind === 'dig') {
      if (Math.random() < dt * 16) spawnDust(target.cx + rnd(-28, 28), GY - 10, 0.45);
      if (Math.floor(S.time * 8) % 2 === 0) AUDIO.sfx('step');
    } else if (Math.random() < dt * 5) AUDIO.sfx('click');
    if (target.progress >= 1) {
      target.opened = true; p.actionLock = false; p.actionKind = null; p.actionTarget = null;
      spawnDust(target.cx, GY, 1.0); spawnFx2(2, 1, target.cx, GY - 40, 0.85, 0.7);
      if (target.kind === 'dig') {
        target.yielded = true; S.levelStats.digs++;
        addPopup('Dug it! +100', target.cx, GY - 100, '#ffe9b8', 24, 1.3); S.levelStats.score += 100;
        gainBone('dig');
        AUDIO.sfx('dig');
      } else {
        S.levelStats.score += 75; addPopup('Squeezed through! +75', target.cx, GY - 120, '#ffe9b8', 24, 1.3);
        AUDIO.sfx('squeeze');
      }
      target.progress = 1;
    }
  } else if (p.actionLock) {
    p.actionLock = false; p.actionKind = null;
    if (target) target.progress = Math.max(0, target.progress - dt * 2.5);
  } else if (target) {
    target.progress = Math.max(0, target.progress - dt * 2.5);
  }
  // key gate hint
  if (keyGate && !keyGate.opened && !p.hasKey && p.onGround && Math.abs(p.x - keyGate.cx) < 110) S.dynBlockPrompt = 'Locked — the kennel key is on the raised bed!';
}

/* ---------- pickups ---------- */
function gainBone(source) {
  const L = S.L, p = S.p, st = S.levelStats;
  st.bones++; st.score += 100; p.boneCharge++;
  let healed = false;
  if (p.boneCharge >= 3) {
    p.boneCharge -= 3;
    if (p.health < p.maxHealth) { p.health = Math.min(p.maxHealth, p.health + 25); healed = true; addPopup('3 bones → +25 health!', p.x, p.y - 96, '#9df0c0', 24, 1.5); spawnFx(2, 2, p.x, p.y - 86, { dur: 0.8, scale: 0.7, vy: -30 }); AUDIO.sfx('heart'); }
    else { st.score += 250; addPopup('Bones full: +250 score', p.x, p.y - 96, '#ffe9b8', 22, 1.4); }
  } else if (source !== 'dig') addPopup('+Bone', p.x, p.y - 82, '#fff3d0', 21, 0.9);
  return healed;
}
function collectItem(it) {
  const L = S.L, p = S.p, st = S.levelStats;
  it.taken = true;
  spawnFx2(1, 3, it.x, it.y, 0.55, 0.5);
  if (it.kind === 'bone') { AUDIO.sfx('bone'); gainBone('item'); }
  else if (it.kind === 'toy') { st.toys++; st.score += 150; addPopup('+150  Lost toy!', it.x, it.y - 20, '#ffe9b8', 22, 1.2); AUDIO.sfx('toy'); }
  else if (it.kind === 'gold') { st.gold++; st.score += 500; addPopup('+500  Golden paw!', it.x, it.y - 20, '#ffd166', 24, 1.4); AUDIO.sfx('gold'); spawnFx2(2, 3, it.x, it.y - 30, 0.75, 0.8); }
  else if (it.kind === 'heart') { if (p.health < p.maxHealth) { p.health = Math.min(p.maxHealth, p.health + 30); addPopup('Heart! +30 health', it.x, it.y - 20, '#ff9db0', 22, 1.1); } else { st.score += 100; addPopup('+100', it.x, it.y - 20, '#ffe9b8', 22, 1.1); } AUDIO.sfx('heart'); spawnFx(2, 1, it.x, it.y - 20, { dur: 0.7, scale: 0.6, vy: -28 }); }
  else if (it.kind === 'sausage') { p.health = Math.min(p.maxHealth, p.health + 50); st.score += 250; addPopup('Sausage! +50 health', it.x, it.y - 24, '#ffd166', 23, 1.4); AUDIO.sfx('heal'); }
  else if (it.kind === 'fish') { p.health = Math.min(p.maxHealth, p.health + 15); st.score += 200; addPopup('Fish! +15 health', it.x, it.y - 24, '#9fdfff', 22, 1.3); AUDIO.sfx('heal'); }
  else if (it.kind === 'key') { p.hasKey = true; st.score += 150; addPopup('Kennel key! Now find the exit gate.', p.x, p.y - 96, '#ffd166', 24, 1.8); AUDIO.sfx('key'); spawnFx2(2, 3, p.x, p.y - 70, 0.9, 0.8); }
}

/* ---------- damage / respawn ---------- */
function hurtPlayer(amount, srcX, opts) {
  const p = S.p, L = S.L;
  if (!p || S.state !== 'playing' || p.dead || p.god || p.invuln > 0) return;
  opts = opts || {};
  p.health = Math.max(0, p.health - amount);
  p.invuln = opts.invuln !== undefined ? opts.invuln : 1.55;
  p.hitFlash = 0.45; p.hurtAnim = 0.52; p.barkAnim = 0;
  const dir = srcX !== undefined && srcX !== null ? (p.x < srcX ? -1 : 1) : -p.facing;
  p.vx = dir * (opts.kb || 410); p.vy = opts.vy !== undefined ? opts.vy : -330; p.onGround = false; p.crouching = false; p.actionLock = false;
  S.cam.shake = Math.max(S.cam.shake, 12);
  AUDIO.sfx('hurt');
  spawnFx2(0, 0, p.x, p.y - 40, 0.82, 0.32, false, 100);
  addPopup('-' + amount, p.x, p.y - 132, '#ff8a8a', 26, 1.0);
  if (p.health <= 0) triggerGameOver();
}
function handleFall() {
  const L = S.L, p = S.p;
  if (p.dead || S.state !== 'playing') return;
  p.dead = true;
  const wx = clamp(p.x, 0, L.width);
  if (L.theme === 'park' || L.theme === 'neighborhood') { spawnFx(1, 0, wx, Math.min(p.y, GY + 72), { dur: 0.6, scale: 0.9 }); AUDIO.sfx('splash'); }
  else { spawnFx(0, 0, wx, GY + 20, { dur: 0.5, scale: 0.8 }); AUDIO.sfx('hurt'); }
  // Falling always costs 10 health, even after a recent hit. It never drops
  // below 40, so repeated falls cannot trap a young player in a KO loop.
  p.health = Math.max(0, p.health - 10);
  if (p.health < 40) p.health = 40;
  p.hitFlash = 0.35;
  respawnAtCheckpoint(1.6, true);
}

/* ---------- bark waves ---------- */
function doBark(p, L, inp) {
  if (p.barkCooldown > 0 || p.actionLock || p.hurtAnim > 0.2 || p.dead) return;
  p.barkCooldown = 0.44; p.barkAnim = 0.36;
  const mx = p.x + p.facing * 28, my = p.y - 42;
  AUDIO.sfx('bark');
  spawnFx(4, 0, mx, my, { dur: 0.3, scale: 0.78, vx: p.facing * 250, flip: p.facing < 0 });
  S.waves.push({ x: mx, prevX: mx, y: my, dir: p.facing, age: 0, life: 0.56, speed: 520, hit: new Set() });
  // A bark carries in front of Apollo: nearby wardens AND guard dogs snap alert.
  for (const e of L.wardens.concat(L.guards)) {
    if (e.state !== 'patrol' || e.stun > 0 || e.fled || e.defeated) continue;
    const d = e.x - p.x;
    if (d * p.facing > -12 && Math.abs(d) < 300 && Math.abs(e.y - p.y) < 110) { e.state = 'chase'; e.loseTimer = 0; }
  }
}
function startleEnemy(e) {
  if (!e || e.stun > 0 || e.fled || e.defeated) return;
  e.stun = e.stunTotal = e.kind === 'guard' ? 2.1 : 2.5;
  e.state = 'stunned'; e.timer = 0; e.flash = 0.25; e.attackCd = 0.8;
  if (!e.rewarded) {
    e.rewarded = true;
    S.levelStats.stuns++; S.levelStats.score += 25;
    addPopup('STARTLED +25', e.x, e.y - 96, '#ffe9b8', 21, 1.0);
  }
  AUDIO.sfx('barkHit');
  spawnFx2(1, 3, e.x, e.y - 70, 0.65, 0.45);
}
function updateWaves(dt) {
  const L = S.L, p = S.p;
  for (const w of S.waves) {
    w.prevX = w.x; w.age += dt; w.x += w.dir * w.speed * dt;
    const inFront = (ex) => w.dir > 0 ? (ex >= w.x - 26 && ex <= w.x + 52) : (ex <= w.x + 26 && ex >= w.x - 52);
    for (const e of L.wardens) {
      if (w.hit.has(e) || e.stun > 0) continue;
      if (inFront(e.x) && Math.abs((e.y - 45) - w.y) < 95) { w.hit.add(e); startleEnemy(e); }
    }
    for (const e of L.guards) {
      if (w.hit.has(e) || e.stun > 0 || e.fled || e.defeated) continue;
      if (inFront(e.x) && Math.abs((e.y - 34) - w.y) < 95) { w.hit.add(e); startleEnemy(e); }
    }
    if (L.boss && !w.hit.has(L.boss)) {
      const b = L.boss;
      if (b.active && !b.defeated && inFront(b.x) && Math.abs((b.y - 50) - w.y) < 105) { w.hit.add(b); hitBossBark(b); }
    }
  }
  S.waves = S.waves.filter(w => w.age < w.life);
}

/* ---------- enemy AI ---------- */
function hasLineOfSight(x1, y1, x2, y2) {
  const L = S.L; if (!L) return true;
  const lo = Math.min(x1, x2), hi = Math.max(x1, x2), top = Math.min(y1, y2), bot = Math.max(y1, y2);
  for (const r of activeRects(L)) {
    if (r.x + r.w <= lo || r.x >= hi) continue;
    // A solid that reaches up into the sight line between the two bodies blocks it.
    if (r.y < bot && r.y + r.h > top + 8) return false;
  }
  return true;
}
function wardenCanSee(w, p) {
  const dx = p.x - w.x, dy = (p.y - 28) - (w.y - 48);
  if (Math.abs(dy) > 122) return false;
  const range = w.vision * (p.crouching ? 0.46 : 1);
  const inFront = dx * w.dir > 0 && dx * w.dir <= range;
  const close = !p.crouching && Math.abs(dx) < 30;
  if (!inFront && !close) return false;
  return hasLineOfSight(w.x, w.y - 70, p.x, p.y - 30);
}
function guardCanSee(g, p) {
  const dx = p.x - g.x, dy = (p.y - 26) - (g.y - 34);
  if (Math.abs(dy) > 110) return false;
  const range = p.crouching ? 82 : g.vision;
  const inFront = dx * g.dir > 0 && dx * g.dir <= range;
  const close = !p.crouching && Math.abs(dx) < 32;
  if (!inFront && !close) return false;
  return hasLineOfSight(g.x, g.y - 54, p.x, p.y - 28);
}
function updateWardens(dt) {
  const L = S.L, p = S.p;
  for (const w of L.wardens) {
    w.flash = Math.max(0, w.flash - dt); w.attackCd = Math.max(0, w.attackCd - dt);
    if (w.stun > 0) { w.stun -= dt; w.state = 'stunned'; w.timer = 0; if (w.stun <= 0) { w.state = 'patrol'; w.loseTimer = 0; } continue; }
    const dx = p.x - w.x, sees = wardenCanSee(w, p);
    if (w.state === 'patrol') {
      w.x += w.dir * w.speed * dt;
      if (w.x <= w.x1) { w.x = w.x1; w.dir = 1; } else if (w.x >= w.x2) { w.x = w.x2; w.dir = -1; }
      if (sees && !p.dead) { w.state = 'chase'; w.loseTimer = 0; alertSfx(w.x, w.y); }
    } else if (w.state === 'chase') {
      if (Math.abs(dx) > 8) w.dir = dx > 0 ? 1 : -1;
      if (Math.abs(dx) > 68) { w.x = clamp(w.x + w.dir * w.chaseSpeed * dt, w.x1, w.x2); }
      else if (w.attackCd <= 0) { w.state = 'windup'; w.timer = 0.42; w.hitDone = false; w.attackCd = 1.9; }
      if (sees) w.loseTimer = 0; else { w.loseTimer += dt; if (w.loseTimer > 1.25) { w.state = 'patrol'; w.loseTimer = 0; } }
    } else if (w.state === 'windup') {
      w.timer -= dt; if (w.timer <= 0) { w.state = 'swing'; w.timer = 0.24; w.hitDone = false; }
    } else if (w.state === 'swing') {
      w.timer -= dt;
      if (!w.hitDone) {
        const hb = w.dir > 0 ? { x1: w.x + 6, x2: w.x + 126, y1: w.y - 88, y2: w.y - 2 } : { x1: w.x - 126, x2: w.x - 6, y1: w.y - 88, y2: w.y - 2 };
        if (boxesOverlap(playerBox(p), hb)) { w.hitDone = true; hurtPlayer(25, w.x, { kb: 430, vy: -340 }); }
      }
      if (w.timer <= 0) { w.state = 'recover'; w.timer = 0.68; }
    } else if (w.state === 'recover') {
      w.timer -= dt; if (w.timer <= 0) w.state = 'chase';
    }
  }
}
function updateGuards(dt) {
  const L = S.L, p = S.p;
  for (const g of L.guards) {
    g.flash = Math.max(0, g.flash - dt); g.attackCd = Math.max(0, g.attackCd - dt);
    if (g.defeated) { g.timer += dt; if (g.timer > 2.4) g.fled = true; continue; }
    if (g.fled) continue;
    if (g.stun > 0) { g.stun -= dt; g.state = 'stunned'; if (g.stun <= 0) { g.state = 'patrol'; g.loseTimer = 0; } continue; }
    const dx = p.x - g.x, sees = guardCanSee(g, p);
    if (g.state === 'patrol') {
      g.x += g.dir * g.speed * dt;
      if (g.x <= g.x1) { g.x = g.x1; g.dir = 1; } else if (g.x >= g.x2) { g.x = g.x2; g.dir = -1; }
      if (sees && !p.dead) { g.state = 'chase'; g.loseTimer = 0; alertSfx(g.x, g.y - 20); }
    } else if (g.state === 'chase') {
      if (Math.abs(dx) > 6) g.dir = dx > 0 ? 1 : -1;
      if (Math.abs(dx) > 36) g.x = clamp(g.x + g.dir * g.chaseSpeed * dt, g.x1, g.x2);
      const pb = playerBox(p), gb = { x1: g.x - 24, x2: g.x + 24, y1: g.y - 50, y2: g.y };
      if (g.attackCd <= 0 && boxesOverlap(pb, gb)) { g.attackCd = 1.25; hurtPlayer(25, g.x, { kb: 390, vy: -310 }); }
      if (sees) g.loseTimer = 0; else { g.loseTimer += dt; if (g.loseTimer > 1.3) { g.state = 'patrol'; g.loseTimer = 0; } }
    }
  }
}
let lastAlertSfx = -9;
function alertSfx(x, y) {
  if (S.time - lastAlertSfx < 0.45) return;
  lastAlertSfx = S.time; AUDIO.sfx('alert');
}

/* ---------- cars, traps ---------- */
function updateCars(dt) {
  const L = S.L, p = S.p;
  const spawnXFor = c => c.dir > 0 ? c.minX - 110 : c.maxX + 110;
  const laneBlocked = (c, nx) => L.cars.some(o => o !== c && o.active && Math.abs(o.x - nx) < 270);
  for (const c of L.cars) {
    c.honkCd = Math.max(0, (c.honkCd || 0) - dt);
    if (c.wait > 0) {
      c.wait -= dt;
      if (c.wait <= 0) {
        const nx = spawnXFor(c);
        if (laneBlocked(c, nx)) { c.wait = 0.4; }
        else { c.active = true; c.x = nx; }
      }
      continue;
    }
    if (!c.active) {
      const nx = spawnXFor(c);
      if (laneBlocked(c, nx)) { c.wait = 0.4; continue; }
      c.active = true; c.x = nx;
    }
    c.x += c.dir * c.speed * dt;
    const ahead = (p.x - c.x) * c.dir;
    if (ahead > 40 && ahead < 430 && c.honkCd <= 0) {
      c.honkCd = 2.0; AUDIO.sfx('honk'); addPopup('HONK!', c.x + c.dir * 70, GY - 84, '#ffd166', 24, 0.9);
    }
    const cb = { x1: c.x - c.w / 2, x2: c.x + c.w / 2, y1: c.y - c.h, y2: c.y - 4 };
    if (boxesOverlap(playerBox(p), cb)) {
      // Landing on the roof from above gives a safe bounce instead of damage.
      if (p.vy > 0 && p.y <= c.y - c.h + 12) {
        p.y = c.y - c.h; p.vy = -480; p.onGround = false; AUDIO.sfx('land'); spawnDust(p.x, p.y, 0.5);
      } else hurtPlayer(25, c.x, { kb: 470, vy: -360 });
    }
    if ((c.dir > 0 && c.x > c.maxX + 110) || (c.dir < 0 && c.x < c.minX - 110)) { c.active = false; c.wait = c.delay; }
  }
}
function updateTraps() {
  const L = S.L, p = S.p;
  const pb = playerBox(p);
  for (const t of L.traps) {
    const tb = { x1: t.x - t.w / 2, x2: t.x + t.w / 2, y1: t.y - t.h - 4, y2: t.y + 2 };
    if (boxesOverlap(pb, tb)) hurtPlayer(15, t.x, { kb: 360, vy: -320 });
  }
}

/* ---------- boss ---------- */
function startBossIntro(b) {
  b.active = true; b.state = 'intro'; b.intro = 2.7; b.timer = 2.7; b.dir = -1; b.attackCd = 0.25;
  AUDIO.setTrack('boss'); AUDIO.sfx('alert'); S.cam.shake = 7;
}
function hitBossBark(b) {
  const L = S.L, p = S.p;
  if (!b.active || b.defeated || b.state === 'intro' || b.state === 'waiting' || b.invuln > 0) return;
  // Only a barking hit while his net is DOWN (recover) scores. Barking a stunned
  // Grimsby does nothing: it cannot damage him or refresh the stun timer.
  if (b.state === 'recover') {
    b.hp -= 1; b.invuln = 1.1; b.state = 'stunned'; b.timer = 2.05; b.vx = (p.x < b.x ? -1 : 1) * 160; b.flash = 0.25;
    S.levelStats.score += 400; addPopup('HIT! +400', b.x, b.y - 210, '#ffd166', 30, 1.2);
    AUDIO.sfx('bossHit'); S.cam.shake = 15;
    spawnFx2(0, 0, b.x, b.y - 70, 1.25, 0.45);
    b.phase = b.hp <= 1 ? 3 : (b.hp <= 3 ? 2 : 1);
    if (b.hp <= 0) { defeatBoss(b); return; }
    if (b.hp <= 3 && !b.summoned) {
      b.summoned = true;
      addGuard(L, b.arenaMin + 30, b.arenaMax, { start: 5370, dir: -1, chaseSpeed: 232, speed: 118, summoned: true });
      addToast('Backup at the gate!', 1.8, '#ffd166');
    } else if (b.hp <= 1) addPopup('One more, Apollo!', b.x, b.y - 250, '#ffd166', 25, 1.4);
  } else if (b.state === 'stunned') {
    AUDIO.sfx('clang'); spawnFx2(0, 3, b.x + (p.x < b.x ? -30 : 30), b.y - 84, 0.45, 0.26);
  } else {
    AUDIO.sfx('clang'); spawnFx2(0, 3, b.x + (p.x < b.x ? -30 : 30), b.y - 84, 0.6, 0.35);
    if (S.time - S.bossHintAt > 2.2) { S.bossHintAt = S.time; addPopup('Blocked! Bark while his net is down.', b.x, b.y - 250, '#ffe9b8', 24, 1.5); }
  }
}
function defeatBoss(b) {
  const L = S.L;
  b.defeated = true; b.state = 'defeated'; b.defeatTimer = 0; b.speech = 5.5; b.hp = 0; b.vx = 0;
  if (L.bossGate) L.bossGate.opened = true;
  S.levelStats.score += 1000;
  L.guards.forEach(g => { if (g.summoned) { g.defeated = true; g.stun = 0; g.timer = 0; g.fled = false; g.state = 'defeated'; } });
  AUDIO.sfx('gate'); AUDIO.sfx('victory'); AUDIO.setTrack('homecoming'); S.cam.shake = 16;
  S.banners.push({ type: 'ko', t: 0, dur: 1.9 });
  addPopup('K.O.!  Gate opened! +1000', b.x, b.y - 150, '#ffd166', 32, 2.0);
  spawnFx(3, 0, b.x, b.y - 120, { dur: 1.2, scale: 1.7, loop: true, vx: 0, vy: -20 });
  spawnFx2(2, 3, b.x, b.y - 120, 1.3, 0.8);
  addToast('The gate is open. Go home, Apollo!', 2.6, '#ffe9b8');
}
function updateBoss(dt) {
  const L = S.L, p = S.p, b = L.boss; if (!b) return;
  b.flash = Math.max(0, (b.flash || 0) - dt);
  if (b.defeated) { b.defeatTimer += dt; b.speech = Math.max(0, b.speech - dt); return; }
  if (b.state === 'waiting') {
    if (!p.dead && p.x >= L.bossActiveAt) startBossIntro(b);
    return;
  }
  if (b.state === 'intro') {
    b.intro -= dt; b.timer = Math.max(0, b.intro);
    if (b.intro <= 0) { b.state = 'stalk'; b.attackCd = 0.35; }
    return;
  }
  b.invuln = Math.max(0, b.invuln - dt); b.attackCd = Math.max(0, b.attackCd - dt);
  const dx = p.x - b.x, dist = Math.abs(dx);
  if (b.state === 'stunned') {
    b.timer -= dt; b.x = clamp(b.x + b.vx * dt, b.arenaMin, b.arenaMax); b.vx *= Math.pow(0.002, dt);
    if (b.timer <= 0) { b.state = 'stalk'; b.attackCd = Math.max(b.attackCd, 0.25); b.vx = 0; }
    return;
  }
  if (b.state === 'stalk') {
    if (Math.abs(dx) > 10) b.dir = dx > 0 ? 1 : -1;
    const sp = b.phase === 1 ? 150 : (b.phase === 2 ? 185 : 220);
    if (dist > 150) b.x = clamp(b.x + b.dir * sp * dt, b.arenaMin, b.arenaMax);
    else if (b.attackCd <= 0) { b.state = 'windup'; b.timer = b.phase === 3 ? 0.44 : 0.56; b.hitDone = false; b.attackCd = 1.95; }
    else if (dist > 96) b.x = clamp(b.x + b.dir * sp * 0.5 * dt, b.arenaMin, b.arenaMax);
  } else if (b.state === 'windup') {
    b.timer -= dt; if (Math.abs(dx) > 10) b.dir = dx > 0 ? 1 : -1;
    if (b.timer <= 0) { b.state = 'swing'; b.timer = 0.26; b.hitDone = false; }
  } else if (b.state === 'swing') {
    b.timer -= dt;
    b.x = clamp(b.x + b.dir * (b.phase === 3 ? 180 : 135) * dt, b.arenaMin, b.arenaMax);
    if (!b.hitDone) {
      const hb = b.dir > 0 ? { x1: b.x - 10, x2: b.x + 154, y1: b.y - 94, y2: b.y - 2 } : { x1: b.x - 154, x2: b.x + 10, y1: b.y - 94, y2: b.y - 2 };
      if (boxesOverlap(playerBox(p), hb)) { b.hitDone = true; hurtPlayer(25, b.x, { kb: 470, vy: -370 }); }
    }
    if (b.timer <= 0) { b.state = 'recover'; b.timer = b.phase === 3 ? 0.98 : 1.16; b.attackCd = 0.55; }
  } else if (b.state === 'recover') {
    b.timer -= dt; if (b.timer <= 0) { b.state = 'stalk'; b.attackCd = 0.3; }
  }
}

/* ---------- player step ---------- */
function updatePlayer(dt, inp) {
  const L = S.L, p = S.p;
  const locked = L.boss && L.boss.active && ['intro'].indexOf(L.boss.state) >= 0;
  p.animT += dt;
  p.invuln = Math.max(0, p.invuln - dt); p.hitFlash = Math.max(0, p.hitFlash - dt); p.hurtAnim = Math.max(0, p.hurtAnim - dt);
  p.barkAnim = Math.max(0, p.barkAnim - dt); p.barkCooldown = Math.max(0, p.barkCooldown - dt);
  p.actionCancel = Math.max(0, (p.actionCancel || 0) - dt);
  S.dynBlockPrompt = null;
  if (locked) {
    p.vx = p.hurtAnim > 0.2 ? p.vx * 0.9 : 0;
    if (p.crouching) p.crouching = false;
    // gentle gravity / ground settle while the VS card is up
    p.vy = 0; p.onGround = true;
    return;
  }
  // crouch state
  const wantCrouch = inp.down && p.onGround && p.hurtAnim <= 0.2;
  if (wantCrouch) p.crouching = true;
  else if (p.crouching) { if (!standingBlocked(p)) p.crouching = false; }
  // jump buffering + coyote time. Holding jump also queues the next hop on landing.
  if (inp.jumpPressed) p.jumpBuffer = PHYS.buffer;
  if (inp.jump && p.onGround) p.jumpBuffer = Math.max(p.jumpBuffer, 0.05);
  if (p.jumpBuffer > 0) p.jumpBuffer -= dt;
  if (p.coyoteTimer > 0 && p.onGround) p.coyoteTimer = PHYS.coyote; // topped up after collisions too
  if (p.jumpBuffer > 0 && p.coyoteTimer > 0 && !p.actionLock && p.hurtAnim <= 0.22) {
    if (p.crouching && standingBlocked(p)) { /* stay low under low bar */ }
    else {
      p.crouching = false; p.vy = -PHYS.jump; p.onGround = false; p.coyoteTimer = 0; p.jumpBuffer = 0;
      AUDIO.sfx('jump'); spawnDust(p.x, p.y + 2, 0.5);
    }
  }
  // horizontal movement. Moving cancels a dig/squeeze hold instead of locking Apollo.
  let dir = 0;
  if (p.hurtAnim <= 0.22) dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  // Walking with E into range (dir === actionStartDir) keeps the hold going; a
  // new direction during the hold cancels it so the player is never locked.
  if (p.actionLock && dir !== 0 && dir !== (p.actionStartDir || 0)) {
    p.actionLock = false; p.actionKind = null; p.actionCancel = 0.28;
    if (p.actionTarget) p.actionTarget.progress = 0;
    p.actionTarget = null;
  }
  if (dir !== 0 && !p.actionLock) p.facing = dir;
  const maxSp = p.crouching ? PHYS.crouch : PHYS.run;
  let targetVx = dir * maxSp;
  if (p.hurtAnim > 0.22) targetVx = p.vx * Math.pow(0.02, dt); // knockback carries
  const acc = (p.onGround ? PHYS.accel : PHYS.airAccel) * dt;
  if (p.vx < targetVx) p.vx = Math.min(targetVx, p.vx + acc); else if (p.vx > targetVx) p.vx = Math.max(targetVx, p.vx - acc);
  // variable jump height
  if (!inp.jump && p.vy < -330 && p.hurtAnim <= 0.2) p.vy = -330;
  // interactions only while grounded and not moving fast
  if (p.onGround && p.hurtAnim <= 0.2) updateActions(p, L, inp, dt);
  if (p.actionLock) p.vx = 0;
  if (inp.bark && !p.actionLock) doBark(p, L, inp);
  // move
  const res = collideMove(p, dt, L, inp);
  if (res.landedAt < Infinity && res.landedAt === p.y) {
    if (p.lastVy > 430) { spawnDust(p.x, p.y, p.lastVy > 760 ? 0.82 : 0.55); AUDIO.sfx('land'); }
  }
  // The boss arena is closed on the left while Grimsby is active, so stepping
  // back cannot drop Apollo into the pit or reset the fight.
  if (L.boss && L.boss.active && !L.boss.defeated) {
    const lim = L.boss.arenaMin + 32;
    if (p.x < lim) { p.x = lim; if (p.vx < 0) p.vx = 0; }
  }
  // running dust puffs
  p.landDustT -= dt;
  if (p.onGround && Math.abs(p.vx) > 250 && !p.crouching && p.landDustT <= 0) { p.landDustT = 0.24; spawnDust(p.x - p.facing * 18, p.y, 0.34, 0.36); }
  // pickups
  const pcx = p.x, pcy = p.y - playerHeight(p) / 2;
  for (const it of L.items) {
    if (it.taken) continue;
    if (Math.abs(it.x - pcx) < 46 && Math.abs(it.y - pcy) < 62) collectItem(it);
  }
  // checkpoints (sequential)
  for (let i = 0; i < L.checkpoints.length; i++) {
    const cp = L.checkpoints[i];
    if (i > S.cpIndex && p.x >= cp.x && Math.abs(p.y - cp.y) < 20) {
      for (let k = S.cpIndex + 1; k <= i; k++) L.checkpoints[k].active = true;
      S.cpIndex = i; S.levelStats.checkpoints++;
      p.health = p.maxHealth; S.levelStats.score += 100;
      AUDIO.sfx('checkpoint'); spawnFx(2, 2, p.x, p.y - 80, { dur: 0.95, scale: 0.72, vy: -34 }); spawnFx2(1, 3, p.x, p.y - 66, 0.85, 0.6);
      addPopup('Checkpoint! Health full. +100', p.x, p.y - 104, '#ffe9b8', 24, 1.6);
      break;
    }
  }
  // goal: complete at the glowing portal itself (40px past the goal marker)
  if (p.x >= L.goalX + 40) {
    if (L.boss && !L.boss.defeated) { /* the gate and the warden still stand in the way */ }
    else completeLevel();
  }
}

/* ---------- update game step ---------- */
function updatePlaying(dt) {
  const L = S.L, p = S.p; if (!L || !p) return;
  S.levelStats.time += dt;
  const raw = gatherInput();
  const jumpPressed = raw.jump && !S.prev.jump, barkPressed = raw.bark && !S.prev.bark;
  S.prev.jump = raw.jump; S.prev.bark = raw.bark;
  // The chapter banner is a real movement lock (like the boss VS card); the
  // level clock and pickups wait until it clears.
  if (S.introTimer > 0) {
    S.introTimer = Math.max(0, S.introTimer - dt);
    S.prevAction = raw.action; updateEffects(dt); return;
  }
  // Holding F / J keeps barking (doBark enforces the 0.44s cooldown).
  const inp = { left: raw.left, right: raw.right, down: raw.down, jump: raw.jump, jumpPressed, bark: raw.bark, action: raw.action };
  S.inp = inp;
  S.prevAction = raw.action;
  updatePlayer(dt, inp);
  if (S.state !== 'playing') { updateEffects(dt); return; }
  updateWaves(dt);
  updateWardens(dt);
  updateGuards(dt);
  updateCars(dt);
  updateTraps();
  updateBoss(dt);
  if (S.state !== 'playing') { updateEffects(dt); return; }
  if (p.y > L.fallY) handleFall();
  updateEffects(dt);
  // camera follows, with a little look-ahead in the facing direction
  const look = clamp(p.facing * 70, -70, 70);
  S.cam.targetX = clamp(p.x - 390 + look, 0, Math.max(0, L.width - W));
  S.cam.x = lerp(S.cam.x, S.cam.targetX, Math.min(1, dt * 6.5));
  S.cam.shake = Math.max(0, S.cam.shake - dt * 30);
}

/* ---------- effects, popups, toasts ---------- */
function spawnFx(row, col, x, y, opts) {
  opts = opts || {};
  S.effects.push({ kind: 'sheet', row, col, x, y, vx: opts.vx || 0, vy: opts.vy || 0, t: 0, dur: opts.dur || 0.55, scale: opts.scale || 0.7, flip: !!opts.flip, loop: !!opts.loop, alpha: opts.alpha === undefined ? 1 : opts.alpha });
}
function spawnFx2(row, col, x, y, scale, dur, flip, spin) {
  S.effects.push({ kind: 'fx2', row, col, x, y, t: 0, dur: dur || 0.55, scale: scale || 0.7, flip: !!flip, spin: spin || 0, vx: 0, vy: 0 });
}
function spawnDust(x, y, scale, dur) {
  spawnFx(0, 0, x, y, { dur: dur || 0.38, scale: scale || 0.55, vx: rnd(-18, 18), vy: -10 });
}
function addPopup(text, x, y, color, size, dur) {
  // Stack new popups above any nearby text so rewards never print on top of each other.
  let yy = y;
  for (let n = 0; n < 8; n++) {
    const clash = S.popups.some(q => q.t < q.dur && Math.abs(q.x - x) < 160 && Math.abs(q.y - yy) < 30);
    if (!clash) break;
    yy -= 32;
  }
  S.popups.push({ text, x, y: yy, color: color || '#fff8ec', size: size || 22, t: 0, dur: dur || 1.1 });
  if (S.popups.length > 24) S.popups.shift();
}
function addToast(text, dur, color) {
  if (S.toasts.some(t => t.text === text)) return;
  S.toasts.push({ text, t: 0, dur: dur || 2, color: color || '#ffe9b8' });
  if (S.toasts.length > 3) S.toasts.shift();
}
function updateEffects(dt) {
  for (const e of S.effects) { e.t += dt; e.x += (e.vx || 0) * dt; e.y += (e.vy || 0) * dt; if (e.vy) e.vy += 20 * dt; }
  S.effects = S.effects.filter(e => e.t < e.dur);
  for (const q of S.popups) { q.t += dt; q.y -= 38 * dt; }
  S.popups = S.popups.filter(q => q.t < q.dur);
  for (const t of S.toasts) t.t += dt;
  S.toasts = S.toasts.filter(t => t.t < t.dur);
  for (const b of S.banners) b.t += dt;
  S.banners = S.banners.filter(b => b.t < b.dur);
}

/* =========================================================================
   45 render: world, damage-tier HUD, enemies/boss, title/ending scenes, VFX
   ========================================================================= */
const FONT = '"Trebuchet MS", Verdana, sans-serif';

function drawBackground(L) {
  const ctx = $('game').getContext('2d'), cx = S.cam.x;
  if (L.bgComposite) {
    drawBackdropTiled(ctx, L.bgComposite, -cx * 0.3, 1);
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(8,14,24,.34)'); g.addColorStop(0.35, 'rgba(8,14,24,.05)'); g.addColorStop(1, 'rgba(8,14,24,.2)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else {
    if (L.bgFar) drawBackdropTiled(ctx, L.bgFar, -cx * 0.22, 1);
    if (L.bgMid) drawBackdropTiled(ctx, L.bgMid, -cx * 0.55, 1);
  }
}
function drawWeather(L, front) {
  const ctx = $('game').getContext('2d'), cx = S.cam.x;
  for (const w of L.weather || []) {
    if (w.img === 'weather_rain') {
      const ox = -cx * w.sx - S.time * 95, oy = (S.time * 620) % H;
      drawTiled(ctx, w.img, ox, oy - H, w.alpha); drawTiled(ctx, w.img, ox + 180, oy, w.alpha);
    } else if (w.img === 'weather_fog') {
      drawTiled(ctx, w.img, -cx * w.sx + S.time * (w.drift || 8), 0, w.alpha);
    } else if (w.img === 'weather_godrays') {
      drawTiled(ctx, w.img, -cx * w.sx + Math.sin(S.time * 0.2) * 22, 0, w.alpha);
    }
  }
}
function drawPits(L) {
  const ctx = $('game').getContext('2d');
  for (const pit of L.pits) {
    if (pit.x2 < S.cam.x - 40 || pit.x1 > S.cam.x + W + 40) continue;
    const x = pit.x1, w = pit.x2 - pit.x1;
    ctx.save();
    if (pit.type === 'water') {
      const g = ctx.createLinearGradient(0, GY, 0, H); g.addColorStop(0, '#7cc4e8'); g.addColorStop(0.3, '#4aa8d8'); g.addColorStop(1, '#1b6a9a');
      ctx.fillStyle = g; ctx.fillRect(x, GY, w, H - GY);
      ctx.fillStyle = 'rgba(255,255,255,.32)'; ctx.fillRect(x, GY, w, 5);
      for (let k = 0; k < 3; k++) {
        const yy = GY + 34 + k * 22, off = Math.sin(S.time * 2.2 + k + x * 0.02) * 10;
        ctx.strokeStyle = `rgba(202,240,248,${0.5 - k * 0.12})`; ctx.lineWidth = 4; ctx.beginPath();
        for (let xx = x + 14; xx < x + w - 16; xx += 34) { ctx.moveTo(xx + off, yy + Math.sin(xx * 0.07 + S.time * 3) * 3); ctx.lineTo(xx + off + 18, yy + Math.sin((xx + 18) * 0.07 + S.time * 3) * 3); }
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x, GY - 2, w, 3);
      // splash warning wave at edges
      for (const ex of [x + 6, x + w - 6]) { ctx.beginPath(); ctx.ellipse(ex, GY + 6 + Math.sin(S.time * 5 + ex) * 2, 18, 6, 0, 0, TAU); ctx.fillStyle = 'rgba(202,240,248,.55)'; ctx.fill(); }
    } else {
      // Soft broken-earth pits: warm soil colours and a rounded lip instead of a harsh black box.
      const g = ctx.createLinearGradient(0, GY, 0, H);
      if (pit.type === 'ditch') { g.addColorStop(0, '#5b4a3a'); g.addColorStop(0.4, '#3a2d24'); g.addColorStop(1, '#1c1410'); }
      else if (L.theme === 'city') { g.addColorStop(0, '#3a4a5c'); g.addColorStop(0.35, '#223044'); g.addColorStop(1, '#121b28'); }
      else { g.addColorStop(0, '#6b4d37'); g.addColorStop(0.35, '#463223'); g.addColorStop(1, '#211712'); }
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(x, GY); ctx.lineTo(x + w, GY);
      ctx.lineTo(x + w - 6, H); ctx.lineTo(x + 6, H); ctx.closePath(); ctx.fill();
      // soil bands and small stones on the pit walls
      ctx.fillStyle = 'rgba(255,225,180,.16)';
      for (let k = 0; k < 3; k++) ctx.fillRect(x + 12, GY + 26 + k * 26 + Math.sin(S.time * 2 + k) * 2, Math.max(8, w - 24 - k * 8), 4);
      ctx.fillStyle = 'rgba(20,14,10,.35)';
      for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.ellipse(x + 18 + ((k * 37 + 13) % Math.max(24, w - 36)), GY + 24 + (k % 3) * 30, 7 + (k % 2) * 3, 4, 0.2, 0, TAU); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,240,210,.55)'; ctx.fillRect(x, GY, w, 4);
    }
    ctx.restore();
  }
}
function drawGoals(L) {
  const ctx = $('game').getContext('2d');
  if (L.id === 5) return;
  const gx = L.goalX + 40, pulse = 0.65 + Math.sin(S.time * 3) * 0.25;
  ctx.save();
  const grd = ctx.createLinearGradient(0, GY - 200, 0, GY + 10); grd.addColorStop(0, 'rgba(255,209,102,0)'); grd.addColorStop(1, `rgba(255,209,102,${0.32 * pulse})`);
  ctx.fillStyle = grd; ctx.fillRect(gx - 46, GY - 200, 92, 212);
  ctx.strokeStyle = `rgba(255,240,180,${0.5 + 0.3 * pulse})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(gx, GY - 70, 44, 86, 0, 0, TAU); ctx.stroke();
  drawImg(ctx, 'paw_print_gold', gx - 27, GY - 176 + Math.sin(S.time * 3) * 6, 54, 54);
  ctx.font = `800 20px ${FONT}`; ctx.textAlign = 'center';
  const label = '→ ' + L.goalLabel;
  const tw = ctx.measureText(label).width + 28;
  rr(ctx, gx - tw / 2, GY - 248, tw, 34, 12); ctx.fillStyle = 'rgba(15,26,38,.86)'; ctx.fill(); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = '#ffe9b8'; ctx.fillText(label, gx, GY - 224);
  ctx.restore();
}
function drawTileRect(ctx, r, style) {
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  ctx.translate(0, r.y);
  ctx.fillStyle = PAT[style] || PAT.tile_dirt || '#5b6770';
  ctx.fillRect(r.x, -4, r.w, r.h + 8);
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(r.x, r.y, r.w, 3);
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillRect(r.x, r.y + r.h - 4, r.w, 4);
  if (r.kind === 'platform') {
    rr(ctx, r.x - 2, r.y - 3, r.w + 4, r.h + 6, 7); ctx.strokeStyle = 'rgba(15,24,34,.85)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(r.x + 6, r.y + 4, r.w - 12, 2);
  }
}
function drawPlatforms(L) {
  const ctx = $('game').getContext('2d');
  for (const r of L.platforms) {
    if (r.x + r.w < S.cam.x - 80 || r.x > S.cam.x + W + 80) continue;
    if (r.kind === 'lowgate') continue;
    if (r.kind === 'platform') {
      // Visible supports so raised platforms do not float in mid-air.
      const wood = L.theme === 'yard' || L.theme === 'park' || L.theme === 'neighborhood';
      const postCol = wood ? '#6f4e33' : '#3d4b59', edgeCol = wood ? '#3a281b' : '#1d2732';
      for (const px of [r.x + 16, r.x + r.w - 16]) {
        ctx.fillStyle = edgeCol; ctx.fillRect(px - 6, r.y + r.h - 4, 12, GY + 26 - (r.y + r.h));
        ctx.fillStyle = postCol; ctx.fillRect(px - 4, r.y + r.h - 4, 8, GY + 26 - (r.y + r.h));
      }
      ctx.fillStyle = edgeCol; ctx.fillRect(r.x + 10, r.y + r.h - 6, r.w - 20, 7);
    }
    drawTileRect(ctx, r, r.style || L.tile);
  }
  for (const r of L.platforms) {
    if (r.kind !== 'lowgate') continue;
    if (r.x + r.w < S.cam.x - 80 || r.x > S.cam.x + W + 80) continue;
    drawLowGate(ctx, r, L);
  }
}
function drawLowGate(ctx, r, L) {
  const bottom = r.y + r.h;
  // shadowed hanging frame with bars and a paw "duck" sign
  ctx.save();
  ctx.fillStyle = 'rgba(8,14,22,.28)'; ctx.fillRect(r.x, r.y, r.w, r.h);
  const topBar = r.y + 12, botBar = bottom - 8;
  ctx.fillStyle = '#546270'; ctx.strokeStyle = '#22303c'; ctx.lineWidth = 4;
  rr(ctx, r.x - 6, topBar - 9, r.w + 12, 18, 6); ctx.fill(); ctx.stroke();
  rr(ctx, r.x + 4, botBar - 8, r.w - 8, 16, 6); ctx.fill(); ctx.stroke();
  const n = Math.max(3, Math.round(r.w / 26));
  for (let i = 0; i <= n; i++) {
    const bx = r.x + 8 + (r.w - 16) * i / n;
    ctx.strokeStyle = '#1f2b35'; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(bx, topBar); ctx.lineTo(bx, botBar); ctx.stroke();
    ctx.strokeStyle = '#aeb8c6'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(bx, topBar); ctx.lineTo(bx, botBar); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx - 1.5, topBar + 2); ctx.lineTo(bx - 1.5, botBar - 2); ctx.stroke();
  }
  const label = L.theme === 'kennel' ? 'LOW GATE · DUCK' : 'LOW BAR · SNEAK';
  ctx.font = `800 13px ${FONT}`; const tw = ctx.measureText(label).width + 20;
  rr(ctx, r.x + r.w / 2 - tw / 2, r.y - 8, tw, 25, 8); ctx.fillStyle = '#ffd166'; ctx.fill(); ctx.strokeStyle = '#22303c'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = '#22303c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, r.x + r.w / 2, r.y + 5);
  ctx.restore();
}
function drawProps(L) {
  const ctx = $('game').getContext('2d');
  for (const pr of L.props) {
    if (pr.x < S.cam.x - 400 || pr.x > S.cam.x + W + 400) continue;
    drawProp(ctx, pr.img, pr.x, pr.y, pr.scale, { flip: pr.flip, alpha: pr.alpha });
  }
}
function drawBlocks(L) {
  const ctx = $('game').getContext('2d');
  for (const b of L.blocks) {
    if (b.x + b.w < S.cam.x - 100 || b.x > S.cam.x + W + 100) continue;
    const cx = b.x + b.w / 2;
    if (b.kind === 'dig') drawDigBlock(ctx, b);
    else if (b.kind === 'squeeze') drawSqueezeBlock(ctx, b, L);
    else drawGateBlock(ctx, b, L);
  }
}
function drawProgressBar(ctx, cx, y, progress, w) {
  if (progress <= 0.01) return;
  w = w || 96;
  rr(ctx, cx - w / 2, y, w, 12, 6); ctx.fillStyle = 'rgba(10,18,28,.88)'; ctx.fill(); ctx.strokeStyle = '#fff3d0'; ctx.lineWidth = 2; ctx.stroke();
  rr(ctx, cx - w / 2 + 2, y + 2, Math.max(2, (w - 4) * clamp(progress, 0, 1)), 8, 4); ctx.fillStyle = '#ffd166'; ctx.fill();
}
function drawDigBlock(ctx, b) {
  const cx = b.cx, base = GY;
  ctx.save();
  if (b.opened) {
    ctx.fillStyle = 'rgba(90,58,34,.55)'; ctx.beginPath(); ctx.ellipse(cx, base - 2, 40, 10, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#7f5539'; for (const [dx, dy, r] of [[-34, -8, 7], [30, -10, 8], [12, -20, 5], [-12, -24, 4]]) { ctx.beginPath(); ctx.ellipse(cx + dx, base + dy, r, r * 0.7, 0.3, 0, TAU); ctx.fill(); }
    ctx.restore(); return;
  }
  // dirt pile (collision box)
  ctx.fillStyle = '#7f5539'; ctx.strokeStyle = '#3d2a1c'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(b.x - 6, base); ctx.quadraticCurveTo(b.x - 2, b.y + 10, cx - 8, b.y + 4); ctx.quadraticCurveTo(cx + 10, b.y - 8, b.x + b.w + 4, base); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#9c6644'; ctx.beginPath(); ctx.ellipse(cx - 10, b.y + 22, 24, 13, -0.25, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + 22, b.y + 34, 16, 10, 0.3, 0, TAU); ctx.fill();
  // pebbles, bone tip and sparkle
  ctx.fillStyle = '#5c3d28'; for (const [dx, dy, r] of [[-22, -30, 5], [12, -44, 4], [28, -20, 6], [-4, -16, 4]]) { ctx.beginPath(); ctx.arc(cx + dx, base + dy, r, 0, TAU); ctx.fill(); }
  drawImg(ctx, 'bone', cx + 8, b.y - 8 + Math.sin(S.time * 3) * 2, 34, 34);
  drawFx2(ctx, 1, 3, cx - 24, b.y + 6 + Math.sin(S.time * 4) * 3, 0.42 * (0.85 + 0.15 * Math.sin(S.time * 6)), false, 0.9);
  drawProgressBar(ctx, cx, b.y - 26, b.progress);
  ctx.restore();
}
function drawSqueezeBlock(ctx, b, L) {
  const cx = b.cx, top = b.y, bottom = GY;
  ctx.save();
  if (b.opened) {
    // bent bars either side of a clear opening
    const col = L.theme === 'city' || L.theme === 'kennel' ? '#aeb8c6' : '#9b8a72';
    ctx.strokeStyle = '#22303c'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    for (const [ox, bend] of [[-20, -30], [-8, -16], [8, 16], [20, 30]]) { ctx.beginPath(); ctx.moveTo(cx + ox * 0.5, bottom - 4); ctx.quadraticCurveTo(cx + ox * 0.8, bottom - 28, cx + bend, bottom - 42); ctx.stroke(); }
    ctx.strokeStyle = col; ctx.lineWidth = 6;
    for (const [ox, bend] of [[-20, -30], [-8, -16], [8, 16], [20, 30]]) { ctx.beginPath(); ctx.moveTo(cx + ox * 0.5, bottom - 4); ctx.quadraticCurveTo(cx + ox * 0.8, bottom - 28, cx + bend, bottom - 42); ctx.stroke(); }
    ctx.restore(); return;
  }
  // fence panel with narrow squeeze gap at the bottom
  ctx.fillStyle = 'rgba(28,42,54,.45)'; ctx.fillRect(b.x - 16, top, b.w + 32, b.h);
  ctx.strokeStyle = '#22303c'; ctx.lineWidth = 8; ctx.strokeRect(b.x - 14, top + 2, b.w + 28, b.h - 4);
  ctx.strokeStyle = '#9aa8b4'; ctx.lineWidth = 4;
  for (let gy = top + 16; gy < bottom - 44; gy += 22) { ctx.beginPath(); ctx.moveTo(b.x - 14, gy); ctx.lineTo(b.x + b.w + 14, gy); ctx.stroke(); }
  for (let gx = b.x - 14; gx <= b.x + b.w + 14; gx += 20) { ctx.beginPath(); ctx.moveTo(gx, top + 4); ctx.lineTo(gx, bottom - 44); ctx.stroke(); }
  // gap frame at the bottom
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 4; ctx.setLineDash([8, 5]); ctx.beginPath(); ctx.moveTo(cx - 26, bottom - 42); ctx.lineTo(cx - 26, bottom); ctx.moveTo(cx + 26, bottom - 42); ctx.lineTo(cx + 26, bottom); ctx.stroke(); ctx.setLineDash([]);
  drawImg(ctx, 'paw_print_gold', cx - 15, bottom - 90 + Math.sin(S.time * 3) * 3, 30, 30);
  drawProgressBar(ctx, cx, top - 24, b.progress);
  ctx.restore();
}
function drawGateBlock(ctx, b, L) {
  const cx = b.cx, top = b.y, bottom = GY;
  const isBoss = b.kind === 'gate_boss', isKey = b.kind === 'gate_key';
  ctx.save();
  if (b.opened) {
    ctx.globalAlpha = 0.35;
    drawProp(ctx, 'kennel_bars', cx, bottom, 0.82, { alpha: 0.8 });
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,209,102,.14)'; ctx.fillRect(cx - 8, top, 16, b.h);
    ctx.restore(); return;
  }
  ctx.fillStyle = isBoss ? 'rgba(90,24,30,.38)' : 'rgba(30,42,54,.55)'; ctx.fillRect(b.x - 20, top, b.w + 40, b.h);
  ctx.fillStyle = '#5a6875'; ctx.strokeStyle = '#1c2732'; ctx.lineWidth = 4;
  rr(ctx, b.x - 22, top - 2, b.w + 44, 22, 7); ctx.fill(); ctx.stroke();
  rr(ctx, b.x - 22, bottom - 20, b.w + 44, 22, 7); ctx.fill(); ctx.stroke();
  for (let i = 0; i <= 3; i++) {
    const bx = b.x - 12 + (b.w + 24) * i / 3;
    ctx.strokeStyle = '#1e2933'; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(bx, top + 12); ctx.lineTo(bx, bottom - 12); ctx.stroke();
    ctx.strokeStyle = isBoss ? '#b9c6d2' : '#cfd8dc'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(bx, top + 12); ctx.lineTo(bx, bottom - 12); ctx.stroke();
  }
  // padlock
  ctx.fillStyle = isBoss ? '#e63946' : '#f2c14e'; ctx.strokeStyle = '#22303c'; ctx.lineWidth = 4;
  rr(ctx, cx - 22, bottom - 122, 44, 38, 8); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, bottom - 122, 15, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#22303c'; ctx.beginPath(); ctx.arc(cx, bottom - 104, 5, 0, TAU); ctx.fill(); ctx.fillRect(cx - 2.5, bottom - 104, 5, 11);
  if (isBoss) {
    drawImg(ctx, 'warden_angry', cx - 26, top - 54, 52, 52);
  } else {
    drawFx2(ctx, 1, 3, cx, top - 20 + Math.sin(S.time * 4) * 3, 0.48, false, 0.9);
  }
  ctx.restore();
}
function fitText(ctx, text, maxW, startSize, weight) {
  let size = startSize;
  while (size > 11) { ctx.font = `${weight || 800} ${size}px ${FONT}`; if (ctx.measureText(text).width <= maxW) break; size -= 0.7; }
  return size;
}
function localizeSign(text) {
  if (!S.touchMode) return text;
  return text
    .replace('Move: A / D or ← / →', 'Use ◀ ▶ to move').replace('Jump: SPACE', 'JUMP to leap')
    .replace('Crouch: S or ↓', 'Hold SNEAK to crouch').replace('Bark: F', 'Tap BARK')
    .replace('Hold E', 'Hold DIG / SQUEEZE').replace('F: bark', 'BARK: stun')
    .replace('Hold Jump', 'Hold JUMP');
}
function drawSigns(L) {
  const ctx = $('game').getContext('2d');
  for (const sg of L.signs) {
    if (sg.x < S.cam.x - 300 || sg.x > S.cam.x + W + 300) continue;
    ctx.save(); ctx.font = `800 16px ${FONT}`;
    const txt = localizeSign(sg.text);
    const size = fitText(ctx, txt, 360, 16, 800);
    ctx.font = `800 ${size}px ${FONT}`;
    const tw = ctx.measureText(txt).width + 30, bx = sg.x - tw / 2, by = sg.y, bh = 38;
    ctx.fillStyle = '#5a3f2a'; ctx.strokeStyle = '#22303c'; ctx.lineWidth = 4; ctx.fillRect(sg.x - 5, by + bh - 2, 10, GY - by - bh + 2); ctx.strokeRect(sg.x - 5, by + bh - 2, 10, GY - by - bh + 2);
    rr(ctx, bx, by, tw, bh, 9); ctx.fillStyle = 'rgba(18,32,46,.93)'; ctx.fill(); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#fff3d0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, sg.x, by + bh / 2 + 1);
    ctx.restore();
  }
}
function drawScent(L) {
  const ctx = $('game').getContext('2d');
  L.scent.forEach((m, i) => {
    if (m.x < S.cam.x - 60 || m.x > S.cam.x + W + 60) return;
    const pulse = 0.5 + 0.22 * Math.sin(S.time * 2.6 - i * 0.55);
    ctx.save(); ctx.globalAlpha = pulse; ctx.translate(m.x, m.y - 20 + Math.sin(S.time * 2.2 - i * 0.5) * 3); ctx.rotate((i % 2 ? 1 : -1) * 0.18);
    ctx.drawImage(IMG.paw_print, -15, -15, 30, 30); ctx.restore();
  });
}
function drawCheckpoints(L) {
  const ctx = $('game').getContext('2d');
  L.checkpoints.forEach(cp => {
    if (cp.x < S.cam.x - 200 || cp.x > S.cam.x + W + 200) return;
    if (cp.active) {
      const g = ctx.createRadialGradient(cp.x, cp.y - 80, 10, cp.x, cp.y - 80, 115); g.addColorStop(0, 'rgba(255,209,102,.28)'); g.addColorStop(1, 'rgba(255,209,102,0)');
      ctx.fillStyle = g; ctx.fillRect(cp.x - 120, cp.y - 200, 240, 220);
    }
    // Custom checkpoint flag with a paw print (no stray HOME sign text in every world).
    const wave = Math.sin(S.time * 3 + cp.x * 0.01) * 4;
    ctx.save(); ctx.translate(cp.x, cp.y);
    ctx.strokeStyle = '#1f1a16'; ctx.lineWidth = 4; ctx.fillStyle = '#6b4e36';
    rr(ctx, -5, -136, 10, 136, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4a3626'; ctx.beginPath(); ctx.ellipse(0, 0, 20, 5, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(5, -130); ctx.quadraticCurveTo(40, -132 + wave, 76 + wave, -112); ctx.quadraticCurveTo(40, -100 - wave, 5, -88); ctx.closePath();
    ctx.fillStyle = cp.active ? '#ffd166' : '#a9b8c6'; ctx.fill(); ctx.strokeStyle = '#22303c'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.save(); ctx.globalAlpha = 0.9; ctx.drawImage(IMG.paw_print, 24, -122 + wave * 0.4, 26, 26); ctx.restore();
    if (cp.active) { ctx.fillStyle = '#fff3d0'; for (let k = 0; k < 3; k++) { const a = S.time * 2 + k * 2.1; ctx.beginPath(); ctx.arc(62 + Math.cos(a) * 9, -138 + Math.sin(a) * 7, 2.6, 0, TAU); ctx.fill(); } }
    ctx.restore();
  });
}
function drawItems(L) {
  const ctx = $('game').getContext('2d');
  for (const it of L.items) {
    if (it.taken || it.x < S.cam.x - 70 || it.x > S.cam.x + W + 70) continue;
    const bob = Math.sin(S.time * 3.2 + it.phase) * 5, y = it.y + bob;
    const im = IMG[it.img]; if (!im) continue;
    // soft halo for special pickups
    if (it.kind === 'gold' || it.kind === 'key' || it.kind === 'sausage' || it.kind === 'heart') {
      const g = ctx.createRadialGradient(it.x, y, 4, it.x, y, 42); g.addColorStop(0, 'rgba(255,225,140,.45)'); g.addColorStop(1, 'rgba(255,225,140,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(it.x, y, 42, 0, TAU); ctx.fill();
    }
    let maxSize = it.kind === 'toy' ? 44 : (it.kind === 'key' || it.kind === 'gold' ? 52 : 44);
    if (it.kind === 'toy' && it.img === 'lost_toy_ball') maxSize = 44;
    if (it.kind === 'key' || it.kind === 'gold') maxSize = 50 * (1 + Math.sin(S.time * 4 + it.phase) * 0.04);
    const sc = Math.min(maxSize / im.width, maxSize / im.height);
    const w = im.width * sc, h = im.height * sc;
    ctx.save(); ctx.translate(it.x, y); ctx.rotate(Math.sin(S.time * 2 + it.phase) * 0.06);
    ctx.drawImage(im, -w / 2, -h / 2, w, h); ctx.restore();
  }
}
function drawTraps(L) {
  const ctx = $('game').getContext('2d');
  for (const t of L.traps) {
    if (t.x < S.cam.x - 80 || t.x > S.cam.x + W + 80) continue;
    ctx.save(); ctx.translate(t.x, t.y);
    if (t.kind === 'snap') {
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(0, 0, 34, 6, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#22303c'; ctx.lineWidth = 5; ctx.fillStyle = '#9aa8b4';
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(s * 17, -7, 19, 12, s * -0.3, Math.PI, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#e8eef4';
        for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(s * (5 + k * 9), -14); ctx.lineTo(s * (8 + k * 9), -25); ctx.lineTo(s * (13 + k * 9), -14); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#22303c'; ctx.lineWidth = 2; ctx.stroke(); }
        ctx.fillStyle = '#9aa8b4'; ctx.strokeStyle = '#22303c'; ctx.lineWidth = 5;
      }
      ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(0, -5, 5, 0, TAU); ctx.fill(); ctx.strokeStyle = '#22303c'; ctx.lineWidth = 2; ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(0, 0, 32, 5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#7f5539'; rr(ctx, -28, -7, 56, 8, 3); ctx.fill(); ctx.strokeStyle = '#3d2a1c'; ctx.lineWidth = 3; ctx.stroke();
      for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.moveTo(-24 + k * 11, -6); ctx.lineTo(-18 + k * 11, -24 - (k % 2) * 5); ctx.lineTo(-11 + k * 11, -6); ctx.closePath(); ctx.fillStyle = '#a8c686'; ctx.fill(); ctx.strokeStyle = '#3d5a2c'; ctx.lineWidth = 2.5; ctx.stroke(); }
    }
    ctx.restore();
  }
}
function drawCars(L) {
  const ctx = $('game').getContext('2d');
  const colors = ['#e63946', '#f4a261', '#2a9d8f', '#e9c46a'];
  L.cars.forEach((c, idx) => {
    if (!c.active) return;
    if (c.x < S.cam.x - 200 || c.x > S.cam.x + W + 200) return;
    ctx.save(); ctx.translate(c.x, c.y);
    if (c.dir < 0) ctx.scale(-1, 1);
    const col = colors[idx % colors.length];
    // Geometry is only 54px tall so the drawing matches the car hitbox.
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(0, -3, 88, 8, 0, 0, TAU); ctx.fill();
    // headlight beam
    const g = ctx.createLinearGradient(84, -26, 210, -16); g.addColorStop(0, 'rgba(255,240,180,.35)'); g.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(82, -30); ctx.lineTo(225, -44); ctx.lineTo(225, 0); ctx.lineTo(82, -10); ctx.closePath(); ctx.fill();
    // wheels sit under the low body
    for (const wx of [-52, 50]) { ctx.fillStyle = '#1b232c'; ctx.beginPath(); ctx.arc(wx, -13, 14, 0, TAU); ctx.fill(); ctx.strokeStyle = '#0c1218'; ctx.lineWidth = 3; ctx.stroke(); ctx.fillStyle = '#aeb8c6'; ctx.beginPath(); ctx.arc(wx, -13, 6, 0, TAU); ctx.fill(); }
    // body + cabin (roof top is exactly 54px above the road)
    ctx.fillStyle = col; ctx.strokeStyle = '#1a2530'; ctx.lineWidth = 3.5;
    rr(ctx, -84, -32, 168, 26, 10); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-46, -30); ctx.quadraticCurveTo(-32, -52, 4, -52); ctx.quadraticCurveTo(36, -52, 52, -30); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#bfe3f2'; ctx.beginPath(); ctx.moveTo(-34, -31); ctx.quadraticCurveTo(-24, -48, 2, -48); ctx.quadraticCurveTo(24, -48, 38, -31); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#22303c'; ctx.lineWidth = 2.5; ctx.stroke();
    // driver silhouette
    ctx.fillStyle = '#2b3a48'; ctx.beginPath(); ctx.arc(4, -39, 5.5, 0, TAU); ctx.fill(); rr(ctx, -5, -34, 20, 7, 3); ctx.fill();
    ctx.beginPath(); ctx.moveTo(2, -48); ctx.lineTo(2, -31); ctx.stroke();
    // lights
    ctx.fillStyle = '#fff3b0'; rr(ctx, 72, -27, 11, 9, 3); ctx.fill(); ctx.strokeStyle = '#22303c'; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.fillStyle = '#ff6b6b'; rr(ctx, -85, -27, 8, 9, 3); ctx.fill(); ctx.stroke();
    ctx.restore();
    // honk mark above car when player is near
    const ahead = (S.p.x - c.x) * c.dir;
    if (ahead > -40 && ahead < 450) drawFx2(ctx, 1, 0, c.x + c.dir * 30, c.y - 82 + Math.sin(S.time * 12) * 2, 0.42, false, 0.85);
  });
}

/* ---------- player sprite with damage tiers ---------- */
function pickApolloFrame(p) {
  let row = 0, col = 0, base = true, sheet = 'apollo_sheet';
  if (p.hurtAnim > 0 || p.dead) { row = 5; col = (p.hurtAnim > 0.26 ? 0 : 1); }
  else if (p.actionLock) { row = 4; col = Math.floor(p.animT * (p.actionKind === 'dig' ? 17 : 13)) % 2; }
  else if (p.crouching) { row = 4; col = Math.abs(p.vx) > 20 ? (Math.floor(p.animT * 9) % 2) : 0; }
  else if (p.barkAnim > 0) { row = 3; col = clamp(Math.floor((0.36 - p.barkAnim) / 0.36 * 3), 0, 2); }
  else if (!p.onGround) { row = 2; col = p.vy < -210 ? 1 : (p.vy < 130 ? 2 : 3); }
  else if (Math.abs(p.vx) > 30) { row = 1; col = Math.floor(p.animT * 12) % 6; }
  else { row = 0; col = Math.floor(p.animT * 4) % 4; }
  return { sheet, row, col, base };
}
function drawPlayer(ctx) {
  const p = S.p, L = S.L; if (!p) return;
  const tier = healthTier(p.health, p.maxHealth);
  const fr = pickApolloFrame(p);
  let alpha = 1;
  if (p.invuln > 0.05 && S.state === 'playing' && p.hitFlash <= 0) alpha = (Math.floor(S.time * 24) % 2 === 0) ? 0.55 : 1;
  if (p.dead) alpha = 0.45;
  // Shadow stays on the ground / platform under Apollo and shrinks with height.
  let shadowY = p.y, best = Infinity;
  for (const r of L.platforms) {
    if (p.x < r.x - 8 || p.x > r.x + r.w + 8) continue;
    if (r.y >= p.y - 2 && r.y < best) { best = r.y; shadowY = r.y; }
  }
  const air = clamp((shadowY - p.y) / 230, 0, 1);
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${0.26 - air * 0.14})`;
  ctx.beginPath(); ctx.ellipse(p.x, shadowY + 2, 30 - air * 10, 7 - air * 2.2, 0, 0, TAU); ctx.fill();
  // critical sweat drop icon
  if (tier.tier === 4 && !p.dead) drawFx2(ctx, 0, 1, p.x + 26, p.y - 88 + Math.sin(S.time * 5) * 3, 0.42, false, 0.9);
  // action bob makes digging / squeezing read as an animation, not a static pose
  const bob = p.actionLock ? Math.sin(p.animT * (p.actionKind === 'dig' ? 26 : 19)) * 2.2 : 0;
  const SC = 0.68, ay = p.y + bob;
  // choose world sheet: clean or damage row for idle/run; overlay for all other poses
  if (fr.sheet === 'apollo_sheet' && (fr.row === 0 || fr.row === 1) && tier.spriteRow >= 0 && !p.dead) {
    const drow = tier.spriteRow;
    const dcol = fr.row === 0 ? (fr.col % 4) : (4 + (fr.col % 6));
    drawSheet(ctx, 'apollo_damage_sheet', 176, 144, drow, dcol, 80, 130, p.x, ay, SC, p.facing < 0, alpha);
  } else {
    drawSheet(ctx, 'apollo_sheet', 176, 144, fr.row, fr.col, 80, 130, p.x, ay, SC, p.facing < 0, alpha);
    if (tier.spriteRow >= 0 && fr.row !== 5) {
      const ocol = (fr.row === 1 ? 4 + (fr.col % 6) : (fr.col % 10));
      ctx.save(); ctx.globalAlpha = alpha;
      drawSheet(ctx, 'apollo_damage_overlay_sheet', 176, 144, tier.spriteRow, ocol, 80, 130, p.x, ay, SC, p.facing < 0, 1);
      ctx.restore();
    }
  }
  if (p.actionLock) drawFx2(ctx, p.actionKind === 'dig' ? 0 : 1, p.actionKind === 'dig' ? 1 : 3, p.x + p.facing * 24, p.y - 16 + Math.sin(p.animT * 22) * 3, 0.36, false, 0.78);
  ctx.restore();
}

/* ---------- enemies ---------- */
function drawEnemies(L) {
  const ctx = $('game').getContext('2d'), t = S.time;
  for (const w of L.wardens) {
    if (w.x < S.cam.x - 200 || w.x > S.cam.x + W + 200) continue;
    const flip = w.dir < 0;
    ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.24)'; ctx.beginPath(); ctx.ellipse(w.x, w.y + 2, 32, 8, 0, 0, TAU); ctx.fill(); ctx.restore();
    if (w.state === 'stunned') {
      const col = Math.floor(t * 6 + w.x * 0.01) % 2;
      drawSheet(ctx, 'warden_hurt_sheet', 248, 260, 0, col, 50, 238, w.x, w.y, 0.86, flip, 1);
      drawFx2(ctx, 1, 1, w.x + 22, w.y - 108 + Math.sin(t * 4) * 4, 0.5, false, 0.95);
    } else if (w.state === 'windup') drawSheet(ctx, 'warden_sheet', 248, 260, 3, 0, 50, 238, w.x, w.y, 0.86, flip, 1);
    else if (w.state === 'swing') drawSheet(ctx, 'warden_sheet', 248, 260, 3, 1, 50, 238, w.x, w.y, 0.86, flip, 1);
    else if (w.state === 'recover') drawSheet(ctx, 'warden_sheet', 248, 260, 3, 2, 50, 238, w.x, w.y, 0.86, flip, 1);
    else if (w.state === 'chase') drawSheet(ctx, 'warden_sheet', 248, 260, 2, Math.floor(t * 12) % 4, 50, 238, w.x, w.y, 0.86, flip, 1);
    else drawSheet(ctx, 'warden_sheet', 248, 260, 1, Math.floor(t * 8) % 4, 50, 238, w.x, w.y, 0.86, flip, 1);
    // readable state icon
    if (w.state === 'chase' || w.state === 'windup' || w.state === 'swing') drawFx2(ctx, 1, 0, w.x, w.y - 122 + Math.sin(t * 10) * 3, 0.52, false, 1);
    else if (w.state === 'recover') drawFx2(ctx, 0, 3, w.x + 10, w.y - 118, 0.45, false, 0.9);
    else if (w.state === 'stunned') { /* Zzz already */ }
  }
  for (const g of L.guards) {
    if (g.fled || g.x < S.cam.x - 180 || g.x > S.cam.x + W + 180) continue;
    const flip = g.dir < 0;
    ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(g.x, g.y + 2, 26, 6, 0, 0, TAU); ctx.fill(); ctx.restore();
    if (g.defeated) drawSheet(ctx, 'guard_hurt_sheet', 192, 140, 0, 2, 84, 124, g.x, g.y, 0.92, flip, 1);
    else if (g.state === 'stunned') {
      drawSheet(ctx, 'guard_hurt_sheet', 192, 140, 0, 1, 84, 124, g.x, g.y, 0.92, flip, 1);
      drawFx2(ctx, 1, 1, g.x + 18, g.y - 84 + Math.sin(t * 4) * 3, 0.46, false, 0.95);
    } else {
      let col = Math.floor(t * 8 + g.x * 0.01) % 2, row = 3;
      if (g.state === 'chase') { row = 1; col = Math.floor(t * 11) % 2; drawFx2(ctx, 1, 0, g.x, g.y - 94 + Math.sin(t * 10) * 3, 0.48, false, 1); }
      drawSheet(ctx, 'pound_dogs_sheet', 192, 140, row, col, 84, 124, g.x, g.y, 0.92, flip, 1);
    }
  }
}
function drawBoss(ctx) {
  const L = S.L, b = L.boss; if (!b) return;
  const t = S.time; if (!b.active && b.state === 'waiting') {
    // waiting at the gate: idle stance, facing left
    if (b.x > S.cam.x - 220 && b.x < S.cam.x + W + 220) {
      ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.26)'; ctx.beginPath(); ctx.ellipse(b.x, b.y + 3, 40, 9, 0, 0, TAU); ctx.fill(); ctx.restore();
      drawSheet(ctx, 'warden_sheet', 248, 260, 0, Math.floor(t * 2) % 2, 50, 238, b.x, b.y, 1.06, true, 1);
    }
    return;
  }
  if (b.x < S.cam.x - 280 || b.x > S.cam.x + W + 280) return;
  const flip = b.dir < 0;
  const sc = 1.06;
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(b.x, b.y + 3, 42, 9, 0, 0, TAU); ctx.fill(); ctx.restore();
  if (b.defeated) {
    drawSheet(ctx, 'warden_hurt_sheet', 248, 260, 1, 0, 50, 238, b.x, b.y, sc, flip, 1);
    drawFx2(ctx, 1, 1, b.x - 26, b.y - 118, 0.5, false, 0.9);
    if (b.speech > 0) {
      const fade = clamp(b.speech / 0.6, 0, 1);
      ctx.save(); ctx.globalAlpha = fade;
      drawSpeech(ctx, b.x - 10, b.y - 310 + Math.sin(t * 2) * 2, 236, ['Well... go home, Apollo.'], b.x + 6);
      ctx.restore();
    }
    return;
  }
  if (b.state === 'intro') {
    drawSheet(ctx, 'warden_sheet', 248, 260, 0, Math.floor(t * 3) % 2, 50, 238, b.x, b.y, sc, flip, 1);
  } else if (b.state === 'stunned') {
    const col = Math.floor(t * 6) % 2;
    drawSheet(ctx, 'warden_hurt_sheet', 248, 260, 0, col, 50, 238, b.x, b.y, sc, flip, 1);
    drawFx2(ctx, 1, 1, b.x + (flip ? 24 : -24), b.y - 124 + Math.sin(t * 4) * 4, 0.55, false, 0.95);
  } else if (b.state === 'windup') {
    drawSheet(ctx, 'warden_sheet', 248, 260, 3, 0, 50, 238, b.x, b.y, sc, flip, 1);
    drawFx2(ctx, 1, 0, b.x, b.y - 134 + Math.sin(t * 11) * 3, 0.64, false, 1);
  } else if (b.state === 'swing') {
    drawSheet(ctx, 'warden_sheet', 248, 260, 3, 1, 50, 238, b.x, b.y, sc, flip, 1);
    drawFx2(ctx, 2, 0, b.x + b.dir * 70, b.y - 88, 0.65, b.dir < 0, 0.85);
  } else if (b.state === 'recover') {
    drawSheet(ctx, 'warden_sheet', 248, 260, 3, 2, 50, 238, b.x, b.y, sc, flip, 1);
    // clear BARK! window
    ctx.save(); ctx.globalAlpha = 0.72 + 0.28 * Math.sin(t * 14);
    drawFx2(ctx, 1, 0, b.x + 4, b.y - 136, 0.62, false, 1); ctx.restore();
    textOutlined(ctx, 'BARK NOW!', b.x, b.y - 246, 22, '#ffd166', '#1a2530', 'center', 900, 5);
  } else {
    drawSheet(ctx, 'warden_sheet', 248, 260, 1, Math.floor(t * (b.phase === 3 ? 11 : 8)) % 4, 50, 238, b.x, b.y, sc, flip, 1);
  }
}

/* ---------- effects / popups / prompts ---------- */
function drawEffects(ctx) {
  for (const e of S.effects) {
    const k = clamp(e.t / e.dur, 0, 1), alpha = e.alpha * (1 - Math.pow(k, 3));
    if (e.kind === 'sheet') {
      const frames = (e.row === 2 || e.row === 4) ? 3 : 4;
      const col = e.loop ? Math.floor(e.t * 9) % frames : Math.min(frames - 1, Math.floor(k * frames));
      drawFx(ctx, e.row, col, e.x, e.y, e.scale, e.flip, alpha);
    } else if (e.kind === 'fx2') {
      const sc = e.scale * (1 + 0.25 * Math.sin(k * Math.PI));
      if (e.spin) { ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.spin * e.t * 8); drawFx2(ctx, e.row, e.col, 0, 0, sc, e.flip, alpha); ctx.restore(); }
      else drawFx2(ctx, e.row, e.col, e.x, e.y, sc, e.flip, alpha);
    }
  }
}
function drawPopups(ctx) {
  for (const q of S.popups) {
    const a = q.t > q.dur * 0.65 ? clamp((q.dur - q.t) / (q.dur * 0.35), 0, 1) : 1;
    ctx.save(); ctx.globalAlpha = a;
    textOutlined(ctx, q.text, q.x, q.y, q.size, q.color, '#16222e', 'center', 900, Math.max(4, q.size * 0.2));
    ctx.restore();
  }
}
function drawPromptBubble(ctx, text, x, y, color) {
  ctx.save(); ctx.font = `800 19px ${FONT}`;
  const tw = ctx.measureText(text).width + 30, bx = x - tw / 2, by = y - 24 + Math.sin(S.time * 4) * 2;
  rr(ctx, bx, by, tw, 36, 12); ctx.fillStyle = 'rgba(13,25,38,.92)'; ctx.fill(); ctx.strokeStyle = color || '#ffd166'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = color || '#ffe9b8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, by + 19);
  ctx.beginPath(); ctx.moveTo(x - 8, by + 35); ctx.lineTo(x, by + 47); ctx.lineTo(x + 8, by + 35); ctx.closePath(); ctx.fillStyle = 'rgba(13,25,38,.92)'; ctx.fill();
  ctx.restore();
}
function drawPrompts(L) {
  const ctx = $('game').getContext('2d'), p = S.p;
  for (const b of L.blocks) {
    if (b.opened) continue;
    const cxb = b.cx;
    if (Math.abs(p.x - cxb) > 135) continue;
    const y = b.y - 34;
    if (b.kind === 'dig') {
      drawPromptBubble(ctx, p.actionLock ? 'Digging...' : (S.touchMode ? 'Hold DIG / SQUEEZE' : '[E] Hold to dig'), cxb, y, '#ffd166');
      if (b.progress > 0) drawProgressBar(ctx, cxb, b.y - 20, b.progress, 110);
    } else if (b.kind === 'squeeze') {
      drawPromptBubble(ctx, p.actionLock ? 'Squeezing...' : (S.touchMode ? 'Hold DIG / SQUEEZE' : '[E] Hold to squeeze'), cxb, y, '#ffd166');
    } else if (b.kind === 'gate_key') {
      if (S.dynBlockPrompt) drawPromptBubble(ctx, S.dynBlockPrompt, cxb, Math.min(y, GY - 250), '#ffd166');
    } else if (b.kind === 'gate_boss' && L.boss && L.boss.active && !L.boss.defeated) {
      drawPromptBubble(ctx, 'Defeat the Warden to open the gate', cxb, y, '#ffb3b3');
    }
  }
}

/* ---------- foreground, lighting, HUD ---------- */
function drawForeground(L) {
  const ctx = $('game').getContext('2d'), cx = S.cam.x, theme = L.theme;
  ctx.save();
  // foreground grass / reeds / bollards with slight parallax (bottom strip only)
  if (theme === 'park' || theme === 'neighborhood' || theme === 'yard') {
    const col = theme === 'park' ? '#1f513d' : (theme === 'neighborhood' ? '#385a36' : '#4e5b3b');
    ctx.fillStyle = col; ctx.globalAlpha = 0.8;
    // World-indexed tufts: each tuft keeps its own shape and position as the
    // camera scrolls, and tufts are skipped over pits / water.
    const cell = 150, par = 1.12;
    const first = Math.floor((cx * par - 80) / cell);
    for (let n = first; n < first + 12; n++) {
      const frac = ((n * 53) % 40 + 40) % 40, wx = n * cell + frac, sx = wx - cx * par;
      const h = 18 + (((n * 37) % 15) + 15) % 15;
      const approxWorldX = sx + cx * 1.0;
      if (L.pits.some(p => approxWorldX > p.x1 - 12 && approxWorldX < p.x2 + 42)) continue;
      ctx.beginPath(); ctx.moveTo(sx - 12, H); ctx.quadraticCurveTo(sx - 18, H - h, sx - 24, H - h - 8); ctx.quadraticCurveTo(sx - 8, H - h + 4, sx - 4, H); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(sx, H); ctx.quadraticCurveTo(sx + 4, H - h - 4, sx + 12, H - h - 14); ctx.quadraticCurveTo(sx + 14, H - h, sx + 10, H); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(sx + 6, H); ctx.quadraticCurveTo(sx + 20, H - h, sx + 30, H - h - 4); ctx.quadraticCurveTo(sx + 24, H - 4, sx + 18, H); ctx.closePath(); ctx.fill();
      if (theme === 'park' && n % 3 === 0) { ctx.fillStyle = n % 2 ? '#ffd166' : '#ef476f'; ctx.beginPath(); ctx.arc(sx + 12, H - h - 12, 4, 0, TAU); ctx.fill(); ctx.fillStyle = col; }
      if (theme === 'neighborhood' && n % 2 === 0) { ctx.fillStyle = '#ffe9b8'; ctx.beginPath(); ctx.arc(sx - 22, H - h - 6, 3.5, 0, TAU); ctx.fill(); ctx.fillStyle = col; }
    }
  } else if (theme === 'city') {
    ctx.globalAlpha = 0.7;
    const start = Math.floor((cx * 1.14) / 320) * 320;
    for (let i = -1; i < 6; i++) {
      const wx = start + i * 320 + 60, sx = wx - cx * 1.14;
      ctx.fillStyle = '#16222e'; rr(ctx, sx - 9, H - 36, 18, 38, 5); ctx.fill();
      ctx.fillStyle = '#3b4d5d'; rr(ctx, sx - 13, H - 42, 26, 10, 4); ctx.fill();
      ctx.fillStyle = '#ffd166'; ctx.fillRect(sx - 4, H - 30, 8, 4);
    }
  } else {
    ctx.globalAlpha = 0.5; ctx.fillStyle = '#0c131b';
    ctx.fillRect(0, H - 18, W, 18);
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#aeb8c6';
    const start = Math.floor((cx * 1.1) / 260) * 260;
    for (let i = -1; i < 7; i++) { const sx = start + i * 260 - cx * 1.1; ctx.fillRect(sx, H - 34, 10, 34); ctx.beginPath(); ctx.arc(sx + 5, H - 36, 8, 0, TAU); ctx.fill(); }
  }
  ctx.restore();
  // vignette + level mood tint
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.38, W / 2, H / 2, H * 0.82);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,8,14,.44)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (L.light && L.light.tint) { ctx.fillStyle = L.light.tint; ctx.fillRect(0, 0, W, H); }
  if (L.theme === 'neighborhood') {
    const g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(255,170,70,.08)'); g.addColorStop(0.5, 'rgba(255,210,130,.02)'); g.addColorStop(1, 'rgba(255,150,60,.12)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
}
function drawToyIcon(ctx, x, y, s) {
  ctx.save(); ctx.translate(x + s / 2, y + s / 2);
  const r = s / 2;
  ctx.fillStyle = '#ffd166'; ctx.strokeStyle = '#22303c'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, r - 1.5, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#fff8ec'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(-r * 0.75, 0, r * 0.95, -0.75, 0.75); ctx.stroke();
  ctx.beginPath(); ctx.arc(r * 0.75, 0, r * 0.95, Math.PI - 0.75, Math.PI + 0.75); ctx.stroke();
  ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawHud(ctx) {
  const L = S.L, p = S.p; if (!L || !p) return;
  const tier = healthTier(p.health, p.maxHealth), st = S.levelStats;
  // --- main HUD panel ---
  ctx.save();
  rr(ctx, 6, 5, 704, 110, 16); ctx.fillStyle = 'rgba(11,22,34,.82)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,232,170,.65)'; ctx.lineWidth = 2.5; ctx.stroke();
  // portrait frame + damage portrait (shakes on hit)
  const shake = p.hitFlash > 0 ? (p.hitFlash / 0.45) : 0;
  const px = 14 + (shake ? rnd(-5, 5) * shake : 0), py = 12 + (shake ? rnd(-4, 4) * shake : 0);
  rr(ctx, px - 2, py - 2, 98, 96, 14); ctx.fillStyle = '#0c1a28'; ctx.fill(); ctx.strokeStyle = shake > 0 ? '#ff6b6b' : '#ffd166'; ctx.lineWidth = 4; ctx.stroke();
  ctx.save(); rr(ctx, px + 2, py + 2, 90, 88, 10); ctx.clip();
  const pg = ctx.createLinearGradient(0, py, 0, py + 96); pg.addColorStop(0, tier.tier >= 3 ? '#43222a' : '#1d4056'); pg.addColorStop(1, '#0d1a28'); ctx.fillStyle = pg; ctx.fillRect(px, py, 96, 96);
  const pim = IMG[tier.portrait];
  if (pim) ctx.drawImage(pim, px + 1 + (shake ? rnd(-4, 4) * shake : 0), py - 1 + (shake ? rnd(-4, 3) * shake : 0), 96, 96);
  if (shake > 0) { ctx.fillStyle = `rgba(255,70,70,${0.42 * shake})`; ctx.fillRect(px, py, 96, 96); }
  ctx.restore();
  // tier badge / tiny pips
  for (let i = 0; i < 5; i++) {
    ctx.beginPath(); ctx.arc(px + 10 + i * 10, py + 100 - 6, 3.2, 0, TAU);
    ctx.fillStyle = i < tier.tier ? '#ff6b6b' : 'rgba(255,255,255,.22)'; ctx.fill();
  }
  // name
  ctx.font = `800 12px ${FONT}`; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.fillStyle = '#ffe9b8'; ctx.fillText('APOLLO', 122, 16);
  ctx.fillStyle = '#9fdacf'; ctx.fillText('HP ' + Math.round(tier.pct) + '%', 190, 16);
  // Health bar: the frame art has green segments baked in, so every slot is
  // cleared to a dark empty cell first and only earned segments are drawn on top.
  const hx = 118, hy = 19, hs = 0.72;
  const frame = IMG.health_bar_frame; if (frame) ctx.drawImage(frame, hx, hy, 520 * hs, 84 * hs);
  // Clear the whole inner strip (removes every pixel of baked green + green rims).
  ctx.save(); rr(ctx, hx + 17 * hs, hy + 18 * hs, 489 * hs, 48 * hs, 4); ctx.fillStyle = '#111d29'; ctx.fill(); ctx.restore();
  const segCount = p.health > 0 ? Math.max(1, Math.ceil(tier.pct / 10 - 0.0001)) : 0;
  const seg = IMG[tier.seg];
  for (let i = 0; i < 10; i++) {
    const sx = hx + (29 + 46 * i) * hs, sy = hy + 28 * hs, sw = 36 * hs, sh = 27 * hs;
    ctx.save(); rr(ctx, sx - 1, sy - 1, sw + 2, sh + 2, 2); ctx.fillStyle = '#111d29'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
    if (i < segCount && seg) {
      ctx.save(); ctx.beginPath(); ctx.rect(sx, sy, sw, sh); ctx.clip();
      ctx.drawImage(seg, 6, 6, 40, 40, sx, sy, sw, sh); ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(sx + 2, sy + 2, sw - 4, 2.5);
    }
  }
  // bones / toys / golden paws counters
  drawImg(ctx, 'bone', 486, 23, 32, 32);
  ctx.font = `900 16px ${FONT}`; ctx.fillStyle = '#fff3d0'; ctx.textAlign = 'left'; ctx.fillText('x' + st.bones + '/' + L.totals.bones, 520, 45);
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(524 + i * 12, 60, 3.6, 0, TAU); ctx.fillStyle = i < p.boneCharge ? '#ffd166' : 'rgba(255,255,255,.2)'; ctx.fill(); ctx.strokeStyle = 'rgba(15,24,34,.8)'; ctx.lineWidth = 1.4; ctx.stroke(); }
  drawToyIcon(ctx, 579, 29, 28);
  ctx.font = `900 16px ${FONT}`; ctx.fillStyle = '#fff3d0'; ctx.fillText(st.toys + '/' + L.totals.toys, 611, 45);
  drawImg(ctx, 'paw_print_gold', 646, 26, 29, 29);
  ctx.fillText(st.gold + '/' + L.totals.gold, 678, 45);
  // level + objective
  const obj = getObjective();
  ctx.font = `800 15px ${FONT}`; ctx.fillStyle = '#ffd166'; ctx.fillText(L.name, 120, 97);
  const nw = ctx.measureText(L.name).width;
  ctx.fillStyle = '#ffe9b8'; ctx.fillText('  ·  ' + obj, 120 + nw, 97);
  ctx.restore();
  // --- boss bar ---
  const b = L.boss;
  if (b && b.active && !b.defeated) {
    ctx.save();
    rr(ctx, 720, 72, 524, 70, 14); ctx.fillStyle = 'rgba(20,14,24,.86)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,170,150,.65)'; ctx.lineWidth = 2.5; ctx.stroke();
    const pim2 = IMG[b.hp <= 2 ? 'warden_hurt' : 'warden_angry'];
    rr(ctx, 727, 79, 56, 56, 12); ctx.fillStyle = '#301b25'; ctx.fill(); ctx.save(); ctx.beginPath(); ctx.rect(729, 81, 52, 52); ctx.clip(); if (pim2) ctx.drawImage(pim2, 723, 77, 64, 64); ctx.restore();
    ctx.font = `800 14px ${FONT}`; ctx.fillStyle = '#ffd9c9'; ctx.textAlign = 'left'; ctx.fillText('WARDEN GRIMSBY', 794, 91);
    ctx.font = `700 11px ${FONT}`; ctx.fillStyle = '#c7a8b5'; ctx.fillText(b.state === 'recover' ? 'NET DOWN — BARK NOW!' : (b.phase === 3 ? 'ENRAGED' : 'PHASE ' + b.phase), 1012, 91);
    const bw = 82, gap = 5, bx0 = 794, by0 = 100;
    for (let i = 0; i < b.maxHp; i++) {
      rr(ctx, bx0 + i * (bw + gap), by0, bw, 24, 6);
      ctx.fillStyle = '#231820'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1.5; ctx.stroke();
      if (i < b.hp) {
        const col = b.hp > 3 ? '#35d6a4' : (b.hp > 1 ? '#ffd166' : '#ff5a5a');
        rr(ctx, bx0 + i * (bw + gap) + 2, by0 + 2, bw - 4, 20, 4); ctx.fillStyle = col; ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.fillRect(bx0 + i * (bw + gap) + 6, by0 + 4, bw - 12, 4);
      }
    }
    ctx.restore();
  }
  // --- toasts ---
  S.toasts.forEach((tt, i) => {
    const k = tt.t / tt.dur, a = Math.min(1, k * 8) * Math.min(1, (1 - k) * 5);
    ctx.save(); ctx.globalAlpha = clamp(a, 0, 1);
    ctx.font = `800 20px ${FONT}`; ctx.textAlign = 'center';
    const tw = ctx.measureText(tt.text).width + 36, y = 150 + i * 40;
    rr(ctx, W / 2 - tw / 2, y - 26, tw, 36, 12); ctx.fillStyle = 'rgba(11,22,34,.86)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,220,150,.45)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = tt.color; ctx.textBaseline = 'middle'; ctx.fillText(tt.text, W / 2, y - 7);
    ctx.restore();
  });
}
function drawIntroTitle(L) {
  const t = S.introTimer; if (t <= 0 || S.introTimer === undefined) return;
  const ctx = $('game').getContext('2d');
  const total = 2.7, k = 1 - t / total;
  const a = clamp(k / 0.16, 0, 1) * clamp(t / 0.5, 0, 1); if (a <= 0.01) return;
  ctx.save(); ctx.globalAlpha = a;
  const g = ctx.createLinearGradient(0, 150, 0, 330); g.addColorStop(0, 'rgba(8,15,24,0)'); g.addColorStop(0.35, 'rgba(8,15,24,.7)'); g.addColorStop(0.7, 'rgba(8,15,24,.7)'); g.addColorStop(1, 'rgba(8,15,24,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 150, W, 180);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 22px ${FONT}`; ctx.fillStyle = '#9fdacf'; ctx.fillText(L.chapter.toUpperCase(), W / 2, 210);
  ctx.font = `900 62px ${FONT}`; ctx.lineJoin = 'round'; ctx.strokeStyle = '#16222e'; ctx.lineWidth = 10; ctx.strokeText(L.name, W / 2, 270); ctx.fillStyle = '#ffd166'; ctx.fillText(L.name, W / 2, 270);
  ctx.restore();
}
function drawVignettes(ctx) {
  const p = S.p; if (!p) return;
  const tier = healthTier(p.health, p.maxHealth);
  const flash = clamp(p.hitFlash / 0.45, 0, 1);
  if (tier.tier === 4 && !p.dead) drawImg(ctx, 'damage_vignette', 0, 0, W, H, 0.34 + 0.22 * Math.sin(S.time * 6.5));
  if (flash > 0) { drawImg(ctx, 'damage_vignette', 0, 0, W, H, 0.34 * flash); drawImg(ctx, 'damage_flash', 0, 0, W, H, 0.26 * flash); }
}
function drawVSIntro(b) {
  const ctx = $('game').getContext('2d'), t = S.time, rem = b.intro;
  ctx.save();
  ctx.fillStyle = 'rgba(5,10,18,.62)'; ctx.fillRect(0, 0, W, H);
  const slide = clamp((2.7 - rem) / 0.28, 0, 1);
  ctx.translate(W / 2, 290); const sc = 0.86 + 0.14 * slide; ctx.scale(sc, sc); ctx.translate(-W / 2, -290);
  const fx = 190, fy = 86, fw = 900, fh = 420;
  if (IMG.vs_frame) ctx.drawImage(IMG.vs_frame, fx, fy, fw, fh);
  // left slot: Apollo determined, right slot: Warden angry
  const slots = [{ img: IMG.apollo_expr_determined, x: fx + 190, y: fy + 198 }, { img: IMG.warden_angry, x: fx + 688, y: fy + 198 }];
  slots.forEach(s => {
    if (!s.img) return;
    ctx.save(); ctx.beginPath(); ctx.rect(s.x - 128, s.y - 128, 256, 256); ctx.clip();
    ctx.drawImage(s.img, s.x - 132, s.y - 132, 264, 264); ctx.restore();
  });
  ctx.font = `900 34px ${FONT}`; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#16222e'; ctx.lineWidth = 8;
  ctx.strokeText('APOLLO', fx + 190, fy + fh + 44); ctx.fillStyle = '#ffd166'; ctx.fillText('APOLLO', fx + 190, fy + fh + 44);
  ctx.strokeText('WARDEN GRIMSBY', fx + 688, fy + fh + 44); ctx.fillStyle = '#ff9b9b'; ctx.fillText('WARDEN GRIMSBY', fx + 688, fy + fh + 44);
  ctx.restore();
  // Title sits above the VS frame, with the HUD hidden during the intro.
  rr(ctx, W / 2 - 150, 24, 300, 40, 14); ctx.fillStyle = 'rgba(12,22,34,.92)'; ctx.fill(); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.5; ctx.stroke();
  textOutlined(ctx, 'FINAL SHOWDOWN', W / 2, 52, 23, '#ffd166', '#16222e', 'center', 900, 5);
}
function drawBarkWaves(ctx) {
  for (const w of S.waves) {
    const k = clamp(w.age / w.life, 0, 1), a = (1 - k) * 0.85;
    ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 5;
    const base = w.dir > 0 ? 0 : Math.PI, spread = 0.85;
    for (let ring = 0; ring < 2; ring++) {
      const r = 42 - ring * 16;
      ctx.beginPath(); ctx.arc(w.x - w.dir * ring * 14, w.y, r, base - spread, base + spread); ctx.stroke();
    }
    ctx.globalAlpha = a * 0.25; ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.moveTo(w.x - w.dir * 60, w.y); ctx.arc(w.x - w.dir * 60, w.y, 80, base - 0.55, base + 0.55); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
function drawBannerKO(ban) {
  const ctx = $('game').getContext('2d');
  const k = ban.t / ban.dur, pop = k < 0.16 ? 0.5 + (k / 0.16) * 0.62 : 1.12 - 0.12 * Math.min(1, (k - 0.16) / 0.12);
  const a = Math.min(1, k * 9) * Math.min(1, (1 - k) * 5);
  ctx.save(); ctx.globalAlpha = clamp(a, 0, 1); ctx.translate(W / 2, 300); ctx.scale(pop, pop); ctx.rotate(-0.035);
  if (IMG.ko_banner) ctx.drawImage(IMG.ko_banner, -300, -100, 600, 200);
  ctx.restore();
}
function drawGame() {
  const ctx = $('game').getContext('2d'), L = S.L; if (!L) return;
  ctx.clearRect(0, 0, W, H);
  const shakeX = S.cam.shake > 0 ? rnd(-1, 1) * S.cam.shake : 0, shakeY = S.cam.shake > 0 ? rnd(-1, 1) * S.cam.shake * 0.6 : 0;
  ctx.save(); ctx.translate(shakeX, shakeY);
  drawBackground(L);
  drawWeather(L, false);
  ctx.save(); ctx.translate(-S.cam.x, 0);
  drawPits(L);
  drawGoals(L);
  drawProps(L);
  drawPlatforms(L);
  drawBlocks(L);
  drawScent(L);
  drawCheckpoints(L);
  drawItems(L);
  drawSigns(L);
  drawTraps(L);
  drawCars(L);
  drawEnemies(L);
  drawBoss(ctx);
  drawBarkWaves(ctx);
  drawEffects(ctx);
  drawPlayer(ctx);
  drawPrompts(L);
  drawPopups(ctx);
  ctx.restore();
  drawForeground(L);
  drawBossDefeatFlash(ctx, L);
  drawVignettes(ctx);
  ctx.restore();
  // screen-space UI/banners. HUD is hidden under the VS card, complete and KO panels.
  const inBossIntro = !!(L.boss && L.boss.state === 'intro');
  if ((S.state === 'playing' || S.state === 'paused') && !inBossIntro) drawHud(ctx);
  if (!inBossIntro) drawIntroTitle(L);
  if (inBossIntro) drawVSIntro(L.boss);
  if (S.cam.shake > 0) { ctx.save(); ctx.globalAlpha = Math.min(0.25, S.cam.shake / 50); ctx.fillStyle = '#ff6b6b'; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  for (const ban of S.banners) if (ban.type === 'ko') drawBannerKO(ban);
  if (S.state === 'complete' || S.state === 'paused' || S.state === 'gameover') {
    // subtle darkening below overlays so text panels read cleanly
    ctx.save(); ctx.fillStyle = 'rgba(5,10,17,.25)'; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
}
function drawBossDefeatFlash(ctx, L) {
  const b = L.boss; if (!b || !b.defeated) return;
  if (b.defeatTimer < 1.1) { ctx.save(); ctx.globalAlpha = 0.35 * (1 - b.defeatTimer / 1.1); ctx.fillStyle = '#ffd166'; ctx.fillRect(0, 0, W, H); ctx.restore(); }
}

/* ---------- title / ending canvas scenes ---------- */
function drawTitleScene() {
  const ctx = $('game').getContext('2d'), t = S.time;
  ctx.clearRect(0, 0, W, H);
  drawImg(ctx, 'home_interior', 0, 0, W, H);
  // warm wash
  const g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(8,17,28,.56)'); g.addColorStop(0.42, 'rgba(8,17,28,.12)'); g.addColorStop(1, 'rgba(8,17,28,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const vg = ctx.createRadialGradient(W * 0.68, H * 0.62, H * 0.2, W * 0.68, H * 0.62, H * 0.85); vg.addColorStop(0, 'rgba(255,210,130,.14)'); vg.addColorStop(1, 'rgba(4,9,16,.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  // characters on the right, below the title logo
  const bob = Math.sin(t * 2) * 2;
  drawSheet(ctx, 'owners_sheet', 150, 216, 0, Math.floor(t * 4) % 2, 70, 202, 742, 660 + bob, 0.74, false, 1);
  drawSheet(ctx, 'apollo_sheet', 176, 144, 6, Math.floor(t * 8) % 4, 80, 130, 868, 660, 0.98, false, 1);
  drawSheet(ctx, 'owners_sheet', 150, 216, 3, Math.floor(t * 4) % 2, 70, 202, 1004, 660 - bob, 0.74, false, 1);
  // thought bubble of home
  ctx.save(); const tb = Math.sin(t * 2.3) * 5; ctx.drawImage(IMG.thought_home, 900, 380 + tb, 154, 116); ctx.restore();
  // floating hearts & paw sparkles
  for (let i = 0; i < 7; i++) {
    const x = 640 + ((i * 137 + t * 18) % 620), y = 520 - ((t * 24 + i * 61) % 370) + Math.sin(t + i) * 12, a = 0.3 + 0.35 * Math.sin(t * 1.8 + i * 1.3);
    if (i % 2 === 0) drawFx(ctx, 2, i % 3, x, y, 0.44, false, Math.max(0, a));
    else drawFx2(ctx, 1, 3, x, y, 0.5, false, Math.max(0, a * 0.9));
  }
  // dramatic bottom fade for button readability
  const bg = ctx.createLinearGradient(0, H - 130, 0, H); bg.addColorStop(0, 'rgba(6,13,22,0)'); bg.addColorStop(1, 'rgba(6,13,22,.5)'); ctx.fillStyle = bg; ctx.fillRect(0, H - 130, W, 130);
}
function drawEndingScene() {
  const ctx = $('game').getContext('2d'), t = S.time;
  ctx.clearRect(0, 0, W, H);
  drawImg(ctx, 'neighborhood_golden', 0, 0, W, H);
  ctx.fillStyle = 'rgba(255,214,140,.10)'; ctx.fillRect(0, 0, W, H);
  const bob = Math.sin(t * 2.2) * 2;
  drawSheet(ctx, 'owners_sheet', 150, 216, 1, [0, 1][Math.floor(t * 3) % 2], 70, 202, 470, 644 + bob, 0.9, false, 1);
  drawSheet(ctx, 'apollo_sheet', 176, 144, 6, Math.floor(t * 8) % 4, 80, 130, 640, 644, 1.08, false, 1);
  drawSheet(ctx, 'owners_sheet', 150, 216, 3, [0, 1][Math.floor(t * 3) % 2], 70, 202, 815, 644 - bob, 0.9, false, 1);
  drawStoryHearts(ctx, t);
  for (let i = 0; i < 34; i++) {
    const x = 30 + ((i * 211) % 1220) + Math.sin(t * 0.8 + i) * 24;
    const y = 40 + ((i * 149 + Math.floor(t * 48)) % 560) + Math.sin(t * 1.4 + i * 2) * 14;
    drawFx(ctx, 3, Math.floor(t * 8 + i * 1.37) % 4, x, y, 0.55 + 0.4 * ((i % 5) / 4), false, 0.55 + 0.3 * Math.abs(Math.sin(t * 1.6 + i)));
  }
  drawFx2(ctx, 2, 2, 640 + Math.sin(t * 1.5) * 30, 350 + Math.sin(t * 2) * 10, 0.9, false, 0.9);
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(8,15,24,.15)'); g.addColorStop(1, 'rgba(8,15,24,.3)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
function drawSimpleBackdrop() {
  const ctx = $('game').getContext('2d');
  drawImg(ctx, 'home_interior', 0, 0, W, H);
  ctx.fillStyle = 'rgba(8,15,24,.55)'; ctx.fillRect(0, 0, W, H);
}

/* =========================================================================
   50 UI: screens, menus, level select, results/medals, ending, sound controls
   ========================================================================= */
function fmtTime(sec) {
  sec = Math.max(0, sec || 0);
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60), ds = Math.floor((sec % 1) * 10);
  return m + ':' + String(s).padStart(2, '0') + '.' + ds;
}
function starImgs(n, cls) {
  let h = '';
  for (let i = 0; i < 3; i++) h += `<img src="${i < n ? A.star_full : A.star_empty}" class="${(cls || '') + (i < n ? '' : ' star-empty')}" alt="${i < n ? 'star earned' : 'star empty'}">`;
  return h;
}
function medalFor(stars) { return stars >= 3 ? 'medal_gold' : (stars === 2 ? 'medal_silver' : 'medal_bronze'); }
function medalName(stars) { return stars >= 3 ? 'GOLD' : (stars === 2 ? 'SILVER' : 'BRONZE'); }

function syncUI() {
  const map = { title: 'screenTitle', howto: 'screenHow', credits: 'screenCredits', levels: 'screenLevels', paused: 'screenPause', complete: 'screenComplete', gameover: 'screenGameOver', ending: 'screenEnding' };
  const active = map[S.state] || null;
  document.querySelectorAll('.screen').forEach(el => el.classList.toggle('active', el.id === active));
  const inStory = S.state === 'story';
  $('storyUI').classList.toggle('active', inStory);
  $('storyUI').classList.toggle('paused', inStory && !!(S.story && S.story.paused));
  $('hudButtons').classList.toggle('active', S.state === 'playing' || inStory);
  $('touchControls').classList.toggle('active', S.touchMode && S.state === 'playing');
  document.body.classList.toggle('is-playing', S.state === 'playing');
  document.body.classList.toggle('is-touch', S.touchMode);
  const playBtn = $('btnPlay');
  if (playBtn) {
    const allDone = [1, 2, 3, 4, 5].every(i => S.save && S.save.completed[String(i)]);
    playBtn.textContent = allDone ? 'PLAY AGAIN' : 'PLAY';
  }
}
function syncSoundUI() {
  const muted = !!S.save.settings.muted, icon = muted ? A.hud_sound_off : A.hud_sound_on;
  ['titleSound', 'pauseSound', 'hudSound'].forEach(id => { const b = $(id); if (b) { const im = b.querySelector('img'); if (im) im.src = icon; b.title = muted ? 'Unmute (M)' : 'Mute (M)'; } });
  const p = $('hudPause'); if (p) { const im = p.querySelector('img'); if (im) im.src = A.hud_pause; }
  document.querySelectorAll('.vol-music').forEach(el => { if (document.activeElement !== el) el.value = S.save.settings.music; });
  document.querySelectorAll('.vol-sfx').forEach(el => { if (document.activeElement !== el) el.value = S.save.settings.sfx; });
}
function toggleMuted() {
  const wasMuted = !!S.save.settings.muted;
  // Play the click BEFORE muting so the button press is audible both ways.
  AUDIO.unlock(); if (!wasMuted) AUDIO.sfx('click');
  S.save.settings.muted = !wasMuted;
  AUDIO.setVolumes(S.save.settings.music, S.save.settings.sfx, S.save.settings.muted);
  if (!S.save.settings.muted) { AUDIO.sfx('click'); AUDIO.unlock(); }
  writeSave(); syncSoundUI();
}
function onVolumeInput(e) {
  const el = e.target; if (!el.classList) return;
  const isMusic = el.classList.contains('vol-music'), isSfx = el.classList.contains('vol-sfx');
  if (!isMusic && !isSfx) return;
  const v = clamp(parseFloat(el.value) || 0, 0, 1);
  if (isMusic) S.save.settings.music = v; else S.save.settings.sfx = v;
  AUDIO.unlock(); AUDIO.setVolumes(S.save.settings.music, S.save.settings.sfx, S.save.settings.muted);
  document.querySelectorAll(isMusic ? '.vol-music' : '.vol-sfx').forEach(o => { if (o !== el) o.value = v; });
  if (isSfx) AUDIO.sfx('toy');
  writeSave();
}

/* ---------- flow actions ---------- */
function goTitle() {
  S.state = 'title'; S.story = null; S.L = null;
  AUDIO.setDuck(false); AUDIO.setTrack('title');
  syncUI();
}
function playFromTitle(fresh) {
  AUDIO.unlock();
  if (fresh) { startStory('opening', () => startLevel(0)); return; }
  let next = -1;
  for (let i = 0; i < 5; i++) if (!S.save.completed[String(i + 1)]) { next = i; break; }
  // All five chapters done: PLAY is labelled PLAY AGAIN and restarts the story.
  if (next === -1) { startStory('opening', () => startLevel(0)); return; }
  // Quitting to title mid-chapter and pressing PLAY continues that same chapter
  // instead of replaying the opening story (when it is the current chapter).
  if (S.resumeIdx !== null && S.resumeIdx !== undefined && S.resumeIdx >= next && S.resumeIdx < S.save.unlocked) {
    startLevel(S.resumeIdx); return;
  }
  if (next <= 0) startStory('opening', () => startLevel(0));
  else startStory('beat' + next, () => startLevel(next));
}
function goLevels() {
  AUDIO.unlock();
  S.story = null; S.L = null; S.state = 'levels';
  AUDIO.setDuck(false); AUDIO.setTrack('title');
  fillLevelGrid();
  syncUI();
}
function openHow() { S.state = 'howto'; syncUI(); }
function openCredits() { S.state = 'credits'; syncUI(); }
function backToTitle() { AUDIO.sfx('click'); goTitle(); }
function pauseGame() {
  if (S.state === 'story') { toggleStoryPause(true); return; }
  if (S.state !== 'playing') return;
  S.state = 'paused'; AUDIO.setDuck(true); AUDIO.sfx('click'); clearTouchState(); syncSoundUI(); syncUI();
}
function toggleStoryPause(force) {
  if (!S.story) return;
  const want = force === undefined ? !S.story.paused : !!force;
  if (want === !!S.story.paused) return;
  S.story.paused = want;
  AUDIO.setDuck(want); S.keys.clear(); clearTouchState(); syncSoundUI(); syncUI();
}
function resumeGame() {
  if (S.state !== 'paused') return;
  S.state = 'playing'; AUDIO.setDuck(false); S.keys.clear(); clearTouchState(); S.qaInput = {}; S.prev.jump = false; S.prev.bark = false;
  // Drop any leftover velocity so Apollo does not slide on resume.
  if (S.p) { S.p.vx = 0; S.p.jumpBuffer = 0; }
  AUDIO.sfx('click'); syncUI();
}
function restartLevel() {
  if (!S.L) { goTitle(); return; }
  const idx = S.idx; AUDIO.setDuck(false); startLevel(idx);
}
function nextAfterComplete() {
  if (!S.L) { goTitle(); return; }
  const i = S.idx;
  if (i >= 4) startStory('ending', () => showEnding());
  else startStory('beat' + (i + 1), () => startLevel(i + 1));
}
function showEnding() {
  S.state = 'ending'; S.L = null; S.story = null; S.resumeIdx = null;
  AUDIO.setDuck(false); AUDIO.setTrack('title');
  fillEndingUI(); syncUI();
}
function startSelectedLevel(i) {
  if (i + 1 > S.save.unlocked) return;
  AUDIO.unlock(); AUDIO.sfx('click');
  startLevel(i);
}

/* ---------- panel fillers ---------- */
function fillLevelGrid() {
  const grid = $('levelGrid'); if (!grid) return;
  grid.innerHTML = LEVEL_META.map((m, i) => {
    const locked = i + 1 > S.save.unlocked;
    const best = S.save.best[String(i + 1)];
    const stars = best ? best.stars : 0;
    const bestTxt = best ? `Best ${best.score} · ${fmtTime(best.time)}<br>Toys ${best.toys}/${best.toysTotal || 8} · Bones ${best.bones}/${best.bonesTotal || 6}<br>Golden paws ${best.gold || 0}/${best.goldTotal || 2}` : 'Not finished yet';
    return `<button class="levelCard ${locked ? 'locked' : ''}" data-level="${i}" ${locked ? 'disabled' : ''} aria-label="${m.chapter}: ${m.name}${locked ? ' (locked)' : ''}">
      <span class="num">CHAPTER ${i + 1}</span>
      <h4>${locked ? '???' : m.name}</h4>
      <div class="stars">${[0, 1, 2].map(k => `<img src="${k < stars ? A.star_full : A.star_empty}" class="${k < stars ? '' : 'star-empty'}" alt="">`).join('')}</div>
      <div class="desc">${locked ? 'Finish the previous chapter to unlock this chapter.' : m.desc}</div>
      <div class="best">${locked ? 'Finish the previous chapter to unlock.' : bestTxt}</div>
      <div class="go">${locked ? 'LOCKED' : (best ? 'REPLAY' : 'PLAY')}</div>
    </button>`;
  }).join('');
}
function fillCompleteUI() {
  const r = S.lastResult; if (!r) return;
  $('completeEyebrow').textContent = 'LEVEL COMPLETE  ·  CHAPTER ' + r.level;
  $('completeTitle').textContent = r.name;
  $('completeMedal').src = A[medalFor(r.stars)]; $('completeMedal').alt = medalName(r.stars) + ' medal';
  $('completeStars').innerHTML = starImgs(r.stars);
  $('completeStats').innerHTML = `
    <div class="stat"><span class="k">Total score</span><span class="v">${r.score}</span></div>
    <div class="stat"><span class="k">Time</span><span class="v">${fmtTime(r.time)}</span></div>
    <div class="stat"><span class="k">Lost toys</span><span class="v">${r.toys} / ${r.toysTotal}</span></div>
    <div class="stat"><span class="k">Bones collected</span><span class="v">${r.bones} / ${r.bonesTotal}</span></div>
    <div class="stat"><span class="k">Golden paws</span><span class="v">${r.gold} / ${r.goldTotal}</span></div>
    <div class="stat"><span class="k">Bonuses</span><span class="v">+${r.timeBonus} time · +${r.healthBonus} health</span></div>`;
  const nx = $('btnNextLevel'); if (nx) nx.textContent = r.idx >= 4 ? 'FINAL CUTSCENE →' : 'NEXT CHAPTER →';
}
function fillGameOverUI() {
  const p = S.p, L = S.L; if (!p || !L) return;
  $('koBanner').src = A.ko_banner; $('koPortrait').src = A.apollo_damage_ko;
  const lines = ['But a good dog never gives up. Try again from the last checkpoint.', 'The porch light is still on. Shake off the dust and try again.', 'Every hero takes a tumble. Home is still waiting — get back up.'];
  $('gameoverLine').textContent = lines[Math.floor(S.time) % lines.length];
  const atStart = S.cpIndex < 0;
  if (atStart) $('gameoverLine').textContent = 'Every hero takes a tumble. Shake it off and try again from the start of the chapter.';
  const retryBtn = $('btnRetry'); if (retryBtn) retryBtn.textContent = atStart ? 'RETRY FROM START' : 'RETRY CHECKPOINT';
  const cpName = !atStart ? ('Checkpoint ' + (S.cpIndex + 1) + ' of ' + L.checkpoints.length) : 'Start of level';
  $('gameoverStats').innerHTML = `
    <div class="stat"><span class="k">Chapter</span><span class="v">${L.name}</span></div>
    <div class="stat"><span class="k">Retry from</span><span class="v">${cpName}</span></div>
    <div class="stat"><span class="k">Lost toys found</span><span class="v">${S.levelStats.toys} / ${L.totals.toys}</span></div>
    <div class="stat"><span class="k">Score so far</span><span class="v">${S.levelStats.score}</span></div>`;
}
function fillEndingUI() {
  let score = 0, toys = 0, bones = 0, gold = 0, stars = 0, time = 0, toysT = 0, bonesT = 0, goldT = 0;
  for (let i = 1; i <= 5; i++) {
    const b = S.save.best[String(i)];
    if (b) { score += b.score || 0; toys += b.toys || 0; bones += b.bones || 0; gold += b.gold || 0; stars += b.stars || 0; time += b.time || 0; }
    const L = buildLevel(i - 1);
    toysT += L.totals.toys; bonesT += L.totals.bones; goldT += L.totals.gold;
  }
  $('endingTrophy').src = A.trophy;
  $('endingStats').innerHTML = `
    <div class="stat"><span class="k">Total score</span><span class="v">${score}</span><span class="s">All five chapters</span></div>
    <div class="stat"><span class="k">Stars earned</span><span class="v">${stars} / 15</span><span class="s">${stars === 15 ? 'Perfect journey!' : 'Replay chapters for more stars'}</span></div>
    <div class="stat"><span class="k">Journey time</span><span class="v">${fmtTime(time)}</span><span class="s">Best runs combined</span></div>
    <div class="stat"><span class="k">Lost toys</span><span class="v">${toys} / ${toysT}</span><span class="s">Every toy has a home</span></div>
    <div class="stat"><span class="k">Bones</span><span class="v">${bones} / ${bonesT}</span><span class="s">Good dog, strong heart</span></div>
    <div class="stat"><span class="k">Golden paws</span><span class="v">${gold} / ${goldT}</span><span class="s">Bonus markers found</span></div>`;
  $('endingMedals').innerHTML = LEVEL_META.map((m, i) => {
    const b = S.save.best[String(i + 1)], st = b ? (b.stars || 0) : 0;
    return `<div class="cm" title="${m.name}: ${b ? b.score + ' points, ' + fmtTime(b.time) : 'not played'}"><img src="${A[medalFor(st)]}" alt="${medalName(st)} medal"><div><b>${m.name}</b><span>${b ? b.score + ' pts · ' + medalName(st) : 'Not played'}</span></div></div>`;
  }).join('');
}

/* ---------- action dispatch ---------- */
function handleAction(act, el) {
  AUDIO.unlock();
  switch (act) {
    case 'play': AUDIO.sfx('click'); playFromTitle(false); break;
    case 'play-again': AUDIO.sfx('click'); playFromTitle(true); break;
    case 'levels': AUDIO.sfx('click'); goLevels(); break;
    case 'howto': AUDIO.sfx('click'); openHow(); break;
    case 'credits': AUDIO.sfx('click'); openCredits(); break;
    case 'back': backToTitle(); break;
    case 'mute': toggleMuted(); break;
    case 'pause': pauseGame(); break;
    case 'resume': resumeGame(); break;
    case 'restart': AUDIO.sfx('click'); restartLevel(); break;
    case 'title': AUDIO.sfx('click'); goTitle(); break;
    case 'next-level': AUDIO.sfx('click'); nextAfterComplete(); break;
    case 'replay': AUDIO.sfx('click'); restartLevel(); break;
    case 'retry': AUDIO.sfx('click'); retryCheckpoint(); break;
    case 'story-next': storyNext(); break;
    case 'story-skip': storySkip(); break;
  }
}
let storyTypeTimer = null, storyTyping = false;
function finishStoryTyping() {
  if (storyTypeTimer) { clearInterval(storyTypeTimer); storyTypeTimer = null; }
  const p = S.story && S.story.def.panels[S.story.i];
  if (p) $('storyText').textContent = p.text || '';
  storyTyping = false;
}
function showStoryPanelTyped() {
  // Typing is a light enhancement. NEXT / tap completes the line first, then advances.
  if (storyTypeTimer) { clearInterval(storyTypeTimer); storyTypeTimer = null; }
  const p = S.story && S.story.def.panels[S.story.i]; if (!p) return;
  const el = $('storyText'), full = p.text || ''; let n = 0;
  el.textContent = ''; storyTyping = true;
  storyTypeTimer = setInterval(() => {
    n += 3;
    if (!S.story || S.story.def.panels[S.story.i] !== p) { clearInterval(storyTypeTimer); storyTypeTimer = null; storyTyping = false; return; }
    el.textContent = full.slice(0, n);
    if (n >= full.length) { clearInterval(storyTypeTimer); storyTypeTimer = null; storyTyping = false; }
  }, 22);
}

/* =========================================================================
   60 main: boot, resize, input bindings, 60fps loop, QA debug bridge
   ========================================================================= */
function resizeStage() {
  const st = $('stage'); if (!st) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  // Fit any viewport, including narrow phones (no 320px minimum that clips the stage).
  const w = Math.max(1, Math.min(vw, vh * 16 / 9));
  const h = w * 9 / 16;
  st.style.width = w + 'px'; st.style.height = h + 'px';
  st.style.fontSize = (w / 80) + 'px';
}
function render() {
  if (S.state === 'story') drawStoryScene();
  else if (S.state === 'title' || S.state === 'howto' || S.state === 'credits' || S.state === 'levels') drawTitleScene();
  else if (S.state === 'playing' || S.state === 'paused' || S.state === 'complete' || S.state === 'gameover') drawGame();
  else if (S.state === 'ending') drawEndingScene();
  else drawSimpleBackdrop();
}
let lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!S.ready) return;
  let dt = (now - lastFrame) / 1000; lastFrame = now;
  if (!(dt > 0)) dt = 1 / 60;
  dt = Math.min(dt, 0.05);
  S.time += dt;
  if (S.state === 'playing') {
    const scaled = dt * S.timeScale;
    const sub = Math.min(5, Math.max(1, Math.ceil(scaled / 0.018)));
    const h = scaled / sub;
    for (let i = 0; i < sub && S.state === 'playing'; i++) updatePlaying(h);
  } else if (S.state === 'story' && S.story) {
    if (!S.story.paused) { S.story.t += dt; updateEffects(dt); }
  } else {
    updateEffects(dt);
  }
  render();
  S.debug.frames++; S.debug.acc += dt;
  if (S.debug.acc >= 0.5) { S.debug.fps = S.debug.frames / S.debug.acc; S.debug.frames = 0; S.debug.acc = 0; }
}
function onKeyDown(e) {
  const code = e.code;
  const tag = (e.target && e.target.tagName) || '';
  if (e.repeat) {
    // Keep held keys registered. A blur, pause or state change can clear the
    // key set while a key is still physically down; auto-repeat must restore it.
    if (S.state === 'playing') {
      if (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') e.preventDefault();
      S.keys.add(code);
    }
    return;
  }
  AUDIO.unlock();
  if (code === 'KeyM') { toggleMuted(); return; }
  if (S.state === 'story') {
    if (code === 'KeyP') { e.preventDefault(); toggleStoryPause(); return; }
    if (code === 'Space' || code === 'Enter') { if (tag === 'BUTTON') return; e.preventDefault(); storyNext(); }
    else if (code === 'Escape') { e.preventDefault(); if (S.story && S.story.paused) toggleStoryPause(false); else storySkip(); }
    return;
  }
  if (code === 'Escape' || code === 'KeyP') {
    if (S.state === 'playing') { e.preventDefault(); pauseGame(); }
    else if (S.state === 'paused') { e.preventDefault(); resumeGame(); }
    else if (S.state === 'howto' || S.state === 'credits' || S.state === 'levels') { e.preventDefault(); goTitle(); }
    else if (S.state === 'complete' || S.state === 'gameover' || S.state === 'ending') { e.preventDefault(); AUDIO.sfx('click'); goTitle(); }
    else if (S.state === 'title') { e.preventDefault(); const pb = $('btnPlay'); if (pb) pb.focus(); }
    return;
  }
  if (S.state === 'playing') {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(code) >= 0) e.preventDefault();
    S.keys.add(code);
  }
}
function onKeyUp(e) { S.keys.delete(e.code); }
function bindEvents() {
  document.addEventListener('click', e => {
    const actEl = e.target.closest ? e.target.closest('[data-action]') : null;
    if (actEl) { handleAction(actEl.dataset.action, actEl); return; }
    // Tapping / clicking the scene or dialogue advances the story (mobile-friendly).
    if (S.state === 'story') { if (!(S.story && S.story.paused)) storyNext(); return; }
    const lvEl = e.target.closest ? e.target.closest('[data-level]') : null;
    if (lvEl && !lvEl.disabled) startSelectedLevel(parseInt(lvEl.dataset.level, 10));
  });
  document.addEventListener('input', onVolumeInput);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => {
    S.keys.clear(); clearTouchState();
    // Alt-tab / losing window focus pauses gameplay (and freezes cutscenes).
    if (S.state === 'playing') pauseGame();
    else if (S.state === 'story') toggleStoryPause(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      S.keys.clear(); clearTouchState();
      if (S.state === 'playing') pauseGame();
      else if (S.state === 'story') toggleStoryPause(true);
    }
  });
  window.addEventListener('pointerdown', () => { AUDIO.unlock(); }, true);
  window.addEventListener('resize', resizeStage);
  window.addEventListener('orientationchange', () => setTimeout(resizeStage, 150));
  // touch buttons
  document.querySelectorAll('#touchControls [data-touch]').forEach(btn => {
    const key = btn.dataset.touch;
    const down = e => { e.preventDefault(); AUDIO.unlock(); S.touch[key] = true; btn.classList.add('active'); try { btn.setPointerCapture(e.pointerId); } catch (err) {} };
    const up = e => { S.touch[key] = false; btn.classList.remove('active'); };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
    // Sliding a finger off the button cancels the input, even with pointer capture.
    btn.addEventListener('pointermove', e => {
      if (!S.touch[key]) return;
      const r = btn.getBoundingClientRect(), pad = 14;
      if (e.clientX < r.left - pad || e.clientX > r.right + pad || e.clientY < r.top - pad || e.clientY > r.bottom + pad) up(e);
    });
    btn.addEventListener('contextmenu', e => e.preventDefault());
  });
  document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest('#stage')) e.preventDefault(); });
}
function initGame() {
  loadSave();
  S.touchMode = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || /[?&]touch=1/.test(location.search);
  loadImages(() => {
    $('titleLogo').src = A.logo_title;
    makePatterns();
    bindEvents();
    resizeStage();
    AUDIO.musicVol = S.save.settings.music; AUDIO.sfxVol = S.save.settings.sfx; AUDIO.muted = !!S.save.settings.muted;
    AUDIO.setTrack('title'); AUDIO.init();
    S.state = 'title'; S.ready = true;
    fillLevelGrid(); fillEndingUI(); syncSoundUI(); syncUI();
    lastFrame = performance.now();
    requestAnimationFrame(frame);
  });
}

/* ---------- QA / debug bridge (read-only snapshots + controlled inputs for automated tests) ---------- */
window.__APOLLO__ = {
  get ready() { return S.ready; },
  snapshot() {
    const p = S.p, L = S.L;
    return {
      ready: S.ready, state: S.state, time: S.time, timeScale: S.timeScale, fps: S.debug.fps, idx: S.idx, music: AUDIO.track, audio: AUDIO.ctx ? AUDIO.ctx.state : 'none', muted: AUDIO.muted,
      story: S.story ? { key: S.story.key, i: S.story.i, total: S.story.def.panels.length, title: S.story.def.panels[S.story.i].title, hasChapter: !!S.story.def.panels[S.story.i].chapter, paused: !!S.story.paused } : null,
      player: p ? { x: p.x, y: p.y, vx: p.vx, vy: p.vy, onGround: p.onGround, crouching: p.crouching, facing: p.facing, health: p.health, maxHealth: p.maxHealth, invuln: p.invuln, boneCharge: p.boneCharge, hasKey: !!p.hasKey, barkCooldown: p.barkCooldown, actionLock: p.actionLock, hitFlash: p.hitFlash, hurtAnim: p.hurtAnim, dead: p.dead, god: p.god } : null,
      tier: p ? Object.assign(healthTier(p.health, p.maxHealth), { health: p.health, maxHealth: p.maxHealth }) : null,
      level: L ? {
        id: L.id, name: L.name, chapter: L.chapter, goalX: L.goalX, goalY: GY, theme: L.theme,
        totals: L.totals, checkpoints: L.checkpoints.map(c => ({ x: c.x, y: c.y, active: c.active })),
        supports: L.platforms.filter(pl => pl.kind === 'ground' || pl.kind === 'platform').map(pl => ({ x: pl.x, y: pl.y, w: pl.w, h: pl.h, kind: pl.kind }))
          .concat(L.blocks.filter(b => !b.opened).map(b => ({ x: b.x, y: b.y, w: b.w, h: b.h, kind: 'block' }))),
        lowgates: L.platforms.filter(pl => pl.kind === 'lowgate').map(pl => ({ x: pl.x, y: pl.y, w: pl.w, h: pl.h })),
        traps: L.traps.map(t => ({ x: t.x, y: t.y, w: t.w, h: t.h })),
        blocks: L.blocks.map(b => ({ kind: b.kind, x: b.x, y: b.y, w: b.w, h: b.h, cx: b.cx, opened: b.opened, progress: b.progress })),
        enemies: L.wardens.map(w => ({ type: 'warden', x: w.x, y: w.y, state: w.state, stun: w.stun })).concat(L.guards.filter(g => !g.fled).map(g => ({ type: 'guard', x: g.x, y: g.y, state: g.state, stun: g.stun, summoned: g.summoned, defeated: !!g.defeated }))),
        cars: L.cars.filter(c => c.active).map(c => ({ x: c.x, y: c.y, w: c.w, h: c.h, dir: c.dir })),
        boss: L.boss ? { x: L.boss.x, y: L.boss.y, state: L.boss.state, hp: L.boss.hp, maxHp: L.boss.maxHp, timer: L.boss.timer, phase: L.boss.phase, active: L.boss.active, defeated: L.boss.defeated, intro: L.boss.intro, summoned: L.boss.summoned } : null
      } : null,
      objective: L ? getObjective() : null, stats: S.levelStats ? Object.assign({}, S.levelStats) : null, cpIndex: S.cpIndex,
      lastResult: S.lastResult ? Object.assign({}, S.lastResult) : null,
      save: S.save ? JSON.parse(JSON.stringify(S.save)) : null,
      overlay: { screen: (document.querySelector('.screen.active') || {}).id || null, storyUI: $('storyUI').classList.contains('active'), storyText: $('storyText').textContent },
      activeEffectCount: S.effects.length
    };
  },
  setInput(o) { S.qaInput = Object.assign({}, o || {}); },
  clearInput() { S.qaInput = {}; },
  setTimeScale(n) { S.timeScale = clamp(Number(n) || 1, 0.25, 4); },
  startLevel(i) { S.qaInput = {}; startLevel(i); },
  goTitle, goLevels, openHow, openCredits, storyNext, storySkip, pauseGame, resumeGame, retryCheckpoint, restartLevel, toggleMuted, nextAfterComplete, playFromTitle,
  setPlayer(x, y) { if (!S.p) return; S.p.x = x; S.p.y = y === undefined ? GY : y; S.p.vx = 0; S.p.vy = 0; S.p.onGround = true; S.cam.x = clamp(x - 390, 0, S.L.width - W); },
  setHealth(v) { if (!S.p) return null; S.p.health = clamp(v, 0, S.p.maxHealth); S.p.invuln = 0; S.p.hitFlash = 0; if (S.p.health <= 0) { S.p.dead = true; triggerGameOver(); } return healthTier(S.p.health, S.p.maxHealth); },
  hurt(amount) { if (S.p) { S.p.invuln = 0; hurtPlayer(amount === undefined ? 25 : amount, S.p.x + 10); } return S.p ? healthTier(S.p.health, S.p.maxHealth) : null; },
  setGod(v) { if (S.p) S.p.god = !!v; },
  skipIntro() { if (S.p) S.introTimer = 0; },
  finishLevel() { if (S.state === 'playing') completeLevel(); }
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initGame);
else initGame();

