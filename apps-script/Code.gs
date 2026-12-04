/**
 * CAPeX poster & flash-slide upload – Google Apps Script backend.
 *
 * Presenters only write their name and upload. Behind the scenes, in your Google Drive:
 *   CAPeX poster submissions 2026/
 *     Posters/                          Hansen_Soren_poster.pdf ...
 *     Flash slides/                     Hansen_Soren_flash.pdf ...
 *     Flash presentation – Monday (Session I).pdf     all Monday flash slides, in running order
 *     Flash presentation – Tuesday (Session II).pdf
 *     CAPeX posters – organisers        (sheet)
 *       Uploaded?         everyone in the plan, per day, with ✓ or Missing for poster and flash slide
 *       Updated schedule  only the people who have uploaded, numbered per day, with links
 *       Plan      day/session and order for each presenter – edit this to move or add people.
 *                 Someone who uploads but is not in the plan is added here automatically,
 *                 at the end of the day with fewer presenters.
 *       Log       every upload
 * The schedule and the combined presentations are refreshed every 5 minutes.
 *
 * Setup: paste this file into a new Apps Script project, fill in PLAN (keep it out of
 * the public repo), run setup() once, then Deploy > New deployment > Web app
 * (Execute as: Me, Who has access: Anyone).
 * There is no deadline check: uploads are accepted until you stop the web app.
 */

// The session plan: [session, order, first name, last name]. Only used by setup().
const PLAN = [];

const PROPS = PropertiesService.getScriptProperties();
const MAX_MB = { poster: 25, flash: 15 };
const SESSIONS = ['I', 'II'];
const DAY = { I: 'Monday (Session I)', II: 'Tuesday (Session II)' };

/** Run once from the editor. Creates the folders, the sheet and the 5-minute refresh. */
function setup() {
  if (!PROPS.getProperty('SHEET_ID')) {
    const root = DriveApp.createFolder('CAPeX poster submissions 2026');
    const posters = root.createFolder('Posters');
    const flash = root.createFolder('Flash slides');
    const ss = SpreadsheetApp.create('CAPeX posters – organisers');
    DriveApp.getFileById(ss.getId()).moveTo(root);
    ss.getSheets()[0].setName('Uploaded?');
    const plan = ss.insertSheet('Plan');
    plan.appendRow(['Session (I or II)', 'Order', 'First name', 'Last name']);
    if (PLAN.length) plan.getRange(2, 1, PLAN.length, 4).setValues(PLAN);
    plan.setFrozenRows(1);
    const log = ss.insertSheet('Log');
    log.appendRow(['Time', 'First name', 'Last name', 'Kind', 'Saved as', 'Original file name', 'Link']);
    log.setFrozenRows(1);
    log.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm');
    PROPS.setProperties({ ROOT_ID: root.getId(), POSTERS_ID: posters.getId(), FLASH_ID: flash.getId(), SHEET_ID: ss.getId() });
  }
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('refresh').timeBased().everyMinutes(5).create();
  Logger.log('Folder: ' + DriveApp.getFolderById(PROPS.getProperty('ROOT_ID')).getUrl());
  return refresh();
}

/** Upload: one file per request. */
function doPost(e) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const d = JSON.parse(e.postData.contents);
    const first = clean(d.first, 80), last = clean(d.last, 80);
    if (!safe(first) || !safe(last)) return out({ ok: false, error: 'Please write your first and last name.' });
    const kind = d.kind === 'poster' || d.kind === 'flash' ? d.kind : null;
    if (!kind) return out({ ok: false, error: 'Unknown file type.' });
    const bytes = Utilities.base64Decode(String(d.data || ''));
    if (!bytes.length) return out({ ok: false, error: 'The file is empty.' });
    if (bytes.length > MAX_MB[kind] * 1024 * 1024) return out({ ok: false, error: 'The file is larger than ' + MAX_MB[kind] + ' MB.' });
    // Every PDF starts with "%PDF".
    if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== '%PDF') {
      return out({ ok: false, error: (kind === 'poster' ? 'The poster' : 'The flash slide') + ' must be a PDF.' });
    }

    const name = safe(last) + '_' + safe(first) + '_' + kind + '.pdf';
    const folder = DriveApp.getFolderById(PROPS.getProperty(kind === 'poster' ? 'POSTERS_ID' : 'FLASH_ID'));

    lock.waitLock(30000);
    locked = true;
    // A new upload replaces the earlier file with the same name (old file goes to Drive trash).
    const it = folder.getFilesByName(name);
    while (it.hasNext()) it.next().setTrashed(true);
    const file = folder.createFile(Utilities.newBlob(bytes, 'application/pdf', name));
    SpreadsheetApp.openById(PROPS.getProperty('SHEET_ID')).getSheetByName('Log').appendRow([
      new Date(), first, last, kind, name, clean(d.originalName, 200), file.getUrl()
    ]);
    return out({ ok: true, filename: name });
  } catch (err) {
    return out({ ok: false, error: 'Upload failed: ' + err.message });
  } finally {
    if (locked) lock.releaseLock();
  }
}

/** Rebuilds the Schedule sheet and the combined flash presentations. Runs every 5 minutes; you can also run it by hand. */
async function refresh() {
  // Only one refresh at a time: the 5-minute timer and a manual run can overlap,
  // and two runs at once would each build their own copy of the presentations.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return 'Busy – try again in a moment.';
  const started = Number(PROPS.getProperty('REFRESH_STARTED') || 0);
  if (Date.now() - started < 5 * 60 * 1000) { lock.releaseLock(); return 'Another refresh is already running.'; }
  PROPS.setProperty('REFRESH_STARTED', String(Date.now()));
  lock.releaseLock();
  try {
    return await refreshNow();
  } finally {
    PROPS.deleteProperty('REFRESH_STARTED');
  }
}

async function refreshNow() {
  const ss = SpreadsheetApp.openById(PROPS.getProperty('SHEET_ID'));

  // Plan rows in running order.
  const plan = ss.getSheetByName('Plan').getDataRange().getValues().slice(1)
    .map((r, i) => ({ session: String(r[0]).trim().toUpperCase(), order: Number(r[1]) || 1000 + i,
                      name: (String(r[2]).trim() + ' ' + String(r[3]).trim()).trim() }))
    .filter(r => SESSIONS.indexOf(r.session) >= 0 && r.name)
    .sort((a, b) => a.order - b.order);
  plan.forEach(r => r.words = words(r.name));

  // Uploaded files, grouped by person (file names are Last_First_kind.pdf).
  const people = {};
  [['poster', 'POSTERS_ID'], ['flash', 'FLASH_ID']].forEach(([kind, prop]) => {
    const it = DriveApp.getFolderById(PROPS.getProperty(prop)).getFiles();
    while (it.hasNext()) {
      const f = it.next();
      const m = f.getName().match(/^(.+?)_(.+)_(poster|flash)\.pdf$/);
      if (!m) continue;
      const key = m[1] + '_' + m[2];
      const p = people[key] = people[key] ||
        { last: words(m[1]), all: words(m[1] + ' ' + m[2]), name: (m[2] + ' ' + m[1]).replace(/-/g, ' '),
          first: m[2].replace(/-/g, ' '), lastName: m[1].replace(/-/g, ' ') };
      p[kind] = f;
    }
  });
  // A number in the name marks one of several posters by the same person ("Jakobsen 1", "Jakobsen 2", ...).
  // Uploads that differ only by that number form one group, shown one after another at that person's place.
  const isNum = t => /^\d+$/.test(t);
  const strip = t => t.replace(/([A-Za-z])(\d)/g, '$1 $2').split(/\s+/).filter(w => w && !isNum(w)).join(' ');
  const groups = {};
  Object.keys(people).forEach(k => {
    const p = people[k];
    const nums = p.all.filter(isNum);
    p.part = nums.length ? Number(nums[0]) : 0;
    const base = p.all.filter(t => !isNum(t));
    const key = base.slice().sort().join(' ');
    const g = groups[key] = groups[key] || { last: p.last.filter(t => !isNum(t)), all: base, byPart: {},
      first: strip(p.first), lastName: strip(p.lastName) };
    const e = g.byPart[p.part] = g.byPart[p.part] || { part: p.part };
    if (p.poster) e.poster = p.poster;
    if (p.flash) e.flash = p.flash;
  });
  const list = Object.keys(groups).map(k => groups[k]);
  list.forEach(g => {
    g.parts = Object.keys(g.byPart).map(k => g.byPart[k]).sort((a, b) => a.part - b.part);
    g.name = (g.first + ' ' + g.lastName).trim();
    if (!g.last.length) g.last = g.all;
  });

  // Match uploads to plan rows: the whole last name must appear; more shared words wins.
  const pairs = [];
  plan.forEach(r => list.forEach(p => {
    if (p.last.length && p.last.every(t => r.words.indexOf(t) >= 0))
      pairs.push({ r, p, score: p.all.filter(t => r.words.indexOf(t) >= 0).length });
  }));
  pairs.sort((a, b) => b.score - a.score);
  pairs.forEach(x => { if (!x.r.person && !x.p.row) { x.r.person = x.p; x.p.row = x.r; } });

  // Someone not in the plan: add them to the Plan tab, at the end of the day with fewer presenters.
  const planSheet = ss.getSheetByName('Plan');
  list.filter(p => !p.row).sort((a, b) => a.name.localeCompare(b.name)).forEach(p => {
    const count = d => plan.filter(r => r.session === d).length;
    const s = count('II') < count('I') ? 'II' : 'I';
    const order = plan.filter(r => r.session === s && r.order < 1000).reduce((m, r) => Math.max(m, r.order), 0) + 1;
    planSheet.appendRow([s, order, p.first, p.lastName]);
    const r = { session: s, order, name: p.name, words: p.all, person: p };
    plan.push(r);
    p.row = r;
  });
  plan.sort((a, b) => a.order - b.order);

  // Sheet tabs: "Uploaded?" (everyone, with what is missing) and "Updated schedule" (only uploaders).
  const ok = f => SpreadsheetApp.newRichTextValue().setText('✓').setLinkUrl(f.getUrl()).build();
  const red = SpreadsheetApp.newTextStyle().setForegroundColor('#c62828').setBold(true).build();
  const missing = SpreadsheetApp.newRichTextValue().setText('Missing').setTextStyle(red).build();
  const cell = f => f ? ok(f) : missing;
  const text = t => SpreadsheetApp.newRichTextValue().setText(String(t)).build();
  const stamp = 'Updated ' + Utilities.formatDate(new Date(), 'Europe/Copenhagen', 'yyyy-MM-dd HH:mm') + ' (refreshes every 5 minutes).';

  const status = [], schedule = [], decks = {}, summary = [];
  SESSIONS.forEach(s => {
    const day = plan.filter(r => r.session === s);
    decks[s] = [];
    let n = 0;
    day.forEach(r => {
      if (!r.person) { status.push([DAY[s], r.name, missing, missing]); return; }
      const parts = r.person.parts;
      parts.forEach((pr, i) => {
        const name = parts.length > 1 ? r.name + ' (' + (pr.part || i + 1) + ')' : r.name;
        status.push([DAY[s], name, cell(pr.poster), cell(pr.flash)]);
        schedule.push([DAY[s], ++n, name, cell(pr.poster), cell(pr.flash)]);
        if (pr.flash) decks[s].push(pr.flash);
      });
    });
    const has = kind => day.filter(r => r.person && r.person.parts.some(pr => pr[kind])).length;
    summary.push(DAY[s] + ': ' + has('poster') + ' of ' + day.length + ' people have uploaded a poster, ' +
      has('flash') + ' of ' + day.length + ' a flash slide.');
  });

  const write = (name, index, top, header, rows) => {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    ss.setActiveSheet(sh); ss.moveActiveSheet(index);
    sh.clear();
    const lines = top.concat(['']);
    sh.getRange(1, 1, lines.length, 1).setValues(lines.map(t => [t]));
    const all = [header].concat(rows), h = lines.length + 1;
    sh.getRange(h, 1, all.length, all[0].length).setRichTextValues(all.map(r => r.map(c => typeof c === 'object' ? c : text(c))));
    sh.getRange(h, 1, 1, header.length).setFontWeight('bold');
    sh.setFrozenRows(h);
    sh.autoResizeColumns(1, header.length);
  };
  write('Uploaded?', 1, ['Who has uploaded – everyone in the plan', stamp].concat(summary),
    ['Day', 'Name', 'Poster', 'Flash slide'], status);
  write('Updated schedule', 2, ['Updated schedule – only people who have uploaded', stamp,
    'To move someone to the other day, change their session in the Plan tab.'],
    ['Day', '#', 'Name', 'Poster', 'Flash slide'], schedule);
  const oldTab = ss.getSheetByName('Schedule');
  if (oldTab) ss.deleteSheet(oldTab);

  // The two flash presentations, rebuilt only when something changed.
  const root = DriveApp.getFolderById(PROPS.getProperty('ROOT_ID'));
  ['Flash presentation – Session I.pdf', 'Flash presentation – Session II.pdf', 'Flash presentation – all sessions.pdf']
    .forEach(n => { const it = root.getFilesByName(n); while (it.hasNext()) it.next().setTrashed(true); }); // older names
  for (const s of SESSIONS) {
    const sig = decks[s].map(f => f.getId() + f.getLastUpdated().getTime()).join(',');
    const name = 'Flash presentation – ' + DAY[s] + '.pdf';
    const existing = [];
    const it = root.getFilesByName(name);
    while (it.hasNext()) existing.push(it.next());
    if (sig === PROPS.getProperty('DECK_' + s) && existing.length === 1) continue;
    existing.forEach(f => f.setTrashed(true));
    if (decks[s].length) {
      const bytes = await mergeFirstPages(decks[s]);
      const made = root.createFile(Utilities.newBlob(Array.from(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length)), 'application/pdf', name));
      // Keep exactly one copy, even if another copy appeared in the meantime.
      const again = root.getFilesByName(name);
      while (again.hasNext()) { const f = again.next(); if (f.getId() !== made.getId()) f.setTrashed(true); }
    }
    PROPS.setProperty('DECK_' + s, sig);
  }
  return summary.join(' ');
}

/** First page of each PDF, in order, as one PDF (uses pdf-lib). */
async function mergeFirstPages(files) {
  if (typeof PDFLib === 'undefined') {
    globalThis.setTimeout = globalThis.setTimeout || function (f) { f(); return 0; };
    globalThis.clearTimeout = globalThis.clearTimeout || function () {};
    eval(UrlFetchApp.fetch('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js').getContentText());
  }
  const deck = await PDFLib.PDFDocument.create();
  for (const f of files) {
    try {
      const src = await PDFLib.PDFDocument.load(new Uint8Array(f.getBlob().getBytes()), { ignoreEncryption: true });
      const [page] = await deck.copyPages(src, [0]);
      deck.addPage(page);
    } catch (e) {
      console.log('Skipped ' + f.getName() + ': ' + e);
    }
  }
  return deck.save();
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function clean(s, n) {
  // Text only; a leading = + - @ is escaped so the sheet never treats input as a formula.
  s = String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function safe(s) {
  return String(s).replace(/^'/, '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ø/g, 'o').replace(/Ø/g, 'O').replace(/æ/g, 'ae').replace(/Æ/g, 'Ae').replace(/å/g, 'a').replace(/Å/g, 'A')
    .replace(/[^A-Za-z0-9 -]/g, '').trim().replace(/\s+/g, '-');
}

/** Lowercase ASCII words, so "Søren O'Regan" matches the file name "ORegan_Soren". */
function words(s) {
  // "Jakobsen1" counts as "Jakobsen 1", so a number typed without a space still marks a part.
  return safe(String(s).replace(/['’`]/g, '')).replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2')
    .toLowerCase().split(/[-\s]+/).filter(Boolean);
}
