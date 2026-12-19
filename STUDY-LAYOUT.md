# Study pages: data layout and how to score the results

For whoever processes the participants' files. Everything here can be read with plain Python (the `csv` and `json` modules), or with a spreadsheet after `tools/study/results-to-csv.py`; no special tools are needed.

## The design

| Page | Group | Order | Figures | Sentence set | Items |
|---|---|---|---|---|---|
| `/g1-map1/` | 1 | first | old-school (spectrograms) | A | Du5, Ta1, Ta2, Ta4, Ta5, Ta6, Ta7, Ta8 |
| `/g1-map2/` | 1 | last | new-wave (periograms, with hums) | B | Du5, Tb3, Tb4, Tb5, Tb6, Tb7, Tb8, Tb9 |
| `/g2-map1/` | 2 | first | new-wave | A | as g1-map1 |
| `/g2-map2/` | 2 | last | old-school | B | as g1-map2 |

Set A is test sentence A by 7 speakers, set B test sentence B by 7 speakers; every page also has the dummy sentence D (`Du5`). Both pages that use the same set have **the same figure order and the same square letters**; only the style of the figures differs.

## The board

Each page shows one picture, `static/<page>/<page>-board.png`, **2400 × 1670 pixels**: an empty band 110 px high across the top (it keeps the map's zoom controls clear of the figures), then a 3 × 3 grid of 800 × 520 cells. The middle cell is a grey box holding the instructions (top) and the 8 orange squares, A to H from left to right in one row along its bottom (`y` = 1100); the other 8 cells hold the figures, numbered **1 to 8 clockwise from the top left**. The numbers are for scoring only: they are not drawn on the board, so participants do not see them.

```
 1  2  3
 8  ·  4        · = start area: instructions, and the orange squares A–H
 7  6  5
```

**Coordinates.** Every `x`, `y` in the study's files is in board pixels: `x` from the left edge, `y` from the top edge, downwards. The page's calibration is exactly that (`L 0, R 2400, T 0, B 1670`), so a value in the results is a position on the board picture, no conversion needed.

**Which figure is which** is random but fixed. It comes from `SEED` in `tools/study/make-study-boards.py`; running the script again gives the same boards. The script also makes sure no square's letter matches its figure's number (A is never on figure 1, B never on 2, and so on).

**The start area and Finish.** The script also writes the middle cell into each setup file as `ui.startArea` (`[800, 630, 1600, 1150]`). When the participant presses **終了** (Finish) while any orange square is still inside it, the page shows only a warning with the number of squares left and a button back to the map. The participant code box and the download appear once all 8 squares have left the middle. The page does not check that each figure has exactly one square; scoring shows that (see below).

**The instructions on the board.** They are not part of the picture: the page shows the setup file's `instructions` as text in `ui.instructionsArea` (`[848, 670, 1552, 1020]`, inside the middle cell, above the squares) at `ui.instructionsFontSize` 15 board pixels, and they zoom with the map. `ui.fitHeight` sizes the map to the window so the page does not scroll. All three are written by the script; edit the text in the setup file, the place and size in the script.

## The files, per page (`static/<page>/`)

| File | What it is |
|---|---|
| `<page>.csv` | The items the page loads. One row per orange square (and per blue hum circle on new-wave pages). |
| `<page>-layout.csv` | **The scoring key**: where each figure is on the board. Not loaded by the page. |
| `<page>-board.png`, `.calib.txt` | The board picture and its size. Made by the script. |
| `figures/` | The uploaded figure pictures the board is made from. Not loaded by the page. |
| `Ta1.wav` … | The recordings; `…_hum.wav` the hums (new-wave pages). Names as uploaded. |
| `manifest.json`, `plew-setup-<page>.json` | What the page fetches, and its look and wording. |

### `<page>.csv` columns

| Column | Meaning |
|---|---|
| `ID` | `A`–`H` for the orange squares, `hum 1`–`hum 8` for the hum circles. This is what participants see when they hover (so a hum circle's hover text shows its figure number). |
| `kind` | `recording` (orange square, movable) or `hum` (blue circle, locked) |
| `x`, `y` | Position on the board. In the page's own CSV: the starting position. In a participant's results: where they left it. |
| `desc::stimulus` | The stimulus: `Ta1`, `Du5`, … |
| `desc::correct_figure` | The figure (1–8) that shows this stimulus: the right answer |
| `med::audio` | The sound file |
| `lock::locked` | `TRUE` for the hum circles |

### `<page>-layout.csv` columns

One row per figure, plus a row with `figure` = `0` for the start area (the middle cell).

| Column | Meaning |
|---|---|
| `page`, `group`, `map`, `style`, `sentence_set` | Which page this is |
| `figure` | 1–8 (0 = start area) |
| `stimulus` | The stimulus the figure shows |
| `figure_file` | The uploaded picture it was made from |
| `x0`, `y0`, `x1`, `y1` | **The figure's rectangle** on the board: left, top, right, bottom (right and bottom not included) |
| `cell_x0` … `cell_y1` | The figure's whole grid cell, margins included. Use it to count a square dropped just outside the picture's frame; the cells touch, so every point on the board below the top band falls in exactly one cell. |
| `hum_audio` | The hum file for that figure (new-wave pages) |

## The scoring key: `scoring-key.csv`

At the repository root, written by `tools/study/make-study-boards.py` from the same data as the boards. **One row per figure per page, plus one row per page for the start area: 36 rows.** Open it in Excel to check it against the boards by hand.

| Column | Meaning |
|---|---|
| `page`, `group`, `map`, `style`, `sentence_set` | Which page |
| `figure` | 1–8, clockwise from the top left (not shown to participants); 0 = the start area |
| `stimulus` | The recording the figure shows (`(start area)` for figure 0) |
| `correct_square` | The orange square (A–H) whose recording matches this figure: the right answer |
| `square_start_x`, `square_start_y` | Where that square starts, in the middle cell |
| `picture_x0`, `picture_y0`, `picture_x1`, `picture_y1` | **Window 1, the picture:** left, top, right, bottom of the figure picture itself |
| `cell_x0`, `cell_y0`, `cell_x1`, `cell_y1` | **Window 2, the cell:** the figure's whole 800 × 520 cell, margins included. The cells touch, so every point below the top band is in exactly one cell |
| `figure_file`, `hum_audio` | The picture it was made from, and the hum (new-wave pages) |

All values are board pixels (`x` from the left, `y` from the top, downwards), the same units as the `x` and `y` in a participant's results file. A window includes its left and top edges and excludes its right and bottom edges.

**Which window to use is the researchers' decision.** The picture window counts a square dropped in the 20-pixel margin between pictures as on no figure; the cell window gives it to the nearest picture's cell. The two give the same answer for every square dropped on a picture. The instructions ask participants to drop each square on the white circle at the top right of a figure (on the new pictures, still to come), which will lie inside both windows.

**To score a square by hand:** take its final `x`, `y` from the results file, find the row of that page whose window contains it, and compare the row's `correct_square` with the square's `ID`.

## What a participant sends

From each page, one file: `<code>-<page>-results.json`. Its `results` part is the page's CSV with the final positions (`headers`, then `rows`, one per item with the same column names as `<page>.csv`, all values as text), plus `calib`, the calibration. Its `log` part is every play, move, undo and download with its time. See the user guide, "What the file holds".

`python tools/study/results-to-csv.py <folder>` turns each file into `<code>-<page>-results.csv` (with one last row whose `ID` is `__PLEWMAP_CALIB__`, holding the calibration) and `<code>-<page>-log.json`, for a spreadsheet or the full Maplew editor. It also converts repeat downloads saved as `… (1).json`. The scoring below reads either form.

## Scoring: `tools/study/score-results.py`

Put all participants' files in one folder (sub-folders are fine), then from the repository root:

```bash
python3 tools/study/score-results.py path/to/participants --out path/to/scoring-output
```

Run the script where it is, inside the repository: it checks each answer against the picture and sound file names in the repository's `static/` folder. If you copy the script somewhere else, it stops with a message rather than scoring every square "unclear"; add `--repo path/to/plewperint` to tell it where the repository is. Other files in the folder, such as the logs, are read with their results or skipped and named in one line.

It reads either the files as downloaded (`P07-g1-map1-results.json`) or the pairs that `results-to-csv.py` makes (`P07-g1-map1-results.csv` with `P07-g1-map1-log.json`); when both are there, they count as one download. Repeat downloads (`… (1).json`, `… (2).json`) are read too: per participant and page **only the one downloaded last is scored**, and the others are named in `other_files`. It needs only Python 3.8 or later, and writes four CSV files (UTF-8 with a byte order mark, so Excel shows Japanese correctly).

**How a square is scored.** Its final `x`, `y` is looked up in the page's windows from `scoring-key.csv`, once with the **picture** windows and once with the **cell** windows, giving two verdicts side by side:

- **yes**: inside the window of the square's correct figure;
- **no**: inside another figure's window (`placed_figure_…` says which);
- **unclear**: inside no figure's window (still in the middle box, in a margin, in the top band, off the board), a position that cannot be read, or a correct figure that the three sources below do not agree on. `unclear_reason` says which.

The correct figure must agree in three sources: the results file's `desc::correct_figure`, `scoring-key.csv` (`correct_square`), and the file names in the repository (the square's sound `Ta5.wav` belongs to the figure whose picture is `figures/Ta5_old.png` or `figures/Ta5.png` in `static/<page>/`).

### `answers.csv`: one row per orange square, per participant and page

| Column | Meaning |
|---|---|
| `participant_id`, `page`, `group`, `map`, `style`, `sentence_set` | Who and which page |
| `source_file`, `downloaded_at` | The file scored, and when the participant downloaded it |
| `square`, `sound`, `stimulus` | The square (A–H) and its recording |
| `correct_figure`, `correct_figure_stimulus` | Where it belongs |
| `correct_picture_x0` … `correct_cell_y1` | That figure's two windows, in board pixels |
| `final_x`, `final_y` | Where the participant left the square |
| `placed_figure_picture`, `placed_stimulus_picture`, `correct_picture` | The figure whose **picture** window holds it (or "start area", "no figure", "position not readable"), that figure's recording, and yes / no / unclear |
| `placed_figure_cell`, `placed_stimulus_cell`, `correct_cell` | The same with the **cell** windows |
| `plays` | How many times the square's sound was started |
| `moves` | How many times it was dragged |
| `recategorizations` | How many times it was moved from one figure to a **different** figure (cell windows). The first placement does not count; a move within the same figure does not count |
| `moves_off_figures` | Moves that ended outside every figure (back in the middle box, in a margin) |
| `first_figure_cell`, `first_choice_correct` | The first figure it was put on, and whether that was right |
| `figure_path_cell` | Every place it was moved to, in order, for example `1 > 8` |
| `seconds_to_first_play`, `seconds_to_first_move` | From the page being ready (`started`) |
| `played_before_first_move` | Whether its sound had been played before it was first moved |
| `log_matches_final` | Whether its last logged move ends where the results file says (should always be yes) |
| `shares_figure_with` | Other squares in the same figure's cell |
| `unclear_reason` | Why a verdict is unclear |

### `summary.csv`: one row per participant and page

Scores (`correct_cell`, `wrong_cell`, `unclear_cell`, and the same for `picture`; `first_choice_correct`), plays (`square_plays`, `hum_plays`, `no_sound_events`, `play_errors`), moves (`moves`, `recategorizations`, `moves_off_figures`), times in seconds (`seconds_load_to_download`, `seconds_first_to_last_action`, `seconds_to_first_play`, `seconds_last_move_to_download`), and checks: `squares_never_played`, `squares_moved_before_played`, `figures_with_2_or_more_squares`, `empty_figures`, `downloads_in_log`, `other_files`, `warnings`.

### `per-sound.csv`: one row per page and sound, over all participants

For each square: `participants`, `yes_cell`, `pct_yes_cell`, `yes_picture`, `pct_yes_picture`, `unclear_cell`, `first_choice_correct`, plays (total, mean, median, min, max), recategorizations (total, mean), and the wrong figure it was most often put on (`most_common_wrong_figure`, its recording, how often). For each hum circle (new-wave pages): plays only.

### `events.csv`: every logged event, one per row

`participant_id`, `page`, `source_file`, `event` (its number), `time`, `seconds_since_start`, `seconds_since_previous`, `type`, `item`, `item_kind` (recording or hum), `stimulus`, and for moves `from_x`, `from_y`, `from_figure_cell`, `to_x`, `to_y`, `to_figure_cell`, `to_figure_picture`; `detail` holds a play error's reason or a download's file.

### What the log does and does not hold

Recorded, with a time to the millisecond: each **play** (a click that starts a sound), each **move** (from and to), each **download**, a click on an item with **no sound**, and a **play error**. `started` is when the page had loaded the dataset; `exported` is the moment of the download.

**Not** recorded, so not in any output: how long a sound played or whether it was listened to the end; a click that stopped a sound; presses of **終了** and the not-moved warning; typing or confirming the ID; zooming, panning and hovering; time spent on another tab. "Time spent" is therefore from loading to download (`seconds_load_to_download`), or from first to last action, which leaves out reading the instructions before the first click.

## Rebuilding the boards

If a figure or the order has to change: replace the file in `static/<page>/figures/`, or change `SETS`, `PAGES` or `SEED` in the script, then from the repository root:

```bash
python3 tools/study/make-study-boards.py
```

It rewrites the board, its `.calib.txt`, `<page>.csv`, `<page>-layout.csv` and `manifest.json` for all four pages, and the `calib` and `title` in each setup file (nothing else in it). **Changing `SEED` or the sets changes the answer key**: never do it once participants have started. Then run the checks in `tools/code-userguide-review.md`.
