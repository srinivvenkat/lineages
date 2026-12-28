"""Citing papers: who cites the seeds, who cites them, and so on -> site/data/forward.json
One generation is fetched, scored, saved and published before the next one starts. If the query budget or OpenAlex's
daily limit runs out, the finished generations stay, and running it again continues from the cache.
usage: forward.py [generations=4] [per_paper=5] [max_queries=600]"""
import json, sys
import openalex
from publish import publish
from score import Graph, load_seeds
LEVELS, K, BUDGET = (int(a) for a in (sys.argv[1:] + ["4", "5", "600"][len(sys.argv) - 1:])[:3])
TOP = 100                     # a paper with more citations than this contributes its 100 most cited citing papers
db = openalex.db; db.execute("create table if not exists c(id text primary key, j text)")

def plan(ids, cites):
    """one query for each heavily cited paper; the others share queries, up to 100 citing papers in each"""
    jobs, cur, n = [], [], 0
    for i in sorted((i for i in ids if cites[i]), key=lambda i: -cites[i]):
        if cites[i] >= TOP: jobs.append([i]); continue
        if cur and (n + cites[i] > TOP or len(cur) == 50): jobs.append(cur); cur, n = [], 0
        cur.append(i); n += cites[i]
    return jobs + ([cur] if cur else [])
def citing(ids):
    r = openalex.fetch(f"https://api.openalex.org/works?filter=cites:{'|'.join(ids)}&sort=cited_by_count:desc&select={openalex.SELECT}&per-page=100")
    ws = [openalex.slim(w) for w in r["results"]]; own = set(ids)
    return ws, {i: [w["id"] for w in ws if i in w["refs"]] for i in own}

P, seeds, _ = load_seeds()
G = Graph(P, seeds, .8, .2, K); todo = seeds; used = 0
for level in range(1, LEVELS + 1):
    have = {i: json.loads(j) for i, j in db.execute("select id,j from c")}
    jobs = plan([p for p in todo if p[0] == "W" and p not in have], {p: P[p]["cites"] for p in todo})
    print(f"generation {level}: {len(todo)} papers, {len(jobs)} queries needed, {used} used so far", flush=True)
    if used + len(jobs) > BUDGET: print(f"stopping: that would pass the budget of {BUDGET}. Generations 1 to {level - 1} are saved."); break
    try:
        with openalex.ThreadPoolExecutor(6) as ex:
            for ws, lists in ex.map(citing, jobs):
                db.executemany("insert or ignore into w values(?,?)", [(w["id"], json.dumps(w)) for w in ws])
                db.executemany("insert or replace into c values(?,?)", [(i, json.dumps(v)) for i, v in lists.items()]); db.commit()
                have |= lists
    except RuntimeError as e: print(f"stopping: {e}. Generations 1 to {level - 1} are saved."); break
    used += len(jobs)
    for r, x in openalex.get([r for p in todo for r in have.get(p, [])]).items():
        if x and x["title"] and r not in P: P[r] = x
    todo = G.generation({p: have.get(p, []) for p in todo}, lambda later, me: later >= (me or 0))
    n = G.save("forward", level); publish()
    print(f"  saved: {n} papers, {len(todo)} to trace next", flush=True)
