'use strict';
/* =====================================================================
   Grid Quest - app.js
   ---------------------------------------------------------------------
   One file, read top to bottom. Each numbered section is like a module:
     1  CONFIG          tunable numbers (undo count, board size, ...)
     2  THEMES          colours, block style, particles, sound per theme
     3  SAVE            localStorage load / save (your "database")
     4  RNG             seeded random numbers, so a level is repeatable
     5  PIECES          the shape catalogue
     6  BOARD LOGIC     can-place, place, find full lines, clear
     7  GENERATORS      fair trays, pre-filled boards, adventure levels
     8  AUDIO+HAPTICS   Web Audio synth (no sound files) + vibration
     9  GAME STATE      start, place, undo, win, lose
    10  INPUT           pointer events, finger-offset dragging
    11  RENDER LOOP     delta-time loop: update particles, draw canvas
    12  SCREENS / UI    menu, map, popups, settings, vault, trophies
    13  BOOT            service worker, install prompt, back button
   ===================================================================== */

// ---------------------------------------------------------------------
// 1. CONFIG
// ---------------------------------------------------------------------
const CONFIG = {
  title: ['Grid', 'Quest'],        // the game's name, set in one place (voted by the boys)
  subtitle: 'Seven Worlds',
  boardSize: 8,
  levelsPerZone: 6,
  scoreGoal: { base: 250, perLevel: 70 }, // Adventure score target = base + perLevel x (level - 1). Tune here.
  fingerLiftCells: 1.3,             // gap between fingertip and the dragged piece, in cells
  comboWindow: 3,                   // placements without a clear before the combo resets
  shuffleFinishLine: 6,
  classicWorldEvery: 1000,          // World Shuffle mode: points between world changes             // tiles left when Theme Shuffle starts biasing the tray
  saveKey: 'grid-quest.save',
  oldSaveKeys: ['critter-grid.save', 'tile-tumble.save'], // earlier names: progress carries over
  saveVersion: 1,
};
const N = CONFIG.boardSize;

/* Difficulty: one table, used by every mode. score/goals multiply Adventure targets;
   bigPieces multiplies how often 5+ cell pieces are dealt; fair = every tray is guaranteed to fit. */
const DIFFICULTY = {
  relaxed: { label: 'Relaxed', icon: '🌱', note: 'Easier pieces, 5 undos, no game over (a Helper Blast clears room), always 3 stars.',
             score: 0.6, goals: 0.8, combo: 0, undos: 5, prefill: 0, bigPieces: 0.6, fair: true, helper: true, speed: 0.65 },
  normal:  { label: 'Normal', icon: '⭐', note: 'The standard game. 3 undos.',
             score: 1, goals: 1, combo: 0, undos: 3, prefill: 0, bigPieces: 1, fair: true, speed: 1 },
  hard:    { label: 'Hard', icon: '🔥', note: 'Double score goals, bigger goals, more big pieces, busier boards, 2 undos.',
             score: 2, goals: 1.5, combo: 1, undos: 2, prefill: 0.05, bigPieces: 1.6, fair: true, speed: 1.3 },
  expert:  { label: 'Expert', icon: '👑', note: 'Huge score goals, crowded boards, lots of big pieces, trays are not guaranteed to fit, 1 undo.',
             score: 3.5, goals: 2, combo: 1, undos: 1, prefill: 0.1, bigPieces: 2.2, fair: false, speed: 1.6 },
};
const DIFF_ORDER = ['relaxed', 'normal', 'hard', 'expert'];
const diff = () => DIFFICULTY[save.settings.difficulty] || DIFFICULTY.normal;

// ---------------------------------------------------------------------
// 2. THEMES  (order = Adventure zone order)
//    style  -> how a block is drawn       symbols -> one per colour
//    particle -> clear-burst look          sound   -> synth voice
// ---------------------------------------------------------------------
const THEMES = [
  { id: 'jungle', name: 'Rainbow Nature', sub: 'Dino Jungle', icon: '🦖',
    bg: '#2f7d3a', bg2: '#17491f', panel: '#4aa24e', accent: '#ffe066',
    board: '#1d4a22', empty: '#2a5e2f', frame: '#7a4f24',
    blocks: ['#e8413c', '#ff8a2a', '#ffcf2e', '#4cc23a', '#2f8ef0', '#9b4fd6'],
    colorNames: ['T-rexes', 'triceratops', 'stegosaurs', 'long-necks', 'pterodactyls', 'ankylosaurs'],
    symbols: ['emoji:🦖', 'emoji:🦕', 'leaf', 'emoji:🦕', 'emoji:🦅', 'leaf2'],
    style: 'soft', particle: { shape: 'leaf', gravity: 260, count: 4 },
    sound: { flavor: 'marimba', root: 392, scale: [0, 2, 4, 7, 9] } },
  { id: 'forge', name: 'Precious Metals', sub: 'Metal Forge', icon: '⚒️',
    bg: '#5a3d22', bg2: '#2a1b0e', panel: '#7a5631', accent: '#ffb347',
    board: '#2b2118', empty: '#3a2d20', frame: '#8a5a2b',
    blocks: ['#e3b93a', '#c9ccd2', '#d99a7a', '#b06a3b', '#8c7140', '#4a4d52'],
    colorNames: ['gold', 'silver', 'rose gold', 'copper', 'bronze', 'iron'],
    symbols: ['rivet', 'rivet', 'rivet', 'rivet', 'rivet', 'rivet'],
    style: 'metal', particle: { shape: 'spark', gravity: 700, count: 5 },
    sound: { flavor: 'anvil', root: 523, scale: [0, 3, 5, 7, 10] } },
  { id: 'crystal', name: 'Gem Vault', sub: 'Crystal Caves', icon: '💎',
    bg: '#4b2a86', bg2: '#1f1040', panel: '#6a3fb5', accent: '#d9b8ff',
    board: '#24164a', empty: '#33215f', frame: '#8c6bd6',
    blocks: ['#2fc95a', '#2f6df0', '#e8334a', '#f2c230', '#36d6c8', '#a34cf0'],
    colorNames: ['emerald', 'sapphire', 'ruby', 'topaz', 'aqua', 'amethyst'],
    symbols: ['gem', 'gem', 'gem', 'gem', 'gem', 'gem'],
    style: 'gem', particle: { shape: 'sparkle', gravity: 120, count: 4 },
    sound: { flavor: 'glass', root: 784, scale: [0, 4, 7, 11, 14] } },
  { id: 'space', name: 'Outer Space', sub: 'Deep Orbit', icon: '🪐',
    bg: '#1c2a5e', bg2: '#070b22', panel: '#2c3f86', accent: '#9fd4ff',
    board: '#0b1130', empty: 'rgba(40,60,150,0.35)', frame: '#9aa6b8',
    blocks: ['#5b8cff', '#a45cf0', '#f0a040', '#48c8e8', '#9a9aa8', '#ff6a3a'],
    colorNames: ['blue', 'violet', 'amber', 'cyan', 'moon', 'sun'],
    symbols: ['galaxy', 'galaxy', 'planet', 'comet', 'crater', 'star'],
    style: 'glow', particle: { shape: 'star', gravity: 0, count: 4 },
    sound: { flavor: 'synth', root: 330, scale: [0, 2, 7, 9, 12] } },
  { id: 'neon', name: 'Neon Blacklight', sub: 'Retro Arcade', icon: '🕹️',
    bg: '#2a1050', bg2: '#0a0418', panel: '#3e1a72', accent: '#ff4fd8',
    board: '#0d0620', empty: '#1a0d36', frame: '#ff4fd8',
    blocks: ['#21e6ff', '#ff3fbf', '#c6ff2e', '#ffe12e', '#b04cff', '#ff9a1f'],
    colorNames: ['cyan', 'pink', 'lime', 'yellow', 'violet', 'orange'],
    symbols: ['circuit', 'circuit', 'circuit', 'circuit', 'circuit', 'circuit'],
    style: 'neon', particle: { shape: 'neon', gravity: 0, count: 5 },
    sound: { flavor: 'laser', root: 440, scale: [0, 3, 5, 7, 10] } },
  { id: 'sea', name: 'Deep Sea', sub: 'Glowing Depths', icon: '🐙',
    bg: '#0e5a78', bg2: '#03192b', panel: '#13789a', accent: '#ffd76a',
    board: 'rgba(3,30,50,0.72)', empty: 'rgba(10,60,85,0.55)', frame: '#3fd0c9',
    blocks: ['#2f7fe0', '#3fbf4a', '#9b5de5', '#1fb5a8', '#22c3ee', '#ff8a5c'],
    colorNames: ['whales', 'anglerfish', 'octopuses', 'jellyfish', 'squid', 'nautiluses'],
    symbols: ['emoji:🐋', 'emoji:🐡', 'emoji:🐙', 'emoji:🪼', 'emoji:🦑', 'emoji:🐚'],
    style: 'bubble', particle: { shape: 'bubble', gravity: -140, count: 4 },
    sound: { flavor: 'drop', root: 523, scale: [0, 2, 4, 7, 9] } },
  { id: 'woodland', name: 'Rustic Woodland', sub: 'Fantasy Woods', icon: '🦉',
    bg: '#2f4a2c', bg2: '#0f1c10', panel: '#46663a', accent: '#f2c14e',
    board: '#4a2f17', empty: '#8a6238', frame: '#6b4524',
    blocks: ['#5e9a2e', '#e0a526', '#b5733a', '#6e4428', '#c23b4e', '#8e4fd6'],
    colorNames: ['owls', 'foxes', 'deer', 'bears', 'rabbits', 'gems'], btn: '#8a5a2e',
    symbols: ['emoji:🦉', 'emoji:🦊', 'emoji:🦌', 'emoji:🐻', 'emoji:🐰', 'gem'],
    style: 'rune', particle: { shape: 'leafdrift', gravity: 70, count: 4 },
    sound: { flavor: 'earth', root: 294, scale: [0, 2, 3, 7, 9] } },
];
const WORLDS = THEMES.length;      // the 7 Adventure worlds; anything added after them belongs to one mode only
THEMES.push({ id: 'blaster', name: 'Block Blaster', sub: 'Laser Base', icon: '⚡', modeOnly: true,
  bg: '#1a0f3a', bg2: '#06040f', panel: '#2a1d5c', accent: '#ff9a2a',
  board: 'rgba(8,10,24,0.88)', empty: '#141a2e', frame: '#5a6688',
  blocks: ['#ff8a2a', '#29d3ff', '#ff3f8e', '#7be04a', '#ffc53a', '#a45cff'],
  colorNames: ['orange cores', 'cyan cores', 'pink cores', 'green cores', 'gold cores', 'violet cores'],
  hexArt: 0.93,                       // the block art is already a hexagon plate: draw it a bit smaller so the cut follows its edge
  symbols: ['circuit', 'circuit', 'circuit', 'circuit', 'circuit', 'circuit'],
  style: 'neon', particle: { shape: 'neon', gravity: 0, count: 5 },
  sound: { flavor: 'laser', root: 440, scale: [0, 3, 5, 7, 10] } });

// ---------------------------------------------------------------------
// 3. SAVE  - everything persistent lives in one JSON object.
//    Think of it as a one-row table; `v` is the schema version.
// ---------------------------------------------------------------------
const defaultSave = () => ({
  v: CONFIG.saveVersion,
  settings: { sound: true, haptics: true, difficulty: 'normal', menuTheme: 0, shuffleOrder: 'shuffled', explorer: '' },
  stars: {},          // { levelIndex: 1..3 }
  levelBest: {},      // { levelIndex: score }
  best: { shuffle: 0, drop: 0, bubble: 0, classic: 0 },
  bubble: { stage: 0 },
  shuffle: { cleared: 0 },
  bags: {},          // { name: { left: [theme indexes still to visit], last } } - World Shuffle + Block Blaster theme order
  trophies: {},       // { trophyId: timestamp }
  stats: { lines: 0 },
});
function deepMerge(base, extra) {
  for (const k in extra) {
    if (extra[k] && typeof extra[k] === 'object' && !Array.isArray(extra[k]) && base[k] && typeof base[k] === 'object') deepMerge(base[k], extra[k]);
    else base[k] = extra[k];
  }
  return base;
}
function loadSave() {
  try {
    let raw = localStorage.getItem(CONFIG.saveKey);
    for (const k of CONFIG.oldSaveKeys) if (!raw && localStorage.getItem(k)) { raw = localStorage.getItem(k); localStorage.setItem(CONFIG.saveKey, raw); }
    if (!raw) return defaultSave();
    const old = JSON.parse(raw), merged = deepMerge(defaultSave(), old);
    if (old.settings && old.settings.kidMode && !old.settings.difficulty) merged.settings.difficulty = 'relaxed';   // old Kid-Friendly switch
    delete merged.settings.kidMode;
    return merged;
  } catch (e) { return defaultSave(); }
}
function persist() { try { localStorage.setItem(CONFIG.saveKey, JSON.stringify(save)); } catch (e) { /* storage full or blocked */ } }
let save = loadSave();

// ---------------------------------------------------------------------
// 4. RNG  - mulberry32. The state is one number, so Undo can rewind it
//    and a level always deals the same pieces for the same moves.
// ---------------------------------------------------------------------
class Rng {
  constructor(seed) { this.s = seed >>> 0; }
  next() {
    let t = (this.s = (this.s + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n) { return Math.floor(this.next() * n); }
  pick(a) { return a[this.int(a.length)]; }
}

// ---------------------------------------------------------------------
// 5. PIECES  - drawn as text so they are easy to read and add.
//    [rows, weight (how often), easy (allowed in Kid-Friendly)]
// ---------------------------------------------------------------------
const SHAPE_DEFS = [
  [['X'], 2, true],
  [['XX'], 3, true], [['X', 'X'], 3, true],
  [['XXX'], 3, true], [['X', 'X', 'X'], 3, true],
  [['XX', 'XX'], 3, true],
  [['X.', 'XX'], 2, true], [['.X', 'XX'], 2, true], [['XX', 'X.'], 2, true], [['XX', '.X'], 2, true],
  [['XXXX'], 2, false], [['X', 'X', 'X', 'X'], 2, false],
  [['XXXXX'], 1, false], [['X', 'X', 'X', 'X', 'X'], 1, false],
  [['XXX', '.X.'], 2, false], [['.X.', 'XXX'], 2, false], [['X.', 'XX', 'X.'], 2, false], [['.X', 'XX', '.X'], 2, false],
  [['XX.', '.XX'], 2, false], [['.XX', 'XX.'], 2, false], [['X.', 'XX', '.X'], 2, false], [['.X', 'XX', 'X.'], 2, false],
  [['X..', 'XXX'], 2, false], [['..X', 'XXX'], 2, false], [['XXX', 'X..'], 2, false], [['XXX', '..X'], 2, false],
  [['XX', 'X.', 'X.'], 1, false], [['XX', '.X', '.X'], 1, false], [['X.', 'X.', 'XX'], 1, false], [['.X', '.X', 'XX'], 1, false],
  [['XX', 'XX', 'XX'], 1, false], [['XXX', 'XXX'], 1, false], [['XXX', 'XXX', 'XXX'], 1, false],
  [['X..', 'X..', 'XXX'], 1, false], [['XXX', '..X', '..X'], 1, false],
];
const SHAPES = SHAPE_DEFS.map(([rows, weight, easy], id) => {
  const cells = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === 'X') cells.push([x, y]); }));
  return { id, cells, w: rows[0].length, h: rows.length, weight, easy };
});
const EASY_SHAPES = SHAPES.filter(s => s.easy);

// ---------------------------------------------------------------------
// 6. BOARD LOGIC  - board is a flat Int8Array of 64 cells:
//    -1 = empty, 0..5 = colour index. idx(x,y) = y*8 + x.
// ---------------------------------------------------------------------
const idx = (x, y) => y * N + x;
const emptyBoard = () => new Int8Array(N * N).fill(-1);

function canPlace(board, shape, gx, gy) {
  for (const [x, y] of shape.cells) {
    const X = gx + x, Y = gy + y;
    if (X < 0 || Y < 0 || X >= N || Y >= N || board[idx(X, Y)] >= 0) return false;
  }
  return true;
}
function fitsAnywhere(board, shape) {
  for (let gy = 0; gy <= N - shape.h; gy++)
    for (let gx = 0; gx <= N - shape.w; gx++)
      if (canPlace(board, shape, gx, gy)) return true;
  return false;
}
function placeCells(board, shape, gx, gy, color) {
  for (const [x, y] of shape.cells) board[idx(gx + x, gy + y)] = color;
}
function findFullLines(board) {
  const rows = [], cols = [];
  for (let y = 0; y < N; y++) { let full = true; for (let x = 0; x < N; x++) if (board[idx(x, y)] < 0) { full = false; break; } if (full) rows.push(y); }
  for (let x = 0; x < N; x++) { let full = true; for (let y = 0; y < N; y++) if (board[idx(x, y)] < 0) { full = false; break; } if (full) cols.push(x); }
  return { rows, cols };
}
/** Empties every cell in the given rows/cols; returns [{i, color}] of what was removed. */
function clearLines(board, { rows, cols }) {
  const hit = new Set();
  rows.forEach(y => { for (let x = 0; x < N; x++) hit.add(idx(x, y)); });
  cols.forEach(x => { for (let y = 0; y < N; y++) hit.add(idx(x, y)); });
  const cleared = [];
  hit.forEach(i => { if (board[i] >= 0) { cleared.push({ i, color: board[i] }); board[i] = -1; } });
  return cleared;
}
const countFilled = board => board.reduce((n, c) => n + (c >= 0 ? 1 : 0), 0);

// ---------------------------------------------------------------------
// 7. GENERATORS
// ---------------------------------------------------------------------
/** Can all these shapes be placed, in some order, counting line clears?
 *  Depth-first search with a budget so it never stalls a frame. */
function trayPlayable(board, shapes, budget = { n: 3000 }) {
  if (shapes.length === 0) return true;
  for (let k = 0; k < shapes.length; k++) {
    const sh = shapes[k], rest = shapes.filter((_, j) => j !== k);
    for (let gy = 0; gy <= N - sh.h; gy++) for (let gx = 0; gx <= N - sh.w; gx++) {
      if (!canPlace(board, sh, gx, gy)) continue;
      if (--budget.n <= 0) return true;          // out of budget: the first piece fits, good enough
      const b = board.slice(); placeCells(b, sh, gx, gy, 0); clearLines(b, findFullLines(b));
      if (trayPlayable(b, rest, budget)) return true;
    }
  }
  return false;
}
function weightedPick(rng, list) {
  let total = 0; for (const s of list) total += s.weight;
  let r = rng.next() * total;
  for (const s of list) { r -= s.weight; if (r < 0) return s; }
  return list[list.length - 1];
}
/** Theme Shuffle finish line: the shape that removes the most tiles (empty board wins outright). */
function bestClearingShape(board, pool) {
  const before = countFilled(board);
  let best = null, bestScore = 0;
  for (const s of pool) for (let gy = 0; gy <= N - s.h; gy++) for (let gx = 0; gx <= N - s.w; gx++) {
    if (!canPlace(board, s, gx, gy)) continue;
    const b = board.slice(); placeCells(b, s, gx, gy, 0); clearLines(b, findFullLines(b));
    const after = countFilled(b);
    let score = before + s.cells.length - after;           // tiles removed
    if (after === 0) score += 1000;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return best;
}
/** Deals 3 pieces that can all be placed (the "fair tray"). */
function makeTray(game) {
  const pool = game.pool || (game.kid ? EASY_SHAPES : SHAPES);
  const rng = game.rng;
  if (game.diff && !game.diff.fair) {           // Expert: random trays; only promise that one piece fits
    for (let a = 0; a < 30; a++) {
      const cand = [0, 1, 2].map(() => weightedPick(rng, pool));
      if (a === 29 || cand.some(s => fitsAnywhere(game.board, s))) return cand.map(shape => ({ shape, color: rng.int(6) }));
    }
  }
  const finishLine = game.mode === 'shuffle' && countFilled(game.board) <= CONFIG.shuffleFinishLine;
  const helper = finishLine ? bestClearingShape(game.board, SHAPES) : null;
  let shapes = null;
  for (let a = 0; a < 30 && !shapes; a++) {
    const cand = [helper || weightedPick(rng, pool), weightedPick(rng, pool), weightedPick(rng, pool)];
    if (trayPlayable(game.board, cand)) shapes = cand;
  }
  if (!shapes) {
    const fit = pool.filter(s => fitsAnywhere(game.board, s));
    shapes = [0, 1, 2].map(() => (fit.length ? weightedPick(rng, fit) : SHAPES[0]));
  }
  if (helper) { const j = rng.int(3); [shapes[0], shapes[j]] = [shapes[j], shapes[0]]; }
  return shapes.map(shape => ({ shape, color: rng.int(6) }));
}
/** Pre-filled board: mirrored scatter, four-way mirror, or mirrored clusters. Never has a full line. */
function makePrefill(rng, density) {
  const b = emptyBoard();
  const pattern = rng.int(3);
  const target = Math.round(N * N * density);
  if (pattern === 2) {
    for (let guard = 0; countFilled(b) < target && guard < 80; guard++) {
      const s = rng.pick(EASY_SHAPES), gx = rng.int(N - s.w + 1), gy = rng.int(N - s.h + 1), c = rng.int(6);
      if (!canPlace(b, s, gx, gy)) continue;
      for (const [x, y] of s.cells) { b[idx(gx + x, gy + y)] = c; b[idx(N - 1 - (gx + x), gy + y)] = c; }
    }
  } else {
    const ymax = pattern === 1 ? N / 2 : N;
    for (let y = 0; y < ymax; y++) for (let x = 0; x < N / 2; x++) {
      if (rng.next() >= density) continue;
      const c = rng.int(6);
      b[idx(x, y)] = c; b[idx(N - 1 - x, y)] = c;
      if (pattern === 1) { b[idx(x, N - 1 - y)] = c; b[idx(N - 1 - x, N - 1 - y)] = c; }
    }
  }
  for (let lines = findFullLines(b), g = 0; (lines.rows.length || lines.cols.length) && g < 20; lines = findFullLines(b), g++) {
    lines.rows.forEach(y => { const x = rng.int(N / 2); b[idx(x, y)] = -1; b[idx(N - 1 - x, y)] = -1; });
    lines.cols.forEach(x => { b[idx(x, rng.int(N))] = -1; });
  }
  if (countFilled(b) < 2) { b[idx(3, 3)] = 0; b[idx(4, 3)] = 0; }
  return b;
}
/** Adventure level n (0-based). Data, not code, so it is easy to hand-tune later. */
function adventureLevel(n, D = diff()) {
  const zone = Math.floor(n / CONFIG.levelsPerZone), i = n % CONFIG.levelsPerZone;
  const goals = [{ type: 'score', target: Math.round((CONFIG.scoreGoal.base + n * CONFIG.scoreGoal.perLevel) * D.score / 10) * 10 }];
  if (i === 1 || i === 4) goals.push({ type: 'color', color: (n * 2) % 6, target: Math.round((8 + Math.floor(n / 2) * 2) * D.goals) });
  if (i >= 2) goals.push({ type: 'lines', target: Math.max(1, Math.round((2 + Math.floor(n / 3)) * D.goals)) });
  if (i === 5) goals.push({ type: 'combo', target: 2 + Math.floor(zone / 2) + D.combo });
  const prefill = (i >= 3 ? 0.08 + i * 0.02 + zone * 0.01 : 0) + D.prefill;
  return { n, zone, seed: 1000 + n * 7919, goals, prefill: Math.min(0.4, prefill) };
}
const TOTAL_LEVELS = WORLDS * CONFIG.levelsPerZone;

function shuffleThemeFor(k) {
  const T = WORLDS;
  if (save.settings.shuffleOrder === 'sequential') return k % T;
  const cycle = Math.floor(k / T), order = [...Array(T).keys()], r = new Rng(777 + cycle);
  for (let i = T - 1; i > 0; i--) { const j = r.int(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  return order[k % T];
}

// ---------------------------------------------------------------------
// 8. AUDIO + HAPTICS - every sound is synthesised, so no audio files.
//    Browsers only allow audio after a tap, hence unlock().
// ---------------------------------------------------------------------
const Sfx = {
  ctx: null, master: null,
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq, o = {}) {
    const c = this.ctx, t = c.currentTime + (o.delay || 0), dur = o.dur || 0.3;
    const osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.bend) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * o.bend), t + dur);
    if (o.detune) osc.detune.value = o.detune;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain ?? 0.25, t + (o.attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.05);
  },
  noise(o = {}) {
    const c = this.ctx, dur = o.dur || 0.08, t = c.currentTime + (o.delay || 0);
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf; f.type = o.filter || 'bandpass'; f.frequency.value = o.freq || 2000;
    g.gain.setValueAtTime(o.gain || 0.15, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master); src.start(t);
  },
  note(step) {
    const p = currentTheme().sound, sc = p.scale, L = sc.length;
    const semi = sc[((step % L) + L) % L] + 12 * Math.floor(step / L);
    return p.root * Math.pow(2, semi / 12);
  },
  /** One "instrument hit" in the current theme's voice. */
  voice(f, delay = 0, s = 1) {
    switch (currentTheme().sound.flavor) {
      case 'marimba': this.tone(f, { dur: 0.35, gain: 0.3 * s, delay }); this.tone(f * 4, { dur: 0.06, gain: 0.07 * s, delay }); break;
      case 'anvil': this.tone(f, { dur: 0.9, gain: 0.16 * s, delay }); this.tone(f * 2.76, { dur: 0.5, gain: 0.08 * s, delay });
        this.noise({ dur: 0.04, freq: 4500, gain: 0.12 * s, delay }); break;
      case 'glass': this.tone(f, { dur: 1.0, gain: 0.16 * s, delay }); this.tone(f * 2.01, { dur: 0.6, gain: 0.07 * s, delay }); break;
      case 'synth': this.tone(f, { type: 'sawtooth', dur: 0.5, gain: 0.07 * s, attack: 0.04, delay, detune: -9 });
        this.tone(f, { type: 'sawtooth', dur: 0.5, gain: 0.07 * s, attack: 0.04, delay, detune: 9 }); break;
      case 'laser': this.tone(f * 2, { type: 'square', dur: 0.16, gain: 0.07 * s, bend: 0.45, delay }); break;
      case 'drop': this.tone(f * 1.2, { dur: 0.16, gain: 0.25 * s, bend: 1.9, delay }); break;
      case 'earth': this.tone(f, { type: 'triangle', dur: 0.45, gain: 0.26 * s, delay });
        this.noise({ dur: 0.05, freq: 700, gain: 0.07 * s, delay, filter: 'lowpass' }); break;
    }
  },
  play(evt, n = 1) {
    if (!save.settings.sound) return;
    this.unlock(); if (!this.ctx) return;
    switch (evt) {
      case 'tap': this.tone(700, { dur: 0.05, gain: 0.05 }); break;
      case 'pick': this.voice(this.note(0), 0, 0.35); break;
      case 'place': this.voice(this.note(1 + Math.floor(Math.random() * 3)), 0, 0.6); break;
      case 'clear': for (let i = 0; i < 2 + n; i++) this.voice(this.note(2 + i + n), i * 0.07, 0.9); break;
      case 'invalid': this.tone(150, { type: 'triangle', dur: 0.15, gain: 0.14 }); break;
      case 'win': [0, 2, 4, 5, 7, 10].forEach((s, i) => this.voice(this.note(s + 3), i * 0.11, 1)); break;
      case 'lose': [4, 2, 0].forEach((s, i) => this.voice(this.note(s), i * 0.2, 0.8)); break;
    }
  },
};
function buzz(pattern) {
  if (!save.settings.haptics || !navigator.vibrate) return;
  try { navigator.vibrate(pattern); } catch (e) { /* some browsers throw */ }
}

// ---------------------------------------------------------------------
// 9. GAME STATE  - `g` is the whole running game; null on menus.
// ---------------------------------------------------------------------
let g = null;
const MODES = {};   // extra modes (Tumble Drop, Block Blaster) register here from modes.js
let screen = 'menu';
const currentTheme = () => THEMES[g ? g.themeIndex : save.settings.menuTheme];

function newGame(mode, opts) {
  const D = diff(), kid = !!D.helper;
  g = {
    mode, kid, diff: D,
    pool: (kid ? EASY_SHAPES : SHAPES).map(s => (s.cells.length >= 5 ? { ...s, weight: s.weight * D.bigPieces } : s)), level: opts.level || null, levelIndex: opts.levelIndex ?? null, shuffleIndex: opts.shuffleIndex ?? null,
    themeIndex: opts.themeIndex, rng: new Rng(opts.seed),
    board: opts.prefill || emptyBoard(), tray: [],
    score: 0, lines: 0, combo: 0, maxCombo: 0, sinceClear: 0, moves: 0, colorCleared: [0, 0, 0, 0, 0, 0],
    undoStack: [], undosLeft: D.undos, undosUsed: 0,
    over: false, lost: false, paused: false, drag: null,
    particles: [], fx: [], sfx: [], floaters: [], shake: 0, time: 0, selected: null,
    ambient: makeAmbient(THEMES[opts.themeIndex]),
  };
  loadArt(THEMES[opts.themeIndex]);
  if (MODES[mode]) MODES[mode].init(opts); else g.tray = makeTray(g);
  hideModal();
  showScreen('game');
  applyTheme(THEMES[g.themeIndex]);
  resize();
  updateHud();
}
function startAdventure(n) {
  const L = adventureLevel(n);
  const prefill = L.prefill > 0 ? makePrefill(new Rng(L.seed ^ 0x9e3779b9), L.prefill) : null;
  newGame('adventure', { level: L, levelIndex: n, themeIndex: L.zone, seed: L.seed, prefill });
}
function startShuffle() {
  const k = save.shuffle.cleared, seed = 5000 + k * 104729;
  const density = Math.min(0.4, 0.12 + k * 0.015 + diff().prefill);
  newGame('shuffle', { shuffleIndex: k, themeIndex: shuffleThemeFor(k), seed, prefill: makePrefill(new Rng(seed ^ 0xabcdef), density) });
}

/** Theme order for World Shuffle and Block Blaster: like drawing from a bag, every theme in the pool
    comes up once (in random order) before any repeats, and the same theme never comes twice in a row,
    even across games. The bag is kept in the save. */
function nextFromBag(name, pool) {
  const b = save.bags[name] || (save.bags[name] = { left: [], last: -1 });
  b.left = (b.left || []).filter(i => pool.includes(i));
  if (!b.left.length) {
    b.left = pool.slice();
    for (let i = b.left.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b.left[i], b.left[j]] = [b.left[j], b.left[i]]; }
    const n = b.left.length;                         // the next pick is the end of the list: keep it off the last theme
    if (n > 1 && b.left[n - 1] === b.last) [b.left[0], b.left[n - 1]] = [b.left[n - 1], b.left[0]];
  }
  const k = b.left.pop(); b.last = k; persist(); return k;
}
const ALL_WORLDS = [...Array(WORLDS).keys()];
/** World Shuffle mode: endless 8 x 8; every 1,000 points, the next world from the bag. */
function randomWorld() { return nextFromBag('world', ALL_WORLDS); }
function startClassic() {
  newGame('classic', { themeIndex: randomWorld(), seed: (Date.now() & 0xffffff) | 1 });
  g.nextWorldAt = CONFIG.classicWorldEvery; g.startTheme = g.themeIndex;
}
function classicWorldCheck() {
  if (g.score < g.nextWorldAt) return;
  g.nextWorldAt += CONFIG.classicWorldEvery; award('world_hop');
  g.themeIndex = randomWorld(); const t = THEMES[g.themeIndex];
  loadArt(t); g.ambient = makeAmbient(t); applyTheme(t); resize();
  confetti(); Sfx.play('win');
  playFx(5, L.W / 2, L.by + L.bs / 2, L.bs, L.bs, { dur: 1 });
  toast(`${g.score.toLocaleString()} points! Welcome to ${t.name} ${t.icon}`);
}
function goalProgress(goal) {
  switch (goal.type) {
    case 'score': return g.score;
    case 'lines': return g.lines;
    case 'combo': return g.maxCombo;
    case 'color': return g.colorCleared[goal.color];
  }
  return 0;
}
function goalLabel(goal, theme = currentTheme()) {
  switch (goal.type) {
    case 'score': return `Score ${goal.target}`;
    case 'lines': return `Clear ${goal.target} lines`;
    case 'combo': return `Combo x${goal.target}`;
    case 'color': return `Clear ${goal.target} ${theme.colorNames[goal.color]}`;
  }
}
const goalsMet = () => g.level.goals.every(goal => goalProgress(goal) >= goal.target);

function pushUndo() {
  g.undoStack.push({
    board: g.board.slice(), tray: g.tray.slice(), rng: g.rng.s,
    score: g.score, lines: g.lines, combo: g.combo, maxCombo: g.maxCombo, sinceClear: g.sinceClear,
    moves: g.moves, colorCleared: g.colorCleared.slice(), goalsDone: g.goalsDone ? g.goalsDone.slice() : null,
  });
  if (g.undoStack.length > g.diff.undos) g.undoStack.shift();
}
function undo() {
  if (!g || (g.over && !g.lost) || g.undosLeft <= 0 || !g.undoStack.length) { Sfx.play('invalid'); return; }
  const { rng, ...snap } = g.undoStack.pop();
  Object.assign(g, snap);
  g.rng.s = rng;     // rewind the dealer too, so redoing a move deals the same pieces
  g.undosLeft--; g.undosUsed++; g.selected = null;
  g.over = false; g.lost = false; g.paused = false;
  hideModal(); updateHud();
  buzz(15);
}

function tryPlace(slot, gx, gy) {
  const item = g.tray[slot];
  if (!item || !canPlace(g.board, item.shape, gx, gy)) return false;
  pushUndo();
  placeCells(g.board, item.shape, gx, gy, item.color);
  g.tray[slot] = null; g.moves++;
  let points = item.shape.cells.length;
  const lines = findFullLines(g.board), nLines = lines.rows.length + lines.cols.length;
  if (nLines > 0) {
    g.combo++; g.sinceClear = 0; g.maxCombo = Math.max(g.maxCombo, g.combo);
    const cleared = clearLines(g.board, lines);
    cleared.forEach(c => g.colorCleared[c.color]++);
    const bonus = 10 * nLines * nLines * g.combo;
    points += bonus; g.lines += nLines;
    save.stats.lines += nLines;
    spawnClearFx(cleared);
    boardClearFx(lines, g.combo, nLines);
    g.shake = Math.min(12, 3 + nLines * 3);
    Sfx.play('clear', nLines + g.combo - 1);
    buzz(nLines > 1 ? [25, 40, 35] : 25);
    floater(g.combo > 1 ? `+${bonus}  Combo x${g.combo}!` : `+${bonus}`);
    award('first_line');
    if (nLines >= 3) award('triple');
    if (g.combo >= 4) award('combo4');
  } else {
    if (++g.sinceClear >= CONFIG.comboWindow) g.combo = 0;
    Sfx.play('place'); buzz(10);
  }
  g.score += points;
  if (g.mode === 'classic') { classicWorldCheck(); if (g.score >= 10000) award('score10k'); }
  updateHud();

  // win is checked BEFORE the tray refills (matters for the leftover-tray rule)
  if (g.mode === 'adventure' && goalsMet()) return win(), true;
  if (g.mode === 'shuffle' && countFilled(g.board) === 0) return win(), true;
  if (g.tray.every(t => !t)) g.tray = makeTray(g);
  if (!g.tray.some(t => t && fitsAnywhere(g.board, t.shape))) {
    if (g.kid) helperBlast(); else lose();
  }
  return true;
}
/** Kid-Friendly: instead of game over, blast the two fullest rows and deal fresh pieces. */
function helperBlast() {
  const rows = [...Array(N).keys()]
    .map(y => ({ y, c: [...Array(N).keys()].filter(x => g.board[idx(x, y)] >= 0).length }))
    .sort((a, b) => b.c - a.c).slice(0, 2).map(r => r.y);
  spawnClearFx(clearLines(g.board, { rows, cols: [] }));
  g.tray = makeTray(g);
  toast('Helper Blast! 💥 Fresh pieces');
  Sfx.play('clear', 1); buzz([20, 30, 20]);
  if (g.mode === 'shuffle' && countFilled(g.board) === 0) win();
  updateHud();
}
function win() {
  g.over = true;
  updateHud();          // light the stars
  if (L) { playFx(5, L.W / 2, L.by + L.bs * 0.45, L.bs * 1.1, L.bs * 1.1, { dur: 1 }); playFx(4, L.W / 2, L.by + L.bs * 0.45, L.bs * 0.7, L.bs * 0.7, { delay: 0.15, dur: 0.9 }); }
  Sfx.play('win'); buzz([30, 50, 30, 50, 70]);
  confetti();
  let stars = 0, newBest = false;
  if (g.mode === 'adventure') {
    const n = g.levelIndex;
    stars = g.kid ? 3 : Math.max(1, 3 - g.undosUsed);
    save.stars[n] = Math.max(save.stars[n] || 0, stars);
    newBest = g.score > (save.levelBest[n] || 0);
    if (newBest) save.levelBest[n] = g.score;
    if (stars === 3 && g.undosUsed === 0) award('no_undo');
    if ((n + 1) % CONFIG.levelsPerZone === 0) award('zone_' + Math.floor(n / CONFIG.levelsPerZone));
    if (totalStars() >= 50) award('stars50');
    if (n === TOTAL_LEVELS - 1) award('adventure_done');
  } else if (MODES[g.mode]) {
    newBest = g.score > (save.best[g.mode] || 0);
    if (newBest) save.best[g.mode] = g.score;
    if (MODES[g.mode].onWin) MODES[g.mode].onWin();
  } else {
    save.shuffle.cleared++;
    newBest = g.score > save.best.shuffle;
    if (newBest) save.best.shuffle = g.score;
    award('shuffle1');
    if (save.shuffle.cleared >= 10) award('shuffle10');
  }
  persist();
  setTimeout(() => showResult(true, stars, newBest), 900);
}
function lose() {
  g.over = true; g.lost = true;
  let newBest = false;
  if (MODES[g.mode] || g.mode === 'classic') { newBest = g.score > (save.best[g.mode] || 0); if (newBest) save.best[g.mode] = g.score; }
  Sfx.play('lose'); buzz([60, 40, 60]);
  persist();
  setTimeout(() => { if (g && g.lost) showResult(false, 0, newBest); }, 600);
}

// ---------------------------------------------------------------------
// 10. INPUT  - pointer events cover touch, mouse and pen in one API.
//     The dragged piece floats ABOVE the finger (fingerLiftCells) so
//     the player can see where it will land.
// ---------------------------------------------------------------------
const canvas = document.getElementById('game-canvas');
let ctx = canvas.getContext('2d');   // `let` so small icons can borrow the block painter
const stage = document.getElementById('stage');
let L = null; // layout, rebuilt on resize

function localPoint(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function hitTray(p) {
  if (!L) return -1;
  return L.trayRects.findIndex(r => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y - 10 && p.y <= r.y + r.h + 20);
}
function updateDrag(p) {
  const d = g.drag, item = g.tray[d.slot], cs = L.cell;
  d.px = p.x - (item.shape.w * cs) / 2;
  d.py = p.y - CONFIG.fingerLiftCells * cs - item.shape.h * cs;
  d.gx = Math.round((d.px - L.bx) / cs);
  d.gy = Math.round((d.py - L.by) / cs);
  d.valid = canPlace(g.board, item.shape, d.gx, d.gy);
  d.preview = null;
  if (d.valid) {                                   // which lines would this clear?
    const b = g.board.slice(); placeCells(b, item.shape, d.gx, d.gy, item.color);
    const lines = findFullLines(b);
    if (lines.rows.length || lines.cols.length) d.preview = lines;
  }
}
canvas.addEventListener('pointerdown', e => {
  if (g && MODES[g.mode]) return MODES[g.mode].pointer('down', e);
  if (!g || g.over || g.paused || g.drag) return;
  Sfx.unlock();
  const p = localPoint(e), slot = hitTray(p);
  if (slot < 0 && g.selected !== null && g.tray[g.selected]) {   // tap-to-place: second tap on the board
    const item = g.tray[g.selected], cs = L.cell;
    const gx = Math.round((p.x - L.bx) / cs - item.shape.w / 2), gy = Math.round((p.y - L.by) / cs - item.shape.h / 2);
    if (tryPlace(g.selected, gx, gy)) g.selected = null;
    else { Sfx.play('invalid'); buzz(30); }
    return;
  }
  if (slot < 0 || !g.tray[slot]) return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  g.drag = { slot, id: e.pointerId, x0: p.x, y0: p.y, t0: performance.now() };
  updateDrag(p);
  Sfx.play('pick'); buzz(8);
});
canvas.addEventListener('pointermove', e => {
  if (g && MODES[g.mode]) return MODES[g.mode].pointer('move', e);
  if (g && g.drag && g.drag.id === e.pointerId) updateDrag(localPoint(e));
});
canvas.addEventListener('pointerup', e => {
  if (g && MODES[g.mode]) return MODES[g.mode].pointer('up', e);
  if (!g || !g.drag || g.drag.id !== e.pointerId) return;
  const d = g.drag; g.drag = null;
  const p = localPoint(e);
  if (Math.hypot(p.x - d.x0, p.y - d.y0) < 12 && performance.now() - d.t0 < 350) {   // a tap, not a drag: select it
    g.selected = g.selected === d.slot ? null : d.slot;
    return;
  }
  g.selected = null;
  if (d.valid) tryPlace(d.slot, d.gx, d.gy);
  else if (d.py < L.by + L.bs) { Sfx.play('invalid'); buzz(30); }   // dropped on the board but blocked
});
canvas.addEventListener('pointercancel', e => { if (g && MODES[g.mode]) return MODES[g.mode].pointer('cancel', e); if (g) g.drag = null; });
canvas.addEventListener('contextmenu', e => e.preventDefault());

function resize() {
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = r.width, H = r.height;
  const art = g && ART[THEMES[g.themeIndex].id], framed = !!(art && art.frame);
  const cell = framed ? Math.floor(Math.min(W * 0.97 / (N + 1.7), H * 0.68 / (N + 2.2)))   // room for the painted frame
                      : Math.floor(Math.min(W * 0.92, H * 0.68) / N);
  const framePad = Math.round(cell * 0.62);
  const bs = cell * N, bx = Math.round((W - bs) / 2), by = framed ? Math.round(framePad * 1.6) : 10;
  const trayTop = by + bs + (framed ? framePad * 1.4 + 10 : 18), trayH = Math.max(60, Math.min(H - trayTop - 6, cell * 3.4));
  const gap = 10, slotW = Math.min((W - gap * 4) / 3, cell * 3.6);
  const startX = (W - (slotW * 3 + gap * 2)) / 2;
  const trayRects = [0, 1, 2].map(i => ({ x: startX + i * (slotW + gap), y: trayTop, w: slotW, h: trayH }));
  L = { dpr, framePad, W, H, cell, bs, bx, by, trayRects, mini: Math.min(cell * 0.62, (slotW - 10) / 4.3, (trayH - 10) / 4.3) };   // 5-long pieces may overhang the box edge a little
  if (g) g.drag = null;
  if (g && MODES[g.mode]) MODES[g.mode].layout(W, H, dpr);
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------------
// 11. RENDER LOOP  - requestAnimationFrame gives ~60 fps; dt (seconds
//     since last frame) keeps animation speed the same on any phone.
// ---------------------------------------------------------------------
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function rr(x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16, gg = (n >> 8) & 255, b = n & 255;
  const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
  r = Math.round((t - r) * p + r); gg = Math.round((t - gg) * p + gg); b = Math.round((t - b) * p + b);
  return `rgb(${r},${gg},${b})`;
}

/* ---- Optional painted art ------------------------------------------
   Drop files into assets/<theme id>/ and they replace the drawn look:
     bg.jpg            full-screen background (portrait, no board in it)
     block-1.png..6    one tile per colour, square, transparent corners
     frame.png         board frame, transparent middle
     cell.png          empty board square
   Any missing file just falls back to the code-drawn version. */
const ART = {};
function loadArt(theme) {
  if (ART[theme.id]) return ART[theme.id];
  const a = ART[theme.id] = { blocks: [] };
  const load = (name, set) => { const im = new Image(); im.onload = () => set(im); im.onerror = () => {}; im.src = `assets/${theme.id}/${name}`; };
  load('bg.jpg', im => { a.bg = im; if (g && THEMES[g.themeIndex] === theme) applyTheme(theme); });
  for (let i = 0; i < 6; i++) load(`block-${i + 1}.png`, im => { a.blocks[i] = im; iconCache.clear(); if (g) updateHud(); });
  load('frame.png', im => {
    a.frameBox = measureFrame(im);
    if (!a.frameBox) return;                      // couldn't read it (opened from file://): keep the drawn frame
    a.frame = im;
    if (g && THEMES[g.themeIndex] === theme) resize();
  });
  load('cell.png', im => { a.cell = im; });
  a.fx = [];
  for (let i = 0; i < 6; i++) load(`fx-${i + 1}.png`, im => { a.fx[i] = im; });
  return a;
}

/** Finds where a frame picture's opening and edges are, by reading its transparency once. */
function measureFrame(im) {
  try {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0, S, S);
    const d = x.getImageData(0, 0, S, S).data, A = (px, py) => d[(py * S + px) * 4 + 3], m = S >> 1;
    let il = m, ir = m, it = m, ib = m;                      // opening: walk out from the centre
    while (il > 0 && A(il, m) < 128) il--; while (ir < S - 1 && A(ir, m) < 128) ir++;
    while (it > 0 && A(m, it) < 128) it--; while (ib < S - 1 && A(m, ib) < 128) ib++;
    let ol = 0, or = S - 1, ot = 0, ob = S - 1;              // outer edge: walk in from the sides
    const solid = (px, py) => A(px, py) > 40;
    const rowHit = y => { for (let xx = 0; xx < S; xx++) if (solid(xx, y)) return true; return false; };
    const colHit = xx => { for (let y = 0; y < S; y++) if (solid(xx, y)) return true; return false; };
    while (ot < it && !rowHit(ot)) ot++; while (ob > ib && !rowHit(ob)) ob--;
    while (ol < il && !colHit(ol)) ol++; while (or > ir && !colHit(or)) or--;
    let lm = 0; while (lm < il && A(lm, m) < 128) lm++;      // solid wood edge on the middle row (ignores moss)
    const k = im.width / S;
    return { ol: ol * k, ot: ot * k, or: (or + 1) * k, ob: (ob + 1) * k, il: (il + 1) * k, it: (it + 1) * k, ir: ir * k, ib: ib * k, side: (il + 1 - lm) * k };
  } catch (e) { return null; }
}
/** Draws a frame picture around a rectangle: corners keep their shape, the sides stretch to fit. */
function drawFrameArt(im, f, B, pad) {
  const sc = pad / f.side;
  const sx = [f.ol, f.il, f.ir, f.or], sy = [f.ot, f.it, f.ib, f.ob];
  const dx = [B.x - (f.il - f.ol) * sc, B.x, B.x + B.w, B.x + B.w + (f.or - f.ir) * sc];
  const dy = [B.y - (f.it - f.ot) * sc, B.y, B.y + B.h, B.y + B.h + (f.ob - f.ib) * sc];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    if (r === 1 && c === 1) continue;                        // the opening
    ctx.drawImage(im, sx[c], sy[r], sx[c + 1] - sx[c], sy[r + 1] - sy[r], dx[c], dy[r], dx[c + 1] - dx[c], dy[r + 1] - dy[r]);
  }
}

/** The keystone block. Style comes from the theme; the symbol tells colours apart without colour. */
function drawBlock(x, y, s, colorIndex, theme, alpha = 1) {
  const color = theme.blocks[colorIndex], pad = s * 0.05, X = x + pad, Y = y + pad, S = s - pad * 2, r = S * 0.18;
  ctx.globalAlpha = alpha;
  const art = ART[theme.id];
  if (art && art.blocks[colorIndex]) {               // painted tile from assets/<theme>/ wins over drawing
    ctx.drawImage(art.blocks[colorIndex], x + s * 0.02, y + s * 0.02, s * 0.96, s * 0.96);
    ctx.globalAlpha = 1;
    return;
  }
  if (theme.style === 'neon') {
    ctx.fillStyle = shade(color, -0.82); rr(X, Y, S, S, r); ctx.fill();
    ctx.shadowColor = color; ctx.shadowBlur = s * 0.3;
    ctx.lineWidth = Math.max(2, s * 0.08); ctx.strokeStyle = color; rr(X + S * 0.06, Y + S * 0.06, S * 0.88, S * 0.88, r); ctx.stroke();
    ctx.shadowBlur = 0;
  } else {
    const grad = ctx.createLinearGradient(X, Y, X + (theme.style === 'metal' ? S : 0), Y + S);
    if (theme.style === 'metal') {
      grad.addColorStop(0, shade(color, 0.5)); grad.addColorStop(0.45, color);
      grad.addColorStop(0.55, shade(color, -0.2)); grad.addColorStop(1, shade(color, 0.15));
    } else if (theme.style === 'bubble') {          // sea glass: see-through, bright rim
      grad.addColorStop(0, shade(color, 0.35)); grad.addColorStop(1, shade(color, -0.25));
      ctx.globalAlpha = alpha * 0.82;
    } else { grad.addColorStop(0, shade(color, 0.22)); grad.addColorStop(1, shade(color, -0.22)); }
    ctx.fillStyle = grad; rr(X, Y, S, S, r); ctx.fill();
    ctx.globalAlpha = alpha;
    if (theme.style === 'bubble') { ctx.lineWidth = Math.max(1.5, s * 0.05); ctx.strokeStyle = shade(color, 0.55); rr(X, Y, S, S, r); ctx.stroke(); }
    if (theme.style === 'rune') {                    // carved wood: a darker inset edge
      ctx.lineWidth = Math.max(1.5, s * 0.06); ctx.strokeStyle = shade(color, -0.35); rr(X + S * 0.07, Y + S * 0.07, S * 0.86, S * 0.86, r * 0.7); ctx.stroke();
    }
    // bevel: dark bottom lip + light top shine (the chunky toy-block look)
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; rr(X, Y + S * 0.84, S, S * 0.16, r * 0.6); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.30)'; rr(X + S * 0.1, Y + S * 0.07, S * 0.8, S * 0.18, r * 0.6); ctx.fill();
  }
  if (s >= 14) drawSymbol(theme.symbols[colorIndex], X + S / 2, Y + S / 2, S * 0.3, color, theme, colorIndex);
  ctx.globalAlpha = 1;
}
function drawSymbol(kind, cx, cy, r, color, theme, ci) {
  const dark = shade(color, -0.4), light = 'rgba(255,255,255,0.75)';
  ctx.save(); ctx.translate(cx, cy);
  ctx.lineWidth = Math.max(1.5, r * 0.18); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = dark; ctx.fillStyle = dark;
  const circle = (x, y, rad) => { ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); };
  if (kind.startsWith('emoji:')) {
    // Emoji used as a one-colour silhouette: carved (dark + light edge) or glowing (sea glass)
    const ch = kind.slice(6), size = r * 2.6, dpr = (L && L.dpr) || 1;
    const glow = theme.style === 'bubble';
    const main = glyphSprite(ch, size * dpr, glow ? shade(color, 0.75) : shade(color, -0.45));
    const edge = glyphSprite(ch, size * dpr, glow ? 'rgba(255,255,255,0.35)' : shade(color, 0.35));
    const w = main.width / dpr;
    ctx.drawImage(edge, -w / 2, -w / 2 + (glow ? 0 : 1.2), w, w);
    ctx.drawImage(main, -w / 2, -w / 2, w, w);
    ctx.restore();
    return;
  }
  switch (kind) {
    case 'leaf': case 'leaf2':
      ctx.rotate(kind === 'leaf' ? -0.6 : 0.6);
      ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.stroke(); break;
    case 'sun':
      circle(0, 0, r * 0.45); ctx.stroke();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke(); } break;
    case 'flower': case 'petal':
      for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; circle(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.36); kind === 'flower' ? ctx.fill() : ctx.stroke(); }
      ctx.fillStyle = light; circle(0, 0, r * 0.25); ctx.fill(); break;
    case 'drop':
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.9, r * 0.2, 0, r); ctx.quadraticCurveTo(-r * 0.9, r * 0.2, 0, -r); ctx.stroke(); break;
    case 'rivet':
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => { circle(a * r * 1.25, b * r * 1.25, r * 0.16); ctx.fill(); });
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(-r, i * r * 0.3 - r * 0.3); ctx.lineTo(r, i * r * 0.3 + r * 0.3); ctx.stroke(); }
      break;
    case 'gem': {
      const k = r * 1.15, sides = [8, 6, 8, 6, 8, 6][ci];
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); for (let i = 0; i < sides; i++) { const a = i * Math.PI * 2 / sides + Math.PI / sides; ctx.lineTo(Math.cos(a) * k, Math.sin(a) * k); } ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); for (let i = 0; i < sides; i++) { const a = i * Math.PI * 2 / sides + Math.PI / sides; ctx.lineTo(Math.cos(a) * k * 0.5, Math.sin(a) * k * 0.5); } ctx.closePath(); ctx.stroke();
      break; }
    case 'galaxy':
      ctx.strokeStyle = light; ctx.lineWidth = Math.max(1.2, r * 0.14);
      for (let arm = 0; arm < 2; arm++) { ctx.beginPath(); for (let t = 0; t < 2.6; t += 0.2) { const rad = r * t / 2.6, a = t * 2 + arm * Math.PI; ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); } ctx.stroke(); } break;
    case 'planet':
      ctx.fillStyle = light; circle(0, 0, r * 0.55); ctx.fill();
      ctx.strokeStyle = light; ctx.beginPath(); ctx.ellipse(0, 0, r * 1.1, r * 0.35, -0.4, 0, Math.PI * 2); ctx.stroke(); break;
    case 'comet':
      ctx.fillStyle = light; circle(r * 0.45, -r * 0.45, r * 0.35); ctx.fill();
      ctx.strokeStyle = light; ctx.beginPath(); ctx.moveTo(r * 0.2, -r * 0.2); ctx.lineTo(-r, r); ctx.stroke(); break;
    case 'crater':
      [[-0.4, -0.3, 0.35], [0.45, 0.1, 0.28], [-0.1, 0.5, 0.22]].forEach(([a, b, c]) => { circle(a * r, b * r, c * r); ctx.stroke(); }); break;
    case 'star':
      ctx.fillStyle = theme.style === 'glow' ? '#fff3c4' : light;
      ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r; ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); } ctx.closePath(); ctx.fill(); break;
    case 'circuit': {
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, r * 0.15);
      const paths = [[[-1, -1], [0, -1], [0, 0], [1, 0]], [[-1, 0], [0, 0], [0, 1]], [[-1, 1], [-1, 0], [1, 0]], [[0, -1], [0, 1], [1, 1]], [[-1, -1], [1, 1]], [[1, -1], [-1, 1], [-1, 0]]][ci];
      ctx.beginPath(); paths.forEach(([a, b], i) => (i ? ctx.lineTo(a * r, b * r) : ctx.moveTo(a * r, b * r))); ctx.stroke();
      ctx.fillStyle = color; const [ex, ey] = paths[paths.length - 1]; circle(ex * r, ey * r, r * 0.2); ctx.fill(); break; }
    case 'bubble':
      ctx.strokeStyle = light; circle(0, 0, r * 0.75); ctx.stroke(); circle(-r * 0.25, -r * 0.25, r * 0.15); ctx.fillStyle = light; ctx.fill(); break;
    case 'shell':
      ctx.beginPath(); ctx.arc(0, r * 0.4, r, Math.PI, 0); ctx.closePath(); ctx.stroke();
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(0, r * 0.4); ctx.lineTo(i * r * 0.6, -r * 0.5); ctx.stroke(); } break;
    case 'fish':
      ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 0.65, r * 0.4, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(r * 0.5, 0); ctx.lineTo(r, -r * 0.4); ctx.lineTo(r, r * 0.4); ctx.closePath(); ctx.stroke(); break;
    case 'rune': {
      const runes = [[[0, -1], [0, 1], [0, -0.4], [0.7, -1]], [[-0.6, 1], [0, -1], [0.6, 1]], [[0, -1], [0, 1], [0, 0], [0.7, -0.5], [0, -1]],
        [[-0.6, -1], [-0.6, 1], [0.6, -1], [0.6, 1]], [[0, -1], [0, 1], [-0.7, -0.4], [0.7, 0.4]], [[-0.6, -1], [0.6, 0], [-0.6, 1]]][ci];
      ctx.strokeStyle = shade(color, -0.5); ctx.lineWidth = Math.max(2, r * 0.22);
      ctx.beginPath(); runes.forEach(([a, b], i) => (i ? ctx.lineTo(a * r, b * r) : ctx.moveTo(a * r, b * r))); ctx.stroke(); break; }
  }
  ctx.restore();
}
/** Draws an emoji once into a small canvas, then recolours it to a flat silhouette. Cached. */
const glyphCache = new Map();
function glyphSprite(ch, px, color) {
  px = Math.max(8, Math.round(px));
  const key = ch + '|' + px + '|' + color;
  let c = glyphCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  const s = Math.ceil(px * 1.35); c.width = c.height = s;
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `${px}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
  x.fillText(ch, s / 2, s / 2 + px * 0.06);
  x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, s, s);
  if (glyphCache.size > 400) glyphCache.clear();
  glyphCache.set(key, c);
  return c;
}
function drawPiece(item, x, y, cs, theme, alpha = 1) {
  for (const [cx, cy] of item.shape.cells) drawBlock(x + cx * cs, y + cy * cs, cs, item.color, theme, alpha);
}

function spawnClearFx(cleared) {
  const t = THEMES[g.themeIndex], cs = L ? L.cell : 40;
  for (const c of cleared) {
    const x = c.i % N, y = Math.floor(c.i / N);
    g.fx.push({ x, y, color: c.color, t: 0 });
    if (reduceMotion) continue;
    const cx = L.bx + (x + 0.5) * cs, cy = L.by + (y + 0.5) * cs;
    for (let k = 0; k < t.particle.count; k++) addParticle(cx, cy, t.blocks[c.color], t.particle, 1);
  }
}
function addParticle(x, y, color, cfg, speed) {
  if (g.particles.length > 500) return;
  const a = Math.random() * Math.PI * 2, v = (60 + Math.random() * 220) * speed, life = 0.6 + Math.random() * 0.6;
  g.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, g: cfg.gravity, shape: cfg.shape, color,
    life, max: life, size: 3 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 8, seed: Math.random() * 6 });
}
function confetti() {
  if (reduceMotion || !L) return;
  const t = THEMES[g.themeIndex];
  for (let i = 0; i < 90; i++) addParticle(L.W / 2, L.by + L.bs * 0.4, t.blocks[i % 6], { shape: i % 2 ? t.particle.shape : 'confetti', gravity: 320 }, 1.8);
}
/* Painted special effects (assets/<theme>/fx-1..6.png):
   1 row beam  2 column beam  3 cross  4 starburst  5 ring  6 streak.
   Beams sweep out along their line; the rest pop and fade. Nothing shows if a theme has no effect art. */
function playFx(kind, x, y, w, h, opt = {}) {
  const art = ART[THEMES[g.themeIndex].id], im = art && art.fx && art.fx[kind - 1];
  if (!im || !g || reduceMotion) return;
  g.sfx.push({ im, kind, x, y, w, h, rot: opt.rot || 0, t: -(opt.delay || 0), dur: opt.dur || (kind <= 2 ? 0.5 : 0.6), delay: opt.delay || 0 });
}
function drawFx() {
  for (const f of g.sfx) {
    if (f.t < 0) continue;
    const k = Math.min(1, f.t / f.dur), ease = 1 - Math.pow(1 - k, 3);
    const alpha = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
    const sx = f.kind === 1 ? 0.35 + 0.75 * ease : f.kind === 2 ? 1 : 0.55 + 0.6 * ease;
    const sy = f.kind === 2 ? 0.35 + 0.75 * ease : f.kind === 1 ? 1 : 0.55 + 0.6 * ease;
    ctx.save(); ctx.globalAlpha = Math.max(0, alpha); ctx.globalCompositeOperation = 'screen';
    ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(sx, sy);
    ctx.drawImage(f.im, -f.w / 2, -f.h / 2, f.w, f.h);
    ctx.restore();
  }
}
/** The effects for clearing rows and columns on the 8 x 8 board. */
function boardClearFx(lines, combo, nLines) {
  const cs = L.cell, cx = L.bx + L.bs / 2, cy = L.by + L.bs / 2;
  lines.rows.forEach((y, k) => playFx(1, cx, L.by + (y + 0.5) * cs, L.bs * 1.2, cs * 2, { delay: k * 0.05 }));
  lines.cols.forEach((x, k) => playFx(2, L.bx + (x + 0.5) * cs, cy, cs * 2, L.bs * 1.2, { delay: k * 0.05 }));
  lines.rows.forEach(y => lines.cols.forEach(x => playFx(3, L.bx + (x + 0.5) * cs, L.by + (y + 0.5) * cs, cs * 3.4, cs * 3.4, { delay: 0.08 })));
  if (nLines >= 3) playFx(5, cx, cy, L.bs * 0.95, L.bs * 0.95, { delay: 0.1, dur: 0.8 });
  else if (combo >= 2) playFx(4, cx, cy, cs * 4.5, cs * 4.5, { delay: 0.1 });
}
function floater(text) { g.floaters.push({ text, x: L.W / 2, y: L.by + L.bs * 0.45, life: 1.3, max: 1.3 }); }

function update(dt) {
  g.time += dt;
  updateAmbient(dt);
  for (const p of g.particles) {
    p.life -= dt; p.vy += p.g * dt; p.vx *= 1 - 1.2 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    if (p.shape === 'leafdrift' || p.shape === 'leaf') p.x += Math.sin(p.life * 5 + p.seed) * 30 * dt;
  }
  g.particles = g.particles.filter(p => p.life > 0);
  for (const f of g.fx) f.t += dt;
  g.fx = g.fx.filter(f => f.t < 0.35);
  for (const f of g.floaters) { f.life -= dt; f.y -= 45 * dt; }
  g.floaters = g.floaters.filter(f => f.life > 0);
  g.shake = Math.max(0, g.shake - 40 * dt);
  for (const f of g.sfx) f.t += dt;
  g.sfx = g.sfx.filter(f => f.t < f.dur);
  if (MODES[g.mode]) MODES[g.mode].update(dt);
}

function drawParticle(p) {
  ctx.globalAlpha = Math.max(0, p.life / p.max);
  ctx.save(); ctx.translate(p.x, p.y);
  const s = p.size;
  ctx.fillStyle = p.color; ctx.strokeStyle = p.color;
  switch (p.shape) {
    case 'leaf': case 'leafdrift': ctx.rotate(p.rot); ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.45, 0, 0, Math.PI * 2); ctx.fill(); break;
    case 'spark': ctx.rotate(Math.atan2(p.vy, p.vx)); ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-s * 1.4, 0); ctx.lineTo(s * 1.4, 0); ctx.stroke(); break;
    case 'sparkle': ctx.rotate(p.rot); ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.35, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.35, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = p.color; ctx.fillRect(-s * 0.15, -s * 0.15, s * 0.3, s * 0.3); break;
    case 'star': ctx.rotate(p.rot); ctx.fillStyle = '#fff6cf'; ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, r = i % 2 ? s * 0.4 : s; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.fill(); break;
    case 'neon': ctx.globalCompositeOperation = 'lighter'; ctx.beginPath(); ctx.arc(0, 0, s * 0.7, 0, Math.PI * 2); ctx.fill(); break;
    case 'bubble': ctx.lineWidth = 1.5; ctx.strokeStyle = '#bff6ff'; ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.stroke(); break;
    case 'confetti': ctx.rotate(p.rot); ctx.fillRect(-s * 0.6, -s * 0.3, s * 1.2, s * 0.6); break;
  }
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

/* ---- Theme scenery: ambient life, board frames, tray holders -------- */
function makeAmbient(theme) {
  const r = new Rng(4242), n = { space: 70, sea: 24, jungle: 10, woodland: 18, crystal: 16, forge: 16, neon: 0 }[theme.id] || 0;
  return Array.from({ length: n }, () => ({ x: r.next(), y: r.next(), s: r.next(), p: r.next() * 6.28 }));
}
function updateAmbient(dt) {
  const id = THEMES[g.themeIndex].id, wrapUp = a => { if (a.y < -0.05) { a.y = 1.05; a.x = Math.random(); } };
  for (const a of g.ambient) {
    if (id === 'sea') { a.y -= dt * (0.03 + a.s * 0.05); a.x += Math.sin(g.time * 2 + a.p) * dt * 0.004; wrapUp(a); }
    else if (id === 'forge') { a.y -= dt * (0.05 + a.s * 0.07); a.x += Math.sin(g.time * 3 + a.p) * dt * 0.01; wrapUp(a); }
    else if (id === 'woodland' || id === 'jungle') {
      if (a.s < 0.45) { a.y += dt * (0.025 + a.s * 0.04); a.x += Math.sin(g.time + a.p) * dt * 0.02; if (a.y > 1.05) { a.y = -0.05; a.x = Math.random(); } }
      else { a.x += Math.sin(g.time * 0.7 + a.p) * dt * 0.02; a.y += Math.cos(g.time * 0.5 + a.p * 2) * dt * 0.015; }
    }
  }
}
function drawBackdrop(t) {
  const W = L.W, H = L.H, time = g.time;
  ctx.save();
  if (t.id === 'sea') {                                   // light rays from the surface
    for (let i = 0; i < 4; i++) {
      const x = W * (0.15 + i * 0.25) + Math.sin(time * 0.3 + i) * 20;
      const grad = ctx.createLinearGradient(0, 0, 0, H * 0.8);
      grad.addColorStop(0, 'rgba(180,255,250,0.10)'); grad.addColorStop(1, 'rgba(180,255,250,0)');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.moveTo(x - 18, 0); ctx.lineTo(x + 18, 0); ctx.lineTo(x + 70, H * 0.8); ctx.lineTo(x - 40, H * 0.8); ctx.fill();
    }
  }
  if (t.id === 'neon') {                                  // retro perspective grid
    ctx.strokeStyle = 'rgba(255,79,216,0.22)'; ctx.lineWidth = 1;
    const hy = H * 0.55, vx = W / 2;
    for (let i = -8; i <= 8; i++) { ctx.beginPath(); ctx.moveTo(vx, hy); ctx.lineTo(vx + i * W * 0.25, H); ctx.stroke(); }
    for (let k = 0; k < 8; k++) { const y = hy + (H - hy) * Math.pow(((k + (time * 0.4) % 1) / 8), 2); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  }
  if (t.id === 'space') {                                 // a comet every few seconds
    const k = (time % 7) / 1.2;
    if (k < 1) { const x = W * (1.1 - k * 1.2), y = H * (0.05 + k * 0.35);
      const grad = ctx.createLinearGradient(x, y, x + 90, y - 30); grad.addColorStop(0, 'rgba(255,255,255,0.9)'); grad.addColorStop(1, 'rgba(120,180,255,0)');
      ctx.strokeStyle = grad; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 90, y - 30); ctx.stroke(); }
  }
  for (const a of g.ambient) {
    const X = a.x * W, Y = a.y * H, tw = 0.5 + 0.5 * Math.sin(time * 1.6 + a.p * 3);
    switch (t.id) {
      case 'sea': ctx.globalAlpha = 0.35; ctx.strokeStyle = '#c8fff8'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(X, Y, 2 + a.s * 6, 0, 7); ctx.stroke(); break;
      case 'forge': ctx.globalAlpha = 0.4 + 0.6 * tw; ctx.fillStyle = a.s > 0.5 ? '#ffb347' : '#ff7a2a'; ctx.beginPath(); ctx.arc(X, Y, 1.2 + a.s * 2, 0, 7); ctx.fill(); break;
      case 'space': ctx.globalAlpha = 0.3 + 0.7 * tw; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(X, Y, 0.6 + a.s * 1.5, 0, 7); ctx.fill(); break;
      case 'crystal': ctx.globalAlpha = tw; ctx.fillStyle = '#e9d8ff'; ctx.beginPath(); const q = 2 + a.s * 4;
        ctx.moveTo(X, Y - q); ctx.lineTo(X + q * 0.3, Y); ctx.lineTo(X, Y + q); ctx.lineTo(X - q * 0.3, Y); ctx.fill(); break;
      case 'jungle': case 'woodland':
        if (a.s < 0.45) { ctx.globalAlpha = 0.8; ctx.fillStyle = t.id === 'woodland' ? (a.p > 3 ? '#e08a2a' : '#d9b23a') : '#7bd35a';
          ctx.save(); ctx.translate(X, Y); ctx.rotate(time + a.p); ctx.beginPath(); ctx.ellipse(0, 0, 6, 2.6, 0, 0, 7); ctx.fill(); ctx.restore(); }
        else if (t.id === 'woodland') { ctx.globalAlpha = 0.25 + 0.75 * tw; ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = '#ffe680';
          ctx.shadowColor = '#ffe680'; ctx.shadowBlur = 8; ctx.beginPath(); ctx.arc(X, Y, 1.8, 0, 7); ctx.fill(); ctx.shadowBlur = 0; ctx.globalCompositeOperation = 'source-over'; }
        break;
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}
const frameRect = () => ({ x: L.bx - 12, y: L.by - 12, w: L.bs + 24, h: L.bs + 24 });
function drawFrame(t) {
  const R = frameRect(), art = ART[t.id];
  ctx.save();
  if (art && art.frame) { ctx.fillStyle = t.board; rr(L.bx - 4, L.by - 4, L.bs + 8, L.bs + 8, 6); ctx.fill();
    drawFrameArt(art.frame, art.frameBox, { x: L.bx - 4, y: L.by - 4, w: L.bs + 8, h: L.bs + 8 }, L.framePad); }
  else if (t.id === 'sea') {
    ctx.fillStyle = 'rgba(120,235,230,0.16)'; rr(R.x, R.y, R.w, R.h, 22); ctx.fill();
    ctx.strokeStyle = 'rgba(140,250,240,0.75)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(R.x + 24, R.y + 4); ctx.lineTo(R.x + R.w - 24, R.y + 4); ctx.stroke();
  } else if (t.id === 'neon') {
    ctx.fillStyle = '#120626'; rr(R.x, R.y, R.w, R.h, 14); ctx.fill();
  } else {
    const grad = ctx.createLinearGradient(R.x, R.y, R.x, R.y + R.h);
    const metal = t.id === 'space', base = t.frame;
    grad.addColorStop(0, shade(base, metal ? 0.45 : 0.18)); grad.addColorStop(0.5, base); grad.addColorStop(1, shade(base, metal ? 0.1 : -0.3));
    ctx.fillStyle = grad; rr(R.x, R.y, R.w, R.h, t.id === 'woodland' || t.id === 'jungle' ? 16 : 20); ctx.fill();
    if (t.id === 'woodland' || t.id === 'jungle') {           // wood grain on the frame
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1;
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(R.x + 6, R.y + 4 + k * 3); ctx.bezierCurveTo(R.x + R.w * 0.3, R.y + 2 + k * 3, R.x + R.w * 0.7, R.y + 7 + k * 3, R.x + R.w - 6, R.y + 4 + k * 3); ctx.stroke(); }
    }
  }
  ctx.fillStyle = t.board; rr(L.bx - 4, L.by - 4, L.bs + 8, L.bs + 8, 12); ctx.fill();
  if (t.id === 'space') for (const a of g.ambient.slice(0, 25)) {     // stars inside the board too
    ctx.globalAlpha = 0.5; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(L.bx + a.y * L.bs, L.by + a.x * L.bs, 0.8 + a.s, 0, 7); ctx.fill();
  }
  ctx.restore();
}
function drawEmptyCell(t, px, py, cs, i) {
  const art = ART[t.id];
  if (art && art.cell) { ctx.drawImage(art.cell, px + 1, py + 1, cs - 2, cs - 2); return; }
  ctx.fillStyle = t.empty; rr(px + 2, py + 2, cs - 4, cs - 4, cs * 0.14); ctx.fill();
  if (t.id === 'woodland') {                                    // plank grain, different per square
    ctx.strokeStyle = 'rgba(60,35,15,0.28)'; ctx.lineWidth = 1;
    for (let k = 0; k < 3; k++) { const yy = py + cs * (0.25 + k * 0.25) + ((i * 7 + k * 3) % 5) - 2;
      ctx.beginPath(); ctx.moveTo(px + 4, yy); ctx.bezierCurveTo(px + cs * 0.35, yy - 3, px + cs * 0.65, yy + 3, px + cs - 4, yy); ctx.stroke(); }
    ctx.fillStyle = 'rgba(255,230,190,0.10)'; ctx.fillRect(px + 3, py + 3, cs - 6, 2);
  } else if (t.id === 'sea') {
    ctx.strokeStyle = 'rgba(140,240,235,0.12)'; ctx.lineWidth = 1; rr(px + 2, py + 2, cs - 4, cs - 4, cs * 0.14); ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.16)'; rr(px + 2, py + 2, cs - 4, cs * 0.18, cs * 0.12); ctx.fill();   // inner shadow at top = sunken square
  }
}
function gear(x, y, r, color, dir = 1) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(g.time * 0.4 * dir); ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i < 20; i++) { const a = i * Math.PI / 10, rad = i % 2 ? r * 0.76 : r; ctx.lineTo(Math.cos(a - 0.12) * rad, Math.sin(a - 0.12) * rad); ctx.lineTo(Math.cos(a + 0.12) * rad, Math.sin(a + 0.12) * rad); }
  ctx.closePath(); ctx.fill(); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.arc(0, 0, r * 0.32, 0, 7); ctx.fill(); ctx.restore();
}
function flower(x, y, r, petal) {
  ctx.fillStyle = petal; for (let i = 0; i < 5; i++) { const a = i * 1.2566; ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.45, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#ffe14a'; ctx.beginPath(); ctx.arc(x, y, r * 0.35, 0, 7); ctx.fill();
}
function shard(x, y, len, wdt, angle, color) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  const grad = ctx.createLinearGradient(-wdt, 0, wdt, 0); grad.addColorStop(0, shade(color, 0.4)); grad.addColorStop(1, shade(color, -0.25));
  ctx.fillStyle = grad; ctx.beginPath(); ctx.moveTo(-wdt, 0); ctx.lineTo(-wdt, -len * 0.75); ctx.lineTo(0, -len); ctx.lineTo(wdt, -len * 0.75); ctx.lineTo(wdt, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -len); ctx.stroke(); ctx.restore();
}
function mushroom(x, y, s, cap) {
  ctx.fillStyle = '#efe0c4'; rr(x - s * 0.18, y - s * 0.6, s * 0.36, s * 0.6, s * 0.1); ctx.fill();
  ctx.fillStyle = cap; ctx.beginPath(); ctx.ellipse(x, y - s * 0.6, s * 0.55, s * 0.38, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = 'rgba(255,240,220,0.8)'; [[-0.25, -0.75], [0.15, -0.82], [0.3, -0.66]].forEach(([a, b]) => { ctx.beginPath(); ctx.arc(x + a * s, y + b * s, s * 0.06, 0, 7); ctx.fill(); });
}
function drawFrameOrnaments(t) {
  if (ART[t.id] && ART[t.id].frame) return;
  const R = frameRect(), corners = [[R.x, R.y], [R.x + R.w, R.y], [R.x, R.y + R.h], [R.x + R.w, R.y + R.h]];
  ctx.save();
  switch (t.id) {
    case 'woodland': {
      ctx.fillStyle = '#5f8f3a';                                         // moss along the top edge
      for (let k = 0; k < 14; k++) { const x = R.x + 20 + k * (R.w - 40) / 13; ctx.beginPath(); ctx.arc(x, R.y + 2, 4 + ((k * 5) % 4), 0, 7); ctx.fill(); }
      flower(R.x + R.w * 0.72, R.y + 1, 4, '#ffb3c7'); flower(R.x + R.w * 0.3, R.y + R.h - 1, 4, '#f6e6ff');
      corners.forEach(([x, y], k) => {                                   // iron corner brackets with bolts
        const sx = k % 2 ? -1 : 1, sy = k > 1 ? -1 : 1, a = 30, w = 9;
        ctx.fillStyle = '#5b5f66'; ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(x + sx * a, y); ctx.lineTo(x + sx * a, y + sy * w); ctx.lineTo(x + sx * w, y + sy * w); ctx.lineTo(x + sx * w, y + sy * a); ctx.lineTo(x, y + sy * a); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = '#2d3035'; [[sx * 5, sy * 5], [sx * 22, sy * 4.5], [sx * 4.5, sy * 22]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(x + dx, y + dy, 2.2, 0, 7); ctx.fill(); });
      });
      ctx.strokeStyle = 'rgba(242,193,78,0.75)'; ctx.lineWidth = 1.6;    // glowing runes on the side rails
      [0.3, 0.55, 0.8].forEach(f => [R.x + 6, R.x + R.w - 6].forEach(x => { const y = R.y + R.h * f; ctx.beginPath(); ctx.moveTo(x - 2, y - 4); ctx.lineTo(x + 2, y); ctx.lineTo(x - 2, y + 4); ctx.stroke(); }));
      break; }
    case 'sea': {
      ctx.strokeStyle = '#2f9b6a'; ctx.lineWidth = 4; ctx.lineCap = 'round';   // kelp up both sides
      [R.x - 4, R.x + R.w + 4].forEach((x, side) => { for (let k = 0; k < 2; k++) { ctx.beginPath(); for (let j = 0; j <= 10; j++) { const yy = R.y + R.h - j * R.h * 0.05; ctx.lineTo(x + (side ? -1 : 1) * k * 7 + Math.sin(j * 0.9 + g.time * 1.5 + k) * 4, yy); } ctx.stroke(); } });
      ctx.fillStyle = '#e86a8a'; [[R.x + 14, R.y + R.h + 2], [R.x + R.w - 14, R.y + R.h + 2]].forEach(([x, y]) => {   // coral tufts
        for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.ellipse(x + k * 4, y - 6 - Math.abs(k) * -1, 2.5, 7, k * 0.3, 0, 7); ctx.fill(); } });
      ctx.strokeStyle = 'rgba(220,255,250,0.6)'; ctx.lineWidth = 1;
      [[0.1, 0], [0.16, 0.01], [0.9, 1], [0.84, 0.99]].forEach(([fx, fy]) => { ctx.beginPath(); ctx.arc(R.x + R.w * fx, R.y + R.h * fy, 3, 0, 7); ctx.stroke(); });
      break; }
    case 'jungle': {
      ctx.strokeStyle = '#3f9a2c'; ctx.lineWidth = 3;                        // vine across the top
      ctx.beginPath(); for (let j = 0; j <= 30; j++) { const x = R.x + j * R.w / 30; ctx.lineTo(x, R.y + 2 + Math.sin(j * 0.8) * 3); } ctx.stroke();
      ctx.fillStyle = '#5cc23f'; for (let j = 1; j < 30; j += 3) { ctx.save(); ctx.translate(R.x + j * R.w / 30, R.y + 2 + Math.sin(j * 0.8) * 3); ctx.rotate(j % 2 ? 0.7 : -0.7); ctx.beginPath(); ctx.ellipse(0, -4, 5, 2.4, 0, 0, 7); ctx.fill(); ctx.restore(); }
      corners.forEach(([x, y], k) => flower(x, y, 6, ['#ff7aa2', '#ffb347', '#ff7aa2', '#c38bff'][k]));
      break; }
    case 'forge': {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      for (let k = 0; k <= 8; k++) { const f = k / 8; [[R.x + 6 + f * (R.w - 12), R.y + 6], [R.x + 6 + f * (R.w - 12), R.y + R.h - 6], [R.x + 6, R.y + 6 + f * (R.h - 12)], [R.x + R.w - 6, R.y + 6 + f * (R.h - 12)]]
        .forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 2, 0, 7); ctx.fill(); }); }
      gear(R.x + 6, R.y + R.h - 6, 16, '#8a5a2b', 1); gear(R.x + R.w - 6, R.y + R.h - 6, 12, '#a06a35', -1); gear(R.x + R.w - 4, R.y + 4, 10, '#7a4f24', 1);
      break; }
    case 'crystal': {
      const cols = ['#b48cff', '#7de3ff', '#e6a6ff'];
      corners.forEach(([x, y], k) => { const out = [-2.4, -0.7, 2.4, 0.7][k];
        for (let j = 0; j < 3; j++) shard(x, y, 22 - j * 5, 4.5 - j, out + (j - 1) * 0.45 + (k < 2 ? 0 : Math.PI), cols[j]); });
      ctx.fillStyle = '#f2c14e'; ctx.beginPath(); const cx = R.x + R.w / 2; ctx.moveTo(cx, R.y - 7); ctx.lineTo(cx + 8, R.y); ctx.lineTo(cx, R.y + 7); ctx.lineTo(cx - 8, R.y); ctx.fill();
      break; }
    case 'space': {
      ctx.fillStyle = '#5d6676'; corners.forEach(([x, y], k) => { ctx.beginPath(); ctx.arc(x + (k % 2 ? -8 : 8), y + (k > 1 ? -8 : 8), 3, 0, 7); ctx.fill(); });
      for (let k = 0; k < 6; k++) { ctx.fillStyle = (Math.floor(g.time * 2) + k) % 3 ? '#3b6fd6' : '#9fd4ff'; ctx.fillRect(R.x + R.w * 0.3 + k * R.w * 0.08, R.y + 3, R.w * 0.05, 3); }
      break; }
    case 'neon': {
      ctx.lineCap = 'round'; ctx.lineWidth = 4;
      [[R.x + 20, R.y + 2, R.x + R.w - 20, R.y + 2, '#ff4fd8'], [R.x + 20, R.y + R.h - 2, R.x + R.w - 20, R.y + R.h - 2, '#ff4fd8'],
       [R.x + 2, R.y + 24, R.x + 2, R.y + R.h - 24, '#21e6ff'], [R.x + R.w - 2, R.y + 24, R.x + R.w - 2, R.y + R.h - 24, '#21e6ff']].forEach(([a, b, c, d, col]) => {
        ctx.strokeStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); });
      ctx.shadowBlur = 0;
      break; }
  }
  ctx.restore();
}
function drawTrayHolders(t) {
  ctx.save();
  if (t.id === 'sea') {                                           // each piece floats in a bubble
    L.trayRects.forEach(r => {
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2, rad = Math.min(r.w, r.h) / 2 - 2 + Math.sin(g.time * 2 + r.x) * 1.5;
      const grad = ctx.createRadialGradient(cx - rad * 0.3, cy - rad * 0.4, rad * 0.1, cx, cy, rad);
      grad.addColorStop(0, 'rgba(255,255,255,0.22)'); grad.addColorStop(0.7, 'rgba(150,240,240,0.06)'); grad.addColorStop(1, 'rgba(190,255,250,0.35)');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(210,255,250,0.55)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.ellipse(cx - rad * 0.45, cy - rad * 0.5, rad * 0.16, rad * 0.08, -0.7, 0, 7); ctx.fill();
    });
  } else if (t.id === 'woodland' && !(ART.woodland && ART.woodland.bg)) {   // pieces sit on a mossy log shelf (drawn look only)
    const a = L.trayRects[0], b = L.trayRects[2], y = a.y + a.h * 0.78, x0 = a.x - 6, x1 = b.x + b.w + 6;
    const grad = ctx.createLinearGradient(0, y, 0, y + 20); grad.addColorStop(0, '#9a6a3a'); grad.addColorStop(1, '#4e321a');
    ctx.fillStyle = grad; rr(x0, y, x1 - x0, 20, 10); ctx.fill();
    ctx.fillStyle = '#5f8f3a'; for (let k = 0; k < 18; k++) { ctx.beginPath(); ctx.arc(x0 + 10 + k * (x1 - x0 - 20) / 17, y + 1, 2.5 + (k % 3), 0, 7); ctx.fill(); }
    mushroom(x0 + 4, y + 2, 26, '#b5532d'); mushroom(x1 - 6, y + 2, 20, '#c9873a');
  } else {
    L.trayRects.forEach(r => { ctx.fillStyle = 'rgba(0,0,0,0.22)'; rr(r.x, r.y, r.w, r.h, 18); ctx.fill(); });
  }
  ctx.restore();
}

function render() {
  if (MODES[g.mode]) return MODES[g.mode].render();
  const t = THEMES[g.themeIndex], cs = L.cell;
  ctx.clearRect(0, 0, L.W, L.H);
  ctx.save();
  if (g.shake > 0 && !reduceMotion) ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake);

  drawBackdrop(t);
  drawFrame(t);
  const d = g.drag, dragItem = d ? g.tray[d.slot] : null;
  const previewCell = new Set();
  if (d && d.preview) {
    d.preview.rows.forEach(y => { for (let x = 0; x < N; x++) previewCell.add(idx(x, y)); });
    d.preview.cols.forEach(x => { for (let y = 0; y < N; y++) previewCell.add(idx(x, y)); });
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = idx(x, y), px = L.bx + x * cs, py = L.by + y * cs, c = g.board[i];
    if (c < 0) drawEmptyCell(t, px, py, cs, i);
    else drawBlock(px, py, cs, previewCell.has(i) ? dragItem.color : c, t);   // "about to clear" = recolour to the piece
    if (previewCell.has(i)) { ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(px + 1, py + 1, cs - 2, cs - 2, cs * 0.16); ctx.fill(); }
  }
  // clearing blocks shrink away
  for (const f of g.fx) {
    const k = 1 - f.t / 0.35, s = cs * k, px = L.bx + f.x * cs + (cs - s) / 2, py = L.by + f.y * cs + (cs - s) / 2;
    drawBlock(px, py, s, f.color, t, k);
  }
  // ghost (where it will land)
  if (d && d.valid) drawPiece(dragItem, L.bx + d.gx * cs, L.by + d.gy * cs, cs, t, 0.38);

  drawFrameOrnaments(t);

  // tray: themed holders (bubbles, a log shelf, or boxes)
  drawTrayHolders(t);
  L.trayRects.forEach((r, i) => {
    const item = g.tray[i];
    if (g.selected === i && item) {                        // tap-to-place: chosen piece glows
      ctx.save(); ctx.shadowColor = t.accent; ctx.shadowBlur = 18; ctx.strokeStyle = t.accent; ctx.lineWidth = 3;
      rr(r.x + 4, r.y + 4, r.w - 8, r.h - 8, 16); ctx.stroke(); ctx.restore();
    }
    if (!item || (d && d.slot === i)) return;
    const m = L.mini, pw = item.shape.w * m, ph = item.shape.h * m;
    const fits = fitsAnywhere(g.board, item.shape);
    const onShelf = t.id === 'woodland' && !(ART.woodland && ART.woodland.bg);
    const py = onShelf ? r.y + r.h * 0.78 - ph - 2 : r.y + (r.h - ph) / 2;   // woodland pieces sit on the log
    drawPiece(item, r.x + (r.w - pw) / 2, py, m, t, fits ? 1 : 0.3);   // greyed = no room for it
  });
  // dragged piece, full size, floating above the finger
  if (d) drawPiece(dragItem, d.px, d.py, cs, t, 0.95);

  for (const p of g.particles) drawParticle(p);
  drawFx();
  for (const f of g.floaters) {
    const a = Math.min(1, f.life / f.max * 2);
    ctx.globalAlpha = a; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(cs * 0.75)}px ${getComputedStyle(document.body).fontFamily}`;
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = t.accent; ctx.fillText(f.text, f.x, f.y);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);   // clamp so a tab switch doesn't explode particles
  lastFrame = now;
  if (g && screen === 'game' && L) { if (!g.paused) update(dt); render(); }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------
// 12. SCREENS / UI
// ---------------------------------------------------------------------
const $ = s => document.querySelector(s);
const starText = n => '★'.repeat(n) + '☆'.repeat(3 - n);
const totalStars = () => Object.values(save.stars).reduce((a, b) => a + b, 0);

function applyTheme(t) {
  const root = document.documentElement.style;
  root.setProperty('--bg', t.bg); root.setProperty('--bg2', t.bg2); root.setProperty('--panel', t.panel); root.setProperty('--accent', t.accent);
  document.querySelector('meta[name="theme-color"]').setAttribute('content', t.bg);
  // HUD buttons take the theme's colours in game (menus keep the blue look)
  root.setProperty('--btn-top', t.id ? shade(t.btn || t.panel, 0.18) : '#4aa3ff');
  root.setProperty('--btn-bot', t.id ? shade(t.btn || t.panel, -0.32) : '#1f6fd1');
  const art = t.id && ART[t.id], app = document.getElementById('app');
  app.style.backgroundImage = art && art.bg && screen === 'game' ? `linear-gradient(rgba(0,0,0,.15), rgba(0,0,0,.35)), url(${art.bg.src})` : '';
  app.classList.toggle('has-art', !!app.style.backgroundImage);
}
const MENU_LOOK = { bg: '#141a4a', bg2: '#05061a', panel: '#22306e', accent: '#3ff2ff' };

let updateWaiting = false;
function showScreen(name) {
  screen = name;
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
  if (name !== 'game') { g = null; applyTheme(save.settings.menuTheme ? THEMES[save.settings.menuTheme] : MENU_LOOK); }
  if (name === 'map') renderMap();
  if (name === 'menu' && updateWaiting) location.reload();
}

function buildLogo() {
  const colors = ['#ff4d5a', '#ffb02e', '#ffe14a', '#4cd964', '#2fa8ff', '#b26bff'];
  let i = 0, html = '';
  CONFIG.title.forEach(word => {
    html += '<span style="display:block">' + [...word].map(ch => `<span class="letter" style="color:${colors[i++ % 6]};--r:${(i % 2 ? -4 : 4)}deg">${ch}</span>`).join('') + '</span>';
  });
  $('#logo').innerHTML = html + `<span class="sub">${CONFIG.subtitle}</span>`;
}

/** A block drawn onto its own little canvas, as an <img> data URL (for HUD goal icons). */
const iconCache = new Map();
function blockIcon(theme, colorIndex, size = 44) {
  const key = theme.id + colorIndex;
  if (iconCache.has(key)) return iconCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const keep = ctx; ctx = c.getContext('2d');
  try { drawBlock(0, 0, size, colorIndex, theme); } finally { ctx = keep; }
  const url = c.toDataURL(); iconCache.set(key, url); return url;
}
function goalIconHtml(goal, theme) {
  if (goal.type === 'color') return `<img src="${blockIcon(theme, goal.color)}" alt="${theme.colorNames[goal.color]}">`;
  return `<span class="gi">${{ score: '🎯', lines: '▦', combo: '🔥' }[goal.type]}</span>`;
}
function updateHud() {
  if (!g) return;
  const theme = THEMES[g.themeIndex];
  $('#hud-score').textContent = g.score.toLocaleString();
  const best = g.mode === 'adventure' ? (save.levelBest[g.levelIndex] || 0) : (save.best[g.mode] || 0);
  $('#hud-best').textContent = Math.max(best, g.score).toLocaleString();
  const limit = g.diff.undos;
  $('#undo-count').textContent = `${g.undosLeft}/${limit} left`;
  $('#undo-btn').classList.toggle('disabled', g.undosLeft <= 0 || !g.undoStack.length);
  $('.undo-row').style.visibility = g.mode === 'drop' ? 'hidden' : '';
  let pct, chips;
  if (MODES[g.mode]) {
    const h = MODES[g.mode].hud();
    $('#hud-level').textContent = h.label; chips = h.chips; pct = h.pct;
    $('#hud-stars').innerHTML = '';
  } else if (g.mode === 'adventure') {
    const goals = g.level.goals;
    $('#hud-level').textContent = `Level ${g.levelIndex + 1} · ${theme.sub}`;
    chips = goals.map(goal => { const v = Math.min(goalProgress(goal), goal.target);
      const done = v >= goal.target;
      return `<div class="goal-chip ${done ? 'done' : ''}" title="${goalLabel(goal, theme)}">${goalIconHtml(goal, theme)}<span>${done ? '✓ Done' : `${v}/${goal.target}`}</span></div>`; }).join('');
    // tell the player the moment one goal finishes while others are still open
    g.goalsDone = g.goalsDone || goals.map(() => false);
    goals.forEach((goal, k) => {
      if (!g.goalsDone[k] && goalProgress(goal) >= goal.target) {
        g.goalsDone[k] = true;
        const left = goals.filter(o => goalProgress(o) < o.target);
        if (left.length) toast(`✓ ${goalLabel(goal, theme)} done! Now: ${left.map(o => goalLabel(o, theme)).join(', ')}`);
      }
    });
    pct = goals.reduce((a, goal) => a + Math.min(1, goalProgress(goal) / goal.target), 0) / goals.length;
    // stars light up only once the level is won; during play they stay dim, and Undo knocks one off
    const stars = g.kid ? 3 : Math.max(1, 3 - g.undosUsed), lit = g.over && !g.lost;
    $('#hud-stars').innerHTML = [1, 2, 3].map(k => `<span class="${lit && k <= stars ? '' : k <= stars ? 'dim' : 'off'}">⭐</span>`).join('');
  } else if (g.mode === 'classic') {
    const t = THEMES[g.themeIndex], best = save.best.classic || 0, toNext = g.nextWorldAt - g.score;
    $('#hud-level').textContent = `World Shuffle · ${t.sub}`;
    chips = `<div class="goal-chip"><span class="gi">🏆</span><span>${Math.max(best, g.score).toLocaleString()}</span></div>
             <div class="goal-chip"><span class="gi">🎲</span><span>${toNext.toLocaleString()} to go</span></div>`;
    pct = 1 - toNext / CONFIG.classicWorldEvery;
    $('#hud-stars').innerHTML = '';
  } else {
    const left = countFilled(g.board);
    g.startTiles = g.startTiles || Math.max(left, 1);
    $('#hud-level').textContent = `Shuffle ${g.shuffleIndex + 1} · ${theme.sub}`;
    chips = `<div class="goal-chip ${left === 0 ? 'done' : ''}"><span class="gi">🧹</span><span>${left} left</span></div>`;
    pct = 1 - left / g.startTiles;
    $('#hud-stars').innerHTML = '';
  }
  $('#hud-goals').innerHTML = chips;
  $('#goal-fill').style.width = Math.round(Math.max(0, Math.min(1, pct)) * 100) + '%';
}

const UI = 'assets/ui/';
/** An icon value is either an emoji or 'img:<file>' for a painted picture in assets/ui. */
function iconHtml(icon, cls = '') { return icon.startsWith('img:') ? `<img class="${cls}" src="${UI}${icon.slice(4)}" alt="">` : icon; }
const crest = z => `img:crest-${z}.png`;
/** The explorer the player picked (see EXPLORERS) or nobody. */
function explorer(pose) { const e = save.settings.explorer; return e && e !== 'none' ? `${UI}${e}-${pose}.png` : ''; }
function explorerImg(pose, cls) { const src = explorer(pose); return src ? `<img class="${cls}" src="${src}" alt="">` : ''; }
/** Dashed trail behind the level stones. Same spacing as the CSS: 64px stones, 6px gaps, sideways wiggle. */
function trailSvg(count) {
  const step = 70, h = count * step - 6;
  const pts = [...Array(count).keys()].map(i => `${160 + Math.round(Math.sin(i * 1.1) * 70)},${h - (i * step + 32)}`).join(' ');
  return `<svg class="trail" width="320" height="${h}" viewBox="0 0 320 ${h}"><polyline points="${pts}" /></svg>`;
}
function renderMap() {
  const LPZ = CONFIG.levelsPerZone;
  const current = [...Array(TOTAL_LEVELS).keys()].find(n => !(save.stars[n] > 0)) ?? TOTAL_LEVELS - 1;
  let html = '';
  THEMES.slice(0, WORLDS).forEach((t, z) => {
    const zoneOpen = z * LPZ <= current;
    html += `<div class="zone ${zoneOpen ? '' : 'locked'}" style="--zp:${t.panel};--zb:${t.bg2};--za:${t.accent}">
      <div class="path">${trailSvg(LPZ)}`;
    for (let i = 0; i < LPZ; i++) {
      const n = z * LPZ + i, stars = save.stars[n] || 0, open = n <= current;
      const cls = stars ? 'done' : n === current ? 'current' : open ? '' : 'locked';
      const dx = Math.round(Math.sin(i * 1.1) * 70);
      html += `<button class="lvl ${cls}" style="--dx:${dx}px" ${open ? `data-action="level" data-level="${n}"` : 'disabled'}
        aria-label="Level ${n + 1}${stars ? `, ${stars} stars` : ''}">${open ? n + 1 : ''}<small>${stars ? starText(stars) : ''}</small>${n === current ? explorerImg('thumbs', 'map-explorer') : ''}</button>`;
    }
    html += `</div><div class="island"><img src="${UI}island-${z}.png" alt=""><h3>${t.sub}<small>Zone ${z + 1}</small></h3></div></div>`;
  });
  $('#map-list').innerHTML = html;
  $('#map-stars').textContent = `${totalStars()} / ${TOTAL_LEVELS * 3}`;
  const cur = $('#map-list .lvl.current');
  if (cur) requestAnimationFrame(() => cur.scrollIntoView({ block: 'center' }));
}

function showModal(html, keepClass) { if (!keepClass) $('#modal-card').classList.remove('victory'); $('#modal-card').innerHTML = html; $('#modal').classList.remove('hidden'); }
function hideModal() { $('#modal').classList.add('hidden'); }

function showResult(won, stars, newBest) {
  if (!g) return;
  const theme = THEMES[g.themeIndex];
  const goals = g.mode === 'adventure'
    ? g.level.goals.map(goal => `<li class="${goalProgress(goal) >= goal.target ? 'done' : 'miss'}">${goalLabel(goal, theme)}</li>`).join('')
    : MODES[g.mode] ? MODES[g.mode].resultGoals(won)
    : g.mode === 'classic' ? `<li class="done">${g.lines} lines cleared</li><li class="done">Reached ${THEMES[g.themeIndex].name}</li>`
    : `<li class="${won ? 'done' : 'miss'}">Clear every tile</li>`;
  const best = g.mode === 'adventure' ? (save.levelBest[g.levelIndex] || 0) : (save.best[g.mode] || 0);
  const canUndo = !won && g.undosLeft > 0 && g.undoStack.length > 0;
  const M = MODES[g.mode];
  const hasNext = g.mode === 'classic' ? false : M ? M.hasNext(won) : g.mode === 'shuffle' || g.levelIndex + 1 < TOTAL_LEVELS;
  $('#modal-card').classList.toggle('victory', won);
  showModal(`
    ${won ? `<div class="rays"></div>` : ''}
    ${explorer('cheer') ? `<img class="mascot-img ${won ? 'win' : 'lose'}" src="${explorer(won ? 'cheer' : 'cross')}" alt="">` : won ? `<div class="mascot">${theme.icon}<span>🎉</span></div>` : ''}
    <div class="banner"><span>${g.mode === 'classic' ? (newBest ? 'New High Score!' : 'Out of Moves') : M ? M.banner(won) : won ? (g.mode === 'shuffle' ? 'Board Clear!' : 'Level Clear!') : 'Out of Moves'}</span></div>
    ${g.mode === 'adventure' ? `<div class="stars" aria-label="${stars} of 3 stars">${[1, 2, 3].map(k => `<span><img src="${UI}${k <= stars ? 'star' : 'star-off'}.png" alt=""></span>`).join('')}</div>` : ''}
    <div class="result-score">Score<b>${g.score.toLocaleString()}</b>
      ${newBest ? '<span class="new-best">New Best!</span>' : `<small>Best ${best.toLocaleString()}</small>`}</div>
    <ul class="goals"><h4>${(M && g.mode === 'drop') || g.mode === 'classic' ? 'Your Run' : won ? 'Goals Met' : 'Goals'}</h4>${goals}</ul>
    ${won && g.mode === 'adventure' && !g.kid && stars < 3 ? `<p><small>Tip: finish without Undo for 3 stars.</small></p>` : ''}
    ${won && g.mode === 'shuffle' ? `<p><small>Next theme: ${THEMES[shuffleThemeFor(save.shuffle.cleared)].name}</small></p>` : ''}
    <div class="modal-actions">
      ${(won || M) && hasNext ? `<button class="btn green" data-action="next">${M ? 'Next Stage' : g.mode === 'shuffle' ? 'Next Board' : 'Next Level'}</button>` : ''}
      ${canUndo ? `<button class="btn gold" data-action="undo">↶ Undo (${g.undosLeft} left)</button>` : ''}
      <div class="row">
        <button class="btn ${(M || g.mode === 'classic') && !won ? 'green' : 'blue small'}" data-action="replay">↻ ${won ? 'Replay' : (M && g.mode === 'drop') || g.mode === 'classic' ? 'Play Again' : 'Try Again'}</button>
        <button class="btn blue small" data-action="${g.mode === 'adventure' ? 'map' : 'menu'}">${g.mode === 'adventure' ? 'Map' : 'Menu'}</button>
      </div>
    </div>`, true);
}

function pauseGame() {
  if (!g || g.over || g.paused) return;
  g.paused = true; g.drag = null;
  showModal(`<h2>Paused</h2>
    <div class="modal-actions">
      <button class="btn green" data-action="resume">▶ Resume</button>
      <div class="row">
        <button class="btn blue small" data-action="replay">↻ Restart</button>
        <button class="btn blue small" data-action="${g.mode === 'adventure' ? 'map' : 'menu'}">${g.mode === 'adventure' ? 'Map' : 'Menu'}</button>
      </div>
      <div class="row">
        <button class="btn blue small" data-action="toggle-sound">${save.settings.sound ? '🔊 Sound On' : '🔇 Sound Off'}</button>
      </div>
    </div>`);
}

function toggleRow(key, label) {
  return `<div class="setting-row"><span>${label}</span><label class="kid-toggle">
    <input type="checkbox" data-setting="${key}" ${save.settings[key] ? 'checked' : ''}><span class="switch"><span class="knob"></span></span></label></div>`;
}
function showSettings(confirmReset = false) {
  showModal(`<h2>Settings</h2>
    ${toggleRow('sound', 'Sound')}
    ${toggleRow('haptics', 'Vibration')}
    <div class="setting-row"><span>Difficulty</span>
      <select data-setting="difficulty">${DIFF_ORDER.map(k => `<option value="${k}" ${save.settings.difficulty === k ? 'selected' : ''}>${DIFFICULTY[k].icon} ${DIFFICULTY[k].label}</option>`).join('')}</select></div>
    <p style="text-align:left;margin:4px 4px 8px"><small>${diff().note}${g ? ' Takes effect from the next game.' : ''}</small></p>
    <div class="modal-actions">
      <button class="btn ${confirmReset ? 'red' : 'blue'} small" data-action="${confirmReset ? 'reset-yes' : 'reset'}">${confirmReset ? 'Tap Again to Erase Everything' : 'Reset Progress'}</button>
      <button class="btn green" data-action="close">Done</button>
    </div>`);
}
function showVault() {
  const current = [...Array(TOTAL_LEVELS).keys()].find(n => !(save.stars[n] > 0)) ?? TOTAL_LEVELS - 1;
  const items = THEMES.slice(0, WORLDS).map((t, z) => {
    const open = z * CONFIG.levelsPerZone <= current;
    return `<button class="vault-item ${save.settings.menuTheme === z ? 'selected' : ''}" style="--zp:${t.panel};--zb:${t.bg2}"
      ${open ? `data-action="pick-theme" data-theme="${z}"` : 'disabled'}>
      <img class="vault-crest" src="${UI}crest-${z}.png" alt=""><b>${t.sub}</b>
      <div class="sw">${t.blocks.map(c => `<i style="background:${c}"></i>`).join('')}</div>
      <small>${open ? t.name : `🔒 Reach Zone ${z + 1}`}</small></button>`;
  }).join('');
  showModal(`<h2>Theme Vault</h2><p><small>Pick the look for your menus. Unlock more by exploring Adventure.</small></p>
    <div class="vault-grid">${items}</div>
    <div class="modal-actions"><button class="btn green" data-action="close">Done</button></div>`);
}

const TROPHIES = [
  { id: 'first_line', icon: 'img:badge-sparkle.png', name: 'First Blast', desc: 'Clear your first line.' },
  { id: 'triple', icon: 'img:badge-blast.png', name: 'Triple Trouble', desc: 'Clear 3 lines with one piece.' },
  { id: 'combo4', icon: 'img:badge-fire.png', name: 'On Fire', desc: 'Reach a x4 combo.' },
  { id: 'no_undo', icon: 'img:badge-target.png', name: 'Sharp Shooter', desc: 'Win a level with no Undo.' },
  ...THEMES.slice(0, WORLDS).map((t, z) => ({ id: 'zone_' + z, icon: crest(z), name: `${t.sub} Hero`, desc: `Finish Zone ${z + 1}.` })),
  { id: 'world_hop', icon: 'img:badge-arrows.png', name: 'World Hopper', desc: 'Reach a new world in World Shuffle.' },
  { id: 'colour_row', icon: 'img:badge-rainbow.png', name: 'Colour Crash', desc: 'Clear a row of one colour in Tumble Drop.' },
  { id: 'stars50', icon: 'img:badge-star.png', name: 'Star Collector', desc: 'Earn 50 stars.' },
  { id: 'adventure_done', icon: 'img:badge-treasure.png', name: 'Treasure Hunter', desc: 'Finish all 42 Adventure levels.' },
  { id: 'score10k', icon: 'img:badge-crown.png', name: 'High Score Hero', desc: 'Score 10,000 in World Shuffle.' },
];
function award(id) {
  if (save.trophies[id]) return;
  const t = TROPHIES.find(x => x.id === id); if (!t) return;
  save.trophies[id] = Date.now(); persist();
  toast(`🏆 Trophy: ${t.name}`);
}
function showTrophies() {
  const got = TROPHIES.filter(t => save.trophies[t.id]).length;
  showModal(`<h2>Trophies</h2><p>${got} / ${TROPHIES.length}</p>
    ${TROPHIES.map(t => `<div class="trophy ${save.trophies[t.id] ? '' : 'locked'}"><span>${iconHtml(t.icon, 'badge')}</span><div><b>${t.name}</b><small>${t.desc}</small></div></div>`).join('')}
    <div class="modal-actions"><button class="btn green" data-action="close">Done</button></div>`);
}

let toastTimer = null;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2000);
}

// One click handler for every [data-action] button (event delegation).
const actions = {
  adventure: () => showScreen('map'),
  shuffle: startShuffle,
  classic: startClassic,
  drop: () => MODES.drop.start(),
  bubble: () => MODES.bubble.start(),
  soon: () => toast('Coming soon! 🚧'),
  level: b => startAdventure(+b.dataset.level),
  menu: () => { hideModal(); showScreen('menu'); },
  map: () => { hideModal(); showScreen('map'); },
  pause: pauseGame,
  resume: () => { if (g) g.paused = false; hideModal(); },
  undo: undo,
  replay: () => { if (!g) return; g.mode === 'classic' ? startClassic() : MODES[g.mode] ? MODES[g.mode].replay() : g.mode === 'adventure' ? startAdventure(g.levelIndex) : startShuffle(); },
  next: () => { if (!g) return; MODES[g.mode] ? MODES[g.mode].next() : g.mode === 'adventure' ? startAdventure(g.levelIndex + 1) : startShuffle(); },
  settings: () => { if (g && !g.over) { g.paused = true; g.drag = null; } showSettings(); },
  vault: showVault,
  trophies: showTrophies,
  close: () => { hideModal(); if (g && !g.over) g.paused = false; },
  'toggle-sound': () => { save.settings.sound = !save.settings.sound; persist(); g && (g.paused = false); pauseGame(); },
  difficulty: showDifficulty,
  more: showMore,
  explorer: () => showExplorer(false),
  'pick-explorer': b => { save.settings.explorer = b.dataset.who; persist(); hideModal(); if (screen === 'map') renderMap(); },
  'pick-diff': b => { save.settings.difficulty = b.dataset.diff; persist(); syncMenu(); showDifficulty(); toast(`${diff().icon} ${diff().label}: ${diff().note}`); },
  'pick-theme': b => { save.settings.menuTheme = +b.dataset.theme; persist(); applyTheme(THEMES[save.settings.menuTheme]); showVault(); },
  reset: () => showSettings(true),
  'reset-yes': () => { localStorage.removeItem(CONFIG.saveKey); save = defaultSave(); persist(); syncMenu(); hideModal(); showScreen('menu'); toast('Progress erased'); },
  install: () => { if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; $('#install-btn').classList.add('hidden'); } },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-action]');
  if (!b || b.disabled) return;
  Sfx.unlock(); Sfx.play('tap');
  const fn = actions[b.dataset.action];
  if (fn) fn(b);
});
document.addEventListener('change', e => {
  const key = e.target.dataset && e.target.dataset.setting;
  if (!key) return;
  save.settings[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  persist(); syncMenu();
  if (key === 'difficulty') showSettings();
});
function showDifficulty() {
  showModal(`<h2>Difficulty</h2>
    <div class="diff-list">${DIFF_ORDER.map(k => { const D = DIFFICULTY[k];
      return `<button class="diff-opt ${save.settings.difficulty === k ? 'on' : ''}" data-action="pick-diff" data-diff="${k}">
        <span class="di">${D.icon}</span><span><b>${D.label}</b><small>${D.note}</small></span></button>`; }).join('')}</div>
    <div class="modal-actions"><button class="btn green" data-action="close">Done</button></div>`);
}
const EXPLORERS = [['luca', 'Luca'], ['theo', 'Theo'], ['jess', 'Jess'], ['marc', 'Marc']];
function showExplorer(first) {
  const card = (id, name) => `<button class="explorer-opt ${save.settings.explorer === id ? 'on' : ''}" data-action="pick-explorer" data-who="${id}">
      <img src="${UI}${id}-thumbs.png" alt=""><b>${name}</b></button>`;
  showModal(`<h2>${first ? "Who's Playing?" : 'Your Explorer'}</h2><p><small>Your explorer cheers you on in every world.</small></p>
    <div class="explorer-list">${EXPLORERS.map(([id, name]) => card(id, name)).join('')}</div>
    <div class="modal-actions"><button class="btn blue small" data-action="pick-explorer" data-who="none">No Explorer</button></div>`);
}
/** How much of the game is saved on this phone for playing with no signal. */
async function offlineStatus() {
  try {
    if (!('caches' in window) || !self.GQ_FILES) return '';
    const key = (await caches.keys()).find(k => k.startsWith('grid-quest-')); if (!key) return 'Saving for offline play...';
    const have = (await (await caches.open(key)).keys()).length, need = self.GQ_FILES.length;
    return have >= need ? '✓ Ready to play offline' : `Saving for offline play... ${Math.round(100 * have / need)}%`;
  } catch (e) { return ''; }
}
function showMore() {
  const item = (act, img, name, note) => `<button class="more-opt" data-action="${act}"><img src="${img}" alt=""><span><b>${name}</b><small>${note}</small></span></button>`;
  showModal(`<h2>Menu</h2><div class="more-list">
    ${item('explorer', explorer('thumbs') || UI + 'luca-thumbs.png', 'Explorer', (EXPLORERS.find(e => e[0] === save.settings.explorer) || [0, 'Pick who is playing.'])[1])}
    ${item('settings', UI + 'icon-gear.png', 'Settings', 'Sound, vibration and more.')}
    ${item('vault', UI + 'icon-vault.png', 'Theme Vault', 'Pick your favourite world.')}
    ${item('trophies', UI + 'icon-trophy.png', 'Trophies', 'See what you have earned.')}
    </div><p class="offline-line" id="offline-line"></p><div class="modal-actions"><button class="btn green" data-action="close">Close</button></div>`);
  offlineStatus().then(t => { const el = $('#offline-line'); if (el) el.textContent = t; });
}
function syncMenu() { const D = diff(); $('#diff-label').textContent = `${D.icon} ${D.label}`; }

// Auto-pause when the app is hidden (phone call, home button, tab switch).
document.addEventListener('visibilitychange', () => { if (document.hidden) { pauseGame(); persist(); } });
// Stop iOS pinch-zoom gestures.
document.addEventListener('gesturestart', e => e.preventDefault());

// ---------------------------------------------------------------------
// 13. BOOT  - service worker (offline), install button, Android back.
// ---------------------------------------------------------------------
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; $('#install-btn').classList.remove('hidden'); });

// Android back button: in game it pauses, elsewhere it returns to the menu; on the menu it exits.
history.replaceState({ base: true }, '');
history.pushState({ guard: true }, '');
window.addEventListener('popstate', () => {
  if (screen === 'menu' && $('#modal').classList.contains('hidden')) { history.back(); return; }
  if (!$('#modal').classList.contains('hidden') && !(g && (g.paused || g.over))) hideModal();
  else if (screen === 'game' && g && !g.over && !g.paused) pauseGame();
  else { hideModal(); showScreen(screen === 'game' && g && g.mode === 'adventure' ? 'map' : 'menu'); }
  history.pushState({ guard: true }, '');
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').then(reg => {
    // Look for a new version each time the app comes back to the front.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(err => console.warn('SW failed', err)));
  // A new version finished saving: switch to it now if on the menu, otherwise the next time
  // the player is back on the menu (never in the middle of a game).
  const hadOld = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadOld) return;
    updateWaiting = true;
    if (screen === 'menu' && $('#modal').classList.contains('hidden')) location.reload();
  });
}

document.title = `${CONFIG.title.join(' ')} ${CONFIG.subtitle}`;
buildLogo();
syncMenu();
showScreen('menu');
if (!save.settings.explorer && !location.search.includes('preview')) setTimeout(() => showExplorer(true), 400);
requestAnimationFrame(frame);

// Preview link for checking a theme: index.html?preview=woodland  (add &win=1 for the victory popup)
// Starts that theme's first Adventure level with a few pieces already placed. Saves nothing.
(function preview() {
  const q = new URLSearchParams(location.search), id = q.get('preview');
  if (!id) return;
  if (id === 'map') { showScreen('map'); return; }
  const z = THEMES.findIndex(t => t.id === id);
  if (z < 0) return;
  persist = () => {};                                   // preview never touches real progress
  startAdventure(z * CONFIG.levelsPerZone + 1);
  for (let m = 0; m < 9 && !g.over; m++) {
    let done = false;
    for (let s = 0; s < 3 && !done; s++) { const it = g.tray[s]; if (!it) continue;
      for (let y = N - 1; y >= 0 && !done; y--) for (let x = 0; x < N && !done; x++) if (canPlace(g.board, it.shape, x, y)) { tryPlace(s, x, y); done = true; } }
  }
  if (q.get('win')) { g.over = false; win(); }
})();
