"""Cached OpenAlex client. No key needed; sends only public paper identifiers."""
import json, os, re, sqlite3, time, urllib.parse, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
CACHE = os.environ.get("LINEAGES_CACHE", os.path.join(os.path.dirname(__file__), "..", ".cache"))
os.makedirs(CACHE, exist_ok=True)
db = sqlite3.connect(os.path.join(CACHE, "works.db"))
db.execute("create table if not exists w(id text primary key, j text)")
SELECT = "id,doi,title,publication_year,type,authorships,primary_location,cited_by_count,abstract_inverted_index,referenced_works"

def fetch(url):
    for i in range(7):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "lineages/0.1"}), timeout=60))
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500: raise RuntimeError(f"{e.code} {e.read()[:300]} {url[:200]}")
        except OSError: pass
        time.sleep(2 ** i)
    raise RuntimeError("OpenAlex kept failing")

def slim(w):
    words = sorted((p, t) for t, ps in (w.get("abstract_inverted_index") or {}).items() for p in ps)
    loc = w.get("primary_location") or {}
    return dict(id=w["id"].rsplit("/", 1)[1], doi=(w.get("doi") or "").replace("https://doi.org/", "").lower(), title=re.sub(r"<[^>]+>", "", w.get("title") or ""),
        year=w.get("publication_year"), type=w.get("type"), authors=[a["author"]["display_name"] for a in (w.get("authorships") or [])[:3]],
        venue=(loc.get("source") or {}).get("display_name") or "", cites=w.get("cited_by_count") or 0, abstract=" ".join(t for _, t in words),
        refs=[r.rsplit("/", 1)[1] for r in w.get("referenced_works") or []], url=loc.get("landing_page_url") or w["id"])

def _batch(field, vals):
    q = urllib.parse.quote("|".join(vals), safe="|/:.")
    return [slim(w) for w in fetch(f"https://api.openalex.org/works?filter={field}:{q}&select={SELECT}&per-page=100")["results"]]

def get(keys):
    """keys: OpenAlex ids ('W123') or DOIs. returns {key: work or None}"""
    keys = [k if re.fullmatch(r"W\d+", k) else k.lower() for k in dict.fromkeys(keys)]
    out = {}
    for i in range(0, len(keys), 500):
        part = keys[i:i + 500]
        out.update(db.execute(f"select id,j from w where id in ({','.join('?' * len(part))})", part).fetchall())
    need = [k for k in keys if k not in out]
    wid = [k for k in need if k[0] == "W"]; doi = [k for k in need if k[0] != "W"]
    jobs = [("openalex", wid[i:i + 100]) for i in range(0, len(wid), 100)] + [("doi", doi[i:i + 40]) for i in range(0, len(doi), 40)]
    with ThreadPoolExecutor(6) as ex:
        for n, ((f, vals), ws) in enumerate(zip(jobs, ex.map(lambda j: _batch(*j), jobs))):
            found = {(w["id"] if f == "openalex" else w["doi"]): json.dumps(w) for w in ws}
            for v in vals: out[v] = found.get(v, "null")
            db.executemany("insert or replace into w values(?,?)", [(v, out[v]) for v in vals]); db.commit()
            if n % 20 == 19: print(f"  {n + 1}/{len(jobs)} requests", flush=True)
    return {k: json.loads(v) for k, v in out.items()}
