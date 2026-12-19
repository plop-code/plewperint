# plewperint: a Maplew participant page

A study page built on Maplew (`plew-map.html`). The study has four pages, `/g1-map1/`, `/g1-map2/`, `/g2-map1/` and `/g2-map2/`: group 1 does g1-map1 then g1-map2, group 2 does g2-map1 then g2-map2. Every participant who opens a page's link sees the same pre-loaded dataset: items on a background, each with a sound. They **click an item to hear it**, **drag items** to where they think they belong (items locked by the researcher stay put), and press **Finish** to download their results and a log of what they did.

This repository started as a copy of Maplew, the continuous-data sibling of PLeW ([PLeW repository link withheld]). Maplew's early versions were developed by [contributor 1] (core functionality and structure) and later updated and refined by [contributor 2] (plot editing, ELAN and TextGrid support, and more), both evolving with feedback from research collaborators. The full Maplew editor, used to prepare a study's look, lives in the original maplew repository; this repository turns the tool into a participant page.

## Quick start

1. Clone and enter the repo:

```
git clone https://github.com/[account]/[repository].git
cd [repository]
```

2. Install Hugo Extended ([releases](https://github.com/gohugoio/hugo/releases), or `brew install hugo` / `winget install Hugo.Hugo.Extended`).

3. From the project root:

```
hugo server
```

4. Open a study page, for example http://localhost:1313/g1-map1/. Its dataset loads by itself. The start page, http://localhost:1313/, shows only the word Plewperint.

The page has to be served like this, or from GitHub Pages. Opened straight from disk, a browser does not let the page read its dataset, and the page says so.

## How it works

```mermaid
flowchart LR
    A["1. Open the link<br/>the dataset loads"] --> B["2. Listen<br/>click an item"]
    B --> C["3. Move<br/>drag items; locked ones stay"]
    C --> B
    C --> D["4. Finish<br/>all items moved? code, then download"]
```

Everything runs in the participant's browser. Nothing is uploaded; the participant sends the downloaded results file to the researcher. Nothing is saved in the browser: a reload starts fresh, and the browser warns before a reload or leaving if the moves are not yet downloaded.

The step-by-step version, with tables of which file does what and what the participant sends back, is on the **How it works** page: open [`how-it-works.html`](how-it-works.html) in a browser, or go to `/how-it-works/` on the site.

### For maintainers

`plew-map.html` is one file with one state object (`S`) and one redraw function (`renderAll()`). The editor's sidebar is still in the file, hidden, because the redraw reads its sliders and checkboxes; the setup file sets them.

```mermaid
flowchart LR
    subgraph IN["Inputs"]
        start["Study page<br/>content/g1-map1.md …:<br/>manifest + setup"]
    end
    subgraph INTAKE["Intake"]
        ex["loadRemoteExample<br/>fetch the listed files"]
        hf["handleFiles → ingestCSV<br/>parse, classify columns"]
        set["applyVisualizationConfig<br/>the setup file"]
        rs["forgetSavedSessions<br/>nothing kept: start fresh"]
    end
    S[("State S<br/>table, position, look,<br/>view, moves, session log")]
    R["renderAll()"]
    subgraph OUT["Outputs"]
        svg["Items on the map<br/>locked ones do not move"]
        play["Click: play the sound"]
        fin["Finish: one results file"]
    end
    start --> ex --> hf --> S
    ex --> set --> S
    set --> rs --> S
    S --> R --> svg
    svg -- "click" --> play
    svg -- "drag (not locked)" --> S
    S --> fin
```

[`CODE-MAP.md`](CODE-MAP.md) is the full reference: every state field, the call tree of each entry point, and an index of all functions. Section 16 covers the participant page.

**Contributing a change?** Follow [`tools/code-userguide-review.md`](tools/code-userguide-review.md) before opening a pull request. It runs the checks in `tools/checks/` and brings the documents back in line with the code. AI coding tools are pointed at it by `CLAUDE.md` and `AGENTS.md`.

Known slow spots, bugs and planned work go in [`REVIEW-FINDINGS.md`](REVIEW-FINDINGS.md).

## Which document do I need?

| I want to… | Read |
|------------|------|
| Know what participants see, and how to prepare a study | [`README-plew-map.md`](README-plew-map.md) (site: `/user-guide/`) |
| Understand the whole flow, from the CSV to the participant's files | [`how-it-works.html`](how-it-works.html) (site: `/how-it-works/`) |
| See what changed between versions | [`CHANGELOG.md`](CHANGELOG.md) |
| Find my way around the code: state, call paths, every function | [`CODE-MAP.md`](CODE-MAP.md) (site: `/code-map/`) |
| Find known slow spots, bugs and planned work | [`REVIEW-FINDINGS.md`](REVIEW-FINDINGS.md) |
| Check a change before opening a pull request | [`tools/code-userguide-review.md`](tools/code-userguide-review.md) and [`tools/README.md`](tools/README.md) |

`TESTDATA-README.md` describes the full editor and is kept for reference only.

## Changing the dataset

Each study page has its own folder: `static/g1-map1/` to `static/g2-map2/`, each with `<page>.csv`, `<page>-board.png` and its `.calib.txt`, the sounds, `manifest.json` and `plew-setup-<page>.json`. The page's file in `content/` (`content/g1-map1.md` …) names the manifest and the setup file. Map 1 of both groups uses sentence set A, map 2 set B; group 1 sees the old-school figures first, group 2 the new-wave ones. The boards are built from the uploaded figures by `tools/study/make-study-boards.py`. **`STUDY-LAYOUT.md`** explains the files and how to score the results; **`STUDY-PAGES-TODO.md`** lists what was left for later.

The setup file also holds the page's wording: the instructions (English and Japanese), the button labels and the text of the **Finish** window, including the link from map 1 to map 2 and the completion keyword at the end of map 2. See [The page's wording](README-plew-map.md#the-pages-wording) in the user guide.

The older test dataset (40 items from the Bozen-Bolzano vowel data, 5 locked) is still in `static/dataset/`; the checks use it, but no page shows it.

In the CSV, a `lock::` column locks items: `TRUE`, `yes`, `1` or `x` means locked; blank, `FALSE`, `no` or `0` means movable.

## Publishing

The site is meant for GitHub Pages, built with Hugo 0.128.0. The deploy workflow, `.github/workflows/hugo.yml`, rebuilds and publishes the site on every push to `main`; it needs Settings → Pages → Source set to "GitHub Actions". To publish again without a change, open the **Actions** tab, choose "Deploy site to GitHub Pages" and press **Run workflow**. The study pages are at:

```
https://[account].github.io/[repository]/g1-map1/
https://[account].github.io/[repository]/g1-map2/
https://[account].github.io/[repository]/g2-map1/
https://[account].github.io/[repository]/g2-map2/
```

The address without a page name shows only the word Plewperint.

## Example data

This repository has no example datasets: the Maplew example pages were left out, so the **Example datasets** page is empty. The only datasets are the four study pages' and the test dataset in `static/dataset/`, a 40-row extract of the Bozen-Bolzano vowel data with its sound links removed.

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `hugo` is not recognized | Install Hugo Extended and open a new terminal |
| Page will not load | Check that `hugo server` is still running |
| Port 1313 in use | `hugo server --port 1314` |
| "No dataset loaded" | The page was opened from disk. Use `hugo server`, or the published link |
| Only "Plewperint" on the page | That is the start page. Add the page name to the address, for example `/g1-map1/` |
| "Could not load the dataset" | A file named in the page's file in `content/` or in the manifest is missing or misspelled. `node tools/checks/code-health.js` lists which |
| A participant's earlier moves reappear | Should not happen any more: nothing is saved in the browser. If it does, the page is an old copy: reload it once the new version is published |
