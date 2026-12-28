"""Cached sentence embeddings, computed locally with bge-small-en-v1.5 (int8 ONNX, CPU)."""
import os, urllib.request
import numpy as np
from openalex import CACHE, db
db.execute("create table if not exists e(id text primary key, v blob)")
BASE = "https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/main/"
_m = None
def _model():
    global _m
    if _m: return _m
    import onnxruntime as ort
    from tokenizers import Tokenizer
    paths = []
    for f in ("onnx/model_quantized.onnx", "tokenizer.json"):
        p = os.path.join(CACHE, os.path.basename(f)); paths.append(p)
        if not os.path.exists(p): urllib.request.urlretrieve(BASE + f, p + ".tmp"); os.replace(p + ".tmp", p)
    t = Tokenizer.from_file(paths[1]); t.enable_truncation(192); t.enable_padding()
    _m = (ort.InferenceSession(paths[0], providers=["CPUExecutionProvider"]), t); return _m
def embed(docs):
    """docs: id -> text. returns id -> unit vector"""
    ids = list(docs); out = {}
    for i in range(0, len(ids), 500):
        part = ids[i:i + 500]
        for k, v in db.execute(f"select id,v from e where id in ({','.join('?' * len(part))})", part): out[k] = np.frombuffer(v, "f4")
    need = sorted((k for k in ids if k not in out), key=lambda k: len(docs[k]))
    for i in range(0, len(need), 32):
        s, t = _model(); part = need[i:i + 32]; enc = t.encode_batch([docs[k] for k in part])
        x = {"input_ids": [e.ids for e in enc], "attention_mask": [e.attention_mask for e in enc], "token_type_ids": [e.type_ids for e in enc]}
        v = s.run(None, {k: np.array(a, "i8") for k, a in x.items()})[0][:, 0].astype("f4")
        v /= np.linalg.norm(v, axis=1, keepdims=True)
        for k, r in zip(part, v): out[k] = r
        db.executemany("insert or replace into e values(?,?)", [(k, r.tobytes()) for k, r in zip(part, v)]); db.commit()
        if i // 32 % 50 == 49: print(f"  embedded {i + 32}/{len(need)}", flush=True)
    return out
