// Traces a paper that is outside the pre-computed map: asks OpenAlex from the visitor's browser, then scores
// the references with the same formula as src/build.py. The one difference is that similarity here uses
// word overlap only, because the embedding model is too large to load in a page.
const API = 'https://api.openalex.org/works', MAX_REFS = 300;
const SELECT = 'id,doi,title,publication_year,authorships,primary_location,cited_by_count,abstract_inverted_index,referenced_works';
const W_BACK = [.65, .35], W_FORWARD = [.8, .2], DIVERSITY = .3, KEEP = 5;

async function api(url) {
  for (let i = 0; ; i++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    if (i > 2 || (r.status != 429 && r.status < 500)) throw Object.assign(new Error('OpenAlex answered ' + r.status), {status: r.status});
    await new Promise(f => setTimeout(f, 900 * 2 ** i));
  }
}
const short = u => u.slice(u.lastIndexOf('/') + 1);
export const norm = t => (t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function slim(w) {
  const words = [];
  for (const [t, ps] of Object.entries(w.abstract_inverted_index || {})) for (const p of ps) words[p] = t;
  const au = (w.authorships || []).map(a => a.author.display_name);
  return {id: short(w.id), t: (w.title || '').replace(/<[^>]+>/g, ''), y: w.publication_year, c: w.cited_by_count || 0,
    a: au.length > 2 ? au[0] + ' et al.' : au.join(' & '), v: w.primary_location?.source?.display_name || '',
    u: w.doi || w.primary_location?.landing_page_url || w.id, abs: words.filter(Boolean).join(' '), refs: (w.referenced_works || []).map(short)};
}

// --- idea cards: same rules as src/ideas.py, every sentence is the abstract's own ---
const CUES = {
  problem: /however|challeng|remain|lack|unclear|unknown|limited|little is known|difficult|need(ed)? (to|for)|crucial|critical|essential|important|problem|question|despite|threat|burden|poorly|gap|aim|motivat/gi,
  approach: /\bwe (propose|present|develop|introduce|describe|design|use|study|consider|formulate|build|apply|investigate|model|combine|analy[sz]e|compare|evaluate|extend|derive|construct|employ|examine|explore|address|estimate|simulate|collect|assess|leverage)|this (paper|work|study|article|chapter) |(is|are|was|were) (proposed|developed|introduced|presented|used|constructed)|here,? we|our (approach|method|framework|model)/gi,
  finding: /\bwe (show|find|found|demonstrate|observe|prove|conclude|estimated|report|showed|observed|identified)|results? (show|suggest|indicate|demonstrate|reveal)|our (results|findings|analysis|experiments)|outperform|improv|reduc|increas|suggest|significant|\d+(\.\d+)?%|associated with|accura|led to|lead to/gi};
const PRIOR = {problem: x => 1 - 1.6 * x, approach: x => 1 - 2.2 * Math.abs(x - .4), finding: x => -.6 + 1.5 * x};
export function card(abs) {
  const s = (abs || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(abstract|summary|background)[\s:.]+/i, '')
    .replace(/\b(e\.g|i\.e|et al|vs|cf|Fig|Dr|U\.S|approx|resp|spp?|no)\.\s/gi, m => m.replaceAll('.', '\u2024'))
    .split(/(?<=[.!?])\s+(?=[A-Z0-9("'])/).map(x => x.replaceAll('\u2024', '.').trim()).filter(x => x.split(' ').length > 4);
  if (!s.length) return {};
  if (s.length < 2) return {approach: s[0]};
  const sc = {};
  for (const r in CUES) sc[r] = s.map((t, i) => Math.min(2, (t.match(CUES[r]) || []).length) + PRIOR[r](i / (s.length - 1)));
  let best = [-1e9];
  for (let a = 0; a < s.length; a++) for (let p = 0; p <= a; p++) for (let f = a; f < s.length; f++) {
    if (s.length > 2 && (p == a || a == f)) continue;
    const v = sc.problem[p] + sc.approach[a] + sc.finding[f]; if (v > best[0]) best = [v, p, a, f];
  }
  const [, p, a, f] = best, out = {};
  if (p != a) out.problem = s[p]; out.approach = s[a]; if (f != a) out.finding = s[f];
  return out;
}
const STOP = new Set(`about above across after again against all also although among and any are available because been before being below between both but can cannot could did does doing down due during each either etc few first for from further given had has have having here high him his how however into its itself large less low many may might more moreover most much must near need new non nor not now number off often once one only other our out over own per quite rather same second several she should show shown shows significant significantly since small some such than that the their them then there therefore these they this those three through thus too toward towards two under until upon use used uses using various very via was well were what when where whether which while who why will with within without would yet you your paper study studies results result method methods approach approaches propose proposed present based work provide provides find found including different important recent recently analysis data model models background objective conclusions conclusion introduction license copyright rights reserved article abstract published author authors year years key main novel able make made help understanding understand`.split(' '));
const stem = w => w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 4 && /[^sui]s$/.test(w) ? w.slice(0, -1) : w;
function terms(text) {
  const n = new Map(), surf = {}, add = (k, s) => { n.set(k, (n.get(k) || 0) + 1); surf[k] ??= s; };
  for (const chunk of text.toLowerCase().split(/[.,;:()[\]?!"“”]/)) {
    let prev = null;
    for (const w of chunk.match(/[a-z][a-z0-9-]*[a-z0-9]|\S/g) || []) {
      if (w.length < 3 || STOP.has(w) || !/^[a-z]/.test(w)) { prev = null; continue; }
      const s = stem(w); add(s, w); if (prev) add(prev[0] + ' ' + s, prev[1] + ' ' + w); prev = [s, w];
    }
  }
  return {n, surf};
}
function vectors(docs) {
  const T = docs.map(d => terms(d.t + '. ' + d.t + '. ' + d.abs)), df = new Map(), N = docs.length;
  for (const {n} of T) for (const w of n.keys()) df.set(w, (df.get(w) || 0) + 1);
  return T.map(({n, surf}) => {
    const v = new Map(); let q = 0;
    for (const [w, c] of n) { const x = (1 + Math.log(c)) * (Math.log((N + 1) / (df.get(w) + 1)) + 1); v.set(w, x); q += x * x; }
    q = Math.sqrt(q) || 1; for (const [w, x] of v) v.set(w, x / q);
    return {v, surf, df};
  });
}
const dot = (a, b) => { let s = 0; for (const [w, x] of a.v) s += x * (b.v.get(w) || 0); return s; };
function pick(d, ws, k) {
  const out = [];
  for (const w of ws) { if (out.some(o => o.split(' ').some(x => w.split(' ').includes(x)))) continue; out.push(w); if (out.length == k) break; }
  return out.map(w => d.surf[w]);
}
const concepts = d => pick(d, [...d.v.keys()].sort((a, b) => rank(d, b) - rank(d, a)), 5);
const rank = (d, w) => d.v.get(w) * (w.includes(' ') ? 1.5 : 1) * (d.df.get(w) < 2 ? .5 : 1);
const shared = (a, b) => pick(a, [...a.v.keys()].filter(w => b.v.has(w)).sort((x, y) => a.v.get(y) * b.v.get(y) - a.v.get(x) * b.v.get(x)), 4);

// a single paper, for links to one that is not in the stored map
export async function lookup(id) { const {abs, refs, id: _, ...p} = slim(await api(`${API}/${id}?select=${SELECT}`)); return {...p, i: card(abs), k: [], card: 1}; }
// Both return {papers: {id: paper}, links: [[id, score, sim, prec, citedBy, sharedTerms, chosen]]}
export async function traceBack(id, aliases) {
  const me = slim(await api(`${API}/${id}?select=${SELECT}`)), ids = me.refs.slice(0, MAX_REFS), parts = [];
  for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
  const got = (await Promise.all(parts.map(p => api(`${API}?filter=openalex:${p.join('|')}&select=${SELECT}&per-page=100`)))).flatMap(r => r.results.map(slim));
  return choose(me, got.filter(r => r.y && r.y <= (me.y || 9999)), aliases, W_BACK);
}
// citing papers: the 100 most cited of them, in one request
export async function traceForward(id, aliases) {
  const [me, got] = await Promise.all([api(`${API}/${id}?select=${SELECT}`), api(`${API}?filter=cites:${id}&sort=cited_by_count:desc&select=${SELECT}&per-page=100`)]);
  const m = slim(me); return choose(m, got.results.map(slim).filter(r => r.y && r.y >= (m.y || 0)), aliases, W_FORWARD);
}
function choose(me, got, aliases, [wSim, wPrec]) {
  const R = got.filter(r => r.t && norm(r.t) != norm(me.t) && !/^(publisher |author )?(correction|corrigendum|erratum|retraction|retracted)\b/i.test(r.t));
  const [V, ...vs] = vectors([me, ...R]), known = new Set(R.map(r => r.id)), by = {};
  for (const r of R) for (const x of new Set(r.refs)) if (known.has(x) && x != r.id) by[x] = (by[x] || 0) + 1;
  const lex = vs.map(v => dot(V, v)), top = Math.max(...lex, 0) || 1, most = Math.max(3, ...Object.values(by));
  const S = R.map((r, i) => {
    const sim = .9 * lex[i] / top * (r.abs ? 1 : .85), prec = Math.log1p(by[r.id] || 0) / Math.log1p(most);
    return {r, v: vs[i], sim, prec, score: wSim * sim + wPrec * prec};
  });
  const chosen = [];
  while (chosen.length < Math.min(KEEP, S.length)) {
    let b, bv = -9;
    for (const s of S) if (!chosen.includes(s)) { const x = s.score - DIVERSITY * Math.max(0, ...chosen.map(c => dot(c.v, s.v))); if (x > bv) { bv = x; b = s; } }
    chosen.push(b);
  }
  chosen.sort((a, b) => b.score - a.score);
  const rest = S.filter(s => !chosen.includes(s)).sort((a, b) => b.score - a.score), papers = {}, r2 = x => Math.round(x * 100) / 100, links = [], used = new Set();
  [...chosen, ...rest].forEach((s, i) => {
    const {abs, refs, id, ...p} = s.r, k = aliases[norm(p.t)] || id;
    if (used.has(k)) return; used.add(k);
    if (i < 16) papers[k] = {...p, i: card(abs), k: concepts(s.v), card: 1};
    links.push([k, r2(s.score), r2(s.sim), r2(s.prec), by[id] || 0, i < 16 ? shared(V, s.v) : [], i < chosen.length ? 1 : 0]);
  });
  return {papers, links};
}
