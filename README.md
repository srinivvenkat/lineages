# Lineages

Pick a paper and walk back through the earlier work it most descends from.

## How it works

1. **Idea card.** Each abstract becomes a problem, an approach, a finding and a few distinctive terms (`src/ideas.py`). The sentences are the abstract's own; nothing is generated.
2. **Scoring references.** Every reference gets `0.65 × similarity + 0.35 × precedence` (`src/build.py`).
   - *Similarity*: closeness of title and abstract, 70% sentence embedding (bge-small-en-v1.5, run locally) and 30% shared terms.
   - *Precedence*: how many of the paper's other references also cite this one.
   - Near-duplicates of an ancestor already chosen are penalised.
3. **Recursion.** The top four references are traced the same way, three generations back from every seed.
4. **View.** Each generation shows the papers closest to the source along the citation paths. A paper sits at its shortest distance from the source and keeps every link from the generation before it.

## Pre-computed and live

`site/data.json` holds everything within three generations of the seeds, so that part makes no requests. Beyond it, `site/live.js` asks [OpenAlex](https://openalex.org) from the visitor's browser and scores the references there, usually one or two requests a paper. Live similarity uses shared terms only, without the embedding. Results are kept in the visitor's browser.

## Rebuild

```
pip install -r requirements.txt
python3 src/seeds.py path/to/srinivvenkat.github.io/abstracts.json
python3 src/build.py          # optional: generations, ancestors per paper
python3 -m http.server -d site
```

`data/seeds-without-references.json` lists the seeds for which OpenAlex has no reference list.

Pushing to `main` publishes `site/` to GitHub Pages.
