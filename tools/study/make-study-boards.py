"""Build the four study pages' boards and tables from the uploaded figures and sounds.

Run from the repository root:   python3 tools/study/make-study-boards.py

Reads, for each page folder static/<page>/:
    figures/<stimulus>_old.png or figures/<stimulus>.png   one figure per stimulus (as uploaded)
    <stimulus>.wav and, on new-wave pages, <stimulus>_hum.wav
Writes, in the same folder:
    <page>-board.png            the background: 8 figures around a middle cell for the orange squares
    <page>-board.png.calib.txt  the board's size (data coordinates = board pixels)
    <page>.csv                  the items the page loads (orange squares; blue hum circles on new-wave pages)
    <page>-layout.csv           where each figure is on the board, for scoring (not loaded by the page)
    manifest.json               the files the page fetches
and, at the repository root, scoring-key.csv: every page's figure windows in one table (see STUDY-LAYOUT.md);
and sets "calib", "labels.title", "ui.startArea", "ui.instructionsArea",
"ui.instructionsFontSize" and "ui.fitHeight" in plew-setup-<page>.json (everything else in that file is left as it is).

The order of figures and squares is random but fixed: it comes from SEED, so running this again gives the same
boards. Both pages that use the same sentence set get the same order. Needs Pillow. The instructions are not drawn
into the picture: the page shows them as text in the middle cell (ui.instructionsArea).
"""
import csv, json, random
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SEED = 20261216

# Sentence sets: map 1 of both groups uses set A, map 2 uses set B. Du5 (dummy sentence D) is in both.
SETS = {
    'A': ['Du5', 'Ta1', 'Ta2', 'Ta4', 'Ta5', 'Ta6', 'Ta7', 'Ta8'],
    'B': ['Du5', 'Tb3', 'Tb4', 'Tb5', 'Tb6', 'Tb7', 'Tb8', 'Tb9'],
}
# page: (group, map, sentence set, figure style)
PAGES = {
    'g1-map1': (1, 1, 'A', 'old-school'),
    'g1-map2': (1, 2, 'B', 'new-wave'),
    'g2-map1': (2, 1, 'A', 'new-wave'),
    'g2-map2': (2, 2, 'B', 'old-school'),
}

# Board geometry, in board pixels (= the data coordinates in the CSV: x to the right, y downwards, 0,0 top left).
CELL_W, CELL_H = 800, 520
# An empty band across the top: the map's zoom controls sit over the top-right corner of the picture, and a hum
# circle there could not be clicked. 110 board px keeps it clear down to ~1000 px wide windows.
TOP = 110
BOARD_W, BOARD_H = 3 * CELL_W, TOP + 3 * CELL_H
FIG_W, FIG_H = 760, 482                      # uploaded figures are 1549x983 or 3099x1966: same 1.576 ratio
PAD_X, PAD_Y = (CELL_W - FIG_W) // 2, (CELL_H - FIG_H) // 2
# Figure numbers 1-8 run clockwise from the top left; the middle cell holds the orange squares. The numbers are for
# scoring only (layout CSV): they are not drawn on the board.
CLOCKWISE = [(0, 0), (1, 0), (2, 0), (2, 1), (2, 2), (1, 2), (0, 2), (0, 1)]
LETTERS = 'ABCDEFGH'
# The middle cell holds the instructions (live text, drawn by the page in INSTRUCTIONS_AREA) above one row of
# 8 squares along its bottom.
SQUARE_X = [870 + 94 * i for i in range(8)]   # A-H left to right
SQUARE_Y = TOP + 990
INSTRUCTIONS_AREA = [848, TOP + 560, 1552, TOP + 910]   # board px; ends above the squares
INSTRUCTIONS_FONT = 15                                  # board px



def orders(set_name):
    """Return (figure_of, letter_of): stimulus -> figure number 1-8, stimulus -> square letter A-H.
    The letters are re-drawn until no square letter shares its position with its figure's number (A is never
    on figure 1, B never on 2, ...), so the letters give no hint."""
    rng = random.Random(f'{SEED}-{set_name}')
    stim = SETS[set_name][:]
    rng.shuffle(stim)
    figure_of = {s: i + 1 for i, s in enumerate(stim)}
    while True:
        order = SETS[set_name][:]
        rng.shuffle(order)
        letter_of = {s: LETTERS[i] for i, s in enumerate(order)}
        if all(LETTERS.index(letter_of[s]) + 1 != figure_of[s] for s in stim):
            return figure_of, letter_of


def figure_rect(n):
    c, r = CLOCKWISE[n - 1]
    x0, y0 = c * CELL_W + PAD_X, TOP + r * CELL_H + PAD_Y
    return (x0, y0, x0 + FIG_W, y0 + FIG_H), (c * CELL_W, TOP + r * CELL_H, (c + 1) * CELL_W, TOP + (r + 1) * CELL_H)


def build(page):
    group, mapno, set_name, style = PAGES[page]
    folder = ROOT / 'static' / page
    figure_of, letter_of = orders(set_name)
    old = style == 'old-school'

    board = Image.new('RGB', (BOARD_W, BOARD_H), '#f1f3f5')
    d = ImageDraw.Draw(board)
    layout, rows, hums = [], [], []
    for stim, n in sorted(figure_of.items(), key=lambda kv: kv[1]):
        fig_file = f'figures/{stim}_old.png' if old else f'figures/{stim}.png'
        fig = Image.open(folder / fig_file).convert('RGB').resize((FIG_W, FIG_H), Image.LANCZOS)
        (x0, y0, x1, y1), cell = figure_rect(n)
        board.paste(fig, (x0, y0))
        d.rectangle([x0 - 2, y0 - 2, x1 + 1, y1 + 1], outline='#495057', width=3)
        hum = '' if old else f'{stim}_hum.wav'
        layout.append({'page': page, 'group': group, 'map': mapno, 'style': style, 'sentence_set': set_name,
                       'figure': n, 'stimulus': stim, 'figure_file': fig_file,
                       'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1,
                       'cell_x0': cell[0], 'cell_y0': cell[1], 'cell_x1': cell[2], 'cell_y1': cell[3],
                       'hum_audio': hum})
        if not old:
            hums.append({'ID': f'hum {n}', 'kind': 'hum', 'x': x1 - 30, 'y': y0 + 30, 'desc::stimulus': stim,
                         'desc::correct_figure': n, 'med::audio': hum, 'lock::locked': 'TRUE'})

    # middle cell: where the orange squares start
    mx, my = CELL_W, TOP + CELL_H
    d.rounded_rectangle([mx + 20, my + 20, mx + CELL_W - 20, my + CELL_H - 20], radius=28,
                        outline='#adb5bd', width=3, fill='#e9ecef')
    layout.append({'page': page, 'group': group, 'map': mapno, 'style': style, 'sentence_set': set_name,
                   'figure': 0, 'stimulus': '', 'figure_file': '',
                   'x0': mx, 'y0': my, 'x1': mx + CELL_W, 'y1': my + CELL_H,
                   'cell_x0': mx, 'cell_y0': my, 'cell_x1': mx + CELL_W, 'cell_y1': my + CELL_H, 'hum_audio': ''})

    for stim, letter in sorted(letter_of.items(), key=lambda kv: kv[1]):
        i = LETTERS.index(letter)
        rows.append({'ID': letter, 'kind': 'recording', 'x': SQUARE_X[i], 'y': SQUARE_Y,
                     'desc::stimulus': stim, 'desc::correct_figure': figure_of[stim],
                     'med::audio': f'{stim}.wav', 'lock::locked': ''})

    png = f'{page}-board.png'
    board.save(folder / png, optimize=True)
    (folder / f'{png}.calib.txt').write_text(
        f'# plew-map calibration for {png}\n# size: {BOARD_W}x{BOARD_H} px\n'
        f'L (left):  0\nR (right): {BOARD_W}\nT (top):   0\nB (bottom): {BOARD_H}\nMercator Y: OFF\n', encoding='utf-8')

    fields = ['ID', 'kind', 'x', 'y', 'desc::stimulus', 'desc::correct_figure', 'med::audio', 'lock::locked']
    with open(folder / f'{page}.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator='\n')
        w.writeheader(); w.writerows(rows + hums)
    with open(folder / f'{page}-layout.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=list(layout[0]), lineterminator='\n')
        w.writeheader(); w.writerows(sorted(layout, key=lambda r: r['figure']))

    audio = [r['med::audio'] for r in rows] + [h['med::audio'] for h in hums]
    files = [f'{page}.csv', png, f'{png}.calib.txt'] + sorted(audio)
    (folder / 'manifest.json').write_text(json.dumps({'files': files}, indent=2) + '\n', encoding='utf-8')

    setup_path = folder / f'plew-setup-{page}.json'
    setup = json.loads(setup_path.read_text(encoding='utf-8'))
    setup['calib'].update({'L': 0, 'R': BOARD_W, 'T': 0, 'B': BOARD_H})
    setup['labels']['title'] = ''
    # the middle cell, where the squares start: Finish warns while any square is still inside it
    setup.setdefault('ui', {})['startArea'] = [mx, my, mx + CELL_W, my + CELL_H]
    # the instructions are shown in the middle cell, on the map, instead of above it
    setup['ui']['instructionsArea'] = INSTRUCTIONS_AREA
    setup['ui']['instructionsFontSize'] = INSTRUCTIONS_FONT
    setup['ui']['fitHeight'] = True       # the whole board in the window: no page scrolling
    setup['columnVisibility'] = {h: True for h in fields}
    setup['columnRecordOrder'] = fields
    setup_path.write_text(json.dumps(setup, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'{page}: {len(rows)} squares, {len(hums)} hums, board {BOARD_W}x{BOARD_H}')
    square_of = {r['desc::correct_figure']: r['ID'] for r in rows}
    return [{'page': l['page'], 'group': l['group'], 'map': l['map'], 'style': l['style'], 'sentence_set': l['sentence_set'],
             'figure': l['figure'], 'stimulus': l['stimulus'] or '(start area)',
             'correct_square': square_of.get(l['figure'], ''),
             'square_start_x': next((r['x'] for r in rows if r['ID'] == square_of.get(l['figure'])), ''),
             'square_start_y': next((r['y'] for r in rows if r['ID'] == square_of.get(l['figure'])), ''),
             'picture_x0': l['x0'], 'picture_y0': l['y0'], 'picture_x1': l['x1'], 'picture_y1': l['y1'],
             'cell_x0': l['cell_x0'], 'cell_y0': l['cell_y0'], 'cell_x1': l['cell_x1'], 'cell_y1': l['cell_y1'],
             'figure_file': l['figure_file'], 'hum_audio': l['hum_audio']}
            for l in sorted(layout, key=lambda r: r['figure'])]


def write_scoring_key(rows):
    """scoring-key.csv at the repository root: every page's figure windows in one table, for the researchers."""
    with open(ROOT / 'scoring-key.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n')
        w.writeheader(); w.writerows(rows)
    print(f'scoring-key.csv: {len(rows)} rows')


if __name__ == '__main__':
    key = []
    for p in PAGES:
        key += build(p)
    write_scoring_key(key)
