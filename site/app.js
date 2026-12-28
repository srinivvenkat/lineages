import {lookup, traceBack, traceForward, norm} from './live.js';
import {grow, layout, nextGen, view} from './forest.js';
const $ = i => document.getElementById(i), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const json = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
const store = {get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked: the page works without it */ } }};
const by = p => [p.a, p.v].filter(Boolean).join(', '), cut = (t, n = 70) => t.length > n ? t.slice(0, n - 1) + '…' : t;
const seeds = await json('data/seeds.json'), P = {}, mine = new Set(seeds.map(s => s.id)), aliases = Object.fromEntries(seeds.map(s => [norm(s.t), s.id]));
let gens = Math.min(4, store.get('lin-gens') || 2), num = {back: Math.min(5, store.get('lin-num') || 4), forward: Math.min(5, store.get('lin-kids') || 4)}, dir = 'back', trail = [], G = null, sel = null, run = 0;
const DIR = {
  back: {trace: traceBack, key: 'lin-', col: g => g + (g > 1 ? ' generations' : ' generation') + ' back', none: 'No reference list is available for this paper, so it has no ancestors to show.', end: 'The references run out here.',
    why: {ideas: 'Close topic', found: 'Key reference', both: 'Close topic + key reference'}, key2: 'Key reference: the citing paper’s other references cite it too.', by: n => `cited by ${n} other ${n > 1 ? 'works' : 'work'} in the same reference list`},
  forward: {trace: traceForward, key: 'lin-f-', col: g => g + (g > 1 ? ' generations' : ' generation') + ' forward', none: 'No citing papers were found for this paper.', end: 'No later citing papers were found here.',
    why: {ideas: 'Close topic', found: 'Key follow-up', both: 'Close topic + key follow-up'}, key2: 'Key follow-up: later papers citing the same work cite it too.', by: n => `cited by ${n} other ${n > 1 ? 'papers' : 'paper'} citing the same work`}};
// Why a paper is shown. Both scores run from 0 to 1; a paper that is strong on each gets the combined label, otherwise the stronger one names it.
const why = (sim, prec) => Math.min(sim, prec) >= .6 ? 'both' : sim >= prec ? 'ideas' : 'found';

// ---------- links: pre-computed when we have them, OpenAlex when we don't ----------
const L = {back: {}, forward: {}}, graphs = {}, busy = {}, cards = {};
const graph = d => graphs[d] ??= json(`data/${d}.json`).then(g => { for (const id in g.papers) { const [t, a, y, c] = g.papers[id]; P[id] ??= {t, a, y, c}; } Object.assign(L[d], g.links); }).catch(e => { delete graphs[d]; throw e; });
// idea cards are stored separately and fetched when a paper is opened
async function card(id) {
  if (P[id].card) return; const n = Number(id.slice(1)) % 64, c = await (cards[n] ??= json(`data/cards/${n}.json`).catch(() => { delete cards[n]; return {}; }));
  Object.assign(P[id], c[id], c[id] && {card: 1});
}
function ensure(d, id) {
  const T = L[d], D = DIR[d]; if (T[id]) return null; if (!/^W\d+$/.test(id)) { T[id] = []; return null; }
  const take = r => { for (const k in r.papers) P[k] = P[k]?.card ? P[k] : {...P[k], ...r.papers[k]}; T[id] = r.links; };
  const c = store.get(D.key + id); if (c) { take(c); return null; }
  return busy[d + id] ??= D.trace(id, aliases).then(r => { store.set(D.key + id, {...r, links: r.links.slice(0, 40)}); take(r); }).finally(() => delete busy[d + id]);
}

// Each generation holds the papers closest to the source among everything the previous one cites (or, going forward, is cited by).
// Closeness multiplies along the path, and several links add up. A paper already reachable in fewer steps never shows up again further out.
async function show() {
  const me = ++run, d = dir, A = L[d], D = DIR[d], src = trail.at(-1), near = {[src]: 1}, blocked = new Set([src]), cols = [[src]], links = []; let failed = null;
  sel = src; G = {src, cols, links, D};
  if (!P[src]) { only('nav'); $('note').textContent = 'Loading the map…'; }
  try { await graph(d); } catch { /* not stored: everything is looked up live */ }
  for (const g of ['back', 'forward']) if (!P[src]) await graph(g).catch(() => {});
  if (!P[src] && src[0] == 'W') { const p = await lookup(src).catch(() => null); if (p) P[src] ??= p; }
  if (me !== run) return; if (!P[src]) return home(true);
  draw('');
  for (let g = 1; g <= gens; g++) {
    const wait = cols[g - 1].map(id => ensure(d, id)).filter(Boolean);
    if (wait.length) { draw(`Looking up ${wait.length} ${wait.length > 1 ? 'papers' : 'paper'} on OpenAlex…`); for (const r of await Promise.allSettled(wait)) if (r.reason) failed = r.reason; if (me !== run) return; }
    const nx = nextGen(A, P, cols[g - 1], near, blocked, num[d]); if (!nx.length) break;
    for (const p of cols[g - 1]) for (const l of A[p] || []) blocked.add(l[0]);
    for (const n of nx) { near[n.id] = n.near; links.push(...n.links); }
    cols.push(nx.map(n => n.id).sort((a, b) => (P[b].y - P[a].y) * (d == 'back' ? 1 : -1) || near[b] - near[a])); draw('');
  }
  draw(failed ? (failed.status == 429 ? 'OpenAlex’s daily limit for this connection is used up, so some papers could not be traced. The pre-computed part still works.' : 'Some papers could not be traced because OpenAlex could not be reached. Choose the paper again to retry.')
    : cols.length == 1 ? D.none : cols.length <= gens ? D.end : '');
}
const into = id => G.links.filter(l => l.to === id);
function reason(id) { const ls = into(id); if (!ls.length) return null; const b = ls.reduce((a, l) => l.score > a.score ? l : a); return {k: why(b.sim, b.prec), L: ls}; }
function sentence(l, D = G.D) { const t = [l.sim > .15 && l.terms.length ? 'Shares “' + l.terms.join('”, “') + '”' : null, l.by ? D.by(l.by) : null].filter(Boolean).join('; ') || 'Close in meaning to the paper it links to'; return t[0].toUpperCase() + t.slice(1); }

// ---------- drawing ----------
function draw(note) {
  only('nav'); $('note').textContent = note; $('tip').hidden = true;
  $('trail').replaceChildren(...trail.flatMap((id, i) => { const b = el('button', '', P[id].t); b.title = P[id].t; b.onclick = () => go(id); return i ? [el('i', '', '/'), b] : [b]; })); $('trail').scrollLeft = 1e6;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  $('cols').replaceChildren(svg, ...G.cols.map((ids, g) => { const c = el('div', 'col'); c.append(el('small', '', g ? G.D.col(g) : 'Source paper')); ids.forEach(id => c.append(node(id, g))); return c; }));
  $('key2').textContent = G.D.key2; $('kfound').textContent = G.D.why.found; $('kboth').textContent = G.D.why.both; for (const b of ['back', 'forward']) $(b).setAttribute('aria-pressed', dir == b);
  timeline(); mark(); side();
}
function node(id, g) {
  const p = P[id], r = reason(id), b = el('button', 'n' + (r ? ' is-' + r.k : '') + (g ? '' : ' src') + (g && mine.has(id) ? ' me' : '')); b.dataset.id = id;
  b.append(el('b', '', p.y || 'n.d.'), el('span', 't', p.t), el('small', '', p.a + (g && mine.has(id) ? ' · one of Srini’s papers' : '')));
  if (r) b.append(el('span', 'why ' + r.k, G.D.why[r.k] + (r.L.length > 1 ? `, ${r.L.length} links` : '')));
  b.onclick = () => { if (sel === id && id !== G.src) go(id); else { sel = id; $('tip').hidden = true; mark(); side(); } };
  b.onpointerenter = e => { if (e.pointerType == 'mouse') { mark(id); tip(b, id); } }; b.onpointerleave = () => { $('tip').hidden = true; mark(); };
  b.onfocus = () => b.matches(':focus-visible') && tip(b, id); b.onblur = () => $('tip').hidden = true;
  return b;
}
function tip(b, id) {
  const r = reason(id), T = $('tip'); if (!r) return; T.replaceChildren(el('b', '', G.D.why[r.k]));
  for (const l of r.L) T.append(el('span', '', `From “${cut(P[l.from].t, 50)}”: ${sentence(l)}.`)); T.append(el('span', '', 'Click for details, click again to trace from here.')); T.hidden = false;
  const a = b.getBoundingClientRect(), t = T.getBoundingClientRect(); T.style.left = Math.max(8, Math.min(innerWidth - t.width - 8, a.left)) + 'px'; T.style.top = (a.bottom + t.height + 10 < innerHeight ? a.bottom + 8 : Math.max(8, a.top - t.height - 8)) + 'px';
}
function related(id) { const s = new Set([id]); let up = [id], dn = [id]; while (up.length) { up = G.links.filter(l => up.includes(l.to)).map(l => l.from); up.forEach(x => s.add(x)); } while (dn.length) { dn = G.links.filter(l => dn.includes(l.from)).map(l => l.to); dn.forEach(x => s.add(x)); } return s; }
function mark(hover) {
  const id = hover || sel, lit = related(id), dim = id !== G.src; $('cols').classList.toggle('dim', dim);
  document.querySelectorAll('.n').forEach(b => { b.classList.toggle('on', b.dataset.id === sel && sel !== G.src); b.classList.toggle('lit', lit.has(b.dataset.id)); });
  document.querySelectorAll('#time i').forEach(i => i.classList.toggle('lit', dim && i.dataset.id === id)); wires(dim ? lit : null);
}
function wires(lit) {
  const box = $('cols'), s = box.querySelector('svg'); if (!s) return; const o = box.getBoundingClientRect(), R = {}; s.setAttribute('width', box.scrollWidth); s.setAttribute('height', o.height);
  box.querySelectorAll('.n').forEach(b => R[b.dataset.id] = b.getBoundingClientRect());
  const put = (tag, at) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); s.append(e); return e; }, taken = []; s.replaceChildren();
  const at = G.links.filter(l => R[l.from] && R[l.to]).map(l => { const a = R[l.from], b = R[l.to]; return {l, x: a.right - o.left, y: a.top + a.height / 2 - o.top, u: b.left - o.left, v: b.top + b.height / 2 - o.top, dull: off.has(why(l.sim, l.prec)) || [l.from, l.to].some(i => off.has(reason(i)?.k)), on: !lit || (lit.has(l.from) && lit.has(l.to)), c: `var(--${why(l.sim, l.prec)})`}; });
  for (const {l, x, y, u, v, on, c, dull} of at) { const m = (x + u) / 2; put('path', {d: `M${x} ${y}C${m} ${y} ${m} ${v} ${u} ${v}`, fill: 'none', 'stroke-width': (1 + 4 * l.score * l.score).toFixed(1), opacity: dull ? .15 : lit ? (on ? .95 : .12) : .7}).style.stroke = dull ? 'var(--mut)' : c; }
  // the strongest shared idea is written on each link, wherever it fits
  for (const {l, x, y, u, v, on, c} of at.filter(q => q.on && !q.dull && q.l.terms.length).sort((p, q) => q.l.score - p.l.score)) for (const t of [.5, .66, .34, .8]) {
    const z = 1 - t, X = (z ** 3 + 1.5 * z * t) * x + (1.5 * z * t + t ** 3) * u, Y = (z ** 3 + 3 * z * z * t) * y + (3 * z * t * t + t ** 3) * v, w = l.terms[0].length * 3.3 + 3; if (X - w < x || X + w > u || taken.some(b => Math.abs(b[0] - X) < b[2] + w && Math.abs(b[1] - Y) < 16)) continue;
    taken.push([X, Y, w]); const e = put('text', {x: X, y: Y + 4, 'text-anchor': 'middle'}); e.textContent = l.terms[0]; e.style.fill = c; break;
  }
}
function timeline() {
  const ids = G.cols.flat().filter(i => P[i].y), ys = ids.map(i => P[i].y), lo = Math.min(...ys), hi = Math.max(...ys), T = $('time'); T.replaceChildren(); if (lo === hi) return;
  const x = y => (y - lo) / (hi - lo) * 100, stack = {}; let last = -99;
  for (const id of ids) { const i = el('i', reason(id)?.k || ''), n = stack[P[id].y] = (stack[P[id].y] || 0) + 1; i.dataset.id = id; i.style.left = x(P[id].y) + '%'; i.style.top = -8 - (n - 1) * 12 + 'px'; i.title = P[id].y + ' ' + P[id].t; T.append(i); }
  T.style.marginTop = 20 + 12 * Math.max(...Object.values(stack)) + 'px';
  for (const y of [...new Set(ys)].sort((a, b) => a - b)) if ((x(y) - last > 9 && 100 - x(y) > 9) || y === hi) { const s = el('span', '', y); s.style.left = x(y) + '%'; T.append(s); last = x(y); }
}
function side() { const at = sel; details($('side'), at, into(at), at === G.src ? null : ['Trace from here', () => go(at)], () => sel === at); }
// what a paper says and why it is shown; `current` tells whether it is still the open one when its card arrives
function details(S, id, links, action, current, extra) {
  const p = P[id]; if (!p.card) card(id).then(() => { p.card = 1; if (P[id] === p && current()) details(S, id, links, action, current, extra); });
  S.replaceChildren(el('h2', '', p.t), el('small', '', [by(p), p.y, p.c.toLocaleString() + ' citations'].filter(Boolean).join(' · ')));
  const row = el('div'); if (action) { const b = el('button', 'go', action[0]); b.onclick = action[1]; row.append(b); } if (/^https?:/.test(p.u || '')) { const a = el('a', '', 'Open paper'); a.href = p.u; a.target = '_blank'; a.rel = 'noopener'; row.append(a); } S.append(row);
  for (const l of links) {
    const D = DIR[l.d || dir], k = why(l.sim, l.prec), d = el('div', k); d.append(el('h3', '', 'Why it is here, from “' + cut(P[l.from].t) + '”'), el('span', 'why', D.why[k]));
    for (const [t, v] of [['Topic match', l.sim], ['Cited by others', l.prec]]) { const q = el('div', 'bar'), w = el('div'), z = el('b'); z.style.width = v * 100 + '%'; w.append(z); q.append(el('span', '', t), w, el('span', '', Math.round(v * 100))); d.append(q); }
    d.append(el('p', '', sentence(l, D) + '.')); S.append(d);
  }
  if (p.k?.length) { const t = el('div', 'tags'); p.k.forEach(k => t.append(el('span', '', k))); S.append(t); }
  for (const [k, h] of [['problem', 'Problem'], ['approach', 'Approach'], ['finding', 'Finding']]) if (p.i?.[k]) S.append(el('h3', '', h), el('p', '', p.i[k]));
  if (p.card && !p.i) S.append(el('h3', '', 'Key ideas'), el('p', '', 'OpenAlex has no abstract for this paper, so it was matched on its title.'));
  extra?.(S);
}

// ---------- the forest ----------
const V = view($('trees'), {P, why, onSelect: pickTree, onHover(id, x, y) {
  const T = $('tip'); if (!id) { T.hidden = true; return; } const e = F.up[id]?.map(f => F.E.find(l => l.to === id && l.from === f)).sort((m, n) => n.score - m.score)[0], n = F.N.get(id);
  T.replaceChildren(el('b', '', P[id].t), el('span', '', by(P[id]) + ', ' + P[id].y)); if (e) T.append(el('span', '', `${DIR[e.d].why[why(e.sim, e.prec)]}, from “${cut(P[e.from].t, 50)}”: ${sentence(e, DIR[e.d])}.`)); if (n.trees.size > 1 && n.g) T.append(el('span', '', `Shared by the trees of ${n.trees.size} of Srini’s papers.`));
  T.hidden = false; const t = T.getBoundingClientRect(); T.style.left = Math.max(8, Math.min(innerWidth - t.width - 8, x + 14)) + 'px'; T.style.top = (y + t.height + 24 < innerHeight ? y + 16 : y - t.height - 14) + 'px';
}});
let F = null, regrow = 0;
function plant() {
  if ($('forest').hidden) return; const t = layout(grow(seeds.filter(s => P[s.id]), L, P, gens, num), P); F = t;
  for (const s of seeds) if (F.N.has(s.id)) { let n = ''; for (const w of s.t.split(' ')) { if ((n + ' ' + w).length > 26) { n += '…'; break; } n += (n ? ' ' : '') + w; } F.N.get(s.id).name = n; }
  V.set(F); const c = [...F.N.values()], up = c.filter(n => n.g < 0).length, dn = c.filter(n => n.g > 0).length; $('fnote').textContent = `${c.length - up - dn} of Srini’s papers, ${up.toLocaleString()} ancestors, ${dn.toLocaleString()} citing papers, ${F.own.length} citations among Srini’s own`;
}
function pickTree(id) {
  V.select(id); const S = $('fside'); S.hidden = !id; if (!id) return;
  const n = F.N.get(id), links = F.E.filter(e => n.g && e.to === id).sort((a, b) => b.score - a.score).slice(0, 4), s = seeds.find(x => x.id === id);
  const open = d => () => { dir = d; trail = []; go(id); }; details($('fbody'), id, links, s && !s.b && !s.f ? null : ['Open its lineage', open(n.g > 0 || (s && !s.b) ? 'forward' : 'back')], () => V.sel === id, n.g ? null : T => {
    for (const [h, a, b] of [['Srini’s papers it cites', 'from', 'to'], ['Srini’s papers that cite it', 'to', 'from']]) { const r = F.own.filter(e => e[a] === id).map(e => e[b]); if (!r.length) continue;
      const d = el('div', 'links'); T.append(el('h3', '', h), d); for (const x of r) { const y = el('button', '', P[x].t + ' '); y.append(el('small', '', P[x].y)); y.onclick = () => { V.show(x); pickTree(x); }; d.append(y); } } }); $('fbody').scrollTop = 0;
}
async function forest() {
  only('forest'); list(); plantSoon(); $('fnote').textContent ||= 'Loading the forest…';
  for (const d of ['back', 'forward']) { try { await graph(d); } catch { $('fnote').textContent = 'The stored map could not be loaded. Reload the page to try again.'; continue; } plant(); }
}
function plantSoon() { cancelAnimationFrame(regrow); regrow = requestAnimationFrame(() => Object.keys(P).length && plant()); }
// ---------- the legend switches categories off and on, in the forest and in a single lineage ----------
const off = new Set((store.get('lin-off') || []).filter(c => ['mine', 'ideas', 'found', 'both'].includes(c)));
function legend() {
  document.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', !off.has(b.dataset.cat)));
  for (const c of ['ideas', 'found', 'both']) $('nav').classList.toggle('no-' + c, off.has(c)); V.mute(off); if (G && !$('nav').hidden) mark();
}
document.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { const c = b.dataset.cat; off.has(c) ? off.delete(c) : off.add(c); store.set('lin-off', [...off]); $('tip').hidden = true; legend(); });
$('fclose').onclick = () => pickTree(null); $('fit').onclick = () => V.fit(); $('zin').onclick = () => V.zoom(1.5); $('zout').onclick = () => V.zoom(1 / 1.5);

// ---------- moving around ----------
const hash = id => '#' + id + (dir == 'forward' ? '-forward' : '');
const route = () => { const [id, d] = location.hash.slice(1).split('-'); if (/^[WS]\d+$/.test(id)) { dir = d == 'forward' ? 'forward' : 'back'; return id; } };
const only = id => { for (const s of ['forest', 'list', 'nav']) $(s).hidden = s !== id; if (id !== 'forest') $('tip').hidden = true; $('views').hidden = id === 'nav'; $('vforest').setAttribute('aria-pressed', id === 'forest'); $('vlist').setAttribute('aria-pressed', id === 'list'); };
function go(id) { const i = trail.indexOf(id); trail = i < 0 ? [...trail, id] : trail.slice(0, i + 1); if (location.hash !== hash(id)) history.pushState(trail, '', hash(id)); show(); scrollTo(0, 0); }
function home(push, to = 'forest') { run++; trail = []; if (push) history.pushState([], '', to === 'list' ? '#list' : location.pathname); if (to === 'list') { only('list'); list(); } else forest(); }
function list() {
  const q = $('q').value.toLowerCase().split(/\s+/).filter(Boolean), g = {};
  for (const s of seeds) if (q.every(w => (s.t + ' ' + s.y + ' ' + s.k.join(' ')).toLowerCase().includes(w))) (g[s.y] ??= []).push(s);
  $('years').replaceChildren(...Object.keys(g).sort((a, b) => b - a).map(y => { const r = el('div', 'yr'), d = el('div'); r.append(el('b', '', y), d);
    for (const s of g[y]) { const b = el('button'), none = !s.b && !s.f; b.append(el('span', 't', s.t), el('small', '', none ? 'No reference list available' : s.k.slice(0, 3).join(', '))); b.disabled = none; b.onclick = () => { trail = []; dir = s.b ? dir : 'forward'; go(s.id); }; d.append(b); } return r; }));
  if (!Object.keys(g).length) $('years').append(el('p', '', 'No paper matches that filter.'));
}
for (const b of ['back', 'forward']) $(b).onclick = () => { if (dir != b) { dir = b; history.replaceState(trail, '', hash(trail.at(-1))); show(); } };
for (const [i, get, set, k] of [['gen', () => gens, v => gens = v, 'lin-gens'], ['num', () => num.back, v => num.back = v, 'lin-num'], ['kids', () => num.forward, v => num.forward = v, 'lin-kids']]) { $(i).value = get(); $(i + 'v').textContent = get(); $(i).oninput = e => { set(+e.target.value); $(i + 'v').textContent = get(); store.set(k, get()); if (trail.length) show(); else plantSoon(); }; }
$('q').oninput = () => { list(); find(); };
function find() {                                         // in the forest, the filter offers papers to jump to
  const q = $('q').value.toLowerCase().split(/\s+/).filter(Boolean), H = $('hits'); if ($('forest').hidden || !q.length || !F) { H.hidden = true; return; }
  const r = [...F.N.values()].filter(n => { const p = P[n.id], w = (p.t + ' ' + p.a + ' ' + p.y).toLowerCase(); return q.every(x => w.includes(x)); }).sort((a, b) => !b.g - !a.g || b.trees.size - a.trees.size).slice(0, 12);
  H.replaceChildren(...(r.length ? r.map(n => { const b = el('button', '', P[n.id].t + ' '); b.append(el('small', '', P[n.id].a + ', ' + P[n.id].y + (n.g ? '' : ' · one of Srini’s papers'))); b.onclick = () => { H.hidden = true; $('q').value = ''; list(); V.show(n.id); pickTree(n.id); }; return b; }) : [el('p', '', 'No paper in the forest matches.')])); H.hidden = false;
}
$('q').onkeydown = e => { if (e.key === 'Escape') $('hits').hidden = true; if (e.key === 'Enter') $('hits').querySelector('button')?.click(); };
document.addEventListener('pointerdown', e => { if (!e.target.closest('#views')) $('hits').hidden = true; });
$('home').onclick = () => home(true); $('vforest').onclick = () => home(true); $('vlist').onclick = () => home(true, 'list');
const open = state => { const id = route(); if (id) { trail = state?.length ? state.filter(x => P[x]) : []; if (trail.at(-1) !== id) trail.push(id); show(); } else home(false, location.hash === '#list' ? 'list' : 'forest'); };
addEventListener('popstate', e => open(e.state));
new ResizeObserver(() => G && !$('nav').hidden && mark()).observe($('cols'));
legend();
open(history.state);
