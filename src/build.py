"""data/seeds.json -> references -> scored ancestors, recursively -> site/data.json
usage: build.py [levels=3] [ancestors_per_paper=4]"""
import json, math, os, re, sys
from collections import Counter
import ideas, openalex
from embed import embed
W_SIM, W_PREC = .65, .35      # similarity of ideas vs. precedence
DIVERSITY = .3                # penalty for picking near-duplicate ancestors
SHORTLIST = 15                # references per paper that get embedded, after a cheap first pass
LEVELS = int((sys.argv[1:] or [3])[0]); K = int((sys.argv[2:] or [4])[0])
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
norm = lambda t: re.sub(r"\W+", "", (t or "").lower())
tokens = lambda t: set(re.findall(r"\w+", t.lower()))

S = json.load(open(f"{ROOT}/data/seeds.json"))
got = openalex.get([s["doi"] for s in S if s["doi"]])
def by_title(s):
    q = openalex.urllib.parse.quote(re.sub(r"[^\w\s-]", " ", s["title"]))
    ws = [openalex.slim(w) for w in openalex.fetch(f"https://api.openalex.org/works?filter=title.search:{q}&select={openalex.SELECT}&per-page=10")["results"]]
    a = tokens(s["title"]); ws = [w for w in ws if len(a & tokens(w["title"])) / len(a | tokens(w["title"])) > .85]
    return max(ws, key=lambda w: len(w["refs"]), default=None)
P, seeds, report = {}, [], []
for n, s in enumerate(S):
    p = got.get((s["doi"] or "").lower())
    if not p or len(p["refs"]) < 5:
        q = by_title(s)                       # e.g. the preprint of a chapter whose own record has no references
        if q and (not p or len(q["refs"]) > len(p["refs"])): p = {**(p or q), "refs": q["refs"]}
    if not p: p = dict(id=f"S{n}", doi="", title=s["title"], year=s["year"], authors=[], venue="", cites=0, abstract="", refs=[], url="")
    if not p["refs"]: report.append(s["title"])
    p = {**p, "title": s["title"], "abstract": s["abstract"] or p["abstract"], "mine": 1}
    P[p["id"]] = p
    if p["id"] not in seeds: seeds.append(p["id"])
titles = {norm(P[s]["title"]): s for s in seeds}

def rate(c, r, s):
    sem = min(1, max(0, (float(V[c] @ V[r]) - .5) / .4))             # bge cosines of related papers sit in .5-.9
    s["sim"] = .7 * sem + .3 * s["lex"]
    if not P[r]["abstract"]: s["sim"] *= .85                          # judged on the title alone
    s["score"] = W_SIM * s["sim"] + W_PREC * s["prec"]

frontier, anc, full, V = seeds, {}, {}, {}
for level in range(LEVELS):
    todo = [p for p in frontier if p not in anc]
    print(f"level {level}: tracing {len(todo)} papers", flush=True)
    for r, x in openalex.get([r for p in todo for r in P[p]["refs"]]).items():
        if x and x["title"] and r not in P: P[r] = x
    text = lambda i: P[i]["title"] + ". " + (P[i]["abstract"] or "")
    C = ideas.Corpus({i: P[i]["title"] + ". " + text(i) for i in P})
    short = {}
    for c in todo:
        cand = {}
        for r in dict.fromkeys(P[c]["refs"]):
            r = titles.get(norm(P[r]["title"]), r) if r in P else r       # a preprint of a seed is the seed
            if r in P and r != c and P[r]["year"] and P[r]["year"] <= (P[c]["year"] or 9999) and norm(P[r]["title"]) != norm(P[c]["title"]): cand[r] = {}
        inrefs = Counter(x for r in cand for x in set(P[r]["refs"]) if x in cand and x != r)
        tm = max((C.sim(c, r) for r in cand), default=0) or 1; top = max(inrefs.values(), default=0)
        for r, s in cand.items():
            s["lex"] = C.sim(c, r) / tm; s["by"] = inrefs[r]
            s["prec"] = math.log1p(inrefs[r]) / math.log1p(max(top, 3))
        full[c] = cand
        short[c] = dict(sorted(cand.items(), key=lambda x: -(W_SIM * x[1]["lex"] + W_PREC * x[1]["prec"]))[:SHORTLIST])
    V |= embed({i: text(i) for i in dict.fromkeys(todo + [r for v in short.values() for r in v])})
    nxt = []
    for c in todo:
        cand = dict(short[c])
        for r, s in cand.items(): rate(c, r, s)
        pick = []
        while cand and len(pick) < K:
            r = max(cand, key=lambda r: cand[r]["score"] - DIVERSITY * max((max(0, float(V[r] @ V[q]) - .7) / .3 for q, _ in pick), default=0))
            pick.append((r, cand[r])); del cand[r]
        pick.sort(key=lambda x: -x[1]["score"])
        anc[c] = [r for r, _ in pick]
        nxt += [r for r, _ in pick]
    frontier = list(dict.fromkeys(nxt))

who = lambda a: "" if not a else a[0] if len(a) == 1 else " & ".join(a) if len(a) == 2 else a[0] + " et al."
keep = list(dict.fromkeys(seeds + [r for v in anc.values() for r in v]))
kept = set(keep)
def links(c):
    """the chosen ancestors first, then every other reference that is also in the map, so shared ancestors keep all their links"""
    rest = [r for r in full[c] if r in kept and r not in anc[c]]
    for r in rest: rate(c, r, full[c][r])
    rest.sort(key=lambda r: -full[c][r]["score"])
    return [[r, *(round(full[c][r][x], 2) for x in ("score", "sim", "prec")), full[c][r]["by"], C.shared(c, r) if r in anc[c] else [], int(r in anc[c])] for r in anc[c] + rest]
papers = {i: dict(t=x["title"], a=who(x["authors"]), y=x["year"], v=x["venue"], c=x["cites"], u="https://doi.org/" + x["doi"] if x["doi"] else x["url"],
                  i=ideas.card(x["abstract"]), k=C.concepts(i), m=x.get("mine", 0)) for i in keep for x in [P[i]]}
json.dump(dict(papers=papers, anc={c: links(c) for c in anc}, seeds=seeds), open(f"{ROOT}/site/data.json", "w"), ensure_ascii=False, separators=(",", ":"))
json.dump(report, open(f"{ROOT}/data/seeds-without-references.json", "w"), indent=1, ensure_ascii=False)
print(len(seeds), "seeds,", len(papers), "papers in the map,", len(anc), "traced;", len(report), "seeds without references")
