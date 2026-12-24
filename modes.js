/* =====================================================================
   Grid Quest - modes.js
   The two extra modes. They reuse app.js for everything shared (themes,
   painted art, blocks, particles, sounds, HUD, popups, difficulty) and
   only add their own rules, layout, drawing and touch controls.

   Each mode is one object in MODES with the same hooks:
     start()        begin a run from the menu
     init(opts)     set up mode state on the new game `g`
     layout(W,H)    work out sizes for this screen (sets L)
     update(dt)     move things along; dt = seconds since the last frame
     render()       draw one frame
     pointer(type, e)  touch input: 'down' | 'move' | 'up' | 'cancel'
     hud()          what the HUD panels show
     banner/resultGoals/onWin/replay/next   the end-of-run popup
   ===================================================================== */

/* Shared drawing helpers ------------------------------------------------ */
function drawPanelFrame(t, R) {
  const art = ART[t.id];
  ctx.fillStyle = t.board; rr(R.x - 4, R.y - 4, R.w + 8, R.h + 8, 10); ctx.fill();
  if (art && art.frame && art.frameBox) drawFrameArt(art.frame, art.frameBox, { x: R.x - 4, y: R.y - 4, w: R.w + 8, h: R.h + 8 }, L.framePad);
  else { ctx.strokeStyle = shade(t.frame || t.accent, 0.2); ctx.lineWidth = 5; rr(R.x - 6, R.y - 6, R.w + 12, R.h + 12, 14); ctx.stroke(); }
}
function drawFloaters(t, size) {
  for (const f of g.floaters) {
    ctx.globalAlpha = Math.min(1, f.life / f.max * 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(size)}px ${getComputedStyle(document.body).fontFamily}`;
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = t.accent; ctx.fillText(f.text, f.x, f.y);
    ctx.globalAlpha = 1;
  }
}
function hintText(text, x, y, size) {
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(size)}px ${getComputedStyle(document.body).fontFamily}`;
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.strokeText(text, x, y);
  ctx.fillStyle = '#fff'; ctx.fillText(text, x, y); ctx.restore();
}
const modeFrameReady = t => { const a = ART[t.id]; return !!(a && a.frame && a.frameBox); };

/* =====================================================================
   TUMBLE DROP: pieces fall into an 8-wide well. Fill a row to clear it.
   Every 8 rows cleared you travel to the next world, and it speeds up.
   Touch: drag sideways to move, tap to turn, drag down to speed up,
   flick down to drop. Keyboard (for testing): arrows, space.
   ===================================================================== */
const DROP = (() => {
  const COLS = 8, ROWS = 15, PER_LEVEL = 8, LOCK = 0.45;
  const POOL_NORMAL = SHAPES.filter(s => s.cells.length >= 3 && s.cells.length <= 5);
  const POOL_EASY = SHAPES.filter(s => s.cells.length >= 2 && s.cells.length <= 4);
  const at = (x, y) => y * COLS + x;

  function newPiece() {
    const pool = g.kid ? POOL_EASY : POOL_NORMAL;
    const s = weightedPick(g.rng, pool.map(p => (p.cells.length >= 5 ? { ...p, weight: p.weight * g.diff.bigPieces } : p)));
    return { cells: s.cells.map(c => [...c]), w: s.w, h: s.h, color: g.rng.int(6) };
  }
  function fits(p, px, py, board = g.board) {
    return p.cells.every(([x, y]) => { const X = px + x, Y = py + y; return X >= 0 && X < COLS && Y < ROWS && Y >= 0 && board[at(X, Y)] < 0; });
  }
  function rotated(p) {                       // quarter turn clockwise
    const cells = p.cells.map(([x, y]) => [p.h - 1 - y, x]);
    return { ...p, cells, w: p.h, h: p.w };
  }
  function spawn() {
    g.piece = g.queue.shift(); g.queue.push(newPiece());
    g.px = Math.floor((COLS - g.piece.w) / 2); g.py = 0; g.lockT = 0; g.fallT = 0; g.resets = 0;
    if (!fits(g.piece, g.px, g.py)) {
      if (g.diff.helper) {                    // Relaxed: clear the bottom rows instead of game over
        clearRows([...Array(6).keys()].map(k => ROWS - 1 - k), true);
        toast('Helper Blast! 💥 Room to keep going');
        if (!fits(g.piece, g.px, g.py)) g.board.fill(-1);
      } else { lose(); }
    }
  }
  function interval() { return Math.max(0.06, 0.8 * Math.pow(0.86, g.dLevel - 1)) / g.diff.speed; }
  function tryMove(dx, dy) {
    if (!fits(g.piece, g.px + dx, g.py + dy)) return false;
    g.px += dx; g.py += dy;
    if (dx && g.resets < 12) { g.lockT = 0; g.resets++; }
    return true;
  }
  function rotate() {
    const r = rotated(g.piece);
    for (const [kx, ky] of [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [-1, -1], [1, -1]]) {
      if (fits(r, g.px + kx, g.py + ky)) {
        g.piece = r; g.px += kx; g.py += ky;
        if (g.resets < 12) { g.lockT = 0; g.resets++; }
        Sfx.play('pick'); buzz(6); return;
      }
    }
    Sfx.play('invalid');
  }
  function hardDrop() {
    const top = g.py;
    let d = 0; while (fits(g.piece, g.px, g.py + 1)) { g.py++; d++; }
    if (d > 2) { const cs = L.cell, x = L.bx + (g.px + g.piece.w / 2) * cs, y0 = L.by + top * cs, y1 = L.by + (g.py + g.piece.h) * cs;
      const s = (y1 - y0) * 0.85; playFx(6, x, (y0 + y1) / 2, s, s, { rot: Math.PI / 4, dur: 0.35 }); }
    g.score += d * 2; lock();
  }
  function clearRows(rows, helper = false) {
    const t = THEMES[g.themeIndex], cs = L.cell;
    let sameColour = 0;
    rows.forEach(y => {
      const first = g.board[at(0, y)];
      if (!helper && first >= 0 && [...Array(COLS).keys()].every(x => g.board[at(x, y)] === first)) sameColour++;
      for (let x = 0; x < COLS; x++) {
        const c = g.board[at(x, y)]; if (c < 0) continue;
        g.dfx.push({ x, y, color: c, t: 0 });
        if (!reduceMotion) for (let k = 0; k < Math.ceil(t.particle.count / 2); k++) addParticle(L.bx + (x + 0.5) * cs, L.by + (y + 0.5) * cs, t.blocks[c], t.particle, 1);
      }
    });
    const keep = [];
    for (let y = 0; y < ROWS; y++) if (!rows.includes(y)) keep.push(g.board.slice(y * COLS, y * COLS + COLS));
    g.board.fill(-1);
    keep.reverse().forEach((row, k) => g.board.set(row, (ROWS - 1 - k) * COLS));
    return sameColour;
  }
  function lock() {
    for (const [x, y] of g.piece.cells) g.board[at(g.px + x, g.py + y)] = g.piece.color;
    g.score += g.piece.cells.length;
    const full = []; for (let y = 0; y < ROWS; y++) if ([...Array(COLS).keys()].every(x => g.board[at(x, y)] >= 0)) full.push(y);
    if (full.length) {
      g.combo++;
      const same = clearRows(full), n = full.length;
      full.forEach((y, k) => playFx(1, L.bx + L.ww / 2, L.by + (y + 0.5) * L.cell, L.ww * 1.2, L.cell * 2, { delay: k * 0.05 }));
      if (same) playFx(4, L.bx + L.ww / 2, L.by + (full[0] + 0.5) * L.cell, L.cell * 5, L.cell * 5, { delay: 0.1 });
      else if (n >= 3) playFx(5, L.bx + L.ww / 2, L.by + (full[0] + 0.5) * L.cell, L.ww, L.ww, { delay: 0.1, dur: 0.8 });
      const bonus = (20 * n * n + same * 60) * g.dLevel * Math.max(1, g.combo);
      g.score += bonus; g.lines += n; g.levelLines += n; save.stats.lines += n;
      g.shake = Math.min(12, 3 + n * 3);
      Sfx.play('clear', n + g.combo - 1); buzz(n > 1 ? [25, 40, 35] : 25);
      floater(same ? `+${bonus}  Colour Row!` : g.combo > 1 ? `+${bonus}  Combo x${g.combo}!` : `+${bonus}`);
      award('first_line'); if (n >= 3) award('triple'); if (same) award('colour_row');
      if (g.levelLines >= PER_LEVEL) levelUp();
    } else { g.combo = 0; Sfx.play('place'); buzz(10); }
    updateHud();
    if (!g.over) spawn();
  }
  function levelUp() {
    g.levelLines -= PER_LEVEL; g.dLevel++;
    const t = THEMES[(g.startTheme + g.dLevel - 1) % WORLDS];
    g.themeIndex = THEMES.indexOf(t);
    loadArt(t); g.ambient = makeAmbient(t); applyTheme(t); resize();
    confetti(); Sfx.play('win');
    playFx(5, L.bx + L.ww / 2, L.by + L.wh * 0.4, L.ww * 1.1, L.ww * 1.1, { dur: 1 });
    toast(`Level ${g.dLevel}: welcome to ${t.name}! Faster now ⚡`);
  }

  return {
    name: 'Tumble Drop',
    start(themeIndex = 0) { newGame('drop', { themeIndex, seed: (Date.now() & 0xffffff) | 1 }); },
    init() {
      g.board = new Int8Array(COLS * ROWS).fill(-1);
      g.startTheme = g.themeIndex; g.dLevel = 1; g.levelLines = 0; g.dfx = [];
      g.undosLeft = 0; g.queue = [newPiece(), newPiece()]; g.hintT = 6;
      spawn();
    },
    layout(W, H, dpr) {
      const framed = modeFrameReady(THEMES[g.themeIndex]), side = 2.7;
      const cs = Math.floor(Math.min((W - 22) / (COLS + side + (framed ? 1.4 : 0.3)), (H - 10) / (ROWS + (framed ? 1.2 : 0.4))));
      const framePad = framed ? Math.round(cs * 0.55) : 6, ww = COLS * cs, wh = ROWS * cs;
      const total = ww + framePad * 2.5 + 8 + side * cs;   // frame decorations stick out past the pad
      const bx = Math.round((W - total) / 2 + framePad), by = Math.round((H - wh) / 2);
      L = { dpr, W, H, cell: cs, bx, by, bs: wh * 0.6, ww, wh, framePad, trayRects: [], mini: cs * 0.5,
            sideX: bx + ww + framePad * 1.5 + 8, sideW: side * cs };
    },
    update(dt) {
      for (const f of g.dfx) f.t += dt; g.dfx = g.dfx.filter(f => f.t < 0.3);
      g.hintT = Math.max(0, g.hintT - dt);
      if (g.over || !g.piece) return;
      if (!fits(g.piece, g.px, g.py + 1)) {
        g.fallT = 0; g.lockT += dt;
        if (g.lockT >= LOCK) lock();
      } else {
        g.lockT = 0; g.fallT += dt;
        const step = g.soft ? Math.min(0.035, interval()) : interval();
        while (g.fallT >= step && fits(g.piece, g.px, g.py + 1)) { g.fallT -= step; g.py++; if (g.soft) g.score++; }
      }
    },
    render() {
      const t = THEMES[g.themeIndex], cs = L.cell;
      ctx.clearRect(0, 0, L.W, L.H);
      ctx.save();
      if (g.shake > 0 && !reduceMotion) ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake);
      drawBackdrop(t);
      drawPanelFrame(t, { x: L.bx, y: L.by, w: L.ww, h: L.wh });
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
        const c = g.board[at(x, y)], px = L.bx + x * cs, py = L.by + y * cs;
        if (c < 0) drawEmptyCell(t, px, py, cs, at(x, y)); else drawBlock(px, py, cs, c, t);
      }
      for (const f of g.dfx) { const k = 1 - f.t / 0.3, s = cs * k; drawBlock(L.bx + f.x * cs + (cs - s) / 2, L.by + f.y * cs + (cs - s) / 2, s, f.color, t, k); }
      if (g.piece && !g.over) {
        let gy = g.py; while (fits(g.piece, g.px, gy + 1)) gy++;          // ghost: where it will land
        for (const [x, y] of g.piece.cells) drawBlock(L.bx + (g.px + x) * cs, L.by + (gy + y) * cs, cs, g.piece.color, t, 0.3);
        for (const [x, y] of g.piece.cells) drawBlock(L.bx + (g.px + x) * cs, L.by + (g.py + y) * cs, cs, g.piece.color, t);
      }
      // next pieces
      const sx = L.sideX, sw = L.sideW, m = L.mini;
      ctx.fillStyle = 'rgba(0,0,0,0.38)'; rr(sx, L.by, sw, cs * 6.4, 14); ctx.fill();
      hintText('NEXT', sx + sw / 2, L.by + cs * 0.5, cs * 0.42);
      g.queue.forEach((p, k) => {
        const py = L.by + cs * (1.1 + k * 2.7), ox = sx + (sw - p.w * m) / 2, oy = py + (cs * 2.3 - p.h * m) / 2;
        for (const [x, y] of p.cells) drawBlock(ox + x * m, oy + y * m, m, p.color, t, k ? 0.75 : 1);
      });
      for (const p of g.particles) drawParticle(p);
      drawFx();
      drawFloaters(t, cs * 0.75);
      if (g.hintT > 0) {
        ctx.globalAlpha = Math.min(1, g.hintT);
        hintText('Drag to move · Tap to turn', L.bx + L.ww / 2, L.by + L.wh * 0.42, cs * 0.45);
        hintText('Drag down to speed up · Flick to drop', L.bx + L.ww / 2, L.by + L.wh * 0.42 + cs * 0.7, cs * 0.45);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    },
    pointer(type, e) {
      if (!g || g.over || g.paused) return;
      const p = localPoint(e), cs = L.cell;
      if (type === 'down') {
        Sfx.unlock(); e.preventDefault(); canvas.setPointerCapture(e.pointerId);
        g.touch = { id: e.pointerId, x0: p.x, y0: p.y, t0: performance.now(), px0: g.px, moved: false };
      } else if (g.touch && g.touch.id === e.pointerId) {
        const T = g.touch, dx = p.x - T.x0, dy = p.y - T.y0;
        if (type === 'move') {
          const target = T.px0 + Math.round(dx / (cs * 0.8));
          while (g.px < target && tryMove(1, 0)) T.moved = true;
          while (g.px > target && tryMove(-1, 0)) T.moved = true;
          g.soft = dy > cs * 0.9; if (g.soft) T.moved = true;
        } else {
          const quick = performance.now() - T.t0 < 280;
          if (type === 'up' && !T.moved && Math.hypot(dx, dy) < 14 && quick) rotate();
          else if (type === 'up' && dy > cs * 1.6 && quick) hardDrop();
          g.soft = false; g.touch = null;
        }
      }
    },
    key(e, down) {
      if (!down) { if (e.key === 'ArrowDown') g.soft = false; return; }
      if (e.key === 'ArrowLeft') tryMove(-1, 0); else if (e.key === 'ArrowRight') tryMove(1, 0);
      else if (e.key === 'ArrowUp') rotate(); else if (e.key === 'ArrowDown') g.soft = true;
      else if (e.key === ' ') hardDrop(); else return;
      e.preventDefault();
    },
    hud() {
      const t = THEMES[g.themeIndex], nextWorld = THEMES[(g.startTheme + g.dLevel) % WORLDS];
      return {
        label: `Level ${g.dLevel} · ${t.sub}`,
        chips: `<div class="goal-chip"><span class="gi">▦</span><span>${g.levelLines}/${PER_LEVEL} rows</span></div>
                <div class="goal-chip"><span class="gi">${nextWorld.icon}</span><span>Next world</span></div>`,
        pct: g.levelLines / PER_LEVEL,
      };
    },
    banner: () => 'Great Run!',
    resultGoals: () => `<li class="done">Reached level ${g.dLevel}</li><li class="done">${g.lines} rows cleared</li>`,
    hasNext: () => false,
    replay() { this.start(g.startTheme); },
  };
})();
MODES.drop = DROP;

/* =====================================================================
   BLOCK BLASTER: aim and shoot bubbles; 3 or more of one kind pop, and
   anything left hanging falls. Clear them all to win the stage. Every
   few shots a new row pushes down; if bubbles reach the line, you lose.
   Touch: drag to aim, let go to shoot, tap the small bubble to swap.
   ===================================================================== */
const BUBBLE = (() => {
  const COLS = 9, DEAD = 12, SQ3 = Math.sqrt(3);
  const off = row => ((row + g.bParity) & 1);                 // 1 = row shifted half a bubble right
  const len = row => COLS - off(row);
  const pos = (row, col) => ({ x: L.bx + L.r + col * 2 * L.r + off(row) * L.r, y: L.by + L.r + row * L.rowH });
  function neighbours(row, col) {
    const o = off(row), d = o ? [0, 1] : [-1, 0];
    return [[row, col - 1], [row, col + 1], [row - 1, col + d[0]], [row - 1, col + d[1]], [row + 1, col + d[0]], [row + 1, col + d[1]]]
      .filter(([r, c]) => r >= 0 && r < g.grid.length && c >= 0 && c < len(r));
  }
  const cell = (r, c) => (g.grid[r] ? g.grid[r][c] : -1);
  const count = () => g.grid.reduce((n, row) => n + row.filter(c => c >= 0).length, 0);

  function settings(stage, D) {
    const key = save.settings.difficulty;
    const base = { relaxed: [4, 4, 10, 6], normal: [5, 5, 8, 4], hard: [6, 5, 6, 3], expert: [7, 6, 5, 3] }[key] || [5, 5, 8, 4];
    return {
      rows: Math.min(8, base[0] + Math.floor(stage / 2)),
      colours: Math.min(6, base[1] + (stage >= 3 && key === 'hard' ? 1 : 0)),
      every: Math.max(base[3], base[2] - Math.floor(stage / 3)),
    };
  }
  function makeRow(row, ref) {            // ref = the neighbouring row, so colours come in clumps
    const r = [];
    for (let c = 0; c < COLS; c++) {
      if (c >= len(row)) { r.push(-1); continue; }
      const left = r[c - 1], above = ref ? ref[c] : -1;
      r.push(c > 0 && g.rng.next() < 0.45 ? left : above >= 0 && g.rng.next() < 0.3 ? above : g.rng.int(g.colours));
    }
    return r;
  }
  function pickColour() {
    const have = new Set(); g.grid.forEach(row => row.forEach(c => { if (c >= 0) have.add(c); }));
    const list = have.size ? [...have] : [...Array(g.colours).keys()];
    return list[g.rng.int(list.length)];
  }
  function snapshot() {
    g.undoStack.push({ rng: g.rng.s, grid: g.grid.map(r => r.slice()), bParity: g.bParity, cur: g.cur, nextB: g.nextB,
      shotsToRow: g.shotsToRow, score: g.score, combo: g.combo, shot: null });
    if (g.undoStack.length > g.diff.undos) g.undoStack.shift();
  }
  function pushRow() {
    g.bParity ^= 1;
    g.grid.unshift(makeRow(0, g.grid[0]));
    toast('⬇ A new row pushed down!');
    g.shake = 6;
  }
  function trimEmptyRows() { while (g.grid.length && g.grid[g.grid.length - 1].every(c => c < 0)) g.grid.pop(); }

  function aimPath(angle, maxLen) {
    // follows the shot from the cannon, bouncing off the side walls, until it would hit something
    const pts = [], r = L.r, left = L.bx + r, right = L.bx + L.pw - r;
    let x = L.sx, y = L.sy, vx = Math.cos(angle), vy = -Math.sin(angle), travelled = 0;
    pts.push([x, y]);
    while (travelled < maxLen) {
      x += vx * r * 0.5; y += vy * r * 0.5; travelled += r * 0.5;
      if (x < left) { x = 2 * left - x; vx = -vx; pts.push([left, y]); }
      if (x > right) { x = 2 * right - x; vx = -vx; pts.push([right, y]); }
      if (y <= L.by + r || hits(x, y)) { pts.push([x, y]); break; }
      if (Math.abs(travelled % (r * 1.2)) < r * 0.5) pts.push([x, y]);
    }
    return pts;
  }
  function hits(x, y) {
    const row = Math.round((y - L.by - L.r) / L.rowH);
    for (let r = Math.max(0, row - 1); r <= Math.min(g.grid.length - 1, row + 1); r++)
      for (let c = 0; c < len(r); c++) {
        if (cell(r, c) < 0) continue;
        const p = pos(r, c); if (Math.hypot(p.x - x, p.y - y) < L.r * 1.75) return true;
      }
    return false;
  }
  function snap(x, y) {
    const guess = Math.max(0, Math.round((y - L.by - L.r) / L.rowH));
    let best = null, bd = Infinity;
    for (let r = Math.max(0, guess - 1); r <= guess + 1; r++) {
      while (g.grid.length <= r) g.grid.push(new Array(COLS).fill(-1));
      for (let c = 0; c < len(r); c++) {
        if (cell(r, c) >= 0) continue;
        if (r > 0 && !neighbours(r, c).some(([a, b]) => cell(a, b) >= 0)) continue;
        const p = pos(r, c), d = Math.hypot(p.x - x, p.y - y);
        if (d < bd) { bd = d; best = [r, c]; }
      }
    }
    return best;
  }
  function settle(row, col, colour) {
    g.grid[row][col] = colour;
    const t = THEMES[g.themeIndex];
    // 1) same-kind group
    const group = [[row, col]], seen = new Set([row + ',' + col]);
    for (let k = 0; k < group.length; k++) for (const [a, b] of neighbours(...group[k]))
      if (!seen.has(a + ',' + b) && cell(a, b) === colour) { seen.add(a + ',' + b); group.push([a, b]); }
    if (group.length >= 3) {
      g.combo++;
      group.forEach(([a, b]) => { const p = pos(a, b); g.pops.push({ x: p.x, y: p.y, color: g.grid[a][b], t: 0 }); g.grid[a][b] = -1;
        if (!reduceMotion) for (let k = 0; k < 4; k++) addParticle(p.x, p.y, t.blocks[colour], t.particle, 0.8); });
      // 2) anything no longer hanging from the top falls
      const hang = new Set(), q = [];
      for (let c = 0; c < len(0); c++) if (cell(0, c) >= 0) { hang.add('0,' + c); q.push([0, c]); }
      for (let k = 0; k < q.length; k++) for (const [a, b] of neighbours(...q[k]))
        if (!hang.has(a + ',' + b) && cell(a, b) >= 0) { hang.add(a + ',' + b); q.push([a, b]); }
      let fell = 0;
      g.grid.forEach((r, a) => r.forEach((c, b) => { if (c >= 0 && !hang.has(a + ',' + b)) { const p = pos(a, b);
        g.falling.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 120, vy: -80 - Math.random() * 120, color: c }); r[b] = -1; fell++; } }));
      const mid = group.reduce((a, [p, q]) => { const o = pos(p, q); return [a[0] + o.x / group.length, a[1] + o.y / group.length]; }, [0, 0]);
      playFx(4, mid[0], mid[1], L.r * 6, L.r * 6);
      if (fell >= 3) playFx(5, mid[0], mid[1] + L.r * 2, L.r * 10, L.r * 10, { delay: 0.1, dur: 0.8 });
      const pts = (group.length * 10 + fell * 25) * Math.max(1, g.combo);
      g.score += pts;
      floater(fell ? `+${pts}  ${fell} dropped!` : g.combo > 1 ? `+${pts}  Combo x${g.combo}!` : `+${pts}`);
      Sfx.play('clear', Math.min(4, 1 + Math.floor(fell / 3) + g.combo - 1)); buzz(fell ? [25, 40, 35] : 22);
      g.shake = Math.min(10, 2 + fell);
    } else { g.combo = 0; Sfx.play('place'); buzz(10); }
    trimEmptyRows();
    if (--g.shotsToRow <= 0) { pushRow(); g.shotsToRow = g.every; }
    g.cur = g.nextB; g.nextB = pickColour();
    if (count() === 0) { updateHud(); return win(); }
    if (g.grid.length > DEAD) {
      if (g.diff.helper) {                     // Relaxed: knock the lowest rows away instead of losing
        g.grid.splice(DEAD - 3); toast('Helper Blast! 💥 Room to keep going');
      } else { updateHud(); return lose(); }
    }
    if (!new Set(g.grid.flat().filter(c => c >= 0)).has(g.cur)) g.cur = pickColour();
    updateHud();
  }

  return {
    name: 'Block Blaster',
    start(stage = save.bubble.stage) {
      // Every start (new stage or a replay) takes the next theme from the bag: Laser Base + the 7 worlds,
      // all seen before any repeats. Difficulty still comes from the stage number.
      const themeIndex = nextFromBag('blaster', [THEMES.findIndex(t => t.id === 'blaster'), ...ALL_WORLDS]);
      newGame('bubble', { themeIndex, seed: 31337 + stage * 7919, stage });
    },
    init(opts) {
      const S = settings(opts.stage, g.diff);
      g.stage = opts.stage; g.colours = S.colours; g.every = S.every; g.shotsToRow = S.every;
      g.bParity = 0; g.grid = [];
      for (let r = 0; r < S.rows; r++) g.grid.push(makeRow(r, g.grid[r - 1]));
      g.startCount = count(); g.cur = pickColour(); g.nextB = pickColour();
      g.shot = null; g.pops = []; g.falling = []; g.aim = null; g.hintT = 6;
    },
    layout(W, H, dpr) {
      const framed = modeFrameReady(THEMES[g.themeIndex]);
      const r = Math.floor(Math.min((W - 18) / (2 * COLS + (framed ? 1.6 : 0.4)), (H - 10) / (2 + (DEAD - 1) * SQ3 + 5 + (framed ? 1.6 : 0.4))));
      const pw = 2 * COLS * r, ph = r * (2 + (DEAD - 1) * SQ3 + 5), framePad = framed ? Math.round(r * 0.9) : 6;
      const bx = Math.round((W - pw) / 2), by = Math.round((H - ph) / 2);
      const deadY = by + r * 2 + (DEAD - 1) * r * SQ3;
      L = { dpr, W, H, r, rowH: r * SQ3, cell: r * 2, bx, by, pw, ph, bs: ph * 0.7, framePad, trayRects: [], mini: r,
            deadY, sx: bx + pw / 2, sy: deadY + r * 2.6, nx: bx + pw / 2 - r * 4.2 };
    },
    update(dt) {
      for (const p of g.pops) p.t += dt; g.pops = g.pops.filter(p => p.t < 0.22);
      for (const f of g.falling) { f.vy += 2000 * dt; f.x += f.vx * dt; f.y += f.vy * dt; }
      g.falling = g.falling.filter(f => f.y < L.H + L.r * 2);
      g.hintT = Math.max(0, g.hintT - dt);
      const s = g.shot; if (!s || g.over) return;
      const r = L.r, left = L.bx + r, right = L.bx + L.pw - r, dist = r * 50 * dt, steps = Math.ceil(dist / (r * 0.3));
      for (let k = 0; k < steps; k++) {            // small steps so a fast shot never skips past a bubble
        s.x += s.vx * dist / steps; s.y += s.vy * dist / steps;
        if (s.x < left) { s.x = 2 * left - s.x; s.vx = -s.vx; }
        if (s.x > right) { s.x = 2 * right - s.x; s.vx = -s.vx; }
        if (s.y <= L.by + r || hits(s.x, s.y)) {
          const spot = snap(s.x, s.y); g.shot = null;
          if (spot) settle(spot[0], spot[1], s.color); else { g.cur = s.color; }
          return;
        }
      }
    },
    render() {
      const t = THEMES[g.themeIndex], r = L.r;
      ctx.clearRect(0, 0, L.W, L.H);
      ctx.save();
      if (g.shake > 0 && !reduceMotion) ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake);
      drawBackdrop(t);
      drawPanelFrame(t, { x: L.bx, y: L.by, w: L.pw, h: L.ph });
      // danger line
      ctx.save(); ctx.setLineDash([r * 0.5, r * 0.4]); ctx.lineWidth = 2;
      ctx.strokeStyle = g.grid.length >= DEAD - 1 ? 'rgba(255,90,90,0.9)' : 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.moveTo(L.bx + 4, L.deadY); ctx.lineTo(L.bx + L.pw - 4, L.deadY); ctx.stroke(); ctx.restore();
      g.grid.forEach((row, a) => row.forEach((c, b) => { if (c >= 0) { const p = pos(a, b); drawBubble(p.x, p.y, r, c, t); } }));
      for (const p of g.pops) { const k = 1 - p.t / 0.22; drawBubble(p.x, p.y, r * (1 + 0.4 * (1 - k)), p.color, t, k); }
      for (const f of g.falling) drawBubble(f.x, f.y, r, f.color, t, 0.9);
      // aim guide (shorter on harder settings)
      if (g.aim !== null && !g.shot && !g.over) {
        const maxLen = { relaxed: L.ph * 2.2, normal: L.ph * 1.6, hard: L.ph * 0.55, expert: L.ph * 0.3 }[save.settings.difficulty] || L.ph * 1.6;
        const pts = aimPath(g.aim, maxLen);
        ctx.save(); ctx.fillStyle = 'rgba(255,255,255,0.85)';
        for (let k = 1; k < pts.length; k++) { ctx.globalAlpha = 0.9 - 0.6 * k / pts.length; ctx.beginPath(); ctx.arc(pts[k][0], pts[k][1], r * 0.16, 0, 7); ctx.fill(); }
        ctx.restore();
      }
      // cannon
      const ang = g.aim ?? Math.PI / 2;
      ctx.save(); ctx.translate(L.sx, L.sy); ctx.rotate(-ang + Math.PI / 2);
      ctx.fillStyle = shade(t.accent, -0.25); rr(-r * 0.45, -r * 2.1, r * 0.9, r * 1.6, r * 0.3); ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.arc(L.sx, L.sy, r * 1.35, 0, 7); ctx.fill();
      ctx.strokeStyle = t.accent; ctx.lineWidth = 3; ctx.stroke();
      if (!g.shot && g.cur !== null) drawBubble(L.sx, L.sy, r, g.cur, t);
      if (g.shot) drawBubble(g.shot.x, g.shot.y, r, g.shot.color, t);
      // next bubble (tap to swap)
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(L.nx, L.sy, r * 0.95, 0, 7); ctx.fill();
      drawBubble(L.nx, L.sy, r * 0.72, g.nextB, t);
      hintText('⇄', L.nx, L.sy + r * 1.45, r * 0.7);
      for (const p of g.particles) drawParticle(p);
      drawFx();
      drawFloaters(t, r * 1.4);
      if (g.hintT > 0) {
        ctx.globalAlpha = Math.min(1, g.hintT);
        hintText('Drag to aim · Let go to shoot', L.bx + L.pw / 2, L.deadY - r * 2.4, r * 0.85);
        hintText('Tap the small bubble to swap', L.bx + L.pw / 2, L.deadY - r * 1.2, r * 0.85);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    },
    pointer(type, e) {
      if (!g || g.over || g.paused) return;
      const p = localPoint(e);
      const setAim = () => {
        const a = Math.atan2(L.sy - p.y, p.x - L.sx);
        g.aim = p.y < L.sy - L.r * 0.5 ? Math.min(Math.PI * 0.92, Math.max(Math.PI * 0.08, a)) : null;
      };
      if (type === 'down') {
        Sfx.unlock(); e.preventDefault();
        if (!g.shot && Math.hypot(p.x - L.nx, p.y - L.sy) < L.r * 1.5) {        // swap current and next
          [g.cur, g.nextB] = [g.nextB, g.cur]; Sfx.play('pick'); buzz(8); return;
        }
        canvas.setPointerCapture(e.pointerId); g.aiming = e.pointerId; setAim();
      } else if (g.aiming === e.pointerId) {
        if (type === 'move') setAim();
        else {
          g.aiming = null;
          if (type === 'up' && g.aim !== null && !g.shot && g.cur !== null) {
            snapshot();
            g.shot = { x: L.sx, y: L.sy, vx: Math.cos(g.aim), vy: -Math.sin(g.aim), color: g.cur };
            g.cur = null; Sfx.play('tap'); buzz(8); updateHud();
            playFx(6, L.sx + Math.cos(g.aim) * L.r * 3.2, L.sy - Math.sin(g.aim) * L.r * 3.2, L.r * 4.5, L.r * 4.5, { rot: -g.aim - Math.PI / 4, dur: 0.3 });
          }
          g.aim = null;
        }
      }
    },
    hud() {
      const t = THEMES[g.themeIndex], left = count();
      return {
        label: `Stage ${g.stage + 1} · ${t.sub}`,
        chips: `<div class="goal-chip ${left ? '' : 'done'}"><span class="gi">🫧</span><span>${left} left</span></div>
                <div class="goal-chip"><span class="gi">⬇</span><span>Row in ${g.shotsToRow}</span></div>`,
        pct: 1 - left / Math.max(1, g.startCount),
      };
    },
    banner: won => (won ? 'Stage Clear!' : 'Bubbles Reached the Line'),
    resultGoals: won => `<li class="${won ? 'done' : 'miss'}">Pop every bubble</li>`,
    hasNext: won => won,
    onWin() { save.bubble.stage = Math.max(save.bubble.stage, g.stage + 1); },
    replay() { this.start(g.stage); },
    next() { this.start(g.stage + 1); },
  };
})();
MODES.bubble = BUBBLE;

/** A round bubble cut from the theme's block, with a glassy shine on top. */
/** A pointy-top hexagon: in the offset-row honeycomb (2r across, 1.73r per row) these fit edge to edge. */
function hexPath(cx, cy, R) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3 - Math.PI / 2 + Math.PI / 6; ctx.lineTo(cx + R * Math.cos(a), cy + R * Math.sin(a)); }
  ctx.closePath();
}
function drawBubble(cx, cy, r, colorIndex, theme, alpha = 1) {
  const R = r * 1.1547 * 0.94;                     // a small gap between neighbours
  ctx.save(); ctx.globalAlpha = alpha;
  hexPath(cx, cy, R); ctx.clip();
  const k = 1.3 * (theme.hexArt || 1);
  drawBlock(cx - r * k, cy - r * k, r * k * 2, colorIndex, theme, alpha);
  const shine = ctx.createLinearGradient(cx, cy - R, cx, cy + R);
  shine.addColorStop(0, 'rgba(255,255,255,0.30)'); shine.addColorStop(0.4, 'rgba(255,255,255,0.04)'); shine.addColorStop(1, 'rgba(0,0,0,0.30)');
  ctx.fillStyle = shine; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  ctx.restore();
  ctx.save(); ctx.globalAlpha = alpha;
  hexPath(cx, cy, R); ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.5, r * 0.1); ctx.strokeStyle = shade(theme.blocks[colorIndex], 0.4); ctx.stroke();
  ctx.lineWidth = Math.max(1, r * 0.05); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; hexPath(cx, cy, R * 0.9); ctx.stroke();
  ctx.restore();
}

document.addEventListener('keydown', e => { if (g && screen === 'game' && MODES[g.mode] && MODES[g.mode].key && !g.over && !g.paused) MODES[g.mode].key(e, true); });
document.addEventListener('keyup', e => { if (g && screen === 'game' && MODES[g.mode] && MODES[g.mode].key) MODES[g.mode].key(e, false); });

// Preview links: index.html?preview=drop  or  ?preview=bubble  (saves nothing)
(function previewModes() {
  const id = new URLSearchParams(location.search).get('preview');
  if (id !== 'drop' && id !== 'bubble') return;
  persist = () => {};
  MODES[id].start(0);
  if (id === 'drop') {                                   // drop a few pieces so the well isn't empty
    for (let k = 0; k < 9 && !g.over; k++) {
      const dx = (k * 3) % 7 - 3;
      for (let i = 0; i < Math.abs(dx); i++) MODES.drop.key({ key: dx < 0 ? 'ArrowLeft' : 'ArrowRight', preventDefault() {} }, true);
      MODES.drop.key({ key: ' ', preventDefault() {} }, true);
    }
    for (let i = 0; i < 20; i++) update(1 / 60);
  } else {
    g.aim = Math.PI * 0.62;                              // show the aim guide
  }
  g.hintT = 0; updateHud();
})();
