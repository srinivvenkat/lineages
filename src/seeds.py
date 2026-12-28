"""Make data/seeds.json from the abstracts.json that drives srinivvenkat.github.io/publications.html.
usage: seeds.py abstracts.json"""
import json, os, re, sys
def doi(u):
    u = u or ""
    if m := re.search(r"(10\.\d{4,}/[^?#\s]+)", u): return re.sub(r"(/10\.64898.*|/10\.1101.*)?v\d+$", r"\1", m[1])
    if m := re.search(r"arxiv\.org/abs/([\w.\-/]+?)(v\d+)?$", u): return "10.48550/arXiv." + m[1]
E = json.load(open(sys.argv[1]))["entries"]
out = [dict(title=e["title"], year=int(e["year"]), doi=doi(e["url"]), abstract=e["abstract"]) for e in E.values()]
json.dump(out, open(os.path.join(os.path.dirname(__file__), "..", "data", "seeds.json"), "w"), indent=1, ensure_ascii=False)
print(len(out), "seeds,", sum(not s["doi"] for s in out), "without an identifier")
