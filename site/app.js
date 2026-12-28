import {trace, norm} from './live.js';
const $ = i => document.getElementById(i), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const {papers: P, anc: A, seeds} = await (await fetch('data.json')).json();
const aliases = Object.fromEntries(seeds.map(s => [norm(P[s].t), s])), mine = new Set(seeds);
const store = {get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked: the page works without it */ } }};
let gens = store.get('lin-gens') || 2, num = store.get('lin-num') || 4, trail = [], G = null, sel = null, run = 0;
const by = p => [p.a, p.v].filter(Boolean).join(', '), cut = (t, n = 70) => t.length > n ? t.slice(0, n - 1) + '…' : t;
const WHY = {ideas: 'Similar ideas', found: 'Foundational', both: 'Similar and foundational'};
const why = (sim, prec) => sim - prec > .15 ? 'ideas' : prec - sim > .15 ? 'found' : 'both';

// ---------- finding ancestors: pre-computed when we have them, OpenAlex when we don't ----------
const busy = {};
function ensure(id) {
  if (A[id]) return null;
  if (!/^W\d+$/.test(id)) { A[id] = []; return null; }
  const c = store.get('lin-' + id); if (c) { take(id, c); return null; }
  return busy[id] ??= trace(id, aliases).then(r => { store.set('lin-' + id, {...r, links: r.links.slice(0, 40)}); take(id, r); }).finally(() => delete busy[id]);
}
function take(id, r) { for (const k in r.papers) P[k] ??= r.papers[k]; A[id] = r.links; }

// The papers for one generation are the closest among everything the previous generation cites. Closeness multiplies along
// the path from the source, and several links add up. A paper already reachable in fewer steps never shows up again further back.
function nextGen(layer, near, blocked) {
  const c = {};
  for (const p of layer) for (const l of A[p] || []) if (P[l[0]] && !blocked.has(l[0])) (c[l[0]] ??= []).push([p, l]);
  return Object.entries(c).map(([id, ls]) => ({id, links: ls.map(([p, l]) => ({from: p, to: id, score: l[1], sim: l[2], prec: l[3], by: l[4], terms: l[5]})), near: 1 - ls.reduce((x, [p, l]) => x * (1 - near[p] * l[1]), 1)}))
    .sort((a, b) => b.near - a.near).slice(0, num);
}
async function show() {
  const me = ++run, src = trail.at(-1), near = {[src]: 1}, blocked = new Set([src]), cols = [[src]], links = []; let failed = null;
  sel = src; G = {src, cols, links}; draw('');
  for (let g = 1; g <= gens; g++) {
    const wait = cols[g - 1].map(ensure).filter(Boolean);
    if (wait.length) { draw(`Looking up references for ${wait.length} ${wait.length > 1 ? 'papers' : 'paper'} on OpenAlex…`); for (const r of await Promise.allSettled(wait)) if (r.reason) failed = r.reason; if (me !== run) return; }
    const nx = nextGen(cols[g - 1], near, blocked); if (!nx.length) break;
    for (const p of cols[g - 1]) for (const l of A[p] || []) blocked.add(l[0]);
    for (const n of nx) { near[n.id] = n.near; links.push(...n.links); }
    cols.push(nx.map(n => n.id).sort((a, b) => P[b].y - P[a].y || near[b] - near[a])); draw('');
  }
  draw(failed ? (failed.status == 429 ? 'OpenAlex’s daily limit for this connection is used up, so some papers could not be traced. The pre-computed part still works.' : 'Some papers could not be traced because OpenAlex could not be reached. Choose the paper again to retry.')
    : cols.length == 1 ? 'No reference list is available for this paper, so it has no ancestors to show.' : cols.length <= gens ? 'The references run out here.' : '');
}
const into = id => G.links.filter(l => l.to === id);
function reason(id) { const L = into(id); if (!L.length) return null; const b = L.reduce((a, l) => l.score > a.score ? l : a); return {k: why(b.sim, b.prec), L}; }
function sentence(l) { return [l.sim > .15 && l.terms.length ? 'Shares “' + l.terms.join('”, “') + '”' : null, l.by ? `cited by ${l.by} other ${l.by > 1 ? 'works' : 'work'} in the same reference list` : null].filter(Boolean).join('; ') || 'Close in meaning to the paper that cites it'; }

// ---------- drawing ----------
function draw(note) {
  $('list').hidden = true; $('nav').hidden = false; $('note').textContent = note; $('tip').hidden = true;
  $('trail').replaceChildren(...trail.flatMap((id, i) => { const b = el('button', '', P[id].t); b.title = P[id].t; b.onclick = () => go(id); return i ? [el('i', '', '←'), b] : [b]; })); $('trail').scrollLeft = 1e6;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  $('cols').replaceChildren(svg, ...G.cols.map((ids, g) => { const c = el('div', 'col'); c.append(el('small', '', g ? g + (g > 1 ? ' generations back' : ' generation back') : 'Source paper')); ids.forEach(id => c.append(node(id, g))); return c; }));
  timeline(); mark(); side();
}
function node(id, g) {
  const p = P[id], r = reason(id), b = el('button', 'n' + (g ? '' : ' src') + (g && mine.has(id) ? ' me' : '')); b.dataset.id = id;
  b.append(el('b', '', p.y || 'n.d.'), el('span', 't', p.t), el('small', '', p.a + (g && mine.has(id) ? ' · one of Srini’s papers' : '')));
  if (r) b.append(el('span', 'why ' + r.k, WHY[r.k] + (r.L.length > 1 ? `, ${r.L.length} links` : '')));
  b.onclick = () => { if (sel === id && id !== G.src) go(id); else { sel = id; $('tip').hidden = true; mark(); side(); } };
  b.onpointerenter = e => { if (e.pointerType == 'mouse') { mark(id); tip(b, id); } }; b.onpointerleave = () => { $('tip').hidden = true; mark(); };
  b.onfocus = () => b.matches(':focus-visible') && tip(b, id); b.onblur = () => $('tip').hidden = true;
  return b;
}
function tip(b, id) {
  const r = reason(id), T = $('tip'); if (!r) return; T.replaceChildren(el('b', '', WHY[r.k]));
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
  s.replaceChildren(...G.links.map(l => { const a = R[l.from], b = R[l.to]; if (!a || !b) return ''; const x = a.right - o.left, y = a.top + a.height / 2 - o.top, u = b.left - o.left, v = b.top + b.height / 2 - o.top, m = (x + u) / 2, e = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    e.setAttribute('d', `M${x} ${y}C${m} ${y} ${m} ${v} ${u} ${v}`); e.setAttribute('fill', 'none'); e.style.stroke = `var(--${why(l.sim, l.prec)})`; e.setAttribute('stroke-width', (1 + 4 * l.score * l.score).toFixed(1)); e.setAttribute('opacity', lit ? (lit.has(l.from) && lit.has(l.to) ? .95 : .12) : .7); return e; }));
}
function timeline() {
  const ids = G.cols.flat().filter(i => P[i].y), ys = ids.map(i => P[i].y), lo = Math.min(...ys), hi = Math.max(...ys), T = $('time'); T.replaceChildren(); if (lo === hi) return;
  const x = y => (y - lo) / (hi - lo) * 100, stack = {}; let last = -99;
  for (const id of ids) { const i = el('i', reason(id)?.k || ''), n = stack[P[id].y] = (stack[P[id].y] || 0) + 1; i.dataset.id = id; i.style.left = x(P[id].y) + '%'; i.style.top = -8 - (n - 1) * 12 + 'px'; i.title = P[id].y + ' ' + P[id].t; T.append(i); }
  T.style.marginTop = 20 + 12 * Math.max(...Object.values(stack)) + 'px';
  for (const y of [...new Set(ys)].sort((a, b) => a - b)) if ((x(y) - last > 9 && 100 - x(y) > 9) || y === hi) { const s = el('span', '', y); s.style.left = x(y) + '%'; T.append(s); last = x(y); }
}
function side() {
  const p = P[sel], S = $('side'), r = reason(sel); S.replaceChildren(el('h2', '', p.t), el('small', '', [by(p), p.y, p.c.toLocaleString() + ' citations'].filter(Boolean).join(' · ')));
  const row = el('div'); if (sel !== G.src) { const b = el('button', 'go', 'Trace from here'); b.onclick = () => go(sel); row.append(b); } if (/^https?:/.test(p.u)) { const a = el('a', '', 'Open paper'); a.href = p.u; a.target = '_blank'; a.rel = 'noopener'; row.append(a); } S.append(row);
  if (r) for (const l of r.L) {
    const k = why(l.sim, l.prec), d = el('div', k); d.append(el('h3', '', 'Why it is here, from “' + cut(P[l.from].t) + '”'), el('span', 'why', WHY[k]));
    for (const [t, v] of [['Similarity', l.sim], ['Precedence', l.prec]]) { const q = el('div', 'bar'), w = el('div'), z = el('b'); z.style.width = v * 100 + '%'; w.append(z); q.append(el('span', '', t), w, el('span', '', Math.round(v * 100))); d.append(q); }
    d.append(el('p', '', sentence(l) + '.')); S.append(d);
  }
  if (p.k.length) { const t = el('div', 'tags'); p.k.forEach(k => t.append(el('span', '', k))); S.append(t); }
  for (const [k, h] of [['problem', 'Problem'], ['approach', 'Approach'], ['finding', 'Finding']]) if (p.i[k]) S.append(el('h3', '', h), el('p', '', p.i[k]));
  if (!Object.keys(p.i).length) S.append(el('h3', '', 'Key ideas'), el('p', '', 'OpenAlex has no abstract for this paper, so it was matched on its title.'));
  const kids = Object.keys(A).filter(c => c !== sel && A[c].some(l => l[0] === sel && l[6])).sort((a, b) => mine.has(b) - mine.has(a) || P[b]?.y - P[a]?.y).filter(c => P[c]).slice(0, 10);
  if (kids.length) { const d = el('div', 'links'); S.append(el('h3', '', 'Later papers that descend from it'), d); for (const id of kids) { const b = el('button', '', P[id].t + ' '); b.append(el('small', '', P[id].y)); b.onclick = () => go(id); d.append(b); } }
}

// ---------- moving around ----------
function go(id) { const i = trail.indexOf(id); trail = i < 0 ? [...trail, id] : trail.slice(0, i + 1); if (location.hash !== '#' + id) history.pushState(trail, '', '#' + id); show(); scrollTo(0, 0); }
function home(push) { run++; trail = []; $('nav').hidden = true; $('list').hidden = false; if (push) history.pushState([], '', location.pathname); list(); }
function list() {
  const q = $('q').value.toLowerCase().split(/\s+/).filter(Boolean), g = {};
  for (const s of seeds) { const p = P[s]; if (q.every(w => (p.t + ' ' + p.y + ' ' + p.k.join(' ')).toLowerCase().includes(w))) (g[p.y] ??= []).push(s); }
  $('years').replaceChildren(...Object.keys(g).sort((a, b) => b - a).map(y => { const r = el('div', 'yr'), d = el('div'); r.append(el('b', '', y), d);
    for (const s of g[y]) { const b = el('button'), none = !(A[s] || []).length; b.append(el('span', 't', P[s].t), el('small', '', none ? 'No reference list available' : P[s].k.slice(0, 3).join(', '))); b.disabled = none; b.onclick = () => { trail = []; go(s); }; d.append(b); } return r; }));
  if (!Object.keys(g).length) $('years').append(el('p', '', 'No paper matches that filter.'));
}
for (const [i, get, set, k] of [['gen', () => gens, v => gens = v, 'lin-gens'], ['num', () => num, v => num = v, 'lin-num']]) { $(i).value = get(); $(i + 'v').textContent = get(); $(i).oninput = e => { set(+e.target.value); $(i + 'v').textContent = get(); store.set(k, get()); if (trail.length) show(); }; }
$('q').oninput = list; $('home').onclick = () => home(true);
addEventListener('popstate', e => { const id = location.hash.slice(1); if (P[id]) { trail = e.state?.length ? e.state : [id]; show(); } else home(); });
new ResizeObserver(() => G && !$('nav').hidden && mark()).observe($('cols'));
const at = location.hash.slice(1); if (P[at]) { trail = [at]; show(); } else home();
