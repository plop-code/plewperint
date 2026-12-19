#!/usr/bin/env node
/*
 * Behaviour and break tests for plew-map.html.
 *
 *   node tools/checks/behaviour.js                 # test the working tree
 *   node tools/checks/behaviour.js --html old.html # test another copy of the tool file
 *   node tools/checks/behaviour.js --only B1       # run checks whose id starts with B1
 *   node tools/checks/behaviour.js --big           # also run the slow 200,000-row checks
 *
 * Needs Node 18+ and Playwright (`npm i playwright && npx playwright install chromium`).
 * No Hugo needed: example pages are exercised by setting window.PLEW_EXAMPLE the way
 * layouts/_default/example-map.html does, against the files in static/examples/.
 *
 * Output: one line per check.
 *   PASS <id> | <what was observed>
 *   FAIL <id> | <what was observed> | expected <what should have been>
 *   INFO <id> | <timings and other numbers that vary from run to run>
 * PASS/FAIL lines contain no timings, so two runs can be compared with `diff`
 * (see "Record, then diff" in tools/code-userguide-review.md). Exit code 1 if any FAIL.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const argVal = (flag)=>{ const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
const HTML = path.resolve(argVal('--html') || path.join(ROOT, 'plew-map.html'));
const ONLY = argVal('--only');
const BIG = args.includes('--big');

let playwright;
try { playwright = require('playwright'); }
catch (e) { console.error('Playwright is not installed. Run: npm i playwright && npx playwright install chromium'); process.exit(2); }

// ── tiny static server: repo root, with /__tool.html mapped to the file under test ──
const MIME = { '.html':'text/html', '.json':'application/json', '.csv':'text/csv', '.png':'image/png', '.jpg':'image/jpeg',
  '.wav':'audio/wav', '.flac':'audio/flac', '.txt':'text/plain', '.eaf':'application/xml', '.TextGrid':'text/plain' };
const serverLog = { inFlight:0, maxInFlight:0, order:[] };
const server = http.createServer((req, res)=>{
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url.startsWith('/__fixture/')) return fixture(url, res);
  const file = url === '/__tool.html' ? HTML : path.join(ROOT, url);
  if (!file.startsWith(ROOT) && file !== HTML) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf)=>{
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
});
// Synthetic example dataset used by the P2 checks. Each file is held for 120 ms so that
// overlapping requests are visible in serverLog.maxInFlight.
const FIX_FILES = ['a.csv', 'm1.wav', 'm2.wav', 'm3.wav', 'm4.wav', 'm5.wav', 'm6.wav', 'm7.wav'];
const FIX_FILES_JOINED = FIX_FILES.join(',');
function fixture(url, res){
  const name = url.replace('/__fixture/', '');
  const send = (code, body, type)=>{ res.writeHead(code, { 'Content-Type': type || 'text/plain' }); res.end(body); };
  if (name === 'ok/manifest.json') return send(200, JSON.stringify({ files: FIX_FILES }), 'application/json');
  if (name === 'missing/manifest.json') return send(200, JSON.stringify({ files: ['a.csv', 'gone.wav', 'm1.wav'] }), 'application/json');
  if (name === 'nofiles/manifest.json') return send(200, JSON.stringify({ version: 1, locX: 'x' }), 'application/json');
  const base = name.split('/').pop();
  if (base === 'gone.wav') return send(404, 'nope');
  if (base === 'tone.wav'){ res.writeHead(200, { 'Content-Type':'audio/wav' }); return res.end(TONE_WAV); }   // PART checks: a real, playable sound
  serverLog.inFlight++; serverLog.maxInFlight = Math.max(serverLog.maxInFlight, serverLog.inFlight);
  serverLog.order.push(base);
  setTimeout(()=>{
    serverLog.inFlight--;
    if (base === 'a.csv') return send(200, 'name,loc::x,loc::y,med::audio\nA,1,2,m1.wav\nB,3,4,m2.wav\nC,5,6,m7.wav', 'text/csv');
    send(200, Buffer.alloc(64), 'audio/wav');
  }, 120);
}

// One second of a 8 kHz sine tone, as a valid WAV file.
const TONE_WAV = (()=>{
  const sr = 8000, n = sr, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * Math.sin(i / 5)), 44 + i * 2);
  return b;
})();

const results = [];
function report(kind, id, observed, expected){
  const line = `${kind} ${id} | ${observed}` + (kind === 'FAIL' && expected ? ` | expected ${expected}` : '');
  results.push({ kind, id }); console.log(line);
}
const hash = (s)=>crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

(async ()=>{
  await new Promise(r=>server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}`;
  const browser = await playwright.chromium.launch();

  // Open the tool. `boot` is JS run before the page's own script (as the Hugo layouts do).
  async function open(boot){
    const page = await browser.newPage({ viewport:{ width:1400, height:900 } });
    page.errors = [];
    page.on('pageerror', e=>page.errors.push(e.message));
    page.on('dialog', d=>d.accept());
    await page.route('**/cdnjs.cloudflare.com/**', r=>r.abort());   // html2canvas: keep runs offline and identical
    if (boot) await page.addInitScript(boot);
    await page.goto(BASE + '/__tool.html');
    // Helpers available to every check, inside the page.
    await page.evaluate(()=>{
      window.T = {
        wait: (ms)=>new Promise(r=>setTimeout(r, ms)),
        csvFile: (text, name)=>new File([text], name || 'data.csv'),
        async png(name, w, h){
          const cv = document.createElement('canvas'); cv.width = w || 400; cv.height = h || 300;
          const g = cv.getContext('2d'); g.fillStyle = '#ccddee'; g.fillRect(0, 0, cv.width, cv.height);
          const blob = await new Promise(r=>cv.toBlob(r, 'image/png'));
          return new File([blob], name || 'map.png', { type:'image/png' });
        },
        async frame(){ useBlankFrame(); await T.wait(250); },
        pts: ()=>document.querySelectorAll('#overlay .pt-shape').length,
        inFrame(){   // points whose centre lies inside the image
          let n = 0;
          document.querySelectorAll('#overlay .pt-shape').forEach(el=>{
            const b = el.getBBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2;
            if (x >= 0 && x <= S.imgW && y >= 0 && y <= S.imgH) n++;
          });
          return n;
        },
        edges: ()=>JSON.stringify(S.calib.edges),
        edgeInputs: ()=>['edgeL','edgeR','edgeT','edgeB'].map(id=>document.getElementById(id).value).join(','),
        type(id, v){ const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change')); },
        select(id, v){ const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change')); },
        status: (id)=>document.getElementById(id).className + ': ' + document.getElementById(id).textContent,
        svg: ()=>document.getElementById('overlay').innerHTML,
        visible: (id)=>getComputedStyle(document.getElementById(id)).display !== 'none'
      };
    });
    return page;
  }
  async function waitExample(page){
    await page.waitForFunction(()=>!document.getElementById('datasetLoadingBanner').classList.contains('active'), null, { timeout:180000 });
    await page.waitForTimeout(400);
  }
  async function check(id, expected, fn){
    if (ONLY && !id.startsWith(ONLY)) return;
    let page;
    try {
      const out = await fn(async (boot)=>(page = await open(boot)));
      const observed = typeof out.observed === 'string' ? out.observed : JSON.stringify(out.observed);
      const errs = page && page.errors.length ? ` | page errors: ${page.errors.join('; ')}` : '';
      report(out.ok && !errs ? 'PASS' : 'FAIL', id, observed + errs, expected);
      if (out.info) report('INFO', id, out.info);
    } catch (e) {
      report('FAIL', id, 'check threw: ' + String(e.message).split('\n')[0], expected);
    } finally { if (page) await page.close(); }
  }

  const TABLE_A = 'name,loc::x,loc::y,dim::g\nA,1,2,u\nB,3,4,v\nC,2,3,u';
  const TABLE_B = 'name,loc::x,loc::y,dim::g\nA,1000,2000,u\nB,3000,4000,v\nC,2000,3000,u';

  // ════════ SMOKE: the editor and every example still work ════════
  await check('SMOKE-open', 'no errors, empty state shown', async (open)=>{
    const p = await open();
    const o = await p.evaluate(()=>({ empty:T.visible('emptyState'), stage:T.visible('mapStage') }));
    return { ok:o.empty && !o.stage, observed:o };
  });
  for (const [id, fn, n] of [['SMOKE-demo-atlas', 'loadDemoALI', 24], ['SMOKE-demo-toeic', 'loadDemoTOEIC', 90]]){
    await check(id, `${n} points, all inside the image, calibration not prefilled`, async (open)=>{
      const p = await open();
      const o = await p.evaluate(async (fn)=>{ window[fn](); await T.wait(500);
        return { pts:T.pts(), inFrame:T.inFrame(), prefilled:S.calib.prefilled, edges:T.edges(), svg:T.svg() }; }, fn);
      return { ok:o.pts === n && o.inFrame === n && o.prefilled === false, observed:{ pts:o.pts, inFrame:o.inFrame, prefilled:o.prefilled, edges:o.edges, svg:hash(o.svg) } };
    });
  }
  const EXAMPLES = fs.readdirSync(path.join(ROOT, 'content', 'examples')).filter(f=>f !== '_index.md').map(f=>{
    const t = fs.readFileSync(path.join(ROOT, 'content', 'examples', f), 'utf8');
    const m = t.match(/manifest\s*=\s*"([^"]+)"/), s = t.match(/setup\s*=\s*"([^"]+)"/);
    return { page:f.replace(/\.md$/, ''), manifest:m && m[1], setup:s && s[1] };
  }).filter(e=>e.manifest).sort((a, b)=>a.page.localeCompare(b.page));
  for (const ex of EXAMPLES){
    await check('SMOKE-example-' + ex.page, 'loads without error; every row with numeric coordinates is drawn or filtered', async (open)=>{
      const boot = `window.PLEW_HUGO=true;window.PLEW_EXAMPLE=${JSON.stringify('static/' + ex.manifest)};` + (ex.setup ? `window.PLEW_SETUP=${JSON.stringify('static/' + ex.setup)};` : '');
      const p = await open(boot); await waitExample(p);
      const o = await p.evaluate(()=>({ rows:S.data.length, pts:T.pts(), inFrame:T.inFrame(), hidden:S.data.filter(r=>!rowVisible(r)).length, skipped:S.skipped,
        valid:S.calib.valid, prefilled:S.calib.prefilled, edges:T.edges(), basemaps:S.basemaps.length, media:Object.keys(S.media).length,
        align:Object.keys(S.alignFiles).length, input:document.getElementById('inputStatus').className, svg:T.svg() }));
      const ok = o.rows > 0 && o.valid && o.pts > 0 && o.pts + o.hidden + o.skipped >= o.rows && !/err/.test(o.input);
      const { svg, ...rest } = o;
      return { ok, observed:{ ...rest, svg:hash(svg) } };
    });
  }
  // Top-level content pages that load a dataset: the study pages (g1-map1 …).
  const PAGES = fs.readdirSync(path.join(ROOT, 'content')).filter(f=>f.endsWith('.md') && f !== '_index.md').map(f=>{
    const t = fs.readFileSync(path.join(ROOT, 'content', f), 'utf8');
    const m = t.match(/manifest\s*=\s*"([^"]+)"/), s = t.match(/setup\s*=\s*"([^"]+)"/);
    return { page:f.replace(/\.md$/, ''), manifest:m && m[1], setup:s && s[1] };
  }).filter(e=>e.manifest).sort((a, b)=>a.page.localeCompare(b.page));
  for (const pg of PAGES){
    await check('SMOKE-page-' + pg.page, 'loads without error; every row is drawn or filtered; the setup applies', async (open)=>{
      const boot = `window.PLEW_HUGO=true;window.PLEW_EXAMPLE=${JSON.stringify('static/' + pg.manifest)};` + (pg.setup ? `window.PLEW_SETUP=${JSON.stringify('static/' + pg.setup)};` : '');
      const p = await open(boot); await waitExample(p);
      const o = await p.evaluate(()=>({ rows:S.data.length, pts:T.pts(), inFrame:T.inFrame(), hidden:S.data.filter(r=>!rowVisible(r)).length,
        valid:S.calib.valid, locked:document.querySelectorAll('#overlay .pt-shape.locked').length, media:Object.keys(S.media).length,
        title:S.labels.title, input:document.getElementById('inputStatus').className, svg:T.svg() }));
      const ok = o.rows > 0 && o.valid && o.pts > 0 && o.pts + o.hidden >= o.rows && !/err/.test(o.input) && !/�/.test(o.title);
      const { svg, ...rest } = o;
      return { ok, observed:{ ...rest, svg:hash(svg) } };
    });
  }
  await check('SMOKE-record-and-edit', 'a click opens no record window; edit, undo and redo still change and restore the value', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async (csv)=>{
      await handleFiles([T.csvFile(csv)]); await T.frame();
      document.querySelector('#overlay .pt-shape').dispatchEvent(new MouseEvent('click', { bubbles:true }));
      const modalOpen = document.getElementById('modalOverlay').classList.contains('active');
      const title = document.getElementById('modalTitle').textContent;
      openRecordEditor(S.data[0]);
      document.querySelector('#recordEditorForm [name="dim::g"]').value = 'w';
      document.getElementById('recordEditorForm').dispatchEvent(new Event('submit', { cancelable:true }));
      const edited = S.data[0]['dim::g']; undo(); const undone = S.data[0]['dim::g']; redo(); const redone = S.data[0]['dim::g'];
      return { modalOpen, title, edited, undone, redone, pts:T.pts(), legend:legendCategories('dim::g').join('/') };
    }, TABLE_A);
    return { ok:!o.modalOpen && o.edited === 'w' && o.undone === 'u' && o.redone === 'w' && o.pts === 3, observed:o };
  });
  await check('SMOKE-save-reload', 'saved CSV reloads with the same rows and the same calibration, not prefilled', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async (csv)=>{
      await handleFiles([T.csvFile(csv)]); await T.frame();
      T.type('edgeL', 0); T.type('edgeR', 10); T.type('edgeT', 10); T.type('edgeB', 0);
      const saved = generateCSV();
      await handleFiles([T.csvFile(saved, 'data-calibrated.csv')]); await T.wait(100);
      return { rows:S.data.length, edges:T.edges(), prefilled:S.calib.prefilled, pts:T.pts(), inFrame:T.inFrame() };
    }, TABLE_A);
    return { ok:o.rows === 3 && o.edges === '{"L":0,"R":10,"T":10,"B":0}' && o.prefilled === false && o.inFrame === 3, observed:o };
  });
  await check('SMOKE-setup-roundtrip', 'exported setup re-applies encodings, filters and calibration', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async (csv)=>{
      await handleFiles([T.csvFile(csv)]); await T.frame();
      T.type('edgeL', 0); T.type('edgeR', 10); T.type('edgeT', 10); T.type('edgeB', 0);
      T.select('colorSel', 'dim::g'); T.select('shapeSel', 'dim::g'); setFilter('dim::g', 'v', false);
      const cfg = JSON.parse(JSON.stringify(buildVisualizationConfig()));
      await handleFiles([T.csvFile(csv)]); await T.wait(100);
      const fresh = { edges:T.edges(), pts:T.pts() };
      applyVisualizationConfig(cfg);
      return { fresh, edges:T.edges(), prefilled:S.calib.prefilled, pts:T.pts(), color:S.enc.color.col, shape:S.enc.shape.col, vOn:isFilterOn('dim::g', 'v') };
    }, TABLE_A);
    return { ok:o.edges === '{"L":0,"R":10,"T":10,"B":0}' && o.pts === 2 && o.color === 'dim::g' && o.vOn === false && o.prefilled === false, observed:o };
  });

  // ════════ PART: the participant page (click to play, locked items, the log, Finish) ════════
  const PART_TABLE = 'name,loc::x,loc::y,med::audio,lock::locked\nA,1,2,/__fixture/tone.wav,\nB,2.5,2.5,,\nC,2,3,/__fixture/tone.wav,TRUE\nD,1.5,3.5,/__fixture/tone.wav,no';
  const STUDY_BOOT = `window.PLEW_HUGO=true;window.PLEW_EXAMPLE='static/dataset/manifest.json';window.PLEW_SETUP='static/dataset/plew-setup-study.json';`;
  const partLoad = async (p)=>p.evaluate(async (csv)=>{ await handleFiles([T.csvFile(csv, 'part.csv')]); await T.frame(); }, PART_TABLE);
  const centre = async (p, idx)=>{ const b = await p.locator(`#overlay .pt-shape[data-row="${idx}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const drag = async (p, idx, dx, dy)=>{ const [x, y] = await centre(p, idx); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps:6 }); await p.mouse.up(); await p.waitForTimeout(150); };
  const xy = (p, idx)=>p.evaluate((i)=>[S.data[i]['loc::x'], S.data[i]['loc::y']].join(','), idx);

  await check('PART-page-chrome', 'sidebar, its toggle and plot-size buttons hidden; labels not editable; B does nothing; a dropped file is ignored', async (open)=>{
    const p = await open(); await partLoad(p);
    await p.keyboard.press('b');
    const o = await p.evaluate(async ()=>{
      const dt = new DataTransfer(); dt.items.add(T.csvFile('name,loc::x,loc::y\nZ,1,1', 'other.csv'));
      document.querySelector('.main-area').dispatchEvent(new DragEvent('drop', { dataTransfer:dt, bubbles:true, cancelable:true }));
      await T.wait(200);
      const hidden = (sel)=>getComputedStyle(document.querySelector(sel)).display === 'none';
      return { sidebar:hidden('#sidebar'), toggle:hidden('#sidebarToggle'), sizes:hidden('#stageSizeRow'), collapsed:document.getElementById('sidebar').classList.contains('collapsed'),
        editable:document.querySelectorAll('[contenteditable="true"]').length, rows:S.data.length, dataset:S.datasetName, bar:T.visible('participantBar'),
        instructions:document.getElementById('instructionLine').textContent === DEFAULT_INSTRUCTIONS };
    });
    return { ok:o.sidebar && o.toggle && o.sizes && !o.collapsed && o.editable === 0 && o.rows === 4 && o.dataset === 'part.csv' && o.bar && o.instructions, observed:o };
  });
  await check('PART-lock-column', 'lock:: is its own role: never an encoding, not in the tooltip; TRUE locks, "no" and blank do not; no padlock is shown', async (open)=>{
    const p = await open(); await partLoad(p);
    const o = await p.evaluate(()=>({ role:S.cols['lock::locked'].role, candidates:encCandidates().includes('lock::locked'), tooltip:excludeFromTooltip('lock::locked'),
      locked:S.data.map(rowLocked).join(','), padlocks:[...document.querySelectorAll('#overlay .pt-lock')].filter(e=>getComputedStyle(e).display !== 'none').length,
      classes:[...document.querySelectorAll('#overlay .pt-shape')].map(e=>e.classList.contains('locked') ? 'L' : e.classList.contains('draggable') ? 'D' : '?').join(''),
      upper:(()=>{ const pp = parsePrefix('LOCK::fixed'); return pp && pp.type; })() }));
    return { ok:o.role === 'lock' && !o.candidates && o.tooltip && o.locked === 'false,false,true,false' && o.padlocks === 0 && o.classes === 'DDLD' && o.upper === 'lock', observed:o };
  });
  await check('PART-click-plays', 'a click plays the item\'s sound with no record window; a second click stops it; another item takes over', async (open)=>{
    const p = await open(); await partLoad(p);
    const st = ()=>p.evaluate(()=>({ playing:S.playingIndex, ring:[...document.querySelectorAll('#overlay .pt-shape.playing')].map(e=>e.dataset.row).join(','), paused:itemPlayer.paused,
      modal:document.getElementById('modalOverlay').classList.contains('active') }));
    let [x, y] = await centre(p, 0); await p.mouse.click(x, y); await p.waitForTimeout(400); const first = await st();
    [x, y] = await centre(p, 2); await p.mouse.click(x, y); await p.waitForTimeout(400); const other = await st();   // a locked item plays too
    await p.mouse.click(x, y); await p.waitForTimeout(200); const stopped = await st();
    const log = await p.evaluate(()=>S.session.events.map(e=>e.type + ':' + e.item).join(','));
    const ok = first.playing === 0 && first.ring === '0' && !first.paused && !first.modal && other.playing === 2 && other.ring === '2' && !other.paused
      && stopped.playing === null && stopped.ring === '' && stopped.paused && log === 'play:A,play:C';
    return { ok, observed:{ first, other, stopped, log } };
  });
  await check('PART-no-sound-note', 'an item without audio shows "No sound" beside it for about 2 seconds and logs it', async (open)=>{
    const p = await open(); await partLoad(p);
    const [x, y] = await centre(p, 1); await p.mouse.click(x, y); await p.waitForTimeout(200);
    const shown = await p.evaluate(()=>[...document.querySelectorAll('.item-note')].map(n=>n.textContent).join('|'));
    await p.waitForTimeout(2100);
    const o = await p.evaluate(()=>({ after:document.querySelectorAll('.item-note').length, playing:S.playingIndex, log:S.session.events.map(e=>e.type + ':' + e.item).join(',') }));
    return { ok:shown === 'No sound' && o.after === 0 && o.playing === null && o.log === 'no-sound:B', observed:{ shown, ...o } };
  });
  await check('PART-play-error-note', 'a sound that cannot be loaded shows "Sound could not be played" and logs play-error', async (open)=>{
    const p = await open();
    await p.evaluate(async ()=>{ await handleFiles([T.csvFile('name,loc::x,loc::y,med::audio\nA,1,2,/__fixture/gone.wav\nB,3,4,/__fixture/gone.wav')]); await T.frame(); });
    const [x, y] = await centre(p, 0); await p.mouse.click(x, y); await p.waitForTimeout(800);
    const o = await p.evaluate(()=>({ note:[...document.querySelectorAll('.item-note')].map(n=>n.textContent).join('|'), playing:S.playingIndex, log:S.session.events.map(e=>e.type).join(',') }));
    return { ok:o.note === 'Sound could not be played' && o.playing === null && o.log === 'play,play-error', observed:o };
  });
  await check('PART-drag-and-lock', 'an unlocked item drags, a locked one does not; undo() restores and is logged', async (open)=>{
    const p = await open(); await partLoad(p);
    const lockedBefore = await xy(p, 2); await drag(p, 2, 80, 60); const lockedAfter = await xy(p, 2);
    const freeBefore = await xy(p, 0); await drag(p, 0, 80, 60); const freeAfter = await xy(p, 0);
    const btnAfterMove = await p.evaluate(()=>document.getElementById('participantUndoBtn').disabled);
    await p.evaluate(()=>undo()); await p.waitForTimeout(100);
    const undone = await xy(p, 0);
    const o = await p.evaluate(()=>({ btn:document.getElementById('participantUndoBtn').disabled, log:S.session.events.map(e=>e.type + ':' + (e.item || '')).join(','),
      move:(()=>{ const m = S.session.events.find(e=>e.type === 'move'); return m && !!(m.from && m.to); })(), playing:S.playingIndex }));
    const ok = lockedBefore === lockedAfter && freeBefore !== freeAfter && !btnAfterMove && undone === freeBefore && o.btn && o.log === 'move:A,undo:A' && o.move && o.playing === null;
    return { ok, observed:{ locked:lockedBefore === lockedAfter, moved:freeBefore !== freeAfter, undoEnabled:!btnAfterMove, restored:undone === freeBefore, ...o } };
  });
  await check('PART-no-undo-button', 'participants see no Undo button, only Finish; Ctrl+Z and Ctrl+Shift+Z do nothing', async (open)=>{
    const p = await open(); await partLoad(p);
    await drag(p, 0, 80, 60); const moved = await xy(p, 0);
    await p.keyboard.press('Control+z'); await p.waitForTimeout(100); const afterZ = await xy(p, 0);
    await p.keyboard.press('Control+Shift+Z'); await p.waitForTimeout(100); const afterShiftZ = await xy(p, 0);
    const o = await p.evaluate(()=>({ undoShown:getComputedStyle(document.getElementById('participantUndoBtn')).display !== 'none', finishShown:getComputedStyle(document.getElementById('finishBtn')).display !== 'none',
      log:S.session.events.map(e=>e.type + ':' + (e.item || '')).join(',') }));
    o.keysIgnored = afterZ === moved && afterShiftZ === moved;
    return { ok:!o.undoShown && o.finishShown && o.keysIgnored && o.log === 'move:A', observed:o };
  });
  await check('PART-study-dataset', 'the start-page dataset loads: 40 items, 5 locked, its own instruction line, legend for reading only', async (open)=>{
    const p = await open(STUDY_BOOT); await waitExample(p);
    const o = await p.evaluate(()=>({ rows:S.data.length, pts:T.pts(), inFrame:T.inFrame(), locked:document.querySelectorAll('#overlay .pt-shape.locked').length,
      padlocks:document.querySelectorAll('#overlay .pt-lock').length, enc:[S.enc.color.col, S.enc.size.col, S.enc.shape.col].join('/'),
      instructions:document.getElementById('instructionLine').textContent.startsWith('Click an item to hear it.') && S.instructions !== '',
      legendInputs:document.querySelectorAll('#mapLegendBody input, #mapLegendBody select, #mapLegendBody [onclick]').length,
      empty:T.visible('emptyState'), svg:T.svg() }));
    const { svg, ...rest } = o;
    const ok = o.rows === 40 && o.pts === 40 && o.inFrame === 40 && o.locked === 5 && o.padlocks === 5 && o.enc === 'standard/match/language' && o.instructions && o.legendInputs === 0 && !o.empty;
    return { ok, observed:{ ...rest, svg:hash(svg) } };
  });
  // Nothing is kept between visits: a reload, Back, or a return to a map starts with every item where the CSV puts it.
  // Earlier versions restored moves from sessionStorage; a participant could see old positions again (December 2026).
  await check('PART-reload-starts-fresh', 'a reload restores no moves, no log and no code, and deletes any copy saved by an earlier version', async (open)=>{
    const p = await open(STUDY_BOOT); await waitExample(p);
    const idx = await p.evaluate(()=>S.data.findIndex(r=>!rowLocked(r)));
    await drag(p, idx, 70, 40);
    await p.evaluate(()=>{ const i = document.getElementById('participantCode'); i.value = 'P07'; i.dispatchEvent(new Event('input')); });
    const movedBefore = await p.evaluate(()=>S.data.filter((r, j)=>r.F2_lobanov !== S.originalData[j].F2_lobanov).length);
    // what an earlier version would have saved for this table: one row moved
    await p.evaluate((i)=>{ sessionStorage.setItem(SESSION_KEY_PREFIX + S.datasetName, JSON.stringify({ rows:S.data.length, locX:S.locX, locY:S.locY,
      moved:[[i, '0.5', '0.5']], session:{ started:null, participant:'P07', events:[{ type:'move' }], lastChange:'x', downloads:{} } })); }, idx);
    await p.reload(); await waitExample(p);
    const o = await p.evaluate(()=>({ moved:S.data.filter((r, j)=>r.F2_lobanov !== S.originalData[j].F2_lobanov || r.F1_lobanov !== S.originalData[j].F1_lobanov).length,
      log:S.session.events.map(e=>e.type).join(','), code:document.getElementById('participantCode').value,
      saved:Object.keys(sessionStorage).filter(k=>k.startsWith(SESSION_KEY_PREFIX)).length }));
    o.movedBefore = movedBefore;
    return { ok:movedBefore === 1 && o.moved === 0 && o.log === '' && o.code === '' && o.saved === 0, observed:o };
  });
  await check('PART-study-reload-fresh', 'on g2-map1, moving every square, downloading and reloading the tab shows all squares back at their start', async (open)=>{
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='static/g2-map1/manifest.json';window.PLEW_SETUP='static/g2-map1/plew-setup-g2-map1.json';`); await waitExample(p);
    await drag(p, 0, 300, -300);
    await p.evaluate(()=>{ S.data.filter(r=>!rowLocked(r)).forEach((r, i)=>{ r[S.locX] = String(100 + i * 280); r[S.locY] = '300'; }); renderAll(); });
    await p.click('#finishBtn'); await p.fill('#participantCode', 'P1'); await p.click('#participantCodeOk');
    await Promise.all([p.waitForEvent('download'), p.click('#downloadResultsBtn')]);
    const atStart = ()=>p.evaluate(()=>S.data.filter(r=>!rowLocked(r)).filter((r, j)=>r.x === S.originalData[S.data.indexOf(r)].x && r.y === S.originalData[S.data.indexOf(r)].y).length);
    const before = await atStart();
    await p.reload(); await waitExample(p);
    const after = await atStart();
    return { ok:before === 0 && after === 8, observed:{ squaresAtStartBefore:before, squaresAtStartAfterReload:after } };
  });
  await check('R15-tooltip-hint', 'hovering a study item shows its ID and a sound icon, no click instructions and none of the answer (desc::) columns', async (open)=>{
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='static/g1-map1/manifest.json';window.PLEW_SETUP='static/g1-map1/plew-setup-g1-map1.json';`); await waitExample(p);
    const [x, y] = await centre(p, 0);
    await p.mouse.move(x, y); await p.waitForTimeout(150);
    const o = await p.evaluate(()=>({ text:document.getElementById('tooltip').innerText, visible:document.getElementById('tooltip').classList.contains('visible') }));
    const ok = o.visible && /ID:\s*A/.test(o.text) && /🎵/.test(o.text) && !/click|edit|compare|mark/i.test(o.text) && !/Ta\d|Du\d|correct|stimulus/i.test(o.text);
    return { ok, observed:o };
  });
  await check('PART-finish-downloads', 'Finish gives one JSON file, named with the participant code: the results table (moved values, lock column, calibration) and the log', async (open)=>{
    const p = await open(); await partLoad(p);
    await drag(p, 0, 80, 60);
    const moved = await xy(p, 0);
    await p.click('#finishBtn');
    const panel = await p.evaluate(()=>document.getElementById('finishOverlay').classList.contains('active'));
    const buttons = await p.evaluate(()=>document.querySelectorAll('#finishAfterCode .btn-row button').length);
    const hiddenBefore = await p.evaluate(()=>getComputedStyle(document.getElementById('finishAfterCode')).display === 'none');
    await p.fill('#participantCode', 'P 07/x'); await p.click('#participantCodeOk');
    const warnBefore = await p.evaluate(()=>sessionNeedsDownload());
    const [d1] = await Promise.all([p.waitForEvent('download'), p.click('#downloadResultsBtn')]);
    const warnAfter = await p.evaluate(()=>sessionNeedsDownload());
    const file = JSON.parse(fs.readFileSync(await d1.path(), 'utf8')), res = file.results || {}, log = file.log || {};
    const rowA = (res.rows || [])[0] || {};
    await p.keyboard.press('Escape');
    const closed = await p.evaluate(()=>!document.getElementById('finishOverlay').classList.contains('active'));
    const o = { panel, buttons, name:d1.suggestedFilename(), version:file.version, header:(res.headers || []).join(','), rows:(res.rows || []).length,
      rowA:[rowA['loc::x'], rowA['loc::y']].join(',') === moved, lock:'lock::locked' in rowA, calib:!!(res.calib && res.calib.mode),
      participant:log.participant, events:(log.events || []).map(e=>e.type).join(','), warn:[warnBefore, warnAfter].join(','), closed, hiddenBefore };
    const ok = panel && buttons === 1 && o.name === 'P_07_x-part-results.json' && o.version === 2 && o.header === 'name,loc::x,loc::y,med::audio,lock::locked'
      && o.rows === 4 && o.rowA && o.lock && o.calib && o.participant === 'P 07/x' && o.events === 'move,download' && o.warn === 'true,false' && closed && hiddenBefore;
    return { ok, observed:o };
  });
  await check('PART-code-required', 'the download button appears only once a participant code is confirmed (OK or Enter); editing the code hides it again', async (open)=>{
    const p = await open(); await partLoad(p);
    await drag(p, 0, 80, 60); await p.click('#finishBtn');
    const st = ()=>p.evaluate(()=>[getComputedStyle(document.getElementById('finishAfterCode')).display === 'none' ? 'hidden' : 'shown',
      document.getElementById('participantCodeOk').disabled ? 'off' : 'on'].join('/'));
    const empty = await st();
    await p.fill('#participantCode', '  '); const blank = await st();
    await p.evaluate(()=>confirmParticipantCode()); const blankOk = await st();
    await p.fill('#participantCode', 'P07'); const typed = await st();
    await p.press('#participantCode', 'Enter'); const entered = await st();
    await p.fill('#participantCode', 'P08'); const edited = await st();
    await p.click('#participantCodeOk'); const again = await st();
    const blocked = await p.evaluate(()=>{ S.session.participantConfirmed = ''; downloadResultsFile(); return !S.session.downloads.results; });
    const o = { empty, blank, blankOk, typed, entered, edited, again, blocked };
    const ok = empty === 'hidden/off' && blank === 'hidden/off' && blankOk === 'hidden/off' && typed === 'hidden/on' && entered === 'shown/off'
      && edited === 'hidden/on' && again === 'shown/off' && blocked;
    return { ok, observed:o };
  });
  await check('PART-finish-not-moved', 'with ui.startArea, Finish shows only a warning and a way back while any square is still in the middle; once all are out, the code box', async (open)=>{
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='static/g1-map1/manifest.json';window.PLEW_SETUP='static/g1-map1/plew-setup-g1-map1.json';`); await waitExample(p);
    const state = ()=>p.evaluate(()=>({ warn:getComputedStyle(document.getElementById('finishWarning')).display !== 'none', main:getComputedStyle(document.getElementById('finishMain')).display !== 'none',
      text:document.getElementById('finishWarningText').textContent, back:document.getElementById('finishBackBtn').textContent }));
    await p.click('#finishBtn'); const none = await state();
    await p.click('#finishBackBtn'); const closed = await p.evaluate(()=>!document.getElementById('finishOverlay').classList.contains('active'));
    await p.evaluate(()=>{ S.data.filter(r=>!rowLocked(r)).slice(0, 7).forEach((r, i)=>{ r[S.locX] = String(100 + i * 300); r[S.locY] = '300'; }); renderAll(); });
    await p.click('#finishBtn'); const one = await state();
    await p.keyboard.press('Escape');
    await p.evaluate(()=>{ const r = S.data.filter(r=>!rowLocked(r))[7]; r[S.locX] = '2200'; r[S.locY] = '900'; renderAll(); });
    await p.click('#finishBtn'); const all = await state();
    const o = { none, closed, one, all };
    const ok = none.warn && !none.main && /8つ/.test(none.text) && none.back === '作業に戻る' && closed && one.warn && /1つ/.test(one.text) && !all.warn && all.main;
    return { ok, observed:o };
  });
  await check('PART-finish-gate', 'setup "ui" text replaces the labels; [[…]] shows red; the next link or keyword shows only while the download is up to date', async (open)=>{
    const p = await open(); await partLoad(p);
    const defaults = await p.evaluate(()=>({ finish:document.getElementById('finishBtn').textContent, text:document.getElementById('finishText').textContent.slice(0, 25),
      pending:getComputedStyle(document.getElementById('finishPending')).display, done:getComputedStyle(document.getElementById('finishDone')).display }));
    await p.evaluate(()=>applyVisualizationConfig({ ui:{ finish:'Finish\n終了', finishText:'Read [[this]] first.', participantLabel:'ID', downloadResults:'R',
      pendingText:'Download it.', doneText:'Go: {link} {keyword}', nextUrl:'', keyword:'' } }));
    const shown = ()=>p.evaluate(()=>[getComputedStyle(document.getElementById('finishPending')).display, getComputedStyle(document.getElementById('finishDone')).display].join('/'));
    await drag(p, 0, 80, 60);
    await p.click('#finishBtn'); await p.fill('#participantCode', 'P1'); await p.click('#participantCodeOk');
    const labels = await p.evaluate(()=>({ finish:document.getElementById('finishBtn').textContent, red:[...document.querySelectorAll('#finishOverlay .ui-review')].map(e=>e.textContent).join('|'),
      results:document.getElementById('downloadResultsBtn').textContent, label:document.getElementById('participantCodeLabel').textContent, saved:JSON.stringify(buildVisualizationConfig().ui.finish) }));
    const s0 = await shown();
    await Promise.all([p.waitForEvent('download'), p.click('#downloadResultsBtn')]); const s1 = await shown();
    await p.keyboard.press('Escape'); await drag(p, 3, 30, -20); await p.click('#finishBtn'); const s2 = await shown();
    await p.evaluate(()=>{ S.ui.nextUrl = 'next/'; S.ui.nextLabel = 'Part 2'; S.ui.keyword = 'apple'; applyUiText(); });
    await Promise.all([p.waitForEvent('download'), p.click('#downloadResultsBtn')]);
    const filled = await p.evaluate(()=>({ shown:getComputedStyle(document.getElementById('finishDone')).display, link:document.getElementById('finishNextLink').getAttribute('href'),
      linkText:document.getElementById('finishNextLink').textContent, keyword:document.querySelector('#finishDone .ui-keyword').textContent }));
    const o = { defaults, labels, gate:[s0, s1, s2].join(' '), filled };
    const ok = defaults.finish === 'Finish' && defaults.text === 'Download the results file' && defaults.pending === 'none' && defaults.done === 'none'
      && labels.finish === 'Finish\n終了' && labels.red === 'this|[link]|[keyword]' && labels.results === 'R' && labels.label === 'ID' && labels.saved === '"Finish\\n終了"'
      && o.gate === 'block/none none/block block/none' && filled.shown === 'block' && filled.link === 'next/' && filled.linkText === 'Part 2' && filled.keyword === 'apple';
    return { ok, observed:o };
  });
  // The four study pages: map 1 points to its group's map 2, map 2 ends the study; the pairs share their data.
  // The four study pages: map 1 of both groups uses sentence set A, map 2 set B (same order of figures and squares
  // within a set); group 1 sees old-school then new-wave, group 2 the reverse. <page>-layout.csv says where each
  // figure is, for scoring, and must agree with the page's CSV.
  await check('PART-study-pairs', 'map 1s share set A and map 2s set B (same items, order and sounds); styles alternate; CSV, layout file and board agree; map 1 links to its map 2; map 2 keywords are plewperint (group 1) and blueprint (group 2); Japanese-only wording naming the sentence each page plays', async (open)=>{
    const readCsv = (f)=>{ const [h, ...rows] = fs.readFileSync(path.join(ROOT, 'static', f), 'utf8').trim().split('\n').map(l=>l.split(','));
      return rows.map(r=>Object.fromEntries(h.map((k, i)=>[k, r[i]]))); };
    const recs = (pg)=>readCsv(`${pg}/${pg}.csv`).filter(r=>r.kind === 'recording');
    const key = (pg)=>recs(pg).map(r=>[r.ID, r.x, r.y, r['desc::stimulus'], r['desc::correct_figure'], r['med::audio']].join(':')).join(' ');
    const sameSound = (a, b)=>recs(a).every(r=>fs.readFileSync(path.join(ROOT, 'static', a, r['med::audio'])).equals(fs.readFileSync(path.join(ROOT, 'static', b, r['med::audio']))));
    const sets = { A:key('g1-map1') === key('g2-map1') && sameSound('g1-map1', 'g2-map1'), B:key('g1-map2') === key('g2-map2') && sameSound('g1-map2', 'g2-map2'),
      differ:key('g1-map1') !== key('g1-map2') };
    const files = {};
    for (const pg of ['g1-map1', 'g1-map2', 'g2-map1', 'g2-map2']){
      const items = readCsv(`${pg}/${pg}.csv`), layout = readCsv(`${pg}/${pg}-layout.csv`);
      const fig = (n)=>layout.find(l=>l.figure === String(n)), inside = (r, l)=>l && +r.x >= +l.x0 && +r.x < +l.x1 && +r.y >= +l.y0 && +r.y < +l.y1;
      files[pg] = { squares:items.filter(r=>r.kind === 'recording').length, hums:items.filter(r=>r.kind === 'hum' && r['lock::locked'] === 'TRUE').length,
        figures:new Set(layout.filter(l=>+l.figure > 0).map(l=>l.stimulus)).size,
        keyMatches:items.every(r=>fig(r['desc::correct_figure']) && fig(r['desc::correct_figure']).stimulus === r['desc::stimulus']),
        squaresInStart:items.filter(r=>r.kind === 'recording').every(r=>inside(r, fig(0))),
        humsOnFigure:items.filter(r=>r.kind === 'hum').every(r=>inside(r, fig(r['desc::correct_figure']))),
        noLetterOnOwnNumber:items.filter(r=>r.kind === 'recording').every(r=>'ABCDEFGH'.indexOf(r.ID) + 1 !== +r['desc::correct_figure']) };
    }
    const out = {};
    for (const pg of ['g1-map1', 'g1-map2', 'g2-map1', 'g2-map2']){
      const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='static/${pg}/manifest.json';window.PLEW_SETUP='static/${pg}/plew-setup-${pg}.json';`); await waitExample(p);
      out[pg] = await p.evaluate(()=>({ ds:S.datasetName, size:S.imgW + 'x' + S.imgH, squares:document.querySelectorAll('#overlay .pt-shape.draggable').length,
        locked:document.querySelectorAll('#overlay .pt-shape.locked').length, media:Object.keys(S.media).length, title:S.labels.title,
        lines:document.getElementById('instructionLine').textContent.split('\n').length, gray:/グレーの線/.test(document.getElementById('instructionLine').textContent),
        english:/Please|Finish|Recordings/.test(document.getElementById('instructionLine').textContent + document.getElementById('finishText').textContent),
        sentence:(document.getElementById('instructionLine').textContent.match(/gave up the attempt|obliged to confess/) || [''])[0],
        startArea:(S.ui.startArea || []).join(','),
        finish:document.getElementById('finishBtn').textContent, next:S.ui.nextUrl || null, keyword:S.ui.keyword }));
    }
    const style = { 'g1-map1':'old', 'g1-map2':'new', 'g2-map1':'new', 'g2-map2':'old' };
    const ok = sets.A && sets.B && sets.differ && Object.entries(files).every(([pg, f])=>f.squares === 8 && f.hums === (style[pg] === 'new' ? 8 : 0) && f.figures === 8
        && f.keyMatches && f.squaresInStart && f.humsOnFigure && f.noLetterOnOwnNumber)
      && Object.entries(out).every(([pg, o])=>o.ds === pg + '.csv' && o.size === '2400x1670' && o.squares === 8 && o.locked === (style[pg] === 'new' ? 8 : 0)
        && o.media === o.squares + o.locked && o.title === '' && o.lines === (style[pg] === 'new' ? 9 : 8) && o.gray === (style[pg] === 'new') && o.finish === '終了'
        && !o.english && o.sentence === (pg.endsWith('map1') ? 'gave up the attempt' : 'obliged to confess') && o.startArea === '800,630,1600,1150')
      && out['g1-map1'].next === '../g1-map2/' && out['g2-map1'].next === '../g2-map2/' && out['g1-map2'].keyword === 'plewperint' && out['g2-map2'].keyword === 'blueprint' && !out['g1-map2'].next && !out['g2-map2'].next;
    return { ok, observed:{ sets, files, pages:out } };
  });
  await check('PART-instructions-on-map', 'with ui.instructionsArea the instructions sit on the map (middle cell of a study board), not above it; they zoom with the map; with ui.fitHeight the page does not scroll', async (open)=>{
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='static/g1-map2/manifest.json';window.PLEW_SETUP='static/g1-map2/plew-setup-g1-map2.json';`); await waitExample(p);
    await p.waitForTimeout(200);
    const read = ()=>p.evaluate(()=>{
      const box = document.getElementById('mapInstructions'), r = box.getBoundingClientRect(), img = document.getElementById('bgImage').getBoundingClientRect();
      const k = img.width / S.imgW, a = S.ui.instructionsArea;
      const sq = [...document.querySelectorAll('#overlay .pt-shape.draggable')].map(e=>e.getBoundingClientRect());
      return { shown:getComputedStyle(box).display !== 'none', header:getComputedStyle(document.getElementById('instructionLine')).display,
        same:box.textContent === S.instructions, height:r.height,
        placed:Math.abs(r.left - img.left - a[0] * k) < 2 && Math.abs(r.top - img.top - a[1] * k) < 2 && Math.abs(r.width - (a[2] - a[0]) * k) < 2,
        inStart:a[0] >= S.ui.startArea[0] && a[1] >= S.ui.startArea[1] && a[2] <= S.ui.startArea[2] && a[3] <= S.ui.startArea[3],
        fits:box.scrollHeight <= box.clientHeight + 1, clearOfSquares:sq.every(q=>q.top >= r.bottom - 1),
        scrolls:document.documentElement.scrollHeight > innerHeight + 1 };
    });
    const fit = await read();
    await p.evaluate(()=>mapZoomBy(2)); await p.waitForTimeout(150);
    const zoomed = await read();
    const plain = await open(); await partLoad(plain);
    const other = await plain.evaluate(()=>({ box:getComputedStyle(document.getElementById('mapInstructions')).display, header:getComputedStyle(document.getElementById('instructionLine')).display }));
    const o = { fit, zoomedHeight:Math.round(zoomed.height), other };
    const ok = fit.shown && fit.header === 'none' && fit.same && fit.placed && fit.inStart && fit.fits && fit.clearOfSquares && !fit.scrolls
      && zoomed.height > fit.height * 1.9 && other.box === 'none' && other.header !== 'none';
    return { ok, observed:o };
  });
  await check('PART-finish-top-right', 'Finish sits at the right end of the header, on a study page (instructions on the map) and on a page with the instruction line above the map', async (open)=>{
    const read = (p)=>p.evaluate(()=>{
      const h = document.getElementById('mapHeader').getBoundingClientRect(), b = document.getElementById('finishBtn').getBoundingClientRect();
      return { line:getComputedStyle(document.getElementById('instructionLine')).display, gapRight:Math.round(h.right - b.right), rightHalf:b.left > h.left + h.width / 2 };
    });
    const study = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='static/g1-map1/manifest.json';window.PLEW_SETUP='static/g1-map1/plew-setup-g1-map1.json';`); await waitExample(study);
    await study.waitForTimeout(200);
    const plain = await open(); await partLoad(plain);
    const o = { study:await read(study), plain:await read(plain) };
    const ok = o.study.line === 'none' && o.plain.line !== 'none' && [o.study, o.plain].every(r=>r.rightHalf && r.gapRight <= 2);
    return { ok, observed:o };
  });
  // The researchers' scripts, on a file downloaded from a real study page: results-to-csv.py must also convert a repeat
  // download the browser saved as "…-results (1).json" (it skipped it before), and score-results.py must score the latest.
  await check('STUDY-results-scripts', 'a g1-map1 download and a repeat of it convert with results-to-csv.py; score-results.py scores the latest one: square A right, B on C\'s figure, C in the middle; a copy of the script outside the repository stops with a message instead of scoring everything unclear, and scores with --repo', async (open)=>{
    const { execFileSync } = require('child_process'), os = require('os');
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='static/g1-map1/manifest.json';window.PLEW_SETUP='static/g1-map1/plew-setup-g1-map1.json';`); await waitExample(p);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plew-results-'));
    const save = async (name)=>{
      await p.click('#finishBtn'); await p.fill('#participantCode', 'P 07');
      if (await p.evaluate(()=>!document.getElementById('participantCodeOk').disabled)) await p.click('#participantCodeOk');
      const [d] = await Promise.all([p.waitForEvent('download'), p.click('#downloadResultsBtn')]);
      fs.copyFileSync(await d.path(), path.join(dir, name)); await p.keyboard.press('Escape');
    };
    // first download: every square on its right figure (centre of the figure picture)
    await p.evaluate(()=>{ const fig = { 1:[400,370], 2:[1200,370], 3:[2000,370], 4:[2000,890], 5:[2000,1410], 6:[1200,1410], 7:[400,1410], 8:[400,890] };
      S.data.filter(r=>r.kind === 'recording').forEach(r=>{ const [x, y] = fig[r['desc::correct_figure']]; r.x = String(x); r.y = String(y); });
      logSession('move', S.data[0]); renderAll(); });
    await save('P_07-g1-map1-results.json');
    await p.waitForTimeout(50);
    // repeat download, later: B onto C's figure; C back in the middle box (unclear)
    await p.evaluate(()=>{ const B = S.data.find(r=>r.ID === 'B'), C = S.data.find(r=>r.ID === 'C');
      B.x = C.x; B.y = C.y; C.x = '1100'; C.y = '1100'; logSession('move', B); renderAll(); });
    await p.click('#finishBtn'); const warned = await p.evaluate(()=>getComputedStyle(document.getElementById('finishWarning')).display !== 'none');
    await p.keyboard.press('Escape');
    await p.evaluate(()=>{ S.ui.startArea = null; });          // let the download through with C in the middle
    await save('P_07-g1-map1-results (1).json');
    let conv = '', ok = false, o = { warned };
    try {
      conv = execFileSync('python3', [path.join(ROOT, 'tools/study/results-to-csv.py'), dir], { encoding:'utf8' });
      const out = path.join(dir, 'scored');
      execFileSync('python3', [path.join(ROOT, 'tools/study/score-results.py'), dir, '--out', out], { encoding:'utf8' });
      const readCsv = (f)=>{ const t = fs.readFileSync(path.join(out, f), 'utf8').replace(/^\uFEFF/, '').trim().split('\n');
        const h = t[0].split(','); return t.slice(1).map(l=>{ const c = []; let cur = '', q = false;
          for (const ch of l){ if (ch === '"') q = !q; else if (ch === ',' && !q){ c.push(cur); cur = ''; } else cur += ch; } c.push(cur);
          return Object.fromEntries(h.map((k, i)=>[k, c[i]])); }); };
      const ans = readCsv('answers.csv'), sum = readCsv('summary.csv'), a = (sq)=>ans.find(r=>r.square === sq) || {};
      o = { warned, converted:(conv.match(/(\d+) of (\d+) file/) || [])[0], files:fs.readdirSync(dir).filter(f=>/\.(csv|json)$/.test(f)).sort().join(' | '),
        rows:ans.length, A:[a('A').correct_picture, a('A').correct_cell].join('/'), B:[a('B').correct_cell, a('B').placed_figure_cell, a('B').shares_figure_with].join('/'),
        C:[a('C').correct_cell, a('C').placed_figure_cell].join('/'), source:sum[0] && sum[0].source_file, others:sum[0] && sum[0].other_files,
        score:sum[0] && sum[0].correct_cell, participant:sum[0] && sum[0].participant_id };
      ok = warned && o.converted === '2 of 2 file' && /P_07-g1-map1 \(1\)-results\.csv/.test(o.files) && o.rows === 8 && o.A === 'yes/yes'
        && o.B === 'no/' + a('C').correct_figure + '/' && o.C === 'unclear/start area (middle box)' && o.source === 'P_07-g1-map1-results (1).json'
        && o.others === 'P_07-g1-map1-results.json' && o.score === '6' && o.participant === 'P 07';
      // The script copied next to the files and run on everything there (python3 score-results.py * ...), as a researcher did.
      const copy = path.join(dir, 'score-results.py'), files = fs.readdirSync(dir).filter(f=>/\.(csv|json)$/.test(f));
      fs.copyFileSync(path.join(ROOT, 'tools/study/score-results.py'), copy);
      fs.copyFileSync(path.join(ROOT, 'scoring-key.csv'), path.join(dir, 'scoring-key.csv'));
      const run = (extra)=>{ try { return { code:0, text:execFileSync('python3', ['score-results.py', ...files, 'score-results.py', 'scoring-key.csv',
        '--out', 'copied', '--key', 'scoring-key.csv', ...extra], { cwd:dir, encoding:'utf8' }) }; }
        catch (e){ return { code:e.status, text:String(e.stdout || '') + String(e.stderr || '') }; } };
      const bare = run([]), withRepo = run(['--repo', ROOT]);
      o.copied = bare.code + ' ' + (/Stopped: the repository's static\/ folder was not found/.test(bare.text) ? 'stopped' : bare.text.split('\n').find(l=>/g1-map1:/.test(l)));
      o.copiedWithRepo = (withRepo.text.match(/g1-map1: right \d\/8 by cell \(\d wrong, \d unclear\)/) || [withRepo.text.slice(0, 200)])[0];
      o.logsSkipped = /-log\.json/.test(withRepo.text);
      o.sameAnswers = withRepo.code === 0 && fs.readFileSync(path.join(dir, 'copied', 'answers.csv'), 'utf8') === fs.readFileSync(path.join(out, 'answers.csv'), 'utf8');
      ok = ok && o.copied === '1 stopped' && o.copiedWithRepo === 'g1-map1: right 6/8 by cell (1 wrong, 1 unclear)' && !o.logsSkipped && o.sameAnswers;
    } catch (e){ o.error = String(e.stderr || e.message).slice(0, 300); }
    fs.rmSync(dir, { recursive:true, force:true });
    return { ok, observed:o };
  });
  await check('STUDY-scoring-key', 'scoring-key.csv agrees with every page: one row per figure plus the start area, the right square for each figure, both windows, cells tiling the board', async ()=>{
    const readCsv = (f)=>{ const [h, ...rows] = fs.readFileSync(f, 'utf8').trim().split('\n').map(l=>l.split(','));
      return rows.map(r=>Object.fromEntries(h.map((k, i)=>[k, r[i]]))); };
    const key = readCsv(path.join(ROOT, 'scoring-key.csv'));
    const out = {};
    for (const pg of ['g1-map1', 'g1-map2', 'g2-map1', 'g2-map2']){
      const rows = key.filter(r=>r.page === pg), items = readCsv(path.join(ROOT, 'static', pg, `${pg}.csv`)).filter(r=>r.kind === 'recording');
      const layout = readCsv(path.join(ROOT, 'static', pg, `${pg}-layout.csv`));
      const area = rows.reduce((t, r)=>t + (r.cell_x1 - r.cell_x0) * (r.cell_y1 - r.cell_y0), 0);
      out[pg] = { rows:rows.length,
        squares:items.every(it=>rows.some(r=>r.figure === it['desc::correct_figure'] && r.correct_square === it.ID && r.stimulus === it['desc::stimulus'] && r.square_start_x === it.x && r.square_start_y === it.y)),
        layout:layout.every(l=>rows.some(r=>r.figure === l.figure && r.picture_x0 === l.x0 && r.picture_y1 === l.y1 && r.cell_x0 === l.cell_x0 && r.cell_y1 === l.cell_y1)),
        pictureInCell:rows.every(r=>+r.picture_x0 >= +r.cell_x0 && +r.picture_y0 >= +r.cell_y0 && +r.picture_x1 <= +r.cell_x1 && +r.picture_y1 <= +r.cell_y1),
        tiles:area === 2400 * (1670 - 110) };
    }
    const ok = key.length === 36 && Object.values(out).every(o=>o.rows === 9 && o.squares && o.layout && o.pictureInCell && o.tiles);
    return { ok, observed:out };
  });
  await check('PART-load-failure-message', 'a dataset that cannot be loaded says so on the page itself, not only in the hidden sidebar', async (open)=>{
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='/__fixture/missing/manifest.json';`);
    p.on('console', ()=>{}); await waitExample(p);
    const o = await p.evaluate(()=>({ shown:T.visible('emptyState'), text:document.getElementById('emptyStateText').textContent }));
    return { ok:o.shown && /^Could not load the dataset/.test(o.text), observed:o };
  });
  await check('PART-touch-tap', 'on a touch screen a tap plays the sound (touch dragging is not built yet)', async ()=>{
    const ctx = await browser.newContext({ viewport:{ width:1024, height:768 }, hasTouch:true, isMobile:true });
    const p = await ctx.newPage(); p.errors = []; p.on('pageerror', e=>p.errors.push(e.message));
    await p.route('**/cdnjs.cloudflare.com/**', r=>r.abort());
    await p.goto(BASE + '/__tool.html');
    await p.evaluate(()=>{ window.T = { wait:(ms)=>new Promise(r=>setTimeout(r, ms)), csvFile:(t, n)=>new File([t], n || 'data.csv') }; });
    await p.evaluate(async (csv)=>{ await handleFiles([T.csvFile(csv, 'part.csv')]); useBlankFrame(); await T.wait(250); }, PART_TABLE);
    const [x, y] = await centre(p, 0); await p.touchscreen.tap(x, y); await p.waitForTimeout(400);
    const o = await p.evaluate(()=>({ playing:S.playingIndex, log:S.session.events.map(e=>e.type).join(',') }));
    const errs = p.errors.join('; '); await ctx.close();
    return { ok:o.playing === 0 && o.log === 'play' && !errs, observed:{ ...o, errors:errs || null } };
  });

  // ════════ LEGMIN: the on-map legend's minimised state travels in the setup file ════════
  const legendState = ()=>{
    const panel = document.getElementById('mapLegendPanel'), btn = document.getElementById('mapLegendToggleBtn');
    return { shown:panel.classList.contains('visible'), minimized:panel.classList.contains('minimized'), state:S.legendPanelMinimized, btn:btn.textContent };
  };
  await check('LEGMIN-setup-roundtrip', 'a setup saved with the legend minimised re-applies it minimised (+ button); one saved expanded expands it', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ({ csv, fnSrc })=>{
      const st = eval('(' + fnSrc + ')');
      await handleFiles([T.csvFile(csv)]); await T.frame(); T.select('colorSel', 'dim::g');
      toggleMapLegend();
      const minCfg = JSON.parse(JSON.stringify(buildVisualizationConfig()));
      toggleMapLegend();
      const openCfg = JSON.parse(JSON.stringify(buildVisualizationConfig()));
      applyVisualizationConfig(minCfg); const afterMin = st();
      applyVisualizationConfig(openCfg); const afterOpen = st();
      return { saved:[minCfg.display.mapLegendMinimized, openCfg.display.mapLegendMinimized], afterMin, afterOpen };
    }, { csv:TABLE_A, fnSrc:legendState.toString() });
    const ok = o.saved[0] === true && o.saved[1] === false
      && o.afterMin.shown && o.afterMin.minimized && o.afterMin.state === true && o.afterMin.btn === '+'
      && o.afterOpen.shown && !o.afterOpen.minimized && o.afterOpen.state === false && o.afterOpen.btn === '−';
    return { ok, observed:o };
  });
  await check('LEGMIN-old-setup-leaves-state', 'a setup file without the field leaves the legend as the user has it', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ({ csv, fnSrc })=>{
      const st = eval('(' + fnSrc + ')');
      await handleFiles([T.csvFile(csv)]); await T.frame(); T.select('colorSel', 'dim::g');
      const cfg = JSON.parse(JSON.stringify(buildVisualizationConfig())); delete cfg.display.mapLegendMinimized;
      applyVisualizationConfig(cfg); const fromOpen = st();
      toggleMapLegend(); applyVisualizationConfig(cfg); const fromMin = st();
      return { fromOpen, fromMin };
    }, { csv:TABLE_A, fnSrc:legendState.toString() });
    return { ok:!o.fromOpen.minimized && o.fromMin.minimized && o.fromMin.btn === '+', observed:o };
  });

  // ════════ B1: edge values after a new table or a change of X / Y ════════
  await check('B1-second-table-on-frame', 'second table gets a fresh guess; all 3 points inside the frame', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ([a, b])=>{
      await handleFiles([T.csvFile(a, 'a.csv')]); await T.frame();
      const first = { edges:T.edges(), inFrame:T.inFrame() };
      await handleFiles([T.csvFile(b, 'b.csv')]); await T.wait(100);
      return { first, edges:T.edges(), inputs:T.edgeInputs(), pts:T.pts(), inFrame:T.inFrame(), prefilled:S.calib.prefilled };
    }, [TABLE_A, TABLE_B]);
    return { ok:o.first.inFrame === 3 && o.inFrame === 3 && o.prefilled === true && o.edges === '{"L":880,"R":3120,"T":4120,"B":1880}', observed:o };
  });
  await check('B1-own-table-after-demo', 'a table dropped after a demo is visible (demo edges are discarded)', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async (b)=>{
      loadDemoTOEIC(); await T.wait(500);
      await handleFiles([T.csvFile(b, 'b.csv')]); await T.wait(100);
      return { edges:T.edges(), pts:T.pts(), inFrame:T.inFrame(), prefilled:S.calib.prefilled };
    }, TABLE_B);
    return { ok:o.inFrame === 3 && o.prefilled === true, observed:o };
  });
  await check('B1-change-x-prefilled', 'changing X while edges are still the prefill re-guesses them; points stay visible', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ()=>{
      await handleFiles([T.csvFile('name,loc::a,loc::b,big\nA,1,2,1000\nB,3,4,3000\nC,2,3,2000')]); await T.frame();
      const before = { edges:T.edges(), inFrame:T.inFrame() };
      T.select('locXSel', 'big');
      return { before, edges:T.edges(), inFrame:T.inFrame(), prefilled:S.calib.prefilled };
    });
    return { ok:o.before.inFrame === 3 && o.inFrame === 3 && o.prefilled === true && /"L":880/.test(o.edges), observed:o };
  });
  await check('B1-change-x-typed', 'changing X after typing edges keeps the typed values', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ()=>{
      await handleFiles([T.csvFile('name,loc::a,loc::b,big\nA,1,2,1000\nB,3,4,3000\nC,2,3,2000')]); await T.frame();
      T.type('edgeL', 0); T.type('edgeR', 10); T.type('edgeT', 10); T.type('edgeB', 0);
      T.select('locXSel', 'big');
      return { edges:T.edges(), prefilled:S.calib.prefilled };
    });
    return { ok:o.edges === '{"L":0,"R":10,"T":10,"B":0}' && o.prefilled === false, observed:o };
  });
  await check('B1-reset-after-typed', 'Reset to defaults after a column change gives the guess for the new columns', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ()=>{
      await handleFiles([T.csvFile('name,loc::a,loc::b,big\nA,1,2,1000\nB,3,4,3000\nC,2,3,2000')]); await T.frame();
      T.type('edgeL', 0); T.select('locXSel', 'big'); resetCalibration();
      return { edges:T.edges(), inFrame:T.inFrame(), prefilled:S.calib.prefilled };
    });
    return { ok:o.inFrame === 3 && o.prefilled === true && /"L":880/.test(o.edges), observed:o };
  });
  await check('B1-new-table-keeps-typed-edges-on-real-image', 'typed edges for a dropped image survive a new table (they describe the image)', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ([a, b])=>{
      await handleFiles([T.csvFile(a, 'a.csv'), await T.png('map.png')]); await T.wait(300);
      T.type('edgeL', 0); T.type('edgeR', 5000); T.type('edgeT', 5000); T.type('edgeB', 0);
      await handleFiles([T.csvFile(b, 'b.csv')]); await T.wait(100);
      return { edges:T.edges(), inFrame:T.inFrame(), prefilled:S.calib.prefilled, basemap:S.activeBasemapId };
    }, [TABLE_A, TABLE_B]);
    return { ok:o.edges === '{"L":0,"R":5000,"T":5000,"B":0}' && o.inFrame === 3 && o.prefilled === false, observed:o };
  });
  await check('B1-new-table-reguesses-prefill-on-real-image', 'prefilled edges on a dropped image are re-guessed for a new table', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ([a, b])=>{
      await handleFiles([T.csvFile(a, 'a.csv'), await T.png('map.png')]); await T.wait(300);
      await handleFiles([T.csvFile(b, 'b.csv')]); await T.wait(100);
      return { edges:T.edges(), inFrame:T.inFrame(), prefilled:S.calib.prefilled };
    }, [TABLE_A, TABLE_B]);
    return { ok:o.inFrame === 3 && o.prefilled === true && /"L":880/.test(o.edges), observed:o };
  });
  await check('B1-sidecar-wins-and-survives-new-table', 'sidecar edges apply, are not prefilled, and survive a new table on the same image', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ([a, b])=>{
      const side = new File(['L: 0\nR: 4000\nT: 5000\nB: 0\nMercator Y: OFF'], 'map.png.calib.txt');
      await handleFiles([T.csvFile(a, 'a.csv'), await T.png('map.png'), side]); await T.wait(300);
      const first = { edges:T.edges(), prefilled:S.calib.prefilled };
      await handleFiles([T.csvFile(b, 'b.csv')]); await T.wait(100);
      return { first, edges:T.edges(), inFrame:T.inFrame(), prefilled:S.calib.prefilled };
    }, [TABLE_A, TABLE_B]);
    const want = '{"L":0,"R":4000,"T":5000,"B":0}';
    return { ok:o.first.edges === want && o.first.prefilled === false && o.edges === want && o.inFrame === 3, observed:o };
  });
  await check('B1-embedded-row-after-other-table', 'a CSV with an embedded calibration row uses its own edges, whatever was loaded before', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async (a)=>{
      await handleFiles([T.csvFile(a, 'a.csv')]); await T.frame();
      const csv = 'name,loc::x,loc::y\nA,100,200\nB,300,400\n__PLEWMAP_CALIB__,"{""mode"":""edges"",""mercator"":false,""locX"":""loc::x"",""locY"":""loc::y"",""L"":0,""R"":500,""T"":500,""B"":0}",';
      await handleFiles([T.csvFile(csv, 'c.csv')]); await T.wait(100);
      return { rows:S.data.length, edges:T.edges(), inFrame:T.inFrame(), prefilled:S.calib.prefilled };
    }, TABLE_A);
    return { ok:o.rows === 2 && o.edges === '{"L":0,"R":500,"T":500,"B":0}' && o.inFrame === 2 && o.prefilled === false, observed:o };
  });
  await check('B1-record-save-does-not-rescale', 'saving a record after dragging a point outside the old range leaves prefilled edges alone', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async (a)=>{
      await handleFiles([T.csvFile(a, 'a.csv')]); await T.frame();
      const before = T.edges();
      S.data[0]['loc::x'] = '50';                       // as a drag would write it
      openRecordEditor(S.data[1]);
      document.getElementById('recordEditorForm').dispatchEvent(new Event('submit', { cancelable:true }));
      return { before, after:T.edges() };
    }, TABLE_A);
    return { ok:o.before === o.after, observed:o };
  });
  await check('B1-basemap-roundtrip-stays-prefilled', 'switching between two images without sidecars keeps the prefill state, so a later X change still re-guesses', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ()=>{
      await handleFiles([T.csvFile('name,loc::a,loc::b,big\nA,1,2,1000\nB,3,4,3000\nC,2,3,2000'), await T.png('one.png'), await T.png('two.png')]); await T.wait(300);
      const first = S.activeBasemapId, other = S.basemaps.find(b=>b.id !== first).id;
      switchBasemap(other); await T.wait(300); switchBasemap(first); await T.wait(300);
      const prefilledAfterTrip = S.calib.prefilled;
      T.select('locXSel', 'big');
      return { prefilledAfterTrip, edges:T.edges(), inFrame:T.inFrame() };
    });
    return { ok:o.prefilledAfterTrip === true && o.inFrame === 3, observed:o };
  });
  await check('B1-basemap-switch-remembers-typed-edges', 'edges typed for one image come back when you switch back to it', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async (a)=>{
      await handleFiles([T.csvFile(a, 'a.csv'), await T.png('one.png'), await T.png('two.png')]); await T.wait(300);
      const first = S.activeBasemapId, other = S.basemaps.find(b=>b.id !== first).id;
      T.type('edgeL', 0); T.type('edgeR', 10); T.type('edgeT', 10); T.type('edgeB', 0);
      switchBasemap(other); await T.wait(300);
      T.type('edgeL', -5);
      switchBasemap(first); await T.wait(300);
      return { edges:T.edges(), prefilled:S.calib.prefilled };
    }, TABLE_A);
    return { ok:o.edges === '{"L":0,"R":10,"T":10,"B":0}' && o.prefilled === false, observed:o };
  });
  await check('B1-single-column-table', 'a table with one column loads without error and does not inherit typed edge values', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async (a)=>{
      await handleFiles([T.csvFile(a, 'a.csv')]); await T.frame();
      T.type('edgeL', 777);
      await handleFiles([T.csvFile('loc::only\n5\n7', 'one.csv')]); await T.wait(100);
      return { inputs:T.edgeInputs(), rows:S.data.length };
    }, TABLE_A);
    return { ok:o.rows === 2 && !/777/.test(o.inputs), observed:o };
  });

  // ════════ P1: redraw cost and identical output ════════
  // Rows are wrapped in a Proxy that counts reads of the encoded columns. One redraw should
  // read each encoded cell a small, fixed number of times, not once per row per row.
  const P1_N = 300;
  for (const mode of ['continuous', 'categorical']){
    await check('P1-reads-' + mode, `fewer than ${20 * P1_N} reads of the encoded columns in one redraw of ${P1_N} rows`, async (open)=>{
      const p = await open();
      const o = await p.evaluate(async ([N, mode])=>{
        const lines = ['name,loc::x,loc::y,dim::score,dim::weight,dim::group'];
        for (let i = 0; i < N; i++) lines.push(`p${i},${(i * 37) % 101},${(i * 53) % 97},${(i * 7) % 50},${(i * 3) % 9},g${i % 8}`);
        await handleFiles([T.csvFile(lines.join('\n'))]); await T.frame();
        if (mode === 'continuous'){ T.select('colorSel', 'dim::score'); setEncType('color', 'continuous'); T.select('sizeSel', 'dim::weight'); setEncType('size', 'continuous'); T.select('shapeSel', ''); }
        else { T.select('colorSel', 'dim::group'); T.select('sizeSel', 'dim::group'); T.select('shapeSel', 'dim::group'); }
        const svgPlain = T.svg();
        let reads = 0; const watched = new Set(['dim::score', 'dim::weight', 'dim::group']);
        S.data = S.data.map(r=>new Proxy(r, { get(t, k){ if (watched.has(k)) reads++; return t[k]; } }));
        renderAll();
        return { reads, pts:T.pts(), same:T.svg() === svgPlain, svg:svgPlain, enc:[S.enc.color.type, S.enc.size.type, S.enc.shape.col].join('/') };
      }, [P1_N, mode]);
      return { ok:o.reads < 20 * P1_N && o.pts === P1_N && o.same, observed:{ readsPerRow:Math.round(o.reads / P1_N), pts:o.pts, enc:o.enc, svg:hash(o.svg) } };
    });
  }
  await check('P1-range-follows-edits', 'continuous colour uses the current min and max after an edit, undo and filter change', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ()=>{
      await handleFiles([T.csvFile('name,loc::x,loc::y,dim::v,dim::g\nA,1,1,10,u\nB,2,2,20,u\nC,3,3,30,v')]); await T.frame();
      T.select('colorSel', 'dim::v'); setEncType('color', 'continuous'); T.select('shapeSel', 'dim::g');
      const fills = ()=>[...document.querySelectorAll('#overlay .pt-shape')].map(e=>e.getAttribute('fill')).join(' ');
      const r0 = colRange('dim::v').join('-'), f0 = fills();
      openRecordEditor(S.data[2]);
      document.querySelector('#recordEditorForm [name="dim::v"]').value = '100';
      document.getElementById('recordEditorForm').dispatchEvent(new Event('submit', { cancelable:true }));
      const r1 = colRange('dim::v').join('-'), f1 = fills();
      undo(); const r2 = colRange('dim::v').join('-'), f2 = fills();
      setFilter('dim::g', 'v', false); const r3 = colRange('dim::v').join('-'), n3 = T.pts();
      return { r0, r1, r2, r3, n3, midChanged:f0.split(' ')[1] !== f1.split(' ')[1], undoRestores:f0 === f2 };
    });
    return { ok:o.r0 === '10-30' && o.r1 === '10-100' && o.r2 === '10-30' && o.r3 === '10-30' && o.n3 === 2 && o.midChanged && o.undoRestores, observed:o };
  });
  await check('P1-legend-override-for-absent-value', 'a custom colour for a value no row has stays in the legend and does not shift other colours', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async (a)=>{
      await handleFiles([T.csvFile(a)]); await T.frame();
      T.select('colorSel', 'dim::g');
      const before = [...document.querySelectorAll('#overlay .pt-shape')].map(e=>e.getAttribute('fill')).join(' ');
      setCatColor('zz', '#123456');
      const after = [...document.querySelectorAll('#overlay .pt-shape')].map(e=>e.getAttribute('fill')).join(' ');
      return { cats:legendCategories('dim::g').join('/'), same:before === after, legendRows:document.querySelectorAll('#legendBody .legend-item').length };
    }, TABLE_A);
    return { ok:o.cats === 'u/v/zz' && o.same && o.legendRows >= 3, observed:o };
  });
  await check('P1-edge-values', 'empty cells, a constant column and text in a numeric encoding draw without error', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ()=>{
      await handleFiles([T.csvFile('name,loc::x,loc::y,dim::same,dim::gaps\nA,1,1,5,\nB,2,2,5,7\nC,3,3,5,9')]); await T.frame();
      T.select('colorSel', 'dim::same'); setEncType('color', 'continuous'); T.select('sizeSel', 'dim::gaps'); setEncType('size', 'continuous');
      const fills = [...document.querySelectorAll('#overlay .pt-shape')].map(e=>e.getAttribute('fill'));
      return { pts:T.pts(), same:colRange('dim::same').join('-'), gaps:colRange('dim::gaps').join('-'), text:colRange('name').join('-'), oneFill:new Set(fills).size };
    });
    // An empty cell counts as 0 (Number('') === 0): unchanged, long-standing behaviour.
    return { ok:o.pts === 3 && o.same === '5-5' && o.gaps === '0-9' && o.text === '0-1' && o.oneFill === 1, observed:o };
  });
  await check('P1-header-only-and-empty', 'a header-only file and an empty file do not throw', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ()=>{
      await handleFiles([T.csvFile('name,loc::x,loc::y', 'h.csv')]); const a = S.data.length;
      await handleFiles([T.csvFile('', 'e.csv')]); const b = S.data.length;
      await handleFiles([T.csvFile('name,loc::x,loc::y\nA,1,2', 'one.csv')]); await T.frame();
      return { a, b, pts:T.pts(), inFrame:T.inFrame() };
    });
    return { ok:o.a === 0 && o.b === 0 && o.pts === 1 && o.inFrame === 1, observed:o };
  });
  await check('P1-timing', 'reported only (INFO line)', async (open)=>{
    const p = await open();
    const o = await p.evaluate(async ()=>{
      const N = 5000, lines = ['name,loc::x,loc::y,dim::score,dim::weight'];
      for (let i = 0; i < N; i++) lines.push(`p${i},${(i * 37) % 1009},${(i * 53) % 997},${(i * 7) % 50},${(i * 3) % 9}`);
      await handleFiles([T.csvFile(lines.join('\n'))]); await T.frame();
      S.enc.color.col = 'dim::score'; S.enc.color.type = 'continuous'; S.enc.size.col = 'dim::weight'; S.enc.size.type = 'continuous'; S.enc.shape.col = '';
      populateEncSelectors();
      const t = performance.now(); renderAll(); const ms = performance.now() - t;
      return { pts:T.pts(), ms:Math.round(ms) };
    });
    return { ok:o.pts === 5000, observed:{ pts:o.pts }, info:`one redraw, 5,000 rows, continuous colour + size: ${o.ms} ms` };
  });
  if (BIG){
    await check('B3-200k-rows', '200,000 rows load and draw without a RangeError', async (open)=>{
      const p = await open();
      const o = await p.evaluate(async ()=>{
        const lines = ['name,loc::x,loc::y,dim::v'];
        for (let i = 0; i < 200000; i++) lines.push(`p${i},${i % 977},${i % 613},${i % 50}`);
        let err = null; const t = performance.now();
        try { await handleFiles([T.csvFile(lines.join('\n'))]); } catch (e) { err = e.name + ': ' + e.message; }
        const tLoad = performance.now() - t;
        return { err, rows:S.data.length, range:colRange('loc::x').join('-'), tLoad:Math.round(tLoad) };
      });
      return { ok:!o.err && o.rows === 200000 && o.range === '0-976', observed:{ err:o.err, rows:o.rows, range:o.range }, info:`200,000-row load: ${o.tLoad} ms` };
    });
  }

  // ════════ P2: example files fetched several at a time ════════
  await check('P2-parallel-and-complete', 'more than one request in flight; every file arrives; media keyed by name', async (open)=>{
    serverLog.maxInFlight = 0; serverLog.order = [];
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='/__fixture/ok/manifest.json';`); await waitExample(p);
    const o = await p.evaluate(()=>({ rows:S.data.length, media:Object.keys(S.media).sort().join(','), pts:T.pts(), frame:S.isFrame, input:document.getElementById('inputStatus').className }));
    const ok = serverLog.maxInFlight > 1 && serverLog.maxInFlight <= 6 && o.rows === 3 && o.media === 'm1.wav,m2.wav,m3.wav,m4.wav,m5.wav,m6.wav,m7.wav' && o.pts === 3 && o.frame;
    return { ok, observed:{ ...o, parallel:serverLog.maxInFlight > 1, withinLimit:serverLog.maxInFlight <= 6, requests:serverLog.order.length }, info:`max requests in flight: ${serverLog.maxInFlight}` };
  });
  await check('P2-missing-file', 'one missing file gives the "Could not load" message, hides the banner and leaves no table half-loaded', async (open)=>{
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='/__fixture/missing/manifest.json';`);
    p.on('console', ()=>{}); await waitExample(p);
    const o = await p.evaluate(()=>({ status:T.status('inputStatus'), rows:S.data.length, banner:document.getElementById('datasetLoadingBanner').classList.contains('active') }));
    return { ok:/err: Could not load the example dataset/.test(o.status) && o.rows === 0 && !o.banner, observed:o };
  });
  await check('P2-setup-json-as-manifest', 'a manifest without a files list gives the "Could not load" message', async (open)=>{
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='/__fixture/nofiles/manifest.json';`); await waitExample(p);
    const o = await p.evaluate(()=>({ status:T.status('inputStatus'), rows:S.data.length }));
    return { ok:/err: Could not load the example dataset/.test(o.status) && o.rows === 0, observed:o };
  });
  await check('P2-order-kept', 'files reach handleFiles in manifest order even though they arrive out of order', async (open)=>{
    const p = await open(`window.PLEW_HUGO=true;window.PLEW_EXAMPLE='/__fixture/ok/manifest.json';
      document.addEventListener('DOMContentLoaded',()=>{const o=window.handleFiles;window.handleFiles=function(f){window.__order=[...f].map(x=>x.name).join(',');return o.apply(this,arguments);};});`);
    await waitExample(p);
    const o = await p.evaluate(()=>window.__order);
    return { ok:o === FIX_FILES_JOINED, observed:o };
  });

  await browser.close(); server.close();
  const fails = results.filter(r=>r.kind === 'FAIL').length, passes = results.filter(r=>r.kind === 'PASS').length;
  console.log(`\n${passes} passed, ${fails} failed` + (BIG ? '' : ' (slow 200,000-row check skipped; add --big)'));
  process.exit(fails ? 1 : 0);
})().catch(e=>{ console.error(e); process.exit(2); });
