// The forest: Srini's papers in a middle band by year, ancestors branching up, citing papers branching down.
// It only uses the stored graphs. Every tree is the same selection the single-paper view makes, so shared papers merge.
export function nextGen(A, P, layer, near, blocked, num) {
  const c = {};
  for (const p of layer) for (const l of A[p] || []) if (P[l[0]] && !blocked.has(l[0])) (c[l[0]] ??= []).push([p, l]);
  return Object.entries(c).map(([id, ls]) => ({id, links: ls.map(([p, l]) => ({from: p, to: id, score: l[1], sim: l[2], prec: l[3], by: l[4], terms: l[5]})), near: 1 - ls.reduce((x, [p, l]) => x * (1 - near[p] * l[1]), 1)}))
    .sort((a, b) => b.near - a.near).slice(0, num);
}

// num: how many papers each generation shows, {back, forward}
export function grow(seeds, L, P, gens, num) {
  const mine = new Set(seeds.map(s => s.id)), N = new Map(), E = new Map(), own = [];
  for (const s of seeds) N.set(s.id, {id: s.id, g: 0, y0: s.y, trees: new Set([s.id])});
  for (const [d, sign] of [['back', -1], ['forward', 1]]) for (const s of seeds) {
    const near = {[s.id]: 1}, blocked = new Set([s.id]); let layer = [s.id];
    for (let g = 1; g <= gens && layer.length; g++) {
      const nx = nextGen(L[d], P, layer, near, blocked, num[d]);
      for (const p of layer) for (const l of L[d][p] || []) blocked.add(l[0]);
      for (const n of nx) {
        near[n.id] = n.near; const o = N.get(n.id);
        if (!o) N.set(n.id, {id: n.id, g: g * sign, trees: new Set([s.id])});
        else { o.trees.add(s.id); if (o.g && g < Math.abs(o.g)) o.g = g * sign; }      // the shortest distance to any of the band
        for (const l of n.links) if (!(mine.has(l.from) && mine.has(l.to))) E.set(l.from + '>' + l.to, {...l, d});
      }
      layer = nx.map(n => n.id);
    }
  }
  for (const s of seeds) for (const l of L.back[s.id] || []) if (mine.has(l[0])) own.push({from: s.id, to: l[0], score: l[1], sim: l[2], prec: l[3], by: l[4], terms: l[5], d: 'back', own: 1});
  return {N, E: [...E.values()], own};
}

const STEP = 16, SEED = 40, LANES = 6, GAP = 170;     // GAP leaves room between generations for the links and the words on them
export function layout(F, P) {
  const {N, E} = F, all = [...N.values()], band = all.filter(n => !n.g), years = {}; F.years = [];
  for (const n of band) (years[n.y0] ??= []).push(n);
  let x = 0; const deg = {}; for (const e of F.own) { deg[e.from] = (deg[e.from] || 0) + 1; deg[e.to] = (deg[e.to] || 0) + 1; }
  for (const y of Object.keys(years).sort()) {
    const v = years[y].sort((a, b) => (deg[b.id] || 0) - (deg[a.id] || 0)), cols = Math.ceil(v.length / LANES);
    v.forEach((n, i) => { const c = Math.floor(i / LANES), k = Math.min(LANES, v.length - c * LANES); n.x = x + c * SEED; n.y = (i % LANES - (k - 1) / 2) * SEED + (c % 2 ? SEED / 3 : 0); n.r = 7; });
    F.years.push({y, x: x + (cols - 1) * SEED / 2}); x += cols * SEED + 26;
  }
  const width = x, edge = LANES * SEED / 2 + GAP * .7, to = {}; F.rows = [];
  for (const e of E) (to[e.to] ??= []).push(e.from);
  for (const sign of [-1, 1]) {
    let base = edge;
    for (let g = 1; g <= 4; g++) {
      const row = all.filter(n => n.g === g * sign); if (!row.length) break;
      for (const n of row) { const f = (to[n.id] || []).map(i => N.get(i)).filter(p => p.x != null && Math.abs(p.g) < g && p.g * sign >= 0); n.tx = f.length ? f.reduce((a, p) => a + p.x, 0) / f.length : width / 2; n.r = 3 + Math.min(5, Math.sqrt(n.trees.size) - 1); }
      // height inside a generation follows the year (older further up, newer further down); sideways, each paper settles as close as it can to the papers it hangs from
      const lanes = Math.max(4, Math.min(14, Math.ceil(row.length * STEP * 1.9 / width))), taken = new Set(), deep = lanes - 1;
      [...row].sort((a, b) => sign * ((P[a.id].y || 0) - (P[b.id].y || 0))).forEach((n, i) => { n.want = row.length > 1 ? i / (row.length - 1) * deep : deep / 2; });
      row.sort((a, b) => b.trees.size - a.trees.size);
      for (const n of row) {
        const c = Math.round(n.tx / STEP); let best = null, bd = 1e9;
        for (let w = 0; !best || w <= bd; w++) for (const dx of w ? [-w, w] : [0]) for (let l = 0; l < lanes; l++) { const d = w + Math.abs(l - n.want) * .9; if (d < bd && !taken.has((c + dx) + ',' + l)) { bd = d; best = [c + dx, l]; } }
        taken.add(best + ''); n.x = (best[0] + (best[1] % 2 ? .5 : 0)) * STEP; n.y = sign * (base + best[1] * STEP);
      }
      F.rows.push({g: g * sign, y: sign * (base + deep * STEP / 2), n: row.length}); base += deep * STEP + GAP;
    }
  }
  const xs = all.map(n => n.x), ys = all.map(n => n.y); F.box = [Math.min(...xs) - 30, Math.min(...ys) - 30, Math.max(...xs) + 30, Math.max(...ys) + 30]; F.width = width;
  F.up = {}; F.down = {}; for (const e of E) { (F.up[e.to] ??= []).push(e.from); (F.down[e.from] ??= []).push(e.to); }
  return F;
}

// everything on the way from a paper to the band, and everything that hangs from it
export function lineage(F, id) {
  const s = new Set([id]), go = (m, at) => { const q = [...at], seen = new Set(at); while (q.length) for (const x of m[q.pop()] || []) if (!seen.has(x)) { seen.add(x); s.add(x); q.push(x); } };
  go(F.up, [id]); go(F.down, [id]); if (!F.N.get(id).g) for (const e of F.own) { if (e.from === id) s.add(e.to); if (e.to === id) s.add(e.from); }
  return s;
}

export function view(cv, {P, why, onSelect, onHover}) {
  let F = null, k = 1, ox = 0, oy = 0, sel = null, hover = null, lit = null, raf = 0, touched = false, off = new Set(), W = 0, H = 0; const ctx = cv.getContext('2d'), css = {};
  const colours = () => { const s = getComputedStyle(cv); for (const [n, v] of [['ideas', '--ideas'], ['found', '--found'], ['both', '--both'], ['ink', '--ink'], ['mut', '--mut'], ['bg', '--bg'], ['mine', '--mine'], ['tint', '--tint']]) { cv.style.color = `var(${v})`; css[n] = s.color; } cv.style.color = ''; };
  const draw = () => { raf ||= requestAnimationFrame(paint); };
  const X = n => n.x * k + ox, Y = n => n.y * k + oy;
  function curve(e) { const a = F.N.get(e.from), b = F.N.get(e.to), x = X(a), y = Y(a), u = X(b), v = Y(b); ctx.moveTo(x, y);
    if (e.own) ctx.quadraticCurveTo((x + u) / 2, (y + v) / 2 - Math.min(90, Math.abs(x - u) * .28 + 8), u, v); else { const m = (y + v) / 2; ctx.bezierCurveTo(x, m, u, m, u, v); } }
  // each reason has its own shape as well as its colour: circle, triangle, diamond
  function shape(c, x, y, r) {
    if (c === 'mine') ctx.roundRect(x - r, y - r, 2 * r, 2 * r, r * .35);
    else if (c === 'ideas') ctx.arc(x, y, r, 0, 7);
    else if (c === 'found') { const s = r * 1.3; ctx.moveTo(x, y - s); ctx.lineTo(x + s, y + s * .8); ctx.lineTo(x - s, y + s * .8); ctx.closePath(); }
    else { const s = r * 1.4; ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.closePath(); }
  }
  function lines(list, colour, alpha, w) { ctx.beginPath(); for (const e of list) curve(e); ctx.strokeStyle = colour; ctx.globalAlpha = alpha; ctx.lineWidth = w; ctx.stroke(); ctx.globalAlpha = 1; }
  function paint() {
    raf = 0; if (!F || !W) return; const dpr = Math.min(2, devicePixelRatio || 1); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const top = Y({y: -LANES * SEED / 2 - 16}), bot = Y({y: LANES * SEED / 2 + 24}); ctx.fillStyle = css.tint; ctx.fillRect(0, top, W, bot - top);
    const root = sel && F.N.get(sel).g === 0 ? sel : null, on = e => !lit || (lit.has(e.from) && lit.has(e.to) && !(root && e.from !== root && !F.N.get(e.from).g)), thin = Math.max(.5, Math.min(1.6, k));
    // categories switched off in the legend stay in place, in grey
    const grey = n => off.has(n.g ? n.c : 'mine'), dull = e => off.has(why(e.sim, e.prec)) || [e.from, e.to].some(i => { const n = F.N.get(i); return n.g && grey(n); });
    lines(F.E.filter(dull), css.mut, .09, thin); const live = F.E.filter(e => !dull(e));
    for (const c of ['ideas', 'found', 'both']) { const v = live.filter(e => why(e.sim, e.prec) === c); if (lit) lines(v.filter(e => !on(e)), css[c], .05, thin); lines(v.filter(on), css[c], lit ? .8 : .28, lit ? thin * 1.4 : thin); }
    const o = off.has('mine') ? [] : F.own.filter(e => !lit || (sel && !F.N.get(sel).g ? e.from === sel || e.to === sel : lit.has(e.from) && lit.has(e.to))); lines(F.own, off.has('mine') ? css.mut : css.mine, lit || off.has('mine') ? .08 : .45, thin); if (lit) lines(o, css.mine, .95, thin * 1.6);
    const labels = [];
    for (const n of F.list) {
      const x = X(n), y = Y(n), r = Math.max(n.g ? 1.6 : 3, n.r * Math.min(1.6, Math.max(.45, k))), l = !lit || lit.has(n.id); if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const g = grey(n) && n.id !== sel; ctx.globalAlpha = g ? .22 : l ? 1 : .13; ctx.fillStyle = g ? css.mut : n.g ? css[n.c] : css.mine; ctx.beginPath(); shape(n.g ? n.c : 'mine', x, y, r); ctx.fill();
      if (n.id === sel || n.id === hover) { ctx.lineWidth = 2.5; ctx.strokeStyle = css.ink; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 7); ctx.stroke(); }
      if (l && !g) labels.push([n, x, y, r]);
    }
    ctx.globalAlpha = 1; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; const boxes = [];
    const put = (t, x, y, font, colour, pad = 4) => { ctx.font = font; const w = ctx.measureText(t).width, b = [x - w / 2 - pad, y - 9, x + w / 2 + pad, y + 9]; if (b[0] < 0 || b[2] > W || boxes.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) return; boxes.push(b); ctx.lineWidth = 4; ctx.strokeStyle = css.bg; ctx.globalAlpha = .85; ctx.strokeText(t, x - w / 2, y); ctx.globalAlpha = 1; ctx.fillStyle = colour; ctx.fillText(t, x - w / 2, y); };
    const sans = '"Source Sans 3",system-ui,sans-serif';
    for (const y of F.years) put(y.y, y.x * k + ox, bot - 10, '600 14px ' + sans, css.ink);
    for (const r of F.rows) { const t = (Math.abs(r.g) > 1 ? Math.abs(r.g) + ' generations ' : '1 generation ') + (r.g < 0 ? 'back' : 'forward'); ctx.font = '600 13px ' + sans; put(t, 14 + ctx.measureText(t).width / 2, r.y * k + oy, '600 13px ' + sans, css.mut); }
    if (lit) for (const e of [...live, ...F.own].filter(e => e.terms.length && (e.own ? o.includes(e) : on(e))).sort((a, b) => b.score - a.score).slice(0, 60)) {      // the strongest shared idea, written on the link
      const a = F.N.get(e.from), b = F.N.get(e.to), t = e.own ? .5 : .62, s = 1 - t, m = (Y(a) + Y(b)) / 2; if (!e.own && Math.abs(Y(a) - Y(b)) < 50) continue;
      const x = e.own ? (X(a) + X(b)) / 2 : (s ** 3 + 3 * s * s * t) * X(a) + (3 * s * t * t + t ** 3) * X(b), y = e.own ? m - Math.min(90, Math.abs(X(a) - X(b)) * .28 + 8) / 2 : s ** 3 * Y(a) + 3 * s * t * m + t ** 3 * Y(b);
      put(e.terms[0], x, y, 'italic 13px ' + sans, e.own ? css.mine : css[why(e.sim, e.prec)]);
    }
    labels.sort((a, b) => (b[0].id === sel) - (a[0].id === sel) || (lit ? 0 : !b[0].g - !a[0].g) || b[0].trees.size - a[0].trees.size);
    const cap = Math.round(W * H / (lit ? 7000 : 13000)); for (const [n, x, y, r] of labels.slice(0, cap * 4)) { if (boxes.length > cap + 20) break; put(n.label, x, y + (n.g < 0 ? -1 : 1) * (r + 10), (n.g ? '' : '600 ') + '13px ' + sans, css.ink); }
  }
  const clampK = v => Math.max(.12, Math.min(6, v)), zoom = (f, x, y) => { const n = clampK(k * f); ox = x - (x - ox) * n / k; oy = y - (y - oy) * n / k; k = n; draw(); };
  function fit(all) { const [a, b, c, d] = F.box, w = W < 700 && !all; k = clampK(all ? Math.min((W - 30) / (c - a), (H - 20) / (d - b)) : w ? .75 : (W - 30) / (c - a));
    ox = w ? W - (F.width + 20) * k : (W - (a + c) * k) / 2; oy = all ? (H - (b + d) * k) / 2 : H / 2; draw(); }          // the opening view centres on the band; a phone starts at the newest papers
  const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function pick(x, y, reach) { let b = null, bd = reach; for (const n of F?.list || []) { if (off.has(n.g ? n.c : 'mine')) continue; const d = Math.hypot(X(n) - x, Y(n) - y) - n.r * k * .6; if (d < bd) { bd = d; b = n.id; } } return b; }
  const ptr = new Map(); let moved = 0;
  cv.addEventListener('pointerdown', e => { touched = true; cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, at(e)); if (ptr.size === 1) moved = 0; });
  cv.addEventListener('pointermove', e => {
    const p = at(e), was = ptr.get(e.pointerId); if (!was) { if (e.pointerType === 'mouse') { const h = pick(...p, 9); if (h !== hover) { hover = h; cv.style.cursor = h ? 'pointer' : 'grab'; if (!sel) lit = h ? lineage(F, h) : null; draw(); } onHover(h, e.clientX, e.clientY); } return; }
    if (ptr.size === 2) { const q = [...ptr.entries()].find(([i]) => i !== e.pointerId)[1], d0 = Math.hypot(was[0] - q[0], was[1] - q[1]), d1 = Math.hypot(p[0] - q[0], p[1] - q[1]); ox += (p[0] - was[0]) / 2; oy += (p[1] - was[1]) / 2; zoom(d1 / (d0 || 1), (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); moved = 99; }
    else { ox += p[0] - was[0]; oy += p[1] - was[1]; moved += Math.hypot(p[0] - was[0], p[1] - was[1]); draw(); }
    ptr.set(e.pointerId, p); onHover(null);
  });
  const up = e => { const n = ptr.size, had = ptr.delete(e.pointerId); if (had && n === 1 && moved < 8 && e.type === 'pointerup') { const id = pick(...at(e), e.pointerType === 'mouse' ? 9 : 22); onHover(null); onSelect(id); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', () => { if (hover) { hover = null; if (!sel) lit = null; draw(); } onHover(null); });
  cv.addEventListener('wheel', e => { e.preventDefault(); touched = true; if (e.ctrlKey || e.metaKey) return zoom(Math.exp(-e.deltaY * .008), ...at(e)); const m = e.deltaMode ? 24 : 1; ox -= (e.shiftKey ? e.deltaY : e.deltaX) * m; oy -= (e.shiftKey ? 0 : e.deltaY) * m; onHover(null); draw(); }, {passive: false});
  const size = () => { const r = cv.getBoundingClientRect(), first = !W || !touched; if (!r.width) return; W = r.width; H = r.height; const d = Math.min(2, devicePixelRatio || 1); cv.width = W * d; cv.height = H * d; colours(); if (first && F) fit(); draw(); };
  new ResizeObserver(size).observe(cv); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { colours(); draw(); }); document.fonts?.ready.then(draw);
  return {
    set(f) { F = f; F.list = [...F.N.values()].sort((a, b) => Math.abs(b.g) - Math.abs(a.g)); const best = {}; for (const e of F.E) if (!(best[e.to]?.score > e.score)) best[e.to] = e;
      for (const n of F.list) { const p = P[n.id] || {}, b = best[n.id], a = (p.a || '').replace(/ et al\.$| & .*/, '').trim().split(' ').pop(); n.c = b ? why(b.sim, b.prec) : 'ideas'; n.label = n.g ? (a || 'Unknown') + ' ' + (p.y || '') : n.name; }
      if (sel && !F.N.has(sel)) sel = null; lit = sel ? lineage(F, sel) : null; if (W && !touched) fit(); draw(); },
    select(id) { sel = F?.N.has(id) ? id : null; lit = sel ? lineage(F, sel) : null; draw(); }, fit() { fit(true); }, zoom: f => zoom(f, W / 2, H / 2),
    mute(s) { off = s; draw(); },
    show(id) { const n = F.N.get(id); if (!n) return; touched = true; k = Math.max(k, 1.1); ox = W / 2 - n.x * k; oy = (W < 700 ? H * .38 : H / 2) - n.y * k; draw(); }, get sel() { return sel; }};
}
