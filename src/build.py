"""Ancestors: data/seeds.json -> references -> scored ancestors, recursively -> site/data/
usage: build.py [generations=4] [ancestors_per_paper=5]"""
import json, sys
import openalex
from publish import publish
from score import ROOT, Graph, load_seeds
LEVELS = int((sys.argv[1:] or [4])[0]); K = int((sys.argv[2:] or [5])[0])
P, seeds, report = load_seeds()
G = Graph(P, seeds, .65, .35, K); todo = seeds
for level in range(1, LEVELS + 1):
    print(f"generation {level}: tracing {len(todo)} papers", flush=True)
    for r, x in openalex.get([r for p in todo for r in P[p]["refs"]]).items():
        if x and x["title"] and r not in P: P[r] = x
    todo = G.generation({p: P[p]["refs"] for p in todo}, lambda ref, me: ref <= (me or 9999))
n = G.save("back", LEVELS); publish()
json.dump(report, open(f"{ROOT}/data/seeds-without-references.json", "w"), indent=1, ensure_ascii=False)
print(len(seeds), "seeds,", n, "papers in the map,", len(G.chosen), "traced;", len(report), "seeds without references")
