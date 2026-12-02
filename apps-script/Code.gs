/**
 * CAPeX poster & flash-slide upload – Google Apps Script backend.
 *
 * Presenters only write their name and upload. Behind the scenes, in your Google Drive:
 *   CAPeX poster submissions 2026/
 *     Posters/                          Hansen_Soren_poster.pdf ...
 *     Flash slides/                     Hansen_Soren_flash.pdf ...
 *     Flash presentation – Session I.pdf    all flash slides in running order
 *     Flash presentation – Session II.pdf
 *     Flash presentation – all sessions.pdf  everyone, incl. people not in the plan (at the end)
 *     CAPeX posters – organisers        (sheet)
 *       Schedule  only the people who have uploaded, numbered in running order, with links
 *       Plan      session and order for each presenter – edit this to move or add people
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

/** Run once from the editor. Creates the folders, the sheet and the 5-minute refresh. */
function setup() {
  if (!PROPS.getProperty('SHEET_ID')) {
    const root = DriveApp.createFolder('CAPeX poster submissions 2026');
    const posters = root.createFolder('Posters');
    const flash = root.createFolder('Flash slides');
    const ss = SpreadsheetApp.create('CAPeX posters – organisers');
    DriveApp.getFileById(ss.getId()).moveTo(root);
    ss.getSheets()[0].setName('Schedule');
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
        { last: words(m[1]), all: words(m[1] + ' ' + m[2]), name: (m[2] + ' ' + m[1]).replace(/-/g, ' ') };
      p[kind] = f;
    }
  });
  const list = Object.keys(people).map(k => people[k]);

  // Match uploads to plan rows: the whole last name must appear; more shared words wins.
  const pairs = [];
  plan.forEach(r => list.forEach(p => {
    if (p.last.every(t => r.words.indexOf(t) >= 0)) pairs.push({ r, p, score: p.all.filter(t => r.words.indexOf(t) >= 0).length });
  }));
  pairs.sort((a, b) => b.score - a.score);
  pairs.forEach(x => { if (!x.r.person && !x.p.row) { x.r.person = x.p; x.p.row = x.r; } });

  // Schedule sheet: only people who have uploaded.
  // A clickable ✓ (a rich-text link works in every sheet language, unlike =HYPERLINK).
  const link = f => {
    const b = SpreadsheetApp.newRichTextValue().setText(f ? '✓' : '');
    return (f ? b.setLinkUrl(f.getUrl()) : b).build();
  };
  const head = t => SpreadsheetApp.newRichTextValue().setText(t).build();
  const rows = [['Session', '#', 'Name', head('Poster'), head('Flash slide')]];
  const decks = {};
  SESSIONS.forEach(s => {
    decks[s] = [];
    let n = 0;
    plan.filter(r => r.session === s && r.person).forEach(r => {
      rows.push(['Session ' + s, ++n, r.name, link(r.person.poster), link(r.person.flash)]);
      if (r.person.flash) decks[s].push(r.person.flash);
    });
  });
  const extra = list.filter(p => !p.row).sort((a, b) => a.name.localeCompare(b.name));
  extra.forEach(p => rows.push(['Not in the Plan tab', '', p.name, link(p.poster), link(p.flash)]));
  // One presentation with everyone: Session I, Session II, then people not in the plan.
  decks.all = decks.I.concat(decks.II, extra.filter(p => p.flash).map(p => p.flash));
  const sh = ss.getSheetByName('Schedule');
  sh.clear();
  sh.getRange(1, 1, rows.length, 3).setValues(rows.map(r => r.slice(0, 3)));
  sh.getRange(1, 4, rows.length, 2).setRichTextValues(rows.map(r => r.slice(3)));
  sh.getRange(1, 1, 1, 5).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.getRange(rows.length + 2, 1).setValue('Updated ' + Utilities.formatDate(new Date(), 'Europe/Copenhagen', 'yyyy-MM-dd HH:mm') +
    '. Refreshes every 5 minutes. People under "Not in the Plan tab" are at the end of "Flash presentation – all sessions";' +
    ' add them to the Plan tab with a session and order to place them in a session.');

  // Combined flash presentations, rebuilt only when something changed.
  const root = DriveApp.getFolderById(PROPS.getProperty('ROOT_ID'));
  for (const s of SESSIONS.concat('all')) {
    const sig = decks[s].map(f => f.getId() + f.getLastUpdated().getTime()).join(',');
    const name = 'Flash presentation – ' + (s === 'all' ? 'all sessions' : 'Session ' + s) + '.pdf';
    if (sig === PROPS.getProperty('DECK_' + s) && root.getFilesByName(name).hasNext()) continue;
    const old = root.getFilesByName(name);
    while (old.hasNext()) old.next().setTrashed(true);
    if (decks[s].length) {
      const bytes = await mergeFirstPages(decks[s]);
      root.createFile(Utilities.newBlob(Array.from(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length)), 'application/pdf', name));
    }
    PROPS.setProperty('DECK_' + s, sig);
  }
  return rows.length - 1 + ' rows in the schedule';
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
  return safe(String(s).replace(/['’`]/g, '')).toLowerCase().split(/[-\s]+/).filter(Boolean);
}
