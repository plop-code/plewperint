# plew-map — User guide

In this repository **plew-map** is a **participant page**. Everyone who opens the study link sees the same pre-loaded dataset: items placed on a background, such as sounds on a vowel chart or recordings on a map. Participants click an item to hear it and drag items to where they think they belong. When they are done they press **Finish** and download one file for the researcher.

This guide has two parts. [What participants see and do](#what-participants-see-and-do) describes the page from the participant's side. [Preparing a study](#preparing-a-study) is for the researcher who sets it up. For the overall picture, see the **How it works** page: `how-it-works.html` in this folder, or `/how-it-works/` on the site.

This repository has no editor. The look of the plot (axes, calibration, colours, shapes, legend, labels) is prepared in the full Maplew editor, which lives in the original maplew repository, and saved there as a setup file.

---

## What participants see and do

### The page

- **Instructions** above the map, or on the map itself (see [The instruction line](#the-instruction-line)). The researcher sets the text, which can run to several lines and several languages. On the study pages the instructions are in the grey box in the middle of the map, above the orange squares: zoom in to read them. The default is one line: "Click an item to hear it. Drag items to where you think they belong. Press Finish when you're done."
- **The map**, with the items, a title and axis labels, and a legend at the bottom left. The legend is for reading only. Press **−** on it to make it smaller, and drag its handle (⋮⋮) to move it.
- **Zoom controls** at the top right of the map: **+**, **−** and **⌂** (back to the whole map). The mouse wheel also zooms, and dragging the background pans. Zooming and panning never move an item.
- **Finish** at the top right of the page. The researcher can change its label; on the study pages it reads **Finish / 終了**, on two lines. There is no **Undo** button, and **Ctrl+Z** does not take back a move either: a participant moves an item again to change it.

There is no sidebar, no file drop and no record window.

### Listening

| Do this | What happens |
|---|---|
| **Click** an item | Its sound plays, and a yellow ring marks it. |
| **Click** the same item again | The sound stops. |
| **Click** another item | That item's sound plays instead. Only one sound plays at a time. |

An item with no sound shows **No sound** beside it for two seconds. If a sound file cannot be loaded (a broken link, for example), the note says **Sound could not be played**. (The study pages say these in Japanese: **音声がありません** and **音声を再生できませんでした**.) Locked items play like any other.

Hovering over an item shows a short summary of it: its `ID` and other plain columns, and a 🎵 if it has a sound. Columns starting with `desc::`, `med::`, `res::`, `loc::` or `lock::` are never shown there.

### Moving items

| Do this | What happens |
|---|---|
| **Drag** an item | It moves. Its new position is written into the data. |
| Change your mind | Drag the item again. There is no undo. |

Some items are locked (on the study pages, the blue hum circles). They cannot be dragged; only the researcher can unlock them, by changing the CSV. Nothing on the map marks them as locked: they simply do not move.

**Nothing is saved in the browser.** Every time a page is opened, reloaded, or reached again with the browser's Back button, all items start where the CSV puts them, and the log starts empty. A participant never sees earlier positions, on this map or another. The protection against losing work is the browser's warning: if a participant tries to reload, close or leave the page with moves that are not yet in a download, the browser asks first. Participants should download their file before leaving.

Dragging needs a mouse or a trackpad. On a touch screen a tap plays the sound, but items cannot be dragged yet.

### Finishing

Press **Finish**. A small window opens.

If the researcher has marked the area where the items start (`startArea`, see [The page's wording](#the-pages-wording)), the page first checks that every item that can be moved has left it. If some are still there, the window says how many and shows only **Back to the map**: there is no code box and no download until all of them have been moved. On the study pages this means all 8 orange squares must leave the middle area. The check runs only when **Finish** is pressed.

Once every item has been moved:

1. Type your participant code into **Your participant code**.
2. Press **OK** next to the box, or the Enter key. The code is required: the download button appears only after this. If the code is changed afterwards, the button disappears until **OK** is pressed again.
3. Press **Download results**.
4. Send the file to the researcher.

The file is named after the code and the page's CSV: with the code `P07` on the page `g1-map1` it is `P07-g1-map1-results.json`. Characters other than letters, digits, `-` and `_` become `_` in the file name. The window can be closed (**×** or **Esc**) and the work continued; download the file again at the end.

The researcher can change every text in this window (see [The page's wording](#the-pages-wording)), and can add a message below the download button that changes once the file is downloaded. The study pages use it like this:

- **Map 1** (`/g1-map1/`, `/g2-map1/`): the window asks for the file first. Once it is downloaded, a link to map 2 appears below the button.
- **Map 2** (`/g1-map2/`, `/g2-map2/`): the window ends the study. Once the file is downloaded, the completion keyword appears below the button.

If the participant moves an item after downloading, the link or keyword is hidden again until the file is downloaded again, so the file always matches the final positions.

### What the file holds

One JSON file with two parts.

**`results`.** The full table with each item's final position: `headers` (the column names, prefixes such as `lock::` included), `rows` (one entry per item, every column unchanged except the final position) and `calib` (the calibration). To open a participant's work in the full Maplew editor, turn the file into a CSV first with `tools/study/results-to-csv.py` (see [Reading the results](#reading-the-results)); that CSV has the calibration row the editor reads, so everything lands in the right place.

**`log`.** The participant code, when the session started, when the file was saved, the names of the X and Y columns, and a list of events in the order they happened. Each event has a `time` and a `type`; events about an item also have `row` (its row number in the CSV, counting from 1 below the header) and `item` (its name, taken from a `name`, `title` or `ID` column).

| `type` | When | Extra fields |
|---|---|---|
| `play` | A sound started | |
| `no-sound` | An item without a sound was clicked | |
| `play-error` | A sound could not be played | `error`, when the browser gave a reason |
| `move` | An item was dragged | `from` and `to`, each with `x` and `y` |
| `undo`, `redo` | A move was taken back or made again | `label` |
| `download` | The file was downloaded | `file`: `results` (files from before the one-file change also have `log`) |

### Reading the results

Each participant sends one `.json` file per page. To get the two files the page used to give (a results CSV and a log), run this from the repository folder, naming the participants' files or the folder that holds them:

```bash
python tools/study/results-to-csv.py path/to/uploads
```

Next to each `P07-g1-map1-results.json` it writes `P07-g1-map1-results.csv` (for a spreadsheet; it adds `participant_id` and `condition` on every row) and `P07-g1-map1-log.json`. A repeat download, which the browser saves as `P07-g1-map1-results (1).json`, is converted too (to `P07-g1-map1 (1)-results.csv` and `P07-g1-map1 (1)-log.json`).

To score them, run:

```bash
python tools/study/score-results.py path/to/uploads --out path/to/scoring-output
```

Run it from where it is in the repository, because it checks the answers against the repository's picture and sound file names. If you copied the script elsewhere, add `--repo path/to/plewperint`.

It reads the `.json` files or the converted pairs and writes `answers.csv` (each square: where it belongs, where it went, yes / no / unclear), `summary.csv` (one row per participant and page), `per-sound.csv` and `events.csv`. What every column means is in `STUDY-LAYOUT.md`, "Scoring".

---

## Preparing a study

### 1. The CSV

One row per item. Column headers use prefixes that say what each column is for:

| Prefix | Meaning | Example |
|---|---|---|
| `loc::` | A position coordinate. Two of these give X and Y. | `loc::F2`, `loc::lon` |
| `dim::` | Something to colour, size or shape by | `dim::vowel`, `dim::language` |
| `med::` | A media file name or link. The first audio column is the sound an item plays. | `med::audio` |
| `desc::` | Longer text, kept in the files and not shown to participants | `desc::word` |
| `res::` | Bookkeeping, hidden everywhere and kept in the results | `res::batch` |
| `lock::` | Whether an item is locked | `lock::locked` |

Prefixes are optional; without one, the tool guesses from the column name (`lat`/`lon`/`x`/`y` for position, `audio_url` and similar for media). Prefixed columns always win over guesses. `LOCK::` in capitals works too.

**Coordinates** must be numbers written with a decimal point (`0.29`), not a decimal comma.

**Sounds.** Each row names one sound file: either a full `https://` link, or a file name for a file kept next to the CSV (see step 3). A row with an empty sound cell is allowed: clicking it shows **No sound**.

**Locked items.** In the `lock::` column, `TRUE`, `yes`, `1` or `x` locks the item (capitals do not matter). A blank cell, `FALSE`, `no` or `0` leaves it movable. The lock column is never used for colour, size or shape, and is not shown in the hover summary.

Avoid line breaks inside a cell: they split the row in two when the file is loaded.

### 2. The setup file

Load the CSV (and a background image, if you use one) into the full Maplew editor from the original maplew repository. Choose X and Y, calibrate, set colours, sizes, shapes, labels and point size, and press **Export setup**. That saves a small JSON file holding the look of the plot. In this repository, use only the setup file; do not edit settings by hand, except for the instruction line below.

#### The instruction line

Open the setup file in a text editor and add one line after the opening `{`:

```json
"instructions": "Click an item to hear it. Drag items to where you think they belong. Press Finish when you're done.",
```

Without it, the page shows the default text quoted at the top of this guide.

To break the text into lines, write `\n` where a new line should start (a blank line is `\n\n`).

**Instructions on the map.** Add `instructionsArea` to the `ui` section (see below): four numbers, `[left, top, right, bottom]`, in pixels of the background picture. The text is then shown in that box on the map instead of above it, and it zooms with the map, so participants can zoom in to read it. `instructionsFontSize` sets its size in the same pixels (default 16). Long text is cut off at the bottom of the box, so check that it fits. With `fitHeight` set to `true`, the whole map is also sized to fit the window's height, so the page itself never needs scrolling (scrolling over the map zooms it). The study pages use all three; `tools/study/make-study-boards.py` writes them.

#### The page's wording

The button labels and every text in the **Finish** window can be changed with a `ui` section in the setup file. Leave out anything you do not want to change. The study pages' setup files (`static/g1-map1/plew-setup-g1-map1.json` and the others) are full examples.

```json
"ui": {
  "finish": "終了",
  "finishTitle": "終了",
  "notMovedText": "まだ図に移動していないオレンジ色の四角が{count}つあります。…",
  "back": "作業に戻る",
  "startArea": [800, 630, 1600, 1150],
  "instructionsArea": [848, 670, 1552, 1020],
  "instructionsFontSize": 15,
  "fitHeight": true,
  "finishText": "これで２つの作業が終了しました。…",
  "participantLabel": "あなたの参加者ID",
  "participantPlaceholder": "CrowdworksのID",
  "codeOk": "確定",
  "downloadResults": "結果をダウンロードする",
  "downloaded": "ダウンロードしました。",
  "noSound": "音声がありません",
  "playError": "音声を再生できませんでした",
  "pendingText": "",
  "doneText": "完了キーワード： {keyword}",
  "keyword": "",
  "nextUrl": "",
  "nextLabel": ""
}
```

| Entry | What it changes |
|---|---|
| `undo`, `finish` | The two buttons above the map. The Undo button is hidden, so `undo` is not shown. |
| `finishTitle`, `finishText` | The title and the text at the top of the Finish window |
| `startArea` | Four numbers, `[left, top, right, bottom]`, in the same units as the CSV's X and Y: where the movable items start. When it is set, **Finish** refuses to go on while any unlocked item is still inside it. Leave it out for no check. On the study pages it is written by `tools/study/make-study-boards.py`. |
| `instructionsArea`, `instructionsFontSize`, `fitHeight` | Show the instructions on the map, and fit the map to the window's height (see [The instruction line](#the-instruction-line)) |
| `notMovedText`, `back` | The warning shown instead of the code box while items are still in `startArea` (`{count}` becomes how many), and its button back to the map |
| `participantLabel`, `participantPlaceholder` | The label of the code box, and the grey hint inside it while it is empty |
| `codeOk` | The button next to the code box that confirms the code |
| `downloadResults` | The download button. (A `downloadLog` entry, from before the page gave one file, is ignored.) |
| `downloaded` | The confirmation below the button after the download |
| `noSound`, `playError` | The notes beside an item with no sound, or whose sound cannot be played |
| `pendingText` | Shown below the download button until the file is downloaded |
| `doneText` | Shown there instead once the file is downloaded |
| `nextUrl`, `nextLabel` | Where `{link}` goes, and the words shown for it. A relative address such as `../g1-map2/` works both on your computer and on the published site. The link opens in the same tab. |
| `keyword` | The word shown for `{keyword}` |

Three markers work in all of these texts:

- `{link}` becomes the link to `nextUrl`. While `nextUrl` is empty it shows a red **[link]**.
- `{keyword}` becomes the keyword. While `keyword` is empty it shows a red **[keyword]**.
- `[[` … `]]` shows the text between them in red, without the brackets. Use it for wording still to be checked; remove the brackets when it is final.

Anyone who opens the page's files in their browser can read the keyword, so treat it as a light check that a participant reached the end, not as proof.

### 3. The files in the repository

Put the study files in one folder under `static/`. The four study pages each have their own folder, `static/g1-map1/` to `static/g2-map2/`; what still has to be replaced in them is listed in `STUDY-PAGES-TODO.md`. The older test dataset is in `static/dataset/`:

| File | What it is |
|---|---|
| `study.csv` | The items |
| `plew-setup-study.json` | The setup file, with an instruction line |
| `manifest.json` | The list of files the page fetches |

The manifest lists the CSV, and any background image or sound files you keep in the folder:

```json
{ "files": ["study.csv", "background.png", "item01.wav", "item02.wav"] }
```

Sounds given as full `https://` links in the CSV are not listed; they are played straight from that address. Without a background image the page draws a plain frame.

### 4. A page for them

Each study page is a small file in `content/`. For example, `content/g1-map1.md` makes the page `/g1-map1/`:

```toml
layout = "study-map"
manifest = "g1-map1/manifest.json"
setup = "g1-map1/plew-setup-g1-map1.json"
```

The last two lines name the manifest and the setup file, relative to `static/`. To add a page, copy one of these files under a new name and change the two lines. To change the items later, edit the CSV, commit it, and the site serves the new version after its next build.

The start page (`/`) shows only the word "Plewperint", with no links, so a participant who lands there cannot reach the study pages by accident. Send each participant the address of their own page.

### Trying it before participants do

The page fetches its dataset, and browsers do not allow that for a page opened straight from disk. On your own computer, run `hugo server` in this folder and open a study page, for example http://localhost:1313/g1-map1/. Opened from disk, the page shows "No dataset loaded" and says why.

Nothing is saved between visits: a reload always starts from the original positions.

---

## Keyboard

| Key | Action |
|---|---|
| **Esc** | Close the Finish window |

---

## Current limitations

- Items cannot be dragged on a touch screen yet; a tap plays the sound.
- Items under the zoom controls (top right of the map) or under the legend cannot be clicked until the map is zoomed or panned, or the legend is minimised or moved.
- Nothing is saved in the browser. Reloading, closing or leaving the page loses anything not downloaded; the browser asks first.
- The results file (final positions and log) is downloaded by the participant; nothing is sent anywhere automatically.
- A category value or column name containing an apostrophe (`Valle d'Aosta`) plots normally, but is best avoided.
- A line break inside a cell splits the row in two when the CSV is loaded.
- The participant code is asked for on each page; it is not carried from map 1 to map 2.
- Two messages cannot be set in the setup file and stay in English: the loading banner (and its error message), and the browser's own question when leaving the page (no page can change that one).
- Instructions above the map (without `instructionsArea`) push the map down; long ones make the page scroll. On the map, the text is small until the participant zooms in.
