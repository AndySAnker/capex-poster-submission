/**
 * CAPeX poster & flash-slide submissions – Google Apps Script backend.
 *
 * Saves uploads into a Google Drive folder and logs every upload in a Google Sheet:
 *   CAPeX poster submissions 2026/
 *     Posters/        I-03_Elizarraras_poster.pdf ...
 *     Flash slides/   I-03_Elizarraras_flash.pdf ...
 *     Submission log  (sheet: time, board, name, kind, poster title, T/X, file, link)
 *
 * Setup: see README.md. In short: paste this file into a new Apps Script project,
 * run setup() once, set ACCESS_CODE in Project Settings > Script properties,
 * then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 */

const PROPS = PropertiesService.getScriptProperties();
const MAX_MB = { poster: 25, flash: 15 };
const MIME = {
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};

/** Run once from the editor. Creates the folders and the log sheet. */
function setup() {
  if (PROPS.getProperty('SHEET_ID')) {
    Logger.log('Already set up: ' + DriveApp.getFolderById(PROPS.getProperty('ROOT_ID')).getUrl());
    return;
  }
  const root = DriveApp.createFolder('CAPeX poster submissions 2026');
  const posters = root.createFolder('Posters');
  const flash = root.createFolder('Flash slides');
  const ss = SpreadsheetApp.create('Submission log');
  DriveApp.getFileById(ss.getId()).moveTo(root);
  const sh = ss.getSheets()[0];
  sh.setName('Log');
  sh.appendRow(['Time', 'Board', 'First name', 'Last name', 'Kind', 'Poster title', 'T/X', 'Saved as', 'Original file name', 'Link']);
  sh.setFrozenRows(1);
  sh.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm');
  PROPS.setProperties({
    ROOT_ID: root.getId(), POSTERS_ID: posters.getId(), FLASH_ID: flash.getId(), SHEET_ID: ss.getId()
  });
  if (!PROPS.getProperty('ACCESS_CODE')) PROPS.setProperty('ACCESS_CODE', 'change-me');
  Logger.log('Folder: ' + root.getUrl());
  Logger.log('Log sheet: ' + ss.getUrl());
  Logger.log('Now set ACCESS_CODE under Project Settings > Script properties.');
}

/** Upload: one file per request. */
function doPost(e) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const d = JSON.parse(e.postData.contents);
    const code = String(PROPS.getProperty('ACCESS_CODE') || '');
    if (!code || code === 'change-me') return out({ ok: false, error: 'Uploads are not open yet.' });
    if (String(d.code || '').trim().toLowerCase() !== code.trim().toLowerCase()) {
      return out({ ok: false, error: 'Wrong access code. Please use the code from the email.' });
    }
    const board = String(d.board || '');
    if (!/^(I|II)-\d{2}$/.test(board)) return out({ ok: false, error: 'Unknown board number.' });
    const kind = d.kind === 'poster' || d.kind === 'flash' ? d.kind : null;
    if (!kind) return out({ ok: false, error: 'Unknown file type.' });
    const ext = String(d.ext || '').toLowerCase();
    if (!(ext === 'pdf' || (kind === 'flash' && ext === 'pptx'))) {
      return out({ ok: false, error: kind === 'poster' ? 'The poster must be a PDF.' : 'The flash slide must be a PDF or PPTX.' });
    }
    const bytes = Utilities.base64Decode(String(d.data || ''));
    if (!bytes.length) return out({ ok: false, error: 'The file is empty.' });
    if (bytes.length > MAX_MB[kind] * 1024 * 1024) return out({ ok: false, error: 'The file is larger than ' + MAX_MB[kind] + ' MB.' });

    const last = clean(d.last, 80), first = clean(d.first, 80);
    const name = board + '_' + safeLast(last) + '_' + kind + '.' + ext;
    const folder = DriveApp.getFolderById(PROPS.getProperty(kind === 'poster' ? 'POSTERS_ID' : 'FLASH_ID'));

    lock.waitLock(30000);
    locked = true;
    // A new upload replaces the earlier one from the same board (old file goes to Drive trash).
    const it = folder.getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (f.getName().indexOf(board + '_') === 0) f.setTrashed(true);
    }
    const file = folder.createFile(Utilities.newBlob(bytes, MIME[ext], name));
    SpreadsheetApp.openById(PROPS.getProperty('SHEET_ID')).getSheetByName('Log').appendRow([
      new Date(), board, first, last, kind, clean(d.title, 300), clean(d.tx, 60), name, clean(d.originalName, 200), file.getUrl()
    ]);
    return out({ ok: true, filename: name });
  } catch (err) {
    return out({ ok: false, error: 'Upload failed: ' + err.message });
  } finally {
    if (locked) lock.releaseLock();
  }
}

/** Status for the "Received so far" table: which boards have a poster / flash slide. */
function doGet(e) {
  if (!e || !e.parameter || e.parameter.action !== 'status') return out({ ok: true });
  const status = {};
  [['poster', 'POSTERS_ID'], ['flash', 'FLASH_ID']].forEach(function (k) {
    const id = PROPS.getProperty(k[1]);
    if (!id) return;
    const it = DriveApp.getFolderById(id).getFiles();
    while (it.hasNext()) {
      const m = it.next().getName().match(/^((?:I|II)-\d{2})_/);
      if (m) (status[m[1]] = status[m[1]] || {})[k[0]] = true;
    }
  });
  return out({ ok: true, status: status });
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function clean(s, n) {
  // Text only; a leading = + - @ is escaped so the log sheet never treats input as a formula.
  s = String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function safeLast(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ø/g, 'o').replace(/Ø/g, 'O').replace(/æ/g, 'ae').replace(/Æ/g, 'Ae').replace(/å/g, 'a').replace(/Å/g, 'A')
    .replace(/[^A-Za-z0-9 -]/g, '').trim().replace(/\s+/g, '-') || 'unknown';
}
