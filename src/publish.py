""".cache/back.json and .cache/forward.json (if there) -> the files the page loads, in site/data/
  seeds.json      the starting list
  back.json       every ancestor: title, author, year, citations, and the scored links
  forward.json    the same for citing papers
  cards/N.json    idea cards, split 64 ways and loaded when a paper is opened"""
import json, os, shutil
from openalex import CACHE
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site", "data"); BUCKETS = 64
def load(n):
    p = os.path.join(CACHE, n + ".json"); return json.load(open(p)) if os.path.exists(p) else None
def dump(x, n):
    with open(os.path.join(OUT, n), "w") as f: json.dump(x, f, ensure_ascii=False, separators=(",", ":"))
def publish():
    graphs = {n: g for n in ("back", "forward") if (g := load(n))}; cards = [{} for _ in range(BUCKETS)]
    shutil.rmtree(OUT, ignore_errors=True); os.makedirs(os.path.join(OUT, "cards"))
    for n, g in graphs.items():
        dump(dict(generations=g.get("generations", 4), papers={i: [p["t"], p["a"], p["y"], p["c"]] for i, p in g["papers"].items()}, links=g["links"]), n + ".json")
        for i, p in g["papers"].items():
            c = {k: p[k] for k in "vuki" if p[k]}; b = cards[int(i[1:]) % BUCKETS]
            if len(json.dumps(c)) > len(json.dumps(b.get(i, {}))): b[i] = c
    for n, c in enumerate(cards): dump(c, f"cards/{n}.json")
    B = graphs["back"]; F = graphs.get("forward", {}).get("links", {})
    dump([dict(id=s, t=B["papers"][s]["t"], y=B["papers"][s]["y"], k=B["papers"][s]["k"], b=int(bool(B["links"].get(s))), f=int(bool(F.get(s)))) for s in B["seeds"]], "seeds.json")
if __name__ == "__main__": publish()
