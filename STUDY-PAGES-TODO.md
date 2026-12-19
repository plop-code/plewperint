# Study pages: what is left to do

The four study pages now run on the real recordings, hums and figures (uploaded as `static/blueprints/`, moved into `static/g1-map1/` … `static/g2-map2/`). How the data are laid out, and how to score the results, is in `STUDY-LAYOUT.md`. This file lists what was **deliberately left for later**. Tick items off as they are done; delete this file once nothing is left.

## Saved for the next pull request

Decided and closed: the hum loudness stays as uploaded (R17). The old-school colour question (R16) no longer arises: the new instructions say 「線や点」 without a colour.

1. **Neutral file names.** A participant who opens the browser's developer tools sees which sound each square and each circle plays. With the uploaded names, the square playing `Ta1.wav` and the circle playing `Ta1_hum.wav` give the answer away. Suggested names, if the team agrees:
   - orange squares: `rec-A.wav` … `rec-H.wav`, by the square's letter;
   - hum circles: `hum-1.wav` … `hum-8.wav`, by the figure's number;
   - `figures/` and the answer key (`desc::` columns, `<page>-layout.csv`) moved out of `static/`, which is published, into a folder the site does not serve.

   The renaming is a change to `tools/study/make-study-boards.py` (write the copies under the new names) plus one key file mapping old to new names. Suggested key, using the current order: see the table in section "Suggested key" below. **Not done: the file names stay as uploaded for now.**
2. **The answer is also in the published CSV.** `desc::correct_figure` is not shown on the page (not even on hover), but anyone who opens `/g1-map1/g1-map1.csv` can read it, and the repository is public. Goes with item 1.

## Wording

All participant-facing text is now **Japanese only** (December 2026: instructions, buttons, the Finish window, the not-moved warning and the notes beside items). The instructions follow the team's OLD SCHOOL and NEW WAVE texts; the English sentence each page names follows the map, not the style: map 1 pages name "and at last the north wind gave up the attempt", map 2 pages "and so the north wind was obliged to confess". The Finish text follows the map the same way (map 1: part 1 of 2 and the link; map 2: the end and the keyword). The words "CSV" and "CSVファイル" were dropped, because the page saves one JSON file.

Text between `[[` and `]]` in the setup files shows **in red** on the page. Still to review:
- [ ] Map 2: 「完了キーワード：」 before the keyword.
- [ ] Map 1: the link text 「2つ目の作業へ →」 (a link cannot be shown in red, so it is not marked).
- [ ] New wording written for this round, not in the team's text: the warning 「まだ図に移動していないオレンジ色の四角が{count}つあります。8つの四角をすべて図に移動してから、もう一度「終了」ボタンを押してください。」, its button 「作業に戻る」, the confirm button 「確定」, the code box hint 「CrowdworksのID」, 「ダウンロードしました。」, 「音声がありません」 and 「音声を再生できませんでした」. Not marked red.
- [ ] The instructions mention **a white circle at the top right of each figure** (図の右上にある白い丸). The current figures have none; it comes with the new pictures (see below). On new-wave pages the blue hum circle is also at the top right: check the two do not overlap once the new pictures are in.
- [ ] A hum circle's hover text shows its ID, `hum 1` … `hum 8`, that is, its figure number. Rename the IDs if that should not show.
- [x] `keyword`: **plewperint** for group 1 (g1-map2) and **blueprint** for group 2 (g2-map2).

## Next steps, in this order

1. **Scoring key: review by hand.** `scoring-key.csv` (repository root, described in `STUDY-LAYOUT.md`) lists, for every page, each figure's picture window and cell window in board pixels and the square that belongs on it. Researchers: check it against the boards, and decide which window counts (picture or whole cell).
2. **Score the results.** Run `tools/study/score-results.py` on the participants' files (see `STUDY-LAYOUT.md`, "Scoring"). Check by hand a few rows of `answers.csv` against the boards, and every row whose verdict is `unclear` or whose `summary.csv` row has `warnings` or `other_files`.
3. **Replace the pictures and sounds.** The team will put new files in `static/blueprints/`, ideally under the same names as the current ones, so they can overwrite the copies in the page folders:
   - sounds: `static/<page>/<stimulus>.wav` and, on new-wave pages, `<stimulus>_hum.wav` (for example `Ta1.wav`, `Ta1_hum.wav`, `Du5.wav`);
   - figures: `static/<page>/figures/<stimulus>_old.png` on old-school pages, `figures/<stimulus>.png` on new-wave pages.

   Then run `python3 tools/study/make-study-boards.py`, which rebuilds the boards, CSVs, layout files and setups from them. If a figure's picture changes size or shape, check the layout and the white and blue circles before publishing. The script rewrites `scoring-key.csv` too: review it again. Do this last, after the items above work.

## Suggested key for neutral names (item 1, not applied)

Both pages of a set use the same letters and numbers, so one table per set covers two pages.

| Set (pages) | Square → stimulus | Figure → stimulus |
|---|---|---|
| A (g1-map1, g2-map1) | A Ta5 · B Ta1 · C Ta4 · D Ta2 · E Ta6 · F Du5 · G Ta8 · H Ta7 | 1 Ta7 · 2 Ta4 · 3 Ta6 · 4 Ta1 · 5 Du5 · 6 Ta8 · 7 Ta2 · 8 Ta5 |
| B (g1-map2, g2-map2) | A Tb5 · B Tb3 · C Tb4 · D Tb6 · E Tb8 · F Du5 · G Tb9 · H Tb7 | 1 Du5 · 2 Tb8 · 3 Tb9 · 4 Tb7 · 5 Tb3 · 6 Tb4 · 7 Tb5 · 8 Tb6 |

The same information is in each page's `<page>.csv` (`ID`, `desc::stimulus`) and `<page>-layout.csv` (`figure`, `stimulus`); those files are the source, this table is a copy.

## After any change here

```bash
python3 tools/study/make-study-boards.py   # only if figures, sets or order changed
node tools/checks/code-health.js
node tools/checks/behaviour.js --only SMOKE-page
node tools/checks/behaviour.js --only PART-study-pairs
```

Then open each page with `hugo server` (`http://localhost:1313/g1-map1/` …), listen to a few items, drag one, press **終了**, check the warning while squares are left in the middle, move them all, enter and confirm a code, download the results file, and follow the link from map 1 to map 2. Follow `tools/code-userguide-review.md` before opening the pull request.
