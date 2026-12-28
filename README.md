# Lineages

Pick a paper and walk back through the earlier work it most descends from.

## How it works

1. **Idea card.** Each abstract becomes a problem, an approach, a finding and a few distinctive terms (`src/ideas.py`). The sentences are the abstract's own; nothing is generated.
2. **Ancestors** (`src/build.py`). Every reference gets `0.65 × similarity + 0.35 × precedence`.
   - *Similarity*: closeness of title and abstract, 70% sentence embedding (bge-small-en-v1.5, run locally) and 30% shared terms.
   - *Precedence*: how many of the paper's other references also cite this one.
3. **Citing papers** (`src/forward.py`). The same idea going forward, weighted toward similarity: `0.8 × similarity + 0.2 × built on`, where *built on* is how many other citing papers cite this one too. A paper with more than 100 citations is represented by its 100 most cited citing papers.
4. **Recursion.** The top five are traced the same way, up to four generations from every seed. Near-duplicates of a paper already chosen are penalised, and corrections and retraction notices are skipped.
5. **Forest** (`site/forest.js`). The seeds sit in a middle band by year, joined by the citations among themselves. Ancestors branch up and citing papers branch down. A paper shared by several trees appears once, at its shortest distance from the band. Selecting a paper writes the strongest shared term on each link.
6. **Single lineage** (`site/app.js`). One paper at a time, a column per generation, showing the papers closest to it along the citation paths. A paper sits at its shortest distance from the source and keeps every link from the generation before it.

Each paper is labelled by why it was chosen: **close topic** (similarity is the stronger score), **key reference** going back or **key follow-up** going forward (precedence or built on is stronger), or both when each is at least 0.6. `site/help.html` explains this to readers with a worked example in each direction.

The scoring both directions share is in `src/score.py`.

## Pre-computed and live

`site/data/` holds everything within four generations of the seeds, so that part makes no OpenAlex requests. Idea cards are split into 64 small files and load when a paper is opened. Beyond the stored part, `site/live.js` asks [OpenAlex](https://openalex.org) from the visitor's browser and scores there, usually one to three requests a paper. Live similarity uses shared terms only, without the embedding. Results are kept in the visitor's browser.

## Rebuild

```
pip install -r requirements.txt
python3 src/seeds.py path/to/srinivvenkat.github.io/abstracts.json
python3 src/build.py          # ancestors. optional: generations, papers per paper
python3 src/forward.py        # citing papers. optional: generations, papers per paper, query budget
python3 -m http.server -d site
```

`forward.py` saves and publishes each generation before starting the next. If the query budget or OpenAlex's daily limit runs out, the finished generations stay, and running it again picks up from the cache in `.cache/`.

`data/seeds-without-references.json` lists the seeds for which OpenAlex has no reference list.

Pushing to `main` publishes `site/` to GitHub Pages.
