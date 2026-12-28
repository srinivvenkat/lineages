"""Turn an abstract into a small idea card.

Every sentence on a card is the abstract's own sentence (nothing is generated):
  problem  - what gap or question the paper addresses
  approach - what it proposes or does
  finding  - what it reports
plus `concepts`, the terms that set this abstract apart from the rest of the corpus.
"""
import math, re
from collections import Counter

STOP = set("""a about above across after again against all also although am among an and any are as at available be
because been before being below between both but by can cannot could did do does doing down due during each either et
al etc few first for from further furthermore given had has have having he her here high him his how however i if in
into is it its itself large less low many may me might more moreover most much must near need new no non nor not now
number of off often on once one only or other our out over own per quite rather same second see several she should show
shown shows significant significantly since small so some such than that the their them then there therefore these they
this those three through thus to too toward towards two under until up upon us use used uses using various very via was
we well were what when where whether which while who why will with within without would yet you your paper study studies
results result method methods approach approaches propose proposed present based work provide provides find found
including different important recent recently analysis data model models background objective conclusions conclusion
introduction license copyright rights reserved article abstract published elsevier springer author authors year years
key main novel able make made help understanding understand can't it's i.e e.g ie eg""".split())
ABBR = re.compile(r"\b(e\.g|i\.e|et al|vs|cf|Fig|Dr|U\.S|approx|resp|sp|spp|no)\.\s", re.I)

def clean(t):
    t = re.sub(r"<[^>]+>", " ", t or "")
    t = re.sub(r"\*\*(.+?)\*\*:?", r" ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return re.sub(r"^(abstract|summary|background)[\s:.]+", "", t, flags=re.I)

def sentences(t):
    t = ABBR.sub(lambda m: m.group(0).replace(".", "\u2024"), clean(t))
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9(\"'])", t)
    return [p.replace("\u2024", ".").strip() for p in parts if len(p.split()) >= 5]

CUES = {
 "problem": r"however|challeng|remain|lack|unclear|unknown|limited|little is known|difficult|need(ed)? (to|for)|"
            r"crucial|critical|essential|important|problem|question|despite|threat|burden|poorly|gap|aim|motivat",
 "approach": r"\bwe (propose|present|develop|introduce|describe|design|use|study|consider|formulate|build|apply|"
             r"investigate|model|combine|analy[sz]e|compare|evaluate|extend|derive|construct|employ|examine|explore|"
             r"address|estimate|simulate|collect|assess|leverage)|this (paper|work|study|article|chapter) |"
             r"(is|are|was|were) (proposed|developed|introduced|presented|used|constructed)|here,? we|our (approach|method|framework|model)",
 "finding": r"\bwe (show|find|found|demonstrate|observe|prove|conclude|estimated|report|showed|observed|identified)|"
            r"results? (show|suggest|indicate|demonstrate|reveal)|our (results|findings|analysis|experiments)|"
            r"outperform|improv|reduc|increas|suggest|significant|\d+(\.\d+)?%|associated with|accura|led to|lead to",
}
CUES = {k: re.compile(v, re.I) for k, v in CUES.items()}

def card(abstract):
    s = sentences(abstract)
    if not s: return {}
    if len(s) == 1: return {"approach": s[0]}
    n = len(s) - 1
    prior = {"problem": lambda x: 1 - 1.6 * x, "approach": lambda x: 1 - 2.2 * abs(x - .4),
             "finding": lambda x: -.6 + 1.5 * x}
    sc = {r: [min(2, len(CUES[r].findall(t))) + prior[r](i / n) for i, t in enumerate(s)] for r in CUES}
    # best assignment that keeps problem <= approach <= finding in reading order
    best = max(((sc["problem"][p] + sc["approach"][a] + sc["finding"][f], p, a, f)
                for a in range(len(s)) for p in range(a + 1) for f in range(a, len(s))
                if len(s) < 3 or (p != a and a != f)), default=None)
    _, p, a, f = best
    out = {"problem": s[p], "approach": s[a], "finding": s[f]}
    if p == a: out.pop("problem")
    if a == f: out.pop("finding")
    return out

def stem(w):
    if len(w) > 4 and w.endswith("ies"): return w[:-3] + "y"
    if len(w) > 4 and w.endswith("s") and not w.endswith(("ss", "us", "is")): return w[:-1]
    return w

def terms(text):
    """unigrams + bigrams; bigrams never span punctuation or a stop word"""
    out = Counter(); surface = {}
    for chunk in re.split(r"[.,;:()\[\]?!\"\u201c\u201d]", clean(text).lower()):
        prev = None
        for w in re.findall(r"[a-z][a-z0-9\-]*[a-z0-9]|\S", chunk):
            if len(w) < 3 or w in STOP or not w[0].isalpha(): prev = None; continue
            st = stem(w); out[st] += 1; surface.setdefault(st, w)
            if prev: b = prev[0] + " " + st; out[b] += 1; surface.setdefault(b, prev[1] + " " + w)
            prev = (st, w)
    return out, surface

class Corpus:
    def __init__(self, docs):            # docs: id -> text
        self.t, self.s, df = {}, {}, Counter()
        for k, x in docs.items():
            self.t[k], self.s[k] = terms(x); df.update(self.t[k].keys())
        N = len(docs); self.idf = {w: math.log((N + 1) / (c + 1)) + 1 for w, c in df.items()}; self.df = df
        self.v = {}
        for k, t in self.t.items():
            v = {w: (1 + math.log(c)) * self.idf[w] for w, c in t.items()}
            n = math.sqrt(sum(x * x for x in v.values())) or 1
            self.v[k] = {w: x / n for w, x in v.items()}
    def sim(self, a, b):
        a, b = self.v.get(a, {}), self.v.get(b, {})
        if len(a) > len(b): a, b = b, a
        return sum(x * b.get(w, 0) for w, x in a.items())
    def shared(self, a, b, k=4):
        A, B = self.v.get(a, {}), self.v.get(b, {})
        return self._pick(a, sorted((w for w in A if w in B), key=lambda w: -A[w] * B[w]), k)
    def concepts(self, a, k=5):
        v = self.v.get(a, {}); 
        rank = sorted(v, key=lambda w: -v[w] * (1.5 if " " in w else 1) * (.5 if self.df[w] < 2 else 1))
        return self._pick(a, rank, k)
    def _pick(self, a, ws, k):
        out = []
        for w in ws:
            if any(set(w.split()) & set(o.split()) for o in out): continue
            out.append(w)
            if len(out) == k: break
        return [self.s[a].get(w, w) for w in out]
