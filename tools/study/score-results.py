"""Score the participants' results: which figure each orange square was put on, and whether that is right.

    python tools/study/score-results.py FOLDER_OR_FILES … [--out OUTPUT_FOLDER] [--key scoring-key.csv] [--repo REPOSITORY]

Run it where it is in the repository: it needs the repository's static/ folder for the file-name check below. A copy
outside the repository stops with a message unless --repo names the repository folder.

Give it the folder(s) with the participants' files (searched with all sub-folders) or single files. It reads either
    P07-g1-map1-results.json                         the file the page downloads, or
    P07-g1-map1-results.csv + P07-g1-map1-log.json   the pair that tools/study/results-to-csv.py makes from it.
When both forms of the same download are there, the .json is used. A repeat download (P07-g1-map1-results (1).json)
is read too: per participant and page only the file downloaded last is scored, and the others are named in the
output (column other_files).

It writes four CSV files into OUTPUT_FOLDER (default: scoring-output, in the current folder), UTF-8 with a byte
order mark so that Excel shows Japanese correctly:

    answers.csv    one row per orange square per participant and page: where it should go, where it went, yes/no/unclear
    summary.csv    one row per participant and page: score, plays, moves, recategorizations, times, warnings
    per-sound.csv  one row per page and sound (squares and hum circles): totals over all participants
    events.csv     every logged event of every scored file, one per row, for your own analysis

How a square is scored (see STUDY-LAYOUT.md, "The scoring key"):
  * Its final x, y (board pixels) is looked up in the page's figure windows from scoring-key.csv, twice: once with
    the picture windows, once with the cell windows (picture plus margin). A window includes its left and top edge
    and excludes its right and bottom edge.
  * yes = inside the window of its correct figure; no = inside another figure's window; unclear = inside no figure
    window (the middle box, a margin, the top band, outside the board), a position that cannot be read, or an
    answer that the three sources below do not agree on. unclear_reason says which.
  * The correct figure is taken from three sources, which must agree: the results file's desc::correct_figure,
    scoring-key.csv (correct_square), and the file names (the square's sound Ta5.wav belongs to the figure whose
    picture is figures/Ta5_old.png or figures/Ta5.png in static/<page>/).

Needs only Python 3.8 or later.
"""
import argparse
import csv
import json
import re
import statistics
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STATIC = ROOT / 'static'   # where the pages' pictures and sounds are; set by find_static() in main()
CALIB_MARKER = '__PLEWMAP_CALIB__'
PAGE_RE = re.compile(r'g[12]-map[12]', re.I)
# P07-g1-map1-results.json, P07-g1-map1-results (1).json (a repeat download), and what results-to-csv.py makes of
# them: P07-g1-map1-results.csv, P07-g1-map1 (1)-results.csv. The participant part may hold '-'.
FILE_RE = re.compile(r'^(?P<pid>.+)-(?P<page>g[12]-map[12])(?P<copy2> \(\d+\))?-results(?P<copy> \(\d+\))?\.(?P<ext>json|csv)$', re.I)


def download_id(path):
    """The same download in either form (.json, or .csv + log) gets the same id."""
    m = FILE_RE.match(path.name)
    return (str(path.parent), m.group('pid'), m.group('page').lower(), (m.group('copy') or m.group('copy2') or '').strip())


# ---------------------------------------------------------------- the key

def load_key(key_path):
    """page -> {'figures': {n: row}, 'start': row, 'square_figure': {letter: n}}"""
    pages = defaultdict(lambda: {'figures': {}, 'start': None, 'square_figure': {}})
    with open(key_path, encoding='utf-8-sig', newline='') as f:
        for r in csv.DictReader(f):
            for k in ('picture_x0', 'picture_y0', 'picture_x1', 'picture_y1', 'cell_x0', 'cell_y0', 'cell_x1', 'cell_y1'):
                r[k] = float(r[k])
            n = int(r['figure'])
            p = pages[r['page']]
            if n == 0:
                p['start'] = r
            else:
                p['figures'][n] = r
                if r['correct_square']:
                    p['square_figure'][r['correct_square']] = n
    return dict(pages)


def find_static(repo_arg, key_path):
    """The repository's static/ folder, which holds static/g1-map1/g1-map1-layout.csv and the pictures and sounds.
    Looked for in --repo, where this script sits in the repository, by the scoring key, and in the current folder."""
    tries = [Path(repo_arg)] if repo_arg else []
    tries += [ROOT, *Path(key_path).resolve().parents, *Path.cwd().resolve().parents, Path.cwd()]
    for t in tries:
        for c in (t, t / 'static'):
            if (c / 'g1-map1' / 'g1-map1-layout.csv').exists():
                return c
    return None


def figure_from_filenames(page, sound):
    """The figure whose picture file has the sound's stem (Ta5.wav -> figures/Ta5_old.png), from the repository."""
    stem = Path(sound or '').stem
    if not stem:
        return None, 'no sound file named'
    layout = STATIC / page / f'{page}-layout.csv'
    if not layout.exists():
        return None, f'{layout.name} not found'
    with open(layout, encoding='utf-8', newline='') as f:
        for r in csv.DictReader(f):
            pic = Path(r['figure_file']).stem
            if r['figure'] != '0' and re.sub(r'_old$', '', pic) == stem:
                if not (STATIC / page / r['figure_file']).exists():
                    return None, f'{r["figure_file"]} missing in static/{page}/'
                if not (STATIC / page / sound).exists():
                    return None, f'{sound} missing in static/{page}/'
                return int(r['figure']), ''
    return None, f'no picture for {stem} in {layout.name}'


def window_of(key_page, x, y, kind):
    """kind 'picture' or 'cell'. Returns a figure number, 'start area', or 'none'."""
    if x is None or y is None:
        return 'none'
    for n, r in key_page['figures'].items():
        if r[kind + '_x0'] <= x < r[kind + '_x1'] and r[kind + '_y0'] <= y < r[kind + '_y1']:
            return n
    s = key_page['start']
    if s and s['cell_x0'] <= x < s['cell_x1'] and s['cell_y0'] <= y < s['cell_y1']:
        return 'start area'
    return 'none'


def where_label(w):
    return {'start area': 'start area (middle box)', 'none': 'no figure (margin, top band or outside)'}.get(w, w)


# ---------------------------------------------------------------- reading the files

def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def parse_time(t):
    if not t:
        return None
    try:
        return datetime.fromisoformat(str(t).replace('Z', '+00:00'))
    except ValueError:
        return None


def seconds(a, b):
    return round((b - a).total_seconds(), 3) if a and b else ''


def read_csv_rows(path):
    with open(path, encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    return [r for r in rows if (r.get('ID') or '') != CALIB_MARKER]


def find_files(args):
    found = []
    for a in map(Path, args):
        if a.is_dir():
            found += [p for p in a.rglob('*') if p.is_file() and FILE_RE.match(p.name)]
        elif a.is_file():
            found.append(a)
        else:
            print(f'not found: {a}')
    return sorted(set(found))


def load_download(path):
    """One download as {'rows', 'log', 'source', 'problems'}; None if the file is not a results file."""
    m = FILE_RE.match(path.name)
    problems = []
    if path.suffix.lower() == '.json':
        try:
            data = json.loads(path.read_text(encoding='utf-8-sig'))
        except (ValueError, UnicodeDecodeError) as e:
            print(f'skipped {path}: not readable JSON ({e})')
            return None
        if not isinstance(data, dict) or 'results' not in data:
            print(f'skipped {path}: not a results file')
            return None
        rows, log, source = (data.get('results') or {}).get('rows') or [], data.get('log') or {}, path.name
    else:
        rows = read_csv_rows(path)
        log_path = path.with_name(path.name.replace('-results', '-log', 1).rsplit('.', 1)[0] + '.json')
        log = {}
        if log_path.exists():
            try:
                log = json.loads(log_path.read_text(encoding='utf-8-sig'))
            except ValueError:
                problems.append(f'{log_path.name} not readable')
        else:
            problems.append(f'no log file {log_path.name}: plays, moves and times are missing')
        source = path.name + (' + ' + log_path.name if log_path.exists() else '')
    page = Path(log.get('dataset') or '').stem.lower()
    if not PAGE_RE.fullmatch(page or ''):
        page = (m.group('page').lower() if m else '') or next((r.get('condition') for r in rows if r.get('condition')), '')
    pid = str(log.get('participant') or '').strip() or next((r.get('participant_id') for r in rows if r.get('participant_id')), '') \
        or (m.group('pid').replace('_', ' ') if m else '')
    exported = parse_time(log.get('exported')) or max((parse_time(e.get('time')) for e in log.get('events', [])
                                                     if e.get('type') == 'download'), default=None)
    return {'path': path, 'source': source, 'rows': rows, 'log': log, 'page': page, 'participant': pid,
            'exported': exported, 'problems': problems}


def choose_downloads(paths):
    """Drop a .csv when the .json of the same download is there; keep the latest download per participant and page."""
    json_ids = {download_id(p) for p in paths if p.suffix.lower() == '.json' and FILE_RE.match(p.name)}
    loaded, skipped = [], []
    for p in paths:
        if FILE_RE.match(p.name) is None:
            # A …-log.json made by results-to-csv.py is read together with its …-results.csv, so it is not skipped.
            if not (re.search(r'-log\.json$', p.name, re.I) and p.with_name(re.sub(r'-log\.json$', '-results.csv', p.name, flags=re.I)).exists()):
                skipped.append(p.name)
            continue
        if p.suffix.lower() == '.csv' and download_id(p) in json_ids:
            continue
        d = load_download(p)
        if d:
            loaded.append(d)
    if skipped:
        print(f'skipped {len(skipped)} file(s) not named like a results file (…-g1-map1-results.json or .csv): '
              + ', '.join(skipped))
    groups = defaultdict(list)
    for d in loaded:
        groups[(d['participant'], d['page'])].append(d)
    chosen = []
    for _, ds in sorted(groups.items()):
        ds.sort(key=lambda d: (d['exported'].timestamp() if d['exported'] else float('-inf'), d['path'].name))
        best = ds[-1]
        best['others'] = [d['source'] for d in ds[:-1]]
        chosen.append(best)
    return chosen


# ---------------------------------------------------------------- scoring one download

def analyse(d, key):
    page, rows, log = d['page'], d['rows'], d['log']
    kp = key.get(page)
    warnings = list(d['problems'])
    if kp is None:
        warnings.append(f'page "{page}" is not in the scoring key')
        kp = {'figures': {}, 'start': None, 'square_figure': {}}
    started = parse_time(log.get('started'))
    events = log.get('events') or []
    t0 = started or (parse_time(events[0].get('time')) if events else None)

    item_kind = {r.get('ID'): r.get('kind', '') for r in rows}
    item_stim = {r.get('ID'): r.get('desc::stimulus', '') for r in rows}
    plays, moves, recats, off_moves, path_cells = Counter(), Counter(), Counter(), Counter(), defaultdict(list)
    first_play, first_move, last_fig, first_fig = {}, {}, {}, {}
    flat, prev_t = [], None
    for i, e in enumerate(events, 1):
        t, item, typ = parse_time(e.get('time')), e.get('item', ''), e.get('type', '')
        row = {'participant_id': d['participant'], 'page': page, 'source_file': d['source'], 'event': i,
               'time': e.get('time', ''), 'seconds_since_start': seconds(t0, t), 'seconds_since_previous': seconds(prev_t, t),
               'type': typ, 'item': item, 'item_kind': item_kind.get(item, ''), 'stimulus': item_stim.get(item, ''),
               'from_x': '', 'from_y': '', 'from_figure_cell': '', 'to_x': '', 'to_y': '', 'to_figure_cell': '',
               'to_figure_picture': '', 'detail': e.get('error') or e.get('file') or e.get('label') or ''}
        prev_t = t or prev_t
        if typ == 'play':
            plays[item] += 1
            first_play.setdefault(item, t)
        elif typ == 'move':
            fx, fy = num((e.get('from') or {}).get('x')), num((e.get('from') or {}).get('y'))
            tx, ty = num((e.get('to') or {}).get('x')), num((e.get('to') or {}).get('y'))
            fc, tc, tp = window_of(kp, fx, fy, 'cell'), window_of(kp, tx, ty, 'cell'), window_of(kp, tx, ty, 'picture')
            row.update({'from_x': fx, 'from_y': fy, 'from_figure_cell': fc, 'to_x': tx, 'to_y': ty,
                        'to_figure_cell': tc, 'to_figure_picture': tp})
            moves[item] += 1
            first_move.setdefault(item, t)
            path_cells[item].append(tc)
            if isinstance(tc, int):
                if item in last_fig and last_fig[item] != tc:
                    recats[item] += 1
                last_fig[item] = tc
                first_fig.setdefault(item, tc)
            else:
                off_moves[item] += 1
        flat.append(row)

    answers = []
    for r in rows:
        if r.get('kind') != 'recording':
            continue
        sq, sound = r.get('ID', ''), r.get('med::audio', '')
        x, y = num(r.get('x')), num(r.get('y'))
        reasons = []
        sources = {'results file': num(r.get('desc::correct_figure')), 'scoring key': kp['square_figure'].get(sq)}
        by_name, why = figure_from_filenames(page, sound)
        sources['file names'] = by_name
        if why:
            reasons.append('file names: ' + why)
        vals = {int(v) for v in sources.values() if v is not None}
        if len(vals) == 1 and all(v is not None for v in sources.values()):
            correct = vals.pop()
        else:
            correct = None
            reasons.append('answer sources disagree: ' + ', '.join(f'{k} {"?" if v is None else int(v)}' for k, v in sources.items()))
        if x is None or y is None:
            reasons.append('final position missing or not a number')
        cr = kp['figures'].get(correct, {}) if correct else {}
        out = {'participant_id': d['participant'], 'page': page, 'group': cr.get('group', ''), 'map': cr.get('map', ''),
               'style': cr.get('style', ''), 'sentence_set': cr.get('sentence_set', ''), 'source_file': d['source'],
               'downloaded_at': log.get('exported', ''), 'square': sq, 'sound': sound, 'stimulus': r.get('desc::stimulus', ''),
               'correct_figure': correct or '', 'correct_figure_stimulus': cr.get('stimulus', '')}
        for k in ('picture_x0', 'picture_y0', 'picture_x1', 'picture_y1', 'cell_x0', 'cell_y0', 'cell_x1', 'cell_y1'):
            out['correct_' + k] = cr.get(k, '')
        out.update({'final_x': '' if x is None else x, 'final_y': '' if y is None else y})
        for kind in ('picture', 'cell'):
            w = window_of(kp, x, y, kind)
            out[f'placed_figure_{kind}'] = where_label(w) if x is not None and y is not None else 'position not readable'
            out[f'placed_stimulus_{kind}'] = kp['figures'][w]['stimulus'] if isinstance(w, int) else ''
            if correct is None or x is None or y is None:
                verdict = 'unclear'
            elif not isinstance(w, int):
                verdict = 'unclear'
                reasons.append(f'{kind} window: {where_label(w)}')
            else:
                verdict = 'yes' if w == correct else 'no'
            out[f'correct_{kind}'] = verdict
        last_move_to = next((f for f in reversed(flat) if f['type'] == 'move' and f['item'] == sq), None)
        out.update({
            'plays': plays[sq], 'moves': moves[sq], 'recategorizations': recats[sq], 'moves_off_figures': off_moves[sq],
            'first_figure_cell': first_fig.get(sq, ''),
            'first_choice_correct': '' if sq not in first_fig or correct is None else ('yes' if first_fig[sq] == correct else 'no'),
            'figure_path_cell': ' > '.join(str(c) for c in path_cells[sq]),
            'seconds_to_first_play': seconds(t0, first_play.get(sq)), 'seconds_to_first_move': seconds(t0, first_move.get(sq)),
            'played_before_first_move': '' if sq not in first_move else
                ('yes' if sq in first_play and first_play[sq] <= first_move[sq] else 'no'),
            'log_matches_final': '' if last_move_to is None else
                ('yes' if last_move_to['to_x'] == x and last_move_to['to_y'] == y else 'no'),
            'unclear_reason': '; '.join(dict.fromkeys(reasons)),
        })
        if out['log_matches_final'] == 'no':
            warnings.append(f'square {sq}: last logged move differs from the final position')
        answers.append(out)

    # figures holding 0 or 2+ squares (cell windows)
    held = Counter(a['placed_figure_cell'] for a in answers if isinstance(window_of(kp, num(a['final_x']), num(a['final_y']), 'cell'), int))
    doubles = sorted(f for f, c in held.items() if c > 1)
    empty = sorted(n for n in kp['figures'] if n not in held)
    for a in answers:
        others = [b['square'] for b in answers if b is not a and b['placed_figure_cell'] == a['placed_figure_cell']
                  and isinstance(window_of(kp, num(b['final_x']), num(b['final_y']), 'cell'), int)]
        a['shares_figure_with'] = ' '.join(others)

    ev_times = [parse_time(e.get('time')) for e in events]
    act = [t for t, e in zip(ev_times, events) if t and e.get('type') in ('play', 'move')]
    moves_t = [t for t, e in zip(ev_times, events) if t and e.get('type') == 'move']
    sq_ids = [a['square'] for a in answers]
    summary = {
        'participant_id': d['participant'], 'page': page, 'group': answers[0]['group'] if answers else '',
        'map': answers[0]['map'] if answers else '', 'style': answers[0]['style'] if answers else '',
        'source_file': d['source'], 'other_files': ' | '.join(d.get('others', [])),
        'started': log.get('started', ''), 'downloaded_at': log.get('exported', ''),
        'seconds_load_to_download': seconds(started, parse_time(log.get('exported'))),
        'seconds_first_to_last_action': seconds(act[0], act[-1]) if act else '',
        'seconds_to_first_play': seconds(t0, act[0]) if act else '',
        'seconds_last_move_to_download': seconds(moves_t[-1], parse_time(log.get('exported'))) if moves_t else '',
        'squares': len(answers),
        'correct_cell': sum(a['correct_cell'] == 'yes' for a in answers),
        'wrong_cell': sum(a['correct_cell'] == 'no' for a in answers),
        'unclear_cell': sum(a['correct_cell'] == 'unclear' for a in answers),
        'correct_picture': sum(a['correct_picture'] == 'yes' for a in answers),
        'wrong_picture': sum(a['correct_picture'] == 'no' for a in answers),
        'unclear_picture': sum(a['correct_picture'] == 'unclear' for a in answers),
        'first_choice_correct': sum(a['first_choice_correct'] == 'yes' for a in answers),
        'square_plays': sum(plays[s] for s in sq_ids),
        'hum_plays': sum(c for i, c in plays.items() if item_kind.get(i) == 'hum'),
        'squares_never_played': ' '.join(s for s in sq_ids if not plays[s]),
        'squares_moved_before_played': ' '.join(a['square'] for a in answers if a['played_before_first_move'] == 'no'),
        'no_sound_events': sum(e.get('type') == 'no-sound' for e in events),
        'play_errors': sum(e.get('type') == 'play-error' for e in events),
        'moves': sum(moves.values()), 'recategorizations': sum(recats.values()), 'moves_off_figures': sum(off_moves.values()),
        'figures_with_2_or_more_squares': ' '.join(map(str, doubles)), 'empty_figures': ' '.join(map(str, empty)),
        'downloads_in_log': sum(e.get('type') == 'download' for e in events),
        'warnings': '; '.join(dict.fromkeys(warnings)),
    }
    return answers, summary, flat, plays, item_kind, item_stim


# ---------------------------------------------------------------- totals per sound

def per_sound(all_answers, all_plays, key):
    out = []
    by = defaultdict(list)
    for a in all_answers:
        by[(a['page'], a['square'])].append(a)
    for (page, sq), rows in sorted(by.items()):
        n = len(rows)
        p = [r['plays'] for r in rows]
        rc = [r['recategorizations'] for r in rows]
        wrong = Counter(r['placed_figure_cell'] for r in rows if r['correct_cell'] == 'no')
        top = wrong.most_common(1)[0] if wrong else ('', 0)
        kp = key.get(page, {'figures': {}})
        pct = lambda k, v: round(100 * sum(r[k] == v for r in rows) / n, 1)
        out.append({'page': page, 'item': sq, 'item_kind': 'recording', 'stimulus': rows[0]['stimulus'],
                    'correct_figure': rows[0]['correct_figure'], 'participants': n,
                    'yes_cell': sum(r['correct_cell'] == 'yes' for r in rows), 'pct_yes_cell': pct('correct_cell', 'yes'),
                    'yes_picture': sum(r['correct_picture'] == 'yes' for r in rows), 'pct_yes_picture': pct('correct_picture', 'yes'),
                    'unclear_cell': sum(r['correct_cell'] == 'unclear' for r in rows),
                    'first_choice_correct': sum(r['first_choice_correct'] == 'yes' for r in rows),
                    'plays_total': sum(p), 'plays_mean': round(statistics.mean(p), 2), 'plays_median': statistics.median(p),
                    'plays_min': min(p), 'plays_max': max(p),
                    'recategorizations_total': sum(rc), 'recategorizations_mean': round(statistics.mean(rc), 2),
                    'most_common_wrong_figure': top[0], 'most_common_wrong_stimulus':
                        kp['figures'][top[0]]['stimulus'] if isinstance(top[0], int) and top[0] in kp['figures'] else '',
                    'most_common_wrong_count': top[1]})
    hums = defaultdict(list)
    for (pid, page), (plays, kinds, stims) in all_plays.items():
        for item, kind in kinds.items():
            if kind == 'hum':
                hums[(page, item, stims.get(item, ''))].append(plays[item])
    for (page, item, stim), p in sorted(hums.items()):
        out.append({'page': page, 'item': item, 'item_kind': 'hum', 'stimulus': stim, 'participants': len(p),
                    'plays_total': sum(p), 'plays_mean': round(statistics.mean(p), 2), 'plays_median': statistics.median(p),
                    'plays_min': min(p), 'plays_max': max(p)})
    return out


def write_csv(path, rows, fields=None):
    fields = fields or (list(rows[0]) if rows else [])
    if rows:
        for r in rows:
            for k in r:
                if k not in fields:
                    fields.append(k)
    with open(path, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction='ignore')
        w.writeheader()
        w.writerows(rows)
    print(f'{path}: {len(rows)} rows')


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('inputs', nargs='+', help='folders or files with the participants\' results')
    ap.add_argument('--out', default='scoring-output', help='folder for the four CSV files (default: scoring-output)')
    ap.add_argument('--key', default=str(ROOT / 'scoring-key.csv'), help='the scoring key (default: the repository\'s)')
    ap.add_argument('--repo', help='the repository folder (the one with static/ in it), if this script was copied out of it')
    a = ap.parse_args(argv)
    if not Path(a.key).exists():
        print(f'scoring key not found: {a.key}. Give it with --key path/to/scoring-key.csv')
        return 1
    global STATIC
    STATIC = find_static(a.repo, a.key)
    if STATIC is None:
        print('Stopped: the repository\'s static/ folder was not found, so the picture and sound file names cannot be\n'
              'checked and every square would come out "unclear". Run the script where it is in the repository\n'
              '(python3 path/to/plewperint/tools/study/score-results.py ...), or say where the repository is with\n'
              '--repo path/to/plewperint.')
        return 1
    key = load_key(a.key)
    downloads = choose_downloads(find_files(a.inputs))
    if not downloads:
        print('no results files found')
        return 1
    all_answers, summaries, events, plays = [], [], [], {}
    for d in downloads:
        ans, summ, flat, pl, kinds, stims = analyse(d, key)
        all_answers += ans
        summaries.append(summ)
        events += flat
        plays[(d['participant'], d['page'])] = (pl, kinds, stims)
        flag = f' — {summ["warnings"]}' if summ['warnings'] else ''
        print(f'{d["participant"]} {d["page"]}: right {summ["correct_cell"]}/{summ["squares"]} by cell '
              f'({summ["wrong_cell"]} wrong, {summ["unclear_cell"]} unclear), '
              f'{summ["correct_picture"]}/{summ["squares"]} by picture{flag}')
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    write_csv(out / 'answers.csv', all_answers)
    write_csv(out / 'summary.csv', summaries)
    write_csv(out / 'per-sound.csv', per_sound(all_answers, plays, key))
    write_csv(out / 'events.csv', events)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
