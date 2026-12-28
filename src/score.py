"""Shared by build.py (ancestors) and forward.py (citing papers): load the seeds, score candidates, choose the closest, save a graph."""
import json, math, os, re
from collections import Counter
import ideas, openalex
from embed import embed
DIVERSITY = .3                # penalty for picking near-duplicates
SHORTLIST = 15                # candidates per paper that get embedded, after a cheap first pass
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
norm = lambda t: re.sub(r"\W+", "", (t or "").lower())
tokens = lambda t: set(re.findall(r"\w+", t.lower()))
who = lambda a: "" if not a else a[0] if len(a) == 1 else " & ".join(a) if len(a) == 2 else a[0] + " et al."

NOTICE = re.compile(r"(publisher |author )?(correction|corrigendum|erratum|retraction|retracted)\b", re.I)   # notices, not papers

def by_title(s):
    q = openalex.urllib.parse.quote(re.sub(r"[^\w\s-]", " ", s["title"]))
    ws = [openalex.slim(w) for w in openalex.fetch(f"https://api.openalex.org/works?filter=title.search:{q}&select={openalex.SELECT}&per-page=10")["results"]]
    a = tokens(s["title"]); ws = [w for w in ws if len(a & tokens(w["title"])) / len(a | tokens(w["title"])) > .85]
    return max(ws, key=lambda w: len(w["refs"]), default=None)
def load_seeds():
    """returns (papers by id, seed ids in list order, titles of seeds without references)"""
    S = json.load(open(f"{ROOT}/data/seeds.json"))
    got = openalex.get([s["doi"] for s in S if s["doi"]])
    P, seeds, report = {}, [], []
    for n, s in enumerate(S):
        p = got.get((s["doi"] or "").lower())
        if not p or len(p["refs"]) < 5:
            q = by_title(s)                   # e.g. the preprint of a chapter whose own record has no references
            if q and (not p or len(q["refs"]) > len(p["refs"])): p = {**(p or q), "refs": q["refs"]}
        if not p: p = dict(id=f"S{n}", doi="", title=s["title"], year=s["year"], authors=[], venue="", cites=0, abstract="", refs=[], url="")
        if not p["refs"]: report.append(s["title"])
        p = {**p, "title": s["title"], "abstract": s["abstract"] or p["abstract"], "mine": 1}
        P[p["id"]] = p
        if p["id"] not in seeds: seeds.append(p["id"])
    return P, seeds, report

class Graph:
    """w_sim, w_prec: weight of similarity and of precedence. k: papers kept per paper."""
    def __init__(self, P, seeds, w_sim, w_prec, k):
        self.P, self.seeds, self.w, self.k = P, seeds, (w_sim, w_prec), k
        self.titles = {norm(P[s]["title"]): s for s in seeds}
        self.chosen, self.full, self.V = {}, {}, {}
    def _rate(self, c, r, s):
        V = self.V; sem = min(1, max(0, (float(V[c] @ V[r]) - .5) / .4))     # bge cosines of related papers sit in .5-.9
        s["sim"] = .7 * sem + .3 * s["lex"]
        if not self.P[r]["abstract"]: s["sim"] *= .85                        # judged on the title alone
        s["score"] = self.w[0] * s["sim"] + self.w[1] * s["prec"]
    def generation(self, candidates, in_order):
        """candidates: paper -> ids. in_order(year of candidate, year of paper). returns the papers chosen for the next generation"""
        P, V = self.P, self.V; todo = list(candidates); short = {}
        text = lambda i: P[i]["title"] + ". " + (P[i]["abstract"] or "")
        C = self.C = ideas.Corpus({i: P[i]["title"] + ". " + text(i) for i in P})
        for c in todo:
            cand = {}
            for r in dict.fromkeys(candidates[c]):
                r = self.titles.get(norm(P[r]["title"]), r) if r in P else r  # a preprint of a seed is the seed
                if r in P and r != c and not NOTICE.match(P[r]["title"]) and P[r]["year"] and in_order(P[r]["year"], P[c]["year"]) and norm(P[r]["title"]) != norm(P[c]["title"]): cand[r] = {}
            inrefs = Counter(x for r in cand for x in set(P[r]["refs"]) if x in cand and x != r)
            tm = max((C.sim(c, r) for r in cand), default=0) or 1; top = max(inrefs.values(), default=0)
            for r, s in cand.items():
                s["lex"] = C.sim(c, r) / tm; s["by"] = inrefs[r]
                s["prec"] = math.log1p(inrefs[r]) / math.log1p(max(top, 3))
            self.full[c] = cand
            short[c] = dict(sorted(cand.items(), key=lambda x: -(self.w[0] * x[1]["lex"] + self.w[1] * x[1]["prec"]))[:SHORTLIST])
        V |= embed({i: text(i) for i in dict.fromkeys(todo + [r for v in short.values() for r in v])})
        for c in todo:
            cand, pick = dict(short[c]), []
            for r, s in cand.items(): self._rate(c, r, s)
            while cand and len(pick) < self.k:
                r = max(cand, key=lambda r: cand[r]["score"] - DIVERSITY * max((max(0, float(V[r] @ V[q]) - .7) / .3 for q in pick), default=0))
                pick.append(r); del cand[r]
            self.chosen[c] = sorted(pick, key=lambda r: -self.full[c][r]["score"])
        return [r for r in dict.fromkeys(r for c in todo for r in self.chosen[c]) if r not in self.chosen]
    def _links(self, c, kept):
        """the chosen papers first, then every other candidate that is also in the map, so shared papers keep all their links"""
        top, F = self.chosen[c], self.full[c]; rest = [r for r in F if r in kept and r not in top]
        for r in rest: self._rate(c, r, F[r])
        rest.sort(key=lambda r: -F[r]["score"])
        return [[r, *(round(F[r][x], 2) for x in ("score", "sim", "prec")), F[r]["by"], self.C.shared(c, r) if r in top else [], int(r in top)] for r in top + rest]
    def save(self, name, generations):
        P, C = self.P, self.C; keep = list(dict.fromkeys(self.seeds + [r for v in self.chosen.values() for r in v])); kept = set(keep)
        papers = {i: dict(t=x["title"], a=who(x["authors"]), y=x["year"], v=x["venue"], c=x["cites"], u="https://doi.org/" + x["doi"] if x["doi"] else x["url"],
                          i=ideas.card(x["abstract"]), k=C.concepts(i)) for i in keep for x in [P[i]]}
        p = os.path.join(openalex.CACHE, name + ".json")
        with open(p + ".tmp", "w") as f: json.dump(dict(papers=papers, links={c: self._links(c, kept) for c in self.chosen}, seeds=self.seeds, generations=generations), f, ensure_ascii=False)
        os.replace(p + ".tmp", p); return len(papers)
