"""Turn participants' results files back into a results CSV and a log, one pair per file.

    python tools/study/results-to-csv.py P07-g1-map1-results.json [more files or folders …]

A folder is searched (not recursively) for *-results.json, and for repeat downloads that the browser saved as
*-results (1).json and so on. Next to each P07-g1-map1-results.json this writes:

    P07-g1-map1-results.csv   the table with the final positions and the calibration row, as the page wrote it
                              before it gave one file; it loads straight into the full Maplew editor
    P07-g1-map1-log.json      the session log, as the page wrote it before

A repeat download P07-g1-map1-results (1).json gives P07-g1-map1 (1)-results.csv and P07-g1-map1 (1)-log.json.

Each results CSV also gets two columns on every data row: participant_id (from the log's participant) and
condition (from the log's dataset file name, for example g1-map1.csv → g1-map1).

Needs only Python 3. Files that are not results files (no "results" part) are skipped with a message.
"""
import json
import re
import sys
from pathlib import Path

CALIB_MARKER = '__PLEWMAP_CALIB__'
META_COLS = ('participant_id', 'condition')
STUDY_PAGE_RE = re.compile(r'^(?P<id>.+)-(?P<cond>g[12]-map[12])-results(?: \(\d+\))?\.json$', re.I)
RESULTS_NAME_RE = re.compile(r'^(?P<base>.+)-results(?P<copy> \(\d+\))?\.json$', re.I)


def csv_cell(v):
    v = '' if v is None else str(v)
    return '"' + v.replace('"', '""') + '"' if any(c in v for c in '",\n\r') else v


def meta_for_file(data, path):
    log = data.get('log') or {}
    participant_id = str(log.get('participant') or '').strip()
    dataset = log.get('dataset') or ''
    condition = Path(dataset).stem if dataset else ''
    m = STUDY_PAGE_RE.match(path.name)
    if not condition and m:
        condition = m.group('cond')
    if not participant_id and m:
        participant_id = m.group('id').replace('_', ' ')
    return participant_id, condition


def results_csv(results, participant_id='', condition=''):
    """Table CSV: original columns, participant_id and condition, then the calibration row."""
    base_headers = results['headers']
    headers = list(base_headers) + list(META_COLS)
    lines = [','.join(csv_cell(h) for h in headers)]
    for row in results['rows']:
        cells = [row.get(h, '') for h in base_headers] + [participant_id, condition]
        lines.append(','.join(csv_cell(c) for c in cells))
    if results.get('calib') and len(base_headers) > 1:
        calib = json.dumps(results['calib'], separators=(',', ':'), ensure_ascii=False)
        tail = [CALIB_MARKER, calib] + [''] * (len(base_headers) - 2) + ['', '']
        lines.append(','.join(csv_cell(v) for v in tail))
    return '\n'.join(lines)


def convert(path):
    data = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(data, dict) or 'results' not in data:
        print(f'skipped {path.name}: not a results file')
        return False
    m = RESULTS_NAME_RE.match(path.name)
    base = m.group('base') + (m.group('copy') or '') if m else path.stem
    pid, cond = meta_for_file(data, path)
    (path.parent / f'{base}-results.csv').write_text(
        results_csv(data['results'], pid, cond), encoding='utf-8', newline='')
    if data.get('log') is not None:
        (path.parent / f'{base}-log.json').write_text(json.dumps(data['log'], indent=2, ensure_ascii=False),
                                                      encoding='utf-8', newline='')
    print(f'{path.name} -> {base}-results.csv, {base}-log.json')
    return True


def main(args):
    if not args:
        print(__doc__)
        return 1
    files = []
    for a in map(Path, args):
        files += sorted(p for p in a.glob('*-results*.json') if RESULTS_NAME_RE.match(p.name)) if a.is_dir() else [a]
    done = sum(convert(f) for f in files)
    print(f'{done} of {len(files)} file(s) converted')
    return 0 if done == len(files) else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
